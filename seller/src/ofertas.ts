// Ofertas gratuitas (issue #9): para cada rota paga, publica preço,
// cobertura e frequência de atualização. Servida em GET /ofertas sem
// login — clientes x402 consultam antes de pagar.

import { ROTAS } from './data.js';

export interface Oferta {
  metodo: 'GET' | 'POST';
  caminho: string;
  precoUsdc: string;
  descricao: string;
  cobertura: { rotas: readonly string[] };
  atualizacao: string;
}

export const OFERTAS: readonly Oferta[] = [
  {
    metodo: 'POST',
    caminho: '/rede-economica/cotacoes',
    precoUsdc: '0.01',
    descricao: 'Cotações por rota, peso e volume, com preços e prazos em dias.',
    cobertura: { rotas: ROTAS },
    atualizacao: 'diária',
  },
  {
    metodo: 'POST',
    caminho: '/rede-expressa/cotacoes',
    precoUsdc: '0.03',
    descricao: 'Cotações com janela de coleta e hora prevista de entrega.',
    cobertura: { rotas: ROTAS },
    atualizacao: 'tempo real',
  },
  {
    metodo: 'GET',
    caminho: '/historico/pontualidade',
    precoUsdc: '0.02',
    descricao: 'Percentual de entregas no prazo por transportadora e rota, com período e amostra.',
    cobertura: { rotas: ROTAS },
    atualizacao: 'mensal',
  },
] as const;
