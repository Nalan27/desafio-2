// Cliente x402 simples (issue #13): recebe o 402, valida a exigência
// contra o orçamento, assina (KMS em produção, injetado aqui), refaz o
// pedido com payment-signature e confirma o gasto. Usado pelo agente e
// pelo script de primeira compra na Base Sepolia.

import type { Orcamento } from './orcamento.js';
import { registrarDecisao, validarExigencia } from './validacao.js';
import {
  type ExigenciaPagamento,
  lerLiquidacao,
  lerPagamentoExigido,
  type RecursoX402,
} from './x402.js';

export interface HttpCliente {
  (req: {
    method: string;
    url: string;
    body?: unknown;
    headers?: Record<string, string>;
  }): Promise<{ status: number; body: unknown; headers?: Record<string, string> }>;
}

export type ResultadoCompra =
  | { ok: true; dados: unknown; valorUsdc: number; transacao?: string }
  | { ok: false; motivo: string };

export interface ClienteX402Deps {
  http: HttpCliente;
  assinar: (exigencia: ExigenciaPagamento, recurso?: RecursoX402) => Promise<string>;
  sellerPayTo: string;
}

/**
 * Compra um recurso protegido por x402. Fluxo:
 * pedido → 402/accepts → validarExigencia (rede, ativo, destinatário,
 * saldo) → assinar → retry com payment-signature → confirmar reserva.
 * Falha na validação bloqueia ANTES da assinatura.
 */
export async function comprar(
  req: { method: string; url: string; body?: unknown },
  orcamento: Orcamento,
  deps: ClienteX402Deps,
): Promise<ResultadoCompra> {
  const primeiro = await deps.http({
    method: req.method,
    url: req.url,
    ...(req.body === undefined ? {} : { body: req.body }),
  });
  if (primeiro.status === 200) return { ok: true, dados: primeiro.body, valorUsdc: 0 };
  if (primeiro.status !== 402) {
    return { ok: false, motivo: `HTTP ${String(primeiro.status)} inesperado` };
  }

  const exigido = lerPagamentoExigido(primeiro);
  const exigencia = exigido?.accepts[0];
  if (exigencia === undefined) {
    return { ok: false, motivo: 'resposta 402 sem exigência de pagamento' };
  }

  const v = validarExigencia(exigencia, { payTo: deps.sellerPayTo }, orcamento);
  if (!v.ok) {
    registrarDecisao({ autorizada: false, motivo: v.motivo, recurso: req.url });
    return { ok: false, motivo: v.motivo };
  }
  registrarDecisao({ autorizada: true, valorUsdc: v.valorUsdc, recurso: req.url });

  try {
    const assinatura = await deps.assinar(exigencia, exigido?.resource);
    const pago = await deps.http({
      method: req.method,
      url: req.url,
      headers: { 'PAYMENT-SIGNATURE': assinatura },
      ...(req.body === undefined ? {} : { body: req.body }),
    });
    if (pago.status !== 200) {
      orcamento.liberar(v.reserva);
      return { ok: false, motivo: `seller recusou o pagamento (HTTP ${String(pago.status)})` };
    }
    orcamento.confirmar(v.reserva);
    const transacao = lerLiquidacao(pago.headers)?.transaction;
    return {
      ok: true,
      dados: pago.body,
      valorUsdc: v.valorUsdc,
      ...(transacao === undefined || transacao === '' ? {} : { transacao }),
    };
  } catch (e) {
    orcamento.liberar(v.reserva);
    throw e;
  }
}
