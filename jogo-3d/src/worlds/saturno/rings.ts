/**
 * Os anéis tapam o sol numa faixa do planeta: a sonda Cassini fotografou essa sombra riscando as nuvens, um grupo de listras
 * paralelas com falhas claras. Aqui elas têm as proporções dos anéis de verdade. Raios em milhares de quilômetros, da ficha
 * dos anéis de Saturno, da NASA, e quanto do sol cada um tapa. Entre o B e o A fica a divisão de Cassini.
 */
const RINGS = [
  { from: 74.5, to: 91.9, dark: 0.2 },
  { from: 92, to: 117.5, dark: 0.92 },
  { from: 122.3, to: 133.4, dark: 0.7 },
  { from: 133.8, to: 136.8, dark: 0.66 },
];
/** Metros do jogo por mil quilômetros de anel: o grupo todo tem uns 75 m. */
const SCALE = 1.2;
/** Metros do começo do voo até o primeiro grupo, e de um grupo ao seguinte. */
const FIRST = 190;
const EVERY = 640;

const f = (x: number) => x.toFixed(4);

/** Para `CloudSea`: quanto da luz do sol volta do ponto `p` do mar, com a sombra dos anéis. */
export const SEA_SHADE = /* glsl */ `
float ring(float r, float from, float to, float soft) {
  return smoothstep(from - soft, from + soft, r) * (1.0 - smoothstep(to - soft, to + soft, r));
}
float shade(vec2 p) {
  // A sombra é um arco muito aberto, um pouco de viés em relação às faixas do mar: é isso que a distingue delas.
  float away = -p.y - 0.17 * p.x - 0.0009 * p.x * p.x - ${f(FIRST)};
  float r = ${f(RINGS[0].from)} + mod(away, ${f(EVERY)}) * ${f(1 / SCALE)};
  // De longe cada beirada se alarga com o tamanho do ponto na tela, e as listras finas somem antes de cintilar.
  float px = fwidth(away) * ${f(1 / SCALE)}, soft = 0.55 + px;
  // Os anéis são centenas de fios: entre eles passam riscas de sol, umas mais largas que outras.
  float fine = smoothstep(0.1, 0.95, sin(r * 1.55 + 1.9 * sin(r * 0.61))) * (1.0 - smoothstep(0.5, 2.2, px));
  float dark = ${RINGS.map(({ from, to, dark }) => `${f(dark)} * ring(r, ${f(from)}, ${f(to)}, soft)`).join(' + ')};
  // De raspão só se veem os topos acesos das nuvens; de cima, também o fundo pardo entre eles. E quem olha para o lado do sol
  // vê a névoa acesa, mais clara que a nuvem.
  float low = smoothstep(11.0, 48.0, distance(p, cameraPosition.xz));
  return (1.0 - dark * (1.0 - 0.64 * fine)) * mix(0.45, mix(2.5, 0.9, smoothstep(-55.0, 45.0, p.x)), low);
}`;
