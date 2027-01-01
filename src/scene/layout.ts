/**
 * Table geometry. Seats lie at equal spacing along an ellipse whose proportions follow
 * the screen: wide for landscape, deep for portrait. One unit is one card width.
 */
export interface Spot {
  x: number;
  z: number;
  /** Rotation about y so that the card's top points to the dealer. */
  yaw: number;
}
export interface SeatSpots {
  cards: Spot;
  bet: Spot;
  figure: Spot;
  /** Unit vector from the table toward the player. */
  nx: number;
  nz: number;
}
export interface Layout {
  portrait: boolean;
  a: number;
  b: number;
  seats: SeatSpots[];
  dealer: Spot;
  dealerFigure: Spot;
  shoe: Spot;
  tray: Spot;
  discard: Spot;
  backZ: number;
  cardScale: number;
  /** Outward distances from the card line. */
  betOffset: number;
  edgeOffset: number;
  railScale: number;
}

/** Table surface is y = 0. */
export const FLOOR_Y = -4.2;

export function offsetPoint(a: number, b: number, t: number, d: number): { x: number; z: number; nx: number; nz: number } {
  const x = a * Math.sin(t);
  const z = b * Math.cos(t);
  let nx = x / (a * a);
  let nz = z / (b * b);
  const n = Math.hypot(nx, nz);
  nx /= n;
  nz /= n;
  return { x: x + nx * d, z: z + nz * d, nx, nz };
}

function equalSpacing(a: number, b: number, tMax: number, count: number): number[] {
  const steps = 2000;
  const len = [0];
  const at = (i: number) => -tMax + (2 * tMax * i) / steps;
  for (let i = 1; i <= steps; i++) {
    const p = offsetPoint(a, b, at(i - 1), 0);
    const q = offsetPoint(a, b, at(i), 0);
    len.push(len[i - 1]! + Math.hypot(q.x - p.x, q.z - p.z));
  }
  return Array.from({ length: count }, (_, k) => {
    const want = (len[steps]! * k) / (count - 1);
    return at(Math.min(steps, len.findIndex((l) => l >= want - 1e-9)));
  });
}

export function makeLayout(portrait: boolean): Layout {
  const a = portrait ? 3.7 : 6.3;
  const b = portrait ? 9.3 : 3.9;
  const cardScale = portrait ? 1.42 : 1;
  const betOffset = portrait ? 1.62 : 1.42;
  const edgeOffset = portrait ? 2.25 : 2.2;
  const railScale = portrait ? 0.7 : 1;
  const figureOffset = portrait ? 3.5 : 3.8;
  const ts = equalSpacing(a, b, portrait ? 1.5 : 1.36, 7).reverse(); // seat 1 on the right
  const seats = ts.map((t): SeatSpots => {
    const c = offsetPoint(a, b, t, 0);
    const facing = Math.atan2(c.nx, c.nz);
    // On the long sides of the tall table, cards sit nearer upright and so need less room outward.
    const side = portrait ? Math.abs(c.nx) * 0.22 : 0;
    const bet = offsetPoint(a, b, t, betOffset - side);
    const f = offsetPoint(a, b, t, figureOffset);
    const yaw = facing * (portrait ? 0.12 : 0.4);
    return {
      cards: { x: c.x, z: c.z, yaw },
      bet: { x: bet.x, z: bet.z, yaw },
      figure: { x: f.x, z: f.z, yaw: facing + Math.PI },
      nx: c.nx,
      nz: c.nz,
    };
  });
  const backZ = portrait ? -3.5 : -2.7;
  return {
    portrait,
    a,
    b,
    seats,
    dealer: { x: 0, z: portrait ? -1.05 : -0.6, yaw: 0 },
    dealerFigure: { x: 0, z: backZ - (portrait ? 1.2 : 1.45), yaw: 0 },
    shoe: portrait ? { x: 3.05, z: -2.15, yaw: -0.95 } : { x: 5.1, z: -1.35, yaw: -1.12 },
    tray: { x: 0, z: backZ + (portrait ? 0.78 : 0.72), yaw: 0 },
    discard: portrait ? { x: -4.3, z: -2.1, yaw: 0.5 } : { x: -5.9, z: -1.45, yaw: 0.6 },
    backZ,
    cardScale,
    betOffset,
    edgeOffset,
    railScale,
  };
}
