// Comparação de prazo feita em código (não pelo modelo): anota cada cotação
// com a entrega estimada, se cumpre o horário-limite e a folga em horas.
// Econômica: entrega até 23:59 (Brasília) do dia D+prazoDias — hipótese conservadora.

const BRASILIA_MS = -3 * 3_600_000; // UTC-3, sem horário de verão desde 2019

const isoBrasilia = (d: Date): string =>
  `${new Date(d.getTime() + BRASILIA_MS).toISOString().slice(0, 19)}-03:00`;

const FORMATO = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** "quarta-feira, 16/12 às 11:00" em Brasília — o modelo copia, não calcula. */
export function textoBrasilia(d: Date): string {
  const p = Object.fromEntries(FORMATO.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p['weekday'] ?? ''}, ${p['day'] ?? ''}/${p['month'] ?? ''} às ${p['hour'] ?? ''}:${p['minute'] ?? ''}`;
}

/** 23:59 de Brasília do dia `agora + dias`. */
export function fimDoDiaBrasilia(agora: Date, dias: number): Date {
  const local = new Date(agora.getTime() + BRASILIA_MS);
  const fim = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate() + dias,
    23,
    59,
  );
  return new Date(fim - BRASILIA_MS);
}

interface Cotacao {
  transportadora?: unknown;
  precoBrl?: unknown;
  entregaPrevista?: unknown;
  prazoDias?: unknown;
}

/**
 * Anota `{cotacoes: [...]}` com `entregaAte`, `entregaTexto`, `cumpreLimite` e `folgaHoras` e
 * indica `maisBarataQueCumpre`. Sem limite válido, devolve o body intacto.
 */
export function anotarPrazo(body: unknown, limite: unknown, agora: Date): unknown {
  const fim = typeof limite === 'string' ? new Date(limite) : null;
  const cotacoes = (body as { cotacoes?: unknown } | null)?.cotacoes;
  if (fim === null || Number.isNaN(fim.getTime()) || !Array.isArray(cotacoes)) return body;

  const anotadas = (cotacoes as unknown[]).map((item) => {
    if (typeof item !== 'object' || item === null) return item;
    const c = item as Cotacao;
    const entrega =
      typeof c.entregaPrevista === 'string'
        ? new Date(c.entregaPrevista)
        : typeof c.prazoDias === 'number'
          ? fimDoDiaBrasilia(agora, c.prazoDias)
          : null;
    if (entrega === null || Number.isNaN(entrega.getTime())) return c;
    return {
      ...c,
      entregaAte: isoBrasilia(entrega),
      entregaTexto: textoBrasilia(entrega),
      cumpreLimite: entrega.getTime() <= fim.getTime(),
      folgaHoras: Math.round((fim.getTime() - entrega.getTime()) / 360_000) / 10,
    };
  });
  const melhor = anotadas
    .filter(
      (c): c is Cotacao & { cumpreLimite: boolean; precoBrl: number } =>
        typeof c === 'object' &&
        c !== null &&
        'cumpreLimite' in c &&
        c.cumpreLimite === true &&
        typeof (c as Cotacao).precoBrl === 'number',
    )
    .sort((a, b) => a.precoBrl - b.precoBrl)[0];
  return {
    ...(body as object),
    limite: isoBrasilia(fim),
    limiteTexto: textoBrasilia(fim),
    cotacoes: anotadas,
    maisBarataQueCumpre: melhor?.transportadora ?? null,
  };
}
