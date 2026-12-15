// Núcleo HTTP do seller: roteamento puro, sem servidor — adaptadores
// para Lambda (API Gateway v2) e node:http ficam fora. As três rotas
// pagas anunciam 402 (x402 v2) e entregam o recurso quando o header
// PAYMENT-SIGNATURE é verificado e liquidado pelo facilitador.

import {
  ROTAS,
  cotacoesEconomicas,
  cotacoesExpressas,
  historicoPontualidade,
  type CotacaoRequest,
} from './data.js';
import { OFERTAS, type Oferta } from './ofertas.js';
import {
  atomicoDeUsdc,
  correspondeExigencia,
  facilitadorDoAmbiente,
  lerPayload,
  paraBase64,
  type Exigencia,
  type Facilitador,
} from './pagamento.js';

// USDC na Base Sepolia (eip155:84532); domínio EIP-712 do contrato: USDC / 2.
export const REDE = 'eip155:84532';
export const ATIVO_USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';

export interface Request {
  method: string;
  path: string;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
}

export interface Response {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export interface Deps {
  facilitador?: Facilitador | null;
  agora?: () => Date;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response => ({
  status,
  headers: { 'content-type': 'application/json', ...headers },
  body,
});

export const exigenciaDe = (precoUsdc: string): Exigencia => ({
  scheme: 'exact',
  network: REDE,
  amount: atomicoDeUsdc(precoUsdc),
  asset: ATIVO_USDC,
  payTo: process.env['SELLER_PAYTO'] ?? '',
  maxTimeoutSeconds: 60,
  extra: { name: 'USDC', version: '2' },
});

/** 402 x402 v2: PaymentRequired no header canônico e, por conveniência, no body. */
function resposta402(req: Request, oferta: Oferta, erro: string): Response {
  const host = req.headers?.['host'];
  const exigido = {
    x402Version: 2,
    error: erro,
    resource: {
      url: host === undefined ? oferta.caminho : `https://${host}${oferta.caminho}`,
      description: oferta.descricao,
      mimeType: 'application/json',
    },
    accepts: [exigenciaDe(oferta.precoUsdc)],
  };
  return json(402, exigido, { 'PAYMENT-REQUIRED': paraBase64(exigido) });
}

function cotacaoValida(body: unknown): body is CotacaoRequest {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  return (
    typeof b['origem'] === 'string' &&
    typeof b['destino'] === 'string' &&
    typeof b['pesoKg'] === 'number' &&
    typeof b['volumeM3'] === 'number' &&
    b['pesoKg'] > 0 &&
    b['volumeM3'] > 0
  );
}

/** Rota pedida fora da cobertura publicada em /ofertas (ou null se coberta/ausente). */
function rotaNaoCoberta(oferta: Oferta, req: Request): string | null {
  const rota =
    oferta.caminho === '/historico/pontualidade'
      ? req.query?.['rota']
      : cotacaoValida(req.body)
        ? `${req.body.origem}-${req.body.destino}`
        : undefined;
  return rota === undefined || (ROTAS as readonly string[]).includes(rota) ? null : rota;
}

function recurso(oferta: Oferta, req: Request, agora: Date): unknown {
  if (oferta.caminho === '/historico/pontualidade') {
    return {
      pontualidade: historicoPontualidade({
        ...(req.query?.['transportadora'] === undefined
          ? {}
          : { transportadora: req.query['transportadora'] }),
        ...(req.query?.['rota'] === undefined ? {} : { rota: req.query['rota'] }),
      }),
    };
  }
  const pedido = req.body as CotacaoRequest;
  return {
    cotacoes:
      oferta.caminho === '/rede-economica/cotacoes'
        ? cotacoesEconomicas(pedido)
        : cotacoesExpressas(pedido, agora),
  };
}

export async function handleRequest(req: Request, deps: Deps = {}): Promise<Response> {
  if (req.method === 'GET' && req.path === '/ofertas') {
    return json(200, { ofertas: OFERTAS });
  }

  const oferta = OFERTAS.find((o) => o.caminho === req.path);
  if (oferta === undefined) return json(404, { erro: 'rota não encontrada' });
  if (req.method !== oferta.metodo) {
    return json(405, { erro: `use ${oferta.metodo} ${oferta.caminho}` });
  }

  // Rota sem cobertura não é anunciada nem cobrada: o cliente não paga por lista vazia.
  const foraDaCobertura = rotaNaoCoberta(oferta, req);
  if (foraDaCobertura !== null) {
    return json(422, { erro: `rota ${foraDaCobertura} fora da cobertura`, cobertura: ROTAS });
  }

  // Pedido inválido não é anunciado nem cobrado: 400 antes do 402, o cliente nem assina.
  if (oferta.caminho !== '/historico/pontualidade' && !cotacaoValida(req.body)) {
    return json(400, {
      erro: 'body precisa de origem e destino (texto) e pesoKg e volumeM3 (números > 0)',
    });
  }

  const header = req.headers?.['payment-signature'];
  if (header === undefined) {
    return resposta402(req, oferta, 'PAYMENT-SIGNATURE header is required');
  }
  const payload = lerPayload(header);
  if (payload === null) return resposta402(req, oferta, 'PAYMENT-SIGNATURE inválido');
  const exigencia = exigenciaDe(oferta.precoUsdc);
  if (!correspondeExigencia(payload.accepted, exigencia)) {
    return resposta402(req, oferta, 'accepted não corresponde à exigência anunciada');
  }

  const facilitador = deps.facilitador === undefined ? facilitadorDoAmbiente() : deps.facilitador;
  if (facilitador === null) return resposta402(req, oferta, 'facilitador não configurado');

  // Fluxo `authorization` da spec: verify → recurso → settle → resposta.
  const verificacao = await facilitador.verificar(payload, exigencia);
  if (!verificacao.isValid) {
    return resposta402(req, oferta, verificacao.invalidReason ?? 'pagamento inválido');
  }
  const dados = recurso(oferta, req, deps.agora?.() ?? new Date());

  const liquidacao = await facilitador.liquidar(payload, exigencia);
  console.info(
    JSON.stringify({
      evento: 'x402.liquidacao',
      recurso: oferta.caminho,
      sucesso: liquidacao.success,
      transacao: liquidacao.transaction,
      ...(liquidacao.errorReason === undefined ? {} : { motivo: liquidacao.errorReason }),
    }),
  );
  if (!liquidacao.success) {
    return resposta402(req, oferta, liquidacao.errorReason ?? 'falha na liquidação');
  }
  return json(200, dados, { 'PAYMENT-RESPONSE': paraBase64({ ...liquidacao, network: REDE }) });
}
