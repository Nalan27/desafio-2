// Núcleo HTTP do seller (issue #9): roteamento puro, sem servidor —
// adaptadores para Lambda (API Gateway v2) e node:http ficam fora.
// As três rotas pagas respondem 402 com a exigência x402; a entrega do
// recurso após pagamento chega nas issues #10–12.

import { OFERTAS } from './ofertas.js';

// USDC na Base Sepolia (eip155:84532).
export const REDE = 'eip155:84532';
export const ATIVO_USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';

export interface Request {
  method: string;
  path: string;
  body?: unknown;
}

export interface Response {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

const json = (status: number, body: unknown): Response => ({
  status,
  headers: { 'content-type': 'application/json' },
  body,
});

const exigencia402 = (precoUsdc: string, caminho: string): Response =>
  json(402, {
    x402Version: 2,
    accepts: [
      {
        scheme: 'exact',
        network: REDE,
        asset: ATIVO_USDC,
        maxAmountRequired: precoUsdc,
        payTo: process.env['SELLER_PAYTO'] ?? '',
        resource: caminho,
      },
    ],
  });

export function handleRequest(req: Request): Response {
  if (req.method === 'GET' && req.path === '/ofertas') {
    return json(200, { ofertas: OFERTAS });
  }
  const oferta = OFERTAS.find((o) => o.caminho === req.path);
  if (oferta !== undefined) {
    if (req.method !== oferta.metodo) {
      return json(405, { erro: `use ${oferta.metodo} ${oferta.caminho}` });
    }
    return exigencia402(oferta.precoUsdc, oferta.caminho);
  }
  return json(404, { erro: 'rota não encontrada' });
}
