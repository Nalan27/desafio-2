// Agente do buyer (issue #16): loop de tool-use compatível com a API
// Converse do Amazon Bedrock. As dependências de rede e assinatura são
// injetadas — em produção, `converse` chama o Bedrock e `assinar` usa a
// chave KMS; em testes, dublês rodam sem AWS.

import { descreverRecusa, enviarPago, motivoRecusa } from './cliente.js';
import { Orcamento, TETO_PADRAO_USDC } from './orcamento.js';
import { anotarPrazo, fimDoDiaBrasilia, textoBrasilia } from './prazo.js';
import { registrarDecisao, validarExigencia } from './validacao.js';
import {
  type ExigenciaPagamento,
  lerLiquidacao,
  lerPagamentoExigido,
  type RecursoX402,
} from './x402.js';

export interface BlocoTexto {
  text: string;
}
export interface BlocoToolUse {
  toolUse: { toolUseId: string; name: string; input: Record<string, unknown> };
}
export interface BlocoToolResult {
  toolResult: { toolUseId: string; content: { json: unknown }[] };
}
export type Bloco = BlocoTexto | BlocoToolUse | BlocoToolResult;

export interface Mensagem {
  role: 'user' | 'assistant';
  content: Bloco[];
}

export interface ConverseSaida {
  stopReason: string;
  message?: Mensagem;
}

export interface HttpResposta {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

export interface AgenteDeps {
  converse: (mensagens: Mensagem[], tools: ToolSpec[]) => Promise<ConverseSaida>;
  http: (req: {
    method: string;
    url: string;
    body?: unknown;
    headers?: Record<string, string>;
  }) => Promise<HttpResposta>;
  /** Assina a exigência 402 e devolve o PAYMENT-SIGNATURE (KMS em prod). */
  assinar: (exigencia: ExigenciaPagamento, recurso?: RecursoX402) => Promise<string>;
  sellerUrl: string;
  sellerPayTo: string;
  /** Relógio injetável (testes); padrão: agora. */
  agora?: () => Date;
}

interface ToolSpec {
  name: string;
  description: string;
  inputSchema: { json: unknown };
}

const COTACAO_SCHEMA = {
  type: 'object',
  properties: {
    origem: { type: 'string' },
    destino: { type: 'string' },
    pesoKg: { type: 'number' },
    volumeM3: { type: 'number' },
    limite: {
      type: 'string',
      description:
        'Horário-limite de entrega em ISO 8601 com offset, ex.: 2026-12-16T12:00:00-03:00',
    },
  },
  required: ['origem', 'destino', 'pesoKg', 'volumeM3', 'limite'],
};

const TOOLS: ToolSpec[] = [
  {
    name: 'listar_ofertas',
    description: 'Lista as ofertas do seller: preço em USDC, cobertura e atualização.',
    inputSchema: { json: { type: 'object', properties: {} } },
  },
  {
    name: 'consultar_economica',
    description: 'Compra cotações da rede econômica (preço e prazo em dias por rota/peso/volume).',
    inputSchema: { json: COTACAO_SCHEMA },
  },
  {
    name: 'consultar_expressa',
    description: 'Compra cotações da rede expressa (janela de coleta e hora prevista de entrega).',
    inputSchema: { json: COTACAO_SCHEMA },
  },
  {
    name: 'consultar_pontualidade',
    description:
      'Compra o histórico de pontualidade de todas as transportadoras de uma rota (%, período, amostra). Uma consulta por rota já traz todas.',
    inputSchema: {
      json: {
        type: 'object',
        properties: { rota: { type: 'string', description: 'Origem-destino, ex.: POA-CWB' } },
        required: ['rota'],
      },
    },
  },
];

export interface ResultadoTarefa {
  resposta: string;
  totalGastoUsdc: number;
  /** `transacao`: hash on-chain da liquidação (header PAYMENT-RESPONSE). */
  compras: { ferramenta: string; valorUsdc: number; transacao?: string }[];
  bloqueios: { ferramenta: string; motivo: string }[];
}

interface CompraPaga {
  ferramenta: string;
  caminho: string;
  method: 'GET' | 'POST';
}

const PAGAS: Record<string, CompraPaga> = {
  consultar_economica: {
    ferramenta: 'consultar_economica',
    caminho: '/rede-economica/cotacoes',
    method: 'POST',
  },
  consultar_expressa: {
    ferramenta: 'consultar_expressa',
    caminho: '/rede-expressa/cotacoes',
    method: 'POST',
  },
  consultar_pontualidade: {
    ferramenta: 'consultar_pontualidade',
    caminho: '/historico/pontualidade',
    method: 'GET',
  },
};

const SYSTEM = `Você escolhe a transportadora que atende ao prazo do usuário.

Comece por listar_ofertas (gratuita): ela traz preço e rotas cobertas. Se a
rota pedida não estiver coberta, responda só com isso, sem comprar nada.

Compra de dados: compre só a informação que muda a decisão, uma ferramenta paga
por vez — decida a próxima compra depois de ver o resultado da anterior.
- Prazo folgado (cabe em 3 dias ou mais): a rede econômica basta.
- Prazo apertado (horário-limite em até 2 dias): vá direto à expressa e não
  compre a econômica.
- Se uma única expressa cumprir o prazo, encerre; se duas cumprirem e a
  diferença de preço for aceitável, consulte a pontualidade uma única vez,
  pela rota: ela traz todas as transportadoras.
- Se a pontualidade não puder ser consultada, escolha a mais barata entre as
  que cumprem.

Prazo: passe sempre \`limite\` nas cotações. O sistema devolve em cada
cotação \`entregaTexto\`, \`cumpreLimite\` e \`folgaHoras\`, e indica
\`maisBarataQueCumpre\`. Use esses campos — não compare horários por conta
própria. Datas na resposta: copie \`entregaTexto\` e \`limiteTexto\` exatamente
como vieram; nunca calcule dia da semana. Se a econômica for bloqueada por não
cumprir o limite, siga para a expressa. Uma opção com \`cumpreLimite: false\`
nunca pode ser recomendada como se cumprisse. Recomende a
\`maisBarataQueCumpre\`, salvo quando a pontualidade justificar pagar até
R$ 10 a mais por outra que também cumpra.

Horários vêm em ISO com offset (-03:00 = Brasília). Resolva "hoje", "amanhã"
e dias da semana a partir de "Agora" abaixo para montar o \`limite\`.

Resposta: Markdown em português, concisa, sem emojis nem símbolos como ✓,
começando direto pelo título (nada antes dele), exatamente neste formato:

## <Transportadora> · rede <econômica|expressa>
**Entrega prevista:** <entregaTexto> · **Frete:** R$ <valor>

### Por que
- <2 a 3 tópicos curtos>

### Opções avaliadas
- **<Transportadora>** — <entregaTexto> — R$ <valor> — cumpre | não cumpre (<motivo curto>)

Não mencione o gasto com dados nem USDC (a interface já mostra). Se nenhuma
opção cumprir, diga isso no título e recomende a mais próxima do prazo.`;

/** "sexta-feira, 18/12/2026 14:05" no fuso de Brasília. */
const agoraBrasilia = (d: Date) =>
  new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);

