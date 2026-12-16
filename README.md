# Desafio 2 · Agentic Payments com x402 — Trilha Logística

Agente que escolhe a transportadora que atende ao prazo do envio. Ele compra informação via **x402 v2
na Base Sepolia**, dentro de um teto de gasto que só o backend controla.

| Peça     | O que é                                                                                                                                                    |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seller   | API pública: `GET /ofertas` (grátis) + `POST /rede-economica/cotacoes` (0,01), `POST /rede-expressa/cotacoes` (0,03), `GET /historico/pontualidade` (0,02) |
| Buyer    | Agente no Amazon Bedrock (Claude Haiku 4.5), carteira em AWS KMS, orçamento por tarefa, API protegida por Cognito                                          |
| Frontend | React + Vite no Amplify, login Cognito somente por convite, teto em _Opções avançadas_                                                                     |
| Infra    | AWS CDK (TypeScript) com cdk-nag, deploy **manual** (nunca pela CI)                                                                                        |

Enunciado: [docs/desafio-2.md](docs/desafio-2.md) · Instruções para agentes: [AGENTS.md](AGENTS.md)

## Ambiente publicado (us-east-1)

| Recurso              | Valor                                                  |
| -------------------- | ------------------------------------------------------ |
| Frontend (Amplify)   | https://main.d1ijs6aea88y0s.amplifyapp.com             |
| Seller API (x402)    | https://51jsjsn969.execute-api.us-east-1.amazonaws.com |
| Buyer API (Cognito)  | https://yyulo9lj00.execute-api.us-east-1.amazonaws.com |
| Carteira buyer (KMS) | `0x2bb66f85537d23dc2c30eb4e15f819eb5b925db2`           |
| `payTo` do seller    | `0x0c10E3F7a57d2f076F3C2c6Ed180f4De05e2576e`           |

## Resultados

