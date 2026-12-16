import { useEffect, useState } from 'react';

import { novaTarefa, type ResultadoTarefa } from './api';
import { accessToken, entrar, sair } from './auth';
import { RespostaAgente } from './RespostaAgente';

const EXEMPLOS = [
  'Entregar até sexta às 12h, 10 kg, POA→CWB',
  'Frete mais barato POA→GRU em até 3 dias, 25 kg',
  'Preciso de pontualidade alta CWB→GRU amanhã, 5 kg',
];

const usdc = (v: number) => v.toFixed(2);

export default function App() {
  const [logado, setLogado] = useState(false);
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [pedido, setPedido] = useState('');
  const [teto, setTeto] = useState('0.05');
  const [avancadas, setAvancadas] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoTarefa | null>(null);
  const [carregando, setCarregando] = useState(false);

  // Sessão persistida pelo Amplify: quem recarrega a página continua logado.
  useEffect(() => {
    void accessToken().then((t) => {
      if (t !== null) setLogado(true);
    });
  }, []);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    setCarregando(true);
    try {
      await entrar(email, senha);
      setLogado(true);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'falha no login');
    } finally {
      setCarregando(false);
    }
  };

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    setResultado(null);
    const token = await accessToken();
    if (token === null) {
      setErro('sessão expirada — entre de novo');
      setLogado(false);
      return;
    }
    setCarregando(true);
    try {
      const r = await novaTarefa(pedido, Number(teto), token);
      if (r.ok) setResultado(r.dados);
      else setErro(`${String(r.status)}: ${r.erro}`);
    } catch {
      setErro('não foi possível falar com o agente — tente de novo');
    } finally {
      setCarregando(false);
    }
  };

  const marca = (
    <div className="marca">
      <span className="marca-icone">◆</span>
      <span>
        B
        <span className="marca-ai">
          A<span className="i-losango">ı</span>
        </span>
        ta Rota
      </span>
    </div>
  );

  if (!logado) {
    return (
      <div className="login">
        <form className="login-card" onSubmit={(e) => void login(e)}>
          {marca}
          <h1>Entrar</h1>
          <p className="subtitulo">Agente que escolhe a transportadora certa para o seu prazo.</p>
          <label className="campo">
            E-mail
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label className="campo">
            Senha
            <input
              type="password"
              autoComplete="current-password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              required
            />
          </label>
          {erro !== null && (
            <p className="alerta" role="alert">
              {erro}
            </p>
          )}
          <button className="botao" type="submit" disabled={carregando}>
            {carregando && <span className="spinner" />}
            Entrar
          </button>
          <p className="rodape-login">Acesso somente por convite.</p>
        </form>
      </div>
    );
  }

  return (
    <>
      <header className="topo">
        <div className="topo-barra">
          {marca}
          <button
            className="botao-fantasma"
            onClick={() => {
              void sair().then(() => {
                setLogado(false);
                setResultado(null);
              });
            }}
          >
            Sair
          </button>
        </div>
        <div className="topo-barra topo-titulo">
          <h1>Agente de fretes</h1>
          <p>Descreva a entrega. O agente compra só a informação que fizer diferença.</p>
        </div>
      </header>

      <main className="conteudo">
        <form className="cartao" onSubmit={(e) => void enviar(e)}>
          <h2>Nova tarefa</h2>
          <label className="campo">
            Pedido
            <textarea
              placeholder="Ex.: preciso entregar até sexta às 12h, 10 kg, POA→CWB"
              value={pedido}
              onChange={(e) => setPedido(e.target.value)}
              required
            />
          </label>
          <div className="exemplos">
            {EXEMPLOS.map((ex) => (
              <button key={ex} type="button" className="chip" onClick={() => setPedido(ex)}>
                {ex}
              </button>
            ))}
          </div>
          <details
            className="avancadas"
            open={avancadas}
            onToggle={(e) => setAvancadas(e.currentTarget.open)}
          >
            <summary>Opções avançadas</summary>
            <label className="campo">
              Teto de gasto por tarefa (USDC de teste)
              <input
                type="number"
                min="0"
                step="0.01"
                value={teto}
                onChange={(e) => setTeto(e.target.value)}
              />
              <span className="dica">0 desativa compras — o agente usa só dados gratuitos.</span>
            </label>
          </details>
          {erro !== null && (
            <p className="alerta" role="alert">
              {erro}
            </p>
          )}
          <button className="botao" type="submit" disabled={carregando}>
            {carregando && <span className="spinner" />}
            {carregando ? 'Agente trabalhando…' : 'Enviar tarefa'}
          </button>
        </form>

        {resultado !== null && (
          <section className="cartao">
            <h2>Recomendação</h2>
            <RespostaAgente texto={resultado.resposta} />
            <div className="metricas">
              <div className="metrica">
                <span>Gasto com dados</span>
                <strong>{usdc(resultado.totalGastoUsdc)} USDC</strong>
              </div>
              <div className="metrica">
                <span>Teto da tarefa</span>
                <strong>{usdc(Number(teto))} USDC</strong>
              </div>
              <div className="metrica">
                <span>Compras</span>
                <strong>{resultado.compras.length}</strong>
              </div>
            </div>
            {resultado.compras.length > 0 && (
              <>
                <p className="secao-titulo">Dados comprados via x402</p>
                <ul className="lista">
                  {resultado.compras.map((c, i) => (
                    <li key={`${c.ferramenta}-${String(i)}`}>
                      <span>
                        {c.ferramenta}
                        {c.transacao !== undefined && (
                          <a
                            className="tx"
                            href={`https://sepolia.basescan.org/tx/${c.transacao}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {c.transacao.slice(0, 10)}…{c.transacao.slice(-6)} ↗
                          </a>
                        )}
                      </span>
                      <span className="valor">{usdc(c.valorUsdc)} USDC</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {resultado.bloqueios.length > 0 && (
              <>
                <p className="secao-titulo">Compras bloqueadas</p>
                <ul className="lista">
                  {resultado.bloqueios.map((b, i) => (
                    <li key={`${b.ferramenta}-${String(i)}`} className="bloqueio">
                      <span>{b.ferramenta}</span>
                      <span>{b.motivo}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}
      </main>
    </>
  );
}
