# Desafio 2 · Agentic Payments com x402 — Trilha Logística

Agente que escolhe a transportadora que atende ao prazo, comprando informação via x402 (Base Sepolia) dentro de um teto de gasto controlado pelo backend.

- Seller: `POST /rede-economica/cotacoes` (0,01), `POST /rede-expressa/cotacoes` (0,03), `GET /historico/pontualidade` (0,02)
- Buyer: agente (Amazon Bedrock) com carteira em AWS KMS
- Frontend: React + Vite com login Amazon Cognito (somente convite)
- Infra: AWS CDK (TypeScript), deploy manual

Enunciado: [docs/desafio-2.md](docs/desafio-2.md) · Pipeline de qualidade: [docs/pipeline.md](docs/pipeline.md) · Instruções para agentes: [AGENTS.md](AGENTS.md)

Prazo de entrega: 15/12/2026 23:59.

## Estado atual (12/12/2026)

**Implementação de código essencialmente concluída.** Seller, buyer (agente + orçamento + validação + KMS + API protegida), frontend e stacks CDK prontos em código; faltam deploy manual, faucet e evidências on-chain.

```
seller/    API x402: ofertas gratuitas + 3 rotas pagas (402 → recurso) — implementada
buyer/     agente Bedrock + cliente x402 + orçamento + carteira KMS + API Cognito — implementado
frontend/  React + Vite + login Cognito (Amplify) + chat — implementado
infra/     3 stacks CDK (seller, buyer, frontend) + cdk-nag sem pendências — implementado
docs/      enunciado + pipeline.md
scripts/   apply-ruleset.sh
```

### Comandos

```bash
npm ci            # instala (lockfile é a fonte da verdade)
npm run check     # format, lint strictTypeChecked, typecheck, testes (cobertura ≥80%), build
```

Requisitos: Node 24 (`.nvmrc`), `uv` para pre-commit/semgrep.

### Portões ativos (verificados na main)

- **Local**: `.pre-commit-config.yaml` — hooks, gitleaks, conventional commits, zizmor, prettier/eslint/tsc
- **PR**: `quality`, `semgrep`, `secrets` (gitleaks), `workflows` (zizmor), `dependency-review`, `codeql` ×2, `pr-title` (Conventional Commits), `pr-size`
- **Merge**: ruleset `main` ativo — PR obrigatório, aprovação + CODEOWNERS, squash only, histórico linear; push direto rejeitado (testado)
- **Supply chain**: `.npmrc` (`save-exact`, `ignore-scripts`, `min-release-age=7`), Dependabot com cooldown, actions por SHA, Dependency Graph + security updates ligados

### Progresso por issue

| Issue                                        | Status               |
| -------------------------------------------- | -------------------- |
| #1 Monorepo                                  | ✅ merged #29        |
| #2 CI (lint, testes, build — sem deploy)     | ✅ merged #30        |
| #3 Ruleset + CODEOWNERS + PR template        | ✅ merged #31 (+#33) |
| #4 AGENTS.md + `.env.example` fictícios      | ✅ merged #35        |
| #5 Dados fictícios de logística              | ✅ merged #38        |
| #6 Projeto CDK + cdk-nag                     | ✅ merged #43        |
| #7 Carteira buyer em KMS (`ECC_SECG_P256K1`) | 🟡 aberta #49        |
| #8 Faucet Base Sepolia (USDC)                | ⬜ depende de AWS    |
| #9 API base do seller + ofertas gratuitas    | ✅ merged #39        |
| #10–12 Rotas pagas entregam recurso pós-402  | ✅ merged #47–48     |
| #13 Cliente x402 + 1ª compra Base Sepolia    | ⬜ depende de #7–8   |
| #14 Orçamento por tarefa (teto backend)      | ✅ merged #40        |
| #15 Validação antes de assinar               | ✅ merged #44        |
| #16 Agente Bedrock (ferramentas + loop)      | ✅ merged #46        |
| #17 Cognito somente convite                  | 🟡 aberta #50        |
| #18 API do buyer protegida por token         | 🟡 aberta #51        |
| #19 Frontend React + Cognito                 | 🟡 aberta #52        |
| #20 Stacks completas (Lambda/API/KMS/S3+CF)  | 🟡 aberta #53        |
| #21 Deploy manual AWS + testes end-to-end    | ⬜ manual            |
| #22–26 Evidências, viabilidade, KPI, README  | ⬜ depende do deploy |
| #27 Apresentação (6 min) + vídeo backup      | ⬜                   |
| #28 (opcional) MetaMask humano               | ⬜                   |
| Dependabot: aws-cdk-lib/minimatch            | 🟡 aberta #45        |

### Notas

- `pull_request` (não `pull_request_target`) no `pr-hygiene`: o GitHub bloqueia `pull_request_target` em repos públicos desde 02/12/2026.
- `.gitattributes` força `eol=lf` — sem ele o `prettier --check` quebra no Windows.
- Dependabot já em operação (ex.: #32, eslint 10).
