#!/usr/bin/env node
// Primeira compra x402 na Base Sepolia (issue #13), fora do agente: usa o
// mesmo cliente, validação e assinatura KMS do buyer.
// Uso: npm run build -w buyer && node scripts/primeira-compra.mjs <SellerApiUrl> <CarteiraKeyArn> <sellerPayTo>
import { GetPublicKeyCommand, KMSClient, MessageType, SignCommand } from '@aws-sdk/client-kms';

import { CarteiraKms, Orcamento, assinarPagamento, comprar } from '../buyer/dist/src/index.js';

const [seller, keyId, payTo] = process.argv.slice(2);
if (payTo === undefined)
  throw new Error('uso: primeira-compra.mjs <SellerApiUrl> <CarteiraKeyArn> <sellerPayTo>');

const kms = new KMSClient({});
const carteira = new CarteiraKms(
  {
    getPublicKey: async (id) => (await kms.send(new GetPublicKeyCommand({ KeyId: id }))).PublicKey,
    sign: async (id, digest) =>
      (
        await kms.send(
          new SignCommand({
            KeyId: id,
            Message: digest,
            MessageType: MessageType.DIGEST,
            SigningAlgorithm: 'ECDSA_SHA_256',
          }),
        )
      ).Signature,
  },
  keyId,
);

const http = async (req) => {
  const res = await fetch(req.url, {
    method: req.method,
    headers: {
      ...(req.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...req.headers,
    },
    ...(req.body === undefined ? {} : { body: JSON.stringify(req.body) }),
  });
  const texto = await res.text();
  let body = texto;
  try {
    body = JSON.parse(texto);
  } catch {
    /* texto cru */
  }
  return { status: res.status, body, headers: Object.fromEntries(res.headers) };
};

console.log('carteira:', await carteira.endereco());
const r = await comprar(
  {
    method: 'POST',
    url: `${seller}/rede-economica/cotacoes`,
    body: { origem: 'POA', destino: 'CWB', pesoKg: 10, volumeM3: 0.2 },
  },
  new Orcamento(0.05),
  {
    http,
    sellerPayTo: payTo,
    assinar: (e, recurso) =>
      assinarPagamento(e, recurso, {
        endereco: () => carteira.endereco(),
        assinarDigest: (d) => carteira.assinarDigest(d),
      }),
  },
);
console.log(JSON.stringify(r, null, 2));
if (r.ok && r.transacao) console.log(`https://sepolia.basescan.org/tx/${r.transacao}`);
