import { describe, expect, it } from 'vitest';

import { parseMarkdown, trechos } from '../src/markdown';

describe('trechos', () => {
  it('separa negrito e marca cumpre/não cumpre como selo', () => {
    expect(trechos('**Veloz** — R$ 74,45 — cumpre')).toEqual([
      { tipo: 'negrito', valor: 'Veloz' },
      { tipo: 'texto', valor: ' — R$ 74,45 — ' },
      { tipo: 'selo', valor: 'cumpre', ok: true },
    ]);
    expect(trechos('não cumpre (passa 1h)')).toEqual([
      { tipo: 'selo', valor: 'não cumpre', ok: false },
      { tipo: 'texto', valor: ' (passa 1h)' },
    ]);
  });
});

describe('parseMarkdown', () => {
  it('reconhece títulos, parágrafos, listas e separador', () => {
    const md = [
      '## Veloz · rede expressa',
      '**Entrega prevista:** sexta, 18/12 às 11:00 · **Frete:** R$ 74,45',
      '',
      '### Por que',
      '- única que chega a tempo',
      '* menor risco',
      '---',
      'texto solto',
      'continua',
    ].join('\n');
    const blocos = parseMarkdown(md);
    expect(blocos.map((b) => b.tipo)).toEqual(['h2', 'p', 'h3', 'lista', 'hr', 'p']);
    expect(blocos[3]).toEqual({
      tipo: 'lista',
      itens: [
        [{ tipo: 'texto', valor: 'única que chega a tempo' }],
        [{ tipo: 'texto', valor: 'menor risco' }],
      ],
    });
    expect(blocos[5]).toEqual({
      tipo: 'p',
      trechos: [{ tipo: 'texto', valor: 'texto solto continua' }],
    });
  });

  it('nunca produz HTML: tags viram texto literal', () => {
    const [b] = parseMarkdown('<img src=x onerror=alert(1)>');
    expect(b).toEqual({
      tipo: 'p',
      trechos: [{ tipo: 'texto', valor: '<img src=x onerror=alert(1)>' }],
    });
  });

  it('lista numerada e # simples viram lista e título', () => {
    const blocos = parseMarkdown('# Título\n1. um\n2. dois');
    expect(blocos.map((b) => b.tipo)).toEqual(['h2', 'lista']);
  });
});
