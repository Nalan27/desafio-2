// API do buyer (issue #18): toda rota que inicia tarefa ou configura o
// teto exige access token Cognito válido. Sem token → 401, nenhuma
// tarefa criada, nenhuma compra iniciada. O verificador de token é
// injetado (JWKS do User Pool em produção).

import { executarTarefa, type AgenteDeps, type ResultadoTarefa } from './agente.js';
import { TETO_MAXIMO_USDC, TETO_PADRAO_USDC } from './orcamento.js';

export interface ApiRequest {
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export interface ApiDeps extends AgenteDeps {
  /** Valida o access token; devolve o subject ou null se inválido. */
  verificarToken: (token: string) => Promise<{ sub: string } | null>;
}

const json = (status: number, body: unknown): ApiResponse => ({
  status,
  headers: { 'content-type': 'application/json' },
  body,
});

const NAO_AUTORIZADO = json(401, { erro: 'access token ausente ou inválido' });

function tetoDoBody(body: unknown): number | null {
  if (typeof body !== 'object' || body === null) return Number(TETO_PADRAO_USDC);
  const teto = (body as Record<string, unknown>)['tetoUsdc'];
  if (teto === undefined) return Number(TETO_PADRAO_USDC);
  return typeof teto === 'number' &&
    Number.isFinite(teto) &&
    teto >= 0 &&
    teto <= Number(TETO_MAXIMO_USDC)
    ? teto
    : null;
}

export async function handleBuyerRequest(req: ApiRequest, deps: ApiDeps): Promise<ApiResponse> {
  if (req.method === 'GET' && req.path === '/saude') {
    return json(200, { status: 'ok' });
  }

  const auth = req.headers?.['authorization'];
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : undefined;
  if (token === undefined || (await deps.verificarToken(token)) === null) {
    return NAO_AUTORIZADO;
  }

  if (req.method === 'POST' && req.path === '/tarefas') {
    const pedido = (req.body as Record<string, unknown> | null)?.['pedido'];
    if (typeof pedido !== 'string' || pedido.trim() === '') {
      return json(400, { erro: 'body precisa de "pedido" (string)' });
    }
    const teto = tetoDoBody(req.body);
    if (teto === null) {
      return json(400, { erro: `tetoUsdc inválido (0 a ${TETO_MAXIMO_USDC})` });
    }
    const resultado: ResultadoTarefa = await executarTarefa(pedido, deps, teto);
    return json(200, resultado);
  }

  return json(404, { erro: 'rota não encontrada' });
}
