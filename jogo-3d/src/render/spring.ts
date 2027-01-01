/** Mola amortecida, estável com qualquer duração de quadro. */
export class Spring {
  x = 0;
  v = 0;
  /** `speed` em rad/s; `damping` abaixo de 1 passa do ponto e volta. */
  constructor(private readonly speed: number, private readonly damping: number) {}
  to(target: number, dt: number): number {
    const k = this.speed * this.speed * dt;
    this.v = (this.v + k * (target - this.x)) / (1 + 2 * this.damping * this.speed * dt + k * dt);
    return (this.x += this.v * dt);
  }
  set(x: number): void {
    this.x = x;
    this.v = 0;
  }
}
