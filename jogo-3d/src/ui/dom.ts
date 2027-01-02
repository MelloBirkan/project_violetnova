/** Cria um elemento com classe e conteúdo. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, name = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (name) node.className = name;
  node.append(...children);
  return node;
}

export function button(name: string, act: () => void, ...children: (Node | string)[]): HTMLButtonElement {
  const node = el('button', name, ...children);
  node.type = 'button';
  node.addEventListener('click', act);
  return node;
}

/**
 * Botão que responde na hora em que o dedo encosta, mesmo com outro dedo segurando o motor:
 * o iPhone só manda `click` quando há um dedo só na tela.
 */
export function instant(name: string, act: () => void, ...children: (Node | string)[]): HTMLButtonElement {
  const node = el('button', name, ...children);
  node.type = 'button';
  node.addEventListener('pointerdown', (e) => e.button === 0 && act());
  node.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  // Teclado e leitor de tela mandam só o clique.
  node.addEventListener('click', (e) => e.detail === 0 && act());
  return node;
}

/** Devolve uma função que só chama `draw` quando o valor muda: é o que deixa `update` de graça a 60 quadros por segundo. */
export function watch<T>(draw: (value: T, before: T | undefined) => void): (value: T) => void {
  let last: T | undefined;
  return (value) => {
    if (value === last) return;
    const before = last;
    last = value;
    draw(value, before);
  };
}

/** Desenho vetorial; `shapes` é o miolo do SVG. O leitor de tela não o vê: quem usa o desenho diz o que ele é. */
export function svg(name: string, box: string, shapes: string): SVGSVGElement {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  node.setAttribute('class', name);
  node.setAttribute('viewBox', box);
  node.setAttribute('aria-hidden', 'true');
  node.innerHTML = shapes;
  return node;
}
