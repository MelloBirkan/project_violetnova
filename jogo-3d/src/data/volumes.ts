/** Os volumes que a pausa deixa regular, na ordem em que aparecem. */
export const CHANNELS = { musica: 'Música', efeitos: 'Efeitos', vozes: 'Vozes' } as const;
export type Channel = keyof typeof CHANNELS;

/** Cada volume, de 0 a 1. */
export type Volumes = Readonly<Record<Channel, number>>;

/** Onde todos começam: o som como o jogo foi mixado. Acima disso ainda dá para subir um pouco. */
export const NORMAL = 0.8;
