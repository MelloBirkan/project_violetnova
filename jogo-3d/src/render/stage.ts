import {
  ACESFilmicToneMapping,
  DirectionalLight,
  HemisphereLight,
  MathUtils,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { CFG } from '../config';
import type { Tier } from './types';

interface Quality {
  dpr: number;
  shadow: number;
  antialias: boolean;
}

const QUALITY: Record<Tier, Quality> = {
  0: { dpr: 1, shadow: 1024, antialias: false },
  1: { dpr: 1.5, shadow: 1024, antialias: true },
  2: { dpr: 2, shadow: 2048, antialias: true },
};

/** Direção de onde vem o sol. Azimute 0 = à frente da nave, positivo para a esquerda. */
export const SUN_DIR = (() => {
  const a = MathUtils.degToRad(CFG.sun.azimuth);
  const e = MathUtils.degToRad(CFG.sun.elevation);
  return new Vector3(-Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
})();

/** Metros cobertos pelo mapa de sombra, em volta de um ponto à frente da nave. */
const SHADOW = { half: 62, ahead: 44, back: 140, depth: 320 };

/** Tela, luz e câmera. Sem pós-processamento: custa caro em celular. */
export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(50, 1, 0.3, 2400);
  readonly sun = new DirectionalLight(0xfffaf2, CFG.sun.intensity);
  width = 1;
  height = 1;
  /** Ligado quando tudo já foi compilado. */
  ready = false;
  /** Último recurso em aparelho fraco: a sombra anda em quadros alternados. */
  slowShadows = false;
  private evenFrame = false;
  private dpr = 1;
  private limit = 1;
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly target = new Vector3();
  onResize?: (aspect: number) => void;

  constructor(canvas: HTMLCanvasElement, readonly tier: Tier) {
    const q = QUALITY[tier];
    this.renderer = new WebGLRenderer({ canvas, antialias: q.antialias, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setClearColor(0x000000);
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;

    const { sun } = this;
    sun.castShadow = true;
    sun.shadow.mapSize.set(q.shadow, q.shadow);
    sun.shadow.normalBias = 0.12;
    sun.shadow.bias = -0.0006;
    Object.assign(sun.shadow.camera, { left: -SHADOW.half, right: SHADOW.half, top: SHADOW.half, bottom: -SHADOW.half, near: 1, far: SHADOW.depth });
    // Sem ar, a sombra é quase preta. Só um pouco de luz volta do próprio chão.
    this.scene.add(sun, sun.target, new HemisphereLight(0x0b121c, 0x2c2924, 0.9));

    this.right.crossVectors(new Vector3(0, 1, 0), SUN_DIR).normalize();
    this.up.crossVectors(SUN_DIR, this.right);

    // Um iPhone atual aguenta mais nitidez que um celular comum; se não aguentar, a qualidade automática desce.
    this.setDpr(tier === 1 && /Apple/.test(navigator.vendor) ? 2 : q.dpr);
    new ResizeObserver(() => {
      this.resize();
      // Mudar o tamanho apaga a tela: desenha de novo antes de ela aparecer preta.
      if (this.ready) this.render();
    }).observe(canvas);
    this.resize();
  }

  /** Nitidez atual; a qualidade automática baixa este número antes de mexer no resto. */
  setDpr(limit: number): void {
    this.limit = limit;
    this.dpr = Math.min(window.devicePixelRatio || 1, limit);
    this.renderer.setPixelRatio(this.dpr);
  }

  get pixelRatio(): number {
    return this.dpr;
  }

  resize(): void {
    // A janela pode ter ido para uma tela mais nítida.
    this.setDpr(this.limit);
    const canvas = this.renderer.domElement;
    this.width = Math.max(1, canvas.clientWidth);
    this.height = Math.max(1, canvas.clientHeight);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.onResize?.(this.camera.aspect);
    this.camera.updateProjectionMatrix();
  }

  /** O mapa de sombra segue a nave, andando de ponto em ponto para a sombra não tremer. */
  followSun(shipZ: number): void {
    const texel = (SHADOW.half * 2) / this.sun.shadow.mapSize.x;
    const c = this.target.set(0, 4, shipZ - SHADOW.ahead);
    const r = c.dot(this.right);
    const u = c.dot(this.up);
    c.addScaledVector(this.right, Math.round(r / texel) * texel - r);
    c.addScaledVector(this.up, Math.round(u / texel) * texel - u);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(SUN_DIR, SHADOW.back);
  }

  render(): void {
    const { shadowMap } = this.renderer;
    if (this.slowShadows) {
      shadowMap.autoUpdate = false;
      shadowMap.needsUpdate = this.evenFrame = !this.evenFrame;
    }
    this.renderer.render(this.scene, this.camera);
  }
}
