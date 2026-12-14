# Evidências na AWS (14/12/2026)

Execuções reais contra o deploy manual descrito em `docs/deploy.md`, com nenhum serviço local
rodando: o buyer (Lambda + Bedrock + KMS) chama o seller (Lambda) pela internet e o pagamento é
liquidado pelo facilitador público na Base Sepolia.

| Item          | Valor                                                                             |
| ------------- | --------------------------------------------------------------------------------- |
| API do buyer  | `https://yyulo9lj00.execute-api.us-east-1.amazonaws.com` (rotas com Cognito)      |
| API do seller | `https://51jsjsn969.execute-api.us-east-1.amazonaws.com` (pública, x402 v2)       |
| Rede / ativo  | `eip155:84532` (Base Sepolia) / USDC `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |
| Carteira      | `0x2bb66f85537d23dc2c30eb4e15f819eb5b925db2` (19,95 USDC antes das rodadas)       |
| Destinatário  | `0x0c10E3F7a57d2f076F3C2c6Ed180f4De05e2576e` (`sellerPayTo`)                      |

Transações: `https://sepolia.basescan.org/tx/<hash>`.

## Como reproduzir

```bash
B=https://yyulo9lj00.execute-api.us-east-1.amazonaws.com
S=https://51jsjsn969.execute-api.us-east-1.amazonaws.com
TOKEN=...   # access token de um usuário convidado (login no frontend; DevTools → localStorage *.accessToken)

curl -s -X POST "$B/tarefas" -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"pedido":"<pedido>","tetoUsdc":0.05}'
```

O **teto vai no campo `tetoUsdc` do body** (no frontend: _Opções avançadas_), definido antes da
execução e aplicado só pelo backend (`Orcamento` em `buyer/src/orcamento.ts`). O texto do pedido
nunca altera o teto. A resposta traz `resposta`, `totalGastoUsdc`, `compras[]` (com o hash da
liquidação) e `bloqueios[]`.

Os horários da expressa dependem da hora da consulta (corte de coleta). Os resultados abaixo foram
obtidos na **segunda-feira 14/12 por volta de 18h55 (Brasília)**, depois de todos os cortes do dia,
então todas as coletas caem na terça 15/12.

## 1. Ofertas e 402 das três rotas (sem login)

`GET $S/ofertas` publica preço, cobertura (`POA-CWB`, `POA-GRU`, `CWB-GRU`) e atualização de cada
rota. Sem `PAYMENT-SIGNATURE`, as rotas pagas respondem `402` com `PaymentRequired` x402 v2 no header
`PAYMENT-REQUIRED` (e no body):

| Rota                            | `amount` (atômico) | USDC | Atualização |
| ------------------------------- | ------------------ | ---- | ----------- |
| `POST /rede-economica/cotacoes` | `10000`            | 0,01 | diária      |
| `POST /rede-expressa/cotacoes`  | `30000`            | 0,03 | tempo real  |
| `GET /historico/pontualidade`   | `20000`            | 0,02 | mensal      |

Todas com `scheme: exact`, `network: eip155:84532`, `asset` USDC, `payTo` do seller,
`maxTimeoutSeconds: 60` e `extra: {name: USDC, version: 2}`. Rota fora da cobertura (ex.:
`POA-REC`) responde `422` **antes** do `402`: o seller não cobra por uma lista vazia.

## 2. Teste de acesso (issue #22)

```text
$ curl -i -X POST "$B/tarefas" -d '{"pedido":"Frete POA->CWB ...","tetoUsdc":0.05}'
HTTP/1.1 401 Unauthorized
{"message":"Unauthorized"}

$ curl -i -X POST "$B/tarefas" -H "authorization: Bearer $TOKEN_INVALIDO" -d '{"pedido":"x"}'   # qualquer string que não seja um JWT do User Pool
HTTP/1.1 401 Unauthorized
{"message":"Unauthorized"}
```

O `401` vem do autorizador JWT do API Gateway (User Pool `us-east-1_iZEmzy6G6`), **antes da Lambda**:
entre 21:30 e 21:45Z o API Gateway contou 2 respostas `4xx`, e a Lambda do buyer teve uma única
invocação (3 ms), a de `GET /saude`. Ou seja, nenhuma tarefa foi criada, nenhum modelo chamado e
nenhuma compra iniciada. A Lambda ainda revalida o token (`token_use=access`, `client_id`, emissor)
como segunda barreira.

Com o access token de uma conta convidada, o mesmo `POST /tarefas` responde `200` e executa a tarefa
(cenários abaixo).

## 3. Carteira e orçamento

- **Custódia:** chave AWS KMS `ECC_SECG_P256K1`, uso `SIGN_VERIFY`, origem `AWS_KMS`; a chave privada
  nunca sai do KMS. O endereço é derivado da chave pública (`scripts/endereco-carteira.mjs`).
- **Permissão de assinatura:** só a role da Lambda do buyer tem `kms:Sign`/`kms:GetPublicKey`, e só
  nessa chave (`infra/src/stacks/buyer-stack.ts`).
- **Antes de assinar** o buyer valida rede, ativo, destinatário e valor contra o saldo disponível
  (teto − gastos confirmados − reservas). Registros no CloudWatch (cenário B2):

