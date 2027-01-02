/**
 * Chiado puro, a matéria do motor, do vento e dos sopros. Diferente em cada lado, para envolver quem ouve, e
 * longo o bastante para a volta não aparecer.
 */
export function noise(ctx: BaseAudioContext): AudioBuffer {
  const out = ctx.createBuffer(2, ctx.sampleRate * 4, ctx.sampleRate);
  for (const side of [0, 1]) {
    const data = out.getChannelData(side);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return out;
}

/** Lascas: grãos curtos, um a cada 14 ms mais ou menos, por cima de um sopro. */
export function chips(ctx: BaseAudioContext): AudioBuffer {
  const out = ctx.createBuffer(1, ctx.sampleRate * 0.35, ctx.sampleRate);
  const data = out.getChannelData(0);
  let grain = 0;
  let next = 0;
  for (let i = 0; i < data.length; i++) {
    if (i >= next) {
      grain = 0.4 + Math.random() * 0.6;
      next += ((0.3 + Math.random() * 1.4) * ctx.sampleRate) / 70;
    }
    grain *= 0.9965;
    const t = i / data.length;
    data[i] = (Math.random() * 2 - 1) * (0.25 + grain) * Math.min(1, t * 12) * (1 - t) ** 2;
  }
  return out;
}

/** Eco de uma sala pequena: um chiado macio que some em 0,3 s, diferente em cada lado. Mais longo, pesaria no celular. */
export function room(ctx: BaseAudioContext): AudioBuffer {
  const out = ctx.createBuffer(2, ctx.sampleRate * 0.3, ctx.sampleRate);
  for (const side of [0, 1]) {
    const data = out.getChannelData(side);
    let soft = 0;
    for (let i = 0; i < data.length; i++) {
      soft += 0.35 * (Math.random() * 2 - 1 - soft);
      data[i] = soft * (1 - i / data.length) ** 2;
    }
  }
  return out;
}

/** Estica o trecho forte de um som: pedaços sorteados dele, um por cima do outro, dando a volta no fim. */
export function endless(from: AudioBuffer, start: number, end: number): AudioBuffer {
  const rate = from.sampleRate;
  const out = new AudioBuffer({ length: rate * 3, sampleRate: rate });
  const [source, data] = [from.getChannelData(0), out.getChannelData(0)];
  const piece = Math.floor(0.15 * rate);
  const room = (end - start) * rate - piece;
  // Meia sobreposição e janela de seno: a força do ronco fica constante.
  const count = Math.round(data.length / (piece / 2));
  for (let n = 0; n < count; n++) {
    const at = Math.floor(start * rate + Math.random() * room);
    const to = Math.floor((n * data.length) / count);
    for (let i = 0; i < piece; i++) data[(to + i) % data.length] += source[at + i] * Math.sin((Math.PI * i) / piece);
  }
  return out;
}

/** Segundos até o som começar de verdade: alguns navegadores deixam um silêncio na frente do MP3. */
export function onset(buffer: AudioBuffer): number {
  const first = buffer.getChannelData(0).findIndex((v) => Math.abs(v) > 0.01);
  return Math.max(0, first / buffer.sampleRate - 0.002);
}
