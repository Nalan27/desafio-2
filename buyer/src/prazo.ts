// Comparação de prazo feita em código (não pelo modelo): anota cada cotação
// com a entrega estimada, se cumpre o horário-limite e a folga em horas.
// Econômica: entrega até 23:59 (Brasília) do dia D+prazoDias — hipótese conservadora.

const BRASILIA_MS = -3 * 3_600_000; // UTC-3, sem horário de verão desde 2019

const isoBrasilia = (d: Date): string =>
  `${new Date(d.getTime() + BRASILIA_MS).toISOString().slice(0, 19)}-03:00`;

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
 * Anota `{cotacoes: [...]}` com `entregaAte`, `cumpreLimite` e `folgaHoras` e
 * indica `maisBarataQueCumpre`. Sem limite válido, devolve o body intacto.
 */
export function anotarPrazo(body: unknown, limite: unknown, agora: Date): unknown {
  const fim = typeof limite === 'string' ? new Date(limite) : null;
  const cotacoes = (body as { cotacoes?: unknown } | null)?.cotacoes;
  if (fim === null || Number.isNaN(fim.getTime()) || !Array.isArray(cotacoes)) return body;

  const anotadas = (cotacoes as Cotacao[]).map((c) => {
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
      cumpreLimite: entrega.getTime() <= fim.getTime(),
      folgaHoras: Math.round((fim.getTime() - entrega.getTime()) / 360_000) / 10,
    };
  });
  const melhor = anotadas
    .filter((c) => 'cumpreLimite' in c && c.cumpreLimite && typeof c.precoBrl === 'number')
    .sort((a, b) => (a.precoBrl as number) - (b.precoBrl as number))[0];
  return {
    ...(body as object),
    limite: isoBrasilia(fim),
    cotacoes: anotadas,
    maisBarataQueCumpre: melhor?.transportadora ?? null,
  };
}
