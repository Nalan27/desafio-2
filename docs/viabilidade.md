# Viabilidade econômica: um endpoint na Base Mainnet (issue #24)

Simulação de **`POST /rede-expressa/cotacoes` a 0,03 USDC por consulta** em produção na Base Mainnet
(`eip155:8453`), com a mesma arquitetura do deploy atual em **us-east-1**. As compras da demo
continuam na Base Sepolia; aqui só os preços e volumes são projetados.

Dois volumes mensais:

- **Piloto: 2.000 consultas/mês** (uma transportadora regional, ~90 envios por dia útil).
- **Escala: 50.000 consultas/mês** (alguns embarcadores médios).

## Fontes (consultadas em 14/12/2026)

| Item                             | Preço usado                                                                                                              | Fonte                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Facilitador x402 da CDP          | 1.000 liquidações/mês grátis, depois US$ 0,001 cada; **gas da Base incluso**; verify e settle com falha não são cobrados | [CDP x402 FAQ](https://docs.cdp.coinbase.com/x402/support/faq)                                                         |
| API Gateway HTTP API (us-east-1) | US$ 1,00 por milhão de requisições                                                                                       | [AWS Price List](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonApiGateway/current/us-east-1/index.csv) |
| AWS Lambda (x86, us-east-1)      | US$ 0,20 por milhão de requisições + US$ 0,0000166667 por GB-s                                                           | [Lambda pricing](https://aws.amazon.com/lambda/pricing/)                                                               |
| Amazon Bedrock, Claude Haiku 4.5 | US$ 1,10 / 1M tokens de entrada; US$ 5,50 / 1M de saída (on-demand, us-east-1)                                           | [Bedrock pricing](https://aws.amazon.com/bedrock/pricing/)                                                             |
| AWS KMS                          | US$ 1/mês por chave; US$ 0,15 por 10.000 requisições assimétricas (sem free tier)                                        | [KMS pricing](https://aws.amazon.com/kms/pricing/)                                                                     |
| CloudWatch Logs                  | US$ 0,50 por GB ingerido                                                                                                 | [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/)                                                       |

Free tiers da AWS são **ignorados** (estimativa conservadora). Consumo **medido no CloudWatch** em 55
tarefas reais de 14/12:

- **Bedrock:** 7.394 tokens de entrada e 641 de saída por tarefa, em média 3,3 chamadas Converse.
- **Lambda do buyer:** 512 MB, 5,9 s por tarefa.
- **Lambda do seller:** 256 MB, 0,24 s por invocação.

## Hipóteses

- 1 USDC = US$ 1.
- Cada consulta paga gera **2 requisições** no seller: o 402 e a nova tentativa com `PAYMENT-SIGNATURE`.
- O custo de **dados** é uma hipótese: integração com as APIs das transportadoras a US$ 150/mês fixos,
  mais US$ 0,005 por cotação em tempo real repassada pelas transportadoras.
- Logs: cerca de 1 KB por requisição.
- Do lado do buyer, cada tarefa compra **1 consulta** a esse endpoint. A conta pessoal do Cognito
  fica dentro do plano gratuito.
- Câmbio de referência para comparar com o KPI: R$ 5,50 por US$ (hipótese).

## Seller

| Por mês (US$)                             |  Piloto: 2.000 | Escala: 50.000 |
| ----------------------------------------- | -------------: | -------------: |
| **Receita** (0,03 × consultas)            |      **60,00** |   **1.500,00** |
| Liquidação (facilitador CDP, gas incluso) |           1,00 |          49,00 |
| AWS (API Gateway + Lambda + logs)         |           0,01 |           0,24 |
| Dados (150 fixos + 0,005 por consulta)    |         160,00 |         400,00 |
| **Custo total**                           |     **161,01** |     **449,24** |
| **Resultado**                             |    **−101,01** |  **+1.050,76** |
| **Preço de equilíbrio por consulta**      | **US$ 0,0805** | **US$ 0,0090** |

Leitura: a infraestrutura serverless é desprezível (centavos por mês). O que pesa é o **custo fixo
dos dados**. No piloto, o preço de 0,03 não cobre o fixo, e o equilíbrio fica em US$ 0,08. Na escala,
o fixo se dilui e o equilíbrio cai para US$ 0,009, abaixo do preço anunciado (margem de 70%). O ponto
de equilíbrio a 0,03 fica em **6.250 consultas/mês**: 150 / (0,03 − 0,005 − 0,001).

## Buyer

| Por tarefa (US$)                               |        Valor |
| ---------------------------------------------- | -----------: |
| Consulta paga ao seller                        |       0,0300 |
| Inferência Bedrock (7.394 entrada + 641 saída) |       0,0117 |
| Lambda (0,5 GB × 5,9 s) + API Gateway          |       0,0001 |
| KMS: GetPublicKey + Sign por pagamento         |      0,00003 |
| **Total por tarefa**                           | **≈ 0,0418** |

| Por mês (US$)               | Piloto: 2.000 | Escala: 50.000 |
| --------------------------- | ------------: | -------------: |
| Consultas (pagas ao seller) |         60,00 |       1.500,00 |
| Inferência + infraestrutura |         23,48 |         586,96 |
| Custódia KMS (1 chave)      |          1,00 |           1,00 |
| **Total**                   |     **84,48** |   **2.087,96** |

Para o buyer, cada decisão custa cerca de **US$ 0,04 (≈ R$ 0,23)**, contra uma economia média de
**R$ 59,76 por envio** medida no KPI (`docs/kpi.md`, dados simulados). O gasto com dados e inferência
é mais de 200 vezes menor que o ganho no frete.

## Conclusão

- O endpoint é **viável a partir de 6.250 consultas/mês** ao preço de 0,03. Abaixo disso,
  o seller precisa cobrar mais (US$ 0,08 no piloto) ou reduzir o custo fixo dos dados.
- Liquidação e AWS somam menos de 4% da receita na escala. Na Base Mainnet com o facilitador da CDP,
  o seller não paga gas à parte: o gas está dentro do US$ 0,001 por liquidação.
- Para o buyer, a inferência (US$ 0,012 por tarefa) custa cerca de 40% do valor da consulta. Trocar
  de modelo ou usar cache de prompt reduziria esse custo, mas ele já é irrelevante frente à economia
  no frete.
