// Adaptador Lambda da API do buyer: liga handleBuyerRequest às deps
// reais — KMS (carteira), Bedrock (agente), JWKS do Cognito (token) e
// fetch (HTTP). Só roda na AWS; coberto por integração, não unitário.
/* v8 ignore start */

import {
  BedrockRuntimeClient,
  ConverseCommand,
  type Message as BedrockMessage,
  type Tool,
} from '@aws-sdk/client-bedrock-runtime';
import {
  GetPublicKeyCommand,
  KMSClient,
  MessageType,
  SignCommand,
  SigningAlgorithmSpec,
} from '@aws-sdk/client-kms';
import { createRemoteJWKSet, jwtVerify } from 'jose';

import { handleBuyerRequest, type ApiDeps, type ApiRequest, type ApiResponse } from './api.js';
import { CarteiraKms, type KmsLike } from './carteira.js';
import type { Mensagem } from './agente.js';
import { assinarPagamento } from './x402.js';

const env = (name: string): string => {
  const v = process.env[name];
  if (v === undefined || v === '') throw new Error(`env ${name} ausente`);
  return v;
};

const kms = new KMSClient({});
const carteira = () =>
  new CarteiraKms(
    {
      getPublicKey: async (keyId: string) => {
        const out = await kms.send(new GetPublicKeyCommand({ KeyId: keyId }));
        return out.PublicKey ?? new Uint8Array();
      },
      sign: async (keyId: string, digest: Uint8Array) => {
        const out = await kms.send(
          new SignCommand({
            KeyId: keyId,
            Message: digest,
            MessageType: MessageType.DIGEST,
            SigningAlgorithm: SigningAlgorithmSpec.ECDSA_SHA_256,
          }),
        );
        return out.Signature ?? new Uint8Array();
      },
    } satisfies KmsLike,
    env('KMS_KEY_ID'),
  );

const bedrock = new BedrockRuntimeClient({});
const MODEL_ID = env('BEDROCK_MODEL_ID');

const jwks = () =>
  createRemoteJWKSet(
    new URL(
      `https://cognito-idp.${env('AWS_REGION')}.amazonaws.com/${env('USER_POOL_ID')}/.well-known/jwks.json`,
    ),
  );

function depsDoAmbiente(): ApiDeps {
  return {
    sellerUrl: env('SELLER_URL'),
    sellerPayTo: env('SELLER_PAYTO'),
    http: async (req) => {
      const res = await fetch(req.url, {
        method: req.method,
        headers: {
          ...(req.body === undefined ? {} : { 'content-type': 'application/json' }),
          ...req.headers,
        },
        ...(req.body === undefined ? {} : { body: JSON.stringify(req.body) }),
      });
      const texto = await res.text();
      let body: unknown = texto;
      try {
        body = JSON.parse(texto) as unknown;
      } catch {
        // resposta não-JSON: devolve o texto cru
      }
      return { status: res.status, body, headers: Object.fromEntries(res.headers) };
    },
    assinar: async (exigencia, recurso) => {
      const c = carteira();
      return assinarPagamento(exigencia, recurso, {
        endereco: () => c.endereco(),
        assinarDigest: (d) => c.assinarDigest(d),
      });
    },
    converse: async (mensagens, tools) => {
      const out = await bedrock.send(
        new ConverseCommand({
          modelId: MODEL_ID,
          messages: mensagens as BedrockMessage[],
          toolConfig: { tools: tools.map((toolSpec) => ({ toolSpec })) as Tool[] },
        }),
      );
      return {
        stopReason: out.stopReason ?? 'end_turn',
        ...(out.output?.message === undefined ? {} : { message: out.output.message as Mensagem }),
      };
    },
    verificarToken: async (token) => {
      try {
        const { payload } = await jwtVerify(token, jwks(), {
          issuer: `https://cognito-idp.${env('AWS_REGION')}.amazonaws.com/${env('USER_POOL_ID')}`,
        });
        // Access token do Cognito não tem `aud`: o cliente vem em `client_id`.
        const valido =
          payload['token_use'] === 'access' &&
          payload['client_id'] === env('USER_POOL_CLIENT_ID') &&
          typeof payload.sub === 'string';
        return valido ? { sub: payload.sub as string } : null;
      } catch {
        return null;
      }
    },
  };
}

interface ApiGatewayEvent {
  requestContext: { http: { method: string; path: string } };
  headers?: Record<string, string>;
  body?: string;
  isBase64Encoded?: boolean;
}

export async function handler(event: ApiGatewayEvent): Promise<{
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}> {
  let body: unknown;
  if (typeof event.body === 'string' && event.body !== '') {
    const bruto =
      event.isBase64Encoded === true ? Buffer.from(event.body, 'base64').toString() : event.body;
    try {
      body = JSON.parse(bruto) as unknown;
    } catch {
      return {
        statusCode: 400,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ erro: 'JSON inválido' }),
      };
    }
  }
  const req: ApiRequest = {
    method: event.requestContext.http.method,
    path: event.requestContext.http.path,
    ...(event.headers === undefined ? {} : { headers: event.headers }),
    body,
  };
  const res: ApiResponse = await handleBuyerRequest(req, depsDoAmbiente());
  return { statusCode: res.status, headers: res.headers, body: JSON.stringify(res.body) };
}
