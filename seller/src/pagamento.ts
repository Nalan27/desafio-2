// Pagamento x402 v2 no seller (issues #10–12): o facilitador
// (env FACILITATOR_URL) verifica a assinatura EIP-3009 e liquida a
// transferência on-chain (POST /verify e /settle). O seller nunca vê a
// chave do buyer; em testes um dublê é injetado.

/** PaymentRequirements (item de `accepts`). */
export interface Exigencia {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra: { name: string; version: string };
}

/** PaymentPayload decodificado do header PAYMENT-SIGNATURE. */
export interface PayloadPagamento {
  x402Version: number;
  accepted: Exigencia;
  payload: unknown;
  resource?: unknown;
}

export interface Verificacao {
  isValid: boolean;
  invalidReason?: string;
  payer?: string;
}

export interface Liquidacao {
  success: boolean;
  transaction: string;
  network?: string;
  payer?: string;
  errorReason?: string;
}

export interface Facilitador {
  verificar: (payload: PayloadPagamento, exigencia: Exigencia) => Promise<Verificacao>;
  liquidar: (payload: PayloadPagamento, exigencia: Exigencia) => Promise<Liquidacao>;
}

interface FetchLike {
  (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string },
  ): Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
}

/** Facilitador HTTP padrão x402 v2. */
export function facilitadorHttp(url: string, fetchImpl: FetchLike = fetch): Facilitador {
  const post = async (rota: string, payload: PayloadPagamento, exigencia: Exigencia) => {
    const res = await fetchImpl(`${url}/${rota}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        x402Version: 2,
        paymentPayload: payload,
        paymentRequirements: exigencia,
      }),
    });
    let corpo: unknown = null;
    try {
      corpo = await res.json();
    } catch {
      // corpo não-JSON: tratado como falha abaixo
    }
    return { status: res.status, corpo: (corpo ?? {}) as Record<string, unknown> };
  };
  return {
    verificar: async (payload, exigencia) => {
      const { status, corpo } = await post('verify', payload, exigencia);
      return corpo['isValid'] === true
        ? (corpo as unknown as Verificacao)
        : {
            isValid: false,
            invalidReason:
              typeof corpo['invalidReason'] === 'string'
                ? corpo['invalidReason']
                : `facilitador respondeu HTTP ${String(status)}`,
          };
    },
    liquidar: async (payload, exigencia) => {
      const { status, corpo } = await post('settle', payload, exigencia);
      return corpo['success'] === true
        ? (corpo as unknown as Liquidacao)
        : {
            success: false,
            transaction: typeof corpo['transaction'] === 'string' ? corpo['transaction'] : '',
            errorReason:
              typeof corpo['errorReason'] === 'string'
                ? corpo['errorReason']
                : `facilitador respondeu HTTP ${String(status)}`,
          };
    },
  };
}

/** Lê o facilitador do ambiente; ausente, nenhum pagamento é aceito. */
export function facilitadorDoAmbiente(): Facilitador | null {
  const url = process.env['FACILITATOR_URL'];
  return url === undefined || url === '' ? null : facilitadorHttp(url);
}

/** Decodifica o header PAYMENT-SIGNATURE (base64 de JSON). */
export function lerPayload(header: string): PayloadPagamento | null {
  try {
    const p = JSON.parse(
      Buffer.from(header, 'base64').toString('utf8'),
    ) as Partial<PayloadPagamento>;
    return typeof p === 'object' && p.accepted !== undefined && p.payload !== undefined
      ? (p as PayloadPagamento)
      : null;
  } catch {
    return null;
  }
}

/** O `accepted` do buyer precisa ser exatamente uma exigência que anunciamos. */
export const correspondeExigencia = (a: Exigencia, e: Exigencia): boolean =>
  a.scheme === e.scheme &&
  a.network === e.network &&
  a.amount === e.amount &&
  a.asset.toLowerCase() === e.asset.toLowerCase() &&
  a.payTo.toLowerCase() === e.payTo.toLowerCase();

export const paraBase64 = (v: unknown): string => Buffer.from(JSON.stringify(v)).toString('base64');

/** "0.01" USDC → "10000" (6 casas, sem ponto flutuante). */
export function atomicoDeUsdc(preco: string): string {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(preco);
  if (m?.[1] === undefined) throw new Error(`preço inválido: ${preco}`);
  return String(BigInt(m[1]) * 1_000_000n + BigInt((m[2] ?? '').padEnd(6, '0')));
}
