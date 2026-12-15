import { describe, expect, it } from 'vitest';

import {
  aPartirDoTitulo,
  executarTarefa,
  type AgenteDeps,
  type ConverseSaida,
  type HttpResposta,
  type Mensagem,
} from '../src/agente.js';
import { paraBase64, type ExigenciaPagamento } from '../src/x402.js';

const atomico = (usdc: string) => String(Math.round(Number(usdc) * 1e6));

const SELLER = '0x1234567890abcdef1234567890abcdef12345678';
const BASE = 'http://seller.local';

const exigencia = (preco: string): ExigenciaPagamento => ({
  scheme: 'exact',
  network: 'eip155:84532',
  asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  amount: atomico(preco),
  maxTimeoutSeconds: 60,
  extra: { name: 'USDC', version: '2' },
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
  (opts: { rejeitarPagamento?: boolean; tx?: string } = {}) =>
  (req: {
    method: string;
    url: string;
    headers?: Record<string, string>;
  }): Promise<HttpResposta> => {
    const res = (body: HttpResposta): Promise<HttpResposta> => Promise.resolve(body);
    const caminho = req.url.replace(BASE, '').split('?')[0] ?? '';
    if (caminho === '/ofertas') {
      return res({ status: 200, body: { ofertas: ['economica', 'expressa', 'pontualidade'] } });
    }
    const preco = PRECOS[caminho];
    if (preco === undefined) return res({ status: 404, body: {} });
    if (req.headers?.['PAYMENT-SIGNATURE'] !== undefined) {
      if (opts.rejeitarPagamento === true) return res({ status: 402, body: {} });
      return res({
        status: 200,
        body: { cotacoes: [`dado de ${caminho}`] },
        ...(opts.tx === undefined
          ? {}
          : {
              headers: { 'payment-response': paraBase64({ success: true, transaction: opts.tx }) },
            }),
      });
    }
    return res({ status: 402, body: { x402Version: 2, accepts: [exigencia(preco)] } });
  };

const assinarFake = (e: ExigenciaPagamento): Promise<string> =>
  Promise.resolve(`assinado:${e.amount}`);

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
  it('informa ao modelo a data e hora atuais de Brasília', async () => {
    const { converse, chamadas } = converseScript([], 'ok');
    await executarTarefa('qualquer', {
      ...deps(httpFake(), converse),
      agora: () => new Date('2026-12-18T17:05:00Z'),
    });
    const texto = (chamadas[0]?.[0]?.content[0] as { text: string }).text;
    expect(texto).toContain('Agora: sexta-feira, 18/12/2026, 14:05 (Brasília)');
  });

  it('registra o hash da liquidação vindo do PAYMENT-RESPONSE', async () => {
    const { converse } = converseScript([{ name: 'consultar_economica', input }], 'ok');
    const r = await executarTarefa('folgado', deps(httpFake({ tx: '0xfeed' }), converse));
    expect(r.compras).toEqual([
      { ferramenta: 'consultar_economica', valorUsdc: 0.01, transacao: '0xfeed' },
    ]);
  });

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

  it('limite não vai ao seller e o resultado volta anotado com o prazo', async () => {
    const corpos: unknown[] = [];
    const http: AgenteDeps['http'] = (req) => {
      if (req.headers?.['PAYMENT-SIGNATURE'] === undefined) return httpFake()(req);
      corpos.push(req.body);
      return Promise.resolve({
        status: 200,
        body: {
          cotacoes: [
            { transportadora: 'Veloz', precoBrl: 83, entregaPrevista: '2026-12-16T11:00:00-03:00' },
          ],
        },
      });
    };
    const { converse, chamadas } = converseScript(
      [{ name: 'consultar_expressa', input: { ...input, limite: '2026-12-16T08:00:00-03:00' } }],
      'ok',
    );
    await executarTarefa('pedido', deps(http, converse));
    expect(corpos).toEqual([input]);
    const resultado = chamadas[1]?.at(-1)?.content[0] as {
      toolResult: { content: { json: { cotacoes: { cumpreLimite: boolean }[] } }[] };
    };
    expect(resultado.toolResult.content[0]?.json.cotacoes[0]?.cumpreLimite).toBe(false);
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

describe('argumentos inválidos e recusas do seller', () => {
  it('pesoKg/volumeM3 em texto viram números antes de ir ao seller', async () => {
    const corpos: unknown[] = [];
    const base = httpFake();
    const http: AgenteDeps['http'] = (req) => {
      if (!req.url.endsWith('/ofertas')) corpos.push(req.body);
      return base(req);
    };
    const { converse } = converseScript(
      [
        {
          name: 'consultar_economica',
          input: { ...input, pesoKg: '10', volumeM3: '0,2', limite: 'x' },
        },
      ],
      'ok',
    );
    const r = await executarTarefa('pedido', deps(http, converse));
    expect(corpos).toEqual([input, input]);
    expect(r.compras).toHaveLength(1);
  });

  it('texto não numérico segue como está e o 400 volta ao modelo sem assinar', async () => {
    const assinados: string[] = [];
    const http: AgenteDeps['http'] = (req) =>
      req.url.endsWith('/ofertas')
        ? Promise.resolve({ status: 200, body: {} })
        : Promise.resolve({ status: 400, body: { erro: 'pesoKg deve ser número' } });
    const { converse, chamadas } = converseScript(
      [{ name: 'consultar_expressa', input: { ...input, pesoKg: 'dez' } }],
      'ok',
    );
    const r = await executarTarefa('pedido', {
      ...deps(http, converse),
      assinar: (e) => {
        assinados.push(e.amount);
        return Promise.resolve('x');
      },
    });
    expect(assinados).toEqual([]);
    expect(r.compras).toEqual([]);
    expect(r.totalGastoUsdc).toBe(0);
    const resultado = chamadas[1]?.at(-1)?.content[0] as {
      toolResult: { content: { json: { erro: string } }[] };
    };
    expect(resultado.toolResult.content[0]?.json.erro).toContain(
      'nada foi pago (HTTP 400: pesoKg deve ser número)',
    );
  });

  it('falha transitória na liquidação é repetida uma vez e a compra conclui', async () => {
    let pagos = 0;
    const base = httpFake();
    const http: AgenteDeps['http'] = (req) => {
      if (req.headers?.['PAYMENT-SIGNATURE'] !== undefined && ++pagos === 1) {
        return Promise.resolve({
          status: 402,
          body: { x402Version: 2, error: 'invalid_exact_evm_transaction_failed', accepts: [] },
        });
      }
      return base(req);
    };
    const { converse } = converseScript([{ name: 'consultar_economica', input }], 'ok');
    const r = await executarTarefa('pedido', deps(http, converse));
    expect(pagos).toBe(2);
    expect(r.compras).toEqual([{ ferramenta: 'consultar_economica', valorUsdc: 0.01 }]);
    expect(r.totalGastoUsdc).toBeCloseTo(0.01, 6);
  });
});

describe('mesmo dado não é pago duas vezes', () => {
  const contando = () => {
    const pagos: string[] = [];
    const base = httpFake();
    const http: AgenteDeps['http'] = (req) => {
      if (req.headers?.['PAYMENT-SIGNATURE'] !== undefined) pagos.push(req.url.replace(BASE, ''));
      return base(req);
    };
    return { http, pagos };
  };

  it('pontualidade vai ao seller pela rota e a 2ª consulta da rota reusa a compra', async () => {
    const { http, pagos } = contando();
    const { converse, chamadas } = converseScript(
      [
        { name: 'consultar_pontualidade', input: { rota: 'POA-CWB', transportadora: 'Veloz' } },
        { name: 'consultar_pontualidade', input: { rota: 'POA-CWB', transportadora: 'TransLog' } },
      ],
      'ok',
    );
    const r = await executarTarefa('pedido', deps(http, converse), 0.05);
    expect(pagos).toEqual(['/historico/pontualidade?rota=POA-CWB']);
    expect(r.compras).toEqual([{ ferramenta: 'consultar_pontualidade', valorUsdc: 0.02 }]);
    expect(r.bloqueios).toEqual([]);
    const resultados = chamadas[1]?.at(-1)?.content as {
      toolResult: { content: { json: unknown }[] };
    }[];
    expect(resultados[1]?.toolResult.content[0]?.json).toEqual(
      resultados[0]?.toolResult.content[0]?.json,
    );
  });

  it('cotação repetida com os mesmos argumentos é paga uma vez; outra rota paga de novo', async () => {
    const { http, pagos } = contando();
    const { converse } = converseScript(
      [
        { name: 'consultar_expressa', input },
        { name: 'consultar_expressa', input: { ...input, pesoKg: '10' } },
        { name: 'consultar_expressa', input: { ...input, destino: 'GRU' } },
      ],
      'ok',
    );
    const r = await executarTarefa('pedido', deps(http, converse), 0.1);
    expect(pagos).toHaveLength(2);
    expect(r.totalGastoUsdc).toBeCloseTo(0.06, 6);
  });
});

describe('aPartirDoTitulo', () => {
  it('descarta texto antes do primeiro título', () => {
    const r = aPartirDoTitulo('Recomendação\nMesmo sem TransLog...\n\n## Veloz · rede expressa\nx');
    expect(r).toBe('## Veloz · rede expressa\nx');
  });

  it.each(['## Já começa no título', 'sem título nenhum', 'texto com ## no meio'])(
    'mantém %j',
    (t) => {
      expect(aPartirDoTitulo(t)).toBe(t);
    },
  );

  it('a resposta da tarefa já sai a partir do título', async () => {
    const { converse } = converseScript(
      [{ name: 'listar_ofertas', input: {} }],
      'Preâmbulo.\n## Veloz · rede expressa',
    );
    const r = await executarTarefa('pedido', deps(httpFake(), converse));
    expect(r.resposta).toBe('## Veloz · rede expressa');
  });
});

describe('cobertura publicada em /ofertas', () => {
  const OFERTAS = {
    ofertas: Object.keys(PRECOS).map((caminho) => ({
      caminho,
      cobertura: { rotas: ['POA-CWB', 'POA-GRU'] },
      ...(caminho === '/rede-economica/cotacoes' ? { prazoMinimoDias: { 'POA-CWB': 3 } } : {}),
    })),
  };
  const comCobertura = () => {
    const urls: string[] = [];
    const base = httpFake();
    const http: AgenteDeps['http'] = (req) => {
      urls.push(req.url.replace(BASE, ''));
      return req.url.endsWith('/ofertas')
        ? Promise.resolve({ status: 200, body: OFERTAS })
        : base(req);
    };
    return { http, urls };
  };

  it('rota fora da cobertura: bloqueia sem consultar a rota paga nem assinar', async () => {
    const { http, urls } = comCobertura();
    const assinados: string[] = [];
    const { converse } = converseScript(
      [
        { name: 'consultar_economica', input: { ...input, destino: 'REC' } },
        { name: 'consultar_pontualidade', input: { rota: 'POA-REC' } },
      ],
      'POA-REC não é atendida.',
    );
    const r = await executarTarefa('POA→REC', {
      ...deps(http, converse),
      assinar: (e) => {
        assinados.push(e.amount);
        return Promise.resolve('x');
      },
    });
    expect(r.totalGastoUsdc).toBe(0);
    expect(r.compras).toEqual([]);
    expect(r.bloqueios.map((b) => b.motivo)).toEqual([
      'rota POA-REC fora da cobertura do seller (POA-CWB, POA-GRU)',
      'rota POA-REC fora da cobertura do seller (POA-CWB, POA-GRU)',
    ]);
    expect(assinados).toEqual([]);
    expect(urls).toEqual(['/ofertas']);
  });

  it('rota coberta segue para a compra; /ofertas é lido uma vez por tarefa', async () => {
    const { http, urls } = comCobertura();
    const { converse } = converseScript(
      [
        { name: 'listar_ofertas', input: {} },
        { name: 'consultar_expressa', input },
      ],
      'ok',
    );
    const r = await executarTarefa('POA→CWB', deps(http, converse));
    expect(r.compras).toEqual([{ ferramenta: 'consultar_expressa', valorUsdc: 0.03 }]);
    expect(urls.filter((u) => u === '/ofertas')).toHaveLength(1);
  });

  // terça 15/12/2026 11:20 em Brasília; econômica POA-CWB entrega no mínimo sexta 18/12 23:59
  const terca = () => new Date('2026-12-15T14:20:00Z');

  it('econômica que não cumpre o limite é bloqueada sem consultar a rota paga', async () => {
    const { http, urls } = comCobertura();
    const { converse } = converseScript(
      [
        {
          name: 'consultar_economica',
          input: { ...input, limite: '2026-12-17T12:00:00-03:00' },
        },
      ],
      'ok',
    );
    const r = await executarTarefa('pedido', { ...deps(http, converse), agora: terca });
    expect(r.compras).toEqual([]);
    expect(r.bloqueios).toEqual([
      {
        ferramenta: 'consultar_economica',
        motivo:
          'rede econômica não cumpre o limite (quinta-feira, 17/12 às 12:00): o menor prazo em POA-CWB é 3 dias, entrega até sexta-feira, 18/12 às 23:59',
      },
    ]);
    expect(urls).toEqual(['/ofertas']);
  });

  it.each([
    ['limite que a econômica cumpre', { limite: '2026-12-18T23:59:00-03:00' }],
    ['sem limite', {}],
    ['rota sem prazo publicado', { destino: 'GRU', limite: '2026-12-15T23:00:00-03:00' }],
  ])('econômica segue para a compra: %s', async (_, extra) => {
    const { http } = comCobertura();
    const { converse } = converseScript(
      [{ name: 'consultar_economica', input: { ...input, ...extra } }],
      'ok',
    );
    const r = await executarTarefa('pedido', { ...deps(http, converse), agora: terca });
    expect(r.bloqueios).toEqual([]);
    expect(r.compras).toEqual([{ ferramenta: 'consultar_economica', valorUsdc: 0.01 }]);
  });

  it('pontualidade sem rota não é bloqueada pela cobertura', async () => {
    const { http } = comCobertura();
    const { converse } = converseScript(
      [{ name: 'consultar_pontualidade', input: { transportadora: 'Veloz' } }],
      'ok',
    );
    const r = await executarTarefa('qual a pontualidade da Veloz?', deps(http, converse));
    expect(r.compras).toEqual([{ ferramenta: 'consultar_pontualidade', valorUsdc: 0.02 }]);
  });
});
