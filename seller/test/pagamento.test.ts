import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  atomicoDeUsdc,
  correspondeExigencia,
  facilitadorDoAmbiente,
  facilitadorHttp,
  lerPayload,
  paraBase64,
  type Exigencia,
  type PayloadPagamento,
} from '../src/pagamento.js';

const exigencia: Exigencia = {
  scheme: 'exact',
  network: 'eip155:84532',
  amount: '10000',
  asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  payTo: '0x1234567890abcdef1234567890abcdef12345678',
  maxTimeoutSeconds: 60,
  extra: { name: 'USDC', version: '2' },
};
const payload: PayloadPagamento = {
  x402Version: 2,
  accepted: exigencia,
  payload: { signature: '0x' },
};

const fetchDe = (status: number, corpo: unknown) =>
  vi.fn((...args: [url: string, init: { body: string }]) =>
    Promise.resolve({
      chamada: args,
      ok: status >= 200 && status < 300,
      status,
      json: () => (corpo === 'nao-json' ? Promise.reject(new Error('x')) : Promise.resolve(corpo)),
    }),
  );

afterEach(() => {
  delete process.env['FACILITATOR_URL'];
});

describe('facilitadorHttp', () => {
  it('envia o corpo v2 da spec para /verify', async () => {
    const f = fetchDe(200, { isValid: true, payer: '0xabc' });
    const r = await facilitadorHttp('https://facil.example', f).verificar(payload, exigencia);
    expect(r).toEqual({ isValid: true, payer: '0xabc' });
    const [url, init] = f.mock.calls[0] ?? [];
    expect(url).toBe('https://facil.example/verify');
    expect(JSON.parse(init?.body ?? '')).toEqual({
      x402Version: 2,
      paymentPayload: payload,
      paymentRequirements: exigencia,
    });
  });

  it('verify inválido devolve o motivo do facilitador ou o status HTTP', async () => {
    const motivo = await facilitadorHttp(
      'https://f',
      fetchDe(200, { isValid: false, invalidReason: 'invalid_signature' }),
    ).verificar(payload, exigencia);
    expect(motivo).toEqual({ isValid: false, invalidReason: 'invalid_signature' });
    const http = await facilitadorHttp('https://f', fetchDe(500, 'nao-json')).verificar(
      payload,
      exigencia,
    );
    expect(http).toEqual({ isValid: false, invalidReason: 'facilitador respondeu HTTP 500' });
  });

  it('settle devolve a transação ou o errorReason', async () => {
    const ok = facilitadorHttp('https://f', fetchDe(200, { success: true, transaction: '0x1' }));
    expect(await ok.liquidar(payload, exigencia)).toEqual({ success: true, transaction: '0x1' });

    const pendente = facilitadorHttp(
      'https://f',
      fetchDe(200, { success: false, transaction: '0x2', errorReason: 'settlement_pending' }),
    );
    expect(await pendente.liquidar(payload, exigencia)).toEqual({
      success: false,
      transaction: '0x2',
      errorReason: 'settlement_pending',
    });

    const falha = facilitadorHttp('https://f', fetchDe(502, {}));
    expect(await falha.liquidar(payload, exigencia)).toEqual({
      success: false,
      transaction: '',
      errorReason: 'facilitador respondeu HTTP 502',
    });
  });
});

describe('facilitadorDoAmbiente', () => {
  it('null sem FACILITATOR_URL (ou vazia); instancia com ela', () => {
    expect(facilitadorDoAmbiente()).toBeNull();
    process.env['FACILITATOR_URL'] = '';
    expect(facilitadorDoAmbiente()).toBeNull();
    process.env['FACILITATOR_URL'] = 'https://facil.example';
    expect(facilitadorDoAmbiente()).not.toBeNull();
  });
});

describe('utilitários', () => {
  it('atomicoDeUsdc converte sem ponto flutuante', () => {
    expect(atomicoDeUsdc('0.01')).toBe('10000');
    expect(atomicoDeUsdc('0.03')).toBe('30000');
    expect(atomicoDeUsdc('1')).toBe('1000000');
    expect(atomicoDeUsdc('2.5')).toBe('2500000');
    expect(() => atomicoDeUsdc('0.0000001')).toThrow('preço inválido');
  });

  it('lerPayload decodifica base64 e recusa formatos inválidos', () => {
    expect(lerPayload(paraBase64(payload))).toEqual(payload);
    expect(lerPayload('lixo')).toBeNull();
    expect(lerPayload(paraBase64({ x402Version: 2 }))).toBeNull();
  });

  it('correspondeExigencia compara os campos que definem o pagamento', () => {
    expect(correspondeExigencia(exigencia, exigencia)).toBe(true);
    const maiusculo = { ...exigencia, payTo: exigencia.payTo.toUpperCase().replace('0X', '0x') };
    expect(correspondeExigencia(maiusculo, exigencia)).toBe(true);
    expect(correspondeExigencia({ ...exigencia, amount: '1' }, exigencia)).toBe(false);
    expect(correspondeExigencia({ ...exigencia, network: 'eip155:8453' }, exigencia)).toBe(false);
    expect(correspondeExigencia({ ...exigencia, scheme: 'upto' }, exigencia)).toBe(false);
  });
});
