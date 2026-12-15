# Deploy manual na AWS (issue #21)

Deploy **sempre manual** — nunca via CI/CD. Execute cada passo no seu terminal
com credenciais AWS próprias (`aws configure` ou SSO). Região: `us-east-1`.

## Ambiente publicado (14/12/2026)

| Recurso                      | Valor                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------- |
| Frontend (Amplify)           | https://main.d1ijs6aea88y0s.amplifyapp.com                                      |
| Seller API (pública, x402)   | https://51jsjsn969.execute-api.us-east-1.amazonaws.com                          |
| Buyer API (token Cognito)    | https://yyulo9lj00.execute-api.us-east-1.amazonaws.com                          |
| Carteira do buyer (KMS)      | `0x2bb66f85537d23dc2c30eb4e15f819eb5b925db2`                                    |
| `payTo` do seller (MetaMask) | `0x0c10E3F7a57d2f076F3C2c6Ed180f4De05e2576e`                                    |
| User Pool / App client       | `us-east-1_iZEmzy6G6` / `3i46loqoh089k5i206ma671d6`                             |
| Rede / ativo                 | Base Sepolia `eip155:84532` / USDC `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |

## Pré-requisitos

- Node 24 (`nvm use`), AWS CLI, Python 3 (gera o zip do frontend), `npm ci`
- `npx cdk bootstrap` uma vez por conta/região
- **Bedrock**: acesso ao modelo habilitado. Padrão
  `us.anthropic.claude-haiku-4-5-20251001-v1:0`; outro via `-c bedrockModelId=...`
- Um **endereço de teste** para receber os pagamentos (`sellerPayTo`) — só o
  endereço `0x…`, nunca a private key
- No Git Bash (Windows), use `MSYS_NO_PATHCONV=1` em comandos com caminhos
  `/aws/...` (ex.: `aws logs tail`), senão o shell os converte em caminhos do Windows

As Lambdas são `NodejsFunction`: o CDK empacota `seller/src/lambda.ts` e
`buyer/src/lambda.ts` com esbuild no synth (não precisa de `dist/` prévio).

## Contextos do CDK

Todos os deploys usam os mesmos `-c` (valores públicos, nenhum segredo):

```bash
cd infra && npm run build
CTX="-c sellerPayTo=0xSEU_ENDERECO_DE_TESTE \
     -c facilitatorUrl=https://facilitator.payai.network \
     -c sellerUrl=<SellerApiUrl> \
     -c frontendUrl=<SiteUrl>"
```

`sellerUrl` e `frontendUrl` só existem depois dos passos 1 e 4 — no primeiro
deploy do buyer deixe `frontendUrl` de fora e redeploye o buyer após o passo 4
(é a origem liberada no CORS).

## 1. SellerStack

```bash
npx cdk deploy SellerStack $CTX
```

Output **`SellerApiUrl`**. Smoke test: `GET /ofertas` responde 200 (grátis) e as
rotas pagas respondem `402` com o `payTo` configurado:

```bash
curl -s $SELLER/ofertas
curl -si -X POST $SELLER/rede-economica/cotacoes -H 'content-type: application/json' -d '{}'
```

## 2. BuyerStack

```bash
npx cdk deploy BuyerStack $CTX
```

Outputs: **`BuyerApiUrl`**, **`UserPoolId`**, **`UserPoolClientId`**, **`CarteiraKeyArn`**.
`GET/POST` sem token → `401`. Endereço da carteira (a chave privada nunca sai do KMS):

```bash
npm run build -w buyer && node scripts/endereco-carteira.mjs <CarteiraKeyArn>
```

## 3. Faucet (issue #8)

Em https://faucet.circle.com escolha **Base Sepolia / USDC** e cole o endereço
da **carteira do buyer** (não o `payTo`). Não precisa de ETH: no esquema
`exact` do x402 o facilitador paga o gás.

## 4. FrontendStack (Amplify Hosting)

```bash
npx cdk deploy FrontendStack      # outputs: AmplifyAppId, SiteUrl
```

Preencha `frontend/.env` (gitignored) com `VITE_BUYER_API_URL`,
`VITE_USER_POOL_ID`, `VITE_USER_POOL_CLIENT_ID` e publique:

```bash
scripts/deploy-frontend.sh <AmplifyAppId>
```

Depois redeploye o buyer com `-c frontendUrl=<SiteUrl>` (CORS).

## 5. Usuário Cognito (somente convite)

```bash
aws cognito-idp admin-create-user --user-pool-id <UserPoolId> \
  --username voce@exemplo.com --message-action SUPPRESS \
  --user-attributes Name=email,Value=voce@exemplo.com Name=email_verified,Value=true
aws cognito-idp admin-set-user-password --user-pool-id <UserPoolId> \
  --username voce@exemplo.com --password '<senha forte>' --permanent
