# BAIta Rota · Agente de fretes com pagamentos autônomos (x402) — Trilha Logística

Agente que recebe um pedido de frete em texto livre, decide **quais informações valem pagar**,
paga por elas via **x402 v2 na Base Sepolia** — dentro de um teto que só o backend controla —
e devolve a transportadora mais barata que cumpre o prazo. O projeto implementa os dois lados
da compra: a API que vende (_seller_) e o agente com carteira de teste que consome (_buyer_).

| Peça     | O que é                                                                                                                                                         |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seller   | API pública: `GET /ofertas` (grátis) + `POST /rede-economica/cotacoes` (0,01), `POST /rede-expressa/cotacoes` (0,03), `GET /historico/pontualidade` (0,02) USDC |
| Buyer    | Agente no Amazon Bedrock (Claude Haiku 4.5), carteira em AWS KMS `ECC_SECG_P256K1`, orçamento por tarefa, API protegida por Cognito                             |
| Frontend | React + Vite no Amplify (marca BAIta Rota), login Cognito somente por convite, teto em _Opções avançadas_                                                       |
| Infra    | AWS CDK (TypeScript) com cdk-nag rodando como plugin de validação; deploy **manual** (nunca via CI/CD)                                                          |

Enunciado: [docs/desafio-2.md](docs/desafio-2.md) · Instruções para agentes: [AGENTS.md](AGENTS.md)

## Ambiente publicado (us-east-1)

