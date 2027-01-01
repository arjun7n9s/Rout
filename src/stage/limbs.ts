// What somebody is made of who lives here: tubes that are bent anew for every moment, hands with fingers, a face that slides over
// whatever it lies on. host.ts makes a person of it, creature.ts gives arms, legs and eyes to any other thing.
import { BufferAttribute, BufferGeometry, Group, Mesh, type MeshPhysicalMaterial, type Object3D, Vector3 } from 'three';
import { type Face, FACE_POINTS, type Hand } from './acting';

export const between = (low: number, high: number, x: number): number => Math.min(1, Math.max(0, (x - low) / (high - low)));
export const soft = (low: number, high: number, x: number): number => between(low, high, x) ** 2 * (3 - 2 * between(low, high, x));
export const mix = (a: number, b: number, much: number): number => a + (b - a) * much;

/** Numbers by chance that are always the same ones. */
export function dice(seed: number): () => number {
  let state = seed * 9301 + 49297;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state & 0xfffffff) / 0x10000000;
  };
}

/** Collects what doesn't move in itself into one shape. */
export class Clay {
  private readonly places: number[] = [];
  private readonly order: number[] = [];
  /** Rows of places, each as long as the last. closed: a row comes back to where it began. */
  rows(rows: Vector3[][], closed = true): this {
    const first = this.places.length / 3;
    const wide = rows[0].length;
    rows.forEach((row) => row.forEach(({ x, y, z }) => this.places.push(x, y, z)));
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let k = 0; k < (closed ? wide : wide - 1); k++) {
        const [a, b] = [first + i * wide + k, first + i * wide + ((k + 1) % wide)];
        this.order.push(a, b, a + wide, b, b + wide, a + wide);
      }
    }
    return this;
  }
  /** A lump that leaves the ground at a place, goes in a direction and ends in a tip. */
  lump(from: Vector3, way: Vector3, long: number, thick: number, hang = 0.25, sides = 9): this {
    const side = new Vector3(way.z, 0, -way.x).normalize();
    if (side.lengthSq() < 0.5) {
      side.set(1, 0, 0);
    }
    const up = new Vector3().crossVectors(way, side).normalize();
    const rows = Array.from({ length: 9 }, (_, i) => {
      const s = i / 8;
      const middle = from.clone().addScaledVector(way, long * s).add(new Vector3(0, -hang * long * s * s, 0));
      const far = thick * (s > 0.999 ? 0.02 : Math.sin(Math.PI * (0.3 + 0.7 * s)) ** 0.7);
      return Array.from({ length: sides }, (__, k) => {
        const turn = (k / sides) * 2 * Math.PI;
        return middle.clone().addScaledVector(side, Math.cos(turn) * far).addScaledVector(up, Math.sin(turn) * far);
      });
    });
    return this.rows(rows);
  }
  ball(at: Vector3, far: number, squeeze = 1): this {
    const rows = Array.from({ length: 11 }, (_, i) => {
      const tilt = -Math.PI / 2 + (i / 10) * Math.PI;
      const out = Math.max(0.002, Math.cos(tilt));
      return Array.from({ length: 16 }, (__, k) => new Vector3(at.x + Math.cos((k / 8) * Math.PI) * far * out, at.y + Math.sin(tilt) * far * squeeze, at.z + Math.sin((k / 8) * Math.PI) * -far * out));
    });
    return this.rows(rows);
  }
  done(): BufferGeometry {
    const made = new BufferGeometry();
    made.setAttribute('position', new BufferAttribute(new Float32Array(this.places), 3));
    made.setIndex(this.order);
    made.computeVertexNormals();
    return made;
  }
}

