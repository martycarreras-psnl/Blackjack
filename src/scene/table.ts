import * as THREE from 'three';
import { CHIPS, DISPLAY, SANS, canvas, drawCarpet, drawChipEdge, drawChipFace, drawFibre, drawGlow } from './art.ts';
import { CARD_H, CARD_W, CHIP_R } from './assets.ts';
import { FLOOR_Y, offsetPoint, type Layout } from './layout.ts';

type P = { x: number; z: number };

/** Outline of the felt, counter-clockwise from above, with outward normals. */
function outline(l: Layout): { pts: P[]; curveEnd: number } {
  const pts: P[] = [];
  const n = 120;
  for (let i = 0; i <= n; i++) {
    const t = Math.PI / 2 - (Math.PI * i) / n;
    const p = offsetPoint(l.a, l.b, t, l.edgeOffset);
    pts.push({ x: p.x, z: p.z });
  }
  const curveEnd = pts.length - 1;
  const X = l.a + l.edgeOffset;
  const r = l.portrait ? 1.5 : 2.2;
  const zb = l.backZ;
  const corner = (cx: number, from: number, to: number) => {
    for (let i = 0; i <= 14; i++) {
      const a = from + ((to - from) * i) / 14;
      pts.push({ x: cx + Math.cos(a) * r, z: zb + r - Math.sin(a) * r });
    }
  };
  corner(-X + r, Math.PI, Math.PI / 2);
  corner(X - r, Math.PI / 2, 0);
  return { pts, curveEnd };
}

/** Sweeps a closed profile (u outward, v up) around a closed path. */
function sweep(path: P[], profile: Array<[number, number]>, closed = true): THREE.BufferGeometry {
  const n = path.length;
  const m = profile.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let run = 0;
  const rings = closed ? n + 1 : n;
  for (let i = 0; i < rings; i++) {
    const p = path[i % n]!;
    const a = closed ? path[(i - 1 + n) % n]! : path[Math.max(0, i - 1)]!;
    const b = closed ? path[(i + 1) % n]! : path[Math.min(n - 1, i + 1)]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = dz / len;
    const nz = -dx / len;
    if (i > 0) {
      const q = path[(i - 1) % n]!;
      run += Math.hypot(p.x - q.x, p.z - q.z);
    }
    for (let j = 0; j <= m; j++) {
      const [u, v] = profile[j % m]!;
      pos.push(p.x + nx * u, v, p.z + nz * u);
      uv.push(run, j / m);
    }
  }
  const w = m + 1;
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < m; j++) {
      const a = i * w + j;
      idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const ellipseProfile = (u0: number, v0: number, ru: number, rv: number, n = 20): Array<[number, number]> =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [u0 + Math.cos(a) * ru, v0 + Math.sin(a) * rv];
  });

