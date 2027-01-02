import { MAX_RATE, SKILLS, type SkillId } from '../engine/players.ts';
import type { Rng } from '../engine/rng.ts';
import type { SeatInit } from '../engine/round.ts';
import { SHOE_SIZE } from '../engine/shoe.ts';
import type { Action } from '../engine/strategy.ts';
import { emptyStats, HISTORY_MAX, type Slip, type Stats } from './stats.ts';

export const BUY_IN = 1000;
export const MIN_BET = 5;
export const MAX_BET = 1000;
export const MAX_OTHERS = 6;
export const SEATS = 7;

export type Speed = 'relaxed' | 'normal' | 'fast' | 'instant';
export type CoachMode = 'hint' | 'grade' | 'off';
export type QualitySetting = 'auto' | 'high' | 'medium' | 'low';
export interface Settings {
  speed: Speed;
  sound: boolean;
  volume: number;
  motion: 'system' | 'full' | 'reduced';
  quality: QualitySetting;
  coach: CoachMode;
  showMistakes: boolean;
}
export interface OtherPlayer {
  skill: SkillId;
  /** Mistake share used when the skill is custom, 0 to 0.5. */
  custom: number;
}
export interface TableSetup {
  userSeat: number;
  count: number;
  /** One entry per character, kept even when they are not seated. */
  others: OtherPlayer[];
}
/** A round in progress. Everything else about it follows from these. */
export interface SavedRound {
  shoeSeed: number;
  start: number;
  seats: SeatInit[];
  playerSeed: number;
  insurance: boolean | null;
  actions: Action[];
  /** Whether a hint was showing, for the insurance decision and then each action. */
  hintedInsurance: boolean;
  hinted: boolean[];
}
export interface Save {
  settings: Settings;
  table: TableSetup;
  bankroll: number;
  bet: number;
  shoe: { seed: number; pos: number } | null;
  round: SavedRound | null;
  stats: Stats;
  /** Graphics tier that automatic quality settled on. */
  tier: 'high' | 'medium' | 'low' | null;
  welcomed: boolean;
}

export const defaults = (): Save => ({
  settings: { speed: 'normal', sound: true, volume: 0.7, motion: 'system', quality: 'auto', coach: 'grade', showMistakes: true },
  table: {
    userSeat: 4,
    count: 3,
    others: (['solid', 'beginner', 'casual', 'casual', 'expert', 'beginner'] as const).map((skill) => ({ skill, custom: 0.2 })),
  },
  bankroll: BUY_IN,
  bet: 25,
  shoe: null,
  round: null,
  stats: emptyStats(BUY_IN),
  tier: null,
  welcomed: false,
});

export const rateOf = (p: OtherPlayer): number => (p.skill === 'custom' ? p.custom : SKILLS[p.skill].rate);

/**
 * Gives every character their own level, each of the four equally likely whatever the others get.
 * Draws again if nobody at the table would change, so the action always does something visible.
 */
export function randomizeSkills(t: TableSetup, rng: Rng): void {
  const levels = Object.keys(SKILLS) as (keyof typeof SKILLS)[];
  const seated = () => t.others.slice(0, t.count).map((p) => p.skill).join();
  const before = seated();
  do for (const p of t.others) p.skill = levels[rng.int(levels.length)]!;
  while (t.count > 0 && seated() === before);
}

/** Seats the chosen number of players as close to you as possible, in seat order. */
export function seatOthers(t: TableSetup): { seat: number; character: number }[] {
  return Array.from({ length: SEATS }, (_, i) => i + 1)
    .filter((s) => s !== t.userSeat)
    .sort((a, b) => Math.abs(a - t.userSeat) - Math.abs(b - t.userSeat) || a - b)
    .slice(0, t.count)
    .sort((a, b) => a - b)
    .map((seat, character) => ({ seat, character }));
}