/** A tube that is bent anew for every moment: a sleeve, a leg, a finger. */
export class Hose {
  readonly geometry = new BufferGeometry();
  private readonly places: BufferAttribute;
  private readonly facing: BufferAttribute;
  constructor(private readonly count: number, private readonly round = 16) {
    this.places = new BufferAttribute(new Float32Array(count * (round + 1) * 3), 3);
    this.facing = new BufferAttribute(new Float32Array(count * (round + 1) * 3), 3);
    const order: number[] = [];
    for (let i = 0; i + 1 < count; i++) {
      for (let k = 0; k < round; k++) {
        const a = i * (round + 1) + k;
        order.push(a, a + 1, a + round + 1, a + 1, a + round + 2, a + round + 1);
      }
    }
    this.geometry.setAttribute('position', this.places).setAttribute('normal', this.facing).setIndex(order);
  }
  /** line: where its middle goes. side: which way is across, at every point. wide: how far it is from the middle to both sides there. */
  put(line: Vector3[], side: (i: number) => Vector3, wide: (s: number, i: number) => [number, number]): void {
    const { count, round } = this;
    const [way, across, up, out, next] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    const sizes = Array.from({ length: count }, (_, i) => wide(i / (count - 1), i));
    const [place, face] = [this.places.array as Float32Array, this.facing.array as Float32Array];
    for (let i = 0; i < count; i++) {
      const [before, after] = [Math.max(0, i - 1), Math.min(count - 1, i + 1)];
      way.copy(line[after]).sub(line[before]);
      if (way.lengthSq() < 1e-12) {
        way.copy(line[Math.min(count - 1, i + 2)]).sub(line[Math.max(0, i - 2)]);
      }
      const long = way.length();
      way.divideScalar(long || 1);
      across.copy(side(i));
      across.addScaledVector(way, -across.dot(way)).normalize();
      up.crossVectors(way, across);
      const [a, b] = sizes[i];
      // Where it gets thinner its skin looks along it.
      const slope = (sizes[after][0] + sizes[after][1] - sizes[before][0] - sizes[before][1]) / 2;
      for (let k = 0; k <= round; k++) {
        const turn = (k / round) * 2 * Math.PI;
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        out.copy(across).multiplyScalar(c * a).addScaledVector(up, s * b);
        const at = (i * (round + 1) + k) * 3;
        next.copy(line[i]).add(out).toArray(place, at);
        out.copy(across).multiplyScalar(c * b).addScaledVector(up, s * a).normalize().multiplyScalar(Math.max(1e-5, long)).addScaledVector(way, -slope).normalize().toArray(face, at);
      }
    }
    this.places.needsUpdate = true;
    this.facing.needsUpdate = true;
  }
}

/** A line from one joint over another to the third, its corner as round as a sleeve is there. */
export function bent(from: Vector3, over: Vector3, to: Vector3, count: number, corner = 0.55): Vector3[] {
  const [into, outof] = [over.clone().lerp(from, corner), over.clone().lerp(to, corner)];
  const [first, last] = [from.distanceTo(into), outof.distanceTo(to)];
  const curve = (into.distanceTo(over) + over.distanceTo(outof)) * 0.86;
  const all = first + curve + last;
  return Array.from({ length: count }, (_, i) => {
    const far = (i / (count - 1)) * all;
    if (far <= first) {
      return from.clone().lerp(into, far / (first || 1));
    }
    if (far >= first + curve) {
      return outof.clone().lerp(to, (far - first - curve) / (last || 1));
    }
    const u = (far - first) / curve;
    return into.clone().multiplyScalar((1 - u) ** 2).addScaledVector(over, 2 * u * (1 - u)).addScaledVector(outof, u * u);
  });
}

/** Where the elbow or the knee is. What is too far away is reached all the same: then the limb gets longer. */
export function jointOf(from: Vector3, to: Vector3, first: number, second: number, hint: Vector3): { at: Vector3; stretch: number } {
  const way = to.clone().sub(from);
  const far = Math.max(1e-6, way.length());
  way.divideScalar(far);
  const all = first + second;
  if (far >= all * 0.998) {
    return { at: from.clone().lerp(to, first / all), stretch: Math.max(1, far / all) };
  }
  const near = Math.max(far, Math.abs(first - second) + 1e-4);
  const along = (first * first + near * near - second * second) / (2 * near);
  const aside = hint.clone().addScaledVector(way, -hint.dot(way));
  if (aside.lengthSq() < 1e-8) {
    aside.set(-way.y, way.x, 0);
  }
  return { at: from.clone().addScaledVector(way, along).addScaledVector(aside.normalize(), Math.sqrt(Math.max(0, first * first - along * along))), stretch: 1 };
}

