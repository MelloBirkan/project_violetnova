/** O fogo do cristal, da luz que sobra lá dentro (0 a 1) à cor: vermelho-pardo nas quinas, laranja no meio e amarelo-claro no fundo. */
export const AMBER = /* glsl */ `
vec3 amber(float l) {
  vec3 c = mix(vec3(0.03, 0.008, 0.004), vec3(0.17, 0.032, 0.005), smoothstep(0.05, 0.45, l));
  c = mix(c, vec3(0.66, 0.125, 0.006), smoothstep(0.38, 0.8, l));
  return mix(c, vec3(4.0, 1.45, 0.1), smoothstep(0.78, 1.0, l));
}`;

/** O fogo de cada portal respira no seu passo, de 4 a 7 s, e nunca mais que 15%. `id` é o número da peça. */
export const PULSE = /* glsl */ `
float pulse(float id) { return 0.925 + 0.075 * sin(uTime * 6.2832 / (4.0 + 3.0 * fract(id * 0.206)) + id * 2.4); }`;
