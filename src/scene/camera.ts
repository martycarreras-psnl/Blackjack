import * as THREE from 'three';

/** Pixels of the viewport covered by interface on each side. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Pose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

/**
 * Nearest camera position, for a fixed viewing direction, that keeps every point inside
 * the part of the screen the interface leaves free.
 *
 * With the direction fixed, each screen edge is a linear constraint on the camera's
 * sideways offset and distance, so the smallest distance has a closed form.
 */
export function framePoints(points: readonly THREE.Vector3[], o: { azimuth: number; elevation: number; fov: number; width: number; height: number; insets: Insets; minDistance?: number }): Pose {
  const back = new THREE.Vector3(Math.sin(o.azimuth) * Math.cos(o.elevation), Math.sin(o.elevation), Math.cos(o.azimuth) * Math.cos(o.elevation));
  const right = new THREE.Vector3(Math.cos(o.azimuth), 0, -Math.sin(o.azimuth));
  const up = new THREE.Vector3().crossVectors(back, right);
  const ty = Math.tan((o.fov * Math.PI) / 360);
  const tx = (ty * o.width) / o.height;
  const { insets: i } = o;
  const x1 = tx * (1 - (2 * i.right) / o.width);
  const x0 = -tx * (1 - (2 * i.left) / o.width);
  const y1 = ty * (1 - (2 * i.top) / o.height);
  const y0 = -ty * (1 - (2 * i.bottom) / o.height);

  const axis = (dir: THREE.Vector3, t0: number, t1: number) => {
    let lo = -Infinity;
    let hi = Infinity;
    for (const p of points) {
      const depth = -p.dot(back);
      const u = p.dot(dir);
      lo = Math.max(lo, u - t1 * depth);
      hi = Math.min(hi, u - t0 * depth);
    }
    return { need: (lo - hi) / (t1 - t0), at: (d: number) => (lo - t1 * d + hi - t0 * d) / 2 };
  };
  const h = axis(right, x0, x1);
  const v = axis(up, y0, y1);
  const d = Math.max(h.need, v.need, o.minDistance ?? -Infinity);
  const position = new THREE.Vector3().addScaledVector(right, h.at(d)).addScaledVector(up, v.at(d)).addScaledVector(back, d);
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, back));
  return { position, quaternion };
}