export const along = (line: Vector3[], from: number, to: number, count: number): Vector3[] =>
  Array.from({ length: count }, (_, i) => {
    const at = mix(from, to, i / (count - 1)) * (line.length - 1);
    const low = Math.min(line.length - 2, Math.max(0, Math.floor(at)));
    return line[low].clone().lerp(line[low + 1], at - low);
  });

// ---- a hand ------------------------------------------------------------------------------------------------------------

const FINGERS = [
  { at: [0.0205, 0.024], long: 0.05, spread: 1 },
  { at: [0, 0.028], long: 0.057, spread: 0 },
  { at: [-0.0205, 0.024], long: 0.049, spread: -1 },
] as const;
const [FINGER_RINGS, FINGER_THICK] = [12, 0.0122];

const THUMB_SIDE = [1, -1];
/** How much larger a hand is than the numbers here: with small ones nobody sees what they say. */
export const LARGE = 1.2;
/** Its fingers point up, its palm looks at you. which: 0 is the hand on the left of the picture, whose thumb is on the right. */
export class HandBody {
  readonly node = new Group();
  private readonly hoses = [...FINGERS, null].map(() => new Hose(FINGER_RINGS, 10));
  constructor(private readonly which: 0 | 1, stuff: () => MeshPhysicalMaterial) {
    const side = THUMB_SIDE[which];
    const palm = new Clay().rows(
      Array.from({ length: 15 }, (_, i) => {
        const y = -1 + (i / 14) * 2;
        const far = (1 - Math.min(1, Math.abs(y)) ** 2.8) ** (1 / 2.8);
        return Array.from({ length: 20 }, (__, k) => {
          const turn = (k / 20) * 2 * Math.PI;
          const corner = (value: number): number => Math.sign(value) * Math.abs(value) ** 0.75;
          return new Vector3(corner(Math.cos(turn)) * 0.0325 * mix(0.82, 1.03, soft(-1, 0.4, y)) * far, y * 0.037, -corner(Math.sin(turn)) * 0.0168 * far);
        });
      }),
    );
    const mesh = new Mesh(palm.done(), stuff());
    const inner = new Group();
    inner.scale.setScalar(LARGE);
    inner.add(mesh, ...this.hoses.map((hose) => Object.assign(new Mesh(hose.geometry, mesh.material), { frustumCulled: false })));
    this.node.add(inner);
    this.side = side;
  }
  private readonly side: number;
  put({ curls, spread, thumb }: Pick<Hand, 'curls' | 'spread' | 'thumb'>): void {
    const { side } = this;
    const across = new Vector3(1, 0, 0);
    FINGERS.forEach((finger, n) => {
      const aside = finger.spread * spread * side;
      const line: Vector3[] = [];
      const at = new Vector3(finger.at[0] * side, finger.at[1], 0);
      let bend = 0;
      for (let i = 0; i < FINGER_RINGS; i++) {
        line.push(at.clone());
        // Three joints, the middle one bends most.
        const s = i / (FINGER_RINGS - 1);
        bend += Math.max(0, curls[n]) * (s < 0.12 ? 0.7 : s > 0.3 && s < 0.5 ? 0.62 : s > 0.62 && s < 0.8 ? 0.44 : 0.03);
        const step = finger.long / (FINGER_RINGS - 1);
        at.add(new Vector3(Math.sin(aside) * Math.cos(bend) * step, Math.cos(aside) * Math.cos(bend) * step, Math.sin(bend) * step));
      }
      this.hoses[n].put(line, () => across, (s) => {
        const far = FINGER_THICK * mix(1.04, 0.94, s) * Math.sqrt(Math.max(0.0004, 1 - Math.max(0, (s - 0.78) / 0.22) ** 2));
        return [far, far];
      });
    });
    // The thumb stands off to its side, or lies over the palm.
    const [off, curl] = thumb;
    const line: Vector3[] = [];
    const at = new Vector3(0.018 * side, -0.016, 0.004);
    const way = new Vector3(side * Math.sin(off), Math.cos(off), 0.24).normalize();
    const over = new Vector3(-side * 0.62, 0.3, 0.74).normalize();
    for (let i = 0; i < FINGER_RINGS; i++) {
      line.push(at.clone());
      const s = i / (FINGER_RINGS - 1);
      at.addScaledVector(way.clone().lerp(over, Math.min(1, Math.max(0, curl)) * soft(0.25, 0.9, s)).normalize(), 0.0575 / (FINGER_RINGS - 1));
    }
    this.hoses[FINGERS.length].put(line, () => new Vector3(0, 0, 1), (s) => {
      const far = 0.0132 * mix(1.08, 0.96, s) * Math.sqrt(Math.max(0.0004, 1 - Math.max(0, (s - 0.76) / 0.24) ** 2));
      return [far, far];
    });
  }
}

