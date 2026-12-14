import { describe, expect, it } from 'vitest';

import {
  isoLocal,
  cotacoesEconomicas,
  cotacoesExpressas,
  historicoPontualidade,
  type CotacaoRequest,
} from '../src/data.js';

const req = (rota: string): CotacaoRequest => {
  const [origem, destino] = rota.split('-') as [string, string];
  return { origem, destino, pesoKg: 10, volumeM3: 0.2 };
};

// Prazos em hora local; as entregas saem em ISO com offset do fuso local.
const sexta12h = new Date(2026, 11, 11, 12, 0, 0).getTime();
const quinta14h = new Date(2026, 11, 10, 14, 0, 0).getTime();
const ate = (limite: number) => (c: { entregaPrevista: string }) =>
  new Date(c.entregaPrevista).getTime() <= limite;

describe('cotacoesEconomicas', () => {
  it('retorna preço e prazo em dias por transportadora, ordenado por preço', () => {
    const cotacoes = cotacoesEconomicas(req('POA-CWB'));
    expect(cotacoes).toHaveLength(3);
    expect(cotacoes[0]?.transportadora).toBe('RotaLenta');
    expect(cotacoes[0]?.precoBrl).toBeLessThan(cotacoes[1]?.precoBrl ?? Infinity);
    for (const c of cotacoes) {
      expect(c.prazoDias).toBeGreaterThan(0);
      expect(c.origem).toBe('POA');
      expect(c.destino).toBe('CWB');
    }
  });

  it('retorna vazio para rota sem cobertura', () => {
    expect(cotacoesEconomicas(req('POA-REC'))).toEqual([]);
  });
});

describe('cotacoesExpressas', () => {
  it('cenário "só 1 expressa cumpre o prazo": consulta qua 16h, POA-GRU, prazo sex 12h', () => {
    const agora = new Date(2026, 11, 9, 16, 0, 0);
    const cotacoes = cotacoesExpressas(req('POA-GRU'), agora);
    const noPrazo = cotacoes.filter(ate(sexta12h));
    expect(noPrazo).toHaveLength(1);
    expect(noPrazo[0]?.transportadora).toBe('JetCarga');
  });

  it('cenário "2 cumprem com diferença de R$ 6": consulta qua 10h, POA-CWB, prazo qui 14h', () => {
    const agora = new Date(2026, 11, 9, 10, 0, 0);
    const cotacoes = cotacoesExpressas(req('POA-CWB'), agora);
    const noPrazo = cotacoes.filter(ate(quinta14h));
    const nomes = noPrazo.map((c) => c.transportadora);
    expect(nomes).toContain('Veloz');
    expect(nomes).toContain('TransLog');
    const veloz = noPrazo.find((c) => c.transportadora === 'Veloz');
    const translog = noPrazo.find((c) => c.transportadora === 'TransLog');
    expect((translog?.precoBrl ?? 0) - (veloz?.precoBrl ?? 0)).toBeCloseTo(6, 2);
  });

  it('coleta passa para o dia seguinte quando a consulta é após o corte', () => {
    const agora = new Date(2026, 11, 9, 16, 0, 0); // após o corte das 15h da Veloz
    const veloz = cotacoesExpressas(req('POA-CWB'), agora).find(
      (c) => c.transportadora === 'Veloz',
    );
    expect(veloz?.janelaColeta.startsWith('2026-12-10')).toBe(true);
  });
});

describe('cenário "econômica basta"', () => {
  it('com prazo folgado, a rede econômica é bem mais barata que a expressa', () => {
    const economicas = cotacoesEconomicas(req('CWB-GRU'));
    const agora = new Date(2026, 11, 9, 10, 0, 0);
    const expressas = cotacoesExpressas(req('CWB-GRU'), agora);
    const limite = new Date(2026, 11, 15).getTime(); // 6 dias de folga
    const ecoOk = economicas.filter((c) => agora.getTime() + c.prazoDias * 86_400_000 <= limite);
    expect(ecoOk).toHaveLength(3);
    expect(ecoOk[0]?.precoBrl).toBeLessThan(expressas[0]?.precoBrl ?? Infinity);
  });
});

describe('historicoPontualidade', () => {
  it('retorna percentual, período e amostra por transportadora e rota', () => {
    const p = historicoPontualidade({ transportadora: 'Veloz', rota: 'POA-CWB' });
    expect(p).toHaveLength(1);
    expect(p[0]?.percentualNoPrazo).toBe(96.2);
    expect(p[0]?.amostra).toBeGreaterThan(0);
    expect(p[0]?.periodo).toBe('2026-09/2026-11');
  });

  it('filtra só por rota ou retorna tudo sem filtro', () => {
    expect(historicoPontualidade({ rota: 'POA-CWB' })).toHaveLength(5);
    expect(historicoPontualidade().length).toBeGreaterThan(5);
    expect(historicoPontualidade({ transportadora: 'Inexistente' })).toEqual([]);
  });
});

describe('isoLocal', () => {
  it('formata no fuso local com offset explícito e preserva o instante', () => {
    const d = new Date(2026, 11, 18, 11, 5, 9);
    const s = isoLocal(d);
    expect(s).toMatch(/^2026-12-18T11:05:09[+-]\d{2}:\d{2}$/);
    expect(new Date(s).getTime()).toBe(d.getTime());
  });
});
