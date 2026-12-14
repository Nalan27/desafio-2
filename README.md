# Desafio 2 · Agentic Payments com x402 — Trilha Logística

Agente que escolhe a transportadora que atende ao prazo, comprando informação via x402 (Base Sepolia) dentro de um teto de gasto controlado pelo backend.

- Seller: `POST /rede-economica/cotacoes` (0,01), `POST /rede-expressa/cotacoes` (0,03), `GET /historico/pontualidade` (0,02)
- Buyer: agente (Amazon Bedrock) com carteira em AWS KMS
- Frontend: React + Vite com login Amazon Cognito (somente convite)
- Infra: AWS CDK (TypeScript), deploy manual

Enunciado: [docs/desafio-2.md](docs/desafio-2.md) · Pipeline de qualidade: [docs/pipeline.md](docs/pipeline.md) · Instruções para agentes: [AGENTS.md](AGENTS.md)

Prazo de entrega: 15/12/2026 23:59.

## Estado atual (14/12/2026, 00:30)

**Aplicação publicada na AWS e funcionando de ponta a ponta com pagamentos x402 reais na Base Sepolia.**
Login Cognito → agente Bedrock → compra de dados via x402 (assinatura KMS, liquidação pelo facilitador) → recomendação na tela com o link de cada transação.

| Recurso              | Valor                                                  |
| -------------------- | ------------------------------------------------------ |
| Frontend (Amplify)   | https://main.d1ijs6aea88y0s.amplifyapp.com             |
| Seller API (x402)    | https://51jsjsn969.execute-api.us-east-1.amazonaws.com |
| Buyer API (Cognito)  | https://yyulo9lj00.execute-api.us-east-1.amazonaws.com |
| Carteira buyer (KMS) | `0x2bb66f85537d23dc2c30eb4e15f819eb5b925db2`           |
| `payTo` do seller    | `0x0c10E3F7a57d2f076F3C2c6Ed180f4De05e2576e`           |

Detalhes, passo a passo e incidentes do deploy: [docs/deploy.md](docs/deploy.md).

**Correção de registro:** a versão anterior deste README dizia "implementação de código
essencialmente concluída". Não era verdade para o pagamento: o buyer assinava um placeholder
(32 bytes do JSON) e o seller nunca chamava `/settle`. Os testes passavam porque usavam
dublês. Corrigido em 14/12 com a implementação da spec x402 v2 (EIP-3009 + EIP-712),
conferida contra o contrato USDC on-chain.

### Transações confirmadas (Base Sepolia, buyer → seller)

| Origem                        | Recurso                    | Valor     | Transação                                                                                                               |
| ----------------------------- | -------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------- |
| `scripts/primeira-compra.mjs` | `/rede-economica/cotacoes` | 0,01 USDC | [`0x671ed47f…4c77`](https://sepolia.basescan.org/tx/0x671ed47f1a704120bebf466acb1fa0a6595cffbfccf08d637fc03960233a4c77) |
| Agente pela tela              | `/rede-expressa/cotacoes`  | 0,03 USDC | [`0xee3493b8…ecda`](https://sepolia.basescan.org/tx/0xee3493b803b5e816a0266a8ed1d958434d67eb92dce07873ba6edbdddaeeecda) |
| Agente pela tela              | `/rede-economica/cotacoes` | 0,01 USDC | [`0x1dcbc5b9…2a07`](https://sepolia.basescan.org/tx/0x1dcbc5b909552d3ec2de19c909182adca4730cf7947c79c4a01d7bfa58b22a07) |

### Onde parei / próximos passos

Todo o trabalho de 13–14/12 está **numa branch local** (`feat/21-deploy-x402-real`), ainda sem PR.
O que já está deployado na AWS corresponde a esse código.

1. **Validar o visual novo da resposta** (Markdown renderizado + horários em Brasília) com o
   pedido "Entregar até sexta às 12h, 10 kg, POA→CWB" — último deploy ainda não testado pela tela.
2. **Abrir o PR** dessa branch (CI completa) e fazer o merge.
3. **Evidências (#22, #23):** 401 sem token; cenários compra útil, teto insuficiente (`0.01`)
   e dados gratuitos suficientes (teto `0`). Registrar pedido, teto, resultado e hashes.
4. **#24 viabilidade (Base Mainnet), #25 KPI (baseline vs agente), #26 README final.**
5. **#27 apresentação** (6 min) + vídeo plano B. Opcional: #28 MetaMask.

Prazo de entrega: **15/12/2026 23:59**.

```
seller/    API x402 v2: ofertas grátis + 3 rotas pagas (402 → verify → recurso → settle)
buyer/     agente Bedrock + x402 (EIP-3009 via KMS) + orçamento + validação + API Cognito
frontend/  React + Vite + login Cognito, resposta em Markdown, links BaseScan
infra/     3 stacks CDK (seller, buyer, frontend em Amplify) + cdk-nag sem pendências
docs/      enunciado, pipeline.md, deploy.md (runbook + incidentes)
scripts/   apply-ruleset.sh, deploy-frontend.sh, endereco-carteira.mjs, primeira-compra.mjs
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

| Issue                                         | Status                 |
| --------------------------------------------- | ---------------------- |
| #1 Monorepo                                   | ✅ merged #29          |
| #2 CI (lint, testes, build — sem deploy)      | ✅ merged #30          |
| #3 Ruleset + CODEOWNERS + PR template         | ✅ merged #31 (+#33)   |
| #4 AGENTS.md + `.env.example` fictícios       | ✅ merged #35          |
| #5 Dados fictícios de logística               | ✅ merged #38          |
| #6 Projeto CDK + cdk-nag                      | ✅ merged #43          |
| #7 Carteira buyer em KMS (`ECC_SECG_P256K1`)  | ✅ merged #49          |
| #8 Faucet Base Sepolia (USDC)                 | ✅ 20 USDC no buyer    |
| #9 API base do seller + ofertas gratuitas     | ✅ merged #39          |
| #10–12 Rotas pagas entregam recurso pós-402   | ✅ merged #47–48       |
| #13 Cliente x402 + 1ª compra Base Sepolia     | ✅ tx 0x671e… (branch) |
| #14 Orçamento por tarefa (teto backend)       | ✅ merged #40          |
| #15 Validação antes de assinar                | ✅ merged #44          |
| #16 Agente Bedrock (ferramentas + loop)       | ✅ merged #46          |
| #17 Cognito somente convite                   | ✅ merged #50          |
| #18 API do buyer protegida por token          | ✅ merged #54          |
| #19 Frontend React + Cognito                  | ✅ merged #52          |
| #20 Stacks completas (Lambda/API/KMS/Amplify) | ✅ merged #55          |
| #21 Deploy manual AWS + testes end-to-end     | 🟡 no ar; PR pendente  |
| #22–26 Evidências, viabilidade, KPI, README   | ⬜ depende do deploy   |
| #27 Apresentação (6 min) + vídeo backup       | ⬜                     |
| #28 (opcional) MetaMask humano                | ⬜                     |
| Dependabot: aws-cdk-lib/minimatch             | ✅ merged #45          |

### Notas

- `pull_request` (não `pull_request_target`) no `pr-hygiene`: o GitHub bloqueia `pull_request_target` em repos públicos desde 02/12/2026.
- `.gitattributes` força `eol=lf` — sem ele o `prettier --check` quebra no Windows.
- Dependabot já em operação (ex.: #32, eslint 10).
