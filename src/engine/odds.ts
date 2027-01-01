import { chartCode, type Action, type Legal, type Situation } from './strategy.ts';
import { DECKS } from './shoe.ts';

/**
 * Expected value of each move per $1 bet, given the dealer has already checked for
 * blackjack. Cards come from six decks less the dealer's up-card (and, for soft hands and
 * pairs, your own two cards), without tracking further depletion, so figures are accurate
 * to roughly a cent. Used only to explain.
 */

interface Table {
  /** Final dealer totals: index 0-4 = 17..21, 5 = bust. */
  dealer: number[];
  stand: number[];
  hit: Map<number, number>;
}

const cache = new Map<number, Table>();
const weightsFor = (up: number, mine: number[] = []): number[] => {
  const w = [0, ...Array.from({ length: 9 }, () => 4 * DECKS), 16 * DECKS];
  for (const c of [up, ...mine]) w[c]!--;
  const n = 52 * DECKS - 1 - mine.length;
  return w.map((x) => x / n);
};
/** The cards we can infer from the situation alone. */
const ownCards = (s: Situation): number[] => (s.pair ? [s.pair, s.pair] : s.soft ? [1, s.total - 11] : []);

function dealerOutcomes(up: number, w: number[]): number[] {
  const out = [0, 0, 0, 0, 0, 0];
  const go = (hard: number, ace: boolean, p: number, first: boolean) => {
    const total = ace && hard <= 11 ? hard + 10 : hard;
    if (total >= 17) {
      out[total > 21 ? 5 : total - 17]! += p;
      return;
    }
    let norm = 1;
    const blocked = first ? (up === 1 ? 10 : up === 10 ? 1 : 0) : 0;
    if (blocked) norm = 1 - w[blocked]!;
    for (let c = 1; c <= 10; c++) if (c !== blocked) go(hard + c, ace || c === 1, (p * w[c]!) / norm, false);
  };
  go(up, up === 1, 1, true);
  return out;
}

const key = (hard: number, ace: boolean): number => hard * 2 + (ace ? 1 : 0);
const best = (hard: number, ace: boolean): number => (ace && hard <= 11 ? hard + 10 : hard);

function build(up: number, mine: number[]): Table {
  const w = weightsFor(up, mine);
  const dealer = dealerOutcomes(up, w);
  const stand: number[] = [];
  for (let t = 0; t <= 21; t++) {
    let ev = dealer[5]!;
    for (let d = 17; d <= 21; d++) ev += dealer[d - 17]! * Math.sign(t - d);
    stand[t] = ev;
  }
  const hit = new Map<number, number>();
  const evHit = (hard: number, ace: boolean): number => {
    const k = key(hard, ace);
    const known = hit.get(k);
    if (known !== undefined) return known;
    let ev = 0;
    for (let c = 1; c <= 10; c++) {
      const h = hard + c;
      const a = ace || c === 1;
      ev += w[c]! * (h > 21 ? -1 : h === 21 || best(h, a) === 21 ? stand[21]! : Math.max(stand[best(h, a)]!, evHit(h, a)));
    }
    hit.set(k, ev);
    return ev;
  };
  for (let h = 2; h <= 21; h++) {
    evHit(h, false);
    evHit(h, true);
  }
  return { dealer, stand, hit };
}

function table(up: number, mine: number[] = []): Table {
  const k = up + 11 * (mine[0] ?? 0) + 121 * (mine[1] ?? 0);
  let t = cache.get(k);
  if (!t) cache.set(k, (t = build(up, mine)));
  return t;
}

function doubleEv(t: Table, w: number[], hard: number, ace: boolean): number {
  let ev = 0;
  for (let c = 1; c <= 10; c++) {
    const h = hard + c;
    ev += w[c]! * (h > 21 ? -1 : t.stand[best(h, ace || c === 1)]!);
  }
  return 2 * ev;
}

export const dealerBust = (up: number): number => table(up).dealer[5]!;

/** Chance that the next card busts this hand. */
export function bustOnHit(s: Situation): number {
  if (s.soft || s.total <= 11) return 0;
  const w = weightsFor(s.up);
  let p = 0;
  for (let c = 22 - s.total; c <= 10; c++) p += w[c]!;
  return p;
}

