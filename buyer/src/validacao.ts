// Validação antes de assinar (issue #15): confere rede, ativo,
// destinatário e valor da exigência x402 contra o saldo disponível do
// orçamento. Bloqueia ANTES da assinatura e devolve o motivo — sem
// chaves, assinaturas ou dados sensíveis em nenhum retorno.

import type { Orcamento, Reserva } from './orcamento.js';

export const REDE_ESPERADA = 'eip155:84532'; // Base Sepolia
export const USDC_BASE_SEPOLIA = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';

/** Subconjunto do `accepts` de uma resposta 402 (x402 v2, scheme exact). */
export interface ExigenciaPagamento {
  scheme: string;
  network: string;
  asset: string;
  maxAmountRequired: string;
  payTo: string;
}

export type ResultadoValidacao =
  { ok: true; reserva: Reserva; valorUsdc: number } | { ok: false; motivo: string };

/**
 * Valida a exigência e, se tudo conferir, já reserva o valor no orçamento
 * (a reserva vira gasto confirmado após o pagamento, ou é liberada).
 */
export function validarExigencia(
  exigencia: ExigenciaPagamento,
  esperado: { payTo: string },
  orcamento: Orcamento,
): ResultadoValidacao {
  if (exigencia.scheme !== 'exact') {
    return { ok: false, motivo: `scheme inesperado: ${exigencia.scheme}` };
  }
  if (exigencia.network !== REDE_ESPERADA) {
    return { ok: false, motivo: `rede inesperada: ${exigencia.network}` };
  }
  if (exigencia.asset.toLowerCase() !== USDC_BASE_SEPOLIA.toLowerCase()) {
    return { ok: false, motivo: `ativo inesperado: ${exigencia.asset}` };
  }
  if (exigencia.payTo.toLowerCase() !== esperado.payTo.toLowerCase()) {
    return { ok: false, motivo: 'destinatário diferente do seller esperado' };
  }
  const valor = Number(exigencia.maxAmountRequired);
  if (!Number.isFinite(valor) || valor <= 0) {
    return { ok: false, motivo: `valor inválido: ${exigencia.maxAmountRequired}` };
  }
  const reserva = orcamento.reservar(valor);
  if (reserva === null) {
    return {
      ok: false,
      motivo: `saldo insuficiente: ${String(valor)} > ${String(orcamento.saldoDisponivelUsdc)} disponível`,
    };
  }
  return { ok: true, reserva, valorUsdc: valor };
}

/** Log estruturado da decisão — sem endereços completos nem segredos. */
export function registrarDecisao(decisao: {
  autorizada: boolean;
  motivo?: string;
  valorUsdc?: number;
  recurso?: string;
}): void {
  console.info(JSON.stringify({ evento: 'x402.decisao', ...decisao }));
}
