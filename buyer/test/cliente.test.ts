import { describe, expect, it } from 'vitest';

import { comprar, enviarPago, motivoRecusa, type HttpCliente } from '../src/cliente.js';
import { Orcamento } from '../src/orcamento.js';
import type { ExigenciaPagamento } from '../src/x402.js';

const SELLER = '0x1234567890abcdef1234567890abcdef12345678';
const URL = 'http://seller.local/rede-economica/cotacoes';

const exigencia: ExigenciaPagamento = {
  scheme: 'exact',
  network: 'eip155:84532',
  asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  amount: '10000',
  maxTimeoutSeconds: 60,
  extra: { name: 'USDC', version: '2' },
  payTo: SELLER,
};

const sellerFake =
  (opts: { rejeitar?: boolean; gratis?: boolean } = {}): HttpCliente =>
  (req) => {
    if (opts.gratis === true) return Promise.resolve({ status: 200, body: { dados: 'x' } });
    if (req.headers?.['PAYMENT-SIGNATURE'] !== undefined) {
      return opts.rejeitar === true
        ? Promise.resolve({ status: 402, body: {} })
        : Promise.resolve({ status: 200, body: { cotacoes: ['RotaLenta R$ 30'] } });
    }
    return Promise.resolve({ status: 402, body: { x402Version: 2, accepts: [exigencia] } });
  };

const assinar = (e: ExigenciaPagamento): Promise<string> => Promise.resolve(`sig:${e.amount}`);

const deps = (http: HttpCliente) => ({ http, assinar, sellerPayTo: SELLER });
const req = { method: 'POST', url: URL, body: { origem: 'POA' } };

describe('comprar (cliente x402)', () => {
  it('conclui o fluxo 402 → assinar → retry → 200 e confirma o gasto', async () => {
    const o = new Orcamento(0.05);
    const r = await comprar(req, o, deps(sellerFake()));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.valorUsdc).toBe(0.01);
      expect(r.dados).toHaveProperty('cotacoes');
    }
    expect(o.gastoConfirmadoUsdc).toBeCloseTo(0.01, 6);
  });

  it('recurso gratuito (200 direto) não gasta nada', async () => {
    const o = new Orcamento(0.05);
    const r = await comprar(req, o, deps(sellerFake({ gratis: true })));
    expect(r.ok).toBe(true);
    expect(o.gastoConfirmadoUsdc).toBe(0);
  });

  it('bloqueia antes de assinar quando o saldo não cobre', async () => {
    const o = new Orcamento(0.03);
    o.confirmar(o.reservar(0.03) as string);
    const r = await comprar(req, o, deps(sellerFake()));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain('saldo insuficiente');
  });

  it('bloqueia destinatário diferente do seller esperado', async () => {
    const o = new Orcamento(0.05);
    const r = await comprar(req, o, {
      http: sellerFake(),
      assinar,
      sellerPayTo: '0x000000000000000000000000000000000000dead',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain('destinatário');
  });

  it('402 sem accepts falha sem reservar', async () => {
    const http: HttpCliente = () => Promise.resolve({ status: 402, body: { x402Version: 2 } });
    const o = new Orcamento(0.05);
    const r = await comprar(req, o, deps(http));
    expect(r.ok).toBe(false);
    expect(o.saldoDisponivelUsdc).toBeCloseTo(0.05, 6);
  });

  it('seller recusando o pagamento libera a reserva', async () => {
    const o = new Orcamento(0.05);
    const r = await comprar(req, o, deps(sellerFake({ rejeitar: true })));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain('recusou o pagamento');
    expect(o.saldoDisponivelUsdc).toBeCloseTo(0.05, 6);
    expect(o.gastoConfirmadoUsdc).toBe(0);
  });

  it('status inesperado (ex.: 500) não reserva', async () => {
    const http: HttpCliente = () => Promise.resolve({ status: 500, body: {} });
    const r = await comprar(req, new Orcamento(0.05), deps(http));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain('500');
  });

  it('status inesperado traz o motivo do body (ex.: 400 do seller)', async () => {
    const http: HttpCliente = () =>
      Promise.resolve({ status: 400, body: { erro: 'pesoKg deve ser número' } });
    const r = await comprar(req, new Orcamento(0.05), deps(http));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toBe('HTTP 400: pesoKg deve ser número inesperado');
  });
});

