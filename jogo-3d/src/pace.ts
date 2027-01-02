/** Milissegundos de trabalho pesado que cabem num quadro sem atrasar o seguinte. */
const SLICE = 8;
/** Milissegundos que um pedido de espera vale. O jogo o repete a cada quadro; se ele parar de andar, ninguém fica preso. */
const HOLD = 500;

let busy = -Infinity;
let since = -Infinity;
let line = Promise.resolve();

/** Com a nave voando na tela, o fio principal é do jogo: quem monta o próximo mundo espera. */
export function hold(on: boolean): void {
  busy = on ? performance.now() + HOLD : -Infinity;
}

/** Chame entre um pedaço e outro de trabalho pesado. Cada um tem a sua vez, e ela só chega quando há tempo no quadro. */
export function breath(): Promise<void> {
  return (line = line.then(async () => {
    while (performance.now() < busy || performance.now() - since > SLICE) {
      await new Promise(requestAnimationFrame);
      if (performance.now() >= busy) since = performance.now();
    }
  }));
}
