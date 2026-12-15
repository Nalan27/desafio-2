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

## Pendências (diagnóstico de 14/12, ~22:30 BRT)

Sintoma no frontend: "pagamento rejeitado pelos servidores das transportadoras". **Não é saldo**
(carteira do buyer com ~18 USDC; `scripts/primeira-compra.mjs` passou 5 de 6 vezes).

1. **Seller cobra 402 por body inválido** e só valida depois da assinatura (`seller/src/app.ts`,
   `cotacaoValida` após `correspondeExigencia`) → paga-se a ida e volta e o buyer recebe `400`
   (seller respondeu em ~2 ms, sem `x402.liquidacao`). Provável causa: o modelo manda
   `pesoKg`/`volumeM3` como string ou faltando. Confirmado: `curl` com `pesoKg:"10"` → 402.
   - Corrigir: validar o body **antes** do 402 (inválido → 400, buyer nem assina).
   - Buyer (`buyer/src/cliente.ts`): logar status + `error` da recusa e devolver ao agente
     para ele corrigir os argumentos; opcional: coagir números em string.
2. **Facilitador x402.org intermitente:** `/settle` devolve `invalid_exact_evm_transaction_failed`
   às vezes; repetir logo depois funciona. Avaliar 1 nova tentativa com novo nonce (sem cobrança dupla,
   pois a liquidação falhou).

Status (15/12): 1 e 2 corrigidos na branch `fix/validar-body-antes-do-402` — seller responde
400 antes do 402 para body inválido; buyer coage `pesoKg`/`volumeM3` em texto, loga `x402.recusa`
(status + motivo), devolve o motivo ao agente e repete 1 vez (nova assinatura/nonce) só quando o
motivo contém `transaction_failed`. **Falta:** merge do PR e deploy manual de SellerStack e
BuyerStack com todos os `-c`; depois validar com `scripts/primeira-compra.mjs` e pelo frontend.
