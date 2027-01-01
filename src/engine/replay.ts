import { Draw } from './shoe.ts';
import { basicStrategy, situationOf } from './strategy.ts';
import { Round, situationKey, type RoundEvent, type SeatInit } from './round.ts';

/**
 * Mistake replay: the same round with the other players' mistakes corrected.
 *
 * Held fixed:
 *  - the shoe order and the card the round started on;
 *  - who sits where, every bet, and the money you had behind;
 *  - your insurance choice;
 *  - your decisions: whenever the replay gives you a hand you really faced (same total,
 *    soft or hard, pair or not, same dealer card, same options) you do what you did.
 *
 * Changed:
 *  - every simulated player follows basic strategy on the cards they now see.
 *
 * Because fewer or more cards leave the shoe before your turn, you can meet a hand you
 * never faced. There is no real decision to copy then, so basic strategy fills in and
 * `filledIn` counts how often that happened.
 */
export interface RoundRecord {
  shoe: { order: Uint8Array; seed: number };
  start: number;
  seats: SeatInit[];
  playerSeed: number;
}

export interface Counterfactual {
  round: Round;
  events: RoundEvent[];
  filledIn: number;
  actualNet: number;
  replayNet: number;
}

export function startRound(rec: RoundRecord, emit?: (e: RoundEvent) => void): Round {
  return new Round({
    draw: new Draw(rec.shoe, rec.start),
    seats: rec.seats,
    playerSeed: rec.playerSeed,
    ...(emit && { emit }),
  });
}

export function replayCorrected(rec: RoundRecord, actual: Round): Counterfactual {
  const events: RoundEvent[] = [];
  const round = startRound(
    { ...rec, seats: rec.seats.map((s) => (s.rate === null ? s : { ...s, rate: 0 })) },
    (e) => events.push(e),
  );

  const remembered = new Map<string, UserAction[]>();
  for (const d of actual.userDecisions) {
    const list = remembered.get(d.key);
    if (list) list.push(d.action);
    else remembered.set(d.key, [d.action]);
  }

  let filledIn = 0;
  let waiting = round.run();
  while (waiting !== 'done') {
    if (waiting === 'insurance') {
      waiting = round.insure(actual.userInsurance ?? false);
      continue;
    }
    const { hand } = round.active!;
    const legal = round.legal();
    const s = situationOf(hand.cards, round.upcard);
    const list = remembered.get(situationKey(s, legal));
    let action = list && (list.length > 1 ? list.shift() : list[0]);
    if (!action) {
      action = basicStrategy(s, legal);
      filledIn++;
    }
    waiting = round.act(action);
  }

  const me = round.userSeat?.seat ?? 0;
  return { round, events, filledIn, actualNet: actual.net(me), replayNet: round.net(me) };
}

type UserAction = Round['userDecisions'][number]['action'];