const MAX_RODADAS = 8;

const registrarLiquidacao = (recurso: string, transacao: string | undefined) => {
  console.info(JSON.stringify({ evento: 'x402.liquidacao', recurso, transacao }));
};

/** Rota pedida à ferramenta: origem-destino nas cotações, `rota` na pontualidade. */
const rotaDoInput = (input: Record<string, unknown>): string | undefined => {
  const { origem, destino, rota } = input;
  if (typeof origem === 'string' && typeof destino === 'string') return `${origem}-${destino}`;
  return typeof rota === 'string' ? rota : undefined;
};

/** O modelo às vezes manda números como texto ("10", "0,2"): normaliza antes do seller. */
const NUMERICOS = ['pesoKg', 'volumeM3'] as const;
function normalizarCotacao(cotacao: Record<string, unknown>): Record<string, unknown> {
  const out = { ...cotacao };
  for (const k of NUMERICOS) {
    const v = out[k];
    if (typeof v !== 'string') continue;
    const n = Number(v.trim().replace(',', '.'));
    if (v.trim() !== '' && Number.isFinite(n)) out[k] = n;
  }
  return out;
}

/** Resposta final a partir do título: descarta texto que o modelo ponha antes do `## `. */
export const aPartirDoTitulo = (texto: string): string => {
  const i = texto.search(/^## /m);
  return i > 0 ? texto.slice(i) : texto;
};

interface OfertaPublicada {
  cobertura?: { rotas?: unknown };
  prazoMinimoDias?: Record<string, unknown>;
}

const ofertaDe = (ofertas: unknown, caminho: string): OfertaPublicada | undefined => {
  const lista = (ofertas as { ofertas?: unknown } | null)?.ofertas;
  if (!Array.isArray(lista)) return undefined;
  return lista.find(
    (o): o is OfertaPublicada =>
      typeof o === 'object' && o !== null && (o as { caminho?: unknown }).caminho === caminho,
  );
};

/** Rotas cobertas pela oferta em /ofertas; null se o seller não as publicar. */
function coberturaDe(oferta: OfertaPublicada | undefined): readonly string[] | null {
  const rotas = oferta?.cobertura?.rotas;
  return Array.isArray(rotas) && rotas.every((r) => typeof r === 'string') ? rotas : null;
}

/**
 * Motivo para não comprar a econômica quando nem o menor prazo publicado pelo
 * seller para a rota cumpre o limite; null se pode cumprir ou se faltam dados.
 */
function economicaNaoCumpre(
  oferta: OfertaPublicada | undefined,
  rota: string | undefined,
  limite: unknown,
  agora: Date,
): string | null {
  const dias = rota === undefined ? undefined : oferta?.prazoMinimoDias?.[rota];
  const fim = typeof limite === 'string' ? new Date(limite) : null;
  if (typeof dias !== 'number' || fim === null || Number.isNaN(fim.getTime())) return null;
  const entrega = fimDoDiaBrasilia(agora, dias);
  return entrega.getTime() <= fim.getTime()
    ? null
    : `rede econômica não cumpre o limite (${textoBrasilia(fim)}): o menor prazo em ${rota ?? ''} é ${String(dias)} dias, entrega até ${textoBrasilia(entrega)}`;
}

async function executarFerramenta(
  name: string,
  input: Record<string, unknown>,
  deps: AgenteDeps,
  orcamento: Orcamento,
  rastreio: Pick<ResultadoTarefa, 'compras' | 'bloqueios'>,
  ofertas: () => Promise<unknown>,
  comprados: Map<string, unknown>,
): Promise<unknown> {
  if (name === 'listar_ofertas') return ofertas();
  const paga = PAGAS[name];
  if (paga === undefined) return { erro: `ferramenta desconhecida: ${name}` };

  const { limite, ...resto } = input;
  const agora = deps.agora?.() ?? new Date();
  const bloquear = (motivo: string) => {
    registrarDecisao({ autorizada: false, motivo, recurso: paga.caminho });
    rastreio.bloqueios.push({ ferramenta: name, motivo });
    return { erro: `compra bloqueada antes da assinatura: ${motivo}` };
  };

  // Rota fora da cobertura publicada: nem consulta a rota paga.
  const rota = rotaDoInput(input);
  const oferta = ofertaDe(await ofertas(), paga.caminho);
  const cobertura = coberturaDe(oferta);
  if (rota !== undefined && cobertura !== null && !cobertura.includes(rota)) {
    return bloquear(`rota ${rota} fora da cobertura do seller (${cobertura.join(', ')})`);
  }
  // Econômica que não tem como cumprir o limite: não paga por dado inútil.
  const semPrazo = economicaNaoCumpre(oferta, rota, limite, agora);
  if (semPrazo !== null) return bloquear(semPrazo);

  const cotacao = normalizarCotacao(resto);
  const pontualidade = name === 'consultar_pontualidade';
  const query = pontualidade && rota !== undefined ? `?rota=${encodeURIComponent(rota)}` : '';
  const pedido = async (headers?: Record<string, string>) =>
    deps.http({
      method: paga.method,
      url: `${deps.sellerUrl}${paga.caminho}${query}`,
      ...(pontualidade ? {} : { body: cotacao }),
      ...(headers === undefined ? {} : { headers }),
    });

  // O mesmo dado não é pago duas vezes na mesma tarefa.
  const chave = `${paga.caminho}${query} ${pontualidade ? '' : JSON.stringify(cotacao)}`;
  if (comprados.has(chave)) {
    console.info(JSON.stringify({ evento: 'x402.reuso', recurso: paga.caminho }));
    return anotarPrazo(comprados.get(chave), limite, agora);
  }

  const primeiro = await pedido();
  if (primeiro.status === 200) return primeiro.body;
  if (primeiro.status !== 402) {
    // Pedido recusado antes de qualquer cobrança: o modelo corrige os argumentos.
    const motivo = motivoRecusa(primeiro);
    console.warn(
      JSON.stringify({
        evento: 'x402.recusa',
        recurso: paga.caminho,
        status: primeiro.status,
        motivo,
      }),
    );
    return {
      erro: `pedido recusado pelo seller, nada foi pago (${descreverRecusa(primeiro.status, motivo)}); corrija os argumentos e tente de novo`,
      ...(typeof primeiro.body === 'object' && primeiro.body !== null
        ? { resposta: primeiro.body }
        : {}),
    };
  }

  const exigido = lerPagamentoExigido(primeiro);
  const exigencia = exigido?.accepts[0];
  if (exigencia === undefined) {
    return { erro: 'resposta 402 sem exigência de pagamento' };
  }
  const v = validarExigencia(exigencia, { payTo: deps.sellerPayTo }, orcamento);
  if (!v.ok) return bloquear(v.motivo);

  registrarDecisao({
    autorizada: true,
    valorUsdc: v.valorUsdc,
    recurso: paga.caminho,
  });
  try {
    const pago = await enviarPago(
      pedido,
      () => deps.assinar(exigencia, exigido?.resource),
      paga.caminho,
    );
    if (pago.status === 200) {
      orcamento.confirmar(v.reserva);
      const transacao = lerLiquidacao(pago.headers)?.transaction;
      registrarLiquidacao(paga.caminho, transacao);
      rastreio.compras.push({
        ferramenta: name,
        valorUsdc: v.valorUsdc,
        ...(transacao === undefined || transacao === '' ? {} : { transacao }),
      });
      comprados.set(chave, pago.body);
      return anotarPrazo(pago.body, limite, agora);
    }
    orcamento.liberar(v.reserva);
    return {
      erro: `pagamento rejeitado pelo seller (${descreverRecusa(pago.status, pago.motivo)})`,
    };
  } catch (e) {
    orcamento.liberar(v.reserva);
    throw e;
  }
}

/**
 * Executa a tarefa com o modelo: conversa → toolUse → toolResult até
 * `endTurn` ou o limite de rodadas. O teto vem de `tetoUsdc` (backend);
 * nada na conversa pode alterá-lo.
 */
export async function executarTarefa(
  pedido: string,
  deps: AgenteDeps,
  tetoUsdc = Number(TETO_PADRAO_USDC),
): Promise<ResultadoTarefa> {
  const orcamento = new Orcamento(tetoUsdc);
  let cacheOfertas: Promise<unknown> | undefined;
  const ofertas = () =>
    (cacheOfertas ??= deps
      .http({ method: 'GET', url: `${deps.sellerUrl}/ofertas` })
      .then((r) => r.body));
  const rastreio = { compras: [], bloqueios: [] } as Pick<ResultadoTarefa, 'compras' | 'bloqueios'>;
  const comprados = new Map<string, unknown>();
  const mensagens: Mensagem[] = [
    {
      role: 'user',
      content: [
        {
          text: `${SYSTEM}\n\nAgora: ${agoraBrasilia(deps.agora?.() ?? new Date())} (Brasília)\n\nTarefa: ${pedido}`,
        },
      ],
    },
  ];

  for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
    const saida = await deps.converse(mensagens, TOOLS);
    const msg = saida.message;
    if (msg === undefined) break;
    mensagens.push(msg);

    const toolUses = msg.content.filter((b): b is BlocoToolUse => 'toolUse' in b);
    if (saida.stopReason === 'end_turn' || toolUses.length === 0) {
      const texto = msg.content
        .filter((b): b is BlocoTexto => 'text' in b)
        .map((b) => b.text)
        .join('\n');
      return {
        resposta: aPartirDoTitulo(texto),
        totalGastoUsdc: orcamento.gastoConfirmadoUsdc,
        ...rastreio,
      };
    }

    const resultados: Bloco[] = [];
    for (const t of toolUses) {
      const json = await executarFerramenta(
        t.toolUse.name,
        t.toolUse.input,
        deps,
        orcamento,
        rastreio,
        ofertas,
        comprados,
      );
      resultados.push({
        toolResult: { toolUseId: t.toolUse.toolUseId, content: [{ json }] },
      });
    }
    mensagens.push({ role: 'user', content: resultados });
  }

  return {
    resposta: 'limite de rodadas atingido',
    totalGastoUsdc: orcamento.gastoConfirmadoUsdc,
    ...rastreio,
  };
}
