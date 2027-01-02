/** Quem recebe o comando do motor. */
export interface Throttle {
  press(): void;
  release(): void;
  /** O motor está empurrando agora. */
  readonly holding: boolean;
  /** A nave já partiu e não está em pausa. */
  readonly flying: boolean;
}

/** Segurar é voar: o botão que cobre a tela inteira e as teclas do motor. O resto do teclado é da interface. */
export function listen(button: HTMLButtonElement, throttle: Throttle): void {
  // O que está apertado agora. O motor só desliga quando tudo foi solto.
  const down = new Set<number | string>();
  const press = (source: number | string) => {
    // Com o motor desligado, um dedo esquecido na tela não conta: vale o que acabou de apertar.
    if (!throttle.holding) down.clear();
    down.add(source);
    if (down.size === 1) throttle.press();
  };
  const release = (source: number | string) => {
    if (down.delete(source) && !down.size) throttle.release();
  };
  // Fora da janela, o aviso de que a pessoa soltou se perde.
  const drop = () => {
    down.clear();
    throttle.release();
  };

  button.addEventListener('pointerdown', (e) => {
    if (!(e.buttons & 1)) return;
    e.preventDefault();
    button.focus({ preventScroll: true });
    // O dedo ou o mouse pode sair do botão sem soltar: o fim do gesto chega aqui mesmo assim.
    button.setPointerCapture(e.pointerId);
    press(e.pointerId);
  });
  // Com dois botões do mouse apertados, o navegador só avisa do botão esquerdo por aqui.
  button.addEventListener('pointermove', (e) => {
    if (e.button === 0) (e.buttons & 1 ? press : release)(e.pointerId);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) button.addEventListener(type, (e) => release(e.pointerId));
  // Segurar o dedo não pode abrir a lupa do iPhone nem o menu do Android.
  button.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  button.addEventListener('contextmenu', (e) => e.preventDefault());
  // Leitores de tela e controles assistivos mandam só o clique, sem dizer quando a pessoa solta.
  button.addEventListener('click', (e) => {
    if (e.detail > 0) return;
    press('clique');
    setTimeout(() => release('clique'), 150);
  });
  button.addEventListener('keyup', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !/^(Space|Enter|NumpadEnter|ArrowUp)$/.test(e.code)) return;
    e.preventDefault();
    // Uma tecla apertada na pausa e ainda embaixo quando o voo volta só aparece aqui pela repetição.
    if (!e.repeat || (throttle.flying && !down.has(e.code))) press(e.code);
  });
  window.addEventListener('keyup', (e) => release(e.code));
  window.addEventListener('blur', drop);
  document.addEventListener('visibilitychange', () => document.hidden && drop());
}
