import { afterEach, describe, expect, it, vi } from 'vitest';

import { novaTarefa } from '../src/api';

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

const resposta = (status: number, corpo: unknown) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(corpo),
  } as Response);

afterEach(() => fetchMock.mockReset());

describe('novaTarefa', () => {
  it('envia Bearer token, pedido e teto para POST /tarefas', async () => {
    fetchMock.mockReturnValue(resposta(200, { resposta: 'ok', totalGastoUsdc: 0.03 }));
    const r = await novaTarefa('entregar até sexta', 0.05, 'tok123');
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/tarefas');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['authorization']).toBe('Bearer tok123');
    expect(JSON.parse(init.body as string)).toEqual({
      pedido: 'entregar até sexta',
      tetoUsdc: 0.05,
    });
    expect(r.ok).toBe(true);
  });

  it('propaga o erro do backend (ex.: 401)', async () => {
    fetchMock.mockReturnValue(resposta(401, { erro: 'access token ausente ou inválido' }));
    const r = await novaTarefa('x', 0.05, 'tok');
    expect(r).toEqual({ ok: false, status: 401, erro: 'access token ausente ou inválido' });
  });

  it('erro sem campo "erro" cai no fallback HTTP', async () => {
    fetchMock.mockReturnValue(resposta(500, {}));
    const r = await novaTarefa('x', 0.05, 'tok');
    expect(r).toEqual({ ok: false, status: 500, erro: 'HTTP 500' });
  });
});