// ---- a face ------------------------------------------------------------------------------------------------------------

/** What a face lies on: how far in front it is at a place, and which way it looks there. */
export type Skin = (x: number, y: number, facing: Vector3) => number;

/** Something flat that lies on a skin wherever it is put: an eye between two lines, a brow, a light in the eye. */
class Patch {
  readonly mesh: Mesh;
  private readonly places: BufferAttribute;
  private readonly facing: BufferAttribute;
  constructor(material: MeshPhysicalMaterial, private readonly skin: Skin, private readonly rows = 5) {
    const geometry = new BufferGeometry();
    const count = FACE_POINTS * rows;
    this.places = new BufferAttribute(new Float32Array(count * 3), 3);
    this.facing = new BufferAttribute(new Float32Array(count * 3), 3);
    const order: number[] = [];
    for (let i = 0; i + 1 < FACE_POINTS; i++) {
      for (let k = 0; k + 1 < rows; k++) {
        const a = i * rows + k;
        order.push(a, a + rows, a + 1, a + 1, a + rows, a + rows + 1);
      }
    }
    geometry.setAttribute('position', this.places).setAttribute('normal', this.facing).setIndex(order);
    this.mesh = Object.assign(new Mesh(geometry, material), { frustumCulled: false });
  }
  /** Each column runs from low to high, and all of them lie so far above the skin. */
  put(column: (i: number, share: number) => [x: number, y: number], lift: number): void {
    const [place, face, at] = [this.places.array as Float32Array, this.facing.array as Float32Array, new Vector3()];
    for (let i = 0; i < FACE_POINTS; i++) {
      for (let k = 0; k < this.rows; k++) {
        const [x, y] = column(i, k / (this.rows - 1));
        const z = this.skin(x, y, at);
        const n = (i * this.rows + k) * 3;
        at.toArray(face, n);
        place[n] = x + at.x * lift;
        place[n + 1] = y + at.y * lift;
        place[n + 2] = z + at.z * lift;
      }
    }
    this.places.needsUpdate = true;
    this.facing.needsUpdate = true;
  }
}

const [EYE_X, EYE_Y, EYE_WIDE, EYE_HIGH] = [0.043, -0.012, 0.0195, 0.036];

