# A pipeline é a arquitetura: onde cada camada vive neste repositório

Mapa entre as práticas do workshop e os arquivos deste repositório, adaptado ao
monorepo do desafio (seller + buyer + frontend + infra).

| Camada                       | O que garante                                            | Onde está                                                                                     |
| ---------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 1 · Local                    | formatação, lint, tipos, segredos antes do push          | [`.pre-commit-config.yaml`](../.pre-commit-config.yaml)                                       |
| 2 · Portão do PR             | lint, tipos, testes + cobertura ≥80%, build              | [`pr.yml`](../.github/workflows/pr.yml) job `quality`                                         |
| 2 · Título do PR             | Conventional Commits                                     | [`pr-hygiene.yml`](../.github/workflows/pr-hygiene.yml) job `pr-title`                        |
| 2 · Tamanho do PR            | label `size/*`, só aviso                                 | [`pr-hygiene.yml`](../.github/workflows/pr-hygiene.yml) job `pr-size`                         |
| 2 · Regras de merge          | checks obrigatórios, 1 aprovação, CODEOWNERS             | [`rulesets/main.json`](../.github/rulesets/main.json), [`CODEOWNERS`](../.github/CODEOWNERS)  |
| 3A · Dependências            | PRs agrupados, cooldown, security imediato               | [`dependabot.yml`](../.github/dependabot.yml), [`.npmrc`](../.npmrc), job `dependency-review` |
| 3B · cdk-nag                 | segurança da infra no synth                              | job `infra` no `pr.yml` (`cdk synth` + `validation-report.json` como artefato)                |
| 3C · SAST                    | Semgrep em todo PR, CodeQL                               | job `semgrep`, [`.semgrep/`](../.semgrep/), [`codeql.yml`](../.github/workflows/codeql.yml)   |
| 3C · Segredos                | gitleaks local e na CI; push protection nas Settings     | pre-commit `gitleaks`, job `secrets`                                                          |
| CI como superfície de ataque | actions por SHA, permissões mínimas, sem injeção         | job `workflows` (zizmor), `permissions:` em cada workflow                                     |
| 4 · Review                   | humano hoje; checklist de risco x402/orçamento           | [`pull_request_template.md`](../.github/pull_request_template.md)                             |
| 5 · Deploy                   | **manual** via console/CLI/`cdk deploy` — proibido CI/CD | enunciado do desafio; nenhum workflow de deploy existe de propósito                           |

## Checks obrigatórios

Os nomes abaixo são os `context` exigidos pelo ruleset. Renomear um job quebra o
merge: mude os dois juntos.

| Check               | Ferramenta                                                        | Bloqueia?             |
| ------------------- | ----------------------------------------------------------------- | --------------------- |
| `quality`           | Prettier · ESLint (`strictTypeChecked`) · `tsc` · Vitest ≥80% cov | Sim                   |
| `semgrep`           | `p/default` + regras de `.semgrep/`                               | Só severidade `ERROR` |
| `secrets`           | gitleaks no histórico                                             | Sim                   |
| `workflows`         | zizmor                                                            | Sim                   |
| `dependency-review` | dependência nova com vulnerabilidade                              | Só `high` ou acima    |
| `infra`             | `cdk synth` com cdk-nag (AwsSolutions) como plugin de validação   | Sim                   |
| `pr-title`          | Conventional Commits                                              | Sim                   |
| `pr-size`           | label de tamanho                                                  | Não, só aviso         |
| `codeql (...)`      | CodeQL `security-extended`                                        | Não (informativo)     |

## Exceções: sempre no código, sempre com motivo

- **Semgrep**: `// nosemgrep: <rule-id>` na linha, com comentário explicando o porquê.
- **zizmor**: `# zizmor: ignore[<audit>]` com justificativa, como em `pr-hygiene.yml`.
- **cdk-nag**: `Validations.of(construct).acknowledge({ id: 'RuleId[FindingId]', reason })`,
  sempre granular (`AwsSolutions-IAM5[Resource::...]`), nunca o ID da regra inteira.

Toda exceção passa por review; `CODEOWNERS` exige dono para `.github/`, `.semgrep/` e `infra/`.

## Supply chain

- Lockfile commitado na raiz (workspaces), `npm ci --ignore-scripts` na CI.
- [`.npmrc`](../.npmrc): `save-exact`, `ignore-scripts` (vetor do worm Shai-Hulud)
  e `min-release-age=7` para não resolver versões publicadas há menos de 7 dias.
- Dependabot: CDK + cdk-nag num grupo só (mudam juntos), minor/patch agrupados por
  semana, cooldown de 7 dias (14 para major). Security updates não esperam.
- Actions fixadas por SHA (com a tag em comentário, que o Dependabot atualiza),
  imagem do Semgrep fixada por digest.

## Ativando no GitHub (uma vez) — já feito

1. Ruleset aplicado via `./scripts/apply-ruleset.sh` (requer admin; bypass só via PR).
2. Dependabot alerts/security updates, secret scanning e push protection: ligados.
3. Merge restrito a squash: garantido pelo ruleset (`allowed_merge_methods`).
