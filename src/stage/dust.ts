// One thing becomes another: it falls into grains, they fly, and where they land the other one stands. The grains start on
// the surface of the first and end on the surface of the second, and have their colours.
import {
  type BufferAttribute, Color, IcosahedronGeometry, BoxGeometry, InstancedMesh, Matrix4, type Mesh, MeshStandardMaterial, type Object3D, Quaternion, SRGBColorSpace, type Texture, Vector3,
} from 'three';
import { dice } from './pieces';

interface Grain {
  at: Vector3;
  color: Color;
}

const dots = new WeakMap<Texture, Uint8ClampedArray>();
const SIDE = 96;
/** The colour of a texture at a place, roughly. */
function dotOf(texture: Texture, u: number, v: number): Color | null {
  let data = dots.get(texture);
  if (!data) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIDE;
    const pen = canvas.getContext('2d', { willReadFrequently: true });
    try {
      pen?.drawImage(texture.image as CanvasImageSource, 0, 0, SIDE, SIDE);
    } catch {
      return null;
    }
    data = pen?.getImageData(0, 0, SIDE, SIDE).data ?? new Uint8ClampedArray(SIDE * SIDE * 4);
    dots.set(texture, data);
  }
  const wrap = (value: number): number => Math.min(SIDE - 1, Math.floor((value - Math.floor(value)) * SIDE));
  const i = (wrap(texture.flipY ? 1 - v : v) * SIDE + wrap(u)) * 4;
  return new Color().setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, SRGBColorSpace);
}

/** So many places on the surface of some meshes, in the space of what holds them, with the colour they have there. */
export function scattered(meshes: Mesh[], holder: Object3D, count: number, seed: number, paint?: (was: Color, at: Vector3) => Color): Grain[] {
  holder.updateMatrixWorld(true);
  const into = holder.matrixWorld.clone().invert();
  const chance = dice(seed);
  const [a, b, c, at] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const sources = meshes.map((mesh) => {
    const { index, attributes } = mesh.geometry;
    const place = attributes.position as BufferAttribute;
    const to = into.clone().multiply(mesh.matrixWorld);
    const number = Math.floor((index?.count ?? place.count) / 3);
    const sums = new Float64Array(number);
    let sum = 0;
    for (let t = 0; t < number; t++) {
      [a, b, c].forEach((spot, k) => spot.fromBufferAttribute(place, index ? index.getX(t * 3 + k) : t * 3 + k).applyMatrix4(to));
      sum += b.sub(a).cross(c.sub(a)).length() / 2;
      sums[t] = sum;
    }
    return { mesh, to, place, sums, sum };
  });
  const whole = sources.reduce((total, { sum }) => total + sum, 0);
  if (!whole) {
    return [];
  }
  return Array.from({ length: count }, () => {
    let left = chance() * whole;
    const source = sources.find(({ sum }) => (left -= sum) <= 0) ?? sources[sources.length - 1];
    left += source.sum;
    let [low, high] = [0, source.sums.length - 1];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (source.sums[middle] < left) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    const { mesh, to, place } = source;
    const { index, attributes } = mesh.geometry;
    const corners = [0, 1, 2].map((k) => (index ? index.getX(low * 3 + k) : low * 3 + k));
    const [u, v] = [chance(), chance()];
    const [p, q] = u + v > 1 ? [1 - u, 1 - v] : [u, v];
    const shares = [1 - p - q, p, q];
    at.set(0, 0, 0);
    corners.forEach((corner, k) => at.addScaledVector(a.fromBufferAttribute(place, corner), shares[k]));
    const material = [mesh.material].flat()[0] as MeshStandardMaterial;
    const color = (material.color ?? new Color('#cccccc')).clone();
    const uv = attributes.uv as BufferAttribute | undefined;
    if (material.map && uv) {
      const [x, y] = [0, 1].map((axis) => corners.reduce((sum, corner, k) => sum + uv.getComponent(corner, axis) * shares[k], 0));
      const dot = dotOf(material.map, x, y);
      if (dot) {
        color.multiply(dot);
      }
    }
    const spot = at.clone().applyMatrix4(to);
    return { at: spot, color: paint ? paint(color, spot) : color };
  });
}

export interface Dust {
  mesh: InstancedMesh;
  /** Where the grains are when so much of the way is done, 0 to 1. */
  place: (share: number, from: Matrix4, to: Matrix4) => void;
}

const smooth = (value: number): number => {
  const x = Math.min(1, Math.max(0, value));
  return x * x * (3 - 2 * x);
};

/** Grains on their way from one thing to another. grain is how big one is, in metres. */
export function dustOf(from: Grain[], to: Grain[], { grain, blocks, lift }: { grain: number; blocks: boolean; lift: number }): Dust {
  // Who starts low lands low, and who starts on the left lands on the left: a swarm, not a storm.
  const order = (grains: Grain[]): Grain[] => [...grains].sort((a, b) => a.at.y - b.at.y);
  const rows = 28;
  const sorted = (grains: Grain[]): Grain[] => {
    const all = order(grains);
    const each = Math.ceil(all.length / rows);
    return Array.from({ length: rows }, (_, i) => all.slice(i * each, (i + 1) * each).sort((a, b) => Math.atan2(a.at.z, a.at.x) - Math.atan2(b.at.z, b.at.x))).flat();
  };
  const [starts, ends] = [sorted(from), sorted(to)];
  const count = Math.min(starts.length, ends.length);
  const material = new MeshStandardMaterial({ roughness: 0.65, metalness: 0 });
  const mesh = new InstancedMesh(blocks ? new BoxGeometry(1, 1, 1) : new IcosahedronGeometry(0.62, 1), material, count);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const chance = dice(91);
  const own = Array.from({ length: count }, () => [chance(), chance() * 2 - 1, chance() * 2 - 1, chance() * 2 - 1, chance()]);
  const [a, b, spot, axis, size, turn, one, tint] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Quaternion(), new Matrix4(), new Color()];
  const low = Math.min(...starts.map(({ at }) => at.y));
  const high = Math.max(...starts.map(({ at }) => at.y), low + 1e-3);
  return {
    mesh,
    place(share, fromHere, toThere) {
      for (let i = 0; i < count; i++) {
        const [late, dx, dy, dz, big] = own[i];
        // It starts at the top and runs down, and nobody leaves quite when he should.
        const start = 0.08 + 0.3 * (0.65 * (1 - (starts[i].at.y - low) / (high - low)) + 0.35 * late);
        const way = smooth((share - start) / 0.52);
        a.copy(starts[i].at).applyMatrix4(fromHere);
        b.copy(ends[i].at).applyMatrix4(toThere);
        const wide = Math.sin(Math.PI * way);
        spot.copy(a).lerp(b, way).add(axis.set(dx, dy * 0.7 + 0.5, dz).multiplyScalar(lift * wide * (0.35 + 0.65 * big)));
        // Each grows out of the surface it leaves and goes into the one it reaches.
        const there = smooth(share / Math.max(0.02, start)) * smooth((1 - share) / 0.16);
        turn.setFromAxisAngle(axis.set(dx, dy, dz).normalize(), blocks ? (Math.PI / 2) * Math.round(big * 3) * way : way * 5);
        mesh.setMatrixAt(i, one.compose(spot, turn, size.setScalar(Math.max(1e-5, grain * (0.6 + 0.7 * big) * there))));
        mesh.setColorAt(i, tint.copy(starts[i].color).lerp(ends[i].color, smooth(way * 1.3 - 0.15)));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}
