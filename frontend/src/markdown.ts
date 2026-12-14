// Subconjunto de Markdown usado pelo agente (títulos, listas, negrito,
// separador). Parser puro → blocos; a renderização em React fica em
// Markdown.tsx, sem innerHTML — o texto do modelo nunca vira HTML.

export type Trecho =
  | { tipo: 'texto'; valor: string }
  | { tipo: 'negrito'; valor: string }
  | { tipo: 'selo'; valor: string; ok: boolean };

export type Bloco =
  | { tipo: 'h2' | 'h3' | 'p'; trechos: Trecho[] }
  | { tipo: 'lista'; itens: Trecho[][] }
  | { tipo: 'hr' };

const SELO = /\b(não cumpre|cumpre)\b/gi;

function selos(texto: string): Trecho[] {
  const out: Trecho[] = [];
  let i = 0;
  for (const m of texto.matchAll(SELO)) {
    if (m.index > i) out.push({ tipo: 'texto', valor: texto.slice(i, m.index) });
    out.push({ tipo: 'selo', valor: m[0], ok: !m[0].toLowerCase().startsWith('não') });
    i = m.index + m[0].length;
  }
  if (i < texto.length) out.push({ tipo: 'texto', valor: texto.slice(i) });
  return out;
}

export function trechos(linha: string): Trecho[] {
  return linha
    .split(/\*\*(.+?)\*\*/)
    .flatMap((parte, i): Trecho[] =>
      i % 2 === 1 ? [{ tipo: 'negrito', valor: parte }] : parte === '' ? [] : selos(parte),
    );
}

export function parseMarkdown(texto: string): Bloco[] {
  const blocos: Bloco[] = [];
  let paragrafo: string[] = [];
  const fecharParagrafo = () => {
    if (paragrafo.length > 0) blocos.push({ tipo: 'p', trechos: trechos(paragrafo.join(' ')) });
    paragrafo = [];
  };

  for (const bruta of texto.split(/\r?\n/)) {
    const linha = bruta.trim();
    const titulo = /^(#{1,3})\s+(.*)$/.exec(linha);
    const item = /^(?:[-*]|\d+\.)\s+(.*)$/.exec(linha);
    if (linha === '') {
      fecharParagrafo();
    } else if (/^(-{3,}|\*{3,})$/.test(linha)) {
      fecharParagrafo();
      blocos.push({ tipo: 'hr' });
    } else if (titulo?.[1] !== undefined && titulo[2] !== undefined) {
      fecharParagrafo();
      blocos.push({ tipo: titulo[1].length === 3 ? 'h3' : 'h2', trechos: trechos(titulo[2]) });
    } else if (item?.[1] !== undefined) {
      fecharParagrafo();
      const anterior = blocos.at(-1);
      if (anterior?.tipo === 'lista') anterior.itens.push(trechos(item[1]));
      else blocos.push({ tipo: 'lista', itens: [trechos(item[1])] });
    } else {
      paragrafo.push(linha);
    }
  }
  fecharParagrafo();
  return blocos;
}
