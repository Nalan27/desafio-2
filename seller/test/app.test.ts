import { afterEach, describe, expect, it } from 'vitest';

import { ATIVO_USDC, REDE, handleRequest } from '../src/app.js';
import { handler } from '../src/lambda.js';
import { OFERTAS } from '../src/ofertas.js';

describe('GET /ofertas (gratuita)', () => {
  it('publica preço, cobertura e atualização das três ofertas', () => {
    const res = handleRequest({ method: 'GET', path: '/ofertas' });
    expect(res.status).toBe(200);
    const { ofertas } = res.body as { ofertas: typeof OFERTAS };
    expect(ofertas).toHaveLength(3);
    const precos = Object.fromEntries(ofertas.map((o) => [o.caminho, o.precoUsdc]));
    expect(precos).toEqual({
      '/rede-economica/cotacoes': '0.01',
      '/rede-expressa/cotacoes': '0.03',
      '/historico/pontualidade': '0.02',
    });
    for (const o of ofertas) {
      expect(o.cobertura.rotas.length).toBeGreaterThan(0);
      expect(o.atualizacao.length).toBeGreaterThan(0);
    }
  });
});

describe('rotas pagas', () => {
  afterEach(() => {
    delete process.env['SELLER_PAYTO'];
  });

  it.each([
    ['POST', '/rede-economica/cotacoes', '0.01'],
    ['POST', '/rede-expressa/cotacoes', '0.03'],
    ['GET', '/historico/pontualidade', '0.02'],
  ])('%s %s responde 402 com exigência x402 na Base Sepolia', (method, path, preco) => {
    process.env['SELLER_PAYTO'] = '0x1234567890abcdef1234567890abcdef12345678';
    const res = handleRequest({ method, path });
    expect(res.status).toBe(402);
    const body = res.body as {
      x402Version: number;
      accepts: { network: string; asset: string; maxAmountRequired: string; payTo: string }[];
    };
    expect(body.x402Version).toBe(2);
    expect(body.accepts[0]?.network).toBe(REDE);
    expect(body.accepts[0]?.asset).toBe(ATIVO_USDC);
    expect(body.accepts[0]?.maxAmountRequired).toBe(preco);
    expect(body.accepts[0]?.payTo).toBe(process.env['SELLER_PAYTO']);
  });

  it('rejeita método errado com 405', () => {
    const res = handleRequest({ method: 'GET', path: '/rede-economica/cotacoes' });
    expect(res.status).toBe(405);
  });
});

describe('demais casos', () => {
  it('rota desconhecida retorna 404', () => {
    expect(handleRequest({ method: 'GET', path: '/nada' }).status).toBe(404);
  });
});

describe('adaptador lambda', () => {
  const evento = (method: string, path: string, body?: string) => ({
    requestContext: { http: { method, path } },
    ...(body === undefined ? {} : { body }),
  });

  it('mapeia evento API Gateway v2 para resposta HTTP', () => {
    const res = handler(evento('GET', '/ofertas'));
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toHaveProperty('ofertas');
  });

  it('retorna 400 para body JSON inválido', () => {
    const res = handler(evento('POST', '/rede-economica/cotacoes', '{oops'));
    expect(res.statusCode).toBe(400);
  });

  it('decodifica body em base64', () => {
    const res = handler({
      ...evento('POST', '/rede-economica/cotacoes', Buffer.from('{"a":1}').toString('base64')),
      isBase64Encoded: true,
    });
    expect(res.statusCode).toBe(402);
  });
});
