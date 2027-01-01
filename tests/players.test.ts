import { describe, expect, it } from 'vitest';
import { slips } from '../src/engine/players.ts';
import { replayCorrected, startRound, type RoundRecord } from '../src/engine/replay.ts';
import { Draw, Shoe } from '../src/engine/shoe.ts';
import { Round, type RoundEvent } from '../src/engine/round.ts';
import { basicStrategy, type Legal } from '../src/engine/strategy.ts';

const all: Legal = { hit: true, stand: true, double: true, split: true, surrender: true };

function table(rate: number, rounds: number) {
  const seen = new Map<string, number>();
  let decisions = 0;
  let mistakes = 0;
  let shoe = new Shoe(900);
  for (let i = 0; i < rounds; i++) {
    if (shoe.needsShuffle) shoe = new Shoe(1000 + i);
    const draw = new Draw(shoe, shoe.pos);
    const r = new Round({ draw, playerSeed: 7000 + i, seats: [1, 3, 5, 7].map((seat) => ({ seat, bet: 10, rate })) });
    r.run();
    shoe.pos = draw.pos;
    decisions += r.simDecisions;
    mistakes += r.mistakes.length;
    for (const m of r.mistakes) {
      const k = m.kind === 'insurance' ? 'insurance' : `${m.took} ${m.situation.total}${m.situation.soft ? 's' : ''}v${m.situation.up}`;
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
  }
  return { share: mistakes / decisions, seen };
}

describe('simulated players', () => {
  it.each([0, 0.05, 0.15, 0.3, 0.42, 0.5])('a %d mistake rate is the share of decisions that go wrong', (rate) => {
    const { share } = table(rate, 40_000);
    if (rate === 0) expect(share).toBe(0);
    else expect(Math.abs(share - rate)).toBeLessThan(0.006);
  });

  it('makes the mistakes people make, and never absurd ones', () => {
    const { seen } = table(0.3, 40_000);
    for (const k of ['stand 16v10', 'hit 13v6', 'insurance', 'stand 18sv9', 'hit 12v4', 'split 20v6']) {
      expect(seen.get(k) ?? 0, k).toBeGreaterThan(3);
    }
    for (const k of seen.keys()) {
      expect(k).not.toMatch(/^hit (18|19|20)v/);
      expect(k).not.toMatch(/^stand [4-9]v/);
      expect(k).not.toMatch(/^(surrender|double) (1[2-9]|20)v[2-6]$/);
    }
  });

  it('only ever offers legal alternatives to the right play', () => {
    for (let up = 1; up <= 10; up++) {
      for (let total = 4; total <= 20; total++) {
        const legal = { ...all, split: false, surrender: false };
        const s = { total, soft: false, pair: 0, up };
        const correct = basicStrategy(s, legal);
        for (const x of slips(s, legal, correct)) {
          expect(x.action).not.toBe(correct);
          expect(legal[x.action]).toBe(true);
        }
      }
    }
  });
});

function playHuman(rec: RoundRecord, emit?: (e: RoundEvent) => void) {
  const r = startRound(rec, emit);
  let w = r.run();
  // A human with habits: never hits above 14, never splits, always insures.
  while (w !== 'done') {
    if (w === 'insurance') w = r.insure(true);
    else {
      const { hand } = r.active!;
      const total = hand.cards.reduce((a, c) => a + Math.min(10, (c % 13) + 1), 0);
      w = r.act(total >= 14 ? 'stand' : 'hit');
    }
  }
  return r;
}

const record = (seed: number, rate = 0.3): RoundRecord => {
  const shoe = new Shoe(seed);
  return {
    shoe,
    start: 1 + (seed % 200),
    playerSeed: seed * 31,
    seats: [1, 2, 3, 4, 5, 6, 7].map((seat) => ({ seat, bet: 10, rate: seat === 5 ? null : rate })),
  };
};

describe('replay', () => {
  it('reproduces a round event for event', () => {
    for (let s = 0; s < 200; s++) {
      const a: RoundEvent[] = [];
      const b: RoundEvent[] = [];
      playHuman(record(s), (e) => a.push(e));
      playHuman(record(s), (e) => b.push(e));
      expect(b).toEqual(a);
    }
  });

  it('corrects the others, copies the human, and is itself repeatable', () => {
    let helped = 0;
    let hurt = 0;
    let same = 0;
    for (let s = 0; s < 1500; s++) {
      const rec = record(s);
      const actual = playHuman(rec);
      const first = replayCorrected(rec, actual);
      const again = replayCorrected(rec, actual);
      expect(again.events).toEqual(first.events);
      expect(first.round.mistakes).toHaveLength(0);
      expect(first.round.userInsurance).toBe(actual.userInsurance);
      if (actual.mistakes.length === 0) {
        expect(first.replayNet).toBe(actual.net(5));
        expect(first.filledIn).toBe(0);
      }
      // The opening deal does not depend on anyone's choices.
      const cards = (e: RoundEvent[]) => e.filter((x) => x.t === 'deal').slice(0, 16);
      const live: RoundEvent[] = [];
      playHuman(rec, (e) => live.push(e));
      expect(cards(first.events)).toEqual(cards(live));
      const d = actual.net(5) - first.replayNet;
      if (d > 0) helped++;
      else if (d < 0) hurt++;
      else same++;
    }
    expect(helped).toBeGreaterThan(50);
    expect(hurt).toBeGreaterThan(50);
    expect(same).toBeGreaterThan(500);
  });

  it("does not shift the human's long-run result: others' mistakes swing both ways", () => {
    let sum = 0;
    let sq = 0;
    const n = 60_000;
    for (let s = 0; s < n; s++) {
      const rec = { ...record(s), seats: record(s).seats.map((x) => (x.seat === 5 ? { ...x, rate: 0 } : { ...x, rate: 0.5 })) };
      const wild = startRound(rec);
      wild.run();
      const tame = startRound({ ...rec, seats: rec.seats.map((x) => ({ ...x, rate: 0 })) });
      tame.run();
      const d = (wild.net(5) - tame.net(5)) / 10;
      sum += d;
      sq += d * d;
    }
    const mean = sum / n;
    const se = Math.sqrt((sq / n - mean * mean) / n);
    expect(Math.abs(mean)).toBeLessThan(4 * se);
  });
});