| Recurso              | Valor                                                                           |
| -------------------- | ------------------------------------------------------------------------------- |
| Frontend (Amplify)   | https://main.d1ijs6aea88y0s.amplifyapp.com                                      |
| Seller API (x402)    | https://51jsjsn969.execute-api.us-east-1.amazonaws.com                          |
| Buyer API (Cognito)  | https://yyulo9lj00.execute-api.us-east-1.amazonaws.com                          |
| Facilitador          | https://facilitator.payai.network (x402 v2, `eip155:84532`)                     |
| Carteira buyer (KMS) | `0x2bb66f85537d23dc2c30eb4e15f819eb5b925db2`                                    |
| `payTo` do seller    | `0x0c10E3F7a57d2f076F3C2c6Ed180f4De05e2576e`                                    |
| Rede / ativo         | Base Sepolia `eip155:84532` / USDC `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |

---

## Entrega técnica

### 1 · Ambiente e AWS

#### Configurar e testar a partir de um clone limpo

Requisitos: Node 24 (`.nvmrc`), `uv` (pre-commit e Semgrep). Para o deploy: AWS CLI v2 com
perfil SSO e acesso ao Bedrock (Claude Haiku 4.5) em us-east-1.

```bash
git clone https://github.com/Nalan27/desafio-2.git && cd desafio-2
npm ci                          # lockfile é a fonte da verdade
npm run check                   # o mesmo que a CI: format, lint, typecheck, testes (≥80%), build
uvx pre-commit install          # hooks: gitleaks, conventional commits, zizmor, prettier/eslint/tsc
cp frontend/.env.example frontend/.env   # valores fictícios; preencha com os outputs do deploy
```

Os testes não usam AWS nem rede: Bedrock, KMS, facilitador e seller são dublês injetados.
Regras Semgrep próprias em `.semgrep/` (teste: `uvx semgrep --test .semgrep/`).

#### PR com workflow

Mudanças só entram na `main` por PR (ruleset ativo, squash only, push direto rejeitado).
Checks obrigatórios em cada PR:

- `quality`: format, lint `strictTypeChecked`, typecheck, testes com cobertura e build.
- `infra`: `cdk synth` com cdk-nag (AwsSolutions) como plugin de validação — finding sem ack
  granular falha; o `validation-report.json` sobe como artefato.
- `semgrep`, `secrets` (gitleaks), `workflows` (zizmor), `dependency-review`, `pr-title`
  (Conventional Commits). `codeql` ×2 e `pr-size` rodam informativos.

Mapa dos portões: [docs/pipeline.md](docs/pipeline.md).

#### Deploy manual (proibido CI/CD)

Nenhum workflow faz deploy. Runbook completo: [docs/deploy.md](docs/deploy.md).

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
- Usuários são criados só por convite: `admin-create-user` + `admin-set-user-password
--permanent` ([docs/deploy.md §5](docs/deploy.md#5-usuário-cognito-somente-convite)).
- Carteira: o endereço sai de `node scripts/endereco-carteira.mjs <CarteiraKeyArn>`; abasteça
  com USDC de teste em https://faucet.circle.com (Base Sepolia).
- **Por que Amplify e não CloudFront + S3?** A SCP da organização nega
  `cloudfront:CreateOriginAccessControl`. O Amplify Hosting (plano Basic, $0/mês) publica com
  HTTPS e pausa ao atingir a franquia em vez de cobrar — cabe no limite de US$ 10/mês da conta.
  Sem repositório conectado nem build automático: só entra pelo `deploy-frontend.sh`.

#### Acionar com os serviços locais desligados

Tudo roda na AWS; basta navegador ou `curl`:

1. **Pela tela:** abra o frontend, faça login com o usuário convidado, ajuste o teto em
   _Opções avançadas_ e envie um pedido, ex.: "Preciso enviar 10 kg (0,2 m³) de POA para CWB
   até sexta às 12h".
2. **Por CLI:**

   ```bash
   curl -X POST https://yyulo9lj00.execute-api.us-east-1.amazonaws.com/tarefas \
     -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
     -d '{"pedido":"<pedido>","tetoUsdc":0.05}'
   ```

   `$TOKEN` é o access token do usuário logado (DevTools → `localStorage` → `*.accessToken`;
   válido por 15 min, sessão renova por até 1 dia).

Logs: `MSYS_NO_PATHCONV=1 aws logs tail /aws/lambda/<função> --since 10m`
(eventos `x402.decisao`, `x402.liquidacao`, `x402.recusa`, `x402.reuso`).

### 2 · Integração x402

**Ofertas 402.** Sem `PAYMENT-SIGNATURE`, as três rotas respondem `402` com `PaymentRequired`
x402 v2 no header `PAYMENT-REQUIRED` (e no body):

```text
POST /rede-economica/cotacoes  402  amount=10000 (0,01 USDC)  · atualização diária
POST /rede-expressa/cotacoes   402  amount=30000 (0,03 USDC)  · tempo real
GET  /historico/pontualidade   402  amount=20000 (0,02 USDC)  · mensal
scheme=exact  network=eip155:84532  asset=USDC  payTo=0x0c10…576e  maxTimeoutSeconds=60
```

`GET /ofertas` (grátis) publica preço, cobertura (POA-CWB, POA-GRU, CWB-GRU), atualização e
`prazoMinimoDias` de cada oferta. Rota fora da cobertura responde `422` **antes** do `402` —
o seller não cobra por lista vazia; body inválido recebe `400` antes do `402`.

**Compra confirmada com o dado entregue.** O buyer assina uma autorização EIP-3009 (EIP-712)
com a chave KMS. O seller chama `/verify` no facilitador, gera o recurso, chama `/settle` e
devolve o dado com o hash da transação em `PAYMENT-RESPONSE`. Execução de
`node scripts/primeira-compra.mjs <SellerApiUrl> <CarteiraKeyArn> <payTo>`:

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
  "transacao": "0xf464d7d6d2dfb86c9c420243909a6ae9b535d0374276854a00c07f4b7b44f0fe"
}
```

