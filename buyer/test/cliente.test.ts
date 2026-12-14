import { describe, expect, it } from 'vitest';

import { comprar, type HttpCliente } from '../src/cliente.js';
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
});
