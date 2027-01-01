import type * as THREE from 'three';
import { chipLabel, CHIPS, drawChipFace } from '../scene/art.ts';
import type { Label } from '../scene/stage.ts';
import { h, icon, money, type Icon } from './dom.ts';

export interface Button {
  id: string;
  label: string;
  run: () => void;
  keys?: readonly string[];
  /** Key name shown on devices with a keyboard. */
  cap?: string;
  kind?: 'primary' | 'play' | 'plain' | 'quiet' | 'chip';
  /** Second line: what the move earns on average, or similar. */
  sub?: string;
  value?: number;
  disabled?: boolean;
  recommended?: boolean;
}
export interface Message {
  title: string;
  /** Opens the body and takes the tone, leaving the title neutral. */
  lead?: string;
  body?: string;
  tone?: 'good' | 'bad' | 'gold';
}

interface LabelView {
  el: HTMLElement;
  text: string;
  cls: string;
  w: number;
  tight: boolean;
}

/** The flat layer: top bar, labels over the table, and the dock of controls. */
export class Hud {
  readonly root: HTMLElement;
  private readonly balance = h('output', { class: 'money' });
  private readonly bet = h('output', { class: 'money' });
  private readonly labelLayer = h('div', { class: 'labels', 'aria-hidden': 'true' });
  private readonly labels = new Map<string, LabelView>();
  private readonly title = h('p', { class: 'msg-title' });
  private readonly body = h('p', { class: 'msg-body' });
  private readonly message = h('div', { class: 'msg' }, this.title, this.body);
  private readonly controls = h('div', { class: 'controls', role: 'group', 'aria-label': 'Your options' });
  private readonly dock = h('section', { class: 'dock', tabIndex: -1, 'aria-label': 'Play' }, this.message, this.controls);
  private readonly live = h('p', { class: 'sr', role: 'status' });
  private readonly bannerEl = h('p', { class: 'banner', hidden: true });
  private readonly toastEl = h('div', { class: 'toast', hidden: true, role: 'status' });
  private readonly soundButton: HTMLButtonElement;
  private buttons: readonly Button[] = [];
  private since = 0;
  private frozen = false;
  private width = innerWidth;
  private dockTop = Infinity;

  constructor(menu: { table(): void; stats(): void; settings(): void; help(): void; sound(): void }) {
    const item = (name: Icon, label: string, run: () => void) => h('button', { class: 'menu-item', type: 'button', onclick: run, title: label }, icon(name), h('span', null, label));
    this.soundButton = h('button', { class: 'menu-item icon-only', type: 'button', onclick: menu.sound });
    this.root = h(
      'div',
      { class: 'hud' },
      this.labelLayer,
      h(
        'header',
        { class: 'bar' },
        h('h1', { class: 'sr' }, 'Blackjack'),
        h('dl', { class: 'purse' }, h('div', null, h('dt', null, 'Chips'), h('dd', null, this.balance)), h('div', null, h('dt', null, 'Bet'), h('dd', null, this.bet))),
        h('nav', { 'aria-label': 'Menu' }, item('table', 'Table', menu.table), item('stats', 'Statistics', menu.stats), item('settings', 'Settings', menu.settings), item('help', 'Rules', menu.help), this.soundButton),
      ),
      this.bannerEl,
      this.toastEl,
      this.dock,
      this.live,
    );
    addEventListener('keydown', this.onKey);
  }

  setSound(on: boolean): void {
    this.soundButton.replaceChildren(icon(on ? 'sound' : 'muted'));
    this.soundButton.setAttribute('aria-label', on ? 'Mute sound' : 'Unmute sound');
    this.soundButton.title = on ? 'Mute (M)' : 'Unmute (M)';
  }

  setPurse(balance: number, bet: number): void {
    this.balance.value = money(balance);
    this.bet.value = money(bet);
  }

  setMessage(m: Message): void {
    this.title.textContent = m.title;
    this.body.replaceChildren(m.lead ? h('b', null, `${m.lead} `) : '', m.body ?? '');
    this.message.classList.toggle('led', !!m.lead);
    this.message.dataset.tone = m.tone ?? '';
  }

  /** Spoken by screen readers; the table itself is a picture. */
  say(text: string): void {
    this.live.textContent = text;
  }

  banner(text: string | null): void {
    this.bannerEl.hidden = !text;
    this.bannerEl.textContent = text ?? '';
  }

  toast(text: string, action?: { label: string; run: () => void }): void {
    const close = () => (this.toastEl.hidden = true);
    this.toastEl.replaceChildren(
      h('span', null, text),
      action ? h('button', { type: 'button', class: 'btn plain', onclick: () => (close(), action.run()) }, action.label) : '',
      h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Dismiss', onclick: close }, icon('close')),
    );
    this.toastEl.hidden = false;
  }

  /** Replaces the controls. Only what is listed can be clicked or reached by keyboard. */
  setControls(kind: 'bet' | 'play' | 'choice' | 'busy', buttons: readonly Button[]): void {
    const focused = this.controls.contains(document.activeElement);
    this.buttons = buttons;
    this.frozen = false;
    this.since = performance.now();
    this.root.dataset.phase = kind;
    this.controls.className = `controls ${kind}`;
    this.controls.inert = false;
    const chips = buttons.filter((b) => b.kind === 'chip');
    const rest = buttons.filter((b) => b.kind !== 'chip');
    const made = rest.map((b) => this.button(b));
    this.controls.replaceChildren(...(chips.length ? [h('div', { class: 'chips' }, ...chips.map((b) => this.chip(b)))] : []), ...(made.length ? [h('div', { class: 'row', 'data-count': String(made.length) }, ...made)] : []));
    if (focused) this.dock.focus({ preventScroll: true });
  }