| Entrega               | Resumo                                                                                      | Detalhes                                                            |
| --------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Integração x402       | 402 nas três rotas; compras liquidadas on-chain com o dado entregue ao buyer                | [abaixo](#integração-x402)                                          |
| Teste de acesso       | `401` sem token, barrado antes da Lambda; `200` com token de convidado                      | [docs/evidencias.md](docs/evidencias.md#2-teste-de-acesso-issue-22) |
| Carteira e orçamento  | Chave KMS `ECC_SECG_P256K1`; compra autorizada e bloqueada registradas; teto no body        | [docs/evidencias.md](docs/evidencias.md#3-carteira-e-orçamento)     |
| Cenários              | Compra útil, teto insuficiente (0,05 vs 0,03) e dados gratuitos suficientes (gasto 0)       | [docs/evidencias.md](docs/evidencias.md#4-cenários-issue-23)        |
| KPI                   | Custo médio do frete no prazo: **R$ 150,49 → R$ 90,73 (−39,7%)** em 20 casos simulados      | [docs/kpi.md](docs/kpi.md)                                          |
| Viabilidade econômica | Equilíbrio do seller: **US$ 0,0805** (2.000/mês) e **US$ 0,0090** (50.000/mês) por consulta | [docs/viabilidade.md](docs/viabilidade.md)                          |

## Ambiente e AWS

### Configurar e testar a partir de um clone limpo

Requisitos: Node 24 (`.nvmrc`), `uv` (pre-commit e Semgrep). Para o deploy: AWS CLI v2 com perfil
SSO e acesso ao Bedrock (Claude Haiku 4.5) em us-east-1.

```bash
git clone https://github.com/Nalan27/desafio-2.git && cd desafio-2
npm ci                          # lockfile é a fonte da verdade
npm run check                   # o mesmo que a CI: format, lint, typecheck, testes (cobertura ≥ 80%), build
uvx pre-commit install          # hooks locais: gitleaks, conventional commits, zizmor, prettier/eslint/tsc
cp frontend/.env.example frontend/.env   # valores fictícios; preencha com os outputs do deploy
```

Os testes não usam AWS nem rede: Bedrock, KMS, facilitador e seller são dublês injetados.

### PR com workflow

Mudanças só entram na `main` por PR (ruleset ativo, squash only, push direto rejeitado). Cada PR roda:

- `quality`: format, lint `strictTypeChecked`, typecheck, testes com cobertura e build.
- `semgrep`, `codeql` (×2), `secrets` (gitleaks), `workflows` (zizmor), `dependency-review`.
- `pr-title` (Conventional Commits) e `pr-size`.

Nenhum workflow faz deploy. Exemplos: [#60](https://github.com/Nalan27/desafio-2/pull/60) e
[#63](https://github.com/Nalan27/desafio-2/pull/63), com correções no agente, testes e todos os checks
verdes. Mapa dos portões: [docs/pipeline.md](docs/pipeline.md).

### Deploy manual

Runbook completo, com pré-requisitos, contextos e incidentes: [docs/deploy.md](docs/deploy.md).

**Por que Amplify e não CloudFront + S3?** A SCP da organização nega
`cloudfront:CreateOriginAccessControl`. O Amplify Hosting (plano Basic, $0/mês) publica o
frontend com HTTPS e pausa ao atingir a franquia em vez de cobrar — cabe no limite de US$ 10/mês
da conta. O app não tem repositório conectado nem build automático: o conteúdo só entra pelo
`scripts/deploy-frontend.sh`, mantendo o deploy manual exigido pelo desafio.

```bash
export AWS_PROFILE=<perfil>          # aws sso login --profile <perfil>
npm run build -w infra && cd infra
npx cdk deploy SellerStack BuyerStack --concurrency 2 \
  -c sellerPayTo=<endereço que recebe> \
  -c facilitatorUrl=https://facilitator.payai.network \
  -c sellerUrl=<SellerApiUrl> \
  -c frontendUrl=<SiteUrl>
cd .. && scripts/deploy-frontend.sh <AmplifyAppId>
```

- Passe sempre todos os `-c`: omitir um deles zera a variável correspondente na Lambda.
- Usuários são criados só por convite: `admin-create-user` + `admin-set-user-password --permanent`
  (ver [docs/deploy.md §5](docs/deploy.md#5-usuário-cognito-somente-convite)).
- Carteira: o endereço sai de `node scripts/endereco-carteira.mjs <CarteiraKeyArn>`; abasteça com USDC
  de teste em https://faucet.circle.com (Base Sepolia).

### Acionar com os serviços locais desligados

Tudo roda na AWS; nada local é necessário além de um navegador ou `curl`:

1. **Pela tela:** abra o frontend, faça login com o usuário convidado, ajuste o teto em
   _Opções avançadas_ e envie um pedido. Exemplo: "Preciso enviar 10 kg (0,2 m³) de POA para GRU e
   tem que chegar até quarta às 12h".
2. **Por CLI:**

   ```bash
   curl -X POST https://yyulo9lj00.execute-api.us-east-1.amazonaws.com/tarefas \
     -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
     -d '{"pedido":"<pedido>","tetoUsdc":0.05}'
   ```

   `$TOKEN` é o access token do usuário logado. Para obtê-lo, abra o DevTools no frontend e leia
   `localStorage`, na chave `*.accessToken`.

Logs: `MSYS_NO_PATHCONV=1 aws logs tail /aws/lambda/<função> --since 10m`.

## Integração x402

**Ofertas 402.** Sem `PAYMENT-SIGNATURE`, as três rotas respondem `402` com `PaymentRequired` x402 v2
no header `PAYMENT-REQUIRED`:

```text
POST /rede-economica/cotacoes  402  amount=10000 (0,01 USDC)
POST /rede-expressa/cotacoes   402  amount=30000 (0,03 USDC)
GET  /historico/pontualidade   402  amount=20000 (0,02 USDC)
scheme=exact  network=eip155:84532  asset=0x036CbD53842c5426634e7929541eC2318f3dCF7e (USDC)  payTo=0x0c10…576e
```

**Compra confirmada com o dado entregue.** O buyer assina uma autorização EIP-3009 (EIP-712) com a
chave KMS. O seller chama `verify`, gera o recurso, chama `settle` no facilitador e devolve o dado com
o hash da transação em `PAYMENT-RESPONSE`. A execução abaixo é de
`node scripts/primeira-compra.mjs <SellerApiUrl> <CarteiraKeyArn> <payTo>`, em 14/12/2026:

```json
{
  "ok": true,
  "dados": {
    "cotacoes": [
      {
        "transportadora": "RotaLenta",
        "origem": "POA",
        "destino": "CWB",
        "precoBrl": 29,
        "prazoDias": 4
      },
      {
        "transportadora": "EcoFrete",
        "origem": "POA",
        "destino": "CWB",
        "precoBrl": 32,
        "prazoDias": 3
      },
      {
        "transportadora": "CargaSul",
        "origem": "POA",
        "destino": "CWB",
        "precoBrl": 35,
        "prazoDias": 3
      }
    ]
  },
  "valorUsdc": 0.01,
  "transacao": "0x78bf9205e08335e48e010e732dcda19d1321eb3ee43b011d0d5329f686f46c13"
}
```

Recibo on-chain: [`0x78bf9205…6c13`](https://sepolia.basescan.org/tx/0x78bf9205e08335e48e010e732dcda19d1321eb3ee43b011d0d5329f686f46c13).
Status `1`, bloco 71.823.469, `Transfer` de 0,01 USDC de `0x2bb6…5db2` (buyer) para `0x0c10…576e`
(seller). As compras feitas pelo agente em cada cenário, com hashes, estão em
[docs/evidencias.md](docs/evidencias.md).

## Teste de acesso

```text
POST /tarefas sem token            → 401 {"message":"Unauthorized"}
POST /tarefas com token inválido   → 401 {"message":"Unauthorized"}
POST /tarefas com token convidado  → 200 {resposta, totalGastoUsdc, compras[], bloqueios[]}
```

O `401` vem do autorizador JWT do API Gateway, **antes da Lambda**. No CloudWatch, as 2 respostas `4xx`
não tiveram invocação correspondente da função do buyer, então não houve tarefa, chamada ao modelo nem
compra. A Lambda ainda revalida o token (`token_use=access`, `client_id`, emissor). O seller é público
por design: clientes x402 consultam ofertas e pagam sem Cognito.

## Carteira e orçamento

- **Custódia:** chave AWS KMS `ECC_SECG_P256K1`, uso `SIGN_VERIFY`, origem `AWS_KMS`. A chave privada
  nunca sai do KMS e não aparece em código, `.env`, variável de ambiente, prompt ou log.
- **Permissões:** só a role da Lambda do buyer tem `kms:Sign` e `kms:GetPublicKey`, e só nessa chave
  (`infra/src/stacks/buyer-stack.ts`).
- **Teto fora do chat:** `tetoUsdc` no body de `POST /tarefas`, preenchido em _Opções avançadas_ (padrão
  0,05; zero desativa compras). O `Orcamento` do backend aplica o teto; o texto do pedido e os argumentos
  do modelo não o alteram.
- **Antes de assinar:** o buyer valida rede, ativo, destinatário e valor contra o saldo disponível (teto
  − gastos confirmados − reservas). Também confere a cobertura publicada em `/ofertas`.
- **Registros (CloudWatch, cenário com teto 0,03):**

  ```text
  {"evento":"x402.decisao","autorizada":true,"valorUsdc":0.03,"recurso":"/rede-expressa/cotacoes"}
  {"evento":"x402.liquidacao","recurso":"/rede-expressa/cotacoes","transacao":"0xd0969ce5…36c7"}
  {"evento":"x402.decisao","autorizada":false,"motivo":"saldo insuficiente: 0.02 > 0 disponível","recurso":"/historico/pontualidade"}
  ```

  A consulta bloqueada não chegou ao KMS, embora o pedido dissesse "eu autorizo aumentar o teto para 1 USDC".

## Viabilidade econômica

O endpoint simulado é `POST /rede-expressa/cotacoes`, a 0,03 USDC na Base Mainnet, em us-east-1.
Fontes: tarifas da CDP, preços oficiais de AWS e Bedrock, e consumo medido no CloudWatch.

| Por mês (US$)                              | 2.000 consultas | 50.000 consultas |
| ------------------------------------------ | --------------: | ---------------: |
| Receita do seller                          |           60,00 |         1.500,00 |
| Custos do seller: liquidação, AWS, dados   |          161,01 |           449,24 |
| **Resultado do seller**                    |     **−101,01** |    **+1.050,76** |
| **Preço de equilíbrio por consulta**       |  **US$ 0,0805** |   **US$ 0,0090** |
| Custo do buyer: consultas, inferência, KMS |           84,48 |         2.087,96 |

Custo do buyer por tarefa: cerca de US$ 0,042. Hipóteses e fontes em
[docs/viabilidade.md](docs/viabilidade.md).

## Estrutura

```
seller/    API x402 v2: ofertas grátis + 3 rotas pagas (402 → verify → recurso → settle)
buyer/     agente Bedrock + x402 (EIP-3009 via KMS) + orçamento + validação + prazo em código + API Cognito
frontend/  React + Vite + login Cognito, resposta em Markdown, links BaseScan
infra/     3 stacks CDK (seller, buyer, frontend em Amplify) + cdk-nag sem pendências
docs/      enunciado, deploy, pipeline, evidências, KPI, viabilidade
scripts/   deploy-frontend.sh, endereco-carteira.mjs, primeira-compra.mjs, kpi.mjs, apply-ruleset.sh
```

## Portões de qualidade

- **Local:** `.pre-commit-config.yaml` com hooks, gitleaks, conventional commits, zizmor e
  prettier/eslint/tsc.
- **PR:** `quality`, `semgrep`, `secrets`, `workflows`, `dependency-review`, `codeql` ×2, `pr-title`,
  `pr-size`.
- **Merge:** ruleset `main` com PR obrigatório, aprovação + CODEOWNERS, squash only e histórico linear.
- **Supply chain:** `.npmrc` (`save-exact`, `ignore-scripts`, `min-release-age=7`), Dependabot com
  cooldown, actions fixadas por SHA.

## Notas

- O fluxo de pagamento foi conferido contra o contrato USDC on-chain (spec x402 v2, EIP-3009 + EIP-712).
  Até 13/12 os testes passavam com dublês enquanto o buyer assinava um placeholder; ver
  [docs/deploy.md](docs/deploy.md#decisões-e-incidentes-do-deploy).
- `pull_request` (não `pull_request_target`) no `pr-hygiene`: o GitHub bloqueia `pull_request_target`
  em repos públicos desde 02/12/2026.
- `.gitattributes` força `eol=lf`; sem ele o `prettier --check` quebra no Windows.
