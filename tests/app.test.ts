import { describe, expect, it } from 'vitest';
import { defaults, readSave, seatOthers } from '../src/app/store.ts';
import { emptyStats, HISTORY_MAX, record, type RoundSummary, worstSlips } from '../src/app/stats.ts';

const round = (r: Partial<RoundSummary>): RoundSummary => ({ net: 0, wagered: 10, blackjack: false, bankroll: 1000, decisions: [], ...r });

describe('statistics', () => {
  it('keeps a streak through a push and restarts it when the result turns', () => {
    const s = emptyStats(1000);
    for (const net of [10, 10, 0, 10, -10, -10, 10]) record(s, round({ net }));
    expect([s.wins, s.losses, s.pushes]).toEqual([4, 2, 1]);
    expect([s.bestStreak, s.worstStreak, s.streak]).toEqual([3, -2, 1]);
  });

  it('leaves hinted decisions out of accuracy and ranks the repeated mistakes', () => {
    const s = emptyStats(1000);
    const a = { label: '16 against a 10', took: 'stand', correct: 'surrender' } as const;
    const b = { label: '13 against a 6', took: 'hit', correct: 'stand' } as const;
    record(s, round({ decisions: [{ ...b, hinted: false }, { ...a, hinted: false }, { ...a, hinted: true }] }));
    record(s, round({ decisions: [{ ...a, hinted: false }, { ...a, took: 'surrender', hinted: false }] }));
    expect([s.decisions, s.correct, s.hinted]).toEqual([4, 1, 1]);
    expect(worstSlips(s, 5).map((x) => [x.label, x.n])).toEqual([[a.label, 2], [b.label, 1]]);
  });

  it('counts what correct play by the others would have done', () => {
    const s = emptyStats(1000);
    for (const [net, correctedNet] of [[-10, 10], [10, -10], [10, 10]] as const) record(s, round({ net, correctedNet }));
    record(s, round({ net: 10 }));
    expect(s.others).toEqual({ same: 1, better: 1, worse: 1 });
  });

  it('thins a long bankroll history but still spans it', () => {
    const s = emptyStats(0);
    for (let i = 1; i <= 5000; i++) record(s, round({ bankroll: i }));
    expect(s.history.length).toBeLessThanOrEqual(HISTORY_MAX);
    const gaps = new Set(s.history.slice(1).map((v, i) => v - s.history[i]!));
    expect(s.history[0]).toBe(0);
    expect([...gaps]).toEqual([s.historyStep]);
    expect(s.history.at(-1)!).toBeGreaterThan(5000 - 2 * s.historyStep);
  });
});

describe('saved game', () => {
  it('survives a round trip', () => {
    const d = defaults();
    d.bankroll = 812.5;
    d.table = { ...d.table, userSeat: 7, count: 6 };
    d.table.others[2] = { skill: 'custom', custom: 0.37 };
    d.settings.coach = 'hint';
    d.round = {
      shoeSeed: 9, start: 40, playerSeed: 3, insurance: false, actions: ['hit', 'double'], hintedInsurance: true, hinted: [false, true],
      seats: [{ seat: 2, bet: 50, rate: 0.15 }, { seat: 7, bet: 25, rate: null, funds: 787.5 }],
    };
    record(d.stats, round({ net: 37.5, decisions: [{ label: '12 against a 4', took: 'hit', correct: 'stand', hinted: false }] }));
    expect(readSave(JSON.stringify(d))).toEqual(d);
  });

  it.each([null, '', '{', '[]', '7', '{"bankroll":"lots","table":{"count":99,"userSeat":0},"bet":7,"round":{"seats":[],"actions":[]}}'])('falls back safely from %s', (raw) => {
    expect(readSave(raw)).toEqual(defaults());
  });

  it('drops a damaged round without losing the bankroll', () => {
    const d = { ...defaults(), bankroll: 640, round: { shoeSeed: 1, start: 1, playerSeed: 1, seats: [{ seat: 1, bet: 25, rate: 0 }], actions: [] } };
    const r = readSave(JSON.stringify(d));
    expect([r.round, r.bankroll]).toEqual([null, 640]);
  });
});

it('seats the others next to you, never in your seat', () => {
  const seats = (userSeat: number, count: number) => seatOthers({ userSeat, count, others: [] }).map((o) => o.seat);
  expect(seats(4, 3)).toEqual([2, 3, 5]);
  expect(seats(1, 2)).toEqual([2, 3]);
  expect(seats(7, 6)).toEqual([1, 2, 3, 4, 5, 6]);
});
