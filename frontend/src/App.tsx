import { useState } from 'react';

import { novaTarefa, type ResultadoTarefa } from './api';
import { accessToken, entrar, sair } from './auth';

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

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    try {
      await entrar(email, senha);
      setLogado(true);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'falha no login');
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
    } finally {
      setCarregando(false);
    }
  };

  if (!logado) {
    return (
      <main>
        <h1>Desafio 2 · x402 Logística</h1>
        <p>Acesso somente por convite.</p>
        <form onSubmit={(e) => void login(e)}>
          <input
            type="email"
            placeholder="e-mail"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            type="password"
            placeholder="senha"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            required
          />
          <button type="submit">Entrar</button>
        </form>
        {erro !== null && <p role="alert">{erro}</p>}
      </main>
    );
  }

  return (
    <main>
      <h1>Agente de fretes</h1>
      <button
        onClick={() => {
          void sair().then(() => setLogado(false));
        }}
      >
        Sair
      </button>
      <form onSubmit={(e) => void enviar(e)}>
        <textarea
          placeholder="Ex.: preciso entregar até sexta às 12h, 10 kg, POA→CWB"
          value={pedido}
          onChange={(e) => setPedido(e.target.value)}
          required
        />
        <details open={avancadas} onToggle={(e) => setAvancadas(e.currentTarget.open)}>
          <summary>Opções avançadas</summary>
          <label>
            Teto de gasto por tarefa (USDC de teste, 0 desativa compras)
            <input
              type="number"
              min="0"
              step="0.01"
              value={teto}
              onChange={(e) => setTeto(e.target.value)}
            />
          </label>
        </details>
        <button type="submit" disabled={carregando}>
          {carregando ? 'Executando…' : 'Enviar tarefa'}
        </button>
      </form>
      {erro !== null && <p role="alert">{erro}</p>}
      {resultado !== null && (
        <section>
          <p>{resultado.resposta}</p>
          <p>Total gasto: {resultado.totalGastoUsdc} USDC</p>
          {resultado.compras.length > 0 && (
            <ul>
              {resultado.compras.map((c) => (
                <li key={c.ferramenta}>
                  {c.ferramenta}: {c.valorUsdc} USDC
                </li>
              ))}
            </ul>
          )}
          {resultado.bloqueios.length > 0 && (
            <ul>
              {resultado.bloqueios.map((b) => (
                <li key={b.ferramenta}>
                  bloqueada: {b.ferramenta} — {b.motivo}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
