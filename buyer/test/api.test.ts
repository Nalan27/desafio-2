import { describe, expect, it, vi } from 'vitest';

import type { ConverseSaida } from '../src/agente.js';
import { handleBuyerRequest, type ApiDeps } from '../src/api.js';

const TOKEN_OK = 'token-valido';
const AUTH = { authorization: `Bearer ${TOKEN_OK}` };

const converseFim = (): Promise<ConverseSaida> =>
  Promise.resolve({
    stopReason: 'end_turn',
    message: { role: 'assistant', content: [{ text: 'escolhi a Veloz' }] },
  });

const deps = (over: Partial<ApiDeps> = {}): ApiDeps => ({
  verificarToken: (t) => Promise.resolve(t === TOKEN_OK ? { sub: 'user-1' } : null),
  converse: converseFim,
  http: () => Promise.resolve({ status: 404, body: {} }),
  assinar: () => Promise.resolve('sig'),
  sellerUrl: 'http://seller.local',
  sellerPayTo: '0x1234567890abcdef1234567890abcdef12345678',
  ...over,
});

describe('autorização Cognito', () => {
  it('sem token retorna 401 e NÃO cria tarefa nem inicia compra', async () => {
    const converse = vi.fn(converseFim);
    const http = vi.fn(deps().http);
    const res = await handleBuyerRequest(
      { method: 'POST', path: '/tarefas', body: { pedido: 'x' } },
      deps({ converse, http }),
    );
    expect(res.status).toBe(401);
    expect(converse).not.toHaveBeenCalled();
    expect(http).not.toHaveBeenCalled();
  });

  it('token inválido retorna 401', async () => {
    const res = await handleBuyerRequest(
      {
        method: 'POST',
        path: '/tarefas',
        headers: { authorization: 'Bearer ruim' },
        body: { pedido: 'x' },
      },
      deps(),
    );
    expect(res.status).toBe(401);
  });

  it('GET /saude é pública', async () => {
    const res = await handleBuyerRequest({ method: 'GET', path: '/saude' }, deps());
    expect(res.status).toBe(200);
  });

  it('rota desconhecida com token válido retorna 404; sem token, 401', async () => {
    expect(
      (await handleBuyerRequest({ method: 'GET', path: '/nada', headers: AUTH }, deps())).status,
    ).toBe(404);
    expect((await handleBuyerRequest({ method: 'GET', path: '/nada' }, deps())).status).toBe(401);
  });
});

describe('POST /tarefas', () => {
  it('executa a tarefa e devolve o resultado com teto padrão', async () => {
    const res = await handleBuyerRequest(
      { method: 'POST', path: '/tarefas', headers: AUTH, body: { pedido: 'entregar até sexta' } },
      deps(),
    );
    expect(res.status).toBe(200);
    const body = res.body as { resposta: string; totalGastoUsdc: number };
    expect(body.resposta).toContain('Veloz');
    expect(body.totalGastoUsdc).toBe(0);
  });

  it('tetoUsdc=0 do body (Opções avançadas) desativa compras', async () => {
    const converse = (): Promise<ConverseSaida> =>
      Promise.resolve({
        stopReason: 'tool_use',
        message: {
          role: 'assistant',
          content: [{ toolUse: { toolUseId: 't', name: 'consultar_expressa', input: {} } }],
        },
      });
    const http = (): Promise<{ status: number; body: unknown }> =>
      Promise.resolve({
        status: 402,
        body: {
          accepts: [
            {
              scheme: 'exact',
              network: 'eip155:84532',
              asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
              amount: '30000',
              maxTimeoutSeconds: 60,
              payTo: '0x1234567890abcdef1234567890abcdef12345678',
            },
          ],
        },
      });
    const res = await handleBuyerRequest(
      { method: 'POST', path: '/tarefas', headers: AUTH, body: { pedido: 'p', tetoUsdc: 0 } },
      deps({ converse, http }),
    );
    expect(res.status).toBe(200);
    const body = res.body as { bloqueios: { motivo: string }[] };
    expect(body.bloqueios[0]?.motivo).toContain('saldo insuficiente');
  });

  it('rejeita pedido vazio e teto inválido', async () => {
    expect(
      (
        await handleBuyerRequest(
          { method: 'POST', path: '/tarefas', headers: AUTH, body: {} },
          deps(),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await handleBuyerRequest(
          { method: 'POST', path: '/tarefas', headers: AUTH, body: { pedido: 'p', tetoUsdc: -1 } },
          deps(),
        )
      ).status,
    ).toBe(400);
    // Teto máximo do backend: nem o dono passa de TETO_MAXIMO_USDC pelo body.
    const acimaDoMax = await handleBuyerRequest(
      { method: 'POST', path: '/tarefas', headers: AUTH, body: { pedido: 'p', tetoUsdc: 1.01 } },
      deps(),
    );
    expect(acimaDoMax.status).toBe(400);
    expect((acimaDoMax.body as { erro: string }).erro).toContain('tetoUsdc');
  });
});
