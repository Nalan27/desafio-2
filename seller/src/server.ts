// Servidor local de desenvolvimento (node:http). Na AWS a mesma lógica
// roda via Lambda + API Gateway — ver lambda.ts.
/* v8 ignore start -- entrada de dev local; a lógica testada está em app.ts */

import { createServer } from 'node:http';

import { handleRequest } from './app.js';

const porta = Number(process.env['PORT'] ?? 3000);

createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    void (async () => {
      const corpo = Buffer.concat(chunks).toString();
      let body: unknown;
      try {
        body = corpo === '' ? undefined : (JSON.parse(corpo) as unknown);
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ erro: 'JSON inválido' }));
        return;
      }
      const url = new URL(req.url ?? '/', `http://localhost:${String(porta)}`);
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers[k] = v;
      }
      const out = await handleRequest({
        method: req.method ?? 'GET',
        path: url.pathname,
        headers,
        query: Object.fromEntries(url.searchParams),
        body,
      });
      res.writeHead(out.status, out.headers);
      res.end(JSON.stringify(out.body));
    })();
  });
}).listen(porta, () => {
  console.log(`seller ouvindo em http://localhost:${String(porta)}`);
});
