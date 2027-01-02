import { breath } from '../../pace';
import type { Job } from './jobs';

interface Caller {
  done(value: never): void;
  fail(reason: Error): void;
}

/** O ajudante não veio: o arquivo dele não chegou ou o navegador não deixa. */
class Absent extends Error {}

let worker: Worker | undefined;
let count = 0;
const callers = new Map<number, Caller>();

/** Entrega um trabalho pesado a quem está fora do fio principal. Se ninguém vier, ele é feito aqui: com alguma travada, mas o jogo abre. */
async function ask<T>(job: Job): Promise<T> {
  try {
    return await send<T>(job);
  } catch (reason) {
    if (!(reason instanceof Absent)) throw reason;
    return (await (await import('./jobs')).work(job)) as T;
  }
}

function send<T>(job: Job): Promise<T> {
  try {
    worker ??= hire();
  } catch {
    throw new Absent();
  }
  return new Promise<T>((done, fail) => {
    callers.set(++count, { done, fail });
    worker!.postMessage({ id: count, job });
  });
}

function hire(): Worker {
  const helper = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  helper.onmessage = ({ data: { id, value, error } }) => {
    const caller = callers.get(id);
    callers.delete(id);
    if (error) caller?.fail(new Error(error));
    else caller?.done(value as never);
  };
  // O próximo pedido tenta com outro.
  helper.onerror = () => {
    helper.terminate();
    worker = undefined;
    for (const { fail } of callers.values()) fail(new Absent());
    callers.clear();
  };
  return helper;
}

/** Baixa e abre uma imagem. `picture` não vem se ela tem transparência: aí quem abre é a página. */
export const openImage = (file: string) => ask<{ file: Blob; picture?: ImageBitmap }>({ image: new URL(file, document.baseURI).href });

/** O relevo de um mundo, com `n` pontos de lado. Quem o recebe vai montar o chão: a resposta espera a vez. */
export async function reliefOf<T>(relief: Extract<Job, { relief: unknown }>['relief'], n: number): Promise<T> {
  const field = await ask<T>({ relief, n });
  await breath();
  return field;
}
