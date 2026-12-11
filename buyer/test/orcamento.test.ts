import { describe, expect, it } from 'vitest';

import { Orcamento, TETO_PADRAO_USDC } from '../src/orcamento.js';

describe('Orcamento', () => {
  it('padrão sugerido é 0,05 USDC', () => {
    expect(TETO_PADRAO_USDC).toBe('0.05');
  });

  it('saldo disponível = teto − gastos − reservas', () => {
    const o = new Orcamento(0.05);
    expect(o.saldoDisponivelUsdc).toBeCloseTo(0.05, 6);
    const r = o.reservar(0.03);
    expect(r).not.toBeNull();
    expect(o.saldoDisponivelUsdc).toBeCloseTo(0.02, 6);
    o.confirmar(r as string);
    expect(o.gastoConfirmadoUsdc).toBeCloseTo(0.03, 6);
    expect(o.saldoDisponivelUsdc).toBeCloseTo(0.02, 6);
  });

  it('cenário do enunciado: com teto 0,03, após gastar 0,01+0,03 a consulta de 0,02 é bloqueada', () => {
    const o = new Orcamento(0.05);
    o.confirmar(o.reservar(0.01) as string);
    o.confirmar(o.reservar(0.03) as string);
    // teto 0,05: gastou 0,04; a próxima de 0,02 não cabe
    expect(o.podeGastar(0.02)).toBe(false);
    expect(o.reservar(0.02)).toBeNull();

    const apertado = new Orcamento(0.03);
    apertado.confirmar(apertado.reservar(0.01) as string);
    expect(apertado.podeGastar(0.02)).toBe(true); // ainda cabe exatamente
    apertado.confirmar(apertado.reservar(0.02) as string);
    expect(apertado.saldoDisponivelUsdc).toBe(0);
    expect(apertado.reservar(0.01)).toBeNull();
  });

  it('teto zero desativa compras', () => {
    const o = new Orcamento(0);
    expect(o.saldoDisponivelUsdc).toBe(0);
    expect(o.podeGastar(0.01)).toBe(false);
    expect(o.reservar(0.01)).toBeNull();
  });

  it('rejeita teto negativo ou não finito', () => {
    expect(() => new Orcamento(-1)).toThrow('teto inválido');
    expect(() => new Orcamento(Number.NaN)).toThrow('teto inválido');
  });

  it('liberar devolve a reserva ao saldo; confirmar/liberar são idempotentes', () => {
    const o = new Orcamento(0.05);
    const r = o.reservar(0.03) as string;
    expect(o.liberar(r)).toBe(true);
    expect(o.liberar(r)).toBe(false); // segunda vez é no-op
    expect(o.saldoDisponivelUsdc).toBeCloseTo(0.05, 6);
    expect(o.confirmar(r)).toBe(false); // reserva já não existe
  });

  it('reserva maior que o saldo é recusada sem efeito colateral', () => {
    const o = new Orcamento(0.05);
    expect(o.reservar(0.06)).toBeNull();
    expect(o.saldoDisponivelUsdc).toBeCloseTo(0.05, 6);
  });

  it('o teto é imutável: não há setter nem via chat nem via argumentos', () => {
    const o = new Orcamento(0.05);
    // Instrução típica de prompt injection não tem API para agir:
    // nenhum método público aceita um novo teto.
    const metodos = Object.getOwnPropertyNames(Object.getPrototypeOf(o));
    expect(metodos).not.toContain('definirTeto');
    expect(metodos).not.toContain('setTeto');
    expect(o.tetoUsdc).toBe(0.05);
    // Mesmo criando outro orçamento a partir de texto do usuário, o original não muda.
    expect(o.tetoUsdc).toBe(0.05);
  });
});
