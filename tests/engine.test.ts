import { describe, expect, it } from 'vitest';
import { card, handTotal, isBlackjack } from '../src/engine/cards.ts';
import { Rng } from '../src/engine/rng.ts';
import { CUT_AT, Draw, SHOE_SIZE, Shoe } from '../src/engine/shoe.ts';
import { Round, type RoundEvent, type SeatInit } from '../src/engine/round.ts';

const A = 1;
/** A shoe stacked with the given ranks, then twos. */
function stacked(...ranks: number[]) {
  const order = new Uint8Array(SHOE_SIZE).fill(card(2));
  ranks.forEach((r, i) => (order[i] = card(r, i % 4)));
  return new Draw({ order, seed: 1 }, 0);
}
/** Heads-up deal order: you, dealer up, you, dealer hole, then draws. */
function solo(ranks: number[], funds = 1000, bet = 10, events?: RoundEvent[]) {
  return new Round({
    draw: stacked(...ranks),
    seats: [{ seat: 4, bet, rate: null, funds }],
    ...(events && { emit: (e: RoundEvent) => events.push(e) }),
  });
}

describe('totals', () => {
  it('counts aces as 11 only while that fits', () => {
    expect(handTotal([card(A), card(6)])).toEqual({ total: 17, soft: true });
    expect(handTotal([card(A), card(6), card(13)])).toEqual({ total: 17, soft: false });
    expect(handTotal([card(A), card(A), card(9)])).toEqual({ total: 21, soft: true });
    expect(isBlackjack([card(A), card(5), card(5)])).toBe(false);
  });
});

describe('shoe', () => {
  it('holds six full decks and shuffles at three quarters', () => {
    const counts = new Array(52).fill(0);
    for (const c of new Shoe(7).order) counts[c]++;
    expect(counts.every((n) => n === 6)).toBe(true);
    expect(CUT_AT / SHOE_SIZE).toBeCloseTo(0.75, 2);
  });

  it('puts every card in every position equally often', () => {
    const n = 26_000;
    const seen = Array.from({ length: 52 }, () => new Array(52).fill(0));
    for (let s = 0; s < n; s++) {
      const deck = new Rng(s).shuffle(Array.from({ length: 52 }, (_, i) => i));
      deck.forEach((c, pos) => seen[pos]![c]++);
    }
    const expected = n / 52;
    let chi = 0;
    for (const row of seen) for (const k of row) chi += (k - expected) ** 2 / expected;
    // 51 * 51 degrees of freedom: mean 2601, standard deviation 72.
    expect(Math.abs(chi - 2601)).toBeLessThan(4.5 * 72);
  });
});

describe('payouts', () => {
  it('pays blackjack 3:2, to the half dollar', () => {
    const r = solo([A, 9, 13, 8], 1000, 5);
    expect(r.run()).toBe('done');
    expect(r.results[0]).toMatchObject({ outcome: 'blackjack', net: 7.5 });
    expect(r.dealer).toHaveLength(2);
  });

  it('pushes blackjack against blackjack', () => {
    const r = solo([A, 13, 13, A]);
    expect(r.run()).toBe('done');
    expect(r.results[0]).toMatchObject({ outcome: 'push', net: 0 });
  });

  it('ends at once when the dealer peeks a blackjack under a ten', () => {
    const r = solo([10, 10, 9, A]);
    expect(r.run()).toBe('done');
    expect(r.results[0]).toMatchObject({ outcome: 'lose', net: -10 });
  });

  it('beats a three-card 21 with a dealer blackjack being impossible after the peek', () => {
    const r = solo([10, 10, 5, 9, 6]);
    r.run();
    expect(r.act('hit')).toBe('done'); // 21 stands by itself
    expect(r.results[0]).toMatchObject({ outcome: 'win', net: 10 });
  });
});

describe('dealer', () => {
  it('stands on soft 17', () => {
    const r = solo([10, 6, 8, A, 10]);
    r.run();
    r.act('stand');
    expect(r.dealer).toHaveLength(2);
    expect(r.results[0]!.outcome).toBe('win');
  });

  it('hits 16 and does not draw once every hand is settled', () => {
    const hit = solo([10, 10, 8, 6, 10]);
    hit.run();
    hit.act('stand');
    expect(hit.dealer).toHaveLength(3);
    const bust = solo([10, 10, 6, 6, 10, 5]);
    bust.run();
    bust.act('hit');
    expect(bust.dealer).toHaveLength(2);
    expect(bust.results[0]).toMatchObject({ outcome: 'bust', net: -10 });
  });
});