// ------------------------------------------------------------------ reading

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : {});
const num = (x: unknown, lo: number, hi: number, otherwise: number): number => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : otherwise);
const int = (x: unknown, lo: number, hi: number, otherwise: number): number => (Number.isInteger(x) ? num(x, lo, hi, otherwise) : otherwise);
const bool = (x: unknown, otherwise: boolean): boolean => (typeof x === 'boolean' ? x : otherwise);
const one = <T extends string>(x: unknown, all: readonly T[], otherwise: T): T => (all.includes(x as T) ? (x as T) : otherwise);

const ACTIONS: readonly Action[] = ['hit', 'stand', 'double', 'split', 'surrender'];
const TOOK = [...ACTIONS, 'insurance', 'no insurance'] as const;
const BIG = Number.MAX_SAFE_INTEGER;

/** Accepts anything and returns a usable save, keeping each part that is valid. */
export function readSave(raw: string | null): Save {
  const d = defaults();
  let x: Obj;
  try {
    x = obj(JSON.parse(raw ?? '{}'));
  } catch {
    return d;
  }
  const s = obj(x.settings);
  const t = obj(x.table);
  const others = Array.isArray(t.others) ? t.others : [];
  const shoe = obj(x.shoe);
  const bankroll = num(x.bankroll, 0, BIG, BUY_IN);
  const round = readRound(x.round);
  return {
    settings: {
      speed: one(s.speed, ['relaxed', 'normal', 'fast', 'instant'], d.settings.speed),
      sound: bool(s.sound, true),
      volume: num(s.volume, 0, 1, d.settings.volume),
      motion: one(s.motion, ['system', 'full', 'reduced'], 'system'),
      quality: one(s.quality, ['auto', 'high', 'medium', 'low'], 'auto'),
      coach: one(s.coach, ['hint', 'grade', 'off'], d.settings.coach),
      showMistakes: bool(s.showMistakes, true),
    },
    table: {
      userSeat: int(t.userSeat, 1, SEATS, d.table.userSeat),
      count: int(t.count, 0, MAX_OTHERS, d.table.count),
      others: d.table.others.map((def, i) => {
        const o = obj(others[i]);
        return { skill: one(o.skill, ['expert', 'solid', 'casual', 'beginner', 'custom'], def.skill), custom: num(o.custom, 0, MAX_RATE, def.custom) };
      }),
    },
    bankroll,
    bet: readBet(x.bet, d.bet),
    shoe: Number.isInteger(shoe.seed) && int(shoe.pos, 1, SHOE_SIZE, 0) ? { seed: shoe.seed as number, pos: shoe.pos as number } : null,
    round,
    stats: readStats(x.stats, bankroll),
    tier: x.tier === null || x.tier === undefined ? null : one(x.tier, ['high', 'medium', 'low'], 'medium'),
    welcomed: bool(x.welcomed, false),
  };
}

const readBet = (x: unknown, otherwise: number): number => {
  const b = int(x, MIN_BET, MAX_BET, otherwise);
  return b % MIN_BET ? otherwise : b;
};

function readRound(x: unknown): SavedRound | null {
  const r = obj(x);
  if (!Array.isArray(r.seats) || !Array.isArray(r.actions)) return null;
  const seats: SeatInit[] = [];
  for (const raw of r.seats) {
    const s = obj(raw);
    const seat = int(s.seat, 1, SEATS, 0);
    const bet = readBet(s.bet, 0);
    if (!seat || !bet || seats.some((o) => o.seat === seat)) return null;
    if (s.rate === null) seats.push({ seat, bet, rate: null, funds: num(s.funds, 0, BIG, 0) });
    else seats.push({ seat, bet, rate: num(s.rate, 0, MAX_RATE, 0) });
  }
  if (seats.filter((s) => s.rate === null).length !== 1) return null;
  const start = int(r.start, 1, SHOE_SIZE - 1, 0);
  if (!start || !Number.isInteger(r.shoeSeed) || !Number.isInteger(r.playerSeed)) return null;
  if (!r.actions.every((a) => ACTIONS.includes(a as Action))) return null;
  const hinted = Array.isArray(r.hinted) ? r.hinted : [];
  return {
    shoeSeed: r.shoeSeed as number,
    start,
    seats,
    playerSeed: r.playerSeed as number,
    insurance: typeof r.insurance === 'boolean' ? r.insurance : null,
    actions: r.actions as Action[],
    hintedInsurance: bool(r.hintedInsurance, false),
    hinted: r.actions.map((_, i) => hinted[i] === true),
  };
}

