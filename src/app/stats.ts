import type { Action } from '../engine/strategy.ts';

/** Everything the statistics page shows. Pure data, updated once per finished round. */
export interface Stats {
  rounds: number;
  wins: number;
  losses: number;
  pushes: number;
  blackjacks: number;
  /** Current run: positive for wins, negative for losses. Pushes leave it alone. */
  streak: number;
  bestStreak: number;
  worstStreak: number;
  wagered: number;
  net: number;
  /** Decisions made without a hint on screen; the rest count as hinted. */
  decisions: number;
  correct: number;
  hinted: number;
  slips: Record<string, Slip>;
  /** Bankroll after each round since the last reset, thinned when long. */
  history: number[];
  historyStep: number;
  historySkip: number;
  /** Rounds where other players slipped, by what correct play would have done to your result. */
  others: { same: number; better: number; worse: number };
}
export interface Slip {
  label: string;
  took: Took;
  correct: Took;
  n: number;
}
export type Took = Action | 'insurance' | 'no insurance';

export interface Decision {
  /** Hand and dealer card, e.g. "16 against a 10". */
  label: string;
  took: Took;
  correct: Took;
  hinted: boolean;
}

export interface RoundSummary {
  net: number;
  wagered: number;
  blackjack: boolean;
  bankroll: number;
  decisions: readonly Decision[];
  /** Your result with the others' mistakes corrected; absent when nobody slipped. */
  correctedNet?: number;
}

export const HISTORY_MAX = 480;

export const emptyStats = (bankroll: number): Stats => ({
  rounds: 0,
  wins: 0,
  losses: 0,
  pushes: 0,
  blackjacks: 0,
  streak: 0,
  bestStreak: 0,
  worstStreak: 0,
  wagered: 0,
  net: 0,
  decisions: 0,
  correct: 0,
  hinted: 0,
  slips: {},
  history: [bankroll],
  historyStep: 1,
  historySkip: 0,
  others: { same: 0, better: 0, worse: 0 },
});

export function record(s: Stats, r: RoundSummary): void {
  s.rounds++;
  s.net += r.net;
  s.wagered += r.wagered;
  if (r.blackjack) s.blackjacks++;
  if (r.net > 0) {
    s.wins++;
    s.streak = Math.max(0, s.streak) + 1;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
  } else if (r.net < 0) {
    s.losses++;
    s.streak = Math.min(0, s.streak) - 1;
    s.worstStreak = Math.min(s.worstStreak, s.streak);
  } else s.pushes++;

  for (const d of r.decisions) {
    if (d.hinted) {
      s.hinted++;
      continue;
    }
    s.decisions++;
    if (d.took === d.correct) {
      s.correct++;
      continue;
    }
    const k = `${d.label}|${d.took}|${d.correct}`;
    (s.slips[k] ??= { label: d.label, took: d.took, correct: d.correct, n: 0 }).n++;
  }

  if (r.correctedNet !== undefined) s.others[r.correctedNet > r.net ? 'better' : r.correctedNet < r.net ? 'worse' : 'same']++;
  addHistory(s, r.bankroll);
}

/** Keeps at most HISTORY_MAX points by halving the resolution each time it fills. */
function addHistory(s: Stats, value: number): void {
  if (++s.historySkip < s.historyStep) return;
  s.historySkip = 0;
  s.history.push(value);
  if (s.history.length > HISTORY_MAX) {
    s.history = s.history.filter((_, i) => i % 2 === 0);
    s.historyStep *= 2;
  }
}

export function restartHistory(s: Stats, bankroll: number): void {
  s.history = [bankroll];
  s.historyStep = 1;
  s.historySkip = 0;
}

export const worstSlips = (s: Stats, count: number): Slip[] =>
  Object.values(s.slips)
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
    .slice(0, count);
