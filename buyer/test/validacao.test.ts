import { describe, expect, it, vi } from 'vitest';

import { Orcamento } from '../src/orcamento.js';
import {
  REDE_ESPERADA,
  USDC_BASE_SEPOLIA,
  registrarDecisao,
  validarExigencia,
} from '../src/validacao.js';
import type { ExigenciaPagamento } from '../src/x402.js';

const SELLER = '0x1234567890abcdef1234567890abcdef12345678';

const exigencia = (over: Partial<ExigenciaPagamento> = {}): ExigenciaPagamento => ({
  scheme: 'exact',
  network: REDE_ESPERADA,
  asset: USDC_BASE_SEPOLIA,
  amount: '10000',
  maxTimeoutSeconds: 60,
  extra: { name: 'USDC', version: '2' },
  payTo: SELLER,
  ...over,
});

const valida = (o: Orcamento, e = exigencia()) => validarExigencia(e, { payTo: SELLER }, o);

describe('validarExigencia', () => {
  it('autoriza exigência válida e reserva o valor', () => {
    const o = new Orcamento(0.05);
    const r = valida(o);
    expect(r.ok).toBe(true);
    expect(o.saldoDisponivelUsdc).toBeCloseTo(0.04, 6);
    if (r.ok) {
      expect(o.confirmar(r.reserva)).toBe(true);
    }
  });

  it('bloqueia rede errada (ex.: Base Mainnet)', () => {
    const r = valida(new Orcamento(0.05), exigencia({ network: 'eip155:8453' }));
    expect(r).toEqual({ ok: false, motivo: 'rede inesperada: eip155:8453' });
  });

  it('bloqueia ativo diferente de USDC', () => {
    const r = valida(
      new Orcamento(0.05),
      exigencia({ asset: '0xd9aAEc86B65D86f6A7B5B1b0c42FFA53170b5caB' }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain('ativo inesperado');
  });

  it('bloqueia destinatário que não é o seller esperado', () => {
    const r = valida(
      new Orcamento(0.05),
      exigencia({ payTo: '0x000000000000000000000000000000000000dead' }),
    );
    expect(r).toEqual({ ok: false, motivo: 'destinatário diferente do seller esperado' });
  });

  it('bloqueia scheme desconhecido e valor inválido', () => {
    expect(valida(new Orcamento(0.05), exigencia({ scheme: 'upto' })).ok).toBe(false);
    const r = valida(new Orcamento(0.05), exigencia({ amount: 'abc' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain('valor inválido');
  });

  it('bloqueia ANTES da assinatura quando o valor excede o saldo', () => {
    const o = new Orcamento(0.03);
    o.confirmar(o.reservar(0.01) as string);
    o.confirmar(o.reservar(0.02) as string); // saldo zerado
    const r = valida(o, exigencia({ amount: '20000' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain('saldo insuficiente');
    // nada foi reservado: o saldo continua zero
    expect(o.saldoDisponivelUsdc).toBe(0);
  });
});

describe('registrarDecisao', () => {
  it('emite JSON de log sem dados sensíveis', () => {
    const spy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    registrarDecisao({ autorizada: false, motivo: 'saldo insuficiente', valorUsdc: 0.02 });
    expect(spy).toHaveBeenCalledOnce();
    const linha = JSON.parse(spy.mock.calls[0]?.[0] as string) as Record<string, unknown>;
    expect(linha['evento']).toBe('x402.decisao');
    expect(linha['autorizada']).toBe(false);
    expect(Object.keys(linha)).not.toContain('payTo');
    spy.mockRestore();
  });
});
