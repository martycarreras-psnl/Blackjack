import { describe, expect, it } from 'vitest';
import { actionValues, dealerBust, explain } from '../src/engine/odds.ts';
import { basicStrategy, type Action, type Legal, type Situation } from '../src/engine/strategy.ts';

const all: Legal = { hit: true, stand: true, double: true, split: true, surrender: true };
const noPair: Legal = { ...all, split: false };
const UPS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 1];

const row = (make: (up: number) => Situation, legal: Legal) =>
  UPS.map((up) => ({ hit: 'H', stand: 'S', double: 'D', split: 'P', surrender: 'R' })[basicStrategy(make(up), legal)]).join('');
const hard = (total: number) => row((up) => ({ total, soft: false, pair: 0, up }), noPair);
const soft = (total: number) => row((up) => ({ total, soft: true, pair: 0, up }), noPair);
const pair = (p: number) =>
  row((up) => ({ total: p === 1 ? 12 : p * 2, soft: p === 1, pair: p, up }), all);

describe('basic strategy, 6 decks S17 DAS late surrender', () => {
  it('matches the published chart', () => {
    expect([8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map(hard)).toEqual([
      'HHHHHHHHHH', 'HDDDDHHHHH', 'DDDDDDDDHH', 'DDDDDDDDDH', 'HHSSSHHHHH',
      'SSSSSHHHHH', 'SSSSSHHHHH', 'SSSSSHHHRH', 'SSSSSHHRRR', 'SSSSSSSSSS',
    ]);
    expect([13, 14, 15, 16, 17, 18, 19, 20].map(soft)).toEqual([
      'HHHDDHHHHH', 'HHHDDHHHHH', 'HHDDDHHHHH', 'HHDDDHHHHH', 'HDDDDHHHHH', 'SDDDDSSHHH', 'SSSSSSSSSS', 'SSSSSSSSSS',
    ]);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(pair)).toEqual([
      'PPPPPPPPPP', 'PPPPPPHHHH', 'PPPPPPHHHH', 'HHHPPHHHHH', 'DDDDDDDDHH',
      'PPPPPHHHHH', 'PPPPPPHHHH', 'PPPPPPPPPP', 'PPPPPSPPSS', 'SSSSSSSSSS',
    ]);
  });

  it('falls back sensibly when a move is not available', () => {
    const two: Legal = { hit: true, stand: true, double: false, split: false, surrender: false };
    expect(basicStrategy({ total: 18, soft: true, pair: 0, up: 5 }, two)).toBe('stand');
    expect(basicStrategy({ total: 17, soft: true, pair: 0, up: 5 }, two)).toBe('hit');
    expect(basicStrategy({ total: 16, soft: false, pair: 8, up: 10 }, two)).toBe('hit');
    expect(basicStrategy({ total: 12, soft: true, pair: 1, up: 6 }, two)).toBe('hit');
  });
});

describe('expected values shown by the coach', () => {
  const cells: Array<[Situation, Legal]> = [];
  for (const up of UPS) {
    for (let t = 5; t <= 20; t++) cells.push([{ total: t, soft: false, pair: 0, up }, noPair]);
    for (let t = 13; t <= 20; t++) cells.push([{ total: t, soft: true, pair: 0, up }, noPair]);
    for (let p = 1; p <= 10; p++) cells.push([{ total: p === 1 ? 12 : p * 2, soft: p === 1, pair: p, up }, all]);
  }

  it('independently agree with every cell of the chart', () => {
    const wrong = cells.flatMap(([s, legal]) => {
      const ev = actionValues(s, legal);
      const top = (Object.keys(ev) as Action[]).reduce((a, b) => (ev[a]! >= ev[b]! ? a : b));
      const want = basicStrategy(s, legal);
      return top === want ? [] : [{ ...s, want, top, gap: ev[top]! - ev[want]! }];
    });
    expect(wrong).toEqual([]);
  });

  it('match known figures', () => {
    expect(dealerBust(6)).toBeCloseTo(0.4228, 2);
    expect(actionValues({ total: 16, soft: false, pair: 0, up: 10 }, noPair).hit).toBeCloseTo(-0.54, 2);
    expect(actionValues({ total: 11, soft: false, pair: 0, up: 6 }, noPair).double).toBeCloseTo(0.67, 1);
  });

  it('explain every cell', () => {
    for (const [s, legal] of cells) expect(explain(s, legal, basicStrategy(s, legal))).not.toMatch(/undefined|NaN/);
  });
});
