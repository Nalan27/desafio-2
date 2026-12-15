import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ATIVO_USDC, REDE, exigenciaDe, handleRequest } from '../src/app.js';
import type { CotacaoEconomica, CotacaoExpressa, Pontualidade } from '../src/data.js';
import { handler } from '../src/lambda.js';
import { OFERTAS } from '../src/ofertas.js';
import { paraBase64, type Facilitador } from '../src/pagamento.js';

const PAYTO = '0x1234567890abcdef1234567890abcdef12345678';
const TX = '0xabc123';
const REQ = { origem: 'POA', destino: 'CWB', pesoKg: 10, volumeM3: 0.2 };
const PRECO: Record<string, string> = {
  '/rede-economica/cotacoes': '0.01',
  '/rede-expressa/cotacoes': '0.03',
  '/historico/pontualidade': '0.02',
};

beforeEach(() => {
  process.env['SELLER_PAYTO'] = PAYTO;
});
afterEach(() => {
  delete process.env['SELLER_PAYTO'];
  delete process.env['FACILITATOR_URL'];
});

/** PAYMENT-SIGNATURE com `accepted` igual ao anunciado (o facilitador é dublê). */
const pago = (path: string, accepted: unknown = exigenciaDe(PRECO[path] ?? '0')) => ({
  'payment-signature': paraBase64({ x402Version: 2, accepted, payload: { signature: '0x' } }),
});

const facilitador = (over: { valido?: boolean; liquidado?: boolean } = {}) => {
  const f = {
    verificar: vi.fn(() =>
      Promise.resolve(
        over.valido === false
          ? { isValid: false, invalidReason: 'invalid_signature' }
          : { isValid: true },
      ),
    ),
    liquidar: vi.fn(() =>
      Promise.resolve(
        over.liquidado === false
          ? { success: false, transaction: '', errorReason: 'insufficient_funds' }
          : { success: true, transaction: TX },
      ),
    ),
  };
  return f satisfies Facilitador;
};

const decodifica = (h: string | undefined): unknown =>
  JSON.parse(Buffer.from(h ?? '', 'base64').toString('utf8'));

const erro = (body: unknown) => (body as { error: string }).error;

describe('GET /ofertas (gratuita)', () => {
  it('publica preço, cobertura e atualização das três ofertas', async () => {
    const res = await handleRequest({ method: 'GET', path: '/ofertas' });
    expect(res.status).toBe(200);
    const { ofertas } = res.body as { ofertas: typeof OFERTAS };
    expect(ofertas).toHaveLength(3);
    expect(Object.fromEntries(ofertas.map((o) => [o.caminho, o.precoUsdc]))).toEqual(PRECO);
    expect(ofertas.map((o) => o.prazoMinimoDias)).toEqual([
      { 'POA-CWB': 3, 'POA-GRU': 5, 'CWB-GRU': 2 },
      undefined,
      undefined,
    ]);
    for (const o of ofertas) {
      expect(o.cobertura.rotas.length).toBeGreaterThan(0);
      expect(o.atualizacao.length).toBeGreaterThan(0);
    }
  });
});

describe('rotas pagas — anúncio 402 (x402 v2)', () => {
  it.each([
    ['POST', '/rede-economica/cotacoes', '10000'],
    ['POST', '/rede-expressa/cotacoes', '30000'],
    ['GET', '/historico/pontualidade', '20000'],
  ])('%s %s responde 402 com PaymentRequired', async (method, path, amount) => {
    const res = await handleRequest({
      method,
      path,
      headers: { host: 'seller.example' },
      ...(method === 'POST' ? { body: REQ } : {}),
    });
    expect(res.status).toBe(402);
    const body = res.body as {
      x402Version: number;
      resource: { url: string };
      accepts: Record<string, unknown>[];
    };
    expect(body.x402Version).toBe(2);
    expect(body.resource.url).toBe(`https://seller.example${path}`);
    expect(body.accepts[0]).toMatchObject({
      scheme: 'exact',
      network: REDE,
      asset: ATIVO_USDC,
      amount,
      payTo: PAYTO,
      maxTimeoutSeconds: 60,
      extra: { name: 'USDC', version: '2' },
    });
    // o header canônico carrega o mesmo objeto
    expect(decodifica(res.headers['PAYMENT-REQUIRED'])).toEqual(body);
  });

  it('sem host, resource.url é o caminho', async () => {
    const res = await handleRequest({ method: 'GET', path: '/historico/pontualidade' });
    expect((res.body as { resource: { url: string } }).resource.url).toBe(
      '/historico/pontualidade',
    );
  });

  it('rejeita método errado com 405 e rota desconhecida com 404', async () => {
    const r405 = await handleRequest({ method: 'GET', path: '/rede-economica/cotacoes' });
    expect(r405.status).toBe(405);
    expect((await handleRequest({ method: 'GET', path: '/nada' })).status).toBe(404);
  });
});

