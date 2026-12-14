# Deploy manual na AWS (issue #21)

Deploy **sempre manual** — nunca via CI/CD. Execute cada passo no seu terminal
com credenciais AWS próprias (`aws configure` ou SSO). Região padrão: `us-east-1`.

## Pré-requisitos

- Node 24 (`nvm use`), AWS CLI configurado, CDK CLI (`npx cdk` já resolve)
- `npm ci && npm run build` na raiz (as Lambdas empacotam `seller/dist` e
  `buyer/dist` via `Code.fromAsset` — o build é obrigatório antes do synth)
- `npx cdk bootstrap` uma vez por conta/região (se nunca usou CDK nela)
- **Bedrock**: habilitar acesso ao modelo no console (Model access). Padrão
  `us.anthropic.claude-haiku-4-5-20251001-v1:0`; outro modelo via
  `-c bedrockModelId=...`
- Um **endereço de teste** para receber os pagamentos do seller
  (`sellerPayTo`). É a conta que aparece nas evidências como destino dos
  pagamentos x402. Nunca uma private key — só o endereço `0x…`.

## 1. SellerStack

```bash
cd infra
npx cdk deploy SellerStack \
  -c sellerPayTo=0xSEU_ENDERECO_DE_TESTE \
  -c facilitatorUrl=https://x402.org/facilitator
```

Anote o output **`SellerApiUrl`** (ex.: `https://abc.execute-api.us-east-1.amazonaws.com`).

Smoke test (rotas pagas devem responder `402`):

```bash
curl -i -X POST $SELLER_API/rede-economica/cotacoes \
  -H 'content-type: application/json' -d '{"destino":"São Paulo","prazo":"2026-12-20"}'
```

## 2. BuyerStack

```bash
npx cdk deploy BuyerStack \
  -c sellerUrl=$SELLER_API \
  -c sellerPayTo=0xSEU_ENDERECO_DE_TESTE
```

Outputs a anotar: **`BuyerApiUrl`**, **`UserPoolId`**, **`UserPoolClientId`**,
**`CarteiraKeyArn`**.

Derive o endereço público da carteira (a chave privada nunca sai do KMS):

```bash
aws kms get-public-key --key-id <CarteiraKeyArn> --query PublicKey --output text
# converta o DER → endereço com buyer/src/carteira.ts (publicKeyDoDer + enderecoDe),
# ou rode um script node que importe essas funções.
```

## 3. Faucet (issue #8)

Com o `BUYER_ADDRESS` em mãos, abasteça USDC na **Base Sepolia**
(`eip155:84532`) por um faucet de testnet. Confirme o saldo no
`https://sepolia.basescan.org/address/<BUYER_ADDRESS>`.

## 4. Usuário Cognito (somente convite)

Self-signup está desligado. Crie o usuário de evidência manualmente:

```bash
aws cognito-idp admin-create-user \
  --user-pool-id <UserPoolId> \
  --username seu@email.com \
  --user-attributes Name=email,Value=seu@email.com Name=email_verified,Value=true
# defina a senha permanente pelo e-mail de convite ou:
aws cognito-idp admin-set-user-password \
  --user-pool-id <UserPoolId> --username seu@email.com \
  --password 'SenhaForte!123' --permanent
```

## 5. FrontendStack

```bash
# configure o frontend com os valores reais
cat > ../frontend/.env <<EOF
VITE_BUYER_API_URL=$BUYER_API_URL
VITE_COGNITO_USER_POOL_ID=<UserPoolId>
VITE_COGNITO_CLIENT_ID=<UserPoolClientId>
VITE_COGNITO_DOMAIN=<domínio do pool, se usar Hosted UI>
EOF
npm run build -w frontend          # na raiz do monorepo
cd infra && npx cdk deploy FrontendStack
aws s3 sync ../frontend/dist s3://<SiteBucketName> --delete
```

Output: **`SiteUrl`** (CloudFront).

## 6. Teste end-to-end (serviços locais desligados)

1. Abra `SiteUrl`, faça login com o usuário convidado.
2. Evidência de acesso (#22): `curl $BUYER_API/...` **sem token → 401**; repita
   com `Authorization: Bearer <id_token>` do login → 200.
3. Cenários (#23): compre só com dados gratuitos, compre útil (paga), e tarefa
   com teto insuficiente (deve recusar **antes** de assinar).
4. Confirme as transações no BaseScan e guarde os hashes em `docs/evidencias/`.

## Rollback / destruição

`npx cdk destroy --all` ao final da demo (buckets e pools têm
`RemovalPolicy.DESTROY` + `autoDeleteObjects`, então limpam sozinhos).
