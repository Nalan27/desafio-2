// Dados fictícios de logística (issue #5).
// Sustenta as três rotas pagas do seller e os cenários de evidência:
// só 1 expressa cumpre o prazo, 2 cumprem com diferença de R$ 6 e
// caso em que a rede econômica basta.

export interface CotacaoRequest {
  origem: string;
  destino: string;
  pesoKg: number;
  volumeM3: number;
}

export interface CotacaoEconomica {
  transportadora: string;
  origem: string;
  destino: string;
  precoBrl: number;
  prazoDias: number;
}

export interface CotacaoExpressa {
  transportadora: string;
  origem: string;
  destino: string;
  precoBrl: number;
  janelaColeta: string;
  entregaPrevista: string;
}

export interface Pontualidade {
  transportadora: string;
  rota: string;
  percentualNoPrazo: number;
  periodo: string;
  amostra: number;
}

interface TransportadoraEconomica {
  nome: string;
  precoBaseBrl: number;
  porKg: number;
  porM3: number;
  prazoDias: Record<string, number>;
}

interface TransportadoraExpressa {
  nome: string;
  precoBaseBrl: number;
  porKg: number;
  porM3: number;
  /** HH:mm local — se `agora` passa do corte, a coleta sai no dia seguinte. */
  corteColeta: string;
  /** Horas de trânsito por rota. */
  transitoHoras: Record<string, number>;
}

export const ROTAS = ['POA-CWB', 'POA-GRU', 'CWB-GRU'] as const;

const ECONOMICAS: TransportadoraEconomica[] = [
  {
    nome: 'EcoFrete',
    precoBaseBrl: 18,
    porKg: 0.9,
    porM3: 25,
    prazoDias: { 'POA-CWB': 3, 'POA-GRU': 5, 'CWB-GRU': 2 },
  },
  {
    nome: 'RotaLenta',
    precoBaseBrl: 14,
    porKg: 1.1,
    porM3: 20,
    prazoDias: { 'POA-CWB': 4, 'POA-GRU': 6, 'CWB-GRU': 3 },
  },
  {
    nome: 'CargaSul',
    precoBaseBrl: 22,
    porKg: 0.7,
    porM3: 30,
    prazoDias: { 'POA-CWB': 3, 'POA-GRU': 5, 'CWB-GRU': 2 },
  },
];

// TransLog e Veloz têm o mesmo porKg/porM3: a diferença é sempre a do base
// (R$ 6), o que reproduz o cenário "duas cumprem, diferem R$ 6".
const EXPRESSAS: TransportadoraExpressa[] = [
  {
    nome: 'Veloz',
    precoBaseBrl: 52,
    porKg: 2.2,
    porM3: 45,
    corteColeta: '15:00',
    transitoHoras: { 'POA-CWB': 20, 'POA-GRU': 30, 'CWB-GRU': 18 },
  },
  {
    nome: 'TransLog',
    precoBaseBrl: 58,
    porKg: 2.2,
    porM3: 45,
    corteColeta: '17:00',
    transitoHoras: { 'POA-CWB': 20, 'POA-GRU': 44, 'CWB-GRU': 18 },
  },
  {
    nome: 'JetCarga',
    precoBaseBrl: 70,
    porKg: 3,
    porM3: 60,
    corteColeta: '12:00',
    transitoHoras: { 'POA-CWB': 14, 'POA-GRU': 22, 'CWB-GRU': 12 },
  },
];

