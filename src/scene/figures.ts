import * as THREE from 'three';
import { canvas } from './art.ts';
import type { Surface } from './surface.ts';
import { ease, type Clock } from './tween.ts';

/**
 * Stylized tablemates, modelled like painted vinyl toys: simple forms, tiny features,
 * strong silhouettes. Everything is built from primitives, so there is nothing to download.
 *
 * Local space: the figure faces +z, and y = 0 is the table surface.
 */

export interface Character {
  name: string;
  skin: string;
  hair: string;
  coat: string;
  trim: string;
  shirt: string;
  outfit: 'dealer' | 'suit' | 'dress' | 'cardigan';
}

export const DEALER: Character = { name: 'Dealer', skin: '#c98d68', hair: '#1f1412', coat: '#16181c', trim: '#c8964a', shirt: '#f1ece0', outfit: 'dealer' };

export const CHARACTERS: readonly Character[] = [
  { name: 'Vera', skin: '#efc5a6', hair: '#d9d7d6', coat: '#58295f', trim: '#f3ead9', shirt: '#58295f', outfit: 'dress' },
  { name: 'Otis', skin: '#8a5636', hair: '#c9c3ba', coat: '#c08a2c', trim: '#6b4512', shirt: '#f0e8d8', outfit: 'cardigan' },
  { name: 'Mabel', skin: '#f2c9ae', hair: '#b5421f', coat: '#136a70', trim: '#e3b765', shirt: '#136a70', outfit: 'dress' },
  { name: 'Teddy', skin: '#e9b591', hair: '#8a4a22', coat: '#6b5038', trim: '#3c2b1d', shirt: '#dfe6ea', outfit: 'suit' },
  { name: 'Ines', skin: '#c68a5f', hair: '#17100f', coat: '#a3232e', trim: '#7d1620', shirt: '#f6efe2', outfit: 'suit' },
  { name: 'Kofi', skin: '#5b3623', hair: '#120d0c', coat: '#26489a', trim: '#1a3273', shirt: '#f4f0e6', outfit: 'suit' },
];

export type Gesture = 'hit' | 'stand' | 'double' | 'split' | 'surrender';
export type Mood = 'win' | 'lose' | 'push' | 'wince';

const vinyl = (color: string, roughness = 0.5) => new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat: 0.25, clearcoatRoughness: 0.45, envMapIntensity: 0.9 });
const cloth = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.78 });

