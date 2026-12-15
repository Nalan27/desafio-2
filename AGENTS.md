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
  -c facilitatorUrl=https://x402.org/facilitator \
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
- **Pendente — validar #69 pelo frontend:** POA→CWB, 10 kg, 0,2 m³, limite quinta 17/12 12h.
  Esperado: datas com dia da semana certo; econômica (se tentada) em "Compras bloqueadas" com o
  motivo do prazo e sem pagamento; no máximo 1 pontualidade. Conferir nos logs do buyer.
- **Opcional — teto máximo no backend:** `buyer/src/api.ts` (`tetoDoBody`) aceita qualquer
  `tetoUsdc >= 0`. Não viola o enunciado (o dono define o teto fora do chat), mas um teto máximo
  fixo (ex.: 1 USDC) seria um reforço simples.
- **Opcional — ADR do Amplify no README:** hoje a justificativa está só em `docs/deploy.md`.
  Contexto: SCP nega `cloudfront:CreateOriginAccessControl`. Decisão: Amplify Hosting plano Basic
  ($0), app via CDK sem repositório e `enableAutoBuild: false`, upload manual por zip (cumpre
  "deploy manual, sem CI/CD"). Alternativas descartadas: S3 website público (HTTP, bucket
  público); CloudFront com OAI legado (obsoleto, não testado contra a SCP).
- **Decisões confirmadas na conversa:** sem banco de dados (orçamento por tarefa vive numa única
  invocação da Lambda; registros ficam on-chain e no CloudWatch). Banco só seria necessário para
  teto entre tarefas, histórico, idempotência de tarefa ou tarefas assíncronas > 30 s.
- **Próxima sessão — alinhar a pipeline ao repo de referência** do workshop
  (`gabrielmissio/Workshops-Agentic-Payments-2026-02`). Comparação feita em 15/12; num único PR:
  1. Job `infra` no `pr.yml` como na referência: `cdk synth` com cdk-nag e upload do
     `cdk.out/validation-report.json` como artefato. Hoje o cdk-nag só roda dentro do `npm test`
     (`infra/test/app.test.ts`), sem check próprio. Depois do merge, adicionar `{ "context": "infra" }`
     em `.github/rulesets/main.json` e o usuário (admin) roda `scripts/apply-ruleset.sh`.
  2. Portar as regras Semgrep `cdk-iam-wildcard-resource` e `cdk-iam-wildcard-action`
     (`.semgrep/cdk-iam.yml` + fixture `.ts` da referência).
  3. Tornar granulares os acks `AwsSolutions-IAM5` (`infra/src/stacks/buyer-stack.ts` ~106,
     `seller-stack.ts` ~41): hoje silenciam qualquer wildcard IAM futuro. Usar
     `AwsSolutions-IAM5[Resource::...]` por finding.
  4. Dependabot: ignorar major de `typescript` (typescript-eslint 8 exige TS < 6.1), como na referência.
  5. Corrigir `docs/pipeline.md` (diz que cdk-nag está "pendente (issue #6)").
     Diferenças já justificadas (manter): `pull_request` em vez de `pull_request_target` no
     `pr-hygiene.yml`, `min-release-age=7` (ref.: 3), caminhos de monorepo na raiz.
- Plano do Amplify ainda não conferido no console (Amplify → us-east-1 → Plan/Billing); o
  `docs/deploy.md` registra Basic.
