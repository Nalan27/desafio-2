# Desafio 2 · Agentic Payments com x402 — Trilha Logística

Agente que escolhe a transportadora que atende ao prazo, comprando informação via x402 (Base Sepolia) dentro de um teto de gasto controlado pelo backend.

- Seller: `POST /rede-economica/cotacoes` (0,01), `POST /rede-expressa/cotacoes` (0,03), `GET /historico/pontualidade` (0,02)
- Buyer: agente (Amazon Bedrock) com carteira em AWS KMS
- Frontend: React + Vite com login Amazon Cognito (somente convite)
- Infra: AWS CDK (TypeScript), deploy manual

Enunciado: [docs/desafio-2.md](docs/desafio-2.md)

Prazo de entrega: 15/12/2026 23:59.