function readStats(x: unknown, bankroll: number): Stats {
  const d = emptyStats(bankroll);
  const s = obj(x);
  const count = (k: keyof Stats) => int(s[k], 0, BIG, 0);
  const slips: Record<string, Slip> = {};
  for (const [k, raw] of Object.entries(obj(s.slips))) {
    const v = obj(raw);
    const n = int(v.n, 1, BIG, 0);
    if (n && typeof v.label === 'string' && TOOK.includes(v.took as never) && TOOK.includes(v.correct as never)) {
      slips[k] = { label: v.label.slice(0, 60), took: v.took as Slip['took'], correct: v.correct as Slip['correct'], n };
    }
  }
  const history = Array.isArray(s.history) ? s.history.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).slice(-HISTORY_MAX) : [];
  const o = obj(s.others);
  return {
    ...d,
    rounds: count('rounds'),
    wins: count('wins'),
    losses: count('losses'),
    pushes: count('pushes'),
    blackjacks: count('blackjacks'),
    streak: int(s.streak, -BIG, BIG, 0),
    bestStreak: count('bestStreak'),
    worstStreak: int(s.worstStreak, -BIG, 0, 0),
    wagered: num(s.wagered, 0, BIG, 0),
    net: num(s.net, -BIG, BIG, 0),
    decisions: count('decisions'),
    correct: Math.min(count('correct'), count('decisions')),
    hinted: count('hinted'),
    slips,
    history: history.length ? history : d.history,
    historyStep: int(s.historyStep, 1, BIG, 1),
    historySkip: int(s.historySkip, 0, BIG, 0),
    others: { same: int(o.same, 0, BIG, 0), better: int(o.better, 0, BIG, 0), worse: int(o.worse, 0, BIG, 0) },
  };
}

const KEY = 'blackjack/save/2';
/**
 * Where the first release saved, in the same format. Read until there is a newer save, never written:
 * a page still running that release saves here without checking, and must not be able to undo this one.
 */
const FIRST_KEY = 'blackjack/save/1';
const readRaw = () => localStorage.getItem(KEY) ?? localStorage.getItem(FIRST_KEY);

/** The whole save is one value, so a finished round is stored all at once or not at all. */
export class Store {
  readonly data: Save;
  /** False when the browser refuses storage, e.g. some private windows. */
  saving = true;
  /** Called instead of saving when another copy of the game has saved since this one last did. */
  onStale: () => void = () => {};
  /** What storage held when this copy last read or wrote it. */
  private seen: string | null = null;

  constructor() {
    try {
      this.seen = readRaw();
    } catch {
      this.saving = false;
    }
    this.data = readSave(this.seen);
  }

  /**
   * True when another tab, or a page brought back by the Back button, has left this copy behind.
   * A save that has been cleared is not newer, so this copy may write it again.
   */
  get stale(): boolean {
    try {
      const now = readRaw();
      return now !== null && now !== this.seen;
    } catch {
      return false;
    }
  }

  /** Never replaces progress this copy has not seen: one old page would undo every round since. */
  write(): void {
    if (this.stale) return this.onStale();
    const next = JSON.stringify(this.data);
    try {
      localStorage.setItem(KEY, next);
      this.seen = next;
      this.saving = true;
    } catch {
      this.saving = false;
    }
  }
}
