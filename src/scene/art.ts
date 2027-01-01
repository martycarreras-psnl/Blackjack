import { rankLabel, rankOf, suitOf, type Card } from '../engine/cards.ts';

/** All artwork here is original and drawn at runtime; nothing is loaded from elsewhere. */

export const DISPLAY = '"Bodoni Moda Variable", "Bodoni 72", Didot, serif';
export const SANS = '"Instrument Sans Variable", system-ui, sans-serif';

type Ctx = CanvasRenderingContext2D;
export const CARD_RATIO = 1.4;

const INK = '#16212b';
const RED = '#b3262b';
const GOLD = '#c2954a';
const GREEN = '#1d5a46';
const SKIN = '#f0d9bd';
const PAPER = '#fbf8f0';

export function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** Suit glyphs centred on 0,0 with a height of 1. */
function suitPath(ctx: Ctx, suit: number): void {
  ctx.beginPath();
  switch (suit) {
    case 1:
      ctx.moveTo(0, 0.5);
      ctx.bezierCurveTo(-0.12, 0.28, -0.5, 0.08, -0.5, -0.2);
      ctx.bezierCurveTo(-0.5, -0.4, -0.36, -0.5, -0.24, -0.5);
      ctx.bezierCurveTo(-0.12, -0.5, -0.03, -0.42, 0, -0.3);
      ctx.bezierCurveTo(0.03, -0.42, 0.12, -0.5, 0.24, -0.5);
      ctx.bezierCurveTo(0.36, -0.5, 0.5, -0.4, 0.5, -0.2);
      ctx.bezierCurveTo(0.5, 0.08, 0.12, 0.28, 0, 0.5);
      break;
    case 3:
      ctx.moveTo(0, -0.52);
      ctx.quadraticCurveTo(0.14, -0.22, 0.38, 0);
      ctx.quadraticCurveTo(0.14, 0.22, 0, 0.52);
      ctx.quadraticCurveTo(-0.14, 0.22, -0.38, 0);
      ctx.quadraticCurveTo(-0.14, -0.22, 0, -0.52);
      break;
    case 0:
      ctx.moveTo(0, -0.52);
      ctx.bezierCurveTo(0.1, -0.3, 0.48, -0.1, 0.48, 0.14);
      ctx.bezierCurveTo(0.48, 0.32, 0.34, 0.37, 0.25, 0.37);
      ctx.bezierCurveTo(0.15, 0.37, 0.07, 0.32, 0.03, 0.25);
      ctx.quadraticCurveTo(0.04, 0.42, 0.16, 0.5);
      ctx.lineTo(-0.16, 0.5);
      ctx.quadraticCurveTo(-0.04, 0.42, -0.03, 0.25);
      ctx.bezierCurveTo(-0.07, 0.32, -0.15, 0.37, -0.25, 0.37);
      ctx.bezierCurveTo(-0.34, 0.37, -0.48, 0.32, -0.48, 0.14);
      ctx.bezierCurveTo(-0.48, -0.1, -0.1, -0.3, 0, -0.52);
      break;
    default: {
      const r = 0.225;
      ctx.moveTo(r, -0.27);
      ctx.arc(0, -0.27, r, 0, Math.PI * 2);
      ctx.moveTo(-0.26 + r, 0.1);
      ctx.arc(-0.26, 0.1, r, 0, Math.PI * 2);
      ctx.moveTo(0.26 + r, 0.1);
      ctx.arc(0.26, 0.1, r, 0, Math.PI * 2);
      ctx.rect(-0.12, -0.16, 0.24, 0.28);
      ctx.moveTo(0.03, 0.1);
      ctx.quadraticCurveTo(0.04, 0.42, 0.16, 0.5);
      ctx.lineTo(-0.16, 0.5);
      ctx.quadraticCurveTo(-0.04, 0.42, -0.03, 0.1);
    }
  }
  ctx.closePath();
}

export function drawSuit(ctx: Ctx, suit: number, x: number, y: number, size: number, flip = false): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, flip ? -size : size);
  suitPath(ctx, suit);
  ctx.fill('nonzero');
  ctx.restore();
}

