import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaults, randomizeSkills, readSave, seatOthers, Store } from '../src/app/store.ts';
import { Rng } from '../src/engine/rng.ts';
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

describe('two copies of the game', () => {
  afterEach(() => vi.unstubAllGlobals());

  function browser(saved?: string) {
    const kept = new Map<string, string>(saved === undefined ? [] : [['blackjack/save/1', saved]]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    return kept;
  }

  it('does not let an older copy undo newer chips, statistics or the hand in progress', () => {
    browser(JSON.stringify({ ...defaults(), welcomed: true }));
    const old = new Store();
    const current = new Store();
    current.data.bankroll = 1450;
    record(current.data.stats, round({ net: 450, bankroll: 1450 }));
    current.data.round = { shoeSeed: 9, start: 40, playerSeed: 3, insurance: null, actions: ['hit'], hintedInsurance: false, hinted: [false], seats: [{ seat: 4, bet: 25, rate: null, funds: 1425 }] };
    current.write();

    const caughtUp = vi.fn();
    old.onStale = caughtUp;
    old.data.settings.sound = false;
    old.write();
    expect(caughtUp).toHaveBeenCalledOnce();
    expect(new Store().data).toEqual(current.data);
  });

  it('keeps saving from one copy, including over a save from the version before', () => {
    browser(JSON.stringify({ ...defaults(), bankroll: 640 }, null, 1));
    const s = new Store();
    s.onStale = () => expect.unreachable();
    for (const bankroll of [665, 690]) {
      s.data.bankroll = bankroll;
      s.write();
      expect([new Store().data.bankroll, s.stale]).toEqual([bankroll, false]);
    }
  });

  it('carries on from the first release, then ignores a page still running it', () => {
    const first = (bankroll: number) => JSON.stringify({ ...defaults(), welcomed: true, bankroll });
    const kept = browser(first(640));
    const s = new Store();
    expect(s.data.bankroll).toBe(640);

    kept.set('blackjack/save/1', first(615));
    expect(s.stale).toBe(true);

    const current = new Store();
    current.data.bankroll = 700;
    current.write();
    kept.set('blackjack/save/1', first(1000));
    expect([current.stale, new Store().data.bankroll]).toEqual([false, 700]);
  });

  it('writes its progress back after the save is cleared', () => {
    const kept = browser();
    const s = new Store();
    s.data.bankroll = 900;
    s.write();
    kept.clear();
    s.write();
    expect(new Store().data.bankroll).toBe(900);
  });
});

describe('randomized skill levels', () => {
  it('draws the four named levels evenly and independently for each player', () => {
    const t = { ...defaults().table, count: 6 };
    const rng = new Rng(5);
    const alone: Record<string, number> = {};
    const pairs: Record<string, number> = {};
    const n = 8000;
    for (let i = 0; i < n; i++) {
      randomizeSkills(t, rng);
      for (const p of t.others) alone[p.skill] = (alone[p.skill] ?? 0) + 1;
      const pair = `${t.others[0]!.skill} ${t.others[1]!.skill}`;
      pairs[pair] = (pairs[pair] ?? 0) + 1;
    }
    expect(Object.keys(alone).sort()).toEqual(['beginner', 'casual', 'expert', 'solid']);
    for (const c of Object.values(alone)) expect(Math.abs(c / (n * 6) - 1 / 4)).toBeLessThan(0.01);
    expect(Object.keys(pairs)).toHaveLength(16);
    for (const c of Object.values(pairs)) expect(Math.abs(c / n - 1 / 16)).toBeLessThan(0.015);
  });

  it('always changes someone at the table, even a lone player', () => {
    const t = { ...defaults().table, count: 1 };
    const rng = new Rng(11);
    for (let i = 0; i < 200; i++) {
      const before = t.others[0]!.skill;
      randomizeSkills(t, rng);
      expect(t.others[0]!.skill).not.toBe(before);
    }
  });
});

it('seats the others next to you, never in your seat', () => {
  const seats = (userSeat: number, count: number) => seatOthers({ userSeat, count, others: [] }).map((o) => o.seat);
  expect(seats(4, 3)).toEqual([2, 3, 5]);
  expect(seats(1, 2)).toEqual([2, 3]);
  expect(seats(7, 6)).toEqual([1, 2, 3, 4, 5, 6]);
});
