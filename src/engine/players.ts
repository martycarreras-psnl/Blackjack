import { Rng } from './rng.ts';
import type { Action, Legal, Situation } from './strategy.ts';
import { RATE_TABLE } from './rateTable.ts';

/** How simulated players go wrong. Every slip listed here is one people really make. */

export type SkillId = 'expert' | 'solid' | 'casual' | 'beginner' | 'custom';
export const SKILLS: Record<Exclude<SkillId, 'custom'>, { label: string; rate: number }> = {
  expert: { label: 'Expert', rate: 0 },
  solid: { label: 'Solid', rate: 0.05 },
  casual: { label: 'Casual', rate: 0.15 },
  beginner: { label: 'Beginner', rate: 0.3 },
};
export const MAX_RATE = 0.5;

interface Slip {
  action: Action;
  /** Close calls that even decent players get wrong. */
  close: number;
  /** Blunders; these fade in only as the overall mistake rate rises. */
  gross: number;
}

/** Plausible wrong moves in a situation, with how tempting each one is. */
export function slips(s: Situation, legal: Legal, correct: Action): Slip[] {
  const out: Slip[] = [];
  const add = (action: Action, close: number, gross: number) => {
    if (action !== correct && legal[action] && !out.some((x) => x.action === action)) out.push({ action, close, gross });
  };
  const { total, soft, pair, up } = s;
  const strong = up === 1 || up >= 7;

  if (pair && legal.split) {
    if (pair === 1) add('hit', 0.15, 0.6);
    else if (pair === 8) {
      add('stand', strong ? 0.25 : 0.3, 0.3);
      if (strong) add('hit', 0.4, 0.2);
      if (strong) add('surrender', 0.3, 0);
    } else if (pair === 10) add('split', up >= 4 && up <= 6 ? 0.12 : 0.02, 0.35);
    else if (pair === 9) add(correct === 'split' ? 'stand' : 'split', 0.7, 0.2);
    else if (pair === 5) add('split', 0.04, 0.35);
    else if (pair === 4) add(correct === 'split' ? 'hit' : 'split', 0.45, 0.35);
    else if (correct === 'split') {
      add('hit', 0.5, 0.25);
      if (pair >= 6) add('stand', 0.3, 0.25);
    } else add('split', 0.45, 0.45);
  }

  if (soft) {
    if (total >= 20) add('double', 0, up >= 4 && up <= 6 ? 0.25 : 0.03);
    else if (total === 19) {
      add('double', up === 5 || up === 6 ? 0.3 : 0, 0.15);
      add('hit', 0, 0.15);
    } else if (total === 18) {
      add('stand', 0.9, 0.1);
      add('hit', strong ? 0.3 : 0.15, 0.25);
    } else if (total === 17) {
      add('stand', 0.6, 0.5);
      if (correct === 'double') add('hit', 0.6, 0);
    } else {
      if (correct === 'double') add('hit', 0.7, 0.1);
      else if (up >= 3 && up <= 6) add('double', 0.3, 0.3);
      add('stand', 0.03, total >= 15 ? 0.35 : 0.12);
    }
    return out;
  }

  if (total >= 18) return out;
  if (total === 17) {
    add('hit', strong ? 0.12 : 0.02, strong ? 0.4 : 0.05);
    if (up === 1 || up === 10) add('surrender', 0.2, 0);
  } else if (total >= 12) {
    if (correct === 'stand') {
      // "I can't stand on that": hitting 13 against a 6.
      add('hit', total === 12 ? 0.6 : total === 13 ? 0.4 : 0.25, 0.5);
    } else {
      // "I'll only bust": standing on 16 against a 10.
      add('stand', total >= 16 ? 0.7 : total === 15 ? 0.5 : total === 12 ? (up <= 3 && up > 1 ? 0.7 : 0.12) : 0.3, 0.5);
      if (correct === 'surrender') add('hit', 0.9, 0.1);
      else if (total >= 14 && (up >= 9 || up === 1)) add('surrender', 0.3, 0.05);
    }
  } else if (total >= 9) {
    if (correct === 'double') add('hit', total === 9 ? 0.7 : total === 10 ? 0.5 : 0.4, 0.4);
    else if (total >= 10) add('double', 0.6, 0.2);
    else add('double', 0.35, 0.3);
  } else {
    add('double', total === 8 && up >= 4 && up <= 6 ? 0.35 : 0, total === 8 ? 0.25 : total >= 6 ? 0.06 : 0);
  }
  return out;
}

const grossness = (rate: number): number => Math.min(1, rate / 0.3);

/**
 * Some decisions have no believable mistake (nobody hits a hard 20), so a raw
 * per-decision chance would undershoot the promised rate. RATE_TABLE, produced by
 * `npm run calibrate`, maps the promised share of all decisions to the pressure needed.
 */
function pressure(rate: number): number {
  if (rate <= 0) return 0;
  const x = Math.min(rate, MAX_RATE) / 0.05;
  const i = Math.min(Math.floor(x), RATE_TABLE.length - 2);
  const a = RATE_TABLE[i]!;
  return a + (RATE_TABLE[i + 1]! - a) * (x - i);
}

/** Chance of slipping for a given temptation. Saturates, so strong temptations never become certain. */
const slipChance = (temptation: number, k: number): number => 1 - Math.exp(-k * temptation);

export interface SlipOptions {
  /** Overrides the calibrated pressure; used only by the calibration script. */
  pressure?: number;
}

/** Returns the action a player of this mistake rate takes. */
export function decide(s: Situation, legal: Legal, correct: Action, rate: number, rng: Rng, opts: SlipOptions = {}): Action {
  const roll = rng.next();
  const pick = rng.next();
  if (rate <= 0) return correct;
  const k = opts.pressure ?? pressure(rate);
  const g = grossness(rate);
  const options = slips(s, legal, correct);
  let sum = 0;
  for (const o of options) sum += o.close + o.gross * g;
  if (sum <= 0 || roll >= slipChance(sum, k)) return correct;
  let t = pick * sum;
  for (const o of options) {
    t -= o.close + o.gross * g;
    if (t < 0) return o.action;
  }
  return options[options.length - 1]!.action;
}

/** Basic strategy always declines insurance; taking it is the mistake. */
export function takesInsurance(hasBlackjack: boolean, rate: number, rng: Rng, opts: SlipOptions = {}): boolean {
  const roll = rng.next();
  if (rate <= 0) return false;
  return roll < slipChance((hasBlackjack ? 0.9 : 0.5) + 0.2 * grossness(rate), opts.pressure ?? pressure(rate));
}
