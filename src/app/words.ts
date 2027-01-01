import { againstUp, handLabel, type Situation } from '../engine/strategy.ts';
import type { PlayMistake } from '../engine/round.ts';
import type { Took } from './stats.ts';

export const MOVE: Record<Took, string> = {
  hit: 'Hit',
  stand: 'Stand',
  double: 'Double',
  split: 'Split',
  surrender: 'Surrender',
  insurance: 'Take insurance',
  'no insurance': 'Decline insurance',
};
const PAST: Record<Took, string> = {
  hit: 'hit',
  stand: 'stood on',
  double: 'doubled',
  split: 'split',
  surrender: 'surrendered',
  insurance: 'took insurance',
  'no insurance': 'declined insurance',
};

export const spot = (s: Situation): string => `${handLabel(s)} ${againstUp(s.up)}`;
export const capital = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

/** "hit 13 against a 6" */
export const did = (took: Took, label: string): string => (took === 'insurance' || took === 'no insurance' ? PAST[took] : `${PAST[took]} ${label}`);

export const mistakeText = (who: string, m: PlayMistake): string => `${who} ${did(m.took, spot(m.situation))}.`;

export const INSURANCE_WHY =
  'Insurance pays 2 to 1, but fewer than one card in three is a ten. It costs about 7 cents per dollar on average, even when you hold a blackjack.';