const PONTUALIDADE: Pontualidade[] = [
  {
    transportadora: 'Veloz',
    rota: 'POA-CWB',
    percentualNoPrazo: 96.2,
    periodo: '2026-09/2026-11',
    amostra: 1834,
  },
  {
    transportadora: 'Veloz',
    rota: 'POA-GRU',
    percentualNoPrazo: 94.8,
    periodo: '2026-09/2026-11',
    amostra: 2150,
  },
  {
    transportadora: 'Veloz',
    rota: 'CWB-GRU',
    percentualNoPrazo: 95.5,
    periodo: '2026-09/2026-11',
    amostra: 1289,
  },
  {
    transportadora: 'TransLog',
    rota: 'POA-CWB',
    percentualNoPrazo: 89.7,
    periodo: '2026-09/2026-11',
    amostra: 1620,
  },
  {
    transportadora: 'TransLog',
    rota: 'POA-GRU',
    percentualNoPrazo: 91.3,
    periodo: '2026-09/2026-11',
    amostra: 1975,
  },
  {
    transportadora: 'TransLog',
    rota: 'CWB-GRU',
    percentualNoPrazo: 88.4,
    periodo: '2026-09/2026-11',
    amostra: 1104,
  },
  {
    transportadora: 'JetCarga',
    rota: 'POA-CWB',
    percentualNoPrazo: 92.1,
    periodo: '2026-09/2026-11',
    amostra: 640,
  },
  {
    transportadora: 'JetCarga',
    rota: 'POA-GRU',
    percentualNoPrazo: 90.6,
    periodo: '2026-09/2026-11',
    amostra: 812,
  },
  {
    transportadora: 'JetCarga',
    rota: 'CWB-GRU',
    percentualNoPrazo: 93.3,
    periodo: '2026-09/2026-11',
    amostra: 455,
  },
  {
    transportadora: 'EcoFrete',
    rota: 'POA-CWB',
    percentualNoPrazo: 87.9,
    periodo: '2026-09/2026-11',
    amostra: 2030,
  },
  {
    transportadora: 'RotaLenta',
    rota: 'POA-CWB',
    percentualNoPrazo: 81.2,
    periodo: '2026-09/2026-11',
    amostra: 1490,
  },
  {
    transportadora: 'CargaSul',
    rota: 'POA-GRU',
    percentualNoPrazo: 85.6,
    periodo: '2026-09/2026-11',
    amostra: 1758,
  },
];

const rota = (req: CotacaoRequest): string => `${req.origem}-${req.destino}`;

const preco = (base: number, porKg: number, porM3: number, req: CotacaoRequest): number =>
  Math.round((base + porKg * req.pesoKg + porM3 * req.volumeM3) * 100) / 100;

const proximaColeta = (agora: Date, corte: string): Date => {
  const [h, m] = corte.split(':').map(Number) as [number, number];
  const coleta = new Date(agora);
  coleta.setHours(h, m, 0, 0);
  if (coleta.getTime() <= agora.getTime()) coleta.setDate(coleta.getDate() + 1);
  return coleta;
};

/** Menor prazo (dias) da rede econômica por rota — publicado em /ofertas. */
export const prazoMinimoEconomico = (): Record<string, number> =>
  Object.fromEntries(
    ROTAS.map((r) => [r, Math.min(...ECONOMICAS.map((t) => t.prazoDias[r] ?? Infinity))]),
  );

export function cotacoesEconomicas(req: CotacaoRequest): CotacaoEconomica[] {
  const r = rota(req);
  return ECONOMICAS.filter((t) => r in t.prazoDias)
    .map((t) => ({
      transportadora: t.nome,
      origem: req.origem,
      destino: req.destino,
      precoBrl: preco(t.precoBaseBrl, t.porKg, t.porM3, req),
      prazoDias: t.prazoDias[r] as number,
    }))
    .sort((a, b) => a.precoBrl - b.precoBrl);
}

/**
 * ISO 8601 no fuso local com offset explícito (ex.: 2026-12-18T11:00:00-03:00).
 * Na AWS a Lambda roda com TZ=America/Sao_Paulo: horários de corte e entregas
 * ficam em Brasília e o offset evita que o leitor (humano ou modelo) os tome por UTC.
 */
export function isoLocal(d: Date): string {
  const off = -d.getTimezoneOffset();
  const p = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, '0');
  const sinal = off >= 0 ? '+' : '-';
  return (
    `${String(d.getFullYear())}-${p(d.getMonth() + 1)}-${p(d.getDate())}` +
    `T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
    `${sinal}${p(off / 60)}:${p(off % 60)}`
  );
}

export function cotacoesExpressas(req: CotacaoRequest, agora: Date): CotacaoExpressa[] {
  const r = rota(req);
  return EXPRESSAS.filter((t) => r in t.transitoHoras)
    .map((t) => {
      const coleta = proximaColeta(agora, t.corteColeta);
      return {
        t,
        coleta,
        entrega: new Date(coleta.getTime() + (t.transitoHoras[r] as number) * 3_600_000),
      };
    })
    .sort((a, b) => a.entrega.getTime() - b.entrega.getTime())
    .map(({ t, coleta, entrega }) => ({
      transportadora: t.nome,
      origem: req.origem,
      destino: req.destino,
      precoBrl: preco(t.precoBaseBrl, t.porKg, t.porM3, req),
      janelaColeta: isoLocal(coleta),
      entregaPrevista: isoLocal(entrega),
    }));
}

export function historicoPontualidade(filtro?: {
  transportadora?: string;
  rota?: string;
}): Pontualidade[] {
  return PONTUALIDADE.filter(
    (p) =>
      (filtro?.transportadora === undefined || p.transportadora === filtro.transportadora) &&
      (filtro?.rota === undefined || p.rota === filtro.rota),
  );
}
