import { join } from 'node:path';

import { CfnOutput, Duration, Stack, Validations, type StackProps } from 'aws-cdk-lib';
import { HttpApi, HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import type { Construct } from 'constructs';

import { raizDoMonorepo } from '../paths.js';

const raiz = raizDoMonorepo();

// Seller: Lambda (handler src/lambda.ts empacotado por esbuild) + API Gateway
// HTTP API pública — clientes x402 pagam sem login.
export class SellerStack extends Stack {
  readonly apiUrl: string;

  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const fn = new NodejsFunction(this, 'SellerFn', {
      runtime: Runtime.NODEJS_22_X,
      entry: join(raiz, 'seller', 'src', 'lambda.ts'),
      memorySize: 256,
      timeout: Duration.seconds(20),
      environment: {
        // Horários de corte/entrega e "hoje" do agente em Brasília.
        TZ: 'America/Sao_Paulo',
        // Endereço de destino do pagamento e URL do facilitador chegam por
        // contexto do cdk deploy: -c sellerPayTo=0x… -c facilitatorUrl=https://…
        SELLER_PAYTO: (this.node.tryGetContext('sellerPayTo') as string | undefined) ?? '',
        FACILITATOR_URL: (this.node.tryGetContext('facilitatorUrl') as string | undefined) ?? '',
      },
    });
    Validations.of(fn).acknowledge({
      id: 'AwsSolutions-L1',
      reason: 'DLQ não se aplica: a API responde na hora, não há reprocessamento.',
    });
    Validations.of(fn).acknowledge({
      id: 'AwsSolutions-IAM5',
      reason: 'wildcard apenas no ARN do log group gerenciado pelo CDK.',
    });
    Validations.of(fn).acknowledge({
      id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole]',
      reason: 'policy gerenciada padrão de logs da Lambda; permissões amplas não se aplicam.',
    });

    const api = new HttpApi(this, 'SellerApi', { apiName: 'desafio-2-seller' });
    const rotas = [
      ...api.addRoutes({
        path: '/{proxy+}',
        methods: [HttpMethod.ANY],
        integration: new HttpLambdaIntegration('SellerIntegration', fn),
      }),
      ...api.addRoutes({
        path: '/',
        methods: [HttpMethod.ANY],
        integration: new HttpLambdaIntegration('SellerRoot', fn),
      }),
    ];
    Validations.of(api).acknowledge({
      id: 'AwsSolutions-APIG1',
      reason: 'access logs do API GW omitidos na demo; CloudWatch da Lambda já registra.',
    });
    for (const rota of rotas) {
      Validations.of(rota).acknowledge({
        id: 'AwsSolutions-APIG4',
        reason: 'seller x402 é público por design: o pagamento é a autorização.',
      });
    }

    this.apiUrl = api.apiEndpoint;
    new CfnOutput(this, 'SellerApiUrl', { value: api.apiEndpoint });
  }
}
