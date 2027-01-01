import { handTotal, rankLabel, suitOf, type Card } from '../engine/cards.ts';
import { MAX_RATE, SKILLS, type SkillId } from '../engine/players.ts';
import { randomSeed, Rng } from '../engine/rng.ts';
import type { Round } from '../engine/round.ts';
import { basicStrategy } from '../engine/strategy.ts';
import type { ReplayView } from '../app/game.ts';
import { worstSlips, type Stats } from '../app/stats.ts';
import { MAX_OTHERS, randomizeSkills, SEATS, seatOthers, type Settings, type Store, type TableSetup } from '../app/store.ts';
import { capital, did, mistakeText, MOVE } from '../app/words.ts';
import { CHARACTERS } from '../scene/figures.ts';
import { h, icon, money, percent, plural, signed } from './dom.ts';

const portraits = import.meta.glob<string>('../assets/portraits/*.webp', { eager: true, import: 'default' });
const portrait = (c: number): string => portraits[`../assets/portraits/${CHARACTERS[c]!.name.toLowerCase()}.webp`]!;

interface Frame {
  el: HTMLDialogElement;
  close(): void;
}

/** A modal sheet. The browser handles focus trapping, Escape and returning focus. */
function open(title: string, body: (Node | string)[], o: { wide?: boolean; footer?: Node[]; intro?: string; onClose?: () => void } = {}): Frame {
  const id = `d${Math.random().toString(36).slice(2, 8)}`;
  const close = () => el.close();
  const el = h(
    'dialog',
    { class: `sheet${o.wide ? ' wide' : ''}`, 'aria-labelledby': id },
    h(
      'div',
      { class: 'sheet-in' },
      h('header', null, h('div', null, h('h2', { id, tabIndex: -1, autofocus: true }, title), o.intro ? h('p', { class: 'intro' }, o.intro) : null), h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Close', onclick: close }, icon('close'))),
      h('div', { class: 'sheet-body' }, ...body),
      o.footer ? h('footer', null, ...o.footer) : null,
    ),
  );
  el.addEventListener('click', (e) => e.target === el && close());
  el.addEventListener('close', () => {
    el.remove();
    o.onClose?.();
  });
  document.body.append(el);
  el.showModal();
  return { el, close };
}

interface Option<T extends string> {
  value: T;
  label: string;
}
/** A row of mutually exclusive choices, built on real radio buttons. */
function choice<T extends string>(legend: string, options: readonly Option<T>[], value: T | null, pick: (v: T) => void, note?: string, hideLegend = false): HTMLFieldSetElement {
  const name = `r${Math.random().toString(36).slice(2, 8)}`;
  return h(
    'fieldset',
    { class: 'pick' },
    h('legend', hideLegend ? { class: 'sr' } : null, legend),
    h('div', { class: 'segments' }, ...options.map((o) => h('label', null, h('input', { type: 'radio', name, value: o.value, checked: o.value === value, onchange: () => pick(o.value) }), h('span', null, o.label)))),
    note ? h('p', { class: 'note' }, note) : null,
  );
}

function toggle(label: string, value: boolean, set: (v: boolean) => void, note?: string): HTMLElement {
  return h('label', { class: 'toggle' }, h('span', null, label, note ? h('small', null, note) : null), h('input', { type: 'checkbox', role: 'switch', checked: value, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
}

// ------------------------------------------------------------------ table

const SKILL_OPTIONS: readonly Option<SkillId>[] = [...(['expert', 'solid', 'casual', 'beginner'] as const).map((value) => ({ value, label: SKILLS[value].label })), { value: 'custom', label: 'Custom' }];
const rateText = (id: SkillId, custom: number): string => `${Math.round((id === 'custom' ? custom : SKILLS[id].rate) * 100)}%`;

export function openTable(store: Store, o: { welcome: boolean; inRound: boolean; done: (changed: boolean) => void }): void {
  const draft: TableSetup = structuredClone(store.data.table);
  const body = h('div', { class: 'table-setup' });
  let wholeCustom = 0.2;

  const count = h('output', { class: 'count' });
  const fewer = h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Fewer players', onclick: () => setCount(draft.count - 1) }, icon('minus'));
  const more = h('button', { type: 'button', class: 'icon-button', 'aria-label': 'More players', onclick: () => setCount(draft.count + 1) }, icon('plus'));
  const setCount = (n: number) => {
    draft.count = Math.max(0, Math.min(MAX_OTHERS, n));
    draw();
  };

  const plan = h('div', { class: 'seats', role: 'radiogroup', 'aria-label': 'Your seat' });
  const drawSeats = (refocus = false) => {
    const others = new Map(seatOthers(draft).map((x) => [x.seat, x.character]));
    plan.replaceChildren(
      h('div', { class: 'plan-table', 'aria-hidden': 'true' }, h('span', null, 'Dealer')),
      ...Array.from({ length: SEATS }, (_, i) => {
        const seat = i + 1;
        const mine = seat === draft.userSeat;
        const c = others.get(seat);
        const a = ((seat - 4) / 3) * 66 * (Math.PI / 180);
        const el = h(
          'button',
          {
            type: 'button',
            class: `seat${mine ? ' mine' : ''}${c === undefined && !mine ? ' empty' : ''}`,
            role: 'radio',
            'aria-checked': String(mine),
            tabIndex: mine ? 0 : -1,
            'aria-label': `Seat ${seat}${seat === 1 ? ', acts first' : seat === SEATS ? ', acts last' : ''}${c !== undefined ? `, ${CHARACTERS[c]!.name} sits here now` : ''}`,
            onclick: () => pick(seat),
            onkeydown: (e: KeyboardEvent) => {
              // Seat 1 is on the right, so the right arrow goes down in number.
              const step = { ArrowRight: -1, ArrowUp: -1, ArrowLeft: 1, ArrowDown: 1 }[e.key];
              if (!step) return;
              e.preventDefault();
              pick(((draft.userSeat - 1 + step + SEATS) % SEATS) + 1, true);
            },
          },
          mine ? h('b', null, 'You') : c !== undefined ? h('img', { src: portrait(c), alt: '', width: 48, height: 48 }) : h('span', null, String(seat)),
        );
        el.style.left = `${50 - Math.sin(a) * 44}%`;
        el.style.top = `${8 + Math.cos(a) * 62}%`;
        if (mine && refocus) queueMicrotask(() => el.focus());
        return el;
      }),
    );
  };
  const pick = (seat: number, refocus = true) => {
    draft.userSeat = seat;
    drawSeats(refocus);
    drawPlayers();
    seatNote.textContent = seatText();
  };
  const seatText = () => `Seat ${draft.userSeat}. ${draft.userSeat === 1 ? 'You act first.' : draft.userSeat === SEATS ? 'You act last, so everyone’s choices come before yours.' : 'Play runs from right to left.'}`;
  const seatNote = h('p', { class: 'note' });

  const everyone = h('div');
  const drawEveryone = () => {
    const seated = draft.others.slice(0, draft.count);
    const same = seated.length && seated.every((p) => p.skill === seated[0]!.skill && (p.skill !== 'custom' || p.custom === seated[0]!.custom)) ? seated[0]! : null;
    if (same?.skill === 'custom') wholeCustom = same.custom;
    const apply = (skill: SkillId) => {
      for (const p of draft.others) {
        p.skill = skill;
        if (skill === 'custom') p.custom = wholeCustom;
      }
      drawPlayers();
      custom.hidden = skill !== 'custom';
    };
    const custom = slider('Mistakes, everyone', wholeCustom, (v) => {
      wholeCustom = v;
      apply('custom');
    });
    custom.hidden = same?.skill !== 'custom';
    everyone.replaceChildren(choice('Set everyone to', SKILL_OPTIONS, same?.skill ?? null, apply), custom);
  };

  const players = h('ul', { class: 'players' });
  const drawPlayers = () => {
    players.replaceChildren(
      ...seatOthers(draft).map(({ seat, character }) => {
        const p = draft.others[character]!;
        const name = CHARACTERS[character]!.name;
        const rate = h('output', { class: 'rate' }, rateText(p.skill, p.custom));
        const range = slider(`Mistakes, ${name}`, p.custom, (v) => {
          p.custom = v;
          rate.value = rateText(p.skill, v);
          drawEveryoneSoon();
        });
        range.hidden = p.skill !== 'custom';
        const select = h(
          'select',
          {
            'aria-label': `${name}’s skill`,
            onchange: () => {
              p.skill = select.value as SkillId;
              range.hidden = p.skill !== 'custom';
              rate.value = rateText(p.skill, p.custom);
              drawEveryone();
            },
          },
          ...SKILL_OPTIONS.map((s) => h('option', { value: s.value, selected: s.value === p.skill }, s.label)),
        );
        return h('li', null, h('img', { src: portrait(character), alt: '', width: 56, height: 56 }), h('div', { class: 'who' }, h('b', null, name), h('span', null, `Seat ${seat}`)), select, h('div', { class: 'rate-cell' }, rate, h('small', null, 'mistakes')), range);
      }),
    );
  };
  const drawEveryoneSoon = () => {
    if (!everyone.contains(document.activeElement)) drawEveryone();
  };

  const rng = new Rng(randomSeed());
  const drawn = h('p', { class: 'sr', role: 'status' });
  const randomize = h(
    'button',
    {
      type: 'button',
      class: 'btn plain',
      onclick: () => {
        randomizeSkills(draft, rng);
        drawEveryone();
        drawPlayers();
        drawn.textContent = seatOthers(draft).map(({ character }) => `${CHARACTERS[character]!.name}: ${SKILL_OPTIONS.find((s) => s.value === draft.others[character]!.skill)!.label}`).join(', ');
      },
    },
    h('span', { class: 'btn-label' }, icon('dice'), 'Randomize'),
  );

  const skills = h(
    'section',
    { class: 'skills' },
    h('div', { class: 'skills-head' }, h('h3', null, 'How well do they play?'), randomize),
    drawn,
    everyone,
    players,
    h('p', { class: 'note' }, 'The percentage is how often a player departs from basic strategy, with the sort of errors people really make. It can help or hurt you on any one hand, but it does not change your odds over time.'),
  );
  const draw = () => {
    count.value = String(draft.count);
    count.setAttribute('aria-label', plural(draft.count, 'other player'));
    fewer.disabled = draft.count === 0;
    more.disabled = draft.count === MAX_OTHERS;
    seatNote.textContent = seatText();
    drawSeats();
    drawEveryone();
    drawPlayers();
    skills.hidden = draft.count === 0;
  };
  body.append(h('section', { class: 'place' }, h('div', { class: 'stepper' }, h('h3', null, 'Other players'), h('div', null, fewer, count, more)), h('h3', null, 'Your seat'), plan, seatNote), skills);
  draw();

  let saved = false;
  const frame = open(o.welcome ? 'Welcome to the table' : 'Your table', [body], {
    wide: true,
    intro: o.welcome ? `You have ${money(store.data.bankroll)} in play money. Choose who sits with you, and where.` : o.inRound ? 'Changes start with the next round.' : undefined!,
    footer: [
      h(
        'button',
        {
          type: 'button',
          class: 'btn primary',
          onclick: () => {
            saved = JSON.stringify(draft) !== JSON.stringify(store.data.table);
            store.data.table = draft;
            frame.close();
          },
        },
        o.welcome ? 'Take your seat' : 'Save table',
      ),
    ],
    onClose: () => {
      store.data.welcomed = true;
      store.write();
      o.done(saved);
    },
  });
}

function slider(label: string, value: number, set: (v: number) => void): HTMLElement {
  const out = h('output', null, `${Math.round(value * 100)}%`);
  return h(
    'label',
    { class: 'slider' },
    h('span', null, label),
    h('input', {
      type: 'range',
      min: '0',
      max: String(MAX_RATE * 100),
      step: '1',
      value: String(Math.round(value * 100)),
      oninput: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value) / 100;
        out.value = `${Math.round(v * 100)}%`;
        set(v);
      },
    }),
    out,
  );
}

// --------------------------------------------------------------- settings

export function openSettings(store: Store, o: { changed: () => void; preview: () => void; resetBankroll: () => void; install: (() => void) | null; quality: string }): void {
  const s = store.data.settings;
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => {
    s[k] = v;
    store.write();
    o.changed();
  };
  const volume = h(
    'label',
    { class: 'slider' },
    h('span', null, 'Volume'),
    h('input', {
      type: 'range',
      min: '0',
      max: '100',
      value: String(Math.round(s.volume * 100)),
      oninput: (e: Event) => set('volume')(Number((e.target as HTMLInputElement).value) / 100),
      onchange: o.preview,
    }),
  );
  const frame = open('Settings', [
    store.saving ? '' : h('p', { class: 'warning' }, 'This browser is not letting the game save, so progress will be lost when you close it. Private windows often do this.'),
    h(
      'section',
      null,
      choice('Coach', [{ value: 'hint', label: 'Hint first' }, { value: 'grade', label: 'Grade after' }, { value: 'off', label: 'Off' }], s.coach, set('coach'), 'Hint first shows the best move and the average result of each option. Hinted decisions do not count towards your accuracy.'),
      toggle('Mark other players’ mistakes', s.showMistakes, set('showMistakes')),
    ),
    h(
      'section',
      null,
      choice('Animation speed', [{ value: 'relaxed', label: 'Relaxed' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }, { value: 'instant', label: 'Instant' }], s.speed, set('speed')),
      choice('Motion', [{ value: 'system', label: 'Match device' }, { value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }], s.motion, set('motion'), 'Reduced motion places cards without sliding them and keeps the camera and players still.'),
    ),
    h('section', null, toggle('Sound', s.sound, set('sound')), volume),
    h('section', null, choice('Graphics', [{ value: 'auto', label: 'Automatic' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }], s.quality, set('quality'), `Automatic lowers the detail when your device struggles. Now showing: ${o.quality}.`)),
    o.install ? h('section', { class: 'action-row' }, h('div', null, h('b', null, 'Install the game'), h('p', { class: 'note' }, 'Adds it to your home screen or apps, and it works without a connection.')), h('button', { type: 'button', class: 'btn plain', onclick: () => (frame.close(), o.install!()) }, 'Install')) : '',
    h(
      'section',
      { class: 'action-row' },
      h('div', null, h('b', null, 'Chips'), h('p', { class: 'note' }, 'Go back to $1,000 at any time. Your statistics stay.')),
      confirmButton('Reset to $1,000', 'Reset now?', () => {
        frame.close();
        o.resetBankroll();
      }),
    ),
  ]);
}

/** Asks for a second press instead of opening another dialog. */
function confirmButton(label: string, ask: string, run: () => void): HTMLButtonElement {
  let armed = 0;
  const b = h('button', {
    type: 'button',
    class: 'btn plain',
    onclick: () => {
      if (armed) return clearTimeout(armed), run();
      b.textContent = ask;
      b.classList.add('danger');
      armed = window.setTimeout(() => {
        armed = 0;
        b.textContent = label;
        b.classList.remove('danger');
      }, 4000);
    },
  }, label);
  return b;
}

// ------------------------------------------------------------- statistics

export function openStats(store: Store, reset: () => void): void {
  const s = store.data.stats;
  if (!s.rounds) {
    open('Statistics', [h('p', { class: 'none-yet' }, 'Play a few rounds and your results, accuracy and most common mistakes will show up here.')]);
    return;
  }
  const row = (k: string, v: string) => h('div', null, h('dt', null, k), h('dd', null, v));
  const streak = s.streak > 0 ? plural(s.streak, 'win') : s.streak < 0 ? plural(-s.streak, 'loss', 'losses') : 'None';
  const slips = worstSlips(s, 5);
  const o = s.others;
  const affected = o.same + o.better + o.worse;
  const frame = open(
    'Statistics',
    [
      h('section', null, h('h3', null, 'Chips'), chart(s)),
      h(
        'div',
        { class: 'columns' },
        h('section', null, h('h3', null, 'Results'), h('dl', { class: 'ledger' }, row('Rounds', s.rounds.toLocaleString('en-US')), row('Won', `${s.wins.toLocaleString('en-US')} (${percent(s.wins, s.rounds)})`), row('Pushed', `${s.pushes.toLocaleString('en-US')} (${percent(s.pushes, s.rounds)})`), row('Lost', `${s.losses.toLocaleString('en-US')} (${percent(s.losses, s.rounds)})`), row('Blackjacks', s.blackjacks.toLocaleString('en-US')), row('Net result', signed(s.net)), row('Current streak', streak), row('Best streak', plural(s.bestStreak, 'win')), row('Worst streak', plural(-s.worstStreak, 'loss', 'losses')))),
        h(
          'section',
          null,
          h('h3', null, 'Strategy'),
          h('dl', { class: 'ledger' }, row('Accuracy', percent(s.correct, s.decisions)), row('Your decisions', s.decisions.toLocaleString('en-US')), row('Made with a hint', s.hinted.toLocaleString('en-US'))),
          h('h3', null, 'Most frequent mistakes'),
          slips.length
            ? h('ol', { class: 'slips' }, ...slips.map((x) => h('li', null, h('span', null, x.took === 'insurance' ? 'Took insurance' : capital(did(x.took, x.label))), h('small', null, `${MOVE[x.correct]} is better`), h('b', null, `${x.n}×`))))
            : h('p', { class: 'note' }, s.decisions ? 'None so far.' : 'Turn off hints to have your decisions counted.'),
        ),
      ),
      affected
        ? h(
            'section',
            null,
            h('h3', null, 'Other players’ mistakes'),
            h('p', null, `Someone else slipped in ${plural(affected, 'round')}. With correct play from them, your result would have been the same in ${o.same}, better in ${o.better} and worse in ${o.worse}.`),
            h('p', { class: 'note' }, 'Over many rounds the better and worse cases even out. Other people’s play does not change your long-run odds.'),
          )
        : '',
    ],
    {
      wide: true,
      footer: [confirmButton('Clear statistics', 'Clear them now?', () => (frame.close(), reset()))],
    },
  );
}

/** Bankroll over time. Drawn by hand: one line, a base line and two labels. */
function chart(s: Stats): HTMLElement {
  const v = s.history;
  if (v.length < 2) return h('p', { class: 'note' }, `You have ${money(v[0] ?? 0)}. The chart starts after your next round.`);
  const W = Math.max(280, Math.min(640, window.innerWidth - 40)), H = 190, L = 58, R = 12, T = 14, B = 26;
  const lo = Math.min(...v), hi = Math.max(...v);
  const span = Math.max(hi - lo, 50);
  const step = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 1e4, 2e4, 5e4, 1e5, 1e6, 1e7].find((x) => span / x <= 4) ?? 1e8;
  const min = Math.floor(lo / step) * step;
  const max = Math.max(min + step, Math.ceil(hi / step) * step);
  const x = (i: number) => L + (i / (v.length - 1)) * (W - L - R);
  const y = (n: number) => T + (1 - (n - min) / (max - min)) * (H - T - B);
  const ticks: number[] = [];
  for (let t = min; t <= max; t += step) ticks.push(t);
  const line = v.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join('');
  const last = v.length - 1;
  const played = last * s.historyStep;
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Chips over ${plural(played, 'round')}: started at ${money(v[0]!)}, low ${money(lo)}, high ${money(hi)}, now ${money(v[last]!)}">
    ${ticks.map((k) => `<path class="grid" d="M${L} ${y(k)}H${W - R}"/><text x="${L - 8}" y="${y(k) + 4}" text-anchor="end">${money(k)}</text>`).join('')}
    <path class="start" d="M${L} ${y(v[0]!)}H${W - R}"/><path class="line" d="${line}"/><circle cx="${x(last)}" cy="${y(v[last]!)}" r="4"/>
    <text x="${L}" y="${H - 6}">Start</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${plural(played, 'round')}</text></svg>`;
  return h('figure', { class: 'chart' }, t.content.firstElementChild, h('figcaption', null, `Low ${money(lo)}, high ${money(hi)}, now ${money(v[last]!)}`));
}

// ------------------------------------------------------------ mistake replay

const SUIT = ['♠', '♥', '♣', '♦'];
const mini = (c: Card): HTMLElement => h('span', { class: `mini${suitOf(c) % 2 ? ' red' : ''}` }, h('b', null, rankLabel(c)), h('i', null, `${SUIT[suitOf(c)]}\uFE0E`));
const miniHand = (cards: readonly Card[], verdict: string): HTMLElement =>
  h('div', { class: 'mini-hand' }, h('div', { class: 'minis', role: 'img', 'aria-label': cards.map((c) => `${rankLabel(c)} of ${['spades', 'hearts', 'clubs', 'diamonds'][suitOf(c)]}`).join(', ') }, ...cards.map(mini)), h('span', null, verdict));

const total = (c: readonly Card[]): string => String(handTotal(c).total);
const seatHands = (round: Round, seat: number): HTMLElement[] =>
  round.seats.find((x) => x.seat === seat)!.hands.map((x) => miniHand(x.cards, x.surrendered ? `${total(x.cards)}, surrendered` : x.bust ? `${total(x.cards)}, bust` : total(x.cards)));

function column(title: string, round: Round, net: number): HTMLElement {
  return h(
    'section',
    { class: 'compare' },
    h('h3', null, title),
    h('p', { class: `net ${net > 0 ? 'good' : net < 0 ? 'bad' : ''}` }, net > 0 ? `You won ${money(net)}` : net < 0 ? `You lost ${money(-net)}` : 'You pushed'),
    h('h4', null, 'You'),
    ...seatHands(round, round.userSeat!.seat),
    h('h4', null, 'Dealer'),
    miniHand(round.dealer, handTotal(round.dealer).total > 21 ? `${total(round.dealer)}, bust` : total(round.dealer)),
  );
}

export function openReplay(v: ReplayView, watch: () => void): void {
  const { actualNet, replayNet, filledIn } = v.result;
  const say = (n: number) => (n > 0 ? `won ${money(n)}` : n < 0 ? `lost ${money(-n)}` : 'pushed');
  const slips = [...new Set(v.round.mistakes.map((m) => m.seat))];
  const it = v.round.mistakes.length === 1 ? ['the mistake', 'The mistake'] : ['the mistakes', 'The mistakes'];
  const headline =
    actualNet === replayNet
      ? `${it[1]} made no difference to you. You would still have ${say(replayNet)}.`
      : replayNet > actualNet
        ? `This time ${it[0]} cost you. With correct play you would have ${say(replayNet)}, not ${say(actualNet)}.`
        : `This time ${it[0]} helped you. With correct play you would have ${say(replayNet)}, not ${say(actualNet)}.`;
  const frame = open(
    'Mistake replay',
    [
      h('p', { class: 'verdict' }, headline),
      h('div', { class: 'columns' }, column('What happened', v.round, actualNet), column('With correct play', v.result.round, replayNet)),
      h(
        'section',
        null,
        h('h3', null, slips.length === 1 ? 'The mistake' : 'The mistakes'),
        h(
          'ul',
          { class: 'slip-list' },
          ...slips.map((seat) =>
            h(
              'li',
              null,
              ...v.round.mistakes.filter((m) => m.seat === seat).map((m) => h('p', null, h('b', null, mistakeText(v.name(seat), m)), ' ', m.took === 'insurance' ? 'Declining is better.' : `${MOVE[m.correct as keyof typeof MOVE]} is better.`)),
              h('div', { class: 'columns pair' }, h('div', null, ...seatHands(v.round, seat)), h('div', null, ...seatHands(v.result.round, seat))),
            ),
          ),
        ),
      ),
      filledIn ? h('p', null, `Your cards changed, so ${plural(filledIn, 'decision')} in the replay had no match in the real round. The replay played ${filledIn === 1 ? 'it' : 'them'} by the book for you.`) : '',
      h('p', { class: 'note' }, 'The shoe order, bets and your own decisions stay the same. Only the other players change, and each of them plays basic strategy. One hand can swing either way, but other people’s mistakes do not change your long-run odds.'),
    ],
    {
      wide: true,
      footer: [
        h('button', { type: 'button', class: 'btn plain', onclick: () => frame.close() }, 'Close'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => (frame.close(), watch()) }, 'Watch it on the table'),
      ],
    },
  );
}

// ------------------------------------------------------------------ rules

const UPS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 1];
const ALL = { hit: true, stand: true, double: true, split: true, surrender: true };
function strategyTable(title: string, rows: { label: string; total: number; soft: boolean; pair: number | null }[]): HTMLElement {
  const code = { hit: 'H', stand: 'S', double: 'D', split: 'P', surrender: 'R' } as const;
  return h(
    'table',
    { class: 'strategy' },
    h('caption', null, title),
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'You'), ...UPS.map((u) => h('th', { scope: 'col' }, u === 1 ? 'A' : String(u))))),
    h(
      'tbody',
      null,
      ...rows.map((r) =>
        h(
          'tr',
          null,
          h('th', { scope: 'row' }, r.label),
          ...UPS.map((up) => {
            const a = basicStrategy({ total: r.total, soft: r.soft, pair: r.pair, up } as Parameters<typeof basicStrategy>[0], { ...ALL, split: r.pair !== null });
            return h('td', { class: a, title: MOVE[a] }, code[a]);
          }),
        ),
      ),
    ),
  );
}

export function openHelp(): void {
  const keys: [string, string][] = [['H', 'Hit'], ['S', 'Stand'], ['D', 'Double'], ['P', 'Split'], ['R', 'Surrender'], ['Y / N', 'Insurance'], ['1 to 4', 'Add a chip'], ['Z', 'Undo a chip'], ['C', 'Clear the bet'], ['Space', 'Deal, or skip ahead'], ['V', 'Mistake replay'], ['B', 'Change bet'], ['M', 'Mute'], ['?', 'This page']];
  const hard = [17, 16, 15, 14, 13, 12, 11, 10, 9, 8].map((t) => ({ label: t === 17 ? '17+' : t === 8 ? '5–8' : String(t), total: t, soft: false, pair: null }));
  const soft = [20, 19, 18, 17, 16, 15, 14, 13].map((t) => ({ label: `A${t - 11}`, total: t, soft: true, pair: null }));
  const pairs = [1, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((p) => ({ label: p === 1 ? 'AA' : `${p}s`, total: p === 1 ? 12 : p * 2, soft: p === 1, pair: p }));
  const li = (...t: string[]) => t.map((x) => h('li', null, x));
  open(
    'Rules and strategy',
    [
      h('section', null, h('h3', null, 'The aim'), h('p', null, 'Finish closer to 21 than the dealer without going over. Face cards count 10, and an ace counts 1 or 11.')),
      h(
        'section',
        null,
        h('h3', null, 'This table'),
        h(
          'ul',
          { class: 'rules' },
          ...li(
            'Six decks, reshuffled after about 75% of the cards.',
            'Blackjack pays 3 to 2. Everything else pays even money.',
            'The dealer stands on every 17, including soft 17.',
            'The dealer checks for blackjack before you act when showing a ten or an ace.',
            'Double on any first two cards, including after a split.',
            'Split up to four hands. Any two ten-value cards can split. Split aces get one card each and cannot split again.',
            'A 21 on a split hand is not a blackjack.',
            'Surrender your first two cards to get half your bet back. You cannot surrender after a split.',
            'Insurance costs half your bet and pays 2 to 1 if the dealer has blackjack.',
            'A hand of 21 stands by itself.',
          ),
        ),
        h('p', { class: 'note' }, 'Played by the book, the house keeps about 0.36% of each starting bet.'),
      ),
      h('section', null, h('h3', null, 'Basic strategy'), h('p', { class: 'note' }, 'H hit, S stand, D double, P split, R surrender. The dealer’s card runs along the top. When you cannot double or surrender, the coach gives the next best move.'), h('div', { class: 'tables' }, strategyTable('Hard totals', hard), strategyTable('Soft totals', soft), strategyTable('Pairs', pairs))),
      h('section', null, h('h3', null, 'Mistake replay'), h('p', null, 'After a round where another player made a mistake, you can replay it with their mistakes corrected. The shoe order, every bet, your insurance choice and your decisions stay the same. If the new cards give you a hand you did not face, the replay plays it by the book and says so.')),
      h('section', { class: 'keys-section' }, h('h3', null, 'Keyboard'), h('dl', { class: 'keys' }, ...keys.map(([k, v]) => h('div', null, h('dt', null, h('kbd', null, k)), h('dd', null, v))))),
      h('p', { class: 'note' }, 'Play money only. Nothing you do here leaves your device. Built with Three.js; set in Bodoni Moda and Instrument Sans. ', h('a', { href: `${import.meta.env.BASE_URL}licenses.txt`, target: '_blank', rel: 'noopener' }, 'Licences')),
    ],
    { wide: true },
  );
}

export const anyOpen = (): boolean => document.querySelector('dialog[open]') !== null;
