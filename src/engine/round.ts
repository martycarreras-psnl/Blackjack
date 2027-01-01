import { handTotal, isBlackjack, pip, type Card } from './cards.ts';
import { Rng } from './rng.ts';
import { Draw } from './shoe.ts';
import { basicStrategy, situationOf, type Action, type Legal, type Situation } from './strategy.ts';
import { decide, takesInsurance, type SlipOptions } from './players.ts';

export const MAX_HANDS = 4;

export interface SeatInit {
  seat: number; // 1..7, 1 acts first
  bet: number;
  /** null for the human; otherwise the share of decisions that go wrong. */
  rate: number | null;
  /** Money behind the bet for doubles, splits and insurance. Defaults to unlimited. */
  funds?: number;
}

export interface Hand {
  id: number;
  cards: Card[];
  bet: number;
  fromSplit: boolean;
  splitAces: boolean;
  doubled: boolean;
  surrendered: boolean;
  bust: boolean;
  done: boolean;
}

export type Outcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust' | 'surrender';

export interface Seat {
  seat: number;
  rate: number | null;
  baseBet: number;
  funds: number;
  hands: Hand[];
  insurance: number;
  nextHandId: number;
  rng: Rng | null;
}

export interface HandResult {
  seat: number;
  hand: number;
  outcome: Outcome;
  bet: number;
  net: number;
}

export interface PlayMistake {
  seat: number;
  kind: 'play' | 'insurance';
  situation: Situation;
  took: Action | 'insurance';
  correct: Action | 'no insurance';
}

export type RoundEvent =
  | { t: 'deal'; seat: number; hand: number; card: Card; down?: boolean }
  | { t: 'insuranceOpen' }
  | { t: 'insurance'; seat: number; amount: number; mistake?: PlayMistake }
  | { t: 'peek'; blackjack: boolean }
  | { t: 'turn'; seat: number; hand: number }
  | { t: 'action'; seat: number; hand: number; action: Action; mistake?: PlayMistake }
  | { t: 'double'; seat: number; hand: number; bet: number }
  | { t: 'split'; seat: number; hand: number; newHand: number; bet: number }
  | { t: 'bust'; seat: number; hand: number }
  | { t: 'reveal'; card: Card }
  | { t: 'insuranceSettle'; seat: number; net: number }
  | { t: 'settle'; result: HandResult }
  | { t: 'end' };

export interface UserDecision {
  key: string;
  action: Action;
  correct: Action;
  situation: Situation;
  legal: Legal;
}

export type Waiting = 'insurance' | 'action' | 'done';

export interface RoundOptions {
  draw: Draw;
  seats: SeatInit[];
  /** Seeds the simulated players' slips; independent of the shoe. */
  playerSeed?: number;
  emit?: (e: RoundEvent) => void;
  slip?: SlipOptions;
}

export const situationKey = (s: Situation, l: Legal): string =>
  `${s.total}${s.soft ? 's' : 'h'}${s.pair}v${s.up}${l.double ? 'D' : ''}${l.split ? 'P' : ''}${l.surrender ? 'R' : ''}`;

/**
 * One round of blackjack. `run()` plays until the human must decide, then returns
 * what it is waiting for. Every outcome follows from the draw position, the seats,
 * the player seed and the human's decisions, so a round can be replayed exactly.
 */
export class Round {
  readonly seats: Seat[];
  readonly dealer: Card[] = [];
  readonly draw: Draw;
  readonly mistakes: PlayMistake[] = [];
  readonly results: HandResult[] = [];
  readonly userDecisions: UserDecision[] = [];
  userInsurance: boolean | null = null;
  /** Counts all decisions by simulated players, including insurance. */
  simDecisions = 0;
  dealerBlackjack = false;

  private readonly emit: ((e: RoundEvent) => void) | undefined;
  private readonly slip: SlipOptions | undefined;
  private phase: 'deal' | 'insurance' | 'peek' | 'play' | 'dealer' | 'done' = 'deal';
  private seatIx = 0;
  private handIx = 0;
  private announced = -1;