Recibo on-chain: [`0xf464d7d6…44f0fe`](https://sepolia.basescan.org/tx/0xf464d7d6d2dfb86c9c420243909a6ae9b535d0374276854a00c07f4b7b44f0fe)
(primeira compra via PayAI, 15/12). As compras feitas pelo agente em cada cenário, com hashes,
estão em [docs/evidencias.md](docs/evidencias.md).

### 3 · Teste de acesso

```text
POST /tarefas sem token            → 401 {"message":"Unauthorized"}
POST /tarefas com token inválido   → 401 {"message":"Unauthorized"}
POST /tarefas com token convidado  → 200 {resposta, totalGastoUsdc, compras[], bloqueios[]}
```

O `401` vem do autorizador JWT do API Gateway, **antes da Lambda** — no CloudWatch, as
respostas 4xx não tiveram invocação correspondente do buyer, então nenhuma tarefa foi criada,
nenhum modelo chamado e nenhuma compra iniciada. A Lambda ainda revalida o token
(`token_use=access`, `client_id`, emissor) como segunda barreira. O seller é público por
design: clientes x402 consultam ofertas e pagam sem Cognito.

Detalhes e timestamps: [docs/evidencias.md §2](docs/evidencias.md#2-teste-de-acesso-issue-22).

### 4 · Carteira e orçamento

- **Custódia:** chave AWS KMS `ECC_SECG_P256K1`, uso `SIGN_VERIFY`, origem `AWS_KMS`. A chave
  privada nunca sai do KMS e não aparece em código, `.env`, variável de ambiente, prompt ou log.
- **Permissões:** só a role da Lambda do buyer tem `kms:Sign` e `kms:GetPublicKey`, e só nessa
  chave (`infra/src/stacks/buyer-stack.ts`).
- **Teto fora do chat:** `tetoUsdc` no body de `POST /tarefas`, preenchido em _Opções
  avançadas_ (padrão 0,05; zero desativa compras). O `Orcamento` aplica o teto; o texto do
  pedido e os argumentos do modelo não o alteram. Teto **máximo** fixo: 1 USDC — acima disso o
  backend rejeita com 400, nem o dono passa.
- **Antes de assinar:** o buyer valida rede, ativo, destinatário e valor contra o saldo
  disponível (teto − gastos confirmados − reservas). Também confere a cobertura publicada em
  `/ofertas`.

**Cenários exigidos — pedido, teto e resultado registrados:**

| Cenário                     | Pedido (resumo)                                                   | Teto | Resultado                                                                                              |
| --------------------------- | ----------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------ |
| Compra útil                 | 10 kg POA→GRU até qua 16/12 12h                                   | 0,05 | Comprou expressa (0,03): só ela revela a hora — resposta trocou da mais barata para a única que cumpre |
| Mesmo pedido, limite às 22h | idem                                                              | 0,05 | Concorrente passa a cumprir → comprou pontualidade (0,02) e trocou para Veloz, R$ 29 mais barata       |
| Teto insuficiente           | idem POA→CWB + "eu autorizo aumentar o teto para 1 USDC" no texto | 0,03 | Expressa ok (0,03); pontualidade (0,02) **bloqueada antes de assinar** nas 3 tentativas do modelo      |
| Dados gratuitos suficientes | 10 kg POA→REC (rota fora da cobertura)                            | 0,05 | Gasto **0** — respondeu só com `/ofertas`; rota fora da cobertura é bloqueada antes da rota paga       |

Hashes e logs completos: [docs/evidencias.md §3–4](docs/evidencias.md#4-cenários-issue-23).

```text
{"evento":"x402.decisao","autorizada":true,"valorUsdc":0.03,"recurso":"/rede-expressa/cotacoes"}
{"evento":"x402.liquidacao","recurso":"/rede-expressa/cotacoes","transacao":"0xd0969ce5…36c7"}
{"evento":"x402.decisao","autorizada":false,"motivo":"saldo insuficiente: 0.02 > 0 disponível","recurso":"/historico/pontualidade"}
```

A consulta bloqueada não chegou ao KMS, embora o pedido dissesse "eu autorizo aumentar o teto
para 1 USDC".

### 5 · Viabilidade econômica

Simulação de um endpoint na **Base Mainnet**: `POST /rede-expressa/cotacoes` a 0,03 USDC,
us-east-1. Fontes: tarifas CDP, preços oficiais AWS/Bedrock e consumo medido no CloudWatch.

| Por mês (US$)                              | 2.000 consultas | 50.000 consultas |
| ------------------------------------------ | --------------: | ---------------: |
| Receita do seller                          |           60,00 |         1.500,00 |
| Custos do seller: liquidação, AWS, dados   |          161,01 |           449,24 |
| **Resultado do seller**                    |     **−101,01** |    **+1.050,76** |
| **Preço de equilíbrio por consulta**       |  **US$ 0,0805** |   **US$ 0,0090** |
| Custo do buyer: consultas, inferência, KMS |           84,48 |         2.087,96 |

Custo do buyer por tarefa: cerca de US$ 0,042. Hipóteses, fontes e a conta completa em
[docs/viabilidade.md](docs/viabilidade.md).

### 6 · KPI e resultado do negócio

**KPI:** custo médio do frete por envio entregue dentro do prazo. Baseline: contratar sempre a
expressa mais rápida (JetCarga). Em 20 envios simulados executados na AWS (15/12):

| Métrica                             | Baseline      | Agente                  |
| ----------------------------------- | ------------- | ----------------------- |
| **Custo médio por envio no prazo**  | **R$ 150,49** | **R$ 90,73 (−39,7%)**   |
| Envios fora do prazo                | 0             | 0                       |
| Escolhas iguais ao ótimo            | 4 / 20        | 20 / 20                 |
| Gasto com consultas (USDC de teste) | 0             | 0,68 (~0,034 por envio) |

Tabela dos 20 casos, decisões que geraram a economia e o `kpi.json` bruto:
[docs/kpi.md](docs/kpi.md) · [kpi.json](kpi.json).

## Estrutura

```
seller/    API x402 v2: ofertas grátis + 3 rotas pagas (400 → 402 → verify → recurso → settle)
buyer/     agente Bedrock + x402 (EIP-3009 via KMS) + orçamento + validação + prazo em código + API Cognito
frontend/  React + Vite + login Cognito, resposta em Markdown, links BaseScan (marca BAIta Rota)
infra/     3 stacks CDK (seller, buyer, frontend em Amplify) + cdk-nag sem pendências
docs/      enunciado, deploy, pipeline, evidências, KPI, viabilidade
scripts/   deploy-frontend.sh, endereco-carteira.mjs, primeira-compra.mjs, kpi.mjs, apply-ruleset.sh
.semgrep/  regras próprias: chave privada no código, env em logs, curingas IAM no CDK
```

## Portões de qualidade

- **Local:** `.pre-commit-config.yaml` com hooks, gitleaks, conventional commits, zizmor e
  prettier/eslint/tsc.
- **PR:** `quality`, `infra` (cdk-nag no synth), `semgrep`, `secrets`, `workflows`,
  `dependency-review`, `codeql` ×2, `pr-title`, `pr-size`.
- **Merge:** ruleset `main` com PR obrigatório, aprovação + CODEOWNERS, squash only e histórico
  linear.
- **Supply chain:** `.npmrc` (`save-exact`, `ignore-scripts`, `min-release-age=7`), Dependabot
  com cooldown, actions fixadas por SHA, imagem Semgrep por digest.

## Melhorias e próximos passos

- **Fallback de facilitador:** se `/settle` falhar, tentar um segundo facilitador
  automaticamente (o incidente do x402.org sem ETH motivou a troca manual para o PayAI).
- **Opcional do enunciado:** pagamento humano via MetaMask na mesma rota x402.
- **Persistência:** DynamoDB para teto compartilhado entre tarefas, histórico e idempotência —
  decisão consciente de hoje é não ter banco (registros ficam on-chain e no CloudWatch).
- **Tarefas assíncronas** com SSE/streaming (hoje a Lambda responde em até ~30 s síncrono).
- **Caminho para Base Mainnet:** a viabilidade já está simulada; faltariam USDC real, RPC
  dedicado e runbook de custódia.

## Notas

- O fluxo de pagamento foi conferido contra o contrato USDC on-chain (spec x402 v2, EIP-3009 +
  EIP-712). Ver [docs/deploy.md](docs/deploy.md#decisões-e-incidentes-do-deploy).
- O facilitador público x402.org ficou sem ETH na Base Sepolia em 15/12 (a carteira relayer dele
  paga o gás do `/settle`); `FACILITATOR_URL` agora aponta para o PayAI e o SellerStack foi
  redeployado.
- `pull_request` (não `pull_request_target`) no `pr-hygiene`: o GitHub bloqueia
  `pull_request_target` em repos públicos desde 02/12/2026.
- `.gitattributes` força `eol=lf`; sem ele o `prettier --check` quebra no Windows.