/** Torso artwork: u = 0.5 is the front, v runs from hem to neck. */
function outfitTexture(c: Character): THREE.CanvasTexture {
  const S = 1024;
  const H = 512;
  const [el, x] = canvas(S, H);
  x.fillStyle = c.coat;
  x.fillRect(0, 0, S, H);
  const cx = S / 2;
  const tri = (w: number, top: number, bottom: number, color: string) => {
    x.fillStyle = color;
    x.beginPath();
    x.moveTo(cx - w, top);
    x.lineTo(cx + w, top);
    x.lineTo(cx, bottom);
    x.fill();
  };
  const lapels = (w: number, bottom: number, color: string) => {
    x.fillStyle = color;
    for (const s of [-1, 1]) {
      x.beginPath();
      x.moveTo(cx + s * w, 0);
      x.lineTo(cx + s * (w + 62), 0);
      x.lineTo(cx + s * (w + 58), 132);
      x.lineTo(cx + s * (w + 20), 150);
      x.lineTo(cx + s * (w + 34), 178);
      x.lineTo(cx, bottom);
      x.fill();
    }
  };
  const buttons = (ys: number[], color: string) => {
    x.fillStyle = color;
    for (const y of ys) {
      x.beginPath();
      x.arc(cx, y, 8, 0, 7);
      x.fill();
    }
  };
  if (c.outfit === 'dealer') {
    x.fillStyle = c.shirt;
    x.fillRect(0, 0, S, 26);
    tri(120, 0, 330, c.shirt);
    x.strokeStyle = 'rgba(0,0,0,.12)';
    x.lineWidth = 3;
    for (const d of [-26, -13, 13, 26]) {
      x.beginPath();
      x.moveTo(cx + d, 0);
      x.lineTo(cx + d, 250);
      x.stroke();
    }
    x.strokeStyle = c.trim;
    x.lineWidth = 6;
    for (const s of [-1, 1]) {
      x.beginPath();
      x.moveTo(cx + s * 122, 0);
      x.lineTo(cx, 332);
      x.stroke();
    }
    buttons([356, 404, 452], c.trim);
    x.fillStyle = c.trim;
    x.fillRect(cx + 118, 196, 74, 20);
  } else if (c.outfit === 'suit') {
    tri(96, 0, 320, c.shirt);
    lapels(92, 330, c.trim);
    if (c.name !== 'Ines') {
      x.fillStyle = c.name === 'Kofi' ? '#d8a13f' : '#7a2330';
      x.beginPath();
      x.moveTo(cx - 20, 20);
      x.lineTo(cx + 20, 20);
      x.lineTo(cx + 12, 58);
      x.lineTo(cx + 25, 250);
      x.lineTo(cx, 300);
      x.lineTo(cx - 25, 250);
      x.lineTo(cx - 12, 58);
      x.fill();
    }
    buttons([362, 420], c.name === 'Ines' ? '#e0b45c' : '#15110f');
    x.fillStyle = c.name === 'Kofi' ? '#f4f0e6' : c.name === 'Teddy' ? '#7a2330' : '#e0b45c';
    x.beginPath();
    x.moveTo(cx + 128, 176);
    x.lineTo(cx + 176, 176);
    x.lineTo(cx + 168, 152);
    x.lineTo(cx + 152, 166);
    x.lineTo(cx + 138, 148);
    x.fill();
    if (c.name === 'Teddy') {
      x.globalAlpha = 0.16;
      x.strokeStyle = '#f0d9b0';
      x.lineWidth = 3;
      for (let i = 0; i < S; i += 52) {
        x.beginPath();
        x.moveTo(i, 0);
        x.lineTo(i, H);
        x.stroke();
      }
      for (let i = 20; i < H; i += 52) {
        x.beginPath();
        x.moveTo(0, i);
        x.lineTo(S, i);
        x.stroke();
      }
      x.globalAlpha = 1;
    }
  } else if (c.outfit === 'cardigan') {
    tri(86, 0, 290, c.shirt);
    x.globalAlpha = 0.14;
    x.strokeStyle = '#2b1a04';
    x.lineWidth = 7;
    for (let i = 0; i < S; i += 20) {
      if (Math.abs(i - cx) < 90) continue;
      x.beginPath();
      x.moveTo(i, 0);
      x.lineTo(i, H);
      x.stroke();
    }
    x.globalAlpha = 1;
    x.strokeStyle = c.trim;
    x.lineWidth = 26;
    x.beginPath();
    x.moveTo(cx - 92, 0);
    x.lineTo(cx, 300);
    x.lineTo(cx, H);
    x.moveTo(cx + 92, 0);
    x.lineTo(cx, 300);
    x.stroke();
    buttons([335, 390, 445], '#f0e0bd');
  } else {
    tri(104, 0, 128, c.skin);
    x.strokeStyle = c.trim;
    x.lineWidth = 7;
    x.beginPath();
    x.moveTo(cx - 108, 0);
    x.lineTo(cx, 132);
    x.lineTo(cx + 108, 0);
    x.stroke();
    x.fillStyle = c.trim;
    x.fillRect(0, 410, S, 20);
    if (c.name === 'Mabel') {
      x.globalAlpha = 0.85;
      for (let i = 0; i < 17; i++) {
        for (let j = 0; j < 6; j++) {
          const px = i * 62 + (j % 2) * 31;
          const py = 30 + j * 72;
          if (Math.abs(px - cx) < 110 && py < 140) continue;
          if (Math.abs(py - 420) < 22) continue;
          x.beginPath();
          x.arc(px, py, 7, 0, 7);
          x.fill();
        }
      }
      x.globalAlpha = 1;
    }
  }
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const TORSO = new THREE.SplineCurve(
  [[0.6, -1.62], [0.66, -1.3], [0.6, -0.8], [0.66, -0.2], [0.78, 0.2], [0.74, 0.44], [0.48, 0.6], [0.2, 0.68]].map(([x, y]) => new THREE.Vector2(x, y)),
);
const torsoGeo = new THREE.LatheGeometry(TORSO.getSpacedPoints(40), 48).rotateY(Math.PI).scale(1, 1, 0.68);
const sphere = new THREE.SphereGeometry(1, 36, 26);
const ball = new THREE.SphereGeometry(1, 20, 14);

/** One continuous skull: round above, slightly fuller and longer through the jaw. */
function skull(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const low = Math.max(0, -y);
    const k = 1 + 0.1 * Math.sin(Math.min(1, low * 1.3) * Math.PI);
    p.setXYZ(i, p.getX(i) * 0.52 * k, y * (y < 0 ? 0.57 : 0.56), (p.getZ(i) * 0.5 + low * 0.03) * k);
  }
  g.computeVertexNormals();
  return g;
}
const headGeo = skull(new THREE.SphereGeometry(1, 48, 36));
const beardGeo = skull(new THREE.SphereGeometry(1, 48, 20, 0, Math.PI * 2, Math.PI * 0.575, Math.PI * 0.425));
const limbGeo = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 6, 16).translate(0, -len / 2, 0);

