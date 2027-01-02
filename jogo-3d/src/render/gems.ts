import { BufferGeometry, Float32BufferAttribute, Vector3, Vector4 } from 'three';

/**
 * Pedra lapidada: cada faceta é um plano (normal para fora em xyz, distância do centro em w), em metros.
 * A malha e o caminho da luz por dentro dela (em `glass.ts`) saem da mesma lista.
 */
export interface Gem {
  readonly cuts: readonly Vector4[];
  /** A lista descreve só a metade da direita; a da esquerda é o espelho dela. */
  readonly twin: boolean;
}

const DEG = Math.PI / 180;

/** Plano de uma faceta: `turn` em volta do eixo da pedra, `lean` o quanto ela deita (90 = em pé), e um ponto por onde ela passa. */
function cut(turn: number, lean: number, [x, y, z]: readonly number[]): Vector4 {
  const n = new Vector3(Math.cos(turn * DEG) * Math.sin(lean * DEG), Math.sin(turn * DEG) * Math.sin(lean * DEG), Math.cos(lean * DEG));
  return new Vector4(n.x, n.y, n.z, n.x * x + n.y * y + n.z * z);
}

/**
 * Coração de 1,2 m em lapidação brilhante. A metade direita é convexa; a outra é o espelho dela. Na frente, a mesa e duas
 * fileiras de facetas; atrás, duas fileiras em leque, que se juntam num ponto e devolvem a luz para quem olha.
 */
export function heart(): Gem {
  const [r, cx, cy] = [0.33, 0.28, 0.2];
  const back = [0, 0.02, -0.42];
  const cuts = [new Vector4(0, 0, 1, 0.125)];
  // Direção de cada faceta e quanto ela sai do círculo: as duas primeiras fazem o flanco até a ponta.
  for (const [a, out] of [[-46, 0.02], [-37, 0], [-17, 0], [7, 0], [31, 0], [55, 0], [79, 0], [103, 0], [127, 0], [148, 0]]) {
    const [x, y] = [cx + Math.cos(a * DEG) * (r + out), cy + Math.sin(a * DEG) * (r + out)];
    const wide = (x - back[0]) * Math.cos(a * DEG) + (y - back[1]) * Math.sin(a * DEG);
    const slope = Math.atan2(-back[2], wide) / DEG;
    cuts.push(cut(a, 34, [x, y, 0]), cut(a, 180 - slope, back));
    // Entre uma faceta e a seguinte, outra mais em pé, encostada na quina do contorno.
    const b = a + 11.5;
    const corner = [cx + Math.cos(b * DEG) * (r + 0.004), cy + Math.sin(b * DEG) * (r + 0.004)];
    if (a > -46) cuts.push(cut(b, 46, [...corner, 0]), cut(b, 180 - slope - 11, [...corner, 0]));
  }
  return { cuts, twin: true };
}

/** Cristal de 1,15 m com o contorno do jogo original, um hexágono de ponta para cima: a mesma lapidação, com a mesa bem larga. */
export function crystal(): Gem {
  const r = 0.5, corner = r / Math.cos(30 * DEG) - 0.016;
  const back = [0, 0, -0.44];
  const cuts = [new Vector4(0, 0, 1, 0.13)];
  for (let a = 0; a < 360; a += 60) {
    const on = (b: number, far: number) => [Math.cos(b * DEG) * far, Math.sin(b * DEG) * far, 0];
    cuts.push(cut(a, 42, on(a, r)), cut(a, 139, back), cut(a + 30, 36, on(a + 30, corner)), cut(a + 30, 128, on(a + 30, corner)));
  }
  return { cuts, twin: false };
}

/** Recorta o plano de cada faceta com todos os outros e, se for o caso, espelha o pedaço. */
export function carve({ cuts, twin }: Gem): BufferGeometry {
  const pos: number[] = [], normal: number[] = [];
  const walls = twin ? [...cuts, new Vector4(-1, 0, 0, 0)] : cuts;
  for (const own of cuts) {
    const face = polygon(own, walls);
    for (const side of twin ? [1, -1] : [1])
      for (let i = 2; i < face.length; i++)
        // No espelho, a ordem dos cantos se inverte para a face continuar virada para fora.
        for (const v of side > 0 ? [face[0], face[i - 1], face[i]] : [face[0], face[i], face[i - 1]]) {
          pos.push(v.x * side, v.y, v.z);
          normal.push(own.x * side, own.y, own.z);
        }
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pos, 3)).setAttribute('normal', new Float32BufferAttribute(normal, 3));
}

/** O que sobra do plano `own` depois de cortado pelas outras paredes, em sentido anti-horário visto de fora. */
function polygon(own: Vector4, walls: readonly Vector4[]): Vector3[] {
  const n = new Vector3(own.x, own.y, own.z);
  const u = new Vector3().crossVectors(Math.abs(n.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0), n).normalize();
  const v = new Vector3().crossVectors(n, u);
  let poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => n.clone().multiplyScalar(own.w).addScaledVector(u, a * 3).addScaledVector(v, b * 3));
  for (const w of walls) {
    if (w === own) continue;
    const out = (p: Vector3) => w.x * p.x + w.y * p.y + w.z * p.z - w.w;
    poly = poly.flatMap((p, i) => {
      const q = poly[(i + 1) % poly.length];
      const [a, b] = [out(p), out(q)];
      const keep = a <= 1e-6 ? [p] : [];
      return a <= 1e-6 !== b <= 1e-6 ? [...keep, p.clone().lerp(q, a / (a - b))] : keep;
    });
  }
  // Um canto por onde passam mais de três planos pode sair repetido.
  return poly.filter((p, i) => p.distanceTo(poly[(i + 1) % poly.length]) > 1e-4);
}
