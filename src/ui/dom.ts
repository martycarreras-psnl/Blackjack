type Child = Node | string | false | null | undefined;
type Props = Record<string, unknown>;

/** Creates an element. `on*` props are listeners, `class` and `aria-*` are attributes. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k in el && !k.includes('-') && k !== 'list') (el as unknown as Props)[k] = v;
    else el.setAttribute(k === 'className' ? 'class' : k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c) el.append(c);
  return el;
}

const PATHS = {
  table: '<path d="M3 7h18M3 7c0 7 4 11 9 11s9-4 9-11"/><circle cx="7.4" cy="10.4" r=".9"/><circle cx="12" cy="13.2" r=".9"/><circle cx="16.6" cy="10.4" r=".9"/>',
  stats: '<path d="M4 4v16h16"/><path d="m7.5 14.5 4-4.5 3 3L20 7"/>',
  settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h7M15 17h5"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="13" cy="17" r="2"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.6a2.4 2.4 0 1 1 3.4 2.2c-.8.4-1.1.9-1.1 1.7"/><circle cx="12" cy="16.4" r=".6" fill="currentColor"/>',
  sound: '<path d="M4 9.5v5h3.2L12 18.5v-13L7.2 9.5z"/><path d="M15 9.2a4 4 0 0 1 0 5.6M17.6 6.8a7.4 7.4 0 0 1 0 10.4"/>',
  muted: '<path d="M4 9.5v5h3.2L12 18.5v-13L7.2 9.5z"/><path d="m15.5 9.5 5 5m0-5-5 5"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.7 8.7h.01M15.3 8.7h.01M12 12h.01M8.7 15.3h.01M15.3 15.3h.01" stroke-width="2.4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  minus: '<path d="M6 12h12"/>',
  plus: '<path d="M6 12h12M12 6v12"/>',
} as const;
export type Icon = keyof typeof PATHS;

export function icon(name: Icon): Element {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
  return t.content.firstElementChild!;
}

export const money = (n: number): string => {
  const a = Math.abs(n);
  return `${n < 0 ? '−' : ''}$${a.toLocaleString('en-US', Number.isInteger(a) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
export const signed = (n: number): string => (n > 0 ? `+${money(n)}` : money(n));
export const percent = (part: number, whole: number): string => (whole ? `${Math.round((part / whole) * 100)}%` : '—');
export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
