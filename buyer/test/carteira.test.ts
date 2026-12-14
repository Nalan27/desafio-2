import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { describe, expect, it } from 'vitest';

import {
  CarteiraKms,
  assinaturaDoDer,
  enderecoDe,
  publicKeyDoDer,
  type KmsLike,
} from '../src/carteira.js';

// Chave privada de teste (só existe em memória no teste — nunca em disco).
const PRIV = secp256k1.utils.randomSecretKey();
const PUB = secp256k1.getPublicKey(PRIV, false); // 65 bytes, não comprimido

// SPKI DER de secp256k1: prefixo conhecido + BIT STRING + ponto.
const SPKI_PREFIX = Buffer.from('3056301006072a8648ce3d020106052b8104000a', 'hex');
const spkiDer = (): Uint8Array =>
  Uint8Array.from(Buffer.concat([SPKI_PREFIX, Buffer.from([0x03, 0x42, 0x00]), Buffer.from(PUB)]));

const paraDer = (r: bigint, s: bigint): Uint8Array => {
  const int = (v: bigint): number[] => {
    let hex = v.toString(16);
    if (hex.length % 2) hex = `0${hex}`;
    const bytes = [...Buffer.from(hex, 'hex')];
    if ((bytes[0] as number) & 0x80) bytes.unshift(0);
    return [0x02, bytes.length, ...bytes];
  };
  const corpo = [...int(r), ...int(s)];
  return Uint8Array.from([0x30, corpo.length, ...corpo]);
};

/** KMS fake: devolve a SPKI e assina o digest com a chave de teste. */
const kmsFake = (altoS = false): KmsLike => ({
  getPublicKey: () => Promise.resolve(spkiDer()),
  sign: (_keyId, digest) => {
    const compacto = secp256k1.sign(digest, PRIV, { lowS: false, prehash: false }); // 64 bytes r||s
    let s = BigInt(`0x${Buffer.from(compacto.slice(32)).toString('hex')}`);
    if (altoS && s <= secp256k1.Point.Fn.ORDER / 2n) s = secp256k1.Point.Fn.ORDER - s;
    const r = BigInt(`0x${Buffer.from(compacto.slice(0, 32)).toString('hex')}`);
    return Promise.resolve(paraDer(r, s));
  },
});

const digest = keccak_256(new TextEncoder().encode('teste'));

describe('carteira KMS', () => {
  it('extrai a chave pública da SPKI DER', () => {
    expect(publicKeyDoDer(spkiDer())).toEqual(PUB);
  });

  it('rejeita DER sem o bit string esperado', () => {
    expect(() => publicKeyDoDer(Uint8Array.from([1, 2, 3]))).toThrow('SPKI inesperado');
  });

  it('deriva o endereço Ethereum do ponto público', async () => {
    const esperado = `0x${Buffer.from(keccak_256(PUB.slice(1)).slice(12)).toString('hex')}`;
    expect(enderecoDe(PUB)).toBe(esperado);
    expect(await new CarteiraKms(kmsFake(), 'k1').endereco()).toBe(esperado);
  });

  it('rejeita chave pública malformada', () => {
    expect(() => enderecoDe(Uint8Array.from([0x04, 1, 2, 3]))).toThrow('65 bytes');
  });

  it('assinatura r||s||v verifica contra o digest', async () => {
    const sig = await new CarteiraKms(kmsFake(), 'k1').assinarDigest(digest);
    expect(sig).toHaveLength(65);
    const r = BigInt(`0x${Buffer.from(sig.slice(0, 32)).toString('hex')}`);
    const s = BigInt(`0x${Buffer.from(sig.slice(32, 64)).toString('hex')}`);
    const pub = new secp256k1.Signature(r, s, (sig[64] as number) - 27).recoverPublicKey(digest);
    expect(pub.equals(secp256k1.Point.fromBytes(PUB))).toBe(true);
  });

  it('normaliza s alto (KMS pode devolver s > n/2)', async () => {
    const sig = await new CarteiraKms(kmsFake(true), 'k1').assinarDigest(digest);
    const r = BigInt(`0x${Buffer.from(sig.slice(0, 32)).toString('hex')}`);
    const s = BigInt(`0x${Buffer.from(sig.slice(32, 64)).toString('hex')}`);
    expect(s <= secp256k1.Point.Fn.ORDER / 2n).toBe(true);
    const pub = new secp256k1.Signature(r, s, (sig[64] as number) - 27).recoverPublicKey(digest);
    expect(pub.equals(secp256k1.Point.fromBytes(PUB))).toBe(true);
  });

  it('rejeita digest com tamanho errado', async () => {
    await expect(
      new CarteiraKms(kmsFake(), 'k1').assinarDigest(new Uint8Array(16)),
    ).rejects.toThrow('32 bytes');
  });
});

describe('assinaturaDoDer', () => {
  it('decodifica SEQUENCE DER com r e s', () => {
    const { r, s } = assinaturaDoDer(paraDer(0x1234n, 0xabcdn));
    expect(r).toBe(0x1234n);
    expect(s).toBe(0xabcdn);
  });

  it('rejeita quando não começa com SEQUENCE ou INTEGER', () => {
    expect(() => assinaturaDoDer(Uint8Array.from([0x31, 0x06]))).toThrow('SEQUENCE');
    expect(() => assinaturaDoDer(Uint8Array.from([0x30, 0x03, 0x05, 0x01, 0x00]))).toThrow(
      'INTEGER',
    );
  });
});
