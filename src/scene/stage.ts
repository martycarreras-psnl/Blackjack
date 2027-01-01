import * as THREE from 'three';
import { handTotal, isBlackjack, type Card } from '../engine/cards.ts';
import type { Outcome, PlayMistake, RoundEvent } from '../engine/round.ts';
import { CardKit, ChipKit, CARD_H, CARD_T, CHIP_T } from './assets.ts';
import { framePoints, type Insets, type Pose } from './camera.ts';
import { CHARACTERS, DEALER, DEALER_DROP, Figure, armClearance, type Clearance, type Mood } from './figures.ts';
import { makeLayout, type Layout, type Spot } from './layout.ts';
import { Surface } from './surface.ts';
import { buildEnvironment, buildRoom, buildTable, type TableParts } from './table.ts';
import { Clock, ease } from './tween.ts';

export type Quality = 'high' | 'medium' | 'low';
export type Sound = 'card' | 'flip' | 'chip' | 'chips' | 'shuffle' | 'tap';
export interface Guest {
  seat: number;
  /** Index into CHARACTERS, or null for the person playing. */
  character: number | null;
}

/** What the interface needs to draw flat labels over the scene. */
export interface Label {
  id: string;
  kind: 'total' | 'name' | 'mistake';
  seat: number;
  world: THREE.Vector3;
  text: string;
  tone: 'plain' | 'active' | 'good' | 'bad' | 'even' | 'gold';
  sub?: string;
  mine: boolean;
  /** One of several hands the player split into. */
  split?: boolean;
}

interface CardView {
  obj: THREE.Group;
  card: Card;
  up: boolean;
  /** Face already turned towards the players, so it may count in the total. */
  seen: boolean;
  token: number;
}
interface HandView {
  seat: number;
  id: number;
  cards: CardView[];
  bet: number;
  chips: THREE.Group[];
  outcome?: { outcome: Outcome; net: number };
  bust: boolean;
}

const QUALITY: Record<Quality, { dpr: number; shadow: number; felt: number; card: number }> = {
  high: { dpr: 2, shadow: 2048, felt: 2048, card: 384 },
  medium: { dpr: 1.8, shadow: 1024, felt: 2048, card: 320 },
  low: { dpr: 1, shadow: 512, felt: 1024, card: 256 },
};

const money = (n: number) => `$${Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(2)}`;