describe('insurance', () => {
  it('pays 2:1 when the dealer has blackjack, so the round breaks even', () => {
    const r = solo([10, A, 9, 13]);
    expect(r.run()).toBe('insurance');
    expect(r.insure(true)).toBe('done');
    expect(r.net(4)).toBe(0);
  });

  it('loses otherwise and play goes on', () => {
    const r = solo([10, A, 9, 7]);
    r.run();
    expect(r.insure(true)).toBe('action');
    r.act('stand');
    expect(r.net(4)).toBe(10 - 5);
  });

  it('is skipped when it cannot be afforded', () => {
    expect(solo([10, A, 9, 7], 4).run()).toBe('action');
  });
});

describe('surrender and double', () => {
  it('returns half the bet, first two cards only', () => {
    const r = solo([10, 10, 6, 7]);
    r.run();
    expect(r.legal().surrender).toBe(true);
    r.act('surrender');
    expect(r.results[0]).toMatchObject({ outcome: 'surrender', net: -5 });
    const later = solo([5, 10, 4, 7, 2]);
    later.run();
    later.act('hit');
    expect(later.legal()).toMatchObject({ surrender: false, double: false, hit: true });
  });

  it('doubles any two cards for one card', () => {
    const r = solo([6, 6, 5, 10, 10, 10]);
    r.run();
    expect(r.act('double')).toBe('done');
    expect(r.results[0]).toMatchObject({ outcome: 'win', bet: 20, net: 20 });
  });

  it('needs the money', () => {
    const r = solo([8, 6, 8, 10], 9);
    r.run();
    expect(r.legal()).toMatchObject({ double: false, split: false, hit: true, stand: true });
  });

  it('refuses illegal moves', () => {
    const r = solo([10, 6, 8, 10]);
    r.run();
    expect(() => r.act('split')).toThrow();
  });
});

describe('splits', () => {
  it('goes to four hands and no further, with double after split', () => {
    const r = solo([8, 6, 8, 10, 8, 8, 3, 10, 10, 10, 10, 10]);
    r.run();
    r.act('split'); // 8,8 | 8
    r.act('split'); // 8,8 | 8 | 8
    expect(r.legal()).toMatchObject({ surrender: false });
    r.act('split'); // 8,3 | 8 | 8 | 8
    expect(r.userSeat!.hands).toHaveLength(4);
    expect(r.legal().double).toBe(true);
    r.act('double'); // 21
    while (!r.isDone) {
      expect(r.legal().split).toBe(false);
      r.act('stand');
    }
    expect(r.results.map((x) => x.net)).toEqual([20, 10, 10, 10]);
    expect(r.userSeat!.funds).toBe(1000 - 40);
  });

  it('gives split aces one card each, and 21 there is not a blackjack', () => {
    const r = solo([A, 9, A, 10, 13, 5]);
    r.run();
    expect(r.act('split')).toBe('done');
    expect(r.results.map((x) => [x.outcome, x.net])).toEqual([['win', 10], ['lose', -10]]);
  });

  it('does not resplit aces', () => {
    const r = solo([A, 9, A, 10, A, 5]);
    r.run();
    r.act('split');
    expect(r.userSeat!.hands).toHaveLength(2);
  });

  it('treats different ten-value cards as a pair', () => {
    const r = solo([10, 9, 13, 10]);
    r.run();
    expect(r.legal().split).toBe(true);
  });
});

describe('full table', () => {
  const seats: SeatInit[] = [1, 2, 3, 4, 5, 6, 7].map((seat) => ({ seat, bet: 10, rate: seat === 4 ? null : 0.3 }));

  it('deals in seat order and conserves money and cards', () => {
    for (let s = 0; s < 400; s++) {
      const events: RoundEvent[] = [];
      const shoe = new Shoe(s);
      const draw = new Draw(shoe, shoe.pos);
      const r = new Round({ draw, seats, playerSeed: s, emit: (e) => events.push(e) });
      let w = r.run();
      while (w !== 'done') w = w === 'insurance' ? r.insure(false) : r.act(r.legal().split ? 'split' : 'stand');
      const dealt = events.filter((e) => e.t === 'deal');
      expect(dealt.slice(0, 8).map((e) => e.seat)).toEqual([1, 2, 3, 4, 5, 6, 7, 0]);
      expect(dealt.map((e) => e.card)).toEqual([...shoe.order.slice(1, draw.pos)]);
      const onTable = r.dealer.length + r.seats.reduce((n, x) => n + x.hands.reduce((m, h) => m + h.cards.length, 0), 0);
      expect(onTable).toBe(dealt.length);
      for (const x of r.seats) expect(x.hands.length).toBeLessThanOrEqual(4);
    }
  });

  it('keeps dealing a deterministic order if a shoe ever runs out', () => {
    const shoe = new Shoe(3);
    const take = () => {
      const d = new Draw(shoe, 300);
      return Array.from({ length: 40 }, () => d.next());
    };
    expect(take()).toEqual(take());
    expect(take().slice(0, 12)).toEqual([...shoe.order.slice(300)]);
  });
});
