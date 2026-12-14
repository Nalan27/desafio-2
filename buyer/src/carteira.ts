// Carteira do buyer em AWS KMS (issue #7): a chave ECC_SECG_P256K1 vive
// no KMS; este módulo deriva o endereço e assina digests EIP-191/712 sem
// a chave privada jamais sair do HSM. O cliente KMS é injetado — em
// produção, @aws-sdk/client-kms; em testes, um dublê com @noble/curves.

import { keccak_256 } from '@noble/hashes/sha3.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';

export interface KmsLike {
  getPublicKey(keyId: string): Promise<Uint8Array>;
  sign(keyId: string, digest: Uint8Array): Promise<Uint8Array>;
}

const DER_OCTET_STRING = 0x04;

/** Extrai a chave pública (65 bytes) da SubjectPublicKeyInfo DER do KMS. */
export function publicKeyDoDer(der: Uint8Array): Uint8Array {
  // Na SPKI de secp256k1, os últimos 68 bytes são `03 42 00` + ponto SEC1.
  const i = der.length - 68;
  if (i < 0 || der[i] !== 0x03 || der[i + 1] !== 0x42 || der[i + 2] !== 0x00) {
    throw new Error('SPKI inesperado: bit string da chave pública não encontrado');
  }
  return der.slice(i + 3);
}

/** Endereço Ethereum: keccak256 da chave pública sem o prefixo 0x04. */
export function enderecoDe(publicKey65: Uint8Array): string {
  if (publicKey65.length !== 65 || publicKey65[0] !== DER_OCTET_STRING) {
    throw new Error('chave pública deve ser o ponto SEC1 não comprimido (65 bytes)');
  }
  const hash = keccak_256(publicKey65.slice(1));
  const hex = [...hash.slice(12)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `0x${hex}`;
}

interface AssinaturaDer {
  r: bigint;
  s: bigint;
}

const u8 = (bytes: ArrayLike<number>): Uint8Array => Uint8Array.from(bytes);

function lerInteiroDer(der: Uint8Array, pos: number): [bigint, number] {
  if (der[pos] !== 0x02) throw new Error('DER: esperado INTEGER');
  const len = der[pos + 1] as number;
  const ini = pos + 2;
  let v = 0n;
  for (const b of der.slice(ini, ini + len)) v = (v << 8n) | BigInt(b);
  return [v, ini + len];
}

/** Decodifica a assinatura ECDSA em DER retornada pelo KMS. */
export function assinaturaDoDer(der: Uint8Array): AssinaturaDer {
  if (der[0] !== 0x30) throw new Error('DER: esperado SEQUENCE');
  const [r, p1] = lerInteiroDer(der, 2);
  const [s] = lerInteiroDer(der, p1);
  return { r, s };
}

const N = secp256k1.Point.Fn.ORDER;
const HALF_N = N / 2n;

export class CarteiraKms {
  #endereco?: string;

  constructor(
    private readonly kms: KmsLike,
    private readonly keyId: string,
  ) {}

  async endereco(): Promise<string> {
    this.#endereco ??= enderecoDe(publicKeyDoDer(await this.kms.getPublicKey(this.keyId)));
    return this.#endereco;
  }

  /**
   * Assina um digest de 32 bytes (ex.: keccak do EIP-191/EIP-712) e
   * devolve os 65 bytes r||s||v exigidos pelo x402.
   */
  async assinarDigest(digest: Uint8Array): Promise<Uint8Array> {
    if (digest.length !== 32) throw new Error('digest deve ter 32 bytes');
    const pub = publicKeyDoDer(await this.kms.getPublicKey(this.keyId));
    const der = assinaturaDoDer(await this.kms.sign(this.keyId, digest));
    // KMS pode devolver s alto; Ethereum exige s <= n/2.
    const s = der.s > HALF_N ? N - der.s : der.s;

    const publicKey = secp256k1.Point.fromBytes(pub);
    let v = -1n;
    for (const recid of [0, 1, 2, 3]) {
      try {
        const p = new secp256k1.Signature(der.r, s, recid).recoverPublicKey(digest);
        if (p.equals(publicKey)) {
          v = BigInt(recid) + 27n;
          break;
        }
      } catch {
        continue;
      }
    }
    if (v < 0n) throw new Error('não foi possível achar o recovery id');
    return juntar65(der.r, s, v);
  }
}

function juntar65(r: bigint, s: bigint, v: bigint): Uint8Array {
  const out = new Uint8Array(65);
  out.set(hex32(r), 0);
  out.set(hex32(s), 32);
  out[64] = Number(v);
  return out;
}

const hex32 = (v: bigint): Uint8Array => u8(Buffer.from(v.toString(16).padStart(64, '0'), 'hex'));
