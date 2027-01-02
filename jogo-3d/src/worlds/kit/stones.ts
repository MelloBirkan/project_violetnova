/** Uma pedra solta, em metros. */
export interface Rock {
  x: number;
  z: number;
  /** Raio. */
  r: number;
}

/** Pedras até este raio só aparecem perto; as maiores, até o horizonte. */
export const SMALL = 0.65;
