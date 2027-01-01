/** A card is 0..51: suit * 13 + (rank - 1). Rank 1 is the ace, 11-13 are J, Q, K. */
export type Card = number;

export const SUITS = ['spades', 'hearts', 'clubs', 'diamonds'] as const;
const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const RANK_NAMES = ['ace', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king'];

export const rankOf = (c: Card): number => (c % 13) + 1;
export const suitOf = (c: Card): number => Math.floor(c / 13);
/** Blackjack value with aces as 1. */
export const pip = (c: Card): number => Math.min(10, (c % 13) + 1);
export const rankLabel = (c: Card): string => RANK_LABELS[c % 13]!;
export const cardName = (c: Card): string => `${RANK_NAMES[c % 13]} of ${SUITS[suitOf(c)]}`;
export const card = (rank: number, suit = 0): Card => suit * 13 + rank - 1;

export interface Total {
  total: number;
  soft: boolean;
}

export function handTotal(cards: readonly Card[]): Total {
  let t = 0;
  let ace = false;
  for (let i = 0; i < cards.length; i++) {
    const p = pip(cards[i]!);
    t += p;
    if (p === 1) ace = true;
  }
  return ace && t <= 11 ? { total: t + 10, soft: true } : { total: t, soft: false };
}

export const isBlackjack = (cards: readonly Card[]): boolean =>
  cards.length === 2 && handTotal(cards).total === 21;
