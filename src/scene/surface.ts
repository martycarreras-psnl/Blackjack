import { CARD_H, CARD_W, CHIP_R } from './assets.ts';
import { offsetPoint, type Layout } from './layout.ts';

type P = { x: number; z: number };

const cornerRadius = (l: Layout) => (l.portrait ? 1.5 : 2.2);

/** Outline of the felt, counter-clockwise from above, with outward normals. */
export function outline(l: Layout): P[] {
  const pts: P[] = [];
  const n = 120;
  for (let i = 0; i <= n; i++) {
    const t = Math.PI / 2 - (Math.PI * i) / n;
    const p = offsetPoint(l.a, l.b, t, l.edgeOffset);
    pts.push({ x: p.x, z: p.z });
  }
  const X = l.a + l.edgeOffset;
  const r = cornerRadius(l);
  const corner = (cx: number, from: number, to: number) => {
    for (let i = 0; i <= 14; i++) {
      const a = from + ((to - from) * i) / 14;
      pts.push({ x: cx + Math.cos(a) * r, z: l.backZ + r - Math.sin(a) * r });
    }
  };
  corner(-X + r, Math.PI, Math.PI / 2);
  corner(X - r, Math.PI / 2, 0);
  return pts;
}

/** The padded rail is for the players: it narrows and flattens around the corners to the dealer's side. */
export function railShape(l: Layout, p: P): { width: number; height: number } {
  const t = Math.min(1, Math.max(0, (p.z - l.backZ) / cornerRadius(l)));
  const k = t * t * (3 - 2 * t);
  return { width: 0.6 + 0.4 * k, height: 0.3 + 0.7 * k };
}

export const rail = (l: Layout) => ({ u: 0.5 * l.railScale, v: 0.03, ru: 0.44 * l.railScale, rv: 0.17 * l.railScale + 0.03 });

const STEP = 0.06;
const AIR = -0.6;
const RAMP = 2.4;

/** Height of everything solid on the table, so that arms can rest on it instead of passing through. */
export class Surface {
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly solid: Float32Array;
  readonly railTop: number;

  constructor(l: Layout) {
    const pts = outline(l);
    const pad = 1.6;
    this.x0 = Math.min(...pts.map((p) => p.x)) - pad;
    this.z0 = l.backZ - pad;
    this.nx = Math.ceil((-2 * this.x0) / STEP) + 1;
    this.nz = Math.ceil((Math.max(...pts.map((p) => p.z)) + pad - this.z0) / STEP) + 1;
    this.solid = new Float32Array(this.nx * this.nz).fill(AIR);

    for (let j = 0; j < this.nz; j++) {
      const z = this.z0 + j * STEP;
      const cross: number[] = [];
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length]!;
        if (p.z > z !== q.z > z) cross.push(p.x + ((z - p.z) / (q.z - p.z)) * (q.x - p.x));
      });
      cross.sort((a, b) => a - b);
      for (let i = 0; i + 1 < cross.length; i += 2) for (let x = cross[i]!; x < cross[i + 1]!; x += STEP) this.raise(x, z, 0);
    }

    const r = rail(l);
    this.railTop = r.v + r.rv;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length]!;
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      if (!len) return;
      for (let s = 0; s < len; s += STEP / 2) {
        const c = { x: p.x + ((q.x - p.x) * s) / len, z: p.z + ((q.z - p.z) * s) / len };
        const shape = railShape(l, c);
        for (let a = -1; a <= 1.01; a += 0.08) {
          const u = (r.u + a * r.ru) * shape.width;
          const v = r.v + Math.sqrt(Math.max(0, 1 - a * a)) * r.rv * shape.height;
          this.raise(c.x + ((q.z - p.z) / len) * u, c.z - ((q.x - p.x) / len) * u, v);
        }
      }
    });

    const box = (at: P & { yaw: number }, w: number, back: number, front: number, h: (z: number) => number) => {
      const c = Math.cos(at.yaw);
      const s = Math.sin(at.yaw);
      for (let x = -w / 2; x <= w / 2 + 0.01; x += STEP / 2) for (let z = back; z <= front + 0.01; z += STEP / 2) this.raise(at.x + x * c + z * s, at.z - x * s + z * c, h(z));
    };
    const tubes = l.portrait ? 7 : 9;
    box({ ...l.tray, yaw: 0 }, tubes * (CHIP_R * 2 + 0.05) + 0.16, -0.56, 0.56, (z) => (Math.abs(z) < 0.5 ? 0.18 + CHIP_R * 0.94 : 0.1));
    const k = l.portrait ? 0.95 : 0.9;
    box(l.shoe, (CARD_W + 0.4) * k, -2.55 * k, 0.1, (z) => Math.min(1.1, 0.5 - z * 0.3) * k);
    box(l.discard, CARD_W + 0.28, -CARD_H / 2 - 0.14, CARD_H / 2 + 0.14, () => 0.68);
  }

  private raise(x: number, z: number, h: number): void {
    const i = Math.round((x - this.x0) / STEP) + Math.round((z - this.z0) / STEP) * this.nx;
    if (h > this.solid[i]!) this.solid[i] = h;
  }

  /**
   * Lowest height at which a ball of this radius rests clear of everything, by position.
   * It ramps up to obstacles rather than stepping, so that a moving hand rises in time.
   */
  clearance(radius: number): (x: number, z: number) => number {
    const { nx, nz, solid, x0, z0 } = this;
    const out = new Float32Array(solid.length).fill(AIR);
    const reach = Math.ceil(radius / STEP);
    const disc: Array<[number, number]> = [];
    for (let j = -reach; j <= reach; j++)
      for (let i = -reach; i <= reach; i++) {
        const d = Math.hypot(i, j) * STEP;
        if (d < radius + STEP / 2) disc.push([i + j * nx, Math.sqrt(Math.max(0, radius * radius - d * d))]);
      }
    for (let j = reach; j < nz - reach; j++)
      for (let i = reach; i < nx - reach; i++) {
        const c = i + j * nx;
        if (solid[c] === AIR) continue;
        for (const [o, rise] of disc) out[c + o] = Math.max(out[c + o]!, solid[c]! + rise);
      }
    const ramp = (c: number, o: number, run: number) => (out[c] = Math.max(out[c]!, out[c + o]! - RAMP * STEP * run));
    for (const way of [1, -1])
      for (let n = nx + 1; n < out.length - nx - 1; n++) {
        const c = way > 0 ? n : out.length - 1 - n;
        ramp(c, -way, 1);
        ramp(c, -way * nx, 1);
        ramp(c, -way * (nx + 1), Math.SQRT2);
        ramp(c, -way * (nx - 1), Math.SQRT2);
      }
    return (x, z) => {
      const fx = (x - x0) / STEP;
      const fz = (z - z0) / STEP;
      const i = Math.floor(fx);
      const j = Math.floor(fz);
      if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) return AIR;
      const c = i + j * nx;
      const u = fx - i;
      const v = fz - j;
      return (out[c]! * (1 - u) + out[c + 1]! * u) * (1 - v) + (out[c + nx]! * (1 - u) + out[c + nx + 1]! * u) * v;
    };
  }
}
