# KPI: custo médio do frete por envio que atende ao prazo (issue #25)

**Quem decide:** o analista de expedição que precisa contratar o frete de um envio com horário-limite.

**KPI:** custo médio do frete (R$) por envio **entregue dentro do prazo**. Escolha fora do prazo conta
como o baseline (o envio teria de ser refeito pela expressa mais rápida).

## Estratégia inicial (baseline) e solução

- **Baseline:** sem dados de prazo por transportadora, o analista contrata sempre a **expressa mais
  rápida** (JetCarga), que cumpre o prazo em todos os casos, mas é a mais cara.
- **Agente:** recebe o pedido em texto, consulta as ofertas grátis, compra só os dados que mudam a
  decisão via x402 (econômica 0,01; expressa 0,03; pontualidade 0,02 USDC de teste; teto 0,05 por
  tarefa) e recomenda a opção mais barata que cumpre o prazo.

## Casos

20 envios **simulados** (dados fictícios do seller: 3 rotas, 6 transportadoras), executados na AWS
em 15/12/2026 às 21h31 (Brasília), quando todos os cortes de coleta do dia já tinham passado. O
script `scripts/kpi.mjs` envia cada pedido à API do buyer e calcula baseline e ótimo com os mesmos
dados do seller:

```bash
npm run build -w seller
TZ=America/Sao_Paulo node scripts/kpi.mjs <BuyerApiUrl> <arquivo-com-access-token> kpi.json
```

| #   | Rota    | kg  | m³   | Limite        | Baseline (R$) | Agente                | Agente (R$) | Consultas (USDC) |
| --- | ------- | --- | ---- | ------------- | ------------- | --------------------- | ----------- | ---------------- |
| 1   | POA-CWB | 10  | 0,2  | qui 17/12 8h  | 112,00        | JetCarga · expressa   | 112,00      | 0,03             |
| 2   | POA-CWB | 25  | 0,4  | qui 17/12 12h | 169,00        | Veloz · expressa      | 125,00      | 0,05             |
| 3   | POA-CWB | 5   | 0,05 | qui 17/12 14h | 88,00         | Veloz · expressa      | 65,25       | 0,05             |
| 4   | POA-CWB | 40  | 0,6  | ter 22/12 18h | 226,00        | CargaSul · econômica  | 68,00       | 0,01             |
| 5   | POA-CWB | 15  | 0,3  | seg 21/12 18h | 133,00        | RotaLenta · econômica | 36,50       | 0,01             |
| 6   | POA-CWB | 8   | 0,1  | qui 17/12 18h | 100,00        | Veloz · expressa      | 74,10       | 0,05             |
| 7   | POA-CWB | 30  | 0,5  | qui 17/12 12h | 190,00        | Veloz · expressa      | 140,50      | 0,05             |
| 8   | POA-GRU | 10  | 0,2  | qui 17/12 12h | 112,00        | JetCarga · expressa   | 112,00      | 0,03             |
| 9   | POA-GRU | 20  | 0,3  | qui 17/12 22h | 148,00        | Veloz · expressa      | 109,50      | 0,05             |
| 10  | POA-GRU | 5   | 0,08 | sex 18/12 8h  | 89,80         | Veloz · expressa      | 66,60       | 0,05             |
| 11  | POA-GRU | 35  | 0,5  | qua 23/12 18h | 205,00        | CargaSul · econômica  | 61,50       | 0,01             |
| 12  | POA-GRU | 12  | 0,15 | sex 18/12 18h | 115,00        | Veloz · expressa      | 85,15       | 0,05             |
| 13  | POA-GRU | 50  | 0,8  | qui 24/12 18h | 268,00        | CargaSul · econômica  | 81,00       | 0,01             |
| 14  | POA-GRU | 18  | 0,25 | qui 17/12 11h | 139,00        | JetCarga · expressa   | 139,00      | 0,03             |
| 15  | CWB-GRU | 10  | 0,2  | qui 17/12 8h  | 112,00        | JetCarga · expressa   | 112,00      | 0,03             |
| 16  | CWB-GRU | 6   | 0,1  | qui 17/12 10h | 94,00         | Veloz · expressa      | 69,70       | 0,05             |
| 17  | CWB-GRU | 22  | 0,35 | qui 17/12 12h | 157,00        | Veloz · expressa      | 116,15      | 0,05             |
| 18  | CWB-GRU | 45  | 0,7  | dom 20/12 18h | 247,00        | CargaSul · econômica  | 74,50       | 0,01             |
| 19  | CWB-GRU | 15  | 0,2  | sáb 19/12 18h | 127,00        | RotaLenta · econômica | 34,50       | 0,01             |
| 20  | CWB-GRU | 28  | 0,4  | qui 17/12 9h  | 178,00        | Veloz · expressa      | 131,60      | 0,05             |

## Resultado

| Métrica                                           | Baseline      | Agente                       |
| ------------------------------------------------- | ------------- | ---------------------------- |
| **Custo médio por envio no prazo**                | **R$ 150,49** | **R$ 90,73**                 |
| Envios fora do prazo                              | 0             | 0                            |
| Escolhas iguais ao ótimo (mais barata que cumpre) | 4 / 20        | 20 / 20                      |
| Gasto com consultas (USDC de teste)               | 0             | 0,68 (média 0,034 por envio) |

**Variação: −R$ 59,76 por envio (−39,7%)** nos mesmos 20 casos.

Decisões do agente que geraram a economia:

- **Prazo folgado → rede econômica** (6 casos): comprou só a cotação econômica (0,01) e trocou a
  expressa de R$ 201,00 em média por R$ 59,33. É a maior parte da economia.
- **Prazo apertado com mais de uma expressa possível** (10 casos): a cotação expressa paga mostrou
  que a Veloz também cumpre e custa cerca de 26% menos que a JetCarga. Em 6 desses casos o agente
  comprou a pontualidade (0,02) para desempatar Veloz e TransLog antes de fechar.
- **Só a JetCarga cumpre** (4 casos): a cotação confirmou que o baseline era a única opção; o agente
  parou na expressa e não gastou com pontualidade.

## Hipóteses e limites

- Dados de transportadoras, preços e prazos são **simulados** (`seller/src/data.ts`).
- Econômica: entrega estimada até 23:59 (Brasília) do dia D+`prazoDias`, sem descontar fins de semana.
- O resultado depende da hora da consulta (cortes de coleta da expressa).
- O gasto com consultas é em **USDC de teste** na Base Sepolia e não entra no custo do frete.
- Na primeira rodada (antes do PR #63) o agente comparava horários "de cabeça": recomendou 2 vezes uma
  expressa que chegava depois do limite e acertou o ótimo em 14/20. Desde o PR #63 a comparação de
  prazo é feita em código (`buyer/src/prazo.ts`) e o modelo só escolhe entre opções já marcadas.
- Na rodada de 14/12, 3 casos falharam na liquidação do facilitador público x402.org
  (`invalid_exact_evm_transaction_failed`); o buyer liberou a reserva e não gastou nada. Em 15/12 a
  carteira do facilitador ficou sem ETH de vez e trocamos para o PayAI
  (`facilitator.payai.network`): nesta rodada as 20 tarefas liquidaram de primeira, sem retry.