  constructor(o: RoundOptions) {
    this.draw = o.draw;
    this.emit = o.emit;
    this.slip = o.slip;
    this.seats = o.seats
      .slice()
      .sort((a, b) => a.seat - b.seat)
      .map((s) => ({
        seat: s.seat,
        rate: s.rate,
        baseBet: s.bet,
        funds: s.funds ?? Infinity,
        hands: [newHand(0, s.bet)],
        insurance: 0,
        nextHandId: 1,
        rng: s.rate === null || s.rate === 0 ? null : new Rng(o.playerSeed ?? 0, s.seat),
      }));
  }

  get upcard(): Card {
    return this.dealer[0]!;
  }

  get active(): { seat: Seat; hand: Hand } | null {
    if (this.phase !== 'play') return null;
    const seat = this.seats[this.seatIx];
    const hand = seat?.hands[this.handIx];
    return seat && hand ? { seat, hand } : null;
  }

  get userSeat(): Seat | undefined {
    return this.seats.find((s) => s.rate === null);
  }

  get isDone(): boolean {
    return this.phase === 'done';
  }

  run(): Waiting {
    for (;;) {
      switch (this.phase) {
        case 'deal':
          this.dealAll();
          this.phase = pip(this.upcard) === 1 ? 'insurance' : 'peek';
          if (this.phase === 'insurance') this.emit?.({ t: 'insuranceOpen' });
          this.seatIx = 0;
          break;
        case 'insurance': {
          const seat = this.seats[this.seatIx];
          if (!seat) {
            this.phase = 'peek';
            break;
          }
          if (seat.rate === null) {
            if (seat.funds >= seat.baseBet / 2) return 'insurance';
            this.userInsurance = false;
            this.seatIx++;
          } else {
            this.simDecisions++;
            const take = seat.rng
              ? takesInsurance(isBlackjack(seat.hands[0]!.cards), seat.rate, seat.rng, this.slip)
              : false;
            this.resolveInsurance(seat, take);
          }
          break;
        }
        case 'peek':
          this.peek();
          break;
        case 'play':
          if (this.advancePlay()) return 'action';
          break;
        case 'dealer':
          this.playDealer();
          this.settle();
          this.phase = 'done';
          this.emit?.({ t: 'end' });
          break;
        case 'done':
          return 'done';
      }
    }
  }

  legal(): Legal {
    const a = this.active;
    return a ? legalFor(a.seat, a.hand) : { hit: false, stand: false, double: false, split: false, surrender: false };
  }

  insure(take: boolean): Waiting {
    const seat = this.seats[this.seatIx];
    if (this.phase !== 'insurance' || seat?.rate !== null) throw new Error('Insurance is not being offered');
    this.userInsurance = take;
    this.resolveInsurance(seat, take);
    return this.run();
  }

  act(action: Action): Waiting {
    const a = this.active;
    if (!a || a.seat.rate !== null) throw new Error('It is not your turn');
    const legal = legalFor(a.seat, a.hand);
    if (!legal[action]) throw new Error(`Illegal action: ${action}`);
    const situation = situationOf(a.hand.cards, this.upcard);
    this.userDecisions.push({
      key: situationKey(situation, legal),
      action,
      correct: basicStrategy(situation, legal),
      situation,
      legal,
    });
    this.apply(a.seat, a.hand, action);
    return this.run();
  }

  /** Net result for a seat including insurance. */
  net(seatNo: number): number {
    const seat = this.seats.find((s) => s.seat === seatNo);
    let n = seat && seat.insurance ? (this.dealerBlackjack ? seat.insurance * 2 : -seat.insurance) : 0;
    for (const r of this.results) if (r.seat === seatNo) n += r.net;
    return n;
  }