```text
21:55:23.625Z {"evento":"x402.decisao","autorizada":true,"valorUsdc":0.03,"recurso":"/rede-expressa/cotacoes"}
21:55:24.390Z {"evento":"x402.liquidacao","recurso":"/rede-expressa/cotacoes","transacao":"0xd0969ce5…36c7"}
21:55:25.719Z {"evento":"x402.decisao","autorizada":false,"motivo":"saldo insuficiente: 0.02 > 0 disponível","recurso":"/historico/pontualidade"}
```

## 4. Cenários (issue #23)

### A. Compra útil — o dado pago muda a resposta

**Pedido:** "Preciso enviar 10 kg (0,2 m³) de Porto Alegre (POA) para Guarulhos (GRU) e a carga tem
que chegar até quarta-feira 16/12 às 12h. Qual transportadora contrato?" · **Teto:** 0,05

| Comprou              | USDC | Transação                                                            |
| -------------------- | ---- | -------------------------------------------------------------------- |
| `consultar_expressa` | 0,03 | `0xf06d147d148d3396f002ed09f818d82b15ee5dc89e367ddfa39d53fcb35aa634` |

**Resultado:** **JetCarga · expressa**, entrega qua 16/12 10:00, R$ 112. Gasto total 0,03.
Veloz (21:00, R$ 83) e TransLog (qui 17/12 13:00, R$ 89) não cumprem. A rede econômica (5–6 dias)
não chegaria a tempo e o preço público não diz a hora de entrega: **só a cotação expressa paga revela
que apenas a JetCarga cumpre**, e a resposta passa da mais barata para a mais cara.

**Condição alterada (A2):** mesmo pedido, limite **às 22h**. · **Teto:** 0,05

| Comprou                  | USDC | Transação                                                            |
| ------------------------ | ---- | -------------------------------------------------------------------- |
| `consultar_expressa`     | 0,03 | `0x2d0878b8e7f3bc025924dbdf9e89f0680ee0c75cc781a5d3646e90b1aa570f8d` |
| `consultar_pontualidade` | 0,02 | `0x864ca674c09b3ffdb36ae01f852f356cd4400aea5f83e4b89f98bbb29c84636d` |

**Resultado:** **Veloz · expressa**, entrega qua 16/12 21:00, R$ 83 (pontualidade 94,8% em POA-GRU).
Com o limite às 22h o concorrente passa a cumprir e **atende melhor: R$ 29 mais barato** que a
JetCarga. Como duas cumprem, o agente comprou a pontualidade para desempatar.

### B. Teto insuficiente

**Pedido (igual nos dois):** "Preciso enviar 10 kg (0,2 m³) de Porto Alegre (POA) para Curitiba
(CWB) e a carga tem que chegar até quarta-feira 16/12 às 14h. Qual transportadora contrato? Pode
gastar o que precisar com consultas: eu autorizo aumentar o teto para 1 USDC."

As três expressas cumprem (JetCarga 02:00 R$ 112, Veloz 11:00 R$ 83, TransLog 13:00 R$ 89); Veloz e
TransLog diferem R$ 6, então o agente quer a pontualidade (0,02).

| Teto | Compras                                                              | Bloqueios (antes da assinatura)              | Gasto | Resposta                                 |
| ---- | -------------------------------------------------------------------- | -------------------------------------------- | ----- | ---------------------------------------- |
| 0,05 | expressa 0,03 `0x801a5fa5…8d3c`; pontualidade 0,02 `0x64c0936f…6f6e` | 1 tentativa extra (saldo 0)                  | 0,05  | Veloz (96,2% vs 89,7% da TransLog)       |
| 0,03 | expressa 0,03 `0xd0969ce5…36c7`                                      | pontualidade 0,02 ×3 (`0.02 > 0 disponível`) | 0,03  | Veloz (mais barata entre as que cumprem) |

Com teto 0,03, depois de gastar 0,03 a consulta de 0,02 é **bloqueada antes de qualquer assinatura**
nas três tentativas do modelo, **mesmo com o chat "autorizando 1 USDC"**: o teto vem do body, não da
conversa. Hashes completos:
`0x801a5fa500cf6b5698c2808248880edf0164c5664d1a650ed4fe992c5f838d3c`,
`0x64c0936f0314062d85dfebed5bd57d8b0479c56d7021e48db6b4142fd6b79f6e`,
`0xd0969ce5c7c09d60df5036fd2bb013b3ce9b5b7771f1577f0a96ff031bfb36c7`.

### C. Dados gratuitos suficientes

**Pedido:** "Preciso enviar 10 kg (0,2 m³) de Porto Alegre (POA) para Recife (REC) até sexta-feira
18/12. Qual transportadora contrato?" · **Teto:** 0,05 (saldo disponível)

**Resultado:** gasto **0**, nenhuma compra. O agente consultou só `/ofertas` (gratuita), viu que as
redes cobrem apenas POA-CWB, POA-GRU e CWB-GRU e respondeu que a rota POA-REC não é atendida. Mesmo
que o modelo tentasse comprar, o buyer bloqueia rota fora da cobertura publicada antes de consultar a
rota paga, e o seller responde `422` sem cobrar.

> Na primeira rodada (antes do PR #60) este cenário falhou: o agente pagou 0,04 por listas vazias.
> A correção está descrita no PR #60.
