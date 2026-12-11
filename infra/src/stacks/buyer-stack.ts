import { Stack } from 'aws-cdk-lib';

// Issues #7 e #18: chave KMS ECC_SECG_P256K1 (SIGN_VERIFY) da carteira do
// buyer, User Pool Cognito (somente convite) e Lambda da API do buyer.
export class BuyerStack extends Stack {}
