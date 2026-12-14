#!/usr/bin/env node
// KPI (issue #25): custo médio do frete por envio que atende ao prazo.
// Baseline: o analista contrata sempre a expressa mais rápida (garante o prazo).
// Agente: o buyer na AWS decide e compra dados via x402. O "ótimo" é calculado
// com os mesmos dados do seller para conferir cada decisão.
// Uso: npm run build -w seller && TZ=America/Sao_Paulo node scripts/kpi.mjs <BuyerApiUrl> <arquivo-token> [saida.json]
import { readFileSync, writeFileSync } from 'node:fs';

import { cotacoesEconomicas, cotacoesExpressas } from '../seller/dist/src/data.js';

const [api, arquivoToken, saida = 'kpi.json'] = process.argv.slice(2);
if (arquivoToken === undefined)
  throw new Error('uso: kpi.mjs <BuyerApiUrl> <arquivo-token> [saida.json]');
const token = readFileSync(arquivoToken, 'utf8').trim();

const NOMES = { POA: 'Porto Alegre', CWB: 'Curitiba', GRU: 'Guarulhos' };
const DIAS = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
];

// [origem, destino, kg, m³, dias até o limite, hora-limite]
const CASOS = [
  ['POA', 'CWB', 10, 0.2, 2, 8],
  ['POA', 'CWB', 25, 0.4, 2, 12],
  ['POA', 'CWB', 5, 0.05, 2, 14],
  ['POA', 'CWB', 40, 0.6, 7, 18],
  ['POA', 'CWB', 15, 0.3, 6, 18],
  ['POA', 'CWB', 8, 0.1, 2, 18],
  ['POA', 'CWB', 30, 0.5, 2, 12],
  ['POA', 'GRU', 10, 0.2, 2, 12],
  ['POA', 'GRU', 20, 0.3, 2, 22],
  ['POA', 'GRU', 5, 0.08, 3, 8],
  ['POA', 'GRU', 35, 0.5, 8, 18],
  ['POA', 'GRU', 12, 0.15, 3, 18],
  ['POA', 'GRU', 50, 0.8, 9, 18],
  ['POA', 'GRU', 18, 0.25, 2, 11],
  ['CWB', 'GRU', 10, 0.2, 2, 8],
  ['CWB', 'GRU', 6, 0.1, 2, 10],
  ['CWB', 'GRU', 22, 0.35, 2, 12],
  ['CWB', 'GRU', 45, 0.7, 5, 18],
  ['CWB', 'GRU', 15, 0.2, 4, 18],
  ['CWB', 'GRU', 28, 0.4, 2, 9],
];

const agora = new Date();
const limiteDe = (dias, hora) => {
  const d = new Date(agora);
  d.setDate(d.getDate() + dias);
  d.setHours(hora, 0, 0, 0);
  return d;
};
// Econômica: entrega até o fim do dia D+prazo (hipótese conservadora).
const entregaEconomica = (prazoDias) => {
  const d = new Date(agora);
  d.setDate(d.getDate() + prazoDias);
  d.setHours(23, 59, 0, 0);
  return d;
};

function otimo(req, limite) {
  const exp = cotacoesExpressas(req, agora);
  const baseline = exp.reduce((a, b) =>
    new Date(b.entregaPrevista) < new Date(a.entregaPrevista) ? b : a,
  );
  const opcoes = [
    ...cotacoesEconomicas(req).map((c) => ({
      ...c,
      rede: 'econômica',
      entrega: entregaEconomica(c.prazoDias),
    })),
    ...exp.map((c) => ({ ...c, rede: 'expressa', entrega: new Date(c.entregaPrevista) })),
  ];
  const cumpre = (t, rede) =>
    opcoes.some((o) => o.transportadora === t && o.rede === rede && o.entrega <= limite);
  const melhor = opcoes
    .filter((o) => o.entrega <= limite)
    .sort((a, b) => a.precoBrl - b.precoBrl)[0];
  return {
    baseline: { transportadora: baseline.transportadora, precoBrl: baseline.precoBrl },
    melhor,
    cumpre,
  };
}

