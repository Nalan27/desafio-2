// Núcleo HTTP do seller: roteamento puro, sem servidor — adaptadores
// para Lambda (API Gateway v2) e node:http ficam fora. As três rotas
// pagas anunciam 402 (x402 v2) e entregam o recurso quando o header
// payment-signature é confirmado pelo verificador injetado.

import {
  cotacoesEconomicas,
  cotacoesExpressas,
  historicoPontualidade,
  type CotacaoRequest,
} from './data.js';
import { OFERTAS } from './ofertas.js';
import { verificadorDoAmbiente, type Exigencia, type Verificador } from './pagamento.js';

// USDC na Base Sepolia (eip155:84532).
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
  verificar?: Verificador;
  agora?: () => Date;
}

const json = (status: number, body: unknown): Response => ({
  status,
  headers: { 'content-type': 'application/json' },
  body,
});

const exigenciaDe = (precoUsdc: string, caminho: string): Exigencia => ({
  scheme: 'exact',
  network: REDE,
  asset: ATIVO_USDC,
  maxAmountRequired: precoUsdc,
  payTo: process.env['SELLER_PAYTO'] ?? '',
  resource: caminho,
});

const resposta402 = (precoUsdc: string, caminho: string): Response =>
  json(402, { x402Version: 2, accepts: [exigenciaDe(precoUsdc, caminho)] });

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

export async function handleRequest(req: Request, deps: Deps = {}): Promise<Response> {
  if (req.method === 'GET' && req.path === '/ofertas') {
    return json(200, { ofertas: OFERTAS });
  }

  const oferta = OFERTAS.find((o) => o.caminho === req.path);
  if (oferta === undefined) return json(404, { erro: 'rota não encontrada' });
  if (req.method !== oferta.metodo) {
    return json(405, { erro: `use ${oferta.metodo} ${oferta.caminho}` });
  }

  const exigencia = exigenciaDe(oferta.precoUsdc, oferta.caminho);
  const assinatura = req.headers?.['payment-signature'];
  if (assinatura === undefined) return resposta402(oferta.precoUsdc, oferta.caminho);

  const verificar = deps.verificar ?? verificadorDoAmbiente();
  if (verificar === null || !(await verificar(assinatura, exigencia))) {
    return resposta402(oferta.precoUsdc, oferta.caminho);
  }

  // Pagamento válido: entrega o recurso.
  if (oferta.caminho === '/historico/pontualidade') {
    return json(200, {
      pontualidade: historicoPontualidade({
        ...(req.query?.['transportadora'] === undefined
          ? {}
          : { transportadora: req.query['transportadora'] }),
        ...(req.query?.['rota'] === undefined ? {} : { rota: req.query['rota'] }),
      }),
    });
  }
  if (!cotacaoValida(req.body)) {
    return json(400, { erro: 'body precisa de origem, destino, pesoKg e volumeM3' });
  }
  const dados =
    oferta.caminho === '/rede-economica/cotacoes'
      ? cotacoesEconomicas(req.body)
      : cotacoesExpressas(req.body, deps.agora?.() ?? new Date());
  return json(200, { cotacoes: dados });
}
