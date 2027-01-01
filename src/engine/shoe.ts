import type { Card } from './cards.ts';
import { Rng } from './rng.ts';

export const DECKS = 6;
export const SHOE_SIZE = DECKS * 52;
export const PENETRATION = 0.75;
export const CUT_AT = Math.round(SHOE_SIZE * PENETRATION);

/** A six-deck shoe. Its whole order is fixed by the seed; `pos` is the next card. */
export class Shoe {
  readonly seed: number;
  readonly order: Uint8Array;
  pos = 1; // the first card is burned

  constructor(seed: number) {
    this.seed = seed;
    this.order = new Uint8Array(SHOE_SIZE);
    for (let i = 0; i < SHOE_SIZE; i++) this.order[i] = i % 52;
    new Rng(seed, 0x51).shuffle(this.order);
  }

  get needsShuffle(): boolean {
    return this.pos >= CUT_AT;
  }

  get remaining(): number {
    return Math.max(0, SHOE_SIZE - this.pos);
  }
}

/** The cards available to a single round, starting from a fixed point in a shoe. */
export class Draw {
  private readonly order: Uint8Array;
  private readonly start: number;
  private readonly seed: number;
  private overflow: Uint8Array | null = null;
  pos: number;

  constructor(shoe: { order: Uint8Array; seed: number }, start: number) {
    this.order = shoe.order;
    this.seed = shoe.seed;
    this.start = start;
    this.pos = start;
  }

  next(): Card {
    const i = this.pos++;
    if (i < this.order.length) return this.order[i]!;
    // Practically unreachable at 75% penetration. As in a casino, the discards
    // are shuffled and play goes on; the order still depends only on the seed.
    this.overflow ??= new Rng(this.seed, 0x0f, this.start).shuffle(this.order.slice(0, this.start));
    return this.overflow[(i - this.order.length) % this.overflow.length]!;
  }
}