const PIPS: Record<number, Array<[number, number]>> = {
  2: [[0, -1], [0, 1]],
  3: [[0, -1], [0, 0], [0, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  7: [[-1, -1], [1, -1], [0, -0.5], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  8: [[-1, -1], [1, -1], [0, -0.5], [-1, 0], [1, 0], [0, 0.5], [-1, 1], [1, 1]],
  9: [[-1, -1], [1, -1], [-1, -0.33], [1, -0.33], [0, 0], [-1, 0.33], [1, 0.33], [-1, 1], [1, 1]],
  10: [[-1, -1], [1, -1], [0, -0.66], [-1, -0.33], [1, -0.33], [-1, 0.33], [1, 0.33], [0, 0.66], [-1, 1], [1, 1]],
};

export function drawCardFace(c: Card, width: number): HTMLCanvasElement {
  const W = 400;
  const H = W * CARD_RATIO;
  const [el, ctx] = canvas(width, Math.round(width * CARD_RATIO));
  ctx.scale(width / W, width / W);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#fffdf7');
  g.addColorStop(1, '#f4efe2');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const rank = rankOf(c);
  const suit = suitOf(c);
  const colour = suit % 2 ? RED : INK;

  const index = () => {
    ctx.fillStyle = colour;
    const label = rankLabel(c);
    ctx.font = `700 ${label === '10' ? 112 : 124}px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.save();
    ctx.translate(61, 116);
    if (label === '10') ctx.scale(0.82, 1);
    ctx.fillText(label, 0, 0);
    ctx.restore();
    drawSuit(ctx, suit, 61, 172, 68);
  };
  index();
  ctx.save();
  ctx.translate(W, H);
  ctx.rotate(Math.PI);
  index();
  ctx.restore();

  ctx.fillStyle = colour;
  if (rank === 1) {
    drawSuit(ctx, suit, W / 2, H / 2, 210);
    ctx.fillStyle = PAPER;
    ctx.globalAlpha = 0.9;
    drawSuit(ctx, suit, W / 2, H / 2 + (suit === 0 ? 12 : suit === 1 ? -12 : 6), 62);
    ctx.globalAlpha = 1;
  } else if (rank <= 10) {
    for (const [x, y] of PIPS[rank]!) drawSuit(ctx, suit, W / 2 + x * 50, H / 2 + y * 172, 66, y > 0);
  } else drawCourt(ctx, rank, suit, W, H);
  return el;
}

/** Court cards: geometric, mirrored half-figures in a slim deco frame. */
function drawCourt(ctx: Ctx, rank: number, suit: number, W: number, H: number): void {
  const red = suit % 2 === 1;
  const main = red ? RED : INK;
  const second = red ? INK : GREEN;
  const x0 = 118;
  const y0 = 46;
  const w = W - x0 * 2;
  const h = H - y0 * 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x0, y0, w, h, 10);
  ctx.fillStyle = red ? '#f6e6d6' : '#e8e6da';
  ctx.fill();
  ctx.clip();
  for (const half of [0, 1]) {
    ctx.save();
    ctx.translate(W / 2, H / 2);
    if (half) ctx.rotate(Math.PI);
    ctx.beginPath();
    ctx.rect(-w / 2, -h / 2, w, h / 2);
    ctx.clip();
    court(ctx, rank, suit, main, second);
    ctx.restore();
  }
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(x0, H / 2);
  ctx.lineTo(W - x0, H / 2);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(x0, y0, w, h, 10);
  ctx.stroke();
}

/** One half-figure: origin at the card centre, head up. */
function court(ctx: Ctx, rank: number, suit: number, main: string, second: string): void {
  const poly = (fill: string, ...p: number[]) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (let i = 0; i < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!);
    ctx.fill();
  };
  const oval = (fill: string, x: number, y: number, rx: number, ry: number) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  // Sunburst
  ctx.save();
  ctx.globalAlpha = 0.22;
  for (let i = -7; i <= 7; i++) {
    const a = (i * Math.PI) / 15;
    poly(GOLD, 0, -95, Math.sin(a - 0.04) * 320, -95 - Math.cos(a - 0.04) * 320, Math.sin(a + 0.04) * 320, -95 - Math.cos(a + 0.04) * 320);
  }
  ctx.restore();
  // Robe
  poly(main, -84, 0, -84, -28, -62, -64, -18, -76, 18, -76, 62, -64, 84, -28, 84, 0);
  poly(second, -40, 0, -24, -74, 24, -74, 40, 0);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 4;
  for (let y = -58; y < 0; y += 17) {
    ctx.beginPath();
    ctx.moveTo(-36, y - 4);
    ctx.lineTo(0, y + 12);
    ctx.lineTo(36, y - 4);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-40, 0);
  ctx.lineTo(-24, -74);
  ctx.moveTo(40, 0);
  ctx.lineTo(24, -74);
  ctx.stroke();
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) oval(GOLD, s * (52 + i * 11), -46 + i * 17, 4, 4);

  const hair = rank === 12 ? '#7a4023' : rank === 13 ? '#5b4636' : GOLD;
  if (rank === 12) {
    oval(hair, -34, -118, 20, 46);
    oval(hair, 34, -118, 20, 46);
  } else if (rank === 11) {
    poly(hair, -37, -140, 37, -140, 42, -96, 26, -90, -26, -90, -42, -96);
  } else {
    poly(hair, -36, -146, 36, -146, 38, -100, -38, -100);
  }
  poly('#dcc0a0', -11, -96, 11, -96, 14, -72, -14, -72);
  oval(SKIN, 0, -124, 29, 37);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const s of [-1, 1]) {
    ctx.moveTo(s * 6, -134);
    ctx.quadraticCurveTo(s * 13, -139, s * 20, -134);
    ctx.moveTo(s * 9, -126);
    ctx.lineTo(s * 17, -126);
  }
  ctx.moveTo(0, -128);
  ctx.lineTo(-4, -113);
  ctx.lineTo(2, -112);
  ctx.stroke();
  if (rank === 13) {
    poly(hair, -29, -120, -16, -108, 16, -108, 29, -120, 24, -88, 0, -66, -24, -88);
    oval('#b4675a', 0, -101, 8, 3);
  } else oval(RED, 0, -102, rank === 12 ? 7 : 6, 3.4);

  if (rank === 13) {
    poly(GOLD, -38, -148, -46, -192, -24, -170, -12, -200, 0, -174, 12, -200, 24, -170, 46, -192, 38, -148);
    poly(main, -38, -156, 38, -156, 38, -148, -38, -148);
    for (const x of [-46, -12, 12, 46]) oval(main, x, Math.abs(x) > 20 ? -194 : -202, 5, 5);
  } else if (rank === 12) {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(0, -138, 33, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.moveTo(-34, -150);
    for (const x of [-34, -11, 12]) ctx.quadraticCurveTo(x + 11, -214, x + 23, -160);
    ctx.lineTo(34, -150);
    ctx.fill();
    oval(main, 0, -166, 6, 8);
    for (const s of [-1, 1]) oval(GOLD, s * 34, -94, 5, 7);
  } else {
    poly(second, -44, -146, -34, -180, 20, -190, 46, -150);
    poly(GOLD, -44, -152, 46, -156, 46, -147, -44, -143);
    ctx.fillStyle = main;
    ctx.beginPath();
    ctx.moveTo(26, -160);
    ctx.quadraticCurveTo(44, -214, 74, -206);
    ctx.quadraticCurveTo(70, -172, 34, -154);
    ctx.fill();
  }
  ctx.fillStyle = suit % 2 ? RED : INK;
  drawSuit(ctx, suit, -60, -206, 38);
}

export function drawCardBack(width: number): HTMLCanvasElement {
  const W = 400;
  const H = W * CARD_RATIO;
  const [el, ctx] = canvas(width, Math.round(width * CARD_RATIO));
  ctx.scale(width / W, width / W);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  ctx.beginPath();
  ctx.roundRect(24, 24, W - 48, H - 48, 16);
  ctx.fillStyle = '#5d1620';
  ctx.fill();
  ctx.save();
  ctx.clip();
  // Overlapping deco fans
  const r = 44;
  for (let row = -1, y = 24; y < H + r; y += r * 0.5, row++) {
    for (let x = row % 2 ? 0 : r; x < W + r; x += r * 2) {
      for (const [k, col] of [[1, '#5d1620'], [0.78, '#701d29'], [0.52, '#5d1620'], [0.26, '#8a2b36']] as const) {
        ctx.beginPath();
        ctx.arc(x, y, r * k, Math.PI, 0);
        ctx.fillStyle = col;
        ctx.fill();
        if (k === 1) {
          ctx.strokeStyle = '#c2954a';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    }
  }
  ctx.restore();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(36, 36, W - 72, H - 72, 10);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(W / 2, H / 2, 62, 86, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#5d1620';
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = GOLD;
  drawSuit(ctx, 0, W / 2, H / 2, 84);
  return el;
}

export interface Denomination {
  value: number;
  body: string;
  edge: string;
  ink: string;
}
export const CHIPS: readonly Denomination[] = [
  { value: 1000, body: '#b8862f', edge: '#f4ead2', ink: '#2b1d08' },
  { value: 500, body: '#4b2a63', edge: '#e9dcc0', ink: '#f6ecd6' },
  { value: 100, body: '#1d2126', edge: '#e9dcc0', ink: '#f6ecd6' },
  { value: 25, body: '#1d6a4b', edge: '#f4ead2', ink: '#f6ecd6' },
  { value: 5, body: '#a62a2e', edge: '#f4ead2', ink: '#fbf1dc' },
  { value: 2.5, body: '#c9788a', edge: '#fbf1e6', ink: '#3b1620' },
];
export const chipLabel = (v: number): string => (v === 2.5 ? '2.50' : v === 1000 ? '1K' : String(v));

export function drawChipFace(d: Denomination, size: number): HTMLCanvasElement {
  const [el, ctx] = canvas(size, size);
  ctx.scale(size / 200, size / 200);
  ctx.translate(100, 100);
  ctx.beginPath();
  ctx.arc(0, 0, 100, 0, Math.PI * 2);
  ctx.fillStyle = d.body;
  ctx.fill();
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    ctx.fillStyle = d.edge;
    ctx.beginPath();
    ctx.arc(0, 0, 100, -0.17, 0.17);
    ctx.arc(0, 0, 76, 0.15, -0.15, true);
    ctx.fill();
    ctx.fillStyle = d.body;
    ctx.fillRect(81, -4, 12, 8);
    ctx.restore();
  }
  ctx.strokeStyle = 'rgba(0,0,0,.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 74, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 66, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.07)';
  ctx.beginPath();
  ctx.arc(0, 0, 64, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = d.ink;
  const label = chipLabel(d.value);
  ctx.font = `700 ${label.length > 3 ? 46 : label.length > 2 ? 60 : 72}px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, 4);
  return el;
}

/** Wraps once around the rim. */
export function drawChipEdge(d: Denomination): HTMLCanvasElement {
  const [el, ctx] = canvas(512, 32);
  ctx.fillStyle = d.body;
  ctx.fillRect(0, 0, 512, 32);
  for (let i = 0; i < 8; i++) {
    const x = ((i * 64 + 128) % 512) - 11;
    ctx.fillStyle = d.edge;
    ctx.fillRect(x, 0, 22, 32);
    ctx.fillRect(x + 512, 0, 22, 32);
    ctx.fillRect(x - 512, 0, 22, 32);
  }
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.fillRect(0, 0, 512, 2);
  ctx.fillRect(0, 30, 512, 2);
  return el;
}

/** Tileable fibre noise used as a bump map for felt and leather. */
export function drawFibre(size = 256): HTMLCanvasElement {
  const [el, ctx] = canvas(size, size);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 5200; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const a = rnd() * Math.PI;
    const l = 2 + rnd() * 6;
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.16)';
    for (const ox of [0, -size, size]) {
      for (const oy of [0, -size, size]) {
        if (x + ox < -8 || x + ox > size + 8 || y + oy < -8 || y + oy > size + 8) continue;
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l);
        ctx.stroke();
      }
    }
  }
  return el;
}

export function drawCarpet(size: number): HTMLCanvasElement {
  const [el, ctx] = canvas(size, size);
  ctx.fillStyle = '#1a1210';
  ctx.fillRect(0, 0, size, size);
  const r = size / 4;
  for (let row = 0; row <= 9; row++) {
    for (let i = -1; i <= 3; i++) {
      const x = i * r * 2 + (row % 2 ? r : 0);
      const y = row * r * 0.5;
      for (const [k, col] of [[1, '#1d1412'], [0.8, '#33201a'], [0.74, '#1d1412'], [0.5, '#2b1a16'], [0.44, '#1d1412'], [0.22, '#4a3320']] as const) {
        ctx.beginPath();
        ctx.arc(x, y, r * k, Math.PI, 0);
        ctx.fillStyle = col;
        ctx.fill();
        if (k === 1) {
          ctx.strokeStyle = '#5a4026';
          ctx.lineWidth = size / 220;
          ctx.stroke();
        }
      }
    }
  }
  return el;
}

export function drawGlow(): HTMLCanvasElement {
  const [el, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return el;
}
