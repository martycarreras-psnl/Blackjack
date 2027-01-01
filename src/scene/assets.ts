import * as THREE from 'three';
import type { Card } from '../engine/cards.ts';
import { CARD_RATIO, CHIPS, drawCardBack, drawCardFace, drawChipEdge, drawChipFace } from './art.ts';

/** Shared geometry and textures for cards and chips. */

export const CARD_W = 1;
export const CARD_H = CARD_RATIO;
export const CARD_T = 0.012;
export const CHIP_R = 0.3;
export const CHIP_T = 0.078;

function roundedRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
  s.lineTo(x + w, y + h - r);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  s.lineTo(x + r, y + h);
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  return s;
}

/** Lies flat, face up, top edge toward -z. */
function cardSide(up: boolean): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(roundedRect(CARD_W, CARD_H, 0.075), 6);
  const p = g.attributes.position!;
  const uv = g.attributes.uv!;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / CARD_W + 0.5, p.getY(i) / CARD_H + 0.5);
  if (up) g.rotateX(-Math.PI / 2).translate(0, CARD_T / 2, 0);
  else g.rotateX(Math.PI / 2).translate(0, -CARD_T / 2, 0);
  return g;
}

export class CardKit {
  private readonly faceGeo = cardSide(true);
  private readonly backGeo = cardSide(false);
  private readonly rimGeo: THREE.BufferGeometry;
  private readonly rimMat = new THREE.MeshStandardMaterial({ color: '#e9e2d0', roughness: 0.8 });
  private readonly backMat: THREE.MeshStandardMaterial;
  private readonly faces = new Map<Card, THREE.MeshStandardMaterial>();
  private readonly width: number;
  private readonly anisotropy: number;

  constructor(width: number, anisotropy: number) {
    this.width = width;
    this.anisotropy = anisotropy;
    this.rimGeo = new THREE.ExtrudeGeometry(roundedRect(CARD_W, CARD_H, 0.075), {
      depth: CARD_T * 0.96,
      bevelEnabled: false,
      curveSegments: 6,
    })
      .rotateX(-Math.PI / 2)
      .translate(0, -CARD_T * 0.48, 0);
    this.backMat = this.material(drawCardBack(width));
  }

  private material(image: HTMLCanvasElement): THREE.MeshStandardMaterial {
    const map = new THREE.CanvasTexture(image);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = this.anisotropy;
    return new THREE.MeshStandardMaterial({ map, roughness: 0.66, envMapIntensity: 0.3 });
  }

  make(card: Card): THREE.Group {
    let face = this.faces.get(card);
    if (!face) this.faces.set(card, (face = this.material(drawCardFace(card, this.width))));
    const g = new THREE.Group();
    const rim = new THREE.Mesh(this.rimGeo, this.rimMat);
    rim.castShadow = true;
    const front = new THREE.Mesh(this.faceGeo, face);
    const back = new THREE.Mesh(this.backGeo, this.backMat);
    front.receiveShadow = back.receiveShadow = true;
    g.add(rim, front, back);
    return g;
  }
}

export class ChipKit {
  private readonly geo = new THREE.CylinderGeometry(CHIP_R, CHIP_R, CHIP_T, 40);
  private readonly mats = new Map<number, THREE.Material[]>();

  constructor(size: number, anisotropy: number) {
    for (const d of CHIPS) {
      const tex = (c: HTMLCanvasElement) => {
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = anisotropy;
        return t;
      };
      const face = new THREE.MeshStandardMaterial({ map: tex(drawChipFace(d, size)), roughness: 0.5 });
      const edge = new THREE.MeshStandardMaterial({ map: tex(drawChipEdge(d)), roughness: 0.5 });
      this.mats.set(d.value, [edge, face, face]);
    }
  }

  chip(value: number): THREE.Mesh {
    const m = new THREE.Mesh(this.geo, this.mats.get(value));
    m.castShadow = m.receiveShadow = true;
    return m;
  }

  /** Stacks for an amount, largest chips at the bottom; a second column past eight chips. */
  stack(amount: number, seed = 1): THREE.Group {
    const g = new THREE.Group();
    const chips = breakdown(amount);
    const columns = chips.length > 16 ? 3 : chips.length > 8 ? 2 : 1;
    const per = Math.ceil(chips.length / columns);
    let r = seed * 9301 + 49297;
    const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    chips.forEach((v, i) => {
      const m = this.chip(v);
      const c = Math.floor(i / per);
      m.position.set((c - (columns - 1) / 2) * CHIP_R * 2.08 + (rnd() - 0.5) * 0.025, CHIP_T * ((i % per) + 0.5), (rnd() - 0.5) * 0.025);
      m.rotation.y = rnd() * 0.9 - 0.45;
      g.add(m);
    });
    return g;
  }
}

export function breakdown(amount: number): number[] {
  const out: number[] = [];
  let left = amount;
  for (const { value } of CHIPS) {
    while (left >= value - 1e-6) {
      out.push(value);
      left -= value;
    }
  }
  return out;
}
