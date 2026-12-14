import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { describe, expect, it } from 'vitest';

import { enderecoDe } from '../src/carteira.js';
import {
  assinarPagamento,
  chainIdDe,
  digestTransferencia,
  lerLiquidacao,
  lerPagamentoExigido,
  paraBase64,
  separadorDeDominio,
  usdcDeAtomico,
  type AutorizacaoEip3009,
  type ExigenciaPagamento,
} from '../src/x402.js';

const USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
const DOMINIO = { name: 'USDC', version: '2', chainId: 84532, verifyingContract: USDC };
const hex = (b: Uint8Array) => `0x${Buffer.from(b).toString('hex')}`;

const exigencia: ExigenciaPagamento = {
  scheme: 'exact',
  network: 'eip155:84532',
  amount: '10000',
  asset: USDC,
  payTo: '0x0c10E3F7a57d2f076F3C2c6Ed180f4De05e2576e',
  maxTimeoutSeconds: 60,
  extra: { name: 'USDC', version: '2' },
};

describe('EIP-712 do USDC (Base Sepolia)', () => {
  it('domain separator bate com DOMAIN_SEPARATOR() do contrato on-chain', () => {
    // eth_call 0x3644e515 no USDC da Base Sepolia (conferido em 14/12/2026)
    expect(hex(separadorDeDominio(DOMINIO))).toBe(
      '0x71f17a3b2ff373b803d70a5a07c046c1a2bc8e89c09ef722fcb047abe94c9818',
    );
  });

  it('typehash bate com TRANSFER_WITH_AUTHORIZATION_TYPEHASH() do contrato', () => {
    const tipo =
      'TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)';
    expect(hex(keccak_256(new TextEncoder().encode(tipo)))).toBe(
      '0x7c7c6cdb67a18743f49ec6fa9b35f50d52ed05cbed4cc592e13b44501c1a2267',
    );
  });

  it('rejeita endereço e nonce malformados', () => {
    const a: AutorizacaoEip3009 = {
      from: '0x1',
      to: exigencia.payTo,
      value: '1',
      validAfter: '0',
      validBefore: '1',
      nonce: `0x${'00'.repeat(32)}`,
    };
    expect(() => digestTransferencia(DOMINIO, a)).toThrow('endereço inválido');
    expect(() =>
      digestTransferencia(DOMINIO, { ...a, from: exigencia.payTo, nonce: '0x01' }),
    ).toThrow('nonce deve ter 32 bytes');
  });
});

describe('assinarPagamento', () => {
  // chave efêmera de teste, gerada a cada execução
  const priv = secp256k1.utils.randomSecretKey();
  const endereco = enderecoDe(secp256k1.getPublicKey(priv, false));
  const deps = {
    endereco: () => Promise.resolve(endereco),
    // mesmo formato da CarteiraKms: r || s || v (v = 27/28)
    assinarDigest: (d: Uint8Array) => {
      const rec = secp256k1.sign(d, priv, { prehash: false, format: 'recovered' });
      return Promise.resolve(new Uint8Array([...rec.subarray(1), (rec[0] ?? 0) + 27]));
    },
    agora: () => 1_765_000_000_000,
    nonce: () => new Uint8Array(32).fill(7),
  };

  it('monta o PaymentPayload v2 com a autorização EIP-3009 da exigência', async () => {
    const header = await assinarPagamento(exigencia, { url: 'https://s/x' }, deps);
    const p = JSON.parse(Buffer.from(header, 'base64').toString()) as {
      x402Version: number;
      resource: unknown;
      accepted: unknown;
      payload: { signature: string; authorization: AutorizacaoEip3009 };
    };
    expect(p.x402Version).toBe(2);
    expect(p.resource).toEqual({ url: 'https://s/x' });
    expect(p.accepted).toEqual(exigencia);
    expect(p.payload.authorization).toEqual({
      from: endereco,
      to: exigencia.payTo,
      value: '10000',
      validAfter: String(1_765_000_000 - 600),
      validBefore: String(1_765_000_000 + 60),
      nonce: `0x${'07'.repeat(32)}`,
    });
    expect(p.payload.signature).toMatch(/^0x[0-9a-f]{130}$/);
  });

  it('a assinatura recupera o endereço do pagador (o que o facilitador confere)', async () => {
    const header = await assinarPagamento(exigencia, undefined, deps);
    const p = JSON.parse(Buffer.from(header, 'base64').toString()) as {
      payload: { signature: string; authorization: AutorizacaoEip3009 };
    };
    const digest = digestTransferencia(DOMINIO, p.payload.authorization);
    const sig = Buffer.from(p.payload.signature.slice(2), 'hex');
    // header usa r || s || v; o noble espera recid || r || s
    const recuperada = secp256k1.recoverPublicKey(
      new Uint8Array([(sig[64] ?? 0) - 27, ...sig.subarray(0, 64)]),
      digest,
      { prehash: false },
    );
    expect(enderecoDe(secp256k1.Point.fromBytes(recuperada).toBytes(false))).toBe(endereco);
  });

  it('exige extra.name/version para montar o domínio', async () => {
    const semExtra = { ...exigencia, extra: {} };
    await expect(assinarPagamento(semExtra, undefined, deps)).rejects.toThrow('extra.name');
  });
});

describe('utilitários x402', () => {
  it('chainIdDe aceita só CAIP-2 EVM', () => {
    expect(chainIdDe('eip155:84532')).toBe(84532);
    expect(() => chainIdDe('solana:devnet')).toThrow('rede não EVM');
  });

  it('usdcDeAtomico converte unidades atômicas e recusa decimais', () => {
    expect(usdcDeAtomico('10000')).toBe(0.01);
    expect(usdcDeAtomico('30000')).toBe(0.03);
    expect(usdcDeAtomico('0.01')).toBeNaN();
  });

  it('lerPagamentoExigido prefere o header PAYMENT-REQUIRED e cai para o body', () => {
    const exigido = { x402Version: 2, accepts: [exigencia] };
    expect(
      lerPagamentoExigido({ body: {}, headers: { 'Payment-Required': paraBase64(exigido) } }),
    ).toEqual(exigido);
    expect(lerPagamentoExigido({ body: exigido })).toEqual(exigido);
    expect(lerPagamentoExigido({ body: {}, headers: { 'payment-required': '%%%' } })).toBeNull();
    expect(lerPagamentoExigido({ body: { x: 1 } })).toBeNull();
  });

  it('lerLiquidacao decodifica o PAYMENT-RESPONSE', () => {
    const liq = { success: true, transaction: '0xabc' };
    expect(lerLiquidacao({ 'payment-response': paraBase64(liq) })).toEqual(liq);
    expect(lerLiquidacao({ 'payment-response': '%%%' })).toBeNull();
    expect(lerLiquidacao({})).toBeNull();
    expect(lerLiquidacao(undefined)).toBeNull();
  });
});
