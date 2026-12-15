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

## Diagnóstico de 14/12 (resolvido em 15/12, PR #67 + este PR)

Sintoma no frontend: "pagamento rejeitado pelos servidores das transportadoras". Não era saldo.

1. **Seller cobrava 402 por body inválido** e o buyer assinava à toa. Agora o seller responde 400
   antes do 402; o buyer coage `pesoKg`/`volumeM3` em texto e devolve o motivo ao agente.
2. **Facilitador x402.org intermitente** (`invalid_exact_evm_transaction_failed` no `/settle`):
   o buyer repete 1 vez com nova assinatura. Visto em produção em 15/12: falha → `repetir: true`
   → liquidação ok 0,7 s depois, uma única cobrança.
3. **Pontualidade comprada duas vezes:** o buyer não mandava `?rota=` (o seller devolvia tudo) e o
   modelo comprava por transportadora. Agora a consulta vai pela rota e o mesmo dado não é pago
   duas vezes na mesma tarefa (`x402.reuso` no log). A resposta final é cortada a partir do
   primeiro `## ` (o modelo às vezes escreve um preâmbulo).

Logs úteis: `x402.decisao`, `x402.liquidacao`, `x402.recusa` (status, motivo, tentativa, repetir),
`x402.reuso`.
