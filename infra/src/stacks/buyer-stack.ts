import { join } from 'node:path';

import {
  CfnOutput,
  Duration,
  RemovalPolicy,
  Stack,
  Validations,
  type StackProps,
} from 'aws-cdk-lib';
import { CorsHttpMethod, HttpApi, HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpUserPoolAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { AccountRecovery, UserPool, UserPoolClient } from 'aws-cdk-lib/aws-cognito';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Key, KeySpec, KeyUsage } from 'aws-cdk-lib/aws-kms';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import type { Construct } from 'constructs';

import { raizDoMonorepo } from '../paths.js';

const raiz = raizDoMonorepo();

// Buyer: chave KMS da carteira (issue #7), User Pool somente convite
// (issue #17) e Lambda + API Gateway protegida por JWT do pool (issue #18).
export class BuyerStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const carteira = new Key(this, 'CarteiraBuyer', {
      keySpec: KeySpec.ECC_SECG_P256K1,
      keyUsage: KeyUsage.SIGN_VERIFY,
      description: 'Carteira do buyer x402 — Base Sepolia (testnet)',
    });

    // AwsSolutions-KMS5: chaves assimétricas não suportam rotação automática.
    Validations.of(carteira).acknowledge({
      id: 'AwsSolutions-KMS5',
      reason: 'ECC_SECG_P256K1 é assimétrica; o KMS não oferece rotação para SIGN_VERIFY.',
    });

    const pool = new UserPool(this, 'UserPool', {
      userPoolName: 'desafio-2-buyer',
      selfSignUpEnabled: false, // somente convite
      signInAliases: { email: true },
      accountRecovery: AccountRecovery.EMAIL_ONLY,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    // Acks cdk-nag: demo em testnet — sem MFA, sem plus tier, sem deleção
    // protegida, grupo padrão e password policy mínima do Cognito.
    for (const [id, reason] of [
      ['AwsSolutions-COG1', 'password policy padrão já exige 8+ com classes; demo em testnet'],
      ['AwsSolutions-COG2', 'MFA exigiria segundo fator no fluxo de evidência; demo em testnet'],
      ['AwsSolutions-COG3', 'plus tier não se justifica para demo de testnet'],
      ['AwsSolutions-COG4', 'não há grupos/usuários de IAM federado neste pool'],
      ['AwsSolutions-COG8', 'plus tier tem custo por MAU; demo em testnet'],
    ] as const) {
      Validations.of(pool).acknowledge({ id, reason });
    }

    const client = new UserPoolClient(this, 'FrontendClient', {
      userPool: pool,
      generateSecret: false,
      authFlows: { userSrp: true },
      // Sessão curta: refresh de 1 dia (default é 30) e tokens de 15 min.
      accessTokenValidity: Duration.minutes(15),
      idTokenValidity: Duration.minutes(15),
      refreshTokenValidity: Duration.days(1),
    });

    const modelId =
      (this.node.tryGetContext('bedrockModelId') as string | undefined) ??
      'us.anthropic.claude-haiku-4-5-20251001-v1:0';
    const fn = new NodejsFunction(this, 'BuyerFn', {
      runtime: Runtime.NODEJS_22_X,
      entry: join(raiz, 'buyer', 'src', 'lambda.ts'),
      memorySize: 512,
      timeout: Duration.seconds(29),
      environment: {
        // Horários de corte/entrega e "hoje" do agente em Brasília.
        TZ: 'America/Sao_Paulo',
        KMS_KEY_ID: carteira.keyId,
        USER_POOL_ID: pool.userPoolId,
        USER_POOL_CLIENT_ID: client.userPoolClientId,
        SELLER_URL: (this.node.tryGetContext('sellerUrl') as string | undefined) ?? '',
        SELLER_PAYTO: (this.node.tryGetContext('sellerPayTo') as string | undefined) ?? '',
        BEDROCK_MODEL_ID: modelId,
      },
    });

    // Role de pagamento: kms:Sign apenas na chave do buyer (issue #20).
    carteira.grant(fn, 'kms:Sign', 'kms:GetPublicKey');
    // Bedrock: InvokeModel no modelo configurado.
    fn.addToRolePolicy(
      new PolicyStatement({
        actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'],
        resources: [
          // O inference profile `us.` roteia para o foundation model sem prefixo.
          `arn:aws:bedrock:*::foundation-model/${modelId.replace(/^(us|eu|apac|global)\./, '')}`,
          `arn:aws:bedrock:*:${Stack.of(this).account}:inference-profile/${modelId}`,
        ],
      }),
    );
    Validations.of(fn).acknowledge({
      id: 'AwsSolutions-L1',
      reason: 'DLQ não se aplica: a API responde na hora, não há reprocessamento.',
    });
    // Acks granulares: o curinga é só a região dos ARNs do Bedrock — o
    // inference profile `us.` roteia entre regiões e não aceita região fixa.
    Validations.of(fn).acknowledge({
      id: `AwsSolutions-IAM5[Resource::arn:aws:bedrock:*::foundation-model/${modelId.replace(/^(us|eu|apac|global)\./, '')}]`,
      reason: 'o foundation model ARN exige `*` na região (roteamento cross-region).',
    });
    // O finding resolve `AWS::AccountId`: `<AWS::AccountId>` no synth sem env,
    // a conta real no `cdk deploy` — reconhecemos as duas formas.
    const contas = [
      '<AWS::AccountId>',
      ...(props?.env?.account === undefined ? [] : [props.env.account]),
    ];
    for (const conta of new Set(contas)) {
      Validations.of(fn).acknowledge({
        id: `AwsSolutions-IAM5[Resource::arn:aws:bedrock:*:${conta}:inference-profile/${modelId}]`,
        reason: 'o inference profile ARN exige `*` na região (roteamento cross-region).',
      });
    }
    Validations.of(fn).acknowledge({
      id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole]',
      reason: 'policy gerenciada padrão de logs da Lambda; permissões amplas não se aplicam.',
    });

    const authorizer = new HttpUserPoolAuthorizer('CognitoAuth', pool, {
      userPoolClients: [client],
    });
    // CORS: o API Gateway responde o preflight sem passar pelo authorizer.
    // Origem do frontend chega por contexto: -c frontendUrl=https://…
    const frontendUrl = this.node.tryGetContext('frontendUrl') as string | undefined;
    const api = new HttpApi(this, 'BuyerApi', {
      apiName: 'desafio-2-buyer',
      corsPreflight: {
        allowOrigins: [
          'http://localhost:5173',
          ...(frontendUrl === undefined ? [] : [frontendUrl]),
        ],
        allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.POST],
        allowHeaders: ['authorization', 'content-type'],
      },
    });
    // Métodos explícitos (não ANY): OPTIONS não pode cair no authorizer.
    api.addRoutes({
      path: '/{proxy+}',
      methods: [HttpMethod.GET, HttpMethod.POST],
      integration: new HttpLambdaIntegration('BuyerIntegration', fn),
      authorizer,
    });
    // /saude fica pública (health check, sem authorizer).
    for (const rota of api.addRoutes({
      path: '/saude',
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration('BuyerSaude', fn),
    })) {
      Validations.of(rota).acknowledge({
        id: 'AwsSolutions-APIG4',
        reason: 'health check público por design; as demais rotas usam JWT do Cognito.',
      });
    }
    Validations.of(api).acknowledge({
      id: 'AwsSolutions-APIG1',
      reason: 'access logs do API GW omitidos na demo; CloudWatch da Lambda já registra.',
    });

    new CfnOutput(this, 'CarteiraKeyArn', { value: carteira.keyArn });
    new CfnOutput(this, 'UserPoolId', { value: pool.userPoolId });
    new CfnOutput(this, 'UserPoolClientId', { value: client.userPoolClientId });
    new CfnOutput(this, 'BuyerApiUrl', { value: api.apiEndpoint });
  }
}
