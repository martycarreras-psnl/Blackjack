import { handTotal, pip, type Card } from './cards.ts';

/** Basic strategy for: 6 decks, dealer stands on soft 17, double after split, late surrender, peek. */

export type Action = 'hit' | 'stand' | 'double' | 'split' | 'surrender';

export interface Legal {
  hit: boolean;
  stand: boolean;
  double: boolean;
  split: boolean;
  surrender: boolean;
}

export interface Situation {
  total: number;
  soft: boolean;
  /** Pip value of the pair (1 = aces) or 0. */
  pair: number;
  /** Dealer up-card pip value, 1 = ace. */
  up: number;
}

export function situationOf(cards: readonly Card[], upcard: Card): Situation {
  const { total, soft } = handTotal(cards);
  const pair = cards.length === 2 && pip(cards[0]!) === pip(cards[1]!) ? pip(cards[0]!) : 0;
  return { total, soft, pair, up: pip(upcard) };
}

// Columns: dealer 2 3 4 5 6 7 8 9 10 A
// H hit, S stand, D double else hit, T double else stand, R surrender else hit
const HARD: Record<number, string> = {
  9: 'HDDDDHHHHH',
  10: 'DDDDDDDDHH',
  11: 'DDDDDDDDDH',
  12: 'HHSSSHHHHH',
  13: 'SSSSSHHHHH',
  14: 'SSSSSHHHHH',
  15: 'SSSSSHHHRH',
  16: 'SSSSSHHRRR',
};
const SOFT: Record<number, string> = {
  13: 'HHHDDHHHHH',
  14: 'HHHDDHHHHH',
  15: 'HHDDDHHHHH',
  16: 'HHDDDHHHHH',
  17: 'HDDDDHHHHH',
  18: 'STTTTSSHHH',
};
// P split, . play as a total
const PAIRS: Record<number, string> = {
  1: 'PPPPPPPPPP',
  2: 'PPPPPP....',
  3: 'PPPPPP....',
  4: '...PP.....',
  6: 'PPPPP.....',
  7: 'PPPPPP....',
  8: 'PPPPPPPPPP',
  9: 'PPPPP.PP..',
};

const col = (up: number): number => (up === 1 ? 9 : up - 2);

export function chartCode(total: number, soft: boolean, up: number): string {
  if (soft) return total >= 19 ? 'S' : (SOFT[total]?.[col(up)] ?? 'H');
  if (total >= 17) return 'S';
  return HARD[total]?.[col(up)] ?? 'H';
}

export const pairSplits = (pair: number, up: number): boolean => PAIRS[pair]?.[col(up)] === 'P';

export function basicStrategy(s: Situation, legal: Legal): Action {
  if (s.pair && legal.split && pairSplits(s.pair, s.up)) return 'split';
  switch (chartCode(s.total, s.soft, s.up)) {
    case 'S':
      return 'stand';
    case 'D':
      return legal.double ? 'double' : 'hit';
    case 'T':
      return legal.double ? 'double' : 'stand';
    case 'R':
      return legal.surrender ? 'surrender' : 'hit';
    default:
      return 'hit';
  }
}

export const upLabel = (up: number): string => (up === 1 ? 'ace' : String(up));
const article = (up: number): string => (up === 1 || up === 8 ? 'an' : 'a');
export const againstUp = (up: number): string => `against ${article(up)} ${upLabel(up)}`;

export function handLabel(s: Situation): string {
  if (s.pair) return s.pair === 1 ? 'a pair of aces' : s.pair === 10 ? 'a pair of tens' : `a pair of ${s.pair}s`;
  return s.soft ? `soft ${s.total}` : `${s.total}`;
}
