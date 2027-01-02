/** O fio de fora do principal, onde `jobs.ts` roda. */
import { work, type Job } from './jobs';

const post = postMessage as (message: unknown, options?: StructuredSerializeOptions) => void;

addEventListener('message', async ({ data: { id, job } }: MessageEvent<{ id: number; job: Job }>) => {
  try {
    const value = await work(job);
    // O que pesa muda de mãos em vez de ser copiado.
    const heavy: Transferable[] = [];
    for (const v of Object.values(value)) if (v instanceof ImageBitmap) heavy.push(v); else if (ArrayBuffer.isView(v)) heavy.push(v.buffer as ArrayBuffer);
    post({ id, value }, { transfer: heavy });
  } catch (error) {
    post({ id, error: String(error) });
  }
});
