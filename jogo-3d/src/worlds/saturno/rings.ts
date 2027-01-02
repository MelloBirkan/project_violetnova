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

/** `seaShade(p, px)`: quanto da luz do sol volta do ponto `p` do mar, com a sombra dos anéis; `px`: metros do mar que um ponto da tela cobre. */
export const RING_SHADE = /* glsl */ `
float ring(float r, float from, float to, float soft) {
  return smoothstep(from - soft, from + soft, r) * (1.0 - smoothstep(to - soft, to + soft, r));
}
float seaShade(vec2 p, float px) {
  // A sombra é um arco muito aberto, um pouco de viés em relação às faixas do mar: é isso que a distingue delas.
  // Ela cai em topos fofos, uns mais altos que outros, e por isso ondula: riscos retos pareceriam degraus no mar.
  float away = -p.y - 0.17 * p.x - 0.0009 * p.x * p.x - ${f(FIRST)} + 2.6 * sin(p.x * 0.083 + p.y * 0.051) + 1.5 * sin(p.x * 0.19 - p.y * 0.127 + 1.7) + 0.7 * sin(p.x * 0.43 + p.y * 0.31);
  float r = ${f(RINGS[0].from)} + mod(away, ${f(EVERY)}) * ${f(1 / SCALE)};
  // De longe cada beirada se alarga com o tamanho do ponto na tela, e as listras finas somem antes de cintilar.
  px *= ${f(1 / SCALE)};
  float soft = 2.4 + px;
  // Os anéis são centenas de fios: entre eles passam faixas de sol, umas mais largas que outras.
  float fine = smoothstep(-0.3, 1.0, sin(r * 0.66 + 1.7 * sin(r * 0.27))) * (1.0 - smoothstep(0.8, 3.5, px));
  float dark = ${RINGS.map(({ from, to, dark }) => `${f(dark)} * ring(r, ${f(from)}, ${f(to)}, soft)`).join(' + ')};
  // De raspão só se veem os topos acesos das nuvens; de cima, também o fundo pardo entre eles. E quem olha para o lado do sol
  // vê a névoa acesa, mais clara que a nuvem.
  float low = smoothstep(11.0, 48.0, distance(p, cameraPosition.xz));
  return (1.0 - dark * (1.0 - 0.5 * fine)) * mix(0.45, mix(2.5, 0.9, smoothstep(-55.0, 45.0, p.x)), low);
}`;

/** Para `CloudSea`. */
export const SEA_SHADE = `${RING_SHADE}
float shade(vec2 p) { return seaShade(p, fwidth(p.y + 0.17 * p.x)); }`;