export function actionValues(s: Situation, legal: Legal): Partial<Record<Action, number>> {
  const mine = ownCards(s);
  const t = table(s.up, mine);
  const w = weightsFor(s.up, mine);
  const hard = s.soft ? s.total - 10 : s.total;
  const out: Partial<Record<Action, number>> = {};
  if (legal.stand) out.stand = t.stand[s.total]!;
  if (legal.hit) out.hit = t.hit.get(key(hard, s.soft))!;
  if (legal.double) out.double = doubleEv(t, w, hard, s.soft);
  if (legal.surrender) out.surrender = -0.5;
  if (legal.split && s.pair) {
    let ev = 0;
    for (let c = 1; c <= 10; c++) {
      const h = s.pair + c;
      const a = s.pair === 1 || c === 1;
      const total = best(h, a);
      let v = t.stand[total]!;
      if (s.pair !== 1 && total < 21) {
        v = Math.max(v, t.hit.get(key(h, a))!, doubleEv(t, w, h, a));
      }
      ev += w[c]! * v;
    }
    out.split = 2 * ev;
  }
  return out;
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;
const upName = (up: number): string => (up === 1 ? 'an ace' : up === 8 ? 'an 8' : `a ${up}`);

/** One or two plain sentences on why the basic-strategy move is right. */
export function explain(s: Situation, legal: Legal, correct: Action): string {
  const { total, soft, pair, up } = s;
  const bust = pct(dealerBust(up));
  const weak = up >= 2 && up <= 6;
  const risk = pct(bustOnHit(s));

  if (correct === 'split') {
    if (pair === 1) return 'Two hands that each start with an ace beat one soft 12. Each ace gets one card, and a ten makes 21.';
    if (pair === 8) return weak
      ? `16 is the worst total there is. Two hands starting from 8 are far better, and the dealer busts ${bust} of the time.`
      : `16 loses most of the time however you play it. Starting two hands from 8 loses less against ${upName(up)}.`;
    if (pair === 9) return `18 is good, but two hands starting from 9 earn more against ${upName(up)}.`;
    if (weak) return `The dealer busts ${bust} of the time showing ${upName(up)}. Splitting puts more money out while that is true, and you can still double.`;
    return `Two hands starting from ${pair} do slightly better than one ${total} against ${upName(up)}.`;
  }
  if (correct === 'surrender') {
    return `You would win less than one time in four here. Giving up half the bet costs less on average than playing ${total} against ${upName(up)}.`;
  }
  if (correct === 'double') {
    if (soft) return `One card cannot bust you, and the dealer busts ${bust} of the time showing ${upName(up)}. That is the moment to have more money out.`;
    return `About a third of the cards are tens, so ${total} often becomes ${total + 10}. Against ${upName(up)} you are ahead, so double while you are.`;
  }
  if (correct === 'stand') {
    if (pair === 10) return '20 wins far more often than it loses. Splitting trades a near-certain winner for two average hands.';
    if (total >= 19 || (total === 18 && (soft || (up >= 2 && up <= 8)))) return `${soft ? 'Soft ' : ''}${total} is already strong against ${upName(up)}. Another card is more likely to hurt than help.`;
    if (total >= 17) return `Hitting ${total} busts ${risk} of the time. Standing often loses too, but it loses less.`;
    return `The dealer busts ${bust} of the time showing ${upName(up)}. Hitting busts you ${risk} of the time, so let the dealer take the risk.`;
  }
  // hit
  if (soft) {
    if (total === 18) return `18 is behind against ${upName(up)}, which too often becomes 19 or better. You cannot bust on the next card, so try to improve.`;
    return `No single card can bust a soft ${total}, and standing only wins when the dealer busts (${bust}).`;
  }
  if (total <= 11) {
    const nearly = total >= 9 && !legal.double ? '' : total >= 9 ? ' It is not quite strong enough to double here.' : '';
    return `No card can bust ${total}, so another card can only help.${nearly}`;
  }
  const miss = chartCode(total, soft, up) === 'R' ? ' Surrender would be better, but only on your first two cards.' : '';
  if (total === 12 && weak) return `Only tens bust a 12 (${risk}), and ${upName(up)} is not weak enough for the dealer to rely on. Hitting loses slightly less.`;
  return `Standing on ${total} wins only if the dealer busts, and showing ${upName(up)} that is just ${bust}. Hitting risks a bust (${risk}) but loses less overall.${miss}`;
}
