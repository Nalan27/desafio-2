import { CfnOutput, Stack, Validations, type StackProps } from 'aws-cdk-lib';
import { Key, KeySpec, KeyUsage } from 'aws-cdk-lib/aws-kms';
import type { Construct } from 'constructs';

// Carteira do buyer: chave assimétrica ECC_SECG_P256K1 com uso SIGN_VERIFY.
// A chave privada nunca sai do HSM; kms:Sign será concedida só à role da
// Lambda do buyer (issue #18). Issue #17 adiciona o User Pool Cognito.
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
  }
}