  private dealAll(): void {
    for (let pass = 0; pass < 2; pass++) {
      for (const s of this.seats) this.dealTo(s, s.hands[0]!);
      const c = this.draw.next();
      this.dealer.push(c);
      this.emit?.(pass === 0 ? { t: 'deal', seat: 0, hand: 0, card: c } : { t: 'deal', seat: 0, hand: 0, card: c, down: true });
    }
  }

  private dealTo(seat: Seat, hand: Hand): void {
    const c = this.draw.next();
    hand.cards.push(c);
    this.emit?.({ t: 'deal', seat: seat.seat, hand: hand.id, card: c });
  }

  private resolveInsurance(seat: Seat, take: boolean): void {
    let mistake: PlayMistake | undefined;
    if (take) {
      seat.insurance = seat.baseBet / 2;
      seat.funds -= seat.insurance;
      if (seat.rate !== null) {
        mistake = {
          seat: seat.seat,
          kind: 'insurance',
          situation: situationOf(seat.hands[0]!.cards, this.upcard),
          took: 'insurance',
          correct: 'no insurance',
        };
        this.mistakes.push(mistake);
      }
    }
    this.emit?.({ t: 'insurance', seat: seat.seat, amount: seat.insurance, ...(mistake && { mistake }) });
    this.seatIx++;
  }

  private peek(): void {
    const up = pip(this.upcard);
    if (up === 1 || up === 10) {
      this.dealerBlackjack = isBlackjack(this.dealer);
      this.emit?.({ t: 'peek', blackjack: this.dealerBlackjack });
    }
    for (const s of this.seats) {
      if (s.insurance) {
        this.emit?.({ t: 'insuranceSettle', seat: s.seat, net: this.dealerBlackjack ? s.insurance * 2 : -s.insurance });
      }
      if (this.dealerBlackjack || isBlackjack(s.hands[0]!.cards)) s.hands[0]!.done = true;
    }
    this.seatIx = 0;
    this.handIx = 0;
    this.phase = this.dealerBlackjack ? 'dealer' : 'play';
  }

  /** Moves play forward one step. Returns true when the human must act. */
  private advancePlay(): boolean {
    const seat = this.seats[this.seatIx];
    if (!seat) {
      this.phase = 'dealer';
      return false;
    }
    const hand = seat.hands[this.handIx];
    if (!hand) {
      this.seatIx++;
      this.handIx = 0;
      this.announced = -1;
      return false;
    }
    if (hand.done) {
      this.handIx++;
      return false;
    }
    if (hand.cards.length === 1) {
      this.dealTo(seat, hand);
      if (hand.splitAces || handTotal(hand.cards).total === 21) hand.done = true;
      return false;
    }
    if (this.announced !== hand.id) {
      this.announced = hand.id;
      this.emit?.({ t: 'turn', seat: seat.seat, hand: hand.id });
    }
    if (seat.rate === null) return true;

    const legal = legalFor(seat, hand);
    const situation = situationOf(hand.cards, this.upcard);
    const correct = basicStrategy(situation, legal);
    this.simDecisions++;
    const action = seat.rng ? decide(situation, legal, correct, seat.rate, seat.rng, this.slip) : correct;
    let mistake: PlayMistake | undefined;
    if (action !== correct) {
      mistake = { seat: seat.seat, kind: 'play', situation, took: action, correct };
      this.mistakes.push(mistake);
    }
    this.apply(seat, hand, action, mistake);
    return false;
  }