/** The dealer sits lower than the players, which keeps the face in frame. */
export const DEALER_DROP = -0.12;
const LIMB_R = 0.17;
const PALM_R = 0.095;
const FINGER_R = 0.045;
const UPPER = 0.86;
const FORE = 0.84;
const REST_X = 0.36;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const ORIGIN = new THREE.Vector3();
const goal = new THREE.Vector3();
const d = new THREE.Vector3();
const pole = new THREE.Vector3();
const swing = new THREE.Vector3();
const elbow = new THREE.Vector3();
const wrist = new THREE.Vector3();
const fore = new THREE.Vector3();
const flat = new THREE.Vector3();
const sample = new THREE.Vector3();
const probe = new THREE.Vector3();
const turn = new THREE.Matrix4();

/** Minimum height for the centre of a limb, palm or fingertip at a place on the table. */
export interface Clearance {
  limb: (x: number, z: number) => number;
  palm: (x: number, z: number) => number;
  finger: (x: number, z: number) => number;
  /** Elbow height for a forearm lying on the rail. */
  rail: number;
}
export const armClearance = (s: Surface): Clearance => ({ limb: s.clearance(LIMB_R), palm: s.clearance(PALM_R), finger: s.clearance(FINGER_R), rail: s.railTop + LIMB_R });

interface Arm {
  side: number;
  shoulder: THREE.Vector3;
  hand: THREE.Vector3;
  rest: THREE.Vector3;
  upper: THREE.Mesh;
  fore: THREE.Group;
  palm: THREE.Group;
  token: number;
}

export class Figure {
  readonly group = new THREE.Group();
  readonly character: Character;
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly eyes: THREE.Mesh[] = [];
  private readonly brows: THREE.Mesh[] = [];
  private readonly arms: Arm[] = [];
  private table: Clearance | null = null;
  private readonly clock: Clock;
  private readonly phase: number;
  private readonly look = new THREE.Vector2(0, 0.12);
  private readonly lookNow = new THREE.Vector2(0, 0.12);
  private blinkAt = 1;
  private lean = 0;
  private nod = 0;
  private shake = 0;
  private hop = 0;
  private moodToken = 0;

