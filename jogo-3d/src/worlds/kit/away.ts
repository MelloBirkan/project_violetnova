import { breath } from '../../pace';
import type { Job } from './worker';

interface Caller {
  done(value: never): void;
  fail(reason: Error): void;
}

let worker: Worker | undefined;
let count = 0;
const callers = new Map<number, Caller>();

/** Entrega um trabalho pesado a quem está fora do fio principal. */
function ask<T>(job: Job): Promise<T> {
  worker ??= hire();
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
  // Nem o arquivo dele chegou: quem pediu fica sabendo, e o próximo pedido tenta com outro.
  helper.onerror = () => {
    helper.terminate();
    worker = undefined;
    for (const { fail } of callers.values()) fail(new Error('o ajudante não chegou'));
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
