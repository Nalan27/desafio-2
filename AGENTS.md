# AGENTS.md — instruções para agentes de código

Monorepo TypeScript do desafio **Agentic Payments com x402** (trilha Logística).
Veja `docs/desafio-2.md` (enunciado) e `docs/pipeline.md` (mapa dos portões de qualidade).

## Estrutura

```
seller/    API que vende dados via x402 v2 na Base Sepolia (3 rotas pagas + ofertas gratuitas)
buyer/     Agente (Amazon Bedrock) + carteira em AWS KMS + orçamento por tarefa
frontend/  React + Vite, login Amazon Cognito (somente convite)
infra/     AWS CDK (TypeScript). Deploy SEMPRE manual — proibido via CI/CD
scripts/   utilitários (apply-ruleset.sh, evidências, faucet)
.github/   workflows, ruleset, CODEOWNERS, PR template, dependabot
.semgrep/  regras Semgrep do projeto (+ fixtures de teste)
```

## Comandos

```bash
npm ci                 # instala tudo (lockfile é a fonte da verdade)
npm run check          # o mesmo que a CI: format, lint, typecheck, test, build
npm test               # vitest com cobertura (mínimo 80%)
uvx semgrep --test .semgrep/   # testa as regras Semgrep customizadas
# No Windows, o Semgrep ignora diretórios ocultos no --test; copie .semgrep/
# para um diretório temporário (ex.: /tmp/semgrep-test) e rode lá.
```

Requisitos: Node 24 (`.nvmrc`), `uv` para pre-commit/semgrep.

## Convenções

- **TypeScript strict** (`strictTypeChecked` no ESLint). Sem `any` sem motivo.
- **Conventional Commits** em commits e títulos de PR (validado pelo check `pr-title`).
- Mudanças só entram na `main` **via PR** com todos os checks verdes (ruleset ativo).
  Exceção admin: merge com `--admin` continua passando por PR, nunca por push direto.
- **Nunca** desligar checks, afrouxar ruleset, `.npmrc` ou config de segurança para
  fazer build passar — pare e reporte.
- Comentários só quando agregam; código compacto e idiomático.
- Exceções de scanners sempre no código com motivo:
  `// nosemgrep: <rule-id>`, `# zizmor: ignore[<audit>]`, cdk-nag com ID granular + `reason`.

## Regras de segurança (não negociáveis)

- **Nenhuma chave privada** em código, `.env`, env var em texto claro, Git, prompts ou logs.
  A carteira do buyer assina via **AWS KMS** (`ECC_SECG_P256K1`).
- **O teto de gasto é controlado só pelo backend.** Mensagens de chat e argumentos do
  modelo NÃO podem alterá-lo. Antes de assinar qualquer pagamento x402: validar rede,
  ativo, destinatário e valor contra saldo disponível (teto − gastos − reservas).
- Rotas do buyer exigem token Cognito válido; seller x402 é público por design.
- Deploy na AWS é **manual** (console/CLI/`cdk deploy` no terminal). Workflows fazem
  lint/testes/build — nunca deploy.
- Dependências novas passam por `dependency-review`; versões <7 dias não resolvem
  (`min-release-age=7`).

## Ambiente

Copie os `.env.example` de cada package e preencha com seus valores locais.
Os exemplos usam valores fictícios — nunca committe `.env` real (gitleaks bloqueia).

## Deploy e operação (aprendido no deploy de 13–14/12)

Runbook completo em `docs/deploy.md`. Resumo:

```bash
export AWS_PROFILE=desafio-1           # SSO: aws sso login --profile desafio-1
npm run build -w infra && cd infra
npx cdk deploy SellerStack BuyerStack --concurrency 2 \
  -c sellerPayTo=0x0c10E3F7a57d2f076F3C2c6Ed180f4De05e2576e \
  -c facilitatorUrl=https://facilitator.payai.network \
  -c sellerUrl=https://51jsjsn969.execute-api.us-east-1.amazonaws.com \
  -c frontendUrl=https://main.d1ijs6aea88y0s.amplifyapp.com
cd .. && scripts/deploy-frontend.sh d1ijs6aea88y0s   # frontend no Amplify
```

- Omitir um `-c` no deploy zera a variável correspondente na Lambda — passe sempre todos.
- Verificação real de pagamento: `scripts/primeira-compra.mjs` (gasta 0,01 USDC de teste).
- Logs: `MSYS_NO_PATHCONV=1 aws logs tail /aws/lambda/<função> --since 10m`.
- Orçamento da conta: **US$ 10/mês**. Frontend no Amplify plano Basic ($0); a SCP da
  organização bloqueia CloudFront OAC.

### Armadilhas no Windows (Git Bash)

- `MSYS_NO_PATHCONV=1` para argumentos que começam com `/` (ex.: log groups), mas ele
  quebra caminhos de arquivo locais (`--data-binary @/tmp/...`) — use `cygpath`.
