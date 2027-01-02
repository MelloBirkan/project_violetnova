import { BufferGeometry, DoubleSide, Float32BufferAttribute, MathUtils, Mesh, MeshBasicMaterial, type Color } from 'three';
import { CFG } from '../../config';
import type { Frame, Tier } from '../../render/types';
import type { Assets } from './assets';

/** O contorno que o script do chão mediu: graus de um lado ao outro e a altura da serra em cada ponto. */
interface Skyline {
  lados: number;
  base: number;
  topo: number;
  /** A luz que vale 1 na textura. */
  claro: number;
  linha: number[];
}

/** Atrás do chão, que vai até 440 m, e na frente das estrelas. */
const FAR = 800;
const { degToRad } = MathUtils;

/**
 * A serra ao longe: um relevo de quilômetros fotografado uma vez com o sol do jogo, em `montanhas.json` e `montanhas-<nível>.webp`.
 * Anda com a câmera.
 */
export class Mountains {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;

  /** `albedo`: a cor da encosta. */
  constructor(private readonly tier: Tier, private readonly assets: Assets, private readonly albedo: Color) {
    this.mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ side: DoubleSide }));
    this.mesh.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb *= texture2D(map, vMapUv).r;');
    };
    this.mesh.frustumCulled = false;
    // Depois do chão, que já tapou boa parte.
    this.mesh.renderOrder = 1;
  }

  async load(): Promise<void> {
    const [line, map] = await Promise.all([
      this.assets.json<Skyline>('montanhas.json'),
      this.assets.texture(`montanhas-${this.tier}.webp`, { gray: true }),
    ]);
    this.mesh.material.map = map;
    this.mesh.material.needsUpdate = true;
    const { lados, base, topo, claro } = line;
    this.mesh.material.color.copy(this.albedo).multiplyScalar((CFG.sun.intensity * claro) / Math.PI);
    const linha = this.tier < 2 ? line.linha.filter((_, i) => i % 2 === 0) : line.linha;
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    linha.forEach((top, i) => {
      const u = i / (linha.length - 1);
      const a = degToRad((u * 2 - 1) * lados);
      // A faixa começa bem abaixo do horizonte, para nunca aparecer o céu por baixo dela.
      for (const el of [-14, base, top]) {
        position.push(Math.sin(a) * FAR, Math.tan(degToRad(el)) * FAR, -Math.cos(a) * FAR);
        uv.push(u, 1 - (Math.max(el, base) - base) / (topo - base));
      }
      if (i) for (const k of [0, 1]) index.push(i * 3 - 3 + k, i * 3 + k, i * 3 - 2 + k, i * 3 - 2 + k, i * 3 + k, i * 3 + 1 + k);
    });
    this.mesh.geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
    this.mesh.geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    this.mesh.geometry.setIndex(index);
  }

  update({ camera }: Frame): void {
    const p = camera.position;
    // O horizonte do jogo é mais curvo que o de verdade e desce quando a câmera sobe; a serra desce junto, com o pé sempre escondido.
    const dip = Math.sqrt(Math.max(0, p.y) / 4000);
    this.mesh.position.set(p.x, p.y - (0.9 * dip + 0.004) * FAR, p.z);
  }
}