/** Seller que recusa o pagamento com `erros` em sequência e depois aceita. */
const sellerComRecusas = (erros: { status: number; error: string }[]) => {
  const assinaturas: string[] = [];
  const http: HttpCliente = (r) => {
    const sig = r.headers?.['PAYMENT-SIGNATURE'];
    if (sig === undefined) {
      return Promise.resolve({ status: 402, body: { x402Version: 2, accepts: [exigencia] } });
    }
    assinaturas.push(sig);
    const e = erros[assinaturas.length - 1];
    return Promise.resolve(
      e === undefined
        ? { status: 200, body: { cotacoes: [] } }
        : { status: e.status, body: { x402Version: 2, error: e.error, accepts: [exigencia] } },
    );
  };
  let n = 0;
  const assinarNovo = (): Promise<string> => Promise.resolve(`sig${String(++n)}`);
  return { http, assinaturas, deps: { http, assinar: assinarNovo, sellerPayTo: SELLER } };
};

describe('recusa e nova tentativa do pagamento', () => {
  const FALHOU = { status: 402, error: 'invalid_exact_evm_transaction_failed' };

  it('falha transitória na liquidação: 1 nova tentativa com nova assinatura', async () => {
    const s = sellerComRecusas([FALHOU]);
    const o = new Orcamento(0.05);
    const r = await comprar(req, o, s.deps);
    expect(r.ok).toBe(true);
    expect(s.assinaturas).toEqual(['sig1', 'sig2']);
    expect(o.gastoConfirmadoUsdc).toBeCloseTo(0.01, 6);
  });

  it('repete no máximo uma vez e libera a reserva com o motivo', async () => {
    const s = sellerComRecusas([FALHOU, FALHOU, FALHOU]);
    const o = new Orcamento(0.05);
    const r = await comprar(req, o, s.deps);
    expect(s.assinaturas).toHaveLength(2);
    expect(r).toEqual({
      ok: false,
      motivo: 'seller recusou o pagamento (HTTP 402: invalid_exact_evm_transaction_failed)',
    });
    expect(o.saldoDisponivelUsdc).toBeCloseTo(0.05, 6);
  });

  it.each([
    { status: 402, error: 'invalid_signature' },
    { status: 400, error: 'body inválido' },
  ])('recusa não transitória ($status $error) não repete', async (e) => {
    const s = sellerComRecusas([e]);
    const r = await comprar(req, new Orcamento(0.05), s.deps);
    expect(r.ok).toBe(false);
    expect(s.assinaturas).toHaveLength(1);
  });

  it('enviarPago loga status e motivo da recusa', async () => {
    const avisos: string[] = [];
    const warn = console.warn;
    console.warn = (m: string) => avisos.push(m);
    try {
      const r = await enviarPago(
        () => Promise.resolve({ status: 400, body: { error: 'x' } }),
        () => Promise.resolve('sig'),
        '/rede-economica/cotacoes',
      );
      expect(r.motivo).toBe('x');
    } finally {
      console.warn = warn;
    }
    expect(JSON.parse(avisos[0] ?? '{}')).toMatchObject({
      evento: 'x402.recusa',
      status: 400,
      motivo: 'x',
      repetir: false,
    });
  });

  it('motivoRecusa ignora corpos sem texto', () => {
    expect(motivoRecusa({ status: 500, body: null })).toBeUndefined();
    expect(motivoRecusa({ status: 500, body: { erro: 1 } })).toBeUndefined();
  });
});
