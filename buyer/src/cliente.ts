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
  }): Promise<RespostaHttp>;
}

interface RespostaHttp {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

/** Motivo da recusa: `error` do PaymentRequired (402) ou `erro`/`error` do body. */
export function motivoRecusa(res: RespostaHttp): string | undefined {
  const x402 = lerPagamentoExigido(res)?.error;
  if (x402 !== undefined) return x402;
  const b = res.body as { erro?: unknown; error?: unknown } | null;
  const m = typeof b === 'object' && b !== null ? (b.erro ?? b.error) : undefined;
  return typeof m === 'string' ? m : undefined;
}

// Liquidação que falhou on-chain (ex.: invalid_exact_evm_transaction_failed no
// facilitador x402.org): nada foi transferido, então uma nova autorização
// (novo nonce) não gera cobrança dupla.
const LIQUIDACAO_TRANSITORIA = /transaction_failed/;
const MAX_TENTATIVAS = 2;

/**
 * Envia o pedido com PAYMENT-SIGNATURE. Recusas são logadas com status e
 * motivo; falha transitória na liquidação ganha 1 nova tentativa com nova
 * assinatura. A reserva do orçamento continua com quem chamou.
 */
export async function enviarPago(
  pedido: (headers: Record<string, string>) => Promise<RespostaHttp>,
  assinar: () => Promise<string>,
  recurso: string,
): Promise<RespostaHttp & { motivo?: string }> {
  for (let tentativa = 1; ; tentativa++) {
    const pago = await pedido({ 'PAYMENT-SIGNATURE': await assinar() });
    if (pago.status === 200) return pago;
    const motivo = motivoRecusa(pago);
    const repetir =
      pago.status === 402 &&
      motivo !== undefined &&
      LIQUIDACAO_TRANSITORIA.test(motivo) &&
      tentativa < MAX_TENTATIVAS;
    console.warn(
      JSON.stringify({
        evento: 'x402.recusa',
        recurso,
        status: pago.status,
        motivo,
        tentativa,
        repetir,
      }),
    );
    if (!repetir) return { ...pago, ...(motivo === undefined ? {} : { motivo }) };
  }
}

/** Texto da recusa para o usuário/agente: "HTTP 400: motivo". */
export const descreverRecusa = (status: number, motivo?: string): string =>
  `HTTP ${String(status)}${motivo === undefined ? '' : `: ${motivo}`}`;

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
    const motivo = motivoRecusa(primeiro);
    return {
      ok: false,
      motivo: `${descreverRecusa(primeiro.status, motivo)} inesperado`,
    };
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
    const pago = await enviarPago(
      (headers) =>
        deps.http({
          method: req.method,
          url: req.url,
          headers,
          ...(req.body === undefined ? {} : { body: req.body }),
        }),
      () => deps.assinar(exigencia, exigido?.resource),
      req.url,
    );
    if (pago.status !== 200) {
      orcamento.liberar(v.reserva);
      return {
        ok: false,
        motivo: `seller recusou o pagamento (${descreverRecusa(pago.status, pago.motivo)})`,
      };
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
