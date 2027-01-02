import { Data3DTexture, LinearFilter, RedFormat, RepeatWrapping } from 'three';
import type { Tier } from '../../render/types';
import { breath } from '../../pace';
import type { Assets } from '../kit/assets';

/** A caixa de cada volume, em metros a partir do meio do vão, e o lado de um ponto dele. Os mesmos números de scripts/jupiter-portal.py. */
export const LO = [-18, -12.96, -3];
export const HI = [18, 14.4, 7.08];
const CELL: Record<Tier, number> = { 0: 0.36, 1: 0.24, 2: 0.18 };
/** Fatias por linha na folha de um volume. */
const COLS = 7;
/** Como a folha guarda a distância até a nuvem: o valor na superfície e em quantos metros ele se aproxima do branco. E a claridade: o máximo e a curva. */
export const [ZERO, SPAN, BRIGHT, CURVE] = [0.25, 1.6, 3.4, 2.4];
/** Lado, em pontos, do ladrilho de bolotas, e quantas fatias dele cabem numa linha da folha. */
const [BUMPS, BUMPS_ROW] = [64, 8];
/** Quantos volumes há, um atrás do outro na textura. */
export const SHAPES = 4;
export const slices = (tier: Tier) => size(tier)[2];
export const size = (tier: Tier) => LO.map((lo, i) => Math.round((HI[i] - lo) / CELL[tier]));

/** Os pontos de uma folha cinza, quatro números cada um. */
async function pixels(assets: Assets, file: string): Promise<ImageData> {
  const map = await assets.texture(file, { gray: true });
  const image = map.image as ImageBitmap;
  // Só interessa o que está nela: não vai para a placa de vídeo.
  assets.textures.delete(map);
  const { width, height } = image;
  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0);
  image.close();
  return pen.getImageData(0, 0, width, height);
}

/** Passa a folha da torre `k`, de `width` pontos de largura e quatro números por ponto, para o lugar dela no volume. */
export function unfold(from: ArrayLike<number>, width: number, tier: Tier, k: number, data: Uint8Array): void {
  const [nx, ny, nz] = size(tier);
  const rows = Math.ceil(nz / COLS);
  for (let c = 0; c < 3; c++)
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++) {
        // Na folha a primeira linha é o alto.
        let at = (((c * rows + Math.floor(z / COLS)) * ny + ny - 1 - y) * width + (z % COLS) * nx) * 4;
        let to = (((k * nz + z) * ny + y) * nx) * 4 + c;
        for (let x = 0; x < nx; x++, at += 4, to += 4) data[to] = from[at];
      }
}

/** Lugar para os quatro volumes: em cada ponto, a distância até a nuvem, a claridade e a da torre espelhada, com o sol do outro lado. */
export const blank = (tier: Tier) => new Uint8Array(size(tier).reduce((n, side) => n * side, SHAPES * 4));

/** Altura, acima do meio do vão, até onde há nuvem em todo o caminho da nave. */
export function crest(data: Uint8Array, tier: Tier, k: number): number {
  const [nx, ny, nz] = size(tier);
  const cloud = (x: number, y: number) => Array.from({ length: nz }, (_, z) => data[(((k * nz + z) * ny + y) * nx + x) * 4]).some((v) => v < ZERO * 255);
  const column = (x: number) => Math.floor((x - LO[0]) / CELL[tier]);
  let top = ny;
  for (let x = column(-2); x <= column(2); x++) while (top > 0 && !cloud(x, top - 1)) top--;
  return LO[1] + top * CELL[tier];
}

export async function openVolumes(assets: Assets, tier: Tier): Promise<{ map: Data3DTexture; tops: number[] }> {
  const data = blank(tier);
  const sheets = await Promise.all(Array.from({ length: SHAPES }, (_, k) => pixels(assets, `torre-${k}-${tier}.webp`)));
  const tops: number[] = [];
  for (const [k, { data: from, width }] of sheets.entries()) {
    await breath();
    unfold(from, width, tier, k, data);
    await breath();
    tops.push(crest(data, tier, k));
  }
  const [nx, ny, nz] = size(tier);
  return { map: keep(assets, new Data3DTexture(data, nx, ny, nz * SHAPES)), tops };
}

/** O ladrilho de bolotas miúdas. */
export async function openBumps(assets: Assets): Promise<Data3DTexture> {
  const { data: from, width } = await pixels(assets, 'torre-miudo.webp');
  const data = new Uint8Array(BUMPS ** 3);
  for (let i = 0; i < data.length; i++) {
    const [x, y, z] = [i % BUMPS, Math.floor(i / BUMPS) % BUMPS, Math.floor(i / BUMPS ** 2)];
    data[i] = from[((Math.floor(z / BUMPS_ROW) * BUMPS + y) * width + (z % BUMPS_ROW) * BUMPS + x) * 4];
  }
  const map = new Data3DTexture(data, BUMPS, BUMPS, BUMPS);
  map.format = RedFormat;
  map.wrapS = map.wrapT = map.wrapR = RepeatWrapping;
  return keep(assets, map);
}

function keep(assets: Assets, map: Data3DTexture): Data3DTexture {
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return assets.keep(map);
}
