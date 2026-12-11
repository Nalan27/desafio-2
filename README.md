# Desafio 2 · Agentic Payments com x402 — Trilha Logística

Agente que escolhe a transportadora que atende ao prazo, comprando informação via x402 (Base Sepolia) dentro de um teto de gasto controlado pelo backend.

- Seller: `POST /rede-economica/cotacoes` (0,01), `POST /rede-expressa/cotacoes` (0,03), `GET /historico/pontualidade` (0,02)
- Buyer: agente (Amazon Bedrock) com carteira em AWS KMS
- Frontend: React + Vite com login Amazon Cognito (somente convite)
- Infra: AWS CDK (TypeScript), deploy manual

Enunciado: [docs/desafio-2.md](docs/desafio-2.md) · Pipeline de qualidade: [docs/pipeline.md](docs/pipeline.md) · Instruções para agentes: [AGENTS.md](AGENTS.md)

Prazo de entrega: 15/12/2026 23:59.

## Estado atual (11/12/2026)

**Fundação concluída.** Monorepo TypeScript com portões de qualidade do workshop ativos e verificados end-to-end.

```
seller/    API x402 (a implementar — issues #9–12)
buyer/     Agente Bedrock + KMS + teto de gasto (a implementar — issues #13–16)
frontend/  React + Vite + Cognito (a implementar — issue #19)
infra/     AWS CDK (a implementar — issues #6, #20)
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

| Issue                                    | Status             |
| ---------------------------------------- | ------------------ |
| #1 Monorepo                              | ✅ #29             |
| #2 CI (lint, testes, build — sem deploy) | ✅ #30             |
| #3 Ruleset + CODEOWNERS + PR template    | ✅ #31 (+ fix #33) |
| #4 AGENTS.md + `.env.example` fictícios  | ✅ #35             |
| #5 Dados fictícios de logística          | ⬜ próxima         |
| #6+                                      | ⬜                 |

### Notas

- `pull_request` (não `pull_request_target`) no `pr-hygiene`: o GitHub bloqueia `pull_request_target` em repos públicos desde 02/12/2026.
- `.gitattributes` força `eol=lf` — sem ele o `prettier --check` quebra no Windows.
- Dependabot já em operação (ex.: #32, eslint 10).
