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