  /** Holds the controls still while your own move plays out, so they do not flicker. */
  freeze(): void {
    this.frozen = true;
    this.controls.inert = true;
    this.controls.classList.add('frozen');
  }

  private button(b: Button): HTMLElement {
    return h(
      'button',
      { type: 'button', class: `btn ${b.kind ?? 'plain'}${b.recommended ? ' recommended' : ''}`, 'data-id': b.id, disabled: b.disabled, onclick: () => this.fire(b), 'aria-keyshortcuts': b.cap },
      h('span', { class: 'btn-label' }, b.label, b.cap ? h('kbd', { 'aria-hidden': 'true' }, b.cap) : null),
      b.sub ? h('small', null, b.sub) : null,
    );
  }

  private readonly faces = new Map<number, string>();
  private chip(b: Button): HTMLElement {
    const v = b.value!;
    let src = this.faces.get(v);
    if (!src) this.faces.set(v, (src = drawChipFace(CHIPS.find((c) => c.value === v)!, 192).toDataURL()));
    return h(
      'button',
      { type: 'button', class: 'chip', disabled: b.disabled, 'aria-label': `Add $${chipLabel(v)}`, title: b.cap ? `Add $${v} (${b.cap})` : `Add $${v}`, onclick: () => this.fire(b) },
      h('img', { src, alt: '', width: 64, height: 64, draggable: false }),
    );
  }

  private fire(b: Button): void {
    if (!this.frozen && this.buttons.includes(b) && !b.disabled) b.run();
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
    const press = e.key === ' ' || e.key === 'Enter';
    if (press && (e.target as Element | null)?.closest('button, a, input, select')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const b = this.buttons.find((x) => x.keys?.includes(k));
    if (!b) return;
    e.preventDefault();
    // A key held or tapped through an animation must not press whatever appears next.
    if (press && performance.now() - this.since < 400) return;
    this.fire(b);
  };

  // ---------------------------------------------------------------- labels

  resize(width: number): void {
    this.width = width;
    this.dockTop = this.dock.offsetTop;
    for (const l of this.labels.values()) l.text = '\0';
  }

  drawLabels(list: readonly Label[], project: (v: THREE.Vector3) => { x: number; y: number }): void {
    const seen = new Set<string>();
    const marked = new Set(list.filter((l) => l.kind === 'mistake').map((l) => l.seat));
    // On a narrow screen a full mistake label would cover a neighbour's cards, so
    // it shrinks to a mark once that player's turn is over.
    const narrow = (this.width < 760 && this.width < window.innerHeight) || window.innerHeight <= 520;
    const totals: { v: LabelView; mine: boolean; x: number; y: number }[] = [];
    for (const l of list) {
      const mark = l.kind === 'mistake' && narrow && l.tone !== 'active';
      if (l.kind === 'name' && marked.has(l.seat)) continue;
      const at = project(l.world);
      const slack = l.kind === 'total' ? 40 : 24;
      if (at.x < -slack || at.x > this.width + slack || (l.kind === 'name' && at.y > this.dockTop)) continue;
      seen.add(l.id);
      let v = this.labels.get(l.id);
      if (!v) {
        v = { el: h('div'), text: '\0', cls: '', w: 0, tight: false };
        this.labels.set(l.id, v);
        this.labelLayer.append(v.el);
      }
      const cls = `label ${l.kind} ${l.tone}${l.mine ? ' mine' : ''}${l.split ? ' split' : ''}${l.seat === 0 ? ' dealer' : ''}${mark ? ' mark' : ''}`;
      const title = mark ? '!' : l.text;
      // The dock states the amount; on a small screen it would only cover the cards.
      const sub = narrow && l.kind === 'total' && !l.split ? l.sub?.replace(/\s*[+−-]\$.*/, '') : l.sub;
      const text = `${title}\n${sub ?? ''}`;
      if (cls !== v.cls || text !== v.text) {
        v.el.className = v.cls = cls;
        v.el.replaceChildren(h('b', null, title), sub ? h('span', null, sub) : '');
        v.text = text;
        v.el.classList.remove('tight');
        v.tight = false;
        v.w = v.el.offsetWidth;
      }
      const half = v.w / 2 + 4;
      const x = Math.max(half, Math.min(this.width - half, at.x));
      const y = l.kind === 'mistake' ? Math.min(at.y, this.dockTop - 14) : at.y;
      v.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
      if (l.kind === 'total') totals.push({ v, mine: l.mine && !l.split && window.innerHeight > 520, x, y: at.y });
    }
    // Where two totals would touch, the result word gives way and the number stays.
    for (const a of totals) {
      const tight = !a.mine && totals.some((b) => b !== a && Math.abs(a.y - b.y) < 25 && Math.abs(a.x - b.x) < (a.v.w + b.v.w) / 2 + 2);
      if (tight === a.v.tight) continue;
      a.v.tight = tight;
      a.v.el.classList.toggle('tight', tight);
    }
    for (const [id, v] of this.labels) {
      if (seen.has(id)) continue;
      v.el.remove();
      this.labels.delete(id);
    }
  }
}
