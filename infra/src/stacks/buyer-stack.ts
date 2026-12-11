import { CfnOutput, RemovalPolicy, Stack, Validations, type StackProps } from 'aws-cdk-lib';
import { AccountRecovery, UserPool, UserPoolClient } from 'aws-cdk-lib/aws-cognito';
import { Key, KeySpec, KeyUsage } from 'aws-cdk-lib/aws-kms';
import type { Construct } from 'constructs';

// Carteira do buyer (issue #7) + User Pool Cognito somente por convite
// (issue #17): selfSignUp desligado, acesso só com usuário criado por
// admin. Issue #18 adiciona a Lambda da API do buyer.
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

    new CfnOutput(this, 'CarteiraKeyArn', { value: carteira.keyArn });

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
    });

    new CfnOutput(this, 'UserPoolId', { value: pool.userPoolId });
    new CfnOutput(this, 'UserPoolClientId', { value: client.userPoolClientId });
  }
}
