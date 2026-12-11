import { afterEach, describe, expect, it } from 'vitest';

import { ATIVO_USDC, REDE, handleRequest } from '../src/app.js';
import type { CotacaoEconomica, CotacaoExpressa, Pontualidade } from '../src/data.js';
import { handler } from '../src/lambda.js';
import { OFERTAS } from '../src/ofertas.js';
import type { Verificador } from '../src/pagamento.js';

const verificador: Record<'aceito' | 'recusado', Verificador> = {
  aceito: () => Promise.resolve(true),
  recusado: () => Promise.resolve(false),
};

const REQ = { origem: 'POA', destino: 'CWB', pesoKg: 10, volumeM3: 0.2 };
const PAGO = { 'payment-signature': 'assinatura-valida' };

describe('GET /ofertas (gratuita)', () => {
  it('publica preço, cobertura e atualização das três ofertas', async () => {
    const res = await handleRequest({ method: 'GET', path: '/ofertas' });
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

describe('rotas pagas — anúncio 402', () => {
  afterEach(() => {
    delete process.env['SELLER_PAYTO'];
  });

  it.each([
    ['POST', '/rede-economica/cotacoes', '0.01'],
    ['POST', '/rede-expressa/cotacoes', '0.03'],
    ['GET', '/historico/pontualidade', '0.02'],
  ])('%s %s responde 402 com exigência x402 na Base Sepolia', async (method, path, preco) => {
    process.env['SELLER_PAYTO'] = '0x1234567890abcdef1234567890abcdef12345678';
    const res = await handleRequest({ method, path });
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

  it('rejeita método errado com 405', async () => {
    const res = await handleRequest({ method: 'GET', path: '/rede-economica/cotacoes' });
    expect(res.status).toBe(405);
  });

  it('rota desconhecida retorna 404', async () => {
    const res = await handleRequest({ method: 'GET', path: '/nada' });
    expect(res.status).toBe(404);
  });
});

describe('rotas pagas — entrega após pagamento', () => {
  it('econômica: entrega cotações com preço e prazo em dias', async () => {
    const res = await handleRequest(
      { method: 'POST', path: '/rede-economica/cotacoes', headers: PAGO, body: REQ },
      { verificar: verificador.aceito },
    );
    expect(res.status).toBe(200);
    const { cotacoes } = res.body as { cotacoes: CotacaoEconomica[] };
    expect(cotacoes.length).toBeGreaterThan(0);
    expect(cotacoes[0]).toHaveProperty('precoBrl');
    expect(cotacoes[0]).toHaveProperty('prazoDias');
  });

  it('expressa: entrega cotações com janela de coleta e entrega prevista', async () => {
    const res = await handleRequest(
      { method: 'POST', path: '/rede-expressa/cotacoes', headers: PAGO, body: REQ },
      { verificar: verificador.aceito, agora: () => new Date(2026, 11, 9, 10) },
    );
    expect(res.status).toBe(200);
    const { cotacoes } = res.body as { cotacoes: CotacaoExpressa[] };
    expect(cotacoes[0]).toHaveProperty('janelaColeta');
    expect(cotacoes[0]).toHaveProperty('entregaPrevista');
  });

  it('pontualidade: entrega histórico filtrado por rota', async () => {
    const res = await handleRequest(
      { method: 'GET', path: '/historico/pontualidade', headers: PAGO, query: { rota: 'POA-CWB' } },
      { verificar: verificador.aceito },
    );
    expect(res.status).toBe(200);
    const { pontualidade } = res.body as { pontualidade: Pontualidade[] };
    expect(pontualidade).toHaveLength(5);
    for (const p of pontualidade) expect(p.rota).toBe('POA-CWB');
  });

  it('assinatura inválida recebe 402 novamente', async () => {
    const res = await handleRequest(
      { method: 'POST', path: '/rede-economica/cotacoes', headers: PAGO, body: REQ },
      { verificar: verificador.recusado },
    );
    expect(res.status).toBe(402);
  });

  it('sem verificador configurado, nenhum pagamento é aceito', async () => {
    delete process.env['FACILITATOR_URL'];
    const res = await handleRequest({
      method: 'POST',
      path: '/rede-economica/cotacoes',
      headers: PAGO,
      body: REQ,
    });
    expect(res.status).toBe(402);
  });

  it('body inválido com pagamento válido retorna 400', async () => {
    const res = await handleRequest(
      { method: 'POST', path: '/rede-economica/cotacoes', headers: PAGO, body: { pesoKg: -1 } },
      { verificar: verificador.aceito },
    );
    expect(res.status).toBe(400);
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
        headers: PAGO,
      }),
    );
    // sem verificador configurado continua 402, mas o fluxo rodou
    expect(res.statusCode).toBe(402);
  });
});