  constructor(c: Character, clock: Clock, phase: number) {
    this.character = c;
    this.clock = clock;
    this.phase = phase;
    this.group.add(this.body);

    const coat = new THREE.MeshStandardMaterial({ map: outfitTexture(c), roughness: 0.74 });
    const torso = new THREE.Mesh(torsoGeo, coat);
    this.body.add(torso);
    const skin = vinyl(c.skin);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.34, 20), skin);
    neck.position.y = 0.76;
    this.body.add(neck);
    this.head.position.y = 0.86;
    this.body.add(this.head);
    this.buildHead(c, skin);
    this.buildArms(c, skin);
    if (c.outfit === 'dealer' || c.outfit === 'suit' || c.outfit === 'cardigan') this.collar(c);
    if (c.name === 'Vera') this.pearls();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
    });
    this.poseArms();
  }

  private put(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, p: [number, number, number], s: [number, number, number] | number = 1, r: [number, number, number] = [0, 0, 0]): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...p);
    if (typeof s === 'number') m.scale.setScalar(s);
    else m.scale.set(...s);
    m.rotation.set(...r);
    parent.add(m);
    return m;
  }

  private collar(c: Character): void {
    const shirt = cloth(c.shirt);
    this.put(this.body, new THREE.TorusGeometry(0.2, 0.055, 10, 28).rotateX(Math.PI / 2), shirt, [0, 0.71, 0.01], [1, 1, 0.9]);
    if (c.outfit === 'dealer') {
      const silk = new THREE.MeshStandardMaterial({ color: '#7d1822', roughness: 0.35 });
      for (const s of [-1, 1]) this.put(this.body, new THREE.ConeGeometry(0.1, 0.2, 14).rotateZ((s * Math.PI) / 2), silk, [s * 0.1, 0.66, 0.25], [1, 1, 0.6]);
      this.put(this.body, ball, silk, [0, 0.66, 0.27], 0.05);
    }
  }

  private pearls(): void {
    const pearl = vinyl('#fbf6ec', 0.25);
    for (let i = 0; i < 17; i++) {
      const a = -1.5 + (3 * i) / 16;
      this.put(this.body, ball, pearl, [Math.sin(a) * 0.33, 0.66 - Math.cos(a) * 0.1, Math.cos(a) * 0.29 + 0.03], 0.038);
    }
  }

  private buildHead(c: Character, skin: THREE.Material): void {
    const h = this.head;
    const R: [number, number, number] = [0.52, 0.56, 0.5];
    const cy = 0.5;
    this.put(h, headGeo, skin, [0, cy, 0]);
    for (const s of [-1, 1]) this.put(h, ball, skin, [s * 0.51, cy - 0.04, -0.01], [0.08, 0.13, 0.1]);
    this.put(h, ball, skin, [0, cy - 0.08, 0.5], [0.07, 0.075, 0.08]);

    const ink = new THREE.MeshPhysicalMaterial({ color: '#17100e', roughness: 0.15, clearcoat: 1 });
    const brow = cloth(c.hair === '#d9d7d6' || c.hair === '#c9c3ba' ? '#a8a29a' : c.hair);
    for (const s of [-1, 1]) {
      this.eyes.push(this.put(h, ball, ink, [s * 0.185, cy + 0.02, 0.462], [0.052, 0.068, 0.035]));
      this.brows.push(this.put(h, new THREE.CapsuleGeometry(0.024, 0.13, 4, 10).rotateZ(Math.PI / 2), brow, [s * 0.19, cy + 0.155, 0.452], 1, [0, s * 0.35, s * -0.13]));
      const blush = new THREE.MeshStandardMaterial({ color: '#d8624e', transparent: true, opacity: 0.16, roughness: 0.9, depthWrite: false });
      const b = this.put(h, ball, blush, [s * 0.29, cy - 0.125, 0.39], [0.085, 0.055, 0.03], [0, s * 0.6, 0]);
      b.renderOrder = 1;
    }
    const lips = new THREE.MeshStandardMaterial({ color: c.outfit === 'dress' || c.name === 'Ines' || c.name === 'Dealer' ? '#9c2b2f' : '#6b3427', roughness: 0.5 });
    if (c.name !== 'Otis' && c.name !== 'Teddy')
      this.put(h, new THREE.TorusGeometry(0.1, 0.018, 8, 20, 1.7).rotateZ(-Math.PI / 2 - 0.85), lips, [0, cy - 0.12, 0.522], [1.05, 0.9, 1], [0.1, 0, 0]);

    const hair = new THREE.MeshPhysicalMaterial({ color: c.hair, roughness: 0.52, clearcoat: 0.2, clearcoatRoughness: 0.5 });
    /** A shell hugging the skull; tilt back exposes the face. */
    const cap = (grow: number, tilt: number, open: number) => {
      const g = new THREE.SphereGeometry(1, 36, 20, 0, Math.PI * 2, 0, open);
      const m = this.put(h, g, hair, [0, cy + 0.015, -0.015], [R[0] * grow, R[1] * grow, R[2] * grow], [tilt, 0, 0]);
      hair.side = THREE.DoubleSide;
      return m;
    };
    const gold = new THREE.MeshStandardMaterial({ color: '#d9a548', metalness: 1, roughness: 0.25 });
    const frames = (color: string, r: number, sy: number) => {
      const f = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: color.startsWith('#d') ? 1 : 0.1 });
      for (const s of [-1, 1]) {
        this.put(h, new THREE.TorusGeometry(r, 0.018, 8, 28), f, [s * 0.19, cy + 0.02, 0.505], [1, sy, 1], [0, s * 0.18, 0]);
        this.put(h, new THREE.CylinderGeometry(0.014, 0.014, 0.44, 6).rotateX(Math.PI / 2), f, [s * 0.42, cy + 0.04, 0.28], 1, [0, s * -0.42, 0]);
      }
      this.put(h, new THREE.CylinderGeometry(0.014, 0.014, 0.1, 6).rotateZ(Math.PI / 2), f, [0, cy + 0.04, 0.53]);
      return f;
    };

    switch (c.name) {
      case 'Dealer':
        cap(1.07, -0.62, 1.62);
        this.put(h, sphere, hair, [0, cy + 0.34, -0.5], [0.23, 0.22, 0.22]);
        this.put(h, new THREE.TorusGeometry(0.15, 0.035, 8, 24), gold, [0, cy + 0.28, -0.4], 1, [0.9, 0, 0]);
        for (const s of [-1, 1]) this.put(h, ball, gold, [s * 0.535, cy - 0.17, 0.02], 0.038);
        break;
      case 'Vera':
        cap(1.12, -0.5, 1.68);
        for (const s of [-1, 1]) this.put(h, sphere, hair, [s * 0.44, cy - 0.16, -0.08], [0.17, 0.4, 0.34], [0.1, 0, s * -0.06]);
        this.put(h, sphere, hair, [0, cy - 0.12, -0.34], [0.46, 0.42, 0.24]);
        this.put(h, sphere, hair, [-0.12, cy + 0.42, 0.24], [0.36, 0.13, 0.24], [0.5, 0.2, 0.22]);
        frames('#7d1c3a', 0.125, 0.82);
        break;
      case 'Otis':
        cap(1.045, -1.15, 1.18);
        this.put(h, beardGeo, hair, [0, cy - 0.01, 0.015], [1.07, 1.1, 1.08]);
        this.put(h, new THREE.CapsuleGeometry(0.05, 0.2, 6, 12).rotateZ(Math.PI / 2), hair, [0, cy - 0.155, 0.545], [1, 0.9, 0.8]);
        frames('#d9a548', 0.13, 1);
        break;
      case 'Mabel': {
        cap(1.1, -0.5, 1.6);
        const rnd = (i: number) => Math.abs(Math.sin(i * 127.1) * 43758.5) % 1;
        for (let i = 0; i < 46; i++) {
          const y = 1 - (1.5 * (i + 0.5)) / 46;
          const a = i * 2.39996;
          const r = Math.sqrt(Math.max(0, 1 - y * y));
          const x = Math.cos(a) * r;
          const z = Math.sin(a) * r;
          if (z > 0.18 && y < 0.62) continue;
          this.put(h, ball, hair, [x * 0.58, cy + 0.06 + y * 0.58, z * 0.55 - 0.05], 0.17 + rnd(i) * 0.07);
        }
        for (const s of [-1, 1]) this.put(h, new THREE.TorusGeometry(0.1, 0.018, 8, 24), gold, [s * 0.55, cy - 0.27, 0.12], 1, [0, 0.5 * s, 0]);
        break;
      }
      case 'Teddy': {
        cap(1.05, -0.72, 1.6);
        const felt = cloth('#4a3a2c');
        const crown = new THREE.LatheGeometry([[0.52, 0], [0.5, 0.18], [0.45, 0.36], [0.34, 0.42], [0.16, 0.37], [0, 0.35]].map(([x, y]) => new THREE.Vector2(x, y)), 36);
        const hat = new THREE.Group();
        hat.position.set(0, cy + 0.27, -0.03);
        hat.rotation.x = -0.12;
        h.add(hat);
        this.put(hat, crown, felt, [0, 0, 0], [1, 1, 0.98]);
        const brim = new THREE.LatheGeometry([[0.48, 0], [0.64, -0.02], [0.78, 0.03], [0.79, 0.05], [0.64, 0.02], [0.48, 0.04]].map(([x, y]) => new THREE.Vector2(x, y)), 40);
        this.put(hat, brim, felt, [0, 0, 0]);
        this.put(hat, new THREE.CylinderGeometry(0.512, 0.525, 0.1, 36, 1, true), cloth('#7a2330'), [0, 0.07, 0]);
        for (const s of [-1, 1]) this.put(h, new THREE.CapsuleGeometry(0.052, 0.13, 6, 12).rotateZ(Math.PI / 2), hair, [s * 0.085, cy - 0.165, 0.535], [1, 1, 0.8], [0, s * 0.25, s * -0.28]);
        break;
      }
      case 'Ines': {
        cap(1.07, -0.6, 1.62);
        this.put(h, sphere, hair, [0.1, cy + 0.38, 0.22], [0.38, 0.12, 0.24], [0.5, -0.2, -0.24]);
        this.put(h, new THREE.TorusGeometry(0.1, 0.045, 8, 20), gold, [0, cy + 0.34, -0.5], 1, [0.5, 0, 0]);
        let y = cy + 0.34;
        let z = -0.62;
        for (let i = 0; i < 9; i++) {
          this.put(h, sphere, hair, [0, y, z], [0.19 - Math.abs(i - 2) * 0.016, 0.17, 0.17 - Math.abs(i - 2) * 0.014]);
          y -= 0.135;
          z += i < 2 ? -0.05 : 0.018;
        }
        for (const s of [-1, 1]) this.put(h, new THREE.ConeGeometry(0.045, 0.16, 12), gold, [s * 0.535, cy - 0.24, 0.02]);
        break;
      }
      case 'Kofi': {
        cap(1.04, -0.66, 1.56);
        for (let i = 0; i < 60; i++) {
          const y = 1 - (0.52 * (i + 0.5)) / 60;
          const a = i * 2.39996;
          const r = Math.sqrt(1 - y * y);
          this.put(h, ball, hair, [Math.cos(a) * r * 0.55, cy + 0.04 + y * 0.6, Math.sin(a) * r * 0.52 - 0.04], 0.088);
        }
        this.put(h, sphere, hair, [0, cy - 0.42, 0.33], [0.13, 0.1, 0.12]);
        break;
      }
    }
  }

  private buildArms(c: Character, skin: THREE.Material): void {
    const bare = c.outfit === 'dress';
    const sleeve = cloth(c.outfit === 'dealer' ? c.shirt : c.coat);
    const cuff = cloth(c.outfit === 'dealer' ? '#16181c' : c.outfit === 'dress' ? c.trim : c.shirt);
    for (const side of [-1, 1]) {
      const upper = new THREE.Mesh(limbGeo(0.165, UPPER), sleeve);
      const fore = new THREE.Group();
      fore.add(new THREE.Mesh(limbGeo(bare ? 0.118 : 0.145, FORE - 0.12), bare ? skin : sleeve));
      const c1 = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.155, 0.1, 18), cuff);
      c1.position.y = bare ? -0.1 : -FORE + 0.14;
      fore.add(c1);
      const palm = new THREE.Group();
      this.put(palm, ball, skin, [0, 0, 0.06], [0.14, 0.085, 0.17]);
      for (let i = 0; i < 4; i++) this.put(palm, new THREE.CapsuleGeometry(0.034, 0.12, 4, 8).rotateX(Math.PI / 2), skin, [(i - 1.5) * 0.066, -0.012, 0.25 - Math.abs(i - 1.5) * 0.02]);
      this.put(palm, new THREE.CapsuleGeometry(0.038, 0.1, 4, 8).rotateX(Math.PI / 2), skin, [-side * 0.14, 0, 0.1], 1, [0, side * -0.7, 0]);
      this.body.add(upper, fore, palm);
      const rest = new THREE.Vector3(side * REST_X, 0.1, 1);
      this.arms.push({ side, shoulder: new THREE.Vector3(side * 0.66, 0.36, 0), hand: rest.clone(), rest, upper, fore, palm, token: 0 });
    }
  }

  /** Puts the figure at a table, hands resting `forward` of the body. */
  sitAt(table: Clearance, forward: number): void {
    this.table = table;
    for (const a of this.arms) {
      const resting = a.hand.equals(a.rest);
      a.rest.z = forward;
      if (resting) a.hand.copy(a.rest);
    }
  }

  /**
   * Two-bone IK. The elbow hangs down and outward; at a table it rises to the surface's level,
   * and the hand lifts by the least that keeps the whole arm above everything on the table.
   */
  private poseArms(): void {
    this.body.updateWorldMatrix(true, false);
    const m = this.body.matrixWorld;
    /** How far a body-space point sinks below its clearance height. */
    const sunk = (p: THREE.Vector3, height: (x: number, z: number) => number) => {
      probe.copy(p).applyMatrix4(m);
      return height(probe.x, probe.z) - probe.y;
    };
    for (const a of this.arms) {
      goal.copy(a.hand);
      for (let pass = 0; ; pass++) {
        d.subVectors(goal, a.shoulder);
        const len = Math.min(d.length(), (UPPER + FORE) * 0.995);
        d.normalize();
        const k = (UPPER * UPPER - FORE * FORE + len * len) / (2 * len);
        const h = Math.sqrt(Math.max(0, UPPER * UPPER - k * k));
        pole.set(a.side * 0.75, -0.55, -0.25);
        pole.addScaledVector(d, -pole.dot(d)).normalize();
        swing.copy(UP).addScaledVector(d, -d.y);
        const top = Math.acos(THREE.MathUtils.clamp(swing.clone().normalize().dot(pole), -1, 1));
        swing.addScaledVector(pole, -swing.dot(pole)).normalize();
        wrist.copy(a.shoulder).addScaledVector(d, len);
        // At a table the elbow keeps level with the surface under the hand, so it moves as smoothly as the hand does.
        let angle = 0;
        if (this.table) {
          sample.copy(a.shoulder).addScaledVector(d, k);
          probe.copy(wrist).applyMatrix4(m);
          const level = Math.max(this.table.rail, this.table.palm(probe.x, probe.z) + 0.08);
          const rise = sunk(sample, () => level);
          angle = Math.max(0, top - Math.acos(THREE.MathUtils.clamp(rise / Math.max(1e-4, h * Math.sqrt(1 - d.y * d.y)), -1, 1)));
        }
        elbow.copy(a.shoulder).addScaledVector(d, k).addScaledVector(pole, h * Math.cos(angle)).addScaledVector(swing, h * Math.sin(angle));
        fore.subVectors(wrist, elbow).normalize();
        flat.set(fore.x, THREE.MathUtils.clamp(fore.y * 0.25, -0.14, 0.2), fore.z).normalize();
        let sink = 0;
        if (this.table) {
          for (let i = 1; i <= 5; i++) {
            sink = Math.max(sink, sunk(sample.lerpVectors(a.shoulder, elbow, i / 5), this.table.limb));
            sink = Math.max(sink, sunk(sample.lerpVectors(elbow, wrist, (i / 5) * 0.86), this.table.limb));
          }
          sink = Math.max(sink, sunk(sample.copy(wrist).addScaledVector(flat, 0.06), this.table.palm));
          for (const x of [-0.14, 0.14]) {
            sample.copy(wrist).addScaledVector(flat, 0.12);
            sample.x += flat.z * x;
            sample.z -= flat.x * x;
            sink = Math.max(sink, sunk(sample, this.table.finger));
          }
          for (const z of [0.2, 0.33]) sink = Math.max(sink, sunk(sample.copy(wrist).addScaledVector(flat, z), this.table.finger));
        }
        if (sink <= 0.002 || pass === 7) break;
        goal.y += sink * 1.05;
      }
      a.upper.position.copy(a.shoulder);
      a.upper.quaternion.setFromUnitVectors(DOWN, sample.subVectors(elbow, a.shoulder).normalize());
      a.fore.position.copy(elbow);
      a.fore.quaternion.setFromUnitVectors(DOWN, fore);
      a.palm.position.copy(wrist);
      a.palm.quaternion.setFromRotationMatrix(turn.lookAt(flat, ORIGIN, UP));
    }
  }

  private async move(a: Arm, to: THREE.Vector3, seconds: number, lift = 0.12): Promise<boolean> {
    const token = ++a.token;
    const from = a.hand.clone();
    await this.clock.tween(
      seconds,
      (k) => {
        if (a.token !== token) return;
        a.hand.lerpVectors(from, to, k);
        a.hand.y += Math.sin(Math.PI * Math.min(1, k)) * lift;
      },
      { curve: ease.inOut },
    );
    return a.token === token;
  }

  /** Table signals that real players use. Resolves once the signal has read clearly. */
  async gesture(g: Gesture): Promise<void> {
    const a = this.arms[this.phase % 2 > 1 ? 0 : 1]!;
    const v = (x: number, y: number, z: number) => new THREE.Vector3(a.side * x, y, z);
    const rest = () => void this.move(a, a.rest, 0.35);
    if (g === 'hit') {
      await this.move(a, v(0.34, 0.34, 1.5), 0.22);
      for (let i = 0; i < 2; i++) {
        await this.move(a, v(0.34, 0.06, 1.55), 0.08, 0);
        await this.move(a, v(0.34, 0.34, 1.52), 0.1, 0);
      }
      rest();
    } else if (g === 'stand') {
      await this.move(a, v(0.5, 0.42, 1.45), 0.2);
      await this.move(a, v(-0.1, 0.36, 1.5), 0.17, 0.02);
      await this.move(a, v(0.6, 0.36, 1.45), 0.2, 0.02);
      rest();
    } else if (g === 'double' || g === 'split') {
      const b = this.arms.find((x) => x !== a)!;
      if (g === 'split') void this.move(b, new THREE.Vector3(b.side * 0.34, 0.22, 1.5), 0.3).then(() => this.move(b, b.rest, 0.4));
      await this.move(a, v(0.3, 0.2, 1.62), 0.32);
      void this.clock.wait(0.12).then(rest);
    } else {
      await this.move(a, v(-0.2, 0.32, 1.45), 0.2);
      await this.move(a, v(0.7, 0.32, 1.4), 0.26, 0);
      rest();
    }
  }

  /** Dealer sweep toward a point given in local space; clamps to arm's reach. */
  async reach(local: THREE.Vector3, seconds: number): Promise<void> {
    const a = local.x < 0 ? this.arms[0]! : this.arms[1]!;
    const to = local.clone().sub(a.shoulder);
    to.setLength(Math.min(to.length(), (UPPER + FORE) * 0.97)).add(a.shoulder);
    to.y = Math.max(to.y, 0.2);
    if (await this.move(a, to, seconds, 0.08)) void this.move(a, a.rest, 0.4);
  }

  /** Turns the head toward a local-space point. */
  lookAt(p: THREE.Vector3 | null): void {
    if (!p) this.look.set(0, 0.12);
    else this.look.set(THREE.MathUtils.clamp(Math.atan2(p.x, p.z), -1.2, 1.2), THREE.MathUtils.clamp((1.35 - p.y) / Math.max(2, Math.hypot(p.x, p.z)) - 0.14, -0.38, 0.34));
  }

  async react(mood: Mood): Promise<void> {
    const token = ++this.moodToken;
    const run = (s: number, f: (k: number) => void) => this.clock.tween(s, (k) => token === this.moodToken && f(k), { curve: ease.linear });
    const brows = (lift: number, tilt: number) =>
      this.brows.forEach((b, i) => {
        const s = i ? 1 : -1;
        b.position.y = 0.655 + lift;
        b.rotation.z = s * (-0.13 - tilt * 0.6);
      });
    this.lean = this.nod = this.shake = this.hop = 0;
    if (mood === 'win') {
      brows(0.05, 0);
      for (const a of this.arms) void this.move(a, new THREE.Vector3(a.side * 0.78, 1.0, 0.72), 0.3).then((ok) => ok && this.clock.wait(0.45).then(() => this.move(a, a.rest, 0.45)));
      await run(1.1, (k) => (this.hop = Math.abs(Math.sin(k * Math.PI * 2)) * 0.09 * (1 - k)));
    } else if (mood === 'lose') {
      brows(0.0, 0.32);
      await run(1.5, (k) => {
        const w = Math.sin(Math.PI * k);
        this.nod = w * 0.24;
        this.lean = -w * 0.07;
      });
    } else if (mood === 'wince') {
      brows(0.03, 0.24);
      await run(1.1, (k) => (this.shake = Math.sin(k * Math.PI * 5) * 0.2 * (1 - k)));
    } else {
      await run(0.7, (k) => (this.nod = Math.sin(Math.PI * k) * 0.12));
    }
    if (token === this.moodToken) {
      brows(0, 0);
      this.lean = this.nod = this.shake = this.hop = 0;
    }
  }

  update(t: number, dt: number, idle: boolean): void {
    const p = this.phase * 1.7;
    const w = idle ? 1 : 0;
    this.lookNow.lerp(this.look, 1 - Math.exp(-dt * 6));
    this.body.position.y = this.hop + Math.sin(t * 1.5 + p) * 0.012 * w;
    this.body.rotation.x = this.lean + Math.sin(t * 0.7 + p) * 0.008 * w;
    this.body.rotation.z = Math.sin(t * 0.43 + p * 2) * 0.014 * w;
    this.head.rotation.set(
      this.lookNow.y + this.nod + Math.sin(t * 0.9 + p) * 0.018 * w,
      this.lookNow.x + this.shake + Math.sin(t * 0.37 + p * 3) * 0.06 * w,
      Math.sin(t * 0.51 + p) * 0.03 * w - this.lookNow.x * 0.08,
    );
    let open = 1;
    if (idle) {
      if (t > this.blinkAt) this.blinkAt = t + 2.2 + ((Math.sin(t * 91 + p) + 1) / 2) * 3.6;
      const until = this.blinkAt - t;
      if (until < 0.14) open = Math.abs(until - 0.07) / 0.07;
    }
    for (const e of this.eyes) e.scale.y = 0.068 * Math.max(0.08, open);
    this.poseArms();
  }
}
