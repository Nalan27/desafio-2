#!/usr/bin/env node
// Endereço público da carteira do buyer a partir da chave KMS (a privada nunca sai do KMS).
// Uso: npm run build -w buyer && node scripts/endereco-carteira.mjs <CarteiraKeyArn>
import { KMSClient, GetPublicKeyCommand } from '@aws-sdk/client-kms';

import { enderecoDe, publicKeyDoDer } from '../buyer/dist/src/carteira.js';

const keyId = process.argv[2];
if (keyId === undefined)
  throw new Error('uso: node scripts/endereco-carteira.mjs <CarteiraKeyArn>');
const { PublicKey } = await new KMSClient({}).send(new GetPublicKeyCommand({ KeyId: keyId }));
if (PublicKey === undefined) throw new Error('KMS não retornou a chave pública');
console.log(enderecoDe(publicKeyDoDer(PublicKey)));