/** Two eyes, two brows, and a mouth for those who have one. size: 1 is the face of somebody who is 1 high. */
export class FaceBody {
  private readonly eyes: Patch[];
  private readonly brows: Patch[];
  private readonly glints: Patch[];
  private readonly mouth: Patch | null;
  constructor(home: Object3D, skin: Skin, stuff: { eye: MeshPhysicalMaterial; brow: MeshPhysicalMaterial | null; light: MeshPhysicalMaterial; mouth: boolean }, private readonly size = 1, private readonly high = 0) {
    this.eyes = [0, 1].map(() => new Patch(stuff.eye, skin));
    this.brows = stuff.brow ? [0, 1].map(() => new Patch(stuff.brow as MeshPhysicalMaterial, skin, 3)) : [];
    this.glints = [0, 1].map(() => new Patch(stuff.light, skin, 3));
    this.mouth = stuff.mouth ? new Patch(stuff.eye, skin, 3) : null;
    // A face throws no shadow on itself, and there is no line round the light in an eye.
    [...this.eyes, ...this.brows, ...this.glints, ...(this.mouth ? [this.mouth] : [])].forEach(({ mesh }) => {
      mesh.userData.painted = true;
      home.add(mesh);
    });
  }
  /** awake: 0 is asleep, or a thing that has no face yet. */
  put(face: Face, looking: [number, number], awake = 1): void {
    const { size } = this;
    const [dx, dy] = [looking[0] * 0.026, looking[1] * 0.02];
    const at = (x: number, y: number): [number, number] => [x * size, this.high + y * size];
    this.eyes.forEach((eye, which) => {
      const side = which ? 1 : -1;
      const { up, low, wide } = face.eyes[which];
      // What looks aside is nearer to the edge of the face there, and a little narrower.
      const [cx, cy] = [side * EYE_X + dx, EYE_Y + dy];
      const narrow = 1 - 0.16 * Math.abs(looking[0]) * (Math.sign(looking[0]) === side ? 1 : 0.2);
      eye.mesh.visible = awake > 0.02;
      eye.put((i, share) => at(cx + ((i / (FACE_POINTS - 1)) * 2 - 1) * EYE_WIDE * wide * narrow, cy + mix(low[i], up[i], share) * EYE_HIGH * awake), 0.0022 * size);
      const open = Math.min(1, Math.max(0, (up[(FACE_POINTS - 1) / 2] - low[(FACE_POINTS - 1) / 2] - 0.9) / 0.5)) * face.shine * (awake > 0.7 ? 1 : 0);
      this.glints[which].mesh.visible = open > 0.02;
      this.glints[which].put((i, share) => {
        const s = (i / (FACE_POINTS - 1)) * 2 - 1;
        const tall = Math.sqrt(Math.max(0, 1 - s * s));
        return at(cx - EYE_WIDE * 0.3 + s * 0.0062 * open, cy + EYE_HIGH * 0.42 + (share * 2 - 1) * tall * 0.0085 * open);
      }, 0.0034 * size);
      const { high, slant, bow, thick } = face.brows;
      if (!this.brows.length) {
        return;
      }
      this.brows[which].mesh.visible = awake > 0.5;
      this.brows[which].put((i, share) => {
        const s = (i / (FACE_POINTS - 1)) * 2 - 1;
        const fat = 0.0066 * Math.sqrt(Math.max(0.02, 1 - s ** 4)) * thick;
        // Its inner end goes down when he is cross, and up when he is sad.
        return at(cx + s * 0.027, cy + 0.0625 + high[which] * 0.03 - s * side * slant[which] * 0.03 + (1 - s * s) * bow * 0.012 + (share - 0.5) * fat * 2);
      }, 0.0026 * size);
    });
    if (this.mouth) {
      const [bend, wide, open] = face.mouth;
      this.mouth.mesh.visible = awake > 0.5;
      this.mouth.put((i, share) => {
        const s = (i / (FACE_POINTS - 1)) * 2 - 1;
        const round = Math.sqrt(Math.max(0, 1 - s ** 2));
        const y = -0.062 + bend * 0.02 * (s * s - 0.45);
        // An open one is a bow with a straight edge above, or a round hole when he is surprised.
        const [up, low] = [0.0036 * round ** 0.5 + Math.max(0, open - Math.abs(bend)) * 0.014 * round, 0.0036 * round ** 0.5 + open * 0.021 * round];
        return at(dx * 0.7 + s * 0.031 * wide, y + dy * 0.6 + mix(-low, up, share));
      }, 0.0026 * size);
    }
  }
}
