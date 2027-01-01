/** Minimal animation clock: promise-based tweens sharing one speed control. */

export type Ease = (t: number) => number;
export const ease = {
  linear: (t: number) => t,
  out: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  /** Arrives with weight: a touch of overshoot, then still. */
  settle: (t: number) => 1 + 1.9 * (t - 1) ** 3 + 0.9 * (t - 1) ** 2,
} satisfies Record<string, Ease>;

interface Tween {
  delay: number;
  time: number;
  duration: number;
  step: (k: number) => void;
  curve: Ease;
  done: () => void;
  real: boolean;
}

export class Clock {
  /** Multiplies the speed of game animation. */
  speed = 1;
  /** While set, everything completes immediately. */
  instant = false;
  private readonly tweens = new Set<Tween>();

  get busy(): boolean {
    return this.tweens.size > 0;
  }

  /** Durations are in seconds. `real` tweens ignore the speed setting. */
  tween(duration: number, step: (k: number) => void, o: { curve?: Ease; delay?: number; real?: boolean } = {}): Promise<void> {
    const curve = o.curve ?? ease.out;
    if (this.instant || duration <= 0) {
      step(1);
      return Promise.resolve();
    }
    return new Promise((done) => {
      this.tweens.add({ delay: o.delay ?? 0, time: 0, duration, step, curve, done, real: o.real ?? false });
    });
  }

  wait(seconds: number): Promise<void> {
    return this.tween(seconds, () => {});
  }

  update(dt: number): void {
    for (const t of [...this.tweens]) {
      t.time += dt * (t.real ? 1 : this.speed);
      if (t.time < t.delay) continue;
      const k = Math.min(1, (t.time - t.delay) / t.duration);
      t.step(t.curve(k));
      if (k >= 1) {
        this.tweens.delete(t);
        t.done();
      }
    }
  }

  /** Jumps every running animation to its end. */
  finish(): void {
    for (const t of [...this.tweens]) {
      this.tweens.delete(t);
      t.step(t.curve(1));
      t.done();
    }
  }
}
