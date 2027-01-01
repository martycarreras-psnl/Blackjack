import { cardName, handTotal, type Card } from '../engine/cards.ts';
import { actionValues, explain } from '../engine/odds.ts';
import { replayCorrected, startRound, type Counterfactual, type RoundRecord } from '../engine/replay.ts';
import { Rng, randomSeed } from '../engine/rng.ts';
import type { Round, RoundEvent, SeatInit, Waiting } from '../engine/round.ts';
import { Shoe, SHOE_SIZE } from '../engine/shoe.ts';
import { basicStrategy, situationOf, upLabel, type Action } from '../engine/strategy.ts';
import { CHARACTERS } from '../scene/figures.ts';
import type { Guest, Stage } from '../scene/stage.ts';
import { money } from '../ui/dom.ts';
import type { Button, Hud, Message } from '../ui/hud.ts';
import type { Sounds } from './sound.ts';
import { emptyStats, record, restartHistory, type Decision } from './stats.ts';
import { BUY_IN, MAX_BET, MIN_BET, rateOf, seatOthers, type SavedRound, type Store } from './store.ts';
import { capital, INSURANCE_WHY, MOVE, spot } from './words.ts';

const SPEED = { relaxed: 0.65, normal: 1, fast: 1.9, instant: 1 } as const;
const CHIP_VALUES = [5, 25, 100, 500];
const OTHER_BETS = [25, 10, 50, 15, 100, 25];
const KEY: Record<Action, string> = { hit: 'h', stand: 's', double: 'd', split: 'p', surrender: 'r' };

class Abandoned extends Error {}

export interface ReplayView {
  record: RoundRecord;
  round: Round;
  result: Counterfactual;
  /** Name for a seat: "You" or a character. */
  name(seat: number): string;
}

/** Runs the table: betting, playing a round through the stage, and keeping the books. */
export class Game {
  private readonly stage: Stage;
  private readonly hud: Hud;
  private readonly sounds: Sounds;
  private readonly store: Store;
  private readonly showReplay: (v: ReplayView) => void;
  private shoe: Shoe;
  private phase: 'bet' | 'round' | 'result' | 'replay' = 'bet';
  private bet = 0;
  private chips: number[] = [];
  /** Money on the felt and not in your stack, as the animation has it so far. */
  private onTable = 0;
  private returned = 0;
  private run = 0;
  private cancel: (() => void) | null = null;
  private current: Promise<void> = Promise.resolve();
  private skipping = false;
  private tableChanged = false;
  private busy = false;
  private seated = new Map<number, string>();
  private grade: Message | null = null;
  private view: ReplayView | null = null;

  constructor(o: { stage: Stage; hud: Hud; sounds: Sounds; store: Store; showReplay: (v: ReplayView) => void }) {
    this.stage = o.stage;
    this.hud = o.hud;
    this.sounds = o.sounds;
    this.store = o.store;
    this.showReplay = o.showReplay;
    const s = this.data.shoe;
    this.shoe = new Shoe(s?.seed ?? randomSeed());
    if (s) this.shoe.pos = s.pos;
    this.stage.onSound = (c) => this.sounds.play(c);
  }

  private get data() {
    return this.store.data;
  }

  get inRound(): boolean {
    return this.phase === 'round';
  }

  start(): void {
    this.applySettings();
    this.stage.setShoe(this.shoe.pos, SHOE_SIZE);
    const saved = this.data.round;
    if (saved) this.launch(() => this.resume(saved));
    else this.openBetting();
  }