- O AWS CLI devolve `\r\n`: filtre com `tr -d '\r'` antes de usar a saída em variáveis.
- `Compress-Archive` grava `\` nos zips (o Amplify não acha os assets) — gere zip com Python.
- Heredocs muito longos no shell da ferramenta podem ser truncados; para arquivos grandes,
  use a ferramenta de escrita de arquivos.

## Correções de 15/12 (PRs #67, #68, #69 — todos em produção)

Sintoma inicial no frontend: "pagamento rejeitado pelos servidores das transportadoras". Não era saldo.

1. **#67 — Seller cobrava 402 por body inválido** e o buyer assinava à toa. Agora o seller responde
   400 antes do 402; o buyer coage `pesoKg`/`volumeM3` em texto e devolve o motivo ao agente.
2. **#67 — Facilitador x402.org intermitente** (`invalid_exact_evm_transaction_failed` no `/settle`):
   o buyer repete 1 vez com nova assinatura. Visto em produção: falha → `repetir: true` →
   liquidação ok 0,7 s depois, uma única cobrança.
   **15/12 à noite:** virou falha permanente — a carteira relayer do x402.org
   (`0xd407e409...f1bf`, em `/supported` → `signers["eip155:*"]`) ficou sem ETH na Base
   Sepolia e o `/settle` reverte com `gas required exceeds allowance` (o `/verify` continua
   passando). **Trocamos para https://facilitator.payai.network** (sem API key, v2,
   `eip155:84532`); deploy do SellerStack e compra de teste ok
   (`0xf464d7d6…44f0fe`). Para diagnosticar de novo: `curl $FACILITATOR_URL/supported`,
   pegar o signer e conferir o saldo de ETH no sepolia.base.org (`eth_getBalance`).
3. **#68 — Pontualidade comprada duas vezes:** o buyer não mandava `?rota=` (o seller devolvia
   tudo) e o modelo comprava por transportadora. Agora a consulta vai pela rota e o mesmo dado não
   é pago duas vezes na mesma tarefa (`x402.reuso`). A resposta final é cortada a partir do
   primeiro `## ` (o modelo às vezes escreve um preâmbulo).
4. **#69 — Dia da semana errado** ("terça, 16/12"; 16/12/2026 é quarta): o código manda
   `entregaTexto`/`limiteTexto` prontos (`textoBrasilia` em `buyer/src/prazo.ts`) e o prompt manda
   copiar. **Econômica inútil:** o seller publica `prazoMinimoDias` por rota em `/ofertas` e o
   buyer bloqueia em código a econômica quando nem o menor prazo cumpre o `limite`.

Logs úteis: `x402.decisao`, `x402.liquidacao`, `x402.recusa` (status, motivo, tentativa, repetir),
`x402.reuso`.

## Estado atual e próximos passos (15/12, fim da sessão)

- `main` em `15635c1` (#69). SellerStack e BuyerStack deployados com todos os `-c`; frontend sem
  mudanças (não precisa redeploy). `/ofertas` já publica `prazoMinimoDias`.
- **#69 validado em produção (15/12):** POA→CWB "até sexta 12h" → recomendou Veloz expressa,
  "quinta-feira, 17/12 às 11:00" (dia da semana certo), 1 pontualidade + 1 expressa liquidados
  pelo PayAI (`0x43b1d3fd…`, `0x07673ed5…`). Caminho da econômica bloqueada não foi exercido
  (o modelo não tentou — limite folgado).
- **Acks granulares e `AWS::AccountId`:** no synth sem env o finding usa `<AWS::AccountId>`;
  no `cdk deploy` resolve para a conta real — reconhecer as duas formas (ver `buyer-stack.ts`).
  Não usar `Stack.of(this).account` no id: vira token e quebra a chave do metadata
  (`KeyMustResolveToString`); usar `props.env.account` quando definido.
- **Feito nesta sessão (PR feat/endurecer-teto-e-sessao):** teto máximo `TETO_MAXIMO_USDC = '1'`
  no backend (`tetoDoBody` rejeita acima disso), sessão Cognito curta no `UserPoolClient`
  (access/id 15 min, refresh 1 dia — antes: 60 min / 30 dias) e ADR do Amplify no README.
  `cdk deploy BuyerStack` feito em 15/12 — validade de token já valendo em produção.
- **Decisões confirmadas na conversa:** sem banco de dados (orçamento por tarefa vive numa única
  invocação da Lambda; registros ficam on-chain e no CloudWatch). Banco só seria necessário para
  teto entre tarefas, histórico, idempotência de tarefa ou tarefas assíncronas > 30 s.
- **Pipeline alinhada ao repo de referência** (15/12, PR aberto nesta sessão): job `infra` no
  `pr.yml` (`npm run build -w infra` + `npm run synth -w infra` = `cdk synth --quiet`, upload do
  `infra/cdk.out/validation-report.json`); regras Semgrep `cdk-iam-*` portadas com
  `paths.include: /infra/src/` (fixture em `.semgrep/cdk-iam.ts` não é varrido por causa do
  include); acks `AwsSolutions-IAM5` granulares — **o seller não precisa mais de ack IAM5**
  (`createDefaultPolicies: false` no cdk.json elimina o policy de logs; confirmado no
  validation-report), buyer tem 2 acks `Resource::arn:aws:bedrock:*...`; Dependabot ignora major
  de `typescript`; `docs/pipeline.md` corrigido. **Feito:** mergeado no PR #72 e ruleset aplicado
  (`infra` já é check obrigatório na main).
  Descobrir IDs granulares: remover o ack, rodar `cdk synth` e ler o `ruleName` no
  `cdk.out/validation-report.json`.
  Diferenças mantidas vs. referência: `pull_request` (não `pull_request_target`) no
  `pr-hygiene.yml`, `min-release-age=7` (ref.: 3), caminhos de monorepo na raiz.
- Plano do Amplify ainda não conferido no console (Amplify → us-east-1 → Plan/Billing); o
  `docs/deploy.md` registra Basic.
