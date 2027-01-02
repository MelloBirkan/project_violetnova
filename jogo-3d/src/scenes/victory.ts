import { AdditiveBlending, Color, Euler, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three';
import { WORLDS, type WorldId } from '../data/worlds';
import type { State } from '../flow/types';
import { SUN_DIR } from '../render/stage';
import { rng } from '../sim/rng';
import { Assets } from '../worlds/kit/assets';
import type { Look } from '../worlds/types';
import { Flyby } from './flyby';
import { Framing, T, toward, type View } from './framing';
import { release, type Kit, type Scene } from './kit';
import { Planet } from './planet';
import { axis, skinOf } from './planets';
import { Backdrop, field, Stars } from './stars';
import { Violet } from './violet';

/**
 * Beirada esquerda e altura do centro, em frações da tela, e raio, em frações da altura. Do lado esquerdo está o texto:
 * é essa beirada que fica no lugar quando a tela tem outra forma.
 */
type Place = readonly [left: number, y: number, radius: number];

/**
 * O Sistema Solar visto de depois de Netuno, olhando para o Sol: cada mundo no lugar dele na fila, menor quanto mais
 * longe. Tamanhos e distâncias não estão em escala: se estivessem, só o Sol apareceria.
 */
interface Row {
  readonly sun: readonly [x: number, y: number];
  readonly at: Record<WorldId, Place>;
  readonly violet: View;
  /** Volta da NOVA-22: centro na tela, distância dele e raios, em metros. */
  readonly lap: readonly [x: number, y: number, far: number, wide: number, high: number];
  /** Onde os meteoros nascem, em frações da tela: no céu vazio, porque um risco atrás de uma palavra pareceria cortá-la. */
  readonly sky: readonly [left: number, top: number, wide: number, high: number];
}
// A fila acaba no meio: o canto de baixo, à esquerda, é do aviso da interface.
const WIDE: Row = {
  sun: [0.895, 0.135],
  at: {
    mercurio: [0.819, 0.178, 0.0085], venus: [0.769, 0.206, 0.0145], terra: [0.712, 0.243, 0.0175], lua: [0.736, 0.214, 0.005],
    marte: [0.651, 0.296, 0.0135], jupiter: [0.542, 0.408, 0.068], saturno: [0.487, 0.57, 0.057], urano: [0.467, 0.745, 0.055], netuno: [0.491, 0.985, 0.15],
  },
  violet: { x: 0.745, y: 0.63, size: 0.6, yaw: 0, pitch: 0, roll: 0 },
  lap: [0.745, 0.49, 44, 14.5, 5.3],
  sky: [0.22, 0.48, 0.38, 0.08],
};
const TALL: Row = {
  sun: [0.9, 0.262],
  at: {
    mercurio: [0.796, 0.288, 0.0045], venus: [0.729, 0.304, 0.0075], terra: [0.653, 0.324, 0.009], lua: [0.704, 0.312, 0.003],
    marte: [0.577, 0.35, 0.007], jupiter: [0.381, 0.394, 0.034], saturno: [0.232, 0.452, 0.027], urano: [0.097, 0.535, 0.027], netuno: [-0.083, 0.66, 0.066],
  },
  violet: { x: 0.56, y: 0.665, size: 0.86, yaw: 0, pitch: 0, roll: 0 },
  lap: [0.56, 0.605, 70, 10.8, 7.9],
  sky: [0.35, 0.34, 0.65, 0.08],
};

/** O Sol está à frente e à direita. */
const LIGHT = new Vector3(0.9, SUN_DIR.y, -0.12).normalize();
const LOOK: Look = {
  sun: new Color(8.5, 7.6, 6.4),
  sky: new Color(0.3, 0.33, 0.46),
  ground: new Color(0.2, 0.16, 0.14),
  mirror: { zenith: new Color(0.03, 0.035, 0.06), horizon: new Color(0.3, 0.2, 0.12), ground: new Color(0.03, 0.04, 0.08) },
  fill: new Color(0.32, 0.32, 0.38),
  curved: false,
};

const FAR = 900;
/** Segundos da volta da nave. */
const LAP = 17;
/** Para quem pediu menos movimento ela fica parada neste instante da volta: acima do capacete, em céu livre. */
const STILL = 8;
/** Espera até o primeiro mundo acender, e entre um e outro. */
const WAIT = 0.7;
const STEP = 0.32;
/** Um pouco de luz de frente, para se ver o rosto de cada mundo mesmo com o Sol atrás dele. */
const FRONT = new Vector3(0, 0.05, 0.55);

const at = new Vector3();
const way = new Vector3();
const turn = new Euler();

/** A vitória: a câmera recua, a Violet aparece no meio de tudo, e os nove mundos acendem na ordem em que foram visitados. */
export class Victory implements Scene {
  readonly root = new Group();
  private readonly assets = new Assets('cenas', true);
  private readonly violet = new Violet(this.assets);
  private readonly framing: Framing;
  private readonly ship: Flyby;
  /** Na ordem da viagem. `light` é a luz de agora, e `full`, a luz inteira. */
  private readonly planets: { readonly planet: Planet; readonly light: Color; readonly full: Color }[] = [];
  private readonly sun = new Sun();
  private readonly meteors = new Meteors();
  private stars?: Stars;
  private row = WIDE;
  private width = 0;
  private height = 0;
  private time = 0;

  constructor(private readonly kit: Kit) {
    this.framing = new Framing(kit, this.root, 1.5);
    this.ship = new Flyby(kit.ship, kit.stage.camera);
    this.root.rotation.y = Math.atan2(SUN_DIR.x, SUN_DIR.z) - Math.atan2(LIGHT.x, LIGHT.z);
  }

  async load(): Promise<void> {
    const { kit, assets } = this;
    const map = (file: string) => kit.upload(assets.texture(file, { color: true }));
    const [small, near, saturn, uranus] = await Promise.all([map('sistema.webp'), map('netuno-leve.webp'), map('saturno-aneis.webp'), map('urano-aneis.webp'), this.violet.load(kit)]);
    WORLDS.forEach(({ id }, i) => {
      const ring = { saturno: saturn, urano: uranus }[id as string];
      // Duas colunas por quatro linhas, na ordem da viagem. O par está em scripts/cenas.py.
      const cell = new Vector4((i % 2) * 0.5 + 0.25, Math.floor(i / 2) * 0.25, 0.5, 0.25);
      const planet = new Planet(skinOf(id, id === 'netuno' ? near : small, { cell: id === 'netuno' ? undefined : cell, ring }));
      planet.turn.setFromEuler(axis(id, 0, turn));
      planet.renderOrder = -8;
      const light = (planet.material as ShaderMaterial).uniforms.uLight.value as Color;
      this.planets.push({ planet, light, full: light.clone() });
    });
    this.stars = new Stars(field(rng(9), [450, 620, 800][kit.tier]));
    this.stars.renderOrder = -10;
    const sky = new Backdrop(new Color(0.0045, 0.005, 0.009), new Color(0.05, 0.036, 0.026), at.set(0.52, 0.27, -1), new Color(0.005, 0.0075, 0.016));
    this.root.add(sky, this.stars, this.sun, ...this.planets.map((p) => p.planet), this.meteors, this.violet);
  }

  enter(): void {
    this.kit.stage.setLook(LOOK);
    this.kit.ship.setLook(LOOK);
    this.time = this.width = 0;
    this.violet.play();
  }

  update(_: State, dt: number): void {
    const { kit, framing } = this;
    const { width, height, pixelRatio } = kit.stage;
    const aspect = width / height;
    const t = (this.time += dt);
    if (width !== this.width || height !== this.height) {
      const first = !this.width;
      this.width = width;
      this.height = height;
      this.row = aspect > 1 ? WIDE : TALL;
      this.stars!.fit(width, height, pixelRatio);
      this.meteors.fit(width, height, this.row);
      // Começa perto dela, e recua até caber o Sistema Solar inteiro.
      if (first) framing.to({ ...this.row.violet, x: 0.5, y: 0.54, size: 1.25 }, true);
      framing.to(this.row.violet);
    }
    framing.update(dt);
    this.violet.face(framing.eye, dt, kit.calm);
    this.stars!.set(kit.calm ? 0 : t);
    this.meteors.set(kit.calm ? -1 : t);

    const { sun, at: places } = this.row;
    // Quem está perto anda mais na tela quando a câmera recua.
    const back = kit.calm ? 0 : Math.exp(-t / 1.9);
    this.sun.set(toward(sun[0], sun[1], aspect, at).multiplyScalar(FAR), FAR, t, framing);
    for (let i = 0; i < this.planets.length; i++) {
      const { planet, light, full } = this.planets[i];
      const [left, y, r] = places[WORLDS[i].id];
      const x = left + r / aspect;
      const near = 1 + back * Math.min(0.9, r * 9);
      toward(sun[0] + (x - sun[0]) * near, sun[1] + (y - sun[1]) * near, aspect, planet.place).multiplyScalar(FAR);
      planet.radius = r * near * 2 * T * FAR;
      // O lado aceso olha para o Sol.
      planet.sun.copy(at).sub(planet.place).normalize().add(FRONT);
      planet.aim(framing.from);
      const lit = MathUtils.clamp((t - WAIT - STEP * i) / 0.7, 0, 1);
      // Acende um pouco acima do normal e assenta.
      light.copy(full).multiplyScalar(0.07 + 0.93 * MathUtils.smoothstep(lit, 0, 1) + 0.9 * lit * (1 - lit));
    }
    this.fly(kit.calm ? STILL : t, aspect, dt);
  }

  leave(): void {
    this.violet.pause();
    this.ship.leave();
  }

  dispose(): void {
    this.violet.dispose();
    this.assets.dispose();
    release(this.root);
  }

  /** Dá a volta na Violet: sai de trás dela pela esquerda, passa perto por cima do capacete, rumo ao Sol, e volta longe. */
  private fly(t: number, aspect: number, dt: number): void {
    const [x, y, far, wide, high] = this.row.lap;
    const a = 1.35 * Math.PI - (t / LAP) * 2 * Math.PI;
    const deep = far * 0.3;
    toward(x, y, aspect, at).multiplyScalar(far).add(way.set(Math.cos(a) * wide, Math.sin(a) * high, Math.sin(a) * deep));
    way.set(Math.sin(a) * wide, -Math.cos(a) * high, -Math.cos(a) * deep);
    // Um giro completo por volta, ao passar por perto: é a comemoração dela.
    const roll = this.kit.calm ? 0 : MathUtils.smoothstep(Math.sin(a), 0.55, 1) * (Math.cos(a) > 0 ? 1 : -1);
    this.ship.fly(at, way, Math.PI * roll - 0.5, this.root.quaternion, dt);
  }
}

/** O Sol de muito longe: um ponto que a câmera não aguenta olhar. */
class Sun extends Mesh<PlaneGeometry, ShaderMaterial> {
  constructor() {
    super(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        blending: AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        uniforms: { uTime: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec2 vAt;
          void main() {
            vAt = position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_Position.z = 0.0;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          varying vec2 vAt;
          void main() {
            float d = length(vAt);
            float a = atan(vAt.y, vAt.x);
            // Raios que respiram devagar, como os de uma lente.
            float rays = pow(abs(sin(a * 3.0 + 0.4)), 40.0) + 0.5 * pow(abs(sin(a * 7.0 + 1.1 + 0.05 * sin(uTime * 0.3))), 24.0);
            float glow = 0.0011 / (d * d + 0.0006) + 0.02 / (d + 0.06) + rays * 0.012 / (d + 0.02) * smoothstep(0.5, 0.0, d);
            glow *= smoothstep(1.0, 0.25, d) * (1.0 + 0.04 * sin(uTime * 0.7));
            vec3 color = mix(vec3(1.0, 0.56, 0.24), vec3(1.0, 0.94, 0.82), smoothstep(0.1, 1.2, glow)) * glow;
            gl_FragColor = vec4(color, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.renderOrder = -9;
    this.frustumCulled = false;
  }

  set(place: Vector3, far: number, time: number, { eye }: Framing): void {
    this.position.copy(place);
    this.quaternion.copy(eye);
    this.scale.setScalar(0.62 * 2 * T * far);
    this.material.uniforms.uTime.value = time;
  }
}

/** Meteoros: um risco de cada vez, aqui e ali. Quem conta o tempo de cada um é o shader. */
class Meteors extends Mesh<InstancedBufferGeometry, ShaderMaterial> {
  constructor() {
    const random = rng(4);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    // Começo no pedaço de céu deles, hora em que passa e tamanho.
    const data = Array.from({ length: 9 }, (_, i) => [random(), random(), (i + 0.7 * random()) / 9, 0.6 + 0.6 * random()]);
    geometry.setAttribute('aPass', new InstancedBufferAttribute(new Float32Array(data.flat()), 4));
    super(
      geometry,
      new ShaderMaterial({
        blending: AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        uniforms: { uTime: { value: -1 }, uView: { value: new Vector2() }, uSky: { value: new Vector4() } },
        vertexShader: /* glsl */ `
          attribute vec4 aPass;
          uniform float uTime;
          uniform vec2 uView;
          uniform vec4 uSky;
          varying vec3 vAt;
          varying float vForce;
          void main() {
            // Um a cada dois segundos e pouco; cada um dura pouco mais de meio.
            float life = (fract(uTime / 21.0 - aPass.z) * 21.0) / 0.75;
            vec2 way = normalize(vec2(-0.82, 0.5 + 0.12 * sin(aPass.z * 40.0)));
            float size = uView.y * 0.42 * aPass.w;
            vec2 head = (uSky.xy + aPass.xy * uSky.zw) * uView + way * size * life;
            float tail = size * 0.5 * smoothstep(0.0, 0.5, life) + 1.0;
            // Em pontos: quanto para trás da cabeça, quanto para o lado, e o comprimento da cauda.
            vAt = vec3(mix(-4.0, tail, position.x), position.y * 4.0, tail);
            vec2 p = head - way * vAt.x + vec2(-way.y, way.x) * vAt.y;
            vForce = uTime < 0.0 ? 0.0 : smoothstep(0.0, 0.15, life) * smoothstep(1.0, 0.55, life);
            gl_Position = vec4(p / uView * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
            if (vForce <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vAt;
          varying float vForce;
          void main() {
            // A cabeça é um ponto de luz; atrás dela o risco afina, esfria e some.
            float left = 1.0 - clamp(vAt.x / vAt.z, 0.0, 1.0);
            float off = vAt.y * vAt.y + min(vAt.x, 0.0) * min(vAt.x, 0.0);
            float body = left * left * left * exp(-off / (0.25 + 1.1 * left));
            gl_FragColor = vec4(mix(vec3(0.42, 0.68, 1.0), vec3(1.0, 0.97, 0.9), left * left) * body * vForce * 1.3, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.renderOrder = -9;
    this.frustumCulled = false;
  }

  fit(width: number, height: number, { sky }: Row): void {
    const u = this.material.uniforms;
    u.uView.value.set(width, height);
    u.uSky.value.fromArray(sky);
  }

  /** Tempo negativo: nenhum. */
  set(time: number): void {
    this.material.uniforms.uTime.value = time;
  }
}
