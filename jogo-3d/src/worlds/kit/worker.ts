/** Roda fora do fio principal: baixa e abre as imagens e calcula os relevos. Quem pede é `away.ts`. */
import { relief as lua } from '../lua/heightfield';
import { relief as marte } from '../marte/relief';
import { relief as mercurio } from '../mercurio/heightfield';
import { makeRelief as terra } from '../terra/relief';
import { relief as venus } from '../venus/relief';

const RELIEFS = { lua, marte, mercurio, terra, venus };

export type Job = { image: string } | { relief: keyof typeof RELIEFS; n: number };

const post = postMessage as (message: unknown, options?: StructuredSerializeOptions) => void;

addEventListener('message', async ({ data: { id, job } }: MessageEvent<{ id: number; job: Job }>) => {
  try {
    if ('image' in job) {
      const value = await open(job.image);
      return post({ id, value }, { transfer: value.picture ? [value.picture] : [] });
    }
    const value = RELIEFS[job.relief](job.n);
    post({ id, value }, { transfer: Object.values(value).filter(ArrayBuffer.isView).map((v) => v.buffer as ArrayBuffer) });
  } catch (error) {
    post({ id, error: String(error) });
  }
});

/** O arquivo e a imagem já aberta, pronta para a placa de vídeo. Com transparência ela vem fechada. */
async function open(address: string): Promise<{ file: Blob; picture?: ImageBitmap }> {
  const answer = await fetch(address);
  if (!answer.ok) throw new Error(`${answer.status} ${address}`);
  const file = await answer.blob();
  if (transparent(new Uint8Array(await file.slice(0, 32).arrayBuffer()))) return { file };
  return { file, picture: await createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) };
}

/** Se um WebP tem transparência. O Safari guarda a imagem aberta já multiplicada por ela, e a cor do que é quase transparente se perde. */
export function transparent(head: Uint8Array): boolean {
  const kind = String.fromCharCode(...head.subarray(12, 16));
  return (kind === 'VP8X' && !!(head[20] & 16)) || (kind === 'VP8L' && !!(head[24] & 16));
}
