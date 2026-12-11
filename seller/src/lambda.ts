// Adaptador Lambda (API Gateway HTTP API v2). Sem dependência de
// @types/aws-lambda: o shape do evento usado aqui é o mínimo do proxy v2.

import { handleRequest } from './app.js';

interface ApiGatewayEvent {
  requestContext: { http: { method: string; path: string } };
  headers?: Record<string, string>;
  queryStringParameters?: Record<string, string>;
  body?: string;
  isBase64Encoded?: boolean;
}

interface ApiGatewayResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export async function handler(event: ApiGatewayEvent): Promise<ApiGatewayResult> {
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
  const res = await handleRequest({
    method: event.requestContext.http.method,
    path: event.requestContext.http.path,
    ...(event.headers === undefined ? {} : { headers: event.headers }),
    ...(event.queryStringParameters === undefined ? {} : { query: event.queryStringParameters }),
    body,
  });
  return { statusCode: res.status, headers: res.headers, body: JSON.stringify(res.body) };
}