describe('rotas pagas — verify → recurso → settle', () => {
  it('econômica: entrega cotações e devolve PAYMENT-RESPONSE com a transação', async () => {
    const f = facilitador();
    const path = '/rede-economica/cotacoes';
    const res = await handleRequest(
      { method: 'POST', path, headers: pago(path), body: REQ },
      { facilitador: f },
    );
    expect(res.status).toBe(200);
    const { cotacoes } = res.body as { cotacoes: CotacaoEconomica[] };
    expect(cotacoes[0]).toHaveProperty('precoBrl');
    expect(cotacoes[0]).toHaveProperty('prazoDias');
    expect(decodifica(res.headers['PAYMENT-RESPONSE'])).toEqual({
      success: true,
      transaction: TX,
      network: REDE,
    });
    expect(f.liquidar).toHaveBeenCalledOnce();
  });

  it('expressa: entrega janela de coleta e entrega prevista', async () => {
    const path = '/rede-expressa/cotacoes';
    const res = await handleRequest(
      { method: 'POST', path, headers: pago(path), body: REQ },
      { facilitador: facilitador(), agora: () => new Date(2026, 11, 9, 10) },
    );
    expect(res.status).toBe(200);
    const { cotacoes } = res.body as { cotacoes: CotacaoExpressa[] };
    expect(cotacoes[0]).toHaveProperty('janelaColeta');
    expect(cotacoes[0]).toHaveProperty('entregaPrevista');
  });

  it('pontualidade: entrega histórico filtrado por rota e por transportadora', async () => {
    const path = '/historico/pontualidade';
    const res = await handleRequest(
      { method: 'GET', path, headers: pago(path), query: { rota: 'POA-CWB' } },
      { facilitador: facilitador() },
    );
    expect(res.status).toBe(200);
    const { pontualidade } = res.body as { pontualidade: Pontualidade[] };
    expect(pontualidade).toHaveLength(5);
    for (const p of pontualidade) expect(p.rota).toBe('POA-CWB');

    const filtrado = await handleRequest(
      { method: 'GET', path, headers: pago(path), query: { transportadora: 'RotaLenta' } },
      { facilitador: facilitador() },
    );
    const lista = (filtrado.body as { pontualidade: Pontualidade[] }).pontualidade;
    expect(lista.length).toBeGreaterThan(0);
    for (const p of lista) expect(p.transportadora).toBe('RotaLenta');
  });

  it('assinatura recusada no verify: 402 com o motivo e sem liquidar', async () => {
    const f = facilitador({ valido: false });
    const path = '/rede-economica/cotacoes';
    const res = await handleRequest(
      { method: 'POST', path, headers: pago(path), body: REQ },
      { facilitador: f },
    );
    expect(res.status).toBe(402);
    expect(erro(res.body)).toBe('invalid_signature');
    expect(f.liquidar).not.toHaveBeenCalled();
  });

  it('falha no settle: 402 com errorReason e sem entregar o recurso', async () => {
    const path = '/rede-economica/cotacoes';
    const res = await handleRequest(
      { method: 'POST', path, headers: pago(path), body: REQ },
      { facilitador: facilitador({ liquidado: false }) },
    );
    expect(res.status).toBe(402);
    expect(res.body).not.toHaveProperty('cotacoes');
    expect(erro(res.body)).toBe('insufficient_funds');
  });

  it('accepted adulterado (valor menor) é recusado antes do facilitador', async () => {
    const f = facilitador();
    const path = '/rede-expressa/cotacoes';
    const barato = { ...exigenciaDe('0.03'), amount: '1' };
    const res = await handleRequest(
      { method: 'POST', path, headers: pago(path, barato), body: REQ },
      { facilitador: f },
    );
    expect(res.status).toBe(402);
    expect(f.verificar).not.toHaveBeenCalled();
    expect(f.liquidar).not.toHaveBeenCalled();
  });

  it('PAYMENT-SIGNATURE que não é base64 de JSON: 402', async () => {
    const res = await handleRequest(
      {
        method: 'POST',
        path: '/rede-economica/cotacoes',
        headers: { 'payment-signature': 'lixo' },
        body: REQ,
      },
      { facilitador: facilitador() },
    );
    expect(res.status).toBe(402);
    expect(erro(res.body)).toBe('PAYMENT-SIGNATURE inválido');
  });

  it.each([
    ['ausente', undefined],
    ['peso negativo', { ...REQ, pesoKg: -1 }],
    ['peso em texto', { ...REQ, pesoKg: '10' }],
    ['sem volume', { origem: 'POA', destino: 'CWB', pesoKg: 10 }],
  ])('body inválido (%s): 400 antes do 402, sem verificar nem cobrar', async (_, body) => {
    const f = facilitador();
    for (const path of ['/rede-economica/cotacoes', '/rede-expressa/cotacoes']) {
      for (const headers of [{}, pago(path)]) {
        const res = await handleRequest(
          { method: 'POST', path, headers, body },
          { facilitador: f },
        );
        expect(res.status).toBe(400);
        expect(res.headers).not.toHaveProperty('PAYMENT-REQUIRED');
        expect(res.body).toHaveProperty('erro');
      }
    }
    expect(f.verificar).not.toHaveBeenCalled();
    expect(f.liquidar).not.toHaveBeenCalled();
  });

  it.each([
    ['POST', '/rede-economica/cotacoes', { body: { ...REQ, destino: 'REC' } }, 'POA-REC'],
    ['POST', '/rede-expressa/cotacoes', { body: { ...REQ, destino: 'REC' } }, 'POA-REC'],
    ['GET', '/historico/pontualidade', { query: { rota: 'POA-REC' } }, 'POA-REC'],
  ])('%s %s fora da cobertura: 422 antes do 402, sem cobrar', async (method, path, extra, rota) => {
    const f = facilitador();
    for (const headers of [{}, pago(path)]) {
      const res = await handleRequest({ method, path, headers, ...extra }, { facilitador: f });
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ erro: `rota ${rota} fora da cobertura` });
    }
    expect(f.verificar).not.toHaveBeenCalled();
    expect(f.liquidar).not.toHaveBeenCalled();
  });

  it('sem facilitador configurado, nenhum pagamento é aceito', async () => {
    const path = '/rede-economica/cotacoes';
    const res = await handleRequest({ method: 'POST', path, headers: pago(path), body: REQ });
    expect(res.status).toBe(402);
    expect(erro(res.body)).toBe('facilitador não configurado');
  });
});

describe('adaptador lambda', () => {
  const evento = (method: string, path: string, extra: Record<string, unknown> = {}) => ({
    requestContext: { http: { method, path } },
    ...extra,
  });

  it('mapeia evento API Gateway v2 para resposta HTTP', async () => {
    const res = await handler(evento('GET', '/ofertas'));
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toHaveProperty('ofertas');
  });

  it('retorna 400 para body JSON inválido', async () => {
    const res = await handler(evento('POST', '/rede-economica/cotacoes', { body: '{oops' }));
    expect(res.statusCode).toBe(400);
  });

  it('decodifica body em base64 e repassa headers', async () => {
    const res = await handler(
      evento('POST', '/rede-economica/cotacoes', {
        body: Buffer.from(JSON.stringify(REQ)).toString('base64'),
        isBase64Encoded: true,
        headers: pago('/rede-economica/cotacoes'),
      }),
    );
    // sem facilitador no ambiente continua 402, mas o fluxo chegou até lá
    expect(res.statusCode).toBe(402);
    expect(JSON.parse(res.body)).toMatchObject({ error: 'facilitador não configurado' });
  });
});
