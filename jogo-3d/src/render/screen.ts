import { BufferGeometry, Float32BufferAttribute } from 'three';

/** O triângulo que cobre a tela, para os desenhos de tela cheia. */
export const SCREEN = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