function feltTexture(l: Layout, size: number): { tex: THREE.CanvasTexture; w: number; d: number; cx: number; cz: number } {
  const X = l.a + l.edgeOffset + 0.1;
  const zMax = l.b + l.edgeOffset + 0.1;
  const zMin = l.backZ - 0.1;
  const w = X * 2;
  const d = zMax - zMin;
  const k = size / Math.max(w, d);
  const [el, ctx] = canvas(Math.round(w * k), Math.round(d * k));
  ctx.scale(k, k);
  ctx.translate(X, -zMin);

  const g = ctx.createRadialGradient(0, l.b * 0.35, 0.5, 0, l.b * 0.35, Math.max(w, d) * 0.62);
  g.addColorStop(0, '#0e5540');
  g.addColorStop(0.5, '#0a4332');
  g.addColorStop(1, '#062a20');
  ctx.fillStyle = g;
  ctx.fillRect(-X, zMin, w, d);

  const gold = '#d9b36c';
  const ring = (off: number, width: number, alpha: number, tMax = 1.5) => {
    ctx.beginPath();
    for (let i = 0; i <= 100; i++) {
      const p = offsetPoint(l.a, l.b, -tMax + (2 * tMax * i) / 100, off);
      ctx.lineTo(p.x, p.z);
    }
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = gold;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  // Lettering follows an inner ellipse, set letter by letter along its length.
  const arcText = (text: string, off: number, size: number, font: string, spacing: number, alpha: number, e = { a: l.a, b: l.b, z: 0 }) => {
    ctx.save();
    ctx.font = font.replace('SIZE', String(size));
    ctx.fillStyle = gold;
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const widths = [...text].map((ch) => ctx.measureText(ch).width + spacing);
    const total = widths.reduce((x, y) => x + y, 0);
    const walk = (s: number): number => {
      // parameter t at signed arc length s from the centre
      let t = 0;
      let run = 0;
      const dt = Math.sign(s) * 0.002;
      while (run < Math.abs(s) && Math.abs(t) < 1.5) {
        const p = offsetPoint(e.a, e.b, t, off);
        t += dt;
        const q = offsetPoint(e.a, e.b, t, off);
        run += Math.hypot(q.x - p.x, q.z - p.z);
      }
      return t;
    };
    let s = -total / 2;
    [...text].forEach((ch, i) => {
      const t = walk(s + widths[i]! / 2);
      const p = offsetPoint(e.a, e.b, t, off);
      ctx.save();
      ctx.translate(p.x, p.z + e.z);
      ctx.rotate(-Math.atan2(p.nx, p.nz));
      ctx.fillText(ch, 0, 0);
      ctx.restore();
      s += widths[i]!;
    });
    ctx.restore();
  };
  if (l.portrait) {
    const e = { a: 4.6, b: 4.6, z: -1.5 };
    arcText('BLACKJACK', -0.55, 0.52, `700 SIZEpx ${DISPLAY}`, 0.05, 0.95, e);
    arcText('PAYS 3 TO 2', 0.08, 0.4, `700 SIZEpx ${DISPLAY}`, 0.05, 0.95, e);
    arcText('DEALER STANDS ON ALL 17s', 0.58, 0.17, `600 SIZEpx ${SANS}`, 0.03, 0.75, e);
  } else {
    arcText('BLACKJACK PAYS 3 TO 2', -1.38, 0.52, `700 SIZEpx ${DISPLAY}`, 0.12, 0.95);
    arcText('DEALER STANDS ON ALL 17s   ·   INSURANCE PAYS 2 TO 1', -1.93, 0.2, `600 SIZEpx ${SANS}`, 0.06, 0.75);
  }
  if (!l.portrait) ring(-1.0, 0.022, 0.5);
  ring(l.edgeOffset - 0.22, 0.022, 0.5);

  // Betting circles
  for (const s of l.seats) {
    ctx.lineWidth = 0.045;
    ctx.strokeStyle = gold;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(s.bet.x, s.bet.z, 0.47, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 0.018;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.arc(s.bet.x, s.bet.z, 0.55, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Dealer's card frame
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 0.022;
  ctx.beginPath();
  const ch = CARD_H * l.cardScale;
  const cw = l.portrait ? 1.95 : 1.75;
  ctx.roundRect(l.dealer.x - cw, l.dealer.z - ch / 2 - 0.13, cw * 2, ch + 0.26, 0.18);
  ctx.stroke();
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(el);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, w, d, cx: 0, cz: (zMax + zMin) / 2 };
}

export interface TableParts {
  group: THREE.Group;
  /** Where cards leave the shoe, and the direction they travel. */
  mouth: THREE.Vector3;
  mouthYaw: number;
  setShoeLevel: (fraction: number) => void;
  setDiscard: (count: number) => void;
  /** Stools by seat, seat 1 first. */
  stools: THREE.Group[];
}

export function buildTable(l: Layout, o: { feltSize: number; anisotropy: number; rich: boolean }): TableParts {
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], cast = true, receive = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    group.add(m);
    return m;
  };
  const brass = new THREE.MeshStandardMaterial({ color: '#c8964a', metalness: 1, roughness: 0.27 });
  const wood = new THREE.MeshStandardMaterial({ color: '#33170d', roughness: 0.36, metalness: 0.05 });
  const fibre = new THREE.CanvasTexture(drawFibre());
  fibre.wrapS = fibre.wrapT = THREE.RepeatWrapping;
  const leather = new THREE.MeshStandardMaterial({ color: '#2a1712', roughness: 0.48, bumpMap: fibre, bumpScale: 0.6 });

  const R = l.railScale;
  const { pts } = outline(l);

  // Felt
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.z)));
  const felt = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  const f = feltTexture(l, o.feltSize);
  f.tex.anisotropy = o.anisotropy;
  const pos = felt.attributes.position!;
  const uv = felt.attributes.uv!;
  const bumpUv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) - f.cx) / f.w + 0.5, 0.5 - (pos.getZ(i) - f.cz) / f.d);
    bumpUv[i * 2] = pos.getX(i) * 0.9;
    bumpUv[i * 2 + 1] = pos.getZ(i) * 0.9;
  }
  felt.setAttribute('uv1', new THREE.BufferAttribute(bumpUv, 2));
  const weave = fibre.clone();
  weave.channel = 1;
  const feltMat = o.rich
    ? new THREE.MeshPhysicalMaterial({ map: f.tex, roughness: 0.95, bumpMap: weave, bumpScale: 1.1, sheen: 0.5, sheenRoughness: 0.55, sheenColor: new THREE.Color('#3fae82') })
    : new THREE.MeshStandardMaterial({ map: f.tex, roughness: 0.95 });
  feltMat.envMapIntensity = 0.25;
  add(felt, feltMat, false);

  // Brass inlay, leather rail, wooden apron
  add(sweep(pts, ellipseProfile(0.03, 0.01, 0.055, 0.045, 10)), brass, false);
  add(sweep(pts, ellipseProfile(0.5 * R, 0.03, 0.44 * R, 0.22 * R + 0.03, 24)), leather);
  add(sweep(pts, ellipseProfile(0.95 * R, -0.14, 0.06, 0.06, 10)), brass);
  add(sweep(pts, [[0.1, -1.0], [0.5 * R, -0.95], [0.82 * R, -0.55], [0.9 * R, -0.12], [0.1, -0.12]]), wood);
  add(sweep(pts, ellipseProfile(0.52 * R, -0.97, 0.045, 0.045, 8)), brass);
  const pedestal = new THREE.CylinderGeometry(1.5, 2.3, -FLOOR_Y - 0.9, 40);
  pedestal.scale(l.portrait ? 1 : 1.9, 1, 1);
  add(pedestal, wood).position.set(0, (FLOOR_Y - 0.9) / 2, l.b * 0.25);

  // Chip tray
  const tray = new THREE.Group();
  tray.position.set(l.tray.x, 0, l.tray.z);
  const tubeCount = l.portrait ? 7 : 9;
  const pitch = CHIP_R * 2 + 0.05;
  const tw = tubeCount * pitch + 0.16;
  const base = new THREE.Mesh(new THREE.BoxGeometry(tw, 0.1, 1.02), wood);
  base.position.y = 0.05;
  const lip = new THREE.Mesh(new THREE.BoxGeometry(tw + 0.1, 0.05, 1.12), brass);
  lip.position.y = 0.025;
  tray.add(lip, base);
  const faceGeo = new THREE.CylinderGeometry(CHIP_R * 0.94, CHIP_R * 0.94, 0.9, 28, 1);
  const order = [5, 25, 100, 500, 1000, 500, 100, 25, 5];
  const values = l.portrait ? order.slice(1, 8) : order;
  const edgeMats = new Map<number, THREE.Material[]>();
  values.forEach((v, i) => {
    let mats = edgeMats.get(v);
    if (!mats) {
      const d = CHIPS.find((c) => c.value === v)!;
      const e = drawChipEdge(d);
      const [rep, rx] = canvas(512, 384);
      for (let y = 0; y < 12; y++) rx.drawImage(e, ((y * 37) % 60) - 30, y * 32, 572, 32);
      const t = new THREE.CanvasTexture(rep);
      t.colorSpace = THREE.SRGBColorSpace;
      const ft = new THREE.CanvasTexture(drawChipFace(d, 128));
      ft.colorSpace = THREE.SRGBColorSpace;
      const face = new THREE.MeshStandardMaterial({ map: ft, roughness: 0.5 });
      mats = [new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }), face, face];
      edgeMats.set(v, mats);
    }
    const roll = new THREE.Mesh(faceGeo, mats);
    roll.rotation.x = Math.PI / 2;
    roll.position.set((i - (values.length - 1) / 2) * pitch, 0.16, 0);
    roll.castShadow = roll.receiveShadow = true;
    tray.add(roll);
  });
  for (const m of [lip, base]) m.castShadow = m.receiveShadow = true;
  group.add(tray);

  // Shoe: lacquered body, brass fittings, a visible block of cards, angled toward the table
  const shoe = new THREE.Group();
  shoe.position.set(l.shoe.x, 0, l.shoe.z);
  shoe.rotation.y = l.shoe.yaw;
  shoe.scale.setScalar(l.portrait ? 0.95 : 0.9);
  const lacquer = new THREE.MeshPhysicalMaterial({ color: '#141013', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.12 });
  const L = 2.5;
  const W = CARD_W + 0.3;
  const wall = new THREE.Shape();
  wall.moveTo(0, 0);
  wall.lineTo(L, 0);
  wall.lineTo(L, 0.95);
  wall.quadraticCurveTo(L - 0.1, 1.1, L - 0.35, 1.08);
  wall.lineTo(0.5, 0.62);
  wall.quadraticCurveTo(0.1, 0.5, 0, 0.2);
  const wallGeo = new THREE.ExtrudeGeometry(wall, { depth: 0.09, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
  wallGeo.rotateY(Math.PI / 2); // length now runs along -z
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(wallGeo, lacquer);
    m.position.set(s * (W / 2) - 0.045, 0, 0);
    m.castShadow = true;
    shoe.add(m);
  }
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rx = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = m.receiveShadow = true;
    shoe.add(m);
    return m;
  };
  box(W, 0.08, L, 0, 0.04, -L / 2, lacquer);
  box(W, 1.0, 0.1, 0, 0.5, -L + 0.05, lacquer);
  box(W + 0.13, 0.05, 0.16, 0, 0.045, 0.03, brass);
  box(W - 0.05, 0.42, 0.06, 0, 0.42, -0.22, lacquer, -0.5);
  box(0.34, 0.1, 0.07, 0, 0.5, -0.19, brass, -0.5);
  const [edges, ex] = canvas(8, 256);
  ex.fillStyle = '#d8ccb2';
  ex.fillRect(0, 0, 8, 256);
  for (let y = 0; y < 256; y += 4) {
    ex.fillStyle = y % 12 ? '#a8997c' : '#7d6c52';
    ex.fillRect(0, y, 8, 1.4);
  }
  const paper = new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(edges), roughness: 0.85 });
  const block = box(CARD_W * 0.98, 0.6, 1, 0, 0.42, -1, paper, 0.28);
  const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, W - 0.14, 20).rotateZ(Math.PI / 2), brass);
  roller.castShadow = true;
  shoe.add(roller);
  group.add(shoe);
  const setShoeLevel = (fraction: number) => {
    const d = 0.12 + 1.75 * fraction;
    block.scale.z = d;
    block.position.z = -0.35 - d / 2;
    roller.position.set(0, 0.62, -0.48 - d);
  };
  setShoeLevel(1);

  // Discard tray
  const discard = new THREE.Group();
  discard.position.set(l.discard.x, 0, l.discard.z);
  discard.rotation.y = l.discard.yaw;
  const bbox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    discard.add(m);
    return m;
  };
  bbox(CARD_W + 0.28, 0.07, CARD_H + 0.28, 0, 0.035, 0, brass);
  bbox(CARD_W + 0.2, 0.05, CARD_H + 0.2, 0, 0.08, 0, lacquer);
  for (const x of [-1, 1]) bbox(0.06, 0.6, CARD_H * 0.5, x * (CARD_W / 2 + 0.1), 0.36, -CARD_H * 0.2, lacquer);
  bbox(CARD_W + 0.26, 0.6, 0.06, 0, 0.36, -CARD_H / 2 - 0.1, lacquer);
  const pile = bbox(CARD_W, 1, CARD_H, 0, 0, 0, paper);
  const setDiscard = (count: number) => {
    const h = Math.min(0.9, count * 0.0035);
    pile.visible = h > 0;
    pile.scale.y = Math.max(h, 0.001);
    pile.position.y = 0.105 + h / 2;
  };
  setDiscard(0);
  group.add(discard);

  // Stools
  const seatPad = new THREE.LatheGeometry([[0, 0.2], [0.55, 0.2], [0.76, 0.14], [0.84, 0], [0.8, -0.14], [0, -0.16]].map(([x, y]) => new THREE.Vector2(x, y)), 32);
  const ringGeo = new THREE.TorusGeometry(0.81, 0.04, 8, 40).rotateX(Math.PI / 2);
  const post = new THREE.CylinderGeometry(0.09, 0.11, 2.3, 12);
  const foot = new THREE.CylinderGeometry(0.6, 0.68, 0.08, 28);
  const velvet = new THREE.MeshStandardMaterial({ color: '#5a1a22', roughness: 0.75 });
  const stools: THREE.Group[] = [];
  for (const s of l.seats) {
    const g = new THREE.Group();
    stools.push(g);
    g.position.set(s.figure.x, -1.75, s.figure.z);
    const pad = new THREE.Mesh(seatPad, velvet);
    const r = new THREE.Mesh(ringGeo, brass);
    r.position.y = -0.1;
    const p = new THREE.Mesh(post, brass);
    p.position.y = -1.3;
    const ft = new THREE.Mesh(foot, brass);
    ft.position.y = FLOOR_Y + 1.75 + 0.04;
    pad.castShadow = pad.receiveShadow = true;
    g.add(pad, r, p, ft);
    group.add(g);
  }

  const mouth = new THREE.Vector3(0, 0.1, 0.25).applyAxisAngle(new THREE.Vector3(0, 1, 0), l.shoe.yaw).add(shoe.position);
  return { group, mouth, mouthYaw: l.shoe.yaw, setShoeLevel, setDiscard, stools };
}