export class Stage {
  readonly clock = new Clock();
  readonly canvas: HTMLCanvasElement;
  /** False for reduced motion: cards appear in place and the camera cuts. */
  motion = true;
  showMistakes = true;
  onSound: (s: Sound) => void = () => {};
  onLabels: (labels: readonly Label[], project: (v: THREE.Vector3) => { x: number; y: number }) => void = () => {};
  onQuality: (q: Quality) => void = () => {};

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 2, 140);
  private readonly key: THREE.SpotLight;
  private readonly cards: CardKit;
  private readonly chips: ChipKit;
  private readonly fog = new THREE.Fog('#07130f', 24, 46);
  private readonly room = new THREE.Group();
  private table!: TableParts;
  private layout!: Layout;
  private readonly dealerFigure: Figure;
  private clearance!: Clearance;
  private readonly figures = new Map<number, Figure>();
  private guests: Guest[] = [];
  private userSeat = 4;
  private hands: HandView[] = [];
  private readonly insurance = new Map<number, THREE.Group>();
  private readonly marks = new Map<number, string>();
  private userBet: THREE.Group | null = null;
  private userBetAmount = 0;
  private readonly glow: THREE.Mesh;
  private activeKey: string | null = null;
  private pending: Promise<unknown>[] = [];
  private insets: Insets = { top: 60, right: 16, bottom: 150, left: 16 };
  private focus: 'table' | 'user' | 'dealer' = 'table';
  private pose: Pose | null = null;
  private poseToken = 0;
  private quality: Quality;
  private autoQuality = true;
  private width = 1;
  private height = 1;
  private last = 0;
  private time = 0;
  private dirty = true;
  private lastDraw = 0;
  private slow: number[] = [];
  private strikes = 0;
  private dealt = 0;
  private stopped = false;

  constructor(host: HTMLElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: quality !== 'low', powerPreference: 'high-performance' });
    const r = this.renderer;
    this.canvas = r.domElement;
    this.canvas.setAttribute('aria-hidden', 'true');
    host.append(this.canvas);
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    const anisotropy = Math.min(8, r.capabilities.getMaxAnisotropy());
    const q = QUALITY[quality];

    const s = this.scene;
    s.background = new THREE.Color('#07130f');
    s.fog = this.fog;
    s.environment = buildEnvironment(r);
    s.environmentIntensity = 0.55;
    this.key = new THREE.SpotLight('#fff0dd', 560, 0, 0.78, 0.75, 1.9);
    this.key.position.set(2.2, 13, 3.4);
    this.key.target.position.set(0, 0, 1);
    this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(q.shadow);
    this.key.shadow.normalBias = 0.035;
    this.key.shadow.bias = -0.0003;
    this.key.shadow.radius = 3.5;
    this.key.shadow.camera.near = 4;
    this.key.shadow.camera.far = 26;
    s.add(this.key, this.key.target);
    s.add(new THREE.HemisphereLight('#fff3e4', '#2a3a34', 0.9));
    const fill = new THREE.DirectionalLight('#ffe3c4', 0.55);
    fill.position.set(-4, 4, 12);
    const rim = new THREE.DirectionalLight('#ffb367', 0.8);
    rim.position.set(3, 6, -12);
    s.add(fill, rim, this.room);

    this.cards = new CardKit(q.card, anisotropy);
    this.chips = new ChipKit(160, anisotropy);
    this.dealerFigure = new Figure(DEALER, this.clock, 0.6);
    s.add(this.dealerFigure.group);

    const halo = document.createElement('canvas');
    halo.width = halo.height = 128;
    const x = halo.getContext('2d')!;
    x.filter = 'blur(6px)';
    x.fillStyle = '#fff';
    x.beginPath();
    x.roundRect(22, 22, 84, 84, 10);
    x.fill();
    this.glow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(halo), color: '#ffcf7a', transparent: true, opacity: 0, depthWrite: false }),
    );
    this.glow.position.y = 0.006;
    s.add(this.glow);

    this.applyQuality();
    this.resize(host.clientWidth || innerWidth, host.clientHeight || innerHeight);
    requestAnimationFrame(this.frame);
  }

  dispose(): void {
    this.stopped = true;
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------- set-up

  setQuality(q: Quality | 'auto'): void {
    this.autoQuality = q === 'auto';
    if (q !== 'auto' && q !== this.quality) {
      this.quality = q;
      this.applyQuality();
    }
  }

  private applyQuality(): void {
    const q = QUALITY[this.quality];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q.dpr));
    this.key.shadow.mapSize.setScalar(q.shadow);
    this.key.shadow.map?.dispose();
    this.key.shadow.map = null;
    if (this.width > 1) this.renderer.setSize(this.width, this.height);
    this.dirty = true;
  }

  resize(width: number, height: number): void {
    if (!width || !height) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const portrait = width / height < 0.85;
    if (!this.layout || this.layout.portrait !== portrait) this.build(portrait);
    this.reframe(true);
  }

  setInsets(i: Insets): void {
    const o = this.insets;
    if (o.top === i.top && o.bottom === i.bottom && o.left === i.left && o.right === i.right) return;
    this.insets = i;
    this.reframe(false);
  }

  private build(portrait: boolean): void {
    if (this.table) {
      this.scene.remove(this.table.group);
      this.table.group.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    this.layout = makeLayout(portrait);
    const q = QUALITY[this.quality];
    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.table = buildTable(this.layout, { feltSize: q.felt, anisotropy, rich: this.quality === 'high' });
    this.scene.add(this.table.group);
    this.room.clear();
    this.room.add(buildRoom(this.layout, anisotropy));
    const d = this.layout.dealerFigure;
    this.clearance = armClearance(new Surface(this.layout));
    this.dealerFigure.group.position.set(d.x, DEALER_DROP, d.z);
    this.dealerFigure.sitAt(this.clearance, portrait ? 0.78 : 0.95);
    this.key.angle = portrait ? 0.7 : 0.78;
    this.seatGuests();
    for (const h of this.hands) this.arrange(h, true);
    for (const h of this.hands) this.placeChips(h);
    for (const [seat, g] of this.insurance) this.place(g, this.insuranceSpot(seat));
    if (this.userBet) this.place(this.userBet, this.seatSpots(this.userSeat).bet);
    this.table.setDiscard(this.dealt);
  }

  setGuests(guests: Guest[], userSeat: number): void {
    this.guests = guests;
    this.userSeat = userSeat;
    this.seatGuests();
    this.reframe(false);
  }

  private seatGuests(): void {
    for (const f of this.figures.values()) this.scene.remove(f.group);
    const old = [...this.figures.values()];
    this.figures.clear();
    for (const g of this.guests) {
      if (g.character === null) continue;
      const c = CHARACTERS[g.character]!;
      const f = old.find((x) => x.character === c) ?? new Figure(c, this.clock, g.seat * 1.3 + g.character);
      const s = this.seatSpots(g.seat).figure;
      f.group.position.set(s.x, 0, s.z);
      // People near the user sit at a slight angle toward them rather than with their backs turned.
      const me = this.seatSpots(this.userSeat).figure;
      const turn = THREE.MathUtils.euclideanModulo(Math.atan2(me.x - s.x, me.z - s.z) - s.yaw + Math.PI, Math.PI * 2) - Math.PI;
      // On the narrow table their arms would then reach over the chips, so only heads turn there.
      f.group.rotation.y = s.yaw + (this.layout.portrait ? 0 : THREE.MathUtils.clamp(turn * 0.3, -0.45, 0.45));
      f.sitAt(this.clearance, this.layout.portrait ? 0.9 : 1.05);
      this.figures.set(g.seat, f);
      this.scene.add(f.group);
    }
    this.watchUser();
    this.table.stools.forEach((s, i) => (s.visible = i + 1 !== this.userSeat));
    this.dirty = true;
  }

  private seatSpots(seat: number) {
    return this.layout.seats[seat - 1]!;
  }

  // ---------------------------------------------------------------- camera

  private frameFor(focus: 'table' | 'user' | 'dealer'): Pose {
    const l = this.layout;
    const pts: THREE.Vector3[] = [];
    const around = (s: Spot, r: number, zr = r) => {
      for (const [dx, dz] of [[-r, -zr], [r, -zr], [-r, zr], [r, zr]] as const) pts.push(new THREE.Vector3(s.x + dx, 0, s.z + dz));
    };
    const me = this.seatSpots(this.userSeat);
    const azimuth = Math.atan2(me.nx, me.nz) * (l.portrait ? 0.1 : 0.2);
    around(l.dealer, 1.2 * l.cardScale, 0.8 * l.cardScale);
    const seat = (s: number) => {
      const p = this.seatSpots(s);
      around(p.cards, 0.9 * l.cardScale, 0.75 * l.cardScale);
      around(p.bet, 0.5);
    };
    seat(this.userSeat);
    const d = l.dealerFigure;
    for (const x of [-0.6, 0.6]) pts.push(new THREE.Vector3(d.x + x, 2.06 + DEALER_DROP, d.z));
    if (focus !== 'user') {
      for (const g of this.guests) seat(g.seat);
      if (!l.portrait) {
        pts.push(new THREE.Vector3(l.shoe.x + 1, 0.8, l.shoe.z - 0.5), new THREE.Vector3(l.discard.x - 0.7, 0.5, l.discard.z));
        for (const g of this.guests) {
          if (g.character === null) continue;
          const f = this.seatSpots(g.seat).figure;
          if (Math.abs(g.seat - 4) >= 2) pts.push(new THREE.Vector3(f.x + Math.sign(f.x) * 0.45, 1.9, f.z));
        }
      } else if (this.guests.length > 1) {
        for (const g of this.guests) {
          if (g.character === null) continue;
          const s = this.seatSpots(g.seat);
          pts.push(new THREE.Vector3(s.figure.x * 0.95, 1.2, s.figure.z));
        }
      }
    }
    return framePoints(pts, {
      azimuth,
      elevation: THREE.MathUtils.degToRad(l.portrait ? 63 : 47),
      fov: this.camera.fov,
      width: this.width,
      height: this.height,
      // The middle of a wide top bar is empty: hair may reach into it, and on a phone held sideways the face too.
      insets: l.portrait ? { ...this.insets, bottom: this.insets.bottom - 20 } : { ...this.insets, top: this.short ? 4 : this.insets.top - 10, bottom: this.insets.bottom - (this.short ? 0 : 20) },
      minDistance: l.portrait ? 15 : 10.5,
    });
  }

  private get short(): boolean {
    return !this.layout.portrait && this.height <= 520;
  }

  private handsInView(pose: Pose): boolean {
    const cam = this.camera.clone();
    cam.position.copy(pose.position);
    cam.quaternion.copy(pose.quaternion);
    cam.updateMatrixWorld();
    const r = this.layout.cardScale;
    return this.guests.every((g) => {
      const c = this.seatSpots(g.seat).cards;
      return [-0.6, 0.6].every((dx) => {
        const v = new THREE.Vector3(c.x + dx * r, 0, c.z + 0.85 * r).project(cam);
        return Math.abs(v.x) < 1 && (1 - v.y) * 0.5 * this.height < this.height - this.insets.bottom;
      });
    });
  }

  private reframe(cut: boolean): void {
    if (!this.layout) return;
    const wide = this.frameFor('table');
    let to = wide;
    if (this.focus === 'user' || this.short) {
      const near = this.frameFor('user');
      // A wide screen has room to keep the other players' faces in the picture.
      let k = this.focus === 'user' && (this.layout.portrait || this.short) ? 1 : 0.5;
      const at = (t: number): Pose => ({ position: wide.position.clone().lerp(near.position, t), quaternion: wide.quaternion.clone().slerp(near.quaternion, t) });
      // Ease in only as far as everyone's cards stay on screen and clear of the controls.
      while (k > 0.02 && !this.handsInView(at(k))) k -= 0.04;
      to = at(Math.max(0, k));
    }
    const token = ++this.poseToken;
    const from = this.pose ?? to;
    const a = { position: this.camera.position.clone(), quaternion: this.camera.quaternion.clone() };
    this.pose = to;
    this.dirty = true;
    if (cut || !this.motion || this.clock.instant || from === to) {
      this.camera.position.copy(to.position);
      this.camera.quaternion.copy(to.quaternion);
      return;
    }
    void this.clock.tween(
      0.95,
      (k) => {
        if (token !== this.poseToken) return;
        this.camera.position.lerpVectors(a.position, to.position, k);
        this.camera.quaternion.slerpQuaternions(a.quaternion, to.quaternion, k);
      },
      { curve: ease.inOut, real: true },
    );
  }

  setFocus(focus: 'table' | 'user' | 'dealer'): void {
    if (this.focus === focus) return;
    this.focus = focus;
    this.reframe(false);
  }

  // ---------------------------------------------------------------- movement

  private place(o: THREE.Object3D, s: Spot, y = 0): void {
    o.position.set(s.x, y, s.z);
    o.rotation.y = s.yaw;
  }

  private local(s: Spot, dx: number, dz: number): Spot {
    const c = Math.cos(s.yaw);
    const n = Math.sin(s.yaw);
    return { x: s.x + dx * c + dz * n, z: s.z - dx * n + dz * c, yaw: s.yaw };
  }

  /** Centre, size and spacing of a hand, allowing for splits. */
  private handFrame(h: HandView): { spot: Spot; scale: number } {
    if (h.seat === 0) return { spot: this.layout.dealer, scale: this.layout.cardScale };
    const mine = this.hands.filter((x) => x.seat === h.seat);
    const i = mine.indexOf(h);
    const n = mine.length;
    const s = this.seatSpots(h.seat).cards;
    const k = this.layout.cardScale;
    if (n === 1) return { spot: s, scale: k };
    if (n === 2) return { spot: this.local(s, (i - 0.5) * (h.seat === this.userSeat ? 1.34 : 1.24) * k, 0), scale: 0.8 * k };
    return { spot: this.local(s, ((i % 2) - 0.5) * (h.seat === this.userSeat ? 1.34 : 1.12) * k, (Math.floor(i / 2) - 0.5) * 1.16 * k - 0.2), scale: 0.64 * k };
  }

  private cardSpot(h: HandView, i: number): { spot: Spot; y: number; scale: number } {
    const { spot, scale } = this.handFrame(h);
    const n = h.cards.length;
    const room = h.seat === 0 ? 2.2 : 0.96;
    const step = Math.min(h.seat === 0 ? 1.08 : 0.42, room / Math.max(1, n - 1));
    return { spot: this.local(spot, (i - (n - 1) / 2) * step * scale, 0), y: CARD_T * 0.5 + i * (CARD_T + 0.004) + 0.004, scale };
  }

  private async moveCard(c: CardView, to: { spot: Spot; y: number; scale: number }, o: { seconds: number; up?: boolean; lift?: number; cut?: boolean }): Promise<void> {
    const token = ++c.token;
    const obj = c.obj;
    const from = obj.position.clone();
    const yaw0 = obj.rotation.y;
    const roll0 = obj.rotation.z;
    const s0 = obj.scale.x;
    const up = o.up ?? c.up;
    const roll1 = up ? 0 : Math.PI;
    c.up = up;
    const flips = Math.abs(roll1 - roll0) > 0.01;
    const lift = o.lift ?? (flips ? 0.62 : 0.05);
    const step = (k: number) => {
      if (token !== c.token) return;
      const f = THREE.MathUtils.clamp((k - 0.35) / 0.6, 0, 1);
      obj.position.set(from.x + (to.spot.x - from.x) * k, from.y + (to.y - from.y) * k + Math.sin(Math.PI * Math.min(1, k)) * lift, from.z + (to.spot.z - from.z) * k);
      obj.rotation.set(0, yaw0 + (to.spot.yaw - yaw0) * k, roll0 + (roll1 - roll0) * ease.inOut(f));
      obj.scale.setScalar(s0 + (to.scale - s0) * k);
      if (f >= 0.5) c.seen = up;
    };
    if (o.cut || !this.motion) {
      step(1);
      this.dirty = true;
      if (!o.cut) await this.clock.wait(0.1);
      return;
    }
    await this.clock.tween(o.seconds, step, { curve: ease.out });
  }

  private arrange(h: HandView, cut = false): void {
    h.cards.forEach((c, i) => void this.track(this.moveCard(c, this.cardSpot(h, i), { seconds: 0.28, lift: 0.02, cut })));
  }

  private track<T>(p: Promise<T>): Promise<T> {
    this.pending.push(p);
    return p;
  }

  async settled(): Promise<void> {
    while (this.pending.length) await Promise.all(this.pending.splice(0));
  }

  private async slide(g: THREE.Object3D, to: Spot, seconds: number, lift = 0.1, y = 0): Promise<void> {
    const from = g.position.clone();
    const step = (k: number) => {
      g.position.set(from.x + (to.x - from.x) * k, from.y + (y - from.y) * k + Math.sin(Math.PI * Math.min(1, k)) * lift, from.z + (to.z - from.z) * k);
    };
    if (!this.motion) {
      step(1);
      this.dirty = true;
      await this.clock.wait(0.08);
      return;
    }
    await this.clock.tween(seconds, step, { curve: ease.inOut });
  }

  // ---------------------------------------------------------------- chips

  private chipScale(h: HandView): number {
    const n = this.hands.filter((x) => x.seat === h.seat).length;
    return (n === 1 ? 1 : n === 2 ? 0.86 : 0.66) * (this.layout.portrait ? 1.15 : 1);
  }

  private betSpot(h: HandView, k: number): Spot {
    const mine = this.hands.filter((x) => x.seat === h.seat);
    const n = mine.length;
    const i = mine.indexOf(h);
    const s = this.seatSpots(h.seat).bet;
    const pitch = n === 1 ? 0 : n === 2 ? 1.1 : 0.62;
    const scale = this.chipScale(h);
    const many = h.chips.length;
    if (n > 2) return this.local(s, (i - (n - 1) / 2) * pitch, k * 0.42);
    return this.local(s, (i - (n - 1) / 2) * pitch + (k - (many - 1) / 2) * 0.64 * scale, 0);
  }

  private placeChips(h: HandView): void {
    h.chips.forEach((g, k) => {
      this.place(g, this.betSpot(h, k));
      g.scale.setScalar(this.chipScale(h));
    });
  }

  private railSpot(seat: number): Spot {
    const s = this.seatSpots(seat);
    return { x: s.bet.x + s.nx * 1.5, z: s.bet.z + s.nz * 1.5, yaw: s.bet.yaw };
  }

  private insuranceSpot(seat: number): Spot {
    return this.local(this.seatSpots(seat).bet, -0.86, -0.22);
  }

  private async putChips(amount: number, seat: number, to: Spot, scale = 1): Promise<THREE.Group> {
    const g = this.chips.stack(amount, seat * 7 + amount);
    this.place(g, this.railSpot(seat), 0.25);
    g.scale.setScalar(scale);
    this.scene.add(g);
    await this.slide(g, to, 0.36, 0.18);
    return g;
  }

  private async takeChips(list: THREE.Group[]): Promise<void> {
    const t = this.layout.tray;
    await Promise.all(
      list.map(async (g) => {
        await this.slide(g, { x: t.x + (g.position.x > 0 ? 0.5 : -0.5), z: t.z + 0.3, yaw: 0 }, 0.5, 0.35, 0.15);
        this.scene.remove(g);
      }),
    );
  }

  private async payChips(h: HandView, amount: number): Promise<void> {
    const g = this.chips.stack(amount, h.seat * 13 + amount);
    g.scale.setScalar(this.chipScale(h));
    const t = this.layout.tray;
    g.position.set(t.x, 0.2, t.z + 0.3);
    this.scene.add(g);
    const seat = this.hands.filter((x) => x.seat === h.seat).length;
    const at = this.betSpot(h, 0);
    h.chips.push(g);
    const beside = seat > 1 ? this.local(at, 0, -0.6) : this.local(at, 0.66 * (h.chips.length - 1), 0);
    await this.slide(g, beside, 0.5, 0.4);
    this.onSound('chip');
  }

  private async returnChips(seat: number, list: THREE.Group[]): Promise<void> {
    const to = this.railSpot(seat);
    await Promise.all(
      list.map(async (g) => {
        await this.slide(g, to, 0.42, 0.2, 0.3);
        this.scene.remove(g);
      }),
    );
  }

  /** The stake shown in the user's circle while betting. */
  setUserBet(amount: number): void {
    const grew = amount > this.userBetAmount;
    this.userBetAmount = amount;
    if (this.userBet) this.scene.remove(this.userBet);
    this.userBet = null;
    this.dirty = true;
    if (amount <= 0) return;
    const g = (this.userBet = this.chips.stack(amount, 3));
    this.place(g, this.seatSpots(this.userSeat).bet);
    this.scene.add(g);
    const top = g.children[g.children.length - 1]!;
    if (grew && this.motion) {
      const y = top.position.y;
      void this.clock.tween(0.24, (k) => (top.position.y = y + (1 - k) * 0.9), { curve: (t) => t * t, real: true });
    }
  }

  // ---------------------------------------------------------------- rounds

  /** Moves every stake into place for a new round. */
  async openRound(bets: ReadonlyArray<{ seat: number; bet: number }>): Promise<void> {
    this.marks.clear();
    this.hands = bets.map((b) => ({ seat: b.seat, id: 0, cards: [], bet: b.bet, chips: [], bust: false }));
    this.hands.push({ seat: 0, id: 0, cards: [], bet: 0, chips: [], bust: false });
    let others = 0;
    for (const h of this.hands) {
      if (h.seat === 0) continue;
      if (h.seat === this.userSeat && this.userBet) {
        h.chips.push(this.userBet);
        this.userBet = null;
        this.userBetAmount = 0;
        continue;
      }
      others++;
      await this.clock.wait(0.05);
      const g = this.chips.stack(h.bet, h.seat * 7 + h.bet);
      h.chips.push(g);
      this.place(g, this.railSpot(h.seat), 0.25);
      this.scene.add(g);
      this.track(this.slide(g, this.betSpot(h, 0), 0.34, 0.18));
    }
    if (others) this.onSound('chips');
    await this.settled();
  }

  private hand(seat: number, id: number): HandView {
    const h = this.hands.find((x) => x.seat === seat && x.id === id);
    if (!h) throw new Error(`No hand ${seat}/${id}`);
    return h;
  }

  private watch(seat: number, id: number): void {
    if (seat === this.userSeat) return this.watchUser();
    const { spot } = this.handFrame(this.hand(seat, id));
    const p = new THREE.Vector3(spot.x, 0, spot.z);
    for (const f of [this.dealerFigure, ...this.figures.values()]) {
      f.lookAt(f.group.worldToLocal(p.clone()));
    }
  }

  /** While the table waits for the user, everyone turns to them, so their faces show. */
  private watchUser(): void {
    const s = this.seatSpots(this.userSeat);
    const p = new THREE.Vector3(s.figure.x + s.nx * 1.5, this.layout.portrait ? 5 : 3, s.figure.z + s.nz * 1.5);
    for (const f of [this.dealerFigure, ...this.figures.values()]) f.lookAt(f.group.worldToLocal(p.clone()));
  }

  async play(e: RoundEvent): Promise<void> {
    this.dirty = true;
    const opening = this.dealt >= 0 && this.activeKey === null && this.hands.some((h) => h.cards.length < 2);
    if (e.t !== 'deal') await this.settled();
    switch (e.t) {
      case 'deal':
        return this.deal(e.seat, e.hand, e.card, !e.down, opening);
      case 'insuranceOpen':
        this.watch(0, 0);
        return;
      case 'insurance':
        if (e.mistake) this.mark(e.seat, e.mistake);
        if (e.amount) {
          this.onSound('chip');
          this.insurance.set(e.seat, await this.putChips(e.amount, e.seat, this.insuranceSpot(e.seat), 0.8));
          if (e.mistake) await this.clock.wait(0.5);
        }
        return;
      case 'peek':
        return this.peek();
      case 'turn': {
        const h = this.hand(e.seat, e.hand);
        this.activeKey = key(h);
        this.watch(e.seat, e.hand);
        this.glowOn(h);
        this.setFocus(e.seat === this.userSeat ? 'user' : 'table');
        await this.clock.wait(e.seat === this.userSeat ? 0.15 : 0.34);
        return;
      }
      case 'action': {
        const f = this.figures.get(e.seat);
        if (e.mistake) {
          this.mark(e.seat, e.mistake);
          for (const [s, other] of this.figures) if (s !== e.seat && this.showMistakes && (s * 7 + e.hand) % 2) void other.react('wince');
        }
        if (f) await f.gesture(e.action);
        else this.onSound('tap');
        if (e.mistake) await this.clock.wait(0.45);
        return;
      }
      case 'double': {
        const h = this.hand(e.seat, e.hand);
        const add = e.bet / 2;
        const g = this.chips.stack(add, e.seat * 5 + add);
        h.chips.push(g);
        this.place(g, this.railSpot(e.seat), 0.25);
        g.scale.setScalar(this.chipScale(h));
        this.scene.add(g);
        this.onSound('chips');
        h.bet = e.bet;
        await Promise.all(h.chips.map((c, k) => this.slide(c, this.betSpot(h, k), 0.34, k ? 0.18 : 0)));
        return;
      }
      case 'split':
        return this.split(e);
      case 'bust': {
        const h = this.hand(e.seat, e.hand);
        h.bust = true;
        void this.figures.get(e.seat)?.react('lose');
        await this.clock.wait(0.3);
        const chips = h.chips.splice(0);
        this.onSound('chips');
        void this.track(this.takeChips(chips));
        await this.clock.wait(0.2);
        return;
      }
      case 'reveal': {
        this.activeKey = '0/0';
        this.glowOff();
        this.setFocus('table');
        this.watch(0, 0);
        const h = this.hand(0, 0);
        this.onSound('flip');
        await this.moveCard(h.cards[1]!, this.cardSpot(h, 1), { seconds: 0.5, up: true });
        await this.clock.wait(0.3);
        return;
      }
      case 'insuranceSettle': {
        const g = this.insurance.get(e.seat);
        this.insurance.delete(e.seat);
        if (!g) return;
        if (e.net > 0) {
          const pay = this.chips.stack(e.net, 2);
          pay.scale.setScalar(0.8);
          pay.position.set(this.layout.tray.x, 0.2, this.layout.tray.z + 0.3);
          this.scene.add(pay);
          await this.slide(pay, this.local(this.insuranceSpot(e.seat), 0, -0.55), 0.45, 0.35);
          this.onSound('chip');
          void this.track(this.returnChips(e.seat, [g, pay]));
        } else void this.track(this.takeChips([g]));
        await this.clock.wait(0.2);
        return;
      }
      case 'settle': {
        const h = this.hand(e.result.seat, e.result.hand);
        h.outcome = { outcome: e.result.outcome, net: e.result.net };
        const { net, outcome } = e.result;
        if (outcome === 'bust') return;
        if (net > 0) void this.track(this.payChips(h, net));
        else if (outcome === 'surrender') {
          const back = this.chips.stack(h.bet / 2, 4);
          const g = h.chips.splice(0);
          this.place(back, this.betSpot(h, 0));
          this.scene.add(back);
          h.chips.push(back);
          void this.track(this.takeChips(g));
        } else if (net < 0) void this.track(this.takeChips(h.chips.splice(0)));
        await this.clock.wait(0.16);
        return;
      }
      case 'end': {
        this.activeKey = null;
        for (const [seat, f] of this.figures) {
          const nets = this.hands.filter((h) => h.seat === seat && !h.bust).map((h) => h.outcome?.net ?? 0);
          if (!nets.length) continue;
          const n = nets.reduce((a, b) => a + b, 0);
          const mood: Mood = n > 0 ? 'win' : n < 0 ? 'lose' : 'push';
          void this.clock.wait((seat % 4) * 0.12).then(() => f.react(mood));
        }
        await this.clock.wait(0.2);
        return;
      }
    }
  }

  private async deal(seat: number, id: number, card: Card, up: boolean, opening: boolean): Promise<void> {
    const h = this.hand(seat, id);
    const obj = this.cards.make(card);
    const m = this.table.mouth;
    obj.position.copy(m);
    obj.rotation.set(0, this.table.mouthYaw, Math.PI);
    obj.scale.setScalar(this.layout.cardScale * 0.9);
    this.scene.add(obj);
    const view: CardView = { obj, card, up: false, seen: false, token: 0 };
    h.cards.push(view);
    this.dealt++;
    this.arrangeExcept(h, view);
    const to = this.cardSpot(h, h.cards.length - 1);
    this.onSound('card');
    void this.dealerFigure.reach(this.dealerFigure.group.worldToLocal(new THREE.Vector3(to.spot.x, 0.3, to.spot.z)), 0.22);
    if (seat && this.activeKey === `${seat}/${id}`) this.glowOn(h);
    const p = this.moveCard(view, to, { seconds: 0.52, up });
    if (opening) {
      void this.track(p);
      await this.clock.wait(0.19);
    } else {
      await p;
      await this.clock.wait(seat === 0 ? 0.34 : 0.12);
    }
  }

  private arrangeExcept(h: HandView, skip: CardView): void {
    h.cards.forEach((c, i) => c !== skip && void this.track(this.moveCard(c, this.cardSpot(h, i), { seconds: 0.26, lift: 0.02 })));
  }

  private async peek(): Promise<void> {
    this.watch(0, 0);
    const c = this.hand(0, 0).cards[1]!;
    void this.dealerFigure.reach(new THREE.Vector3(0.5, 0.2, 2), 0.25);
    if (!this.motion) return this.clock.wait(0.3);
    const o = c.obj;
    const y = o.position.y;
    await this.clock.tween(
      0.8,
      (k) => {
        const a = Math.sin(Math.PI * k) * 0.3;
        o.rotation.x = a;
        o.position.y = y + Math.sin(a) * CARD_H * 0.5;
      },
      { curve: ease.linear },
    );
    o.rotation.x = 0;
    o.position.y = y;
  }

  private async split(e: Extract<RoundEvent, { t: 'split' }>): Promise<void> {
    const h = this.hand(e.seat, e.hand);
    const fresh: HandView = { seat: e.seat, id: e.newHand, cards: [h.cards.pop()!], bet: e.bet, chips: [], bust: false };
    this.hands.splice(this.hands.indexOf(h) + 1, 0, fresh);
    const mine = this.hands.filter((x) => x.seat === e.seat);
    for (const x of mine) this.arrange(x);
    const g = this.chips.stack(e.bet, e.seat * 3 + e.bet);
    fresh.chips.push(g);
    this.place(g, this.railSpot(e.seat), 0.25);
    this.scene.add(g);
    this.onSound('chips');
    for (const x of mine) {
      x.chips.forEach((c, k) => {
        c.scale.setScalar(this.chipScale(x));
        void this.track(this.slide(c, this.betSpot(x, k), 0.36, c === g ? 0.2 : 0));
      });
    }
    this.glowOn(h);
    await this.settled();
  }

  private mark(seat: number, m: PlayMistake): void {
    const verb = { hit: 'Hit', stand: 'Stood', double: 'Doubled', split: 'Split', surrender: 'Surrendered', insurance: 'Took insurance' }[m.took];
    const s = m.situation;
    const what = m.kind === 'insurance' ? '' : ` ${s.pair ? (s.pair === 1 ? 'aces' : `${s.pair}s`) : `${s.soft ? 'soft ' : ''}${s.total}`} vs ${s.up === 1 ? 'A' : s.up}`;
    this.marks.set(seat, `${verb}${what}`);
  }

  /** Clears cards to the discard tray and returns winnings to their owners. */
  async clear(cut = false): Promise<void> {
    await this.settled();
    this.activeKey = null;
    this.glowOff();
    this.setFocus('table');
    this.watchUser();
    const hands = this.hands;
    this.hands = [];
    this.marks.clear();
    this.dirty = true;
    const cards = hands.flatMap((h) => h.cards);
    const chips = hands.flatMap((h) => h.chips.map((g) => ({ g, seat: h.seat })));
    const ins = [...this.insurance.values()];
    this.insurance.clear();
    for (const g of ins) this.scene.remove(g);
    if (cut || this.clock.instant || !this.motion) {
      for (const c of cards) this.scene.remove(c.obj);
      for (const { g } of chips) this.scene.remove(g);
    } else if (cards.length) {
      if (chips.length) this.onSound('chips');
      for (const { g, seat } of chips) void this.returnChips(seat, [g]);
      await this.clock.wait(0.14);
      this.onSound('card');
      const d = this.layout.discard;
      await Promise.all(
        cards.map(async (c, i) => {
          await this.clock.wait(Math.min(0.3, i * 0.014));
          await this.moveCard(c, { spot: d, y: 0.25 + this.dealt * 0.0035, scale: 1 }, { seconds: 0.42, up: false, lift: 0.5 });
          this.scene.remove(c.obj);
        }),
      );
    }
    this.table.setDiscard(this.dealt);
  }

  setShoe(used: number, size: number): void {
    this.dealt = used;
    this.table.setShoeLevel(1 - used / size);
    this.table.setDiscard(used);
    this.dirty = true;
  }

  async shuffle(size: number): Promise<void> {
    this.onSound('shuffle');
    this.dealt = 0;
    this.table.setDiscard(0);
    if (this.motion && !this.clock.instant) {
      const d = this.layout.discard;
      const s = this.layout.shoe;
      await Promise.all(
        Array.from({ length: 12 }, async (_, i) => {
          const obj = this.cards.make(0);
          const c: CardView = { obj, card: 0, up: false, seen: false, token: 0 };
          this.place(obj, d, 0.5);
          obj.rotation.z = Math.PI;
          this.scene.add(obj);
          await this.clock.wait(i * 0.05);
          await this.moveCard(c, { spot: this.local(s, 0, -1.1), y: 0.95, scale: 0.9 }, { seconds: 0.55, lift: 1.3 });
          this.scene.remove(obj);
        }),
      );
    }
    this.setShoe(0, size);
    await this.clock.wait(0.2);
  }

  private glowOn(h: HandView): void {
    const { spot, scale } = this.handFrame(h);
    const w = Math.min(1.96, 1 + 0.42 * Math.max(1, h.cards.length - 1)) * scale;
    this.glow.scale.set((w + 0.34) * 1.5, 1, (CARD_H * scale + 0.34) * 1.5);
    this.glow.position.set(spot.x, 0.006, spot.z);
    this.glow.rotation.y = spot.yaw;
    (this.glow.material as THREE.MeshBasicMaterial).opacity = 0.8;
  }

  private glowOff(): void {
    (this.glow.material as THREE.MeshBasicMaterial).opacity = 0;
  }

  // ---------------------------------------------------------------- labels

  private labels(): Label[] {
    const out: Label[] = [];
    const nameOf = new Map(this.guests.map((g) => [g.seat, g.character]));
    for (const h of this.hands) {
      const shown = h.cards.filter((c) => c.seen).map((c) => c.card);
      if (!shown.length) continue;
      const { spot, scale } = this.handFrame(h);
      const at = this.local(spot, 0, CARD_H * 0.5 * scale);
      const mine = h.seat === this.userSeat;
      const t = handTotal(shown);
      const split = this.hands.filter((x) => x.seat === h.seat).length > 1;
      const natural = h.cards.length === 2 && !split && isBlackjack(shown);
      let text = natural ? 'Blackjack' : t.soft && t.total < 21 && !h.outcome && h.seat !== 0 ? `${t.total - 10}/${t.total}` : String(t.total);
      if (h.seat === 0 && t.soft && t.total < 21 && shown.length === 1) text = 'A';
      let tone: Label['tone'] = natural ? 'gold' : this.activeKey === key(h) ? 'active' : 'plain';
      let sub: string | undefined;
      if (h.bust) {
        tone = 'bad';
        sub = 'Bust';
      }
      if (h.seat === 0 && t.total > 21) {
        sub = 'Bust';
        tone = 'bad';
      }
      const o = h.outcome;
      if (o) {
        tone = o.net > 0 ? (o.outcome === 'blackjack' ? 'gold' : 'good') : o.net < 0 ? 'bad' : 'even';
        const word = { blackjack: 'Blackjack', win: 'Win', push: 'Push', lose: 'Lose', bust: 'Bust', surrender: 'Surrender' }[o.outcome];
        if (o.outcome === 'blackjack') text = '21';
        sub = mine && o.net && !split ? `${word} ${o.net > 0 ? '+' : '−'}${money(Math.abs(o.net))}` : word;
      }
      out.push({ id: `t${h.seat}/${h.id}`, kind: 'total', seat: h.seat, world: new THREE.Vector3(at.x, 0.03, at.z), text, tone, mine, split, ...(sub && { sub }) });
    }
    for (const g of this.guests) {
      if (g.character === null) continue;
      const s = this.seatSpots(g.seat);
      const world = new THREE.Vector3(s.bet.x + s.nx * 1.02, 0.3, s.bet.z + s.nz * 1.02);
      out.push({ id: `n${g.seat}`, kind: 'name', seat: g.seat, world, text: CHARACTERS[nameOf.get(g.seat)!]!.name, tone: 'plain', mine: false });
      const m = this.marks.get(g.seat);
      if (m && this.showMistakes) out.push({ id: `m${g.seat}`, kind: 'mistake', seat: g.seat, world: world.clone(), text: m, tone: this.activeKey?.startsWith(`${g.seat}/`) ? 'active' : 'bad', mine: false });
    }
    return out;
  }

  private readonly project = (v: THREE.Vector3): { x: number; y: number } => {
    const p = v.clone().project(this.camera);
    return { x: ((p.x + 1) / 2) * this.width, y: ((1 - p.y) / 2) * this.height };
  };

  // ---------------------------------------------------------------- loop

  private readonly frame = (now: number): void => {
    if (this.stopped) return;
    requestAnimationFrame(this.frame);
    const raw = (now - this.last) / 1000;
    this.last = now;
    if (document.hidden) return;
    const dt = Math.min(raw, 0.05);
    const busy = this.clock.busy;
    this.clock.update(dt);
    this.time += dt;
    // Idle motion is subtle enough for half rate; with reduced motion, draw only on change.
    if (!busy && !this.dirty && (!this.motion || now - this.lastDraw < 32)) return;
    const since = Math.min(0.1, (now - this.lastDraw) / 1000);
    this.lastDraw = now;
    for (const f of [this.dealerFigure, ...this.figures.values()]) f.update(this.time, since, this.motion);
    this.camera.updateMatrixWorld();
    // Measured from the table, since a tall screen puts the camera much farther away.
    const away = this.camera.position.length();
    this.fog.near = away + 4;
    this.fog.far = away + 26;
    this.renderer.render(this.scene, this.camera);
    this.onLabels(this.labels(), this.project);
    this.dirty = false;
    if (busy) this.govern(raw);
  };

  /** Steps quality down when animation cannot hold about 40 frames a second. */
  private govern(raw: number): void {
    if (!this.autoQuality || raw > 0.5) return;
    this.slow.push(raw);
    if (this.slow.length < 50) return;
    const median = this.slow.sort((a, b) => a - b)[25]!;
    this.slow = [];
    this.strikes = median < 0.0255 ? 0 : this.strikes + 1;
    if (this.strikes < 2 || this.quality === 'low') return;
    this.strikes = 0;
    this.quality = this.quality === 'high' ? 'medium' : 'low';
    this.applyQuality();
    this.onQuality(this.quality);
  }

  invalidate(): void {
    this.dirty = true;
  }

  /** Test aid: card, chip and dealer points that a figure hides from the camera. */
  occluded(): string[] {
    const ray = new THREE.Raycaster();
    const figs = [...this.figures.values()].map((f) => f.group);
    const out: string[] = [];
    const test = (name: string, p: THREE.Vector3) => {
      const d = p.clone().sub(this.camera.position);
      ray.set(this.camera.position, d.clone().normalize());
      ray.far = d.length() - 0.05;
      if (ray.intersectObjects(figs, true).length) out.push(name);
    };
    for (const h of this.hands) {
      h.cards.forEach((c, i) => {
        for (const [x, z] of [[0, 0], [-0.45, -0.65], [0.45, -0.65], [-0.45, 0.65], [0.45, 0.65]] as const)
          test(`card ${h.seat}/${h.id}#${i}`, c.obj.localToWorld(new THREE.Vector3(c.up ? x : -x, 0, z)));
      });
      for (const g of h.chips) test(`chips ${h.seat}/${h.id}`, g.position.clone().setY(CHIP_T));
    }
    return [...new Set(out)];
  }

}

const key = (h: HandView) => `${h.seat}/${h.id}`;
