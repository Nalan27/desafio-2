import { parseMarkdown, type Trecho } from './markdown';

function Trechos({ itens }: { itens: Trecho[] }) {
  return (
    <>
      {itens.map((t, i) => {
        if (t.tipo === 'negrito') return <strong key={i}>{t.valor}</strong>;
        if (t.tipo === 'selo') {
          return (
            <span key={i} className={`selo ${t.ok ? 'selo-ok' : 'selo-nao'}`}>
              {t.valor}
            </span>
          );
        }
        return <span key={i}>{t.valor}</span>;
      })}
    </>
  );
}

export function RespostaAgente({ texto }: { texto: string }) {
  return (
    <div className="md">
      {parseMarkdown(texto).map((b, i) => {
        switch (b.tipo) {
          case 'h2':
            return (
              <h3 key={i} className="md-titulo">
                <Trechos itens={b.trechos} />
              </h3>
            );
          case 'h3':
            return (
              <h4 key={i} className="md-subtitulo">
                <Trechos itens={b.trechos} />
              </h4>
            );
          case 'p':
            return (
              <p key={i}>
                <Trechos itens={b.trechos} />
              </p>
            );
          case 'lista':
            return (
              <ul key={i}>
                {b.itens.map((item, j) => (
                  <li key={j}>
                    <Trechos itens={item} />
                  </li>
                ))}
              </ul>
            );
          case 'hr':
            return <hr key={i} />;
        }
      })}
    </div>
  );
}
