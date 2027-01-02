/** O fogo do cristal, da luz que sobra lá dentro (0 a 1) à cor: vermelho-pardo no escuro, laranja no corpo e amarelo-claro no fundo. */
export const AMBER = /* glsl */ `
vec3 amber(float l) {
  vec3 c = mix(vec3(0.05, 0.011, 0.004), vec3(0.2, 0.034, 0.003), smoothstep(0.0, 0.4, l));
  c = mix(c, vec3(0.72, 0.14, 0.006), smoothstep(0.3, 0.75, l));
  return mix(c, vec3(3.0, 1.05, 0.07), smoothstep(0.7, 1.0, l));
}

// As paredes do fundo de um cristal, de 0 a 1: planos que se cruzam em quinas vivas.
float walls(vec3 q) {
  vec3 w = abs(fract(vec3(dot(q, vec3(0.62, 0.31, 0.44)), dot(q, vec3(-0.48, 0.66, 0.2)), dot(q, vec3(0.23, -0.5, 0.58)))) - 0.5);
  return 2.0 * max(w.x, max(w.y * 0.94, w.z * 0.88));
}`;

/** O fogo de cada portal respira no seu passo, de 4 a 7 s, e nunca mais que 15%. `id` é o número da peça. */
export const PULSE = /* glsl */ `
float pulse(float id) { return 0.925 + 0.075 * sin(uTime * 6.2832 / (4.0 + 3.0 * fract(id * 0.206)) + id * 2.4); }`;