/** Carpet, panelled wall and sconces: dark enough to stay out of the way. */
export function buildRoom(l: Layout, anisotropy: number): THREE.Group {
  const room = new THREE.Group();
  const carpet = new THREE.CanvasTexture(drawCarpet(512));
  carpet.colorSpace = THREE.SRGBColorSpace;
  carpet.wrapS = carpet.wrapT = THREE.RepeatWrapping;
  carpet.repeat.set(24, 24);
  carpet.anisotropy = anisotropy;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: carpet, color: '#8a6a6e', roughness: 1, envMapIntensity: 0.2 }));
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = true;
  room.add(floor);

  const z = l.backZ - 9;
  const panel = new THREE.MeshStandardMaterial({ color: '#123127', roughness: 0.7 });
  const brass = new THREE.MeshStandardMaterial({ color: '#b98a45', metalness: 1, roughness: 0.35 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(90, 18), panel);
  back.position.set(0, FLOOR_Y + 9, z);
  room.add(back);
  const flute = new THREE.CylinderGeometry(0.34, 0.34, 18, 10, 1, true, -Math.PI / 2, Math.PI);
  const flutes = new THREE.InstancedMesh(flute, panel, 80);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 80; i++) flutes.setMatrixAt(i, m.makeTranslation((i - 39.5) * 0.7, FLOOR_Y + 9, z));
  room.add(flutes);
  const dado = new THREE.Mesh(new THREE.BoxGeometry(90, 0.16, 0.9), brass);
  dado.position.set(0, FLOOR_Y + 1.1, z);
  room.add(dado);
  const glow = new THREE.CanvasTexture(drawGlow());
  for (const x of [-15, -7.5, 7.5, 15]) {
    const lamp = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.5, 6, 16), new THREE.MeshBasicMaterial({ color: '#ffdca0' }));
    lamp.position.set(x, FLOOR_Y + 5.4, z + 0.7);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#ff9f45', transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.set(9, 11, 1);
    halo.position.set(x, FLOOR_Y + 5.4, z + 1);
    room.add(lamp, halo);
  }
  return room;
}

/** Image-based light: a dark room with warm panels, so brass and lacquer have something to reflect. */
export function buildEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  s.background = new THREE.Color('#15100d');
  const panel = (color: string, k: number, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel('#ffe2b8', 9, 5, 2.4, 0, 8, 1);
  panel('#ffb766', 5, 1.2, 5, -8, 2.5, -4);
  panel('#ffb766', 5, 1.2, 5, 8, 2.5, -4);
  panel('#ffd9a6', 2.5, 8, 1, 0, 5, 8);
  panel('#6fa890', 0.8, 10, 4, 0, 1, -9);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(s, 0.03).texture;
  pmrem.dispose();
  return tex;
}
