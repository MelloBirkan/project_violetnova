/**
 * Lava, a partir do calor guardado nas texturas: até 0,5 é o clarão que ela joga na pedra em volta; dali para cima, a
 * própria lava. Pedra derretida a 1100 graus é laranja com miolo amarelo: o brilho vem quase todo no vermelho, e quase
 * nada no azul. Muito acima de 1,5 a curva de filme lava a cor até o bege, por isso ela para perto disso. `stone` é a cor
 * da pedra e `crust`, a casca que esfria por cima, perto de 1 onde ela é mais fina.
 */
export const FIRE = /* glsl */ `
vec3 ember(float t) { return vec3(1.35, 0.1, 0.002) * t + vec3(0.12, 0.25, 0.0) * t * t * t; }
vec3 fire(float heat, vec3 stone, float crust) {
  float glow = min(heat * 2.0, 1.0);
  float melt = clamp(heat * 2.0 - 1.0, 0.0, 1.0);
  return min(stone, 0.12) * glow * glow * vec3(7.5, 0.85, 0.03) + ember(melt * clamp(0.1 + crust, 0.0, 1.35));
}
`;
