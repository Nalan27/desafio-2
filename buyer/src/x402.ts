// Protocolo x402 v2, scheme `exact` em EVM com EIP-3009 (USDC):
// lê o PaymentRequired, monta a TransferWithAuthorization, calcula o
// digest EIP-712 que a carteira (KMS) assina e codifica o
// PAYMENT-SIGNATURE. Spec: github.com/coinbase/x402 (specs v2).

import { keccak_256 } from '@noble/hashes/sha3.js';

export const X402_VERSAO = 2;
export const USDC_DECIMAIS = 6;

/** PaymentRequirements (item de `accepts`). */
export interface ExigenciaPagamento {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra?: { name?: string; version?: string; [k: string]: unknown };
}

export interface RecursoX402 {
  url: string;
  description?: string;
  mimeType?: string;
}

export interface PagamentoExigido {
  x402Version: number;
  error?: string;
  resource?: RecursoX402;
  accepts: ExigenciaPagamento[];
}

export interface AutorizacaoEip3009 {
  from: string;
  to: string;
  value: string;
  validAfter: string;
  validBefore: string;
  nonce: string;
}

export interface Liquidacao {
  success: boolean;
  transaction: string;
  network?: string;
  payer?: string;
  errorReason?: string;
}

type Headers = Record<string, string> | undefined;

const header = (headers: Headers, nome: string): string | undefined => {
  if (headers === undefined) return undefined;
  const alvo = nome.toLowerCase();
  return Object.entries(headers).find(([k]) => k.toLowerCase() === alvo)?.[1];
};

const deBase64 = (v: string): unknown => JSON.parse(Buffer.from(v, 'base64').toString('utf8'));
export const paraBase64 = (v: unknown): string => Buffer.from(JSON.stringify(v)).toString('base64');

/** PaymentRequired do header canônico PAYMENT-REQUIRED; cai para o body. */
export function lerPagamentoExigido(res: {
  body: unknown;
  headers?: Headers;
}): PagamentoExigido | null {
  const h = header(res.headers, 'payment-required');
  let bruto: unknown;
  try {
    bruto = h === undefined ? res.body : deBase64(h);
  } catch {
    return null;
  }
  const p = bruto as Partial<PagamentoExigido> | null;
  return p !== null && typeof p === 'object' && Array.isArray(p.accepts)
    ? (p as PagamentoExigido)
    : null;
}

/** SettlementResponse do header PAYMENT-RESPONSE, se houver. */
export function lerLiquidacao(headers: Headers): Liquidacao | null {
  const h = header(headers, 'payment-response');
  if (h === undefined) return null;
  try {
    return deBase64(h) as Liquidacao;
  } catch {
    return null;
  }
}

/** "10000" (unidades atômicas) → 0.01 USDC. */
export const usdcDeAtomico = (amount: string): number =>
  /^\d+$/.test(amount) ? Number(amount) / 10 ** USDC_DECIMAIS : Number.NaN;

// --- EIP-712 -------------------------------------------------------------

const txt = (s: string) => new TextEncoder().encode(s);
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const deHex = (h: string) => new Uint8Array(Buffer.from(h.replace(/^0x/, ''), 'hex'));

const uint256 = (v: bigint | string | number): Uint8Array =>
  deHex(BigInt(v).toString(16).padStart(64, '0'));
const endereco32 = (a: string): Uint8Array => {
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) throw new Error(`endereço inválido: ${a}`);
  return deHex(a.slice(2).toLowerCase().padStart(64, '0'));
};
const bytes32 = (h: string): Uint8Array => {
  if (!/^0x[0-9a-fA-F]{64}$/.test(h)) throw new Error('nonce deve ter 32 bytes');
  return deHex(h);
};
const concat = (...partes: Uint8Array[]) => {
  const out = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of partes) {
    out.set(p, i);
    i += p.length;
  }
  return out;
};

const TIPO_DOMINIO = keccak_256(
  txt('EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)'),
);
const TIPO_TRANSFER = keccak_256(
  txt(
    'TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)',
  ),
);

export interface DominioEip712 {
  name: string;
  version: string;
  chainId: number;
  verifyingContract: string;
}

export const separadorDeDominio = (d: DominioEip712): Uint8Array =>
  keccak_256(
    concat(
      TIPO_DOMINIO,
      keccak_256(txt(d.name)),
      keccak_256(txt(d.version)),
      uint256(d.chainId),
      endereco32(d.verifyingContract),
    ),
  );

/** Digest EIP-712 de TransferWithAuthorization (o que a carteira assina). */
export function digestTransferencia(d: DominioEip712, a: AutorizacaoEip3009): Uint8Array {
  const struct = keccak_256(
    concat(
      TIPO_TRANSFER,
      endereco32(a.from),
      endereco32(a.to),
      uint256(a.value),
      uint256(a.validAfter),
      uint256(a.validBefore),
      bytes32(a.nonce),
    ),
  );
  return keccak_256(concat(new Uint8Array([0x19, 0x01]), separadorDeDominio(d), struct));
}

/** "eip155:84532" → 84532. */
export function chainIdDe(network: string): number {
  const m = /^eip155:(\d+)$/.exec(network);
  if (m?.[1] === undefined) throw new Error(`rede não EVM: ${network}`);
  return Number(m[1]);
}

export interface AssinarDeps {
  endereco: () => Promise<string>;
  assinarDigest: (digest: Uint8Array) => Promise<Uint8Array>;
  agora?: () => number;
  nonce?: () => Uint8Array;
}

/**
 * Monta e assina o PaymentPayload v2 para uma exigência JÁ validada
 * (validarExigencia) e devolve o valor do header PAYMENT-SIGNATURE.
 */
export async function assinarPagamento(
  exigencia: ExigenciaPagamento,
  recurso: RecursoX402 | undefined,
  deps: AssinarDeps,
): Promise<string> {
  const { name, version } = exigencia.extra ?? {};
  if (typeof name !== 'string' || typeof version !== 'string') {
    throw new Error('exigência sem extra.name/extra.version (domínio EIP-712)');
  }
  const agora = Math.floor((deps.agora?.() ?? Date.now()) / 1000);
  const nonce = deps.nonce?.() ?? crypto.getRandomValues(new Uint8Array(32));
  const autorizacao: AutorizacaoEip3009 = {
    from: await deps.endereco(),
    to: exigencia.payTo,
    value: exigencia.amount,
    // Folga para relógios dessincronizados, como nos SDKs oficiais.
    validAfter: String(agora - 600),
    validBefore: String(agora + exigencia.maxTimeoutSeconds),
    nonce: `0x${hex(nonce)}`,
  };
  const digest = digestTransferencia(
    { name, version, chainId: chainIdDe(exigencia.network), verifyingContract: exigencia.asset },
    autorizacao,
  );
  const assinatura = await deps.assinarDigest(digest);
  return paraBase64({
    x402Version: X402_VERSAO,
    ...(recurso === undefined ? {} : { resource: recurso }),
    accepted: exigencia,
    payload: { signature: `0x${hex(assinatura)}`, authorization: autorizacao },
  });
}