```

`--permanent` é necessário: o frontend não implementa a troca de senha
temporária (`NEW_PASSWORD_REQUIRED`).

## 6. Primeira compra x402 (issue #13)

Fora do agente, com o mesmo cliente, validação e assinatura KMS do buyer:

```bash
npm run build -w buyer
AWS_REGION=us-east-1 node scripts/primeira-compra.mjs <SellerApiUrl> <CarteiraKeyArn> <sellerPayTo>
```

Imprime as cotações compradas e o link do BaseScan. Primeira compra: 0,01 USDC,
[`0x671ed47f…4c77`](https://sepolia.basescan.org/tx/0x671ed47f1a704120bebf466acb1fa0a6595cffbfccf08d637fc03960233a4c77).

## 7. Teste end-to-end (serviços locais desligados)

1. Abra o `SiteUrl` e faça login com o usuário convidado.
2. Evidência de acesso (#22): `POST /tarefas` sem token → `401`; pela tela, com token → resultado.
3. Cenários (#23): dados gratuitos bastam, compra útil e teto insuficiente
   (recusa **antes** de assinar). Guarde os hashes do BaseScan em `docs/evidencias/`.

Logs: `MSYS_NO_PATHCONV=1 aws logs tail /aws/lambda/<função> --since 10m`.

## Como o pagamento x402 funciona (spec v2, scheme `exact`, EIP-3009)

1. Buyer pede a rota paga → seller responde `402` com `PaymentRequired` no header
   `PAYMENT-REQUIRED` (base64) e no body: `amount` em unidades atômicas (`10000` = 0,01 USDC),
   `asset` USDC, `payTo`, `maxTimeoutSeconds: 60`, `extra: { name: "USDC", version: "2" }`.
2. Buyer valida rede, ativo, destinatário e valor contra o saldo do teto (`validacao.ts`) —
   **antes** de assinar.
3. Buyer monta a `TransferWithAuthorization` (EIP-3009), calcula o digest EIP-712 e assina
   com a chave KMS (`x402.ts` + `carteira.ts`); envia em `PAYMENT-SIGNATURE` (base64).
4. Seller confere se o `accepted` é a exigência anunciada, valida o pedido (inválido → 400,
   sem cobrança), chama `/verify` no facilitador, gera o recurso, chama `/settle` e responde
   200 com `PAYMENT-RESPONSE` (hash da transação). O facilitador paga o gás.

Domain separator e typehash foram conferidos contra o contrato USDC na Base Sepolia
(`DOMAIN_SEPARATOR()` e `TRANSFER_WITH_AUTHORIZATION_TYPEHASH()`) e viraram teste de
regressão em `buyer/test/x402.test.ts`.

## Decisões e incidentes do deploy

- **Frontend em Amplify, não CloudFront.** A SCP da organização nega
  `cloudfront:CreateOriginAccessControl`, então S3 + CloudFront (OAC) falhou.
  O desafio só exige o frontend publicado na AWS com login e deploy manual —
  sem serviço específico. O Amplify Hosting roda no **plano Basic ($0/mês)**:
  ao atingir uma franquia o recurso pausa em vez de cobrar, o que cabe no
  limite de **US$ 10/mês** da conta. O app não tem repositório conectado nem
  build automático (`enableAutoBuild: false`): o conteúdo só entra pelo
  `scripts/deploy-frontend.sh`.
- **Faucet:** 20 USDC chegaram primeiro na MetaMask (`payTo`) por engano; o buyer foi
  abastecido em seguida com outros 20 USDC. A MetaMask fica com saldo para o opcional #28.
- **Custo estimado do mês:** ~US$ 2–3 (KMS ~US$ 1 pela chave assimétrica,
  Bedrock em centavos por tarefa, Lambda/API Gateway/Cognito no volume da demo).
- **Bucket de assets do bootstrap apagado** (CloudTrail, 13/12 22:55 BRT) fora do
  CloudFormation; `cdk deploy` falhava com `No bucket named cdk-hnb659fds-assets-…`.
  Recriado à mão com a mesma configuração do template do bootstrap (SSE-KMS,
  bloqueio público, versionamento, lifecycle, política somente SSL).
- **Bugs que só apareceram na AWS** (corrigidos):
  - Lambdas não carregavam (`Cannot use import statement outside a module`): o
    `dist/` subia sem `package.json` com `"type": "module"` → `NodejsFunction` (esbuild).
  - Access token do Cognito não tem `aud` (tem `client_id`): a validação por
    `audience` recusaria todo login → valida `token_use` + `client_id`.
  - Sem CORS na API do buyer, o preflight caía no authorizer (401) → `corsPreflight`
    com a origem do Amplify e métodos explícitos (`GET`/`POST`, não `ANY`).
  - Timeout padrão de 3 s → buyer 29 s (limite do HTTP API é 30 s), seller 20 s
    (a liquidação espera confirmação on-chain).
  - Regra SPA do Amplify com `\.` virando `.` em string TS → `String.raw`.
  - Bedrock negado: o inference profile `us.anthropic…` invoca o foundation model **sem**
    o prefixo `us.` → a policy libera `foundation-model/anthropic.claude-haiku-4-5…`.
  - **Pagamento x402 era placeholder** (buyer assinava 32 bytes do JSON; seller sem
    `/settle`, `maxAmountRequired: "0.01"` em vez de `amount` atômico). Reimplementado
    seguindo a spec v2 — ver seção acima.
  - Horários das cotações em UTC (`toISOString`) e Lambda em UTC: o modelo errava o prazo
    ("sexta 2h não cumpre sexta 12h"). Agora `TZ=America/Sao_Paulo` nas Lambdas, horários
    com offset (`…-03:00`) e o agente recebe "Agora" em Brasília.
  - Frontend: "There is already a signed in user" ao recarregar → restaura a sessão do
    Amplify e faz `signOut` antes de um novo login.
  - Preview do navegador em `127.0.0.1:<porta>` não está no CORS do buyer: teste local só
    em `http://localhost:5173` (ou direto no Amplify).

## Destruição

`npx cdk destroy --all` ao final. A chave KMS entra em exclusão agendada
(7–30 dias) e para de cobrar. O app Amplify é removido com a `FrontendStack`.