  private apply(seat: Seat, hand: Hand, action: Action, mistake?: PlayMistake): void {
    this.emit?.({ t: 'action', seat: seat.seat, hand: hand.id, action, ...(mistake && { mistake }) });
    switch (action) {
      case 'stand':
        hand.done = true;
        return;
      case 'surrender':
        hand.surrendered = true;
        hand.done = true;
        return;
      case 'split': {
        const moved = hand.cards.pop()!;
        const aces = pip(moved) === 1;
        const fresh = newHand(seat.nextHandId++, hand.bet);
        fresh.cards.push(moved);
        fresh.fromSplit = hand.fromSplit = true;
        fresh.splitAces = hand.splitAces = aces;
        seat.funds -= hand.bet;
        seat.hands.splice(this.handIx + 1, 0, fresh);
        this.announced = -1;
        this.emit?.({ t: 'split', seat: seat.seat, hand: hand.id, newHand: fresh.id, bet: fresh.bet });
        return;
      }
      case 'double':
        seat.funds -= hand.bet;
        hand.bet *= 2;
        hand.doubled = true;
        hand.done = true;
        this.emit?.({ t: 'double', seat: seat.seat, hand: hand.id, bet: hand.bet });
        break;
      case 'hit':
        break;
    }
    this.dealTo(seat, hand);
    const { total } = handTotal(hand.cards);
    if (total > 21) {
      hand.bust = true;
      hand.done = true;
      this.emit?.({ t: 'bust', seat: seat.seat, hand: hand.id });
    } else if (total === 21) hand.done = true;
  }

  private playDealer(): void {
    this.emit?.({ t: 'reveal', card: this.dealer[1]! });
    if (this.dealerBlackjack) return;
    let contested = false;
    for (const s of this.seats) {
      for (const h of s.hands) if (!h.bust && !h.surrendered && !isNatural(h)) contested = true;
    }
    if (!contested) return;
    for (;;) {
      // Stands on every 17, soft included.
      if (handTotal(this.dealer).total >= 17) return;
      const c = this.draw.next();
      this.dealer.push(c);
      this.emit?.({ t: 'deal', seat: 0, hand: 0, card: c });
    }
  }

  private settle(): void {
    const d = handTotal(this.dealer).total;
    for (const s of this.seats) {
      for (const h of s.hands) {
        const r = settleHand(h, d, this.dealerBlackjack);
        const result: HandResult = { seat: s.seat, hand: h.id, outcome: r.outcome, bet: h.bet, net: r.net };
        this.results.push(result);
        this.emit?.({ t: 'settle', result });
      }
    }
  }
}

const newHand = (id: number, bet: number): Hand => ({
  id,
  cards: [],
  bet,
  fromSplit: false,
  splitAces: false,
  doubled: false,
  surrendered: false,
  bust: false,
  done: false,
});

/** A two-card 21 on a split hand is an ordinary 21. */
export const isNatural = (h: Hand): boolean => !h.fromSplit && isBlackjack(h.cards);

export function settleHand(h: Hand, dealerTotal: number, dealerBJ: boolean): { outcome: Outcome; net: number } {
  if (h.surrendered) return { outcome: 'surrender', net: -h.bet / 2 };
  if (h.bust) return { outcome: 'bust', net: -h.bet };
  if (isNatural(h)) return dealerBJ ? { outcome: 'push', net: 0 } : { outcome: 'blackjack', net: h.bet * 1.5 };
  if (dealerBJ) return { outcome: 'lose', net: -h.bet };
  const p = handTotal(h.cards).total;
  if (dealerTotal > 21 || p > dealerTotal) return { outcome: 'win', net: h.bet };
  if (p < dealerTotal) return { outcome: 'lose', net: -h.bet };
  return { outcome: 'push', net: 0 };
}

export function legalFor(seat: Seat, hand: Hand): Legal {
  if (hand.done || hand.cards.length < 2) {
    return { hit: false, stand: false, double: false, split: false, surrender: false };
  }
  const two = hand.cards.length === 2;
  const funded = seat.funds >= hand.bet;
  return {
    hit: true,
    stand: true,
    double: two && funded,
    split:
      two && funded && !hand.splitAces && seat.hands.length < MAX_HANDS && pip(hand.cards[0]!) === pip(hand.cards[1]!),
    surrender: two && !hand.fromSplit,
  };
}
