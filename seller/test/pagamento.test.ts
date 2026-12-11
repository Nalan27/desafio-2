import { describe, expect, it } from 'vitest';

import { verificadorDoAmbiente, verificadorFacilitador, type Exigencia } from '../src/pagamento.js';

const exigencia: Exigencia = {
  scheme: 'exact',
  network: 'eip155:84532',
  asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  maxAmountRequired: '0.01',
  payTo: '0x1234567890abcdef1234567890abcdef12345678',
  resource: '/rede-economica/cotacoes',
};

const fetchDe = (status: number, corpo: unknown) => () =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    json: () => Promise.resolve(corpo),
  });

describe('verificadorFacilitador', () => {
  it('aceita quando o facilitador responde isValid', async () => {
    const v = verificadorFacilitador('https://facil.example', fetchDe(200, { isValid: true }));
    expect(await v('sig', exigencia)).toBe(true);
  });

  it('recusa isValid false ou resposta não-ok', async () => {
    expect(
      await verificadorFacilitador('https://facil.example', fetchDe(200, { isValid: false }))(
        'sig',
        exigencia,
      ),
    ).toBe(false);
    expect(
      await verificadorFacilitador('https://facil.example', fetchDe(500, {}))('sig', exigencia),
    ).toBe(false);
  });
});

describe('verificadorDoAmbiente', () => {
  it('retorna null sem FACILITATOR_URL e cria verificador com ela', () => {
    delete process.env['FACILITATOR_URL'];
    expect(verificadorDoAmbiente()).toBeNull();
    process.env['FACILITATOR_URL'] = 'https://facil.example';
    expect(verificadorDoAmbiente()).not.toBeNull();
    delete process.env['FACILITATOR_URL'];
  });
});
