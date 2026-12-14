// Cliente da API do buyer: POST /tarefas com Bearer token e teto das
// Opções avançadas. O teto vai no body — só o backend o aplica.

import { config } from './config';

export interface ResultadoTarefa {
  resposta: string;
  totalGastoUsdc: number;
  compras: { ferramenta: string; valorUsdc: number; transacao?: string }[];
  bloqueios: { ferramenta: string; motivo: string }[];
}

export interface ApiErro {
  erro: string;
}

export type Resposta<T> = { ok: true; dados: T } | { ok: false; status: number; erro: string };

export async function novaTarefa(
  pedido: string,
  tetoUsdc: number,
  token: string,
): Promise<Resposta<ResultadoTarefa>> {
  const res = await fetch(`${config.buyerApiUrl}/tarefas`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ pedido, tetoUsdc }),
  });
  const corpo = (await res.json()) as ResultadoTarefa | ApiErro;
  if (!res.ok) {
    const erro = 'erro' in corpo ? corpo.erro : `HTTP ${String(res.status)}`;
    return { ok: false, status: res.status, erro };
  }
  return { ok: true, dados: corpo as ResultadoTarefa };
}
