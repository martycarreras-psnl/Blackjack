import './ui/fonts.css';
import './ui/style.css';
import { Game } from './app/game.ts';
import { Sounds } from './app/sound.ts';
import { Store } from './app/store.ts';
import { Stage, type Quality } from './scene/stage.ts';
import { anyOpen, openHelp, openReplay, openSettings, openStats, openTable } from './ui/dialogs.ts';
import { h } from './ui/dom.ts';
import { Hud } from './ui/hud.ts';
import { registerOffline } from './app/offline.ts';

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}
let install: InstallPrompt | null = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  install = e as InstallPrompt;
});

const app = document.getElementById('app')!;

function graphics(): { ok: boolean; software: boolean } {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return { ok: false, software: false };
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return { ok: true, software: /swiftshader|llvmpipe|software|basic render/i.test(name) };
}

function notice(title: string, text: string, action?: { label: string; run: () => void }): HTMLElement {
  return h('main', { class: 'notice', role: 'alert' }, h('div', null, h('h1', null, title), h('p', null, text), action ? h('button', { type: 'button', class: 'btn primary', onclick: action.run }, action.label) : null));
}

function firstTier(software: boolean): Quality {
  if (software) return 'low';
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  return matchMedia('(pointer: coarse)').matches || navigator.hardwareConcurrency < 6 || memory < 6 ? 'medium' : 'high';
}

async function boot(): Promise<void> {
  const store = new Store();
  // An out-of-date copy starts again from the latest save, but only once someone is looking at it.
  const catchUp = () => {
    if (document.visibilityState === 'visible' && store.stale) location.reload();
  };
  store.onStale = catchUp;
  for (const e of ['pageshow', 'focus', 'visibilitychange']) addEventListener(e, catchUp);
  const gpu = graphics();
  if (!gpu.ok) {
    app.replaceChildren(notice('This game needs 3D graphics', 'Your browser has WebGL turned off or does not support it. Turn on hardware acceleration in the browser’s settings, or open the game in a current version of Chrome, Edge, Firefox or Safari.'));
    return;
  }
  // The felt and the chips are painted with these fonts, so they must be ready first.
  await Promise.all(['700 20px "Bodoni Moda Variable"', '600 20px "Instrument Sans Variable"'].map((f) => document.fonts.load(f)));

  const fixed = store.data.settings.quality;
  let tier: Quality = fixed === 'auto' ? (store.data.tier ?? firstTier(gpu.software)) : fixed;
  const host = h('div', { class: 'stage', role: 'img', 'aria-label': 'Blackjack table' });
  const stage = new Stage(host, tier);
  stage.onQuality = (q) => {
    tier = q;
    store.data.tier = q;
    store.write();
  };
  const sounds = new Sounds();
  const hud = new Hud({
    table: () => openTable(store, { welcome: false, inRound: game.inRound, done: (changed) => changed && game.tableUpdated() }),
    stats: () => openStats(store, () => game.resetStats()),
    settings: () =>
      openSettings(store, {
        changed: () => {
          if (store.data.settings.quality !== 'auto') tier = store.data.settings.quality;
          game.applySettings();
          game.refresh();
        },
        preview: () => sounds.play('chips'),
        resetBankroll: () => game.resetBankroll(),
        install: install && (() => void install?.prompt().then(() => (install = null))),
        quality: tier,
      }),
    help: openHelp,
    sound: toggleSound,
  });
  const game = new Game({ stage, hud, sounds, store, showReplay: (v) => openReplay(v, () => game.watchReplay(v)) });
  function toggleSound(): void {
    store.data.settings.sound = !store.data.settings.sound;
    store.write();
    game.applySettings();
  }

  app.replaceChildren(host, hud.root);
  stage.onLabels = (labels, project) => hud.drawLabels(labels, project);
  const fit = () => {
    const bar = hud.root.querySelector('.bar')!.getBoundingClientRect();
    const dock = hud.root.querySelector('.dock')!.getBoundingClientRect();
    hud.resize(innerWidth);
    stage.setInsets({ top: bar.height + 4, bottom: innerHeight - dock.top + 6, left: 12, right: 12 });
    stage.resize(innerWidth, innerHeight);
    stage.invalidate();
  };
  fit();
  new ResizeObserver(fit).observe(hud.root);

  addEventListener('pointerdown', () => sounds.unlock(), { capture: true });
  addEventListener('keydown', (e) => {
    sounds.unlock();
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || anyOpen()) return;
    if (e.key === 'm' || e.key === 'M') toggleSound();
    else if (e.key === '?') openHelp();
  });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => game.applySettings());
  stage.canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    const reload = () => location.reload();
    stage.canvas.addEventListener('webglcontextrestored', reload);
    app.append(notice('The graphics stopped', 'Your device took back the graphics memory. Your hand is saved.', { label: 'Reload the table', run: reload }));
  });

  game.start();
  document.documentElement.classList.add('ready');
  if (!store.data.welcomed && !store.data.round) openTable(store, { welcome: true, inRound: false, done: (changed) => changed && game.tableUpdated() });
  registerOffline((apply) => hud.toast('A new version is ready.', { label: 'Update', run: apply }));
}

boot().catch((e: unknown) => {
  console.error(e);
  app.replaceChildren(notice('The table could not be set up', 'Something went wrong while starting the game. If it keeps happening, update your browser.', { label: 'Try again', run: () => location.reload() }));
});