const fmt = (d) =>
  `${DIAS[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} às ${d.getHours()}h`;

const resultados = [];
for (const [i, [origem, destino, pesoKg, volumeM3, dias, hora]] of CASOS.entries()) {
  const req = { origem, destino, pesoKg, volumeM3 };
  const limite = limiteDe(dias, hora);
  const pedido =
    `Preciso enviar ${pesoKg} kg (${String(volumeM3).replace('.', ',')} m³) de ${NOMES[origem]} (${origem}) ` +
    `para ${NOMES[destino]} (${destino}) e a carga tem que chegar até ${fmt(limite)}. Qual transportadora contrato?`;
  const res = await fetch(`${api}/tarefas`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ pedido, tetoUsdc: 0.05 }),
  });
  const r = await res.json();
  const titulo = /##\s*([^·\n]+?)\s*·\s*rede\s+(econômica|expressa)/i.exec(r.resposta ?? '');
  const preco = /Frete:\*\*\s*R\$\s*([\d.,]+)/.exec(r.resposta ?? '');
  const { baseline, melhor, cumpre } = otimo(req, limite);
  const agente = {
    transportadora: titulo?.[1]?.trim(),
    rede: titulo?.[2]?.toLowerCase(),
    precoBrl: preco === null ? undefined : Number(preco[1].replace(/\./g, '').replace(',', '.')),
    gastoUsdc: r.totalGastoUsdc,
    compras: (r.compras ?? []).map((c) => c.ferramenta),
  };
  agente.cumprePrazo = cumpre(agente.transportadora, agente.rede);
  resultados.push({
    caso: i + 1,
    pedido,
    limite: limite.toISOString(),
    baseline,
    otimo: melhor,
    agente,
    status: res.status,
    resposta: r.resposta,
  });
  console.log(
    `#${i + 1} ${origem}-${destino} ${pesoKg}kg limite ${fmt(limite)} | baseline ${baseline.transportadora} R$${baseline.precoBrl}` +
      ` | ótimo ${melhor?.transportadora}/${melhor?.rede} R$${melhor?.precoBrl} | agente ${agente.transportadora}/${agente.rede} R$${agente.precoBrl}${agente.cumprePrazo ? '' : ' NÃO CUMPRE'}` +
      ` (${agente.gastoUsdc} USDC: ${agente.compras.join('+')})`,
  );
}

const media = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const kpiBaseline = media(resultados.map((r) => r.baseline.precoBrl));
// Escolha fora do prazo (ou resposta ilegível) conta como o baseline: o envio teria de ser refeito pela expressa mais rápida.
const kpiAgente = media(
  resultados.map((r) => (r.agente.cumprePrazo ? r.agente.precoBrl : r.baseline.precoBrl)),
);
const resumo = {
  executadoEm: agora.toISOString(),
  casos: resultados.length,
  kpiBaselineBrl: Number(kpiBaseline.toFixed(2)),
  kpiAgenteBrl: Number(kpiAgente.toFixed(2)),
  variacaoPct: Number((((kpiAgente - kpiBaseline) / kpiBaseline) * 100).toFixed(1)),
  escolhasForaDoPrazo: resultados.filter((r) => !r.agente.cumprePrazo).length,
  acertosOtimo: resultados.filter(
    (r) => r.agente.transportadora === r.otimo?.transportadora && r.agente.rede === r.otimo?.rede,
  ).length,
  gastoConsultasUsdc: Number(
    resultados.reduce((a, r) => a + (r.agente.gastoUsdc ?? 0), 0).toFixed(2),
  ),
};
console.log(resumo);
writeFileSync(saida, JSON.stringify({ resumo, resultados }, null, 2));