  applySettings(): void {
    const s = this.data.settings;
    this.stage.clock.speed = SPEED[s.speed];
    this.stage.clock.instant = s.speed === 'instant' || this.skipping;
    this.stage.motion = s.motion === 'full' || (s.motion === 'system' && !matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.stage.showMistakes = s.showMistakes;
    this.sounds.enabled = s.sound;
    this.sounds.volume = s.volume;
    this.hud.setSound(s.sound);
    this.stage.setQuality(s.quality);
    this.stage.invalidate();
  }

  /** Called after the table set-up changes. Takes effect between rounds. */
  tableUpdated(): void {
    this.tableChanged = true;
    if (this.phase === 'bet') this.openBetting();
  }

  resetBankroll(): void {
    this.data.bankroll = BUY_IN;
    this.data.round = null;
    this.data.bet = Math.min(this.data.bet, 25);
    restartHistory(this.data.stats, BUY_IN);
    this.store.write();
    this.abandon();
  }

  resetStats(): void {
    this.data.stats = emptyStats(this.data.bankroll);
    this.store.write();
  }

  /** Stops whatever is happening and returns to betting. */
  private abandon(): void {
    this.run++;
    this.cancel?.();
    this.reshow = null;
    this.stage.clock.instant = true;
    this.stage.clock.finish();
    void this.current.then(async () => {
      await this.stage.clear(true);
      this.skipping = false;
      this.applySettings();
      this.openBetting();
    });
  }

  private launch(job: () => Promise<void>): void {
    this.current = job().catch((e: unknown) => {
      if (!(e instanceof Abandoned)) throw e;
    });
  }

  // ---------------------------------------------------------------- betting

  private seatTable(): void {
    this.tableChanged = false;
    const t = this.data.table;
    const others = seatOthers(t);
    const guests: Guest[] = [...others, { seat: t.userSeat, character: null }];
    this.seated = new Map(others.map((o) => [o.seat, CHARACTERS[o.character]!.name]));
    this.stage.setGuests(guests, t.userSeat);
  }

  private openBetting(message?: Message): void {
    this.phase = 'bet';
    this.view = null;
    this.onTable = this.returned = 0;
    this.hud.banner(null);
    if (this.tableChanged || !this.seated.size) this.seatTable();
    this.setBet(Math.min(this.data.bet, this.affordable()));
    this.chips = [];
    this.showBetting(message);
  }

  private affordable(): number {
    return Math.min(MAX_BET, Math.floor(this.data.bankroll / MIN_BET) * MIN_BET);
  }

  private setBet(amount: number): void {
    this.bet = amount;
    this.stage.setUserBet(amount);
    this.hud.setPurse(this.data.bankroll - amount, amount);
  }

  private showBetting(message?: Message): void {
    if (this.affordable() < MIN_BET) {
      this.hud.setMessage({ title: 'You are out of chips', body: `It is play money, so start again with ${money(BUY_IN)} whenever you like.` });
      this.hud.setControls('choice', [{ id: 'rebuy', label: `Start again with ${money(BUY_IN)}`, kind: 'primary', keys: ['Enter', ' '], run: () => this.resetBankroll() }]);
      return;
    }
    const most = this.affordable();
    this.hud.setMessage(
      message ?? {
        title: this.bet ? 'Place your bet' : 'Add chips to bet',
        body: this.bet >= most ? (most === MAX_BET ? `${money(MAX_BET)} is the table maximum.` : 'That is everything you have.') : `${money(MIN_BET)} to ${money(MAX_BET)}`,
      },
    );
    const change = (to: number, sound = true) => {
      if (sound) this.sounds.play('chip');
      this.setBet(to);
      this.showBetting();
    };
    this.hud.setControls('bet', [
      ...CHIP_VALUES.map((v, i): Button => ({
        id: `chip${v}`,
        label: String(v),
        kind: 'chip',
        value: v,
        keys: [String(i + 1)],
        cap: String(i + 1),
        disabled: this.bet + v > most,
        run: () => {
          this.chips.push(v);
          change(this.bet + v);
        },
      })),
      { id: 'clear', label: 'Clear', kind: 'quiet', keys: ['c'], cap: 'C', disabled: !this.bet, run: () => ((this.chips = []), change(0)) },
      { id: 'undo', label: 'Undo', kind: 'quiet', keys: ['z', 'Backspace'], cap: 'Z', disabled: !this.chips.length, run: () => change(this.bet - this.chips.pop()!) },
      { id: 'deal', label: 'Deal', kind: 'primary', keys: [' ', 'Enter'], disabled: !this.bet, run: () => this.deal() },
    ]);
  }

  private deal(): void {
    this.data.bet = this.bet;
    this.launch(() => this.newRound());
  }

  // ---------------------------------------------------------------- a round

  private async newRound(): Promise<void> {
    this.phase = 'round';
    const run = this.run;
    if (this.shoe.needsShuffle) {
      this.shoe = new Shoe(randomSeed());
      this.data.shoe = { seed: this.shoe.seed, pos: this.shoe.pos };
      this.working('Shuffling six decks', false);
      await this.stage.shuffle(SHOE_SIZE);
      this.check(run);
    }
    const t = this.data.table;
    const playerSeed = randomSeed();
    const wobble = new Rng(playerSeed, 77);
    const seats: SeatInit[] = seatOthers(t).map((o) => ({
      seat: o.seat,
      bet: OTHER_BETS[o.character]! * [1, 1, 2][wobble.int(3)]!,
      rate: rateOf(t.others[o.character]!),
    }));
    seats.push({ seat: t.userSeat, bet: this.bet, rate: null, funds: this.data.bankroll - this.bet });
    const saved: SavedRound = { shoeSeed: this.shoe.seed, start: this.shoe.pos, seats, playerSeed, insurance: null, actions: [], hintedInsurance: false, hinted: [] };
    this.data.round = saved;
    this.store.write();
    await this.playRound(saved);
  }

  /** Rebuilds the table after a reload by replaying the recorded decisions. */
  private async resume(saved: SavedRound): Promise<void> {
    this.phase = 'round';
    this.seatTable();
    const me = saved.seats.find((s) => s.rate === null)!;
    if (me.seat !== this.data.table.userSeat || saved.seats.length !== this.data.table.count + 1) this.seatForRound(saved);
    if (this.shoe.seed !== saved.shoeSeed) this.shoe = new Shoe(saved.shoeSeed);
    this.shoe.pos = saved.start;
    this.bet = me.bet;
    this.stage.setUserBet(me.bet);
    try {
      await this.playRound(saved, true);
    } catch (e) {
      if (e instanceof Abandoned) throw e;
      // A save from another version may not replay; give the bet back rather than get stuck.
      console.error(e);
      this.data.round = null;
      this.store.write();
      await this.stage.clear(true);
      this.openBetting({ title: 'Your last hand could not be restored', body: 'The bet is back in your stack.' });
    }
  }

  private seatForRound(saved: SavedRound): void {
    const others = saved.seats.filter((s) => s.rate !== null).map((s, character) => ({ seat: s.seat, character }));
    const me = saved.seats.find((s) => s.rate === null)!.seat;
    this.seated = new Map(others.map((o) => [o.seat, CHARACTERS[o.character]!.name]));
    this.stage.setGuests([...others, { seat: me, character: null }], me);
    this.tableChanged = true;
  }

  private async playRound(saved: SavedRound, restoring = false): Promise<void> {
    const run = this.run;
    const { stage, hud } = this;
    const events: RoundEvent[] = [];
    const rec: RoundRecord = { shoe: this.shoe, start: saved.start, seats: saved.seats, playerSeed: saved.playerSeed };
    const round = startRound(rec, (e) => events.push(e));
    const me = saved.seats.find((s) => s.rate === null)!;
    this.grade = null;
    this.onTable = me.bet;
    this.returned = 0;
    this.purse();
    if (restoring) stage.clock.instant = true;
    else this.working('Dealing');
    await stage.openRound(saved.seats.slice().sort((a, b) => a.seat - b.seat));
    this.check(run);

    let waiting: Waiting = round.run();
    let taken = 0;
    while (waiting !== 'done') {
      // Decisions already on record, then live ones.
      if (waiting === 'insurance' && saved.insurance !== null) {
        waiting = round.insure(saved.insurance);
        continue;
      }
      if (waiting === 'action' && taken < saved.actions.length) {
        waiting = round.act(saved.actions[taken++]!);
        continue;
      }
      await this.perform(events, me.seat, run);
      this.endSkip();
      if (waiting === 'insurance') {
        const take = await this.askInsurance(round, me.bet, saved);
        this.check(run);
        saved.insurance = take;
        this.store.write();
        waiting = round.insure(take);
      } else {
        const action = await this.askAction(round, saved);
        this.check(run);
        saved.actions.push(action);
        taken++;
        this.store.write();
        waiting = round.act(action);
      }
    }
    await this.perform(events, me.seat, run);
    this.endSkip();
    this.finish(rec, round, saved);
    hud.say(this.spokenResult(round, me.seat));
  }

  private check(run: number): void {
    if (run !== this.run) throw new Abandoned();
  }

  private purse(): void {
    this.hud.setPurse(this.data.bankroll - this.onTable + this.returned, this.onTable - this.returned > 0 || this.phase === 'round' ? this.onTable : 0);
  }

  /** Plays queued engine events on the table, keeping the money display in step. */
  private async perform(events: RoundEvent[], me: number, run: number, live = true): Promise<void> {
    for (const e of events.splice(0)) {
      if (e.t === 'turn' && e.seat !== me) this.working(`${this.seated.get(e.seat) ?? 'Player'} is playing`);
      else if (e.t === 'reveal') this.working(this.dealerStatus());
      await this.stage.play(e);
      if (run !== this.run) throw new Abandoned();
      if (!live) continue;
      if (e.t === 'double' && e.seat === me) this.onTable += e.bet / 2;
      else if (e.t === 'split' && e.seat === me) this.onTable += e.bet;
      else if (e.t === 'insurance' && e.seat === me) this.onTable += e.amount;
      else if (e.t === 'insuranceSettle' && e.seat === me) this.returned += e.net > 0 ? e.net * 1.5 : 0;
      else if (e.t === 'settle' && e.result.seat === me) this.returned += e.result.bet + e.result.net;
      else continue;
      this.purse();
    }
    await this.stage.settled();
    this.check(run);
  }

  private dealerStatus(): string {
    return 'Dealer’s turn';
  }

  /** Shows that the table is busy, with a way to jump to the next decision. */
  private working(title: string, skippable = true): void {
    this.busy = true;
    this.hud.setMessage(this.grade ?? { title });
    if (this.data.settings.speed === 'instant' || this.skipping || !skippable) this.hud.setControls('busy', []);
    else this.hud.setControls('busy', [{ id: 'skip', label: 'Skip ahead', kind: 'quiet', keys: [' ', 'Enter'], run: () => this.skip() }]);
  }

  private skip(): void {
    this.skipping = true;
    this.stage.clock.instant = true;
    this.stage.clock.finish();
    this.hud.setControls('busy', []);
  }

  private endSkip(): void {
    this.busy = false;
    this.skipping = false;
    this.applySettings();
  }

  // ---------------------------------------------------------------- decisions

  private ask<T>(show: (choose: (v: T) => void) => void): Promise<T> {
    return new Promise((resolve, reject) => {
      this.cancel = () => reject(new Abandoned());
      show((v) => {
        this.cancel = null;
        resolve(v);
      });
    });
  }

  private askInsurance(round: Round, bet: number, saved: SavedRound): Promise<boolean> {
    return this.ask((choose) => {
      const render = () => {
        const hint = this.data.settings.coach === 'hint';
        if (hint) saved.hintedInsurance = true;
        const pick = (take: boolean) => {
          this.reshow = null;
          const graded = this.data.settings.coach === 'grade';
          if (graded) this.grade = take ? { title: 'Declining was better', body: INSURANCE_WHY, tone: 'bad' } : { title: 'Right: no insurance', body: INSURANCE_WHY, tone: 'good' };
          this.sounds.play('tap');
          this.hud.freeze();
          choose(take);
        };
        this.hud.setMessage({ title: 'Insurance?', body: hint ? `Decline. ${INSURANCE_WHY}` : `Costs ${money(bet / 2)} and pays 2 to 1 if the dealer has blackjack.` });
        this.hud.setControls('choice', [
          { id: 'decline', label: 'No thanks', kind: 'play', keys: ['n'], cap: 'N', recommended: hint, run: () => pick(false) },
          { id: 'insure', label: `Insure for ${money(bet / 2)}`, kind: 'plain', keys: ['y'], cap: 'Y', run: () => pick(true) },
        ]);
      };
      this.reshow = render;
      render();
      this.hud.say(`${this.spokenHand(round)} The dealer shows an ace. Insurance?`);
    });
  }

  /** Redraws the current question, e.g. after the coach setting changes. */
  private reshow: (() => void) | null = null;

  refresh(): void {
    this.reshow?.();
  }

  private askAction(round: Round, saved: SavedRound): Promise<Action> {
    const { hand, seat } = round.active!;
    const legal = round.legal();
    const s = situationOf(hand.cards, round.upcard);
    const best = basicStrategy(s, legal);
    const why = explain(s, legal, best);
    const values = actionValues(s, legal);
    const index = saved.actions.length;
    return this.ask((choose) => {
      const render = () => {
        const mode = this.data.settings.coach;
        const hint = mode === 'hint';
        saved.hinted[index] = saved.hinted[index] === true || hint;
        const pick = (a: Action) => {
          this.reshow = null;
          this.grade =
            this.data.settings.coach !== 'grade'
              ? null
              : a === best
                ? { title: `${MOVE[a]} was right`, body: why, tone: 'good' }
                : { title: `${MOVE[best]} was better`, body: why, tone: 'bad' };
          this.hud.freeze();
          choose(a);
        };
        const which = seat.hands.length > 1 ? `Hand ${seat.hands.indexOf(hand) + 1} of ${seat.hands.length}: ` : '';
        const title = capital(`${which}${spot(s)}`);
        if (hint) this.hud.setMessage({ title: `${title}: ${MOVE[best].toLowerCase()}`, body: why, tone: 'gold' });
        else if (mode === 'grade' && this.grade) this.hud.setMessage({ title, lead: `${this.grade.title}.`, body: this.grade.body ?? '', ...(this.grade.tone && { tone: this.grade.tone }) });
        else this.hud.setMessage({ title, body: which ? '' : 'Your turn' });
        const button = (id: Action, kind: 'play' | 'plain'): Button => ({
          id,
          label: MOVE[id],
          kind,
          keys: [KEY[id]],
          cap: KEY[id].toUpperCase(),
          recommended: hint && id === best,
          ...(hint && { sub: `avg ${values[id]! >= 0 ? '+' : ''}${money(Math.round(values[id]! * hand.bet * 100) / 100)}` }),
          run: () => pick(id),
        });
        this.hud.setControls('play', [button('hit', 'play'), button('stand', 'play'), ...(['double', 'split', 'surrender'] as const).filter((a) => legal[a]).map((a) => button(a, 'plain'))]);
      };
      this.reshow = render;
      render();
      this.hud.say(`${this.spokenHand(round)} Dealer shows ${upLabel(s.up)}. Your options: ${(Object.keys(legal) as Action[]).filter((a) => legal[a]).join(', ')}.`);
    });
  }

  // ---------------------------------------------------------------- afterwards

  private finish(rec: RoundRecord, round: Round, saved: SavedRound): void {
    const d = this.data;
    const me = round.userSeat!;
    const net = round.net(me.seat);
    const result = round.mistakes.length ? replayCorrected(rec, round) : null;
    const decisions: Decision[] = round.userDecisions.map((u, i) => ({ label: spot(u.situation), took: u.action, correct: u.correct, hinted: saved.hinted[i] === true }));
    if (saved.insurance !== null) decisions.unshift({ label: 'Dealer shows an ace', took: saved.insurance ? 'insurance' : 'no insurance', correct: 'no insurance', hinted: saved.hintedInsurance });

    d.bankroll += net;
    d.round = null;
    this.shoe.pos = round.draw.pos;
    d.shoe = { seed: this.shoe.seed, pos: this.shoe.pos };
    record(d.stats, {
      net,
      wagered: me.hands.reduce((a, h) => a + h.bet, me.insurance),
      blackjack: round.results.some((r) => r.seat === me.seat && r.outcome === 'blackjack'),
      bankroll: d.bankroll,
      decisions,
      ...(result && { correctedNet: result.replayNet }),
    });
    this.store.write();

    this.stage.setShoe(this.shoe.pos, SHOE_SIZE);
    this.phase = 'result';
    this.onTable = this.returned = 0;
    this.hud.setPurse(d.bankroll, 0);
    const natural = round.results.some((r) => r.seat === me.seat && r.outcome === 'blackjack');
    this.sounds.play(natural && net > 0 ? 'blackjack' : net > 0 ? 'win' : net < 0 ? 'lose' : 'push');
    this.view = result && { record: rec, round, result, name: (seat) => (seat === me.seat ? 'You' : (this.seated.get(seat) ?? `Seat ${seat}`)) };
    this.showResult(round, net, natural, decisions);
  }

  private showResult(round: Round, net: number, natural: boolean, decisions: readonly Decision[]): void {
    const me = round.userSeat!;
    const busted = me.hands.every((h) => h.bust);
    const gaveUp = me.hands.every((h) => h.surrendered);
    const title =
      net > 0
        ? `${natural ? 'Blackjack! ' : ''}You win ${money(net)}`
        : net < 0
          ? `${busted ? 'Bust. ' : gaveUp ? 'Surrendered. ' : round.dealerBlackjack ? 'Dealer blackjack. ' : ''}You lose ${money(-net)}`
          : 'Push. Your bet comes back';
    this.hud.setMessage({ title, body: this.coachSummary(decisions, round), ...(net && { tone: net > 0 ? (natural ? 'gold' : 'good') : 'bad' }) });
    this.resultControls();
  }

  private coachSummary(decisions: readonly Decision[], round: Round): string {
    if (this.data.settings.coach !== 'grade') return '';
    const wrong = decisions.filter((d) => d.took !== d.correct);
    if (!decisions.length) return '';
    if (!wrong.length) return decisions.length === 1 ? 'You played it by the book.' : `All ${decisions.length} decisions by the book.`;
    const last = wrong[wrong.length - 1]!;
    if (last.took === 'insurance') return `Insurance was the mistake. ${INSURANCE_WHY}`;
    const u = round.userDecisions.findLast((x) => x.action !== x.correct)!;
    return `${capital(last.label)}: ${MOVE[last.correct].toLowerCase()} was better. ${explain(u.situation, u.legal, u.correct)}`;
  }

  private resultControls(): void {
    const next = Math.min(this.bet || this.data.bet, this.affordable());
    const list: Button[] = [];
    if (this.view) list.push({ id: 'replay', label: 'Mistake replay', kind: 'plain', keys: ['v'], cap: 'V', run: () => this.view && this.showReplay(this.view) });
    if (next >= MIN_BET) {
      list.push({ id: 'change', label: 'Change bet', kind: 'plain', keys: ['b'], cap: 'B', run: () => this.launch(() => this.clearThen(() => this.openBetting())) });
      list.push({
        id: 'again',
        label: `Deal ${money(next)}`,
        kind: 'primary',
        keys: [' ', 'Enter'],
        run: () =>
          this.launch(async () => {
            await this.clearThen(() => {
              if (this.tableChanged) this.seatTable();
              this.setBet(next);
            });
            await this.newRound();
          }),
      });
    } else list.push({ id: 'broke', label: 'Continue', kind: 'primary', keys: [' ', 'Enter'], run: () => this.launch(() => this.clearThen(() => this.openBetting())) });
    this.hud.setControls('choice', list);
  }

  private async clearThen(next: () => void): Promise<void> {
    const run = this.run;
    this.grade = null;
    this.hud.setMessage({ title: '' });
    this.hud.setControls('busy', []);
    await this.stage.clear();
    this.check(run);
    next();
  }

  /** Plays the corrected round on the table. Nothing is won or lost. */
  watchReplay(v: ReplayView): void {
    this.launch(async () => {
      const run = this.run;
      this.phase = 'replay';
      await this.clearThen(() => {});
      this.hud.banner('Replay with the mistakes corrected');
      const me = v.round.userSeat!;
      this.stage.setShoe(v.record.start, SHOE_SIZE);
      this.working('Dealing the same cards');
      this.stage.setUserBet(me.baseBet);
      await this.stage.openRound(v.record.seats.slice().sort((a, b) => a.seat - b.seat));
      this.check(run);
      await this.perform([...v.result.events], me.seat, run, false);
      this.endSkip();
      const { actualNet, replayNet } = v.result;
      const say = (n: number) => (n > 0 ? `win ${money(n)}` : n < 0 ? `lose ${money(-n)}` : 'push');
      this.hud.setMessage({
        title: actualNet === replayNet ? `Same result: you ${say(replayNet)}` : `Replay: you ${say(replayNet)}`,
        body: `In the real round you ${actualNet > 0 ? `won ${money(actualNet)}` : actualNet < 0 ? `lost ${money(-actualNet)}` : 'pushed'}. Your chips have not changed.`,
      });
      this.stage.setShoe(this.shoe.pos, SHOE_SIZE);
      this.hud.setControls('choice', [
        { id: 'compare', label: 'Compare again', kind: 'plain', keys: ['v'], cap: 'V', run: () => this.showReplay(v) },
        { id: 'back', label: 'Back to the game', kind: 'primary', keys: [' ', 'Enter'], run: () => this.launch(() => this.clearThen(() => this.openBetting())) },
      ]);
    });
  }

  // ---------------------------------------------------------------- spoken text

  private spokenHand(round: Round): string {
    const hand = round.active?.hand ?? round.userSeat!.hands[0]!;
    return `You have ${list(hand.cards)}: ${handTotal(hand.cards).soft ? 'soft ' : ''}${handTotal(hand.cards).total}.`;
  }

  private spokenResult(round: Round, seat: number): string {
    const net = round.net(seat);
    return `Dealer has ${list(round.dealer)}: ${handTotal(round.dealer).total}. ${net > 0 ? `You win ${money(net)}` : net < 0 ? `You lose ${money(-net)}` : 'Push'}. You have ${money(this.data.bankroll)}.`;
  }

  get isBusy(): boolean {
    return this.busy;
  }
}

const list = (cards: readonly Card[]): string => cards.map(cardName).join(', ');
