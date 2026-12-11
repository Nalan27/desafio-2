// Verificação de pagamento x402 (issues #10–12). Em produção o
// facilitador (env FACILITATOR_URL) confirma a assinatura; em testes um
// dublê é injetado. O seller nunca vê a chave do buyer.

export interface Exigencia {
  scheme: string;
  network: string;
  asset: string;
  maxAmountRequired: string;
  payTo: string;
  resource: string;
}

export type Verificador = (assinatura: string, exigencia: Exigencia) => Promise<boolean>;

interface FetchLike {
  (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string },
  ): Promise<{
    ok: boolean;
    json: () => Promise<unknown>;
  }>;
}

/** Verificador via facilitador HTTP (padrão: POST /verify). */
export const verificadorFacilitador =
  (facilitadorUrl: string, fetchImpl: FetchLike = fetch): Verificador =>
  async (assinatura, exigencia) => {
    const res = await fetchImpl(`${facilitadorUrl}/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ paymentSignature: assinatura, paymentRequirements: exigencia }),
    });
    if (!res.ok) return false;
    const corpo = (await res.json()) as { isValid?: boolean };
    return corpo.isValid === true;
  };

/** Lê o verificador do ambiente; ausente, nenhum pagamento é aceito. */
export function verificadorDoAmbiente(): Verificador | null {
  const url = process.env['FACILITATOR_URL'];
  return url === undefined ? null : verificadorFacilitador(url);
}
