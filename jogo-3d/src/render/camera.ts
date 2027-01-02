import { MathUtils, type PerspectiveCamera } from 'three';
import { CFG } from '../config';
import type { Gate } from '../sim/gates';
import type { Frame } from './types';

const { clamp, damp, degToRad, lerp, smoothstep } = MathUtils;

/** Câmera atrás da nave. Fica perto da altura dela para o alinhamento com o vão ser legível. */
export class CameraRig {
  private y = 0;
  private trauma = 0;
  private kick = 0;
  private baseFov = 50;
  private distance = 10;
  private pitch = 0;
  /** Depois da batida: posição da câmera, que freia, e quanto ela já virou para a nave caída. */
  private z = 0;
  private look = 0;
  /** 1 no menu, 0 em jogo: afasta e sobe um pouco a câmera para apresentar a nave. */
  private intro = 1;
  /** Desliga balanço, tremor e mudança de campo de visão. */
  calm = false;

  constructor(private readonly camera: PerspectiveCamera) {
    this.snap(CFG.ship.startY, 1);
  }

  snap(shipY: number, intro: number): void {
    this.y = shipY + CFG.camera.height;
    this.trauma = this.kick = 0;
    this.intro = intro;
  }

  frame(aspect: number): void {
    const t = clamp((aspect - 0.5) / 1.1, 0, 1);
    const [fovTall, fovWide] = CFG.camera.fov;
    this.baseFov = lerp(fovTall, fovWide, t);
    this.distance = lerp(CFG.camera.distance[0], CFG.camera.distance[1], t);
    // Em pé sobra chão embaixo: a câmera olha um pouco mais para cima.
    this.pitch = lerp(CFG.camera.pitch[0], CFG.camera.pitch[1], t);
    this.camera.fov = this.baseFov;
  }

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(f: Frame, realDt: number): void {
    const c = CFG.camera;
    const next = f.gates.find((g) => !g.passed);
    const aim = next ? next.y : f.ship.y;
    if (f.phase !== 'dead') {
      const want = c.followShip * f.ship.y + (1 - c.followShip) * aim + c.height;
      this.y = damp(this.y, want, c.damp, f.dt);
      this.y = clamp(this.y, f.ship.y + c.height - c.maxLag, f.ship.y + c.height + c.maxLag);
    }
    if (f.phase === 'dead') {
      // Começa de onde a câmera estava de verdade, já desviada da rocha.
      if (!this.look) this.y = this.camera.position.y;
      this.z = damp(this.z, f.ship.z, 3, realDt);
      this.y = damp(this.y, Math.min(this.y, f.ship.y + 2.4), 3.5, realDt);
      this.look = damp(this.look, 1, 4, realDt);
    } else {
      this.z = f.ship.z;
      this.look = 0;
    }
    this.intro = damp(this.intro, f.phase === 'ready' ? 1 : 0, 3.2, f.dt);

    const z = this.z + this.distance + this.intro * 1.2;
    const y = Math.max(1.2, this.y + this.intro * 0.5);
    this.camera.position.set(0, this.look ? y : clearOfRock(y, z, f.gates), z);
    const down = Math.atan2(f.ship.y + (this.camera.aspect < 1 ? 1.6 : 1) - y, z - f.ship.z);

    this.trauma = Math.max(0, this.trauma - realDt * 1.4);
    this.kick = damp(this.kick, f.thrust ? 1 : 0, f.thrust ? 9 : 5, realDt);
    const live = this.calm ? 0 : 1;
    const s = live * this.trauma ** 2 * degToRad(1.6);
    const t = f.time * 15;
    // Balanço lento de quem segura a câmera e o tremor fino do motor: menos de um décimo de grau, para não atrapalhar a mira.
    const sway = (k: number) => live * degToRad(0.07 * wobble(f.time * 1.9, k) + 0.018 * this.kick * wobble(f.time * 62, k));
    // Presa no vão que passou, a câmera vira os olhos para a nave não sair da tela: por cima, numa subida longa, ou por
    // baixo, numa queda.
    const tilt = (y: number, share: number) => Math.atan2(f.ship.y + y - this.camera.position.y, this.distance) + Math.atan(share * Math.tan(degToRad(this.camera.fov / 2)));
    const gaze = clamp(degToRad(this.pitch), tilt(1.2, -0.6), tilt(-0.6, 0.85));
    this.camera.rotation.set(
      lerp(gaze, down, this.look) + s * wobble(t, 1) + sway(4),
      s * wobble(t, 2) + sway(5),
      s * 1.6 * wobble(t, 3) + sway(6),
    );
    const fov = this.baseFov + (this.calm ? 0 : this.kick * 0.9 + clamp((f.speed - 20) / 11, 0, 1) * 3);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}

/** A câmera também passa pelo vão: desvia da rocha antes de encostar nela. */
function clearOfRock(y: number, z: number, gates: readonly Gate[]): number {
  for (const g of gates) {
    const d = Math.abs(-g.z - z);
    // Depois de passar, solta a câmera mais cedo: ela precisa alcançar a nave.
    const far = -g.z > z ? 12 : 24;
    if (d > far) continue;
    const w = 1 - smoothstep(d, 3, far);
    return lerp(y, clamp(y, g.y - g.gap / 2 + 0.9, g.y + g.gap / 2 - 0.9), w);
  }
  return y;
}

const wobble = (t: number, k: number) => Math.sin(t * (1 + k * 0.13) + k * 7) * 0.6 + Math.sin(t * 2.3 + k * 3) * 0.4;
