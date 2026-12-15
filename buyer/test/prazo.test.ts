import { describe, expect, it } from 'vitest';

import { anotarPrazo, fimDoDiaBrasilia, textoBrasilia } from '../src/prazo.js';

// segunda 14/12/2026 18:55 em Brasília
const AGORA = new Date('2026-12-14T21:55:00Z');

describe('fimDoDiaBrasilia', () => {
  it('23:59 de Brasília do dia D+n, mesmo quando já é outro dia em UTC', () => {
    expect(fimDoDiaBrasilia(AGORA, 0).toISOString()).toBe('2026-12-15T02:59:00.000Z');
    expect(fimDoDiaBrasilia(new Date('2026-12-15T02:30:00Z'), 3).toISOString()).toBe(
      '2026-12-18T02:59:00.000Z',
    );
  });
});

describe('textoBrasilia', () => {
  it.each([
    ['2026-12-16T11:00:00-03:00', 'quarta-feira, 16/12 às 11:00'],
    ['2026-12-17T02:30:00Z', 'quarta-feira, 16/12 às 23:30'],
    ['2026-12-15T03:05:00Z', 'terça-feira, 15/12 às 00:05'],
  ])('%s → %s', (iso, texto) => {
    expect(textoBrasilia(new Date(iso))).toBe(texto);
  });
});

describe('anotarPrazo', () => {
  const expressas = {
    cotacoes: [
      { transportadora: 'JetCarga', precoBrl: 112, entregaPrevista: '2026-12-16T02:00:00-03:00' },
      { transportadora: 'Veloz', precoBrl: 83, entregaPrevista: '2026-12-16T11:00:00-03:00' },
      { transportadora: 'TransLog', precoBrl: 89, entregaPrevista: '2026-12-16T13:00:00-03:00' },
    ],
  };

  it('expressa: cumpre só quem entrega até o limite; indica a mais barata que cumpre', () => {
    const r = anotarPrazo(expressas, '2026-12-16T08:00:00-03:00', AGORA) as {
      limite: string;
      maisBarataQueCumpre: string;
      cotacoes: { transportadora: string; cumpreLimite: boolean; folgaHoras: number }[];
    };
    expect(r.limite).toBe('2026-12-16T08:00:00-03:00');
    expect(r).toMatchObject({ limiteTexto: 'quarta-feira, 16/12 às 08:00' });
    expect(r.cotacoes[1]).toMatchObject({ entregaTexto: 'quarta-feira, 16/12 às 11:00' });
    expect(r.cotacoes.map((c) => [c.transportadora, c.cumpreLimite, c.folgaHoras])).toEqual([
      ['JetCarga', true, 6],
      ['Veloz', false, -3],
      ['TransLog', false, -5],
    ]);
    expect(r.maisBarataQueCumpre).toBe('JetCarga');
  });

  it('chegar exatamente no limite cumpre; limite com offset Z é aceito', () => {
    const r = anotarPrazo(expressas, '2026-12-16T16:00:00Z', AGORA) as {
      maisBarataQueCumpre: string;
      cotacoes: { cumpreLimite: boolean }[];
    };
    expect(r.cotacoes.every((c) => c.cumpreLimite)).toBe(true);
    expect(r.maisBarataQueCumpre).toBe('Veloz');
  });

  it('econômica: entrega até 23:59 do dia D+prazo', () => {
    const r = anotarPrazo(
      {
        cotacoes: [
          { transportadora: 'RotaLenta', precoBrl: 30, prazoDias: 4 },
          { transportadora: 'EcoFrete', precoBrl: 33, prazoDias: 3 },
        ],
      },
      '2026-12-17T23:59:00-03:00',
      AGORA,
    ) as { maisBarataQueCumpre: string; cotacoes: { entregaAte: string; cumpreLimite: boolean }[] };
    expect(r.cotacoes.map((c) => [c.entregaAte, c.cumpreLimite])).toEqual([
      ['2026-12-18T23:59:00-03:00', false],
      ['2026-12-17T23:59:00-03:00', true],
    ]);
    expect(r.maisBarataQueCumpre).toBe('EcoFrete');
  });

  it('nenhuma cumpre: maisBarataQueCumpre é null', () => {
    const r = anotarPrazo(expressas, '2026-12-15T12:00:00-03:00', AGORA) as {
      maisBarataQueCumpre: unknown;
    };
    expect(r.maisBarataQueCumpre).toBeNull();
  });

  it.each([
    ['sem limite', expressas, undefined],
    ['limite inválido', expressas, 'amanhã'],
    ['body sem cotações', { pontualidade: [] }, '2026-12-16T08:00:00-03:00'],
  ])('%s: devolve o body intacto', (_, body, limite) => {
    expect(anotarPrazo(body, limite, AGORA)).toBe(body);
  });

  it('entradas que não são objeto passam intactas', () => {
    const r = anotarPrazo({ cotacoes: ['texto', null, 7] }, '2026-12-16T08:00:00-03:00', AGORA) as {
      cotacoes: unknown[];
      maisBarataQueCumpre: unknown;
    };
    expect(r.cotacoes).toEqual(['texto', null, 7]);
    expect(r.maisBarataQueCumpre).toBeNull();
  });

  it('cotação sem data reconhecível passa sem anotação', () => {
    const r = anotarPrazo(
      { cotacoes: [{ transportadora: 'X', precoBrl: 1 }] },
      '2026-12-16T08:00:00-03:00',
      AGORA,
    ) as { cotacoes: unknown[]; maisBarataQueCumpre: unknown };
    expect(r.cotacoes).toEqual([{ transportadora: 'X', precoBrl: 1 }]);
    expect(r.maisBarataQueCumpre).toBeNull();
  });
});
