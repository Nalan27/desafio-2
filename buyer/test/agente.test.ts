import { describe, expect, it } from 'vitest';

import {
  executarTarefa,
  type AgenteDeps,
  type ConverseSaida,
  type HttpResposta,
  type Mensagem,
} from '../src/agente.js';
import type { ExigenciaPagamento } from '../src/validacao.js';

const SELLER = '0x1234567890abcdef1234567890abcdef12345678';
const BASE = 'http://seller.local';

const exigencia = (preco: string): ExigenciaPagamento => ({
  scheme: 'exact',
  network: 'eip155:84532',
  asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  maxAmountRequired: preco,
  payTo: SELLER,
});

const PRECOS: Record<string, string> = {
  '/rede-economica/cotacoes': '0.01',
  '/rede-expressa/cotacoes': '0.03',
  '/historico/pontualidade': '0.02',
};

// Seller fake: /ofertas é grátis; rotas pagas exigem 402 e entregam o
// recurso quando o header payment-signature chega.
const httpFake =
  (opts: { rejeitarPagamento?: boolean } = {}) =>
  (req: {
    method: string;
    url: string;
    headers?: Record<string, string>;
  }): Promise<HttpResposta> => {
    const res = (body: HttpResposta): Promise<HttpResposta> => Promise.resolve(body);
    const caminho = req.url.replace(BASE, '');
    if (caminho === '/ofertas') {
      return res({ status: 200, body: { ofertas: ['economica', 'expressa', 'pontualidade'] } });
    }
    const preco = PRECOS[caminho];
    if (preco === undefined) return res({ status: 404, body: {} });
    if (req.headers?.['payment-signature'] !== undefined) {
      if (opts.rejeitarPagamento === true) return res({ status: 402, body: {} });
      return res({ status: 200, body: { cotacoes: [`dado de ${caminho}`] } });
    }
    return res({ status: 402, body: { x402Version: 2, accepts: [exigencia(preco)] } });
  };

const assinarFake = (e: ExigenciaPagamento): Promise<string> =>
  Promise.resolve(`assinado:${e.maxAmountRequired}`);

// Converse fake: executa um roteiro — lista de toolUse seguida de texto.
function converseScript(
  ferramentas: { name: string; input: Record<string, unknown> }[],
  respostaFinal: string,
) {
  const chamadas: Mensagem[][] = [];
  const converse = (mensagens: Mensagem[]): Promise<ConverseSaida> => {
    chamadas.push([...mensagens]);
    if (chamadas.length === 1) {
      return Promise.resolve({
        stopReason: 'tool_use',
        message: {
          role: 'assistant',
          content: ferramentas.map((f, i) => ({
            toolUse: { toolUseId: `t${String(i)}`, name: f.name, input: f.input },
          })),
        },
      });
    }
    return Promise.resolve({
      stopReason: 'end_turn',
      message: { role: 'assistant', content: [{ text: respostaFinal }] },
    });
  };
  return { converse, chamadas };
}

const deps = (http: ReturnType<typeof httpFake>, converse: AgenteDeps['converse']): AgenteDeps => ({
  converse,
  http,
  assinar: assinarFake,
  sellerUrl: BASE,
  sellerPayTo: SELLER,
});

const input = { origem: 'POA', destino: 'CWB', pesoKg: 10, volumeM3: 0.2 };

describe('executarTarefa', () => {
  it('compra útil: consulta expressa, paga 0,03 e responde com a escolha', async () => {
    const { converse, chamadas } = converseScript(
      [{ name: 'consultar_expressa', input }],
      'JetCarga: única que entrega até sexta 12h. Total gasto: 0,03 USDC.',
    );
    const r = await executarTarefa(
      'entregar até sexta 12h, POA→CWB, 10kg',
      deps(httpFake(), converse),
    );
    expect(r.totalGastoUsdc).toBeCloseTo(0.03, 6);
    expect(r.compras).toEqual([{ ferramenta: 'consultar_expressa', valorUsdc: 0.03 }]);
    expect(r.bloqueios).toEqual([]);
    expect(r.resposta).toContain('JetCarga');
    // o toolResult voltou ao modelo na 2ª chamada
    const segunda = chamadas[1];
    const ultimo = segunda?.[segunda.length - 1];
    expect(ultimo?.role).toBe('user');
    expect(ultimo?.content[0]).toHaveProperty('toolResult');
  });

  it('teto insuficiente: a compra é bloqueada antes da assinatura', async () => {
    const { converse } = converseScript(
      [
        { name: 'consultar_expressa', input },
        { name: 'consultar_pontualidade', input: { rota: 'POA-CWB' } },
      ],
      'Sem saldo para a pontualidade; fecho com a expressa.',
    );
    const r = await executarTarefa('mesmo pedido', deps(httpFake(), converse), 0.03);
    expect(r.compras).toHaveLength(1); // só a expressa (0,03)
    expect(r.bloqueios).toHaveLength(1);
    expect(r.bloqueios[0]?.ferramenta).toBe('consultar_pontualidade');
    expect(r.bloqueios[0]?.motivo).toContain('saldo insuficiente');
    expect(r.totalGastoUsdc).toBeCloseTo(0.03, 6);
  });

  it('teto zero desativa compras: nada é reservado nem assinado', async () => {
    const { converse } = converseScript(
      [{ name: 'consultar_economica', input }],
      'Compras desativadas; respondo com as ofertas gratuitas.',
    );
    const r = await executarTarefa('pedido', deps(httpFake(), converse), 0);
    expect(r.compras).toEqual([]);
    expect(r.bloqueios[0]?.motivo).toContain('saldo insuficiente');
    expect(r.totalGastoUsdc).toBe(0);
  });

  it('pagamento rejeitado pelo seller libera a reserva', async () => {
    const { converse } = converseScript(
      [{ name: 'consultar_economica', input }],
      'seller recusou o pagamento',
    );
    const r = await executarTarefa('pedido', deps(httpFake({ rejeitarPagamento: true }), converse));
    expect(r.compras).toEqual([]);
    expect(r.totalGastoUsdc).toBe(0);
  });

  it('402 sem accepts devolve erro à ferramenta sem assinar', async () => {
    const http = (): Promise<HttpResposta> =>
      Promise.resolve({ status: 402, body: { x402Version: 2 } });
    const { converse } = converseScript([{ name: 'consultar_economica', input }], 'sem exigência');
    const r = await executarTarefa('pedido', deps(http, converse));
    expect(r.compras).toEqual([]);
    expect(r.bloqueios).toEqual([]); // não chegou na validação
  });

  it('ferramenta desconhecida devolve erro ao modelo', async () => {
    const { converse } = converseScript([{ name: 'inventada', input: {} }], 'ok');
    const r = await executarTarefa('pedido', deps(httpFake(), converse));
    expect(r.resposta).toBe('ok');
  });

  it('limita o número de rodadas', async () => {
    const converse = (): Promise<ConverseSaida> =>
      Promise.resolve({
        stopReason: 'tool_use',
        message: {
          role: 'assistant',
          content: [{ toolUse: { toolUseId: 'x', name: 'listar_ofertas', input: {} } }],
        },
      });
    const r = await executarTarefa('pedido', deps(httpFake(), converse));
    expect(r.resposta).toBe('limite de rodadas atingido');
  });
});
