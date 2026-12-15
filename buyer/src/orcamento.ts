// Orçamento por tarefa (issue #14): teto em USDC definido pelo backend
// antes da execução. Saldo disponível = teto − gastos confirmados −
// reservas pendentes. O teto é imutável depois de criado — não existe
// método de alteração, então mensagens de chat ou argumentos do modelo
// não conseguem mudá-lo.

export const TETO_PADRAO_USDC = '0.05';

// Teto máximo absoluto por tarefa: mesmo quem define o teto (o dono, fora do
// chat) não passa disso — defesa em profundidade contra body adulterado.
export const TETO_MAXIMO_USDC = '1';

const MICRO = 1_000_000;

const paraMicro = (usdc: number): number => {
  if (!Number.isFinite(usdc) || usdc < 0) {
    throw new Error(`teto inválido: ${String(usdc)}`);
  }
  return Math.round(usdc * MICRO);
};

export type Reserva = string;

export class Orcamento {
  /** Teto em micro-USDC. Definido no construtor; sem setter. */
  readonly #tetoMicro: number;
  #gastoMicro = 0;
  readonly #reservas = new Map<Reserva, number>();
  #seq = 0;

  constructor(tetoUsdc: number) {
    this.#tetoMicro = paraMicro(tetoUsdc);
  }

  get tetoUsdc(): number {
    return this.#tetoMicro / MICRO;
  }

  get gastoConfirmadoUsdc(): number {
    return this.#gastoMicro / MICRO;
  }

  get reservasPendentesUsdc(): number {
    let total = 0;
    for (const v of this.#reservas.values()) total += v;
    return total / MICRO;
  }

  /** Teto zero desativa compras: saldo disponível fica em 0. */
  get saldoDisponivelUsdc(): number {
    return (this.#tetoMicro - this.#gastoMicro - this.#reservasMicro()) / MICRO;
  }

  podeGastar(valorUsdc: number): boolean {
    return paraMicro(valorUsdc) <= this.#tetoMicro - this.#gastoMicro - this.#reservasMicro();
  }

  #reservasMicro(): number {
    let total = 0;
    for (const v of this.#reservas.values()) total += v;
    return total;
  }

  /** Reserva `valorUsdc` se couber no saldo; retorna a reserva ou null. */
  reservar(valorUsdc: number): Reserva | null {
    const micro = paraMicro(valorUsdc);
    if (!this.podeGastar(valorUsdc)) return null;
    const id = `r${String(++this.#seq)}`;
    this.#reservas.set(id, micro);
    return id;
  }

  /** Confirma a reserva após o pagamento ser aceito. Idempotente. */
  confirmar(reserva: Reserva): boolean {
    const micro = this.#reservas.get(reserva);
    if (micro === undefined) return false;
    this.#reservas.delete(reserva);
    this.#gastoMicro += micro;
    return true;
  }

  /** Libera a reserva quando a compra não acontece. Idempotente. */
  liberar(reserva: Reserva): boolean {
    return this.#reservas.delete(reserva);
  }
}
