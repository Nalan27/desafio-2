// Configuração de runtime via env do Vite (VITE_*). Valores ficam no
// .env local e no build; nenhum segredo aqui — Cognito é público por
// natureza (client sem secret).

const env = (name: string, fallback = ''): string => {
  const v: unknown = import.meta.env[name];
  return typeof v === 'string' ? v : fallback;
};

export const config = {
  buyerApiUrl: env('VITE_BUYER_API_URL', 'http://localhost:3001'),
  userPoolId: env('VITE_USER_POOL_ID'),
  userPoolClientId: env('VITE_USER_POOL_CLIENT_ID'),
};
