// Somebody who tells it: a figure with a big head, big hands and no mouth, built here from nothing but numbers. He acts the
// way drawn figures do. He is in a pose, stays in it, and is in the next one three frames later, on the word that matters.
// acting.ts knows the poses and when they come. This gives them a body: arms that reach as far as they have to, a face that
// slides over the head when he looks aside, hair that comes a moment later.
import { BufferAttribute, BufferGeometry, Group, Mesh, type MeshPhysicalMaterial, type Object3D, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { type Act, type Acting, acting, type Brows, type Face, FACE_POINTS, type Hand, type State } from './acting';

export interface HostLook {
  hair: string;
  /** tee: short sleeves. long, hood: sleeves to the wrist. */
  top: string;
  extras: string[];
  /** skin, hair, top, sleeve, legs, shoe, sole, accent, eyes. */
  colors: Record<string, string>;
  acts: Act[];
  /** Where the camera is at a moment: he looks at you. */
  you?: (time: number) => [number, number, number];
}

export interface Host {
  group: Group;
  parts: Map<string, Object3D>;
  put: (time: number) => void;
  /** How he is at a moment, in a word: as long as it is the same one he doesn't move. */
  sign: (time: number) => string;
}

/** What it is made of and its colour. */
type Stuff = (name: string, color: string) => MeshPhysicalMaterial;

export const HAIRS = ['curls', 'tufts', 'short', 'bob', 'long', 'bun', 'puffs', 'cap', 'beanie', 'none'];
export const TOPS = ['tee', 'long', 'hood'];
export const EXTRAS = ['glasses', 'headphones', 'headband', 'scarf', 'backpack'];

// ---- a body in shares of its height --------------------------------------------------------------------------------------

/** Half as wide, high and deep as the head. */
const HEAD = new Vector3(0.124, 0.13, 0.112);
const [ARM, FOREARM, LEG, SHIN] = [0.168, 0.168, 0.215, 0.215];
const [EYE_X, EYE_Y, EYE_WIDE, EYE_HIGH] = [0.043, -0.012, 0.0195, 0.036];
const THUMB_SIDE = [1, -1];

const between = (low: number, high: number, x: number): number => Math.min(1, Math.max(0, (x - low) / (high - low)));
const soft = (low: number, high: number, x: number): number => between(low, high, x) ** 2 * (3 - 2 * between(low, high, x));
const mix = (a: number, b: number, much: number): number => a + (b - a) * much;

/** How wide the head is at a height from -1 to 1, as a share: cheeks low, a narrow chin. */
const cheeks = (y: number): number => 1 - 0.07 * Math.max(0, y) ** 2 - 0.2 * Math.max(0, -y - 0.1) ** 1.6;
const ROUND = 2.35;
const level = (y: number): number => (1 - Math.min(1, Math.abs(y)) ** ROUND) ** (1 / ROUND);
/** A place on a head that is so much bigger than his: a height from -1 to 1, and a direction round it. 0 is his face. */
function onHead(y: number, round: number, size: number, target = new Vector3()): Vector3 {
  const [across, ahead] = [Math.sin(round), Math.cos(round)];
  const corner = (value: number): number => Math.sign(value) * Math.abs(value) ** (2 / ROUND);
  const far = level(y) * size;
  return target.set(HEAD.x * cheeks(y) * far * corner(across), HEAD.y * y * size, HEAD.z * far * corner(ahead));
}
/** How far in front his face is there. */
function faceAt(x: number, y: number): number {
  const up = y / HEAD.y;
  const wide = HEAD.x * cheeks(up) * level(up);
  return HEAD.z * level(up) * Math.max(0, 1 - Math.min(1, Math.abs(x) / wide) ** ROUND) ** (1 / ROUND);
}

/** Numbers by chance that are always the same ones. */
function dice(seed: number): () => number {
  let state = seed * 9301 + 49297;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state & 0xfffffff) / 0x10000000;
  };
}

/** Collects what doesn't move in itself into one shape. */
class Clay {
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
class Hose {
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
function bent(from: Vector3, over: Vector3, to: Vector3, count: number, corner = 0.55): Vector3[] {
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

const along = (line: Vector3[], from: number, to: number, count: number): Vector3[] =>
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

/** How much larger a hand is than the numbers here: with small ones nobody sees what they say. */
const LARGE = 1.2;
/** Its fingers point up, its palm looks at you. which: 0 is the hand on the left of the picture, whose thumb is on the right. */
class HandBody {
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

/** Something flat that lies on the head wherever it is put: an eye between two lines, a brow, a light in the eye. */
class Patch {
  readonly mesh: Mesh;
  private readonly places: BufferAttribute;
  private readonly facing: BufferAttribute;
  constructor(material: MeshPhysicalMaterial, private readonly rows = 5) {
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
        const z = faceAt(x, y);
        at.set(x / HEAD.x ** 2, y / HEAD.y ** 2, z / HEAD.z ** 2).normalize();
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

// ---- hair --------------------------------------------------------------------------------------------------------------

/** A shell over the head down to a line that is at another height in front than at the back. */
function shell(clay: Clay, size: number, low: (round: number) => number, more: (round: number, share: number) => number = () => 0): void {
  const around = Array.from({ length: 72 }, (_, k) => (k / 72) * 2 * Math.PI);
  const rows = Array.from({ length: 20 }, (_, i) => around.map((round) => {
    const share = i / 19;
    const y = mix(low(round), 1, 1 - (1 - share) ** 1.4);
    return onHead(Math.min(0.9995, y), round, size + more(round, share));
  }));
  const lip = around.map((round) => onHead(low(round) + 0.01, round, 0.985));
  clay.rows([lip, ...rows]);
}

const turned = (round: number): number => Math.abs(((round + Math.PI) % (2 * Math.PI)) - Math.PI);
/** In front the line is high, over the ears lower, at the back lowest. */
const hairline = (front: number, side: number, back: number) => (round: number): number => {
  const far = turned(round) / Math.PI;
  return far < 0.5 ? mix(front, side, soft(0.2, 0.46, far)) : mix(side, back, soft(0.52, 0.8, far));
};

function hairOf(name: string): Clay {
  const clay = new Clay();
  const chance = dice(name.length * 31 + 7);
  /** Places all over the head above a line, as far from each other as they get. */
  const spread = (count: number, low: (round: number) => number, each: (at: Vector3, way: Vector3, round: number, y: number, n: number) => void): void => {
    for (let n = 0; n < count; n++) {
      const y = 1 - ((n + 0.5) / count) * 1.55;
      const round = (n * 2.399963) % (2 * Math.PI);
      if (y > low(round)) {
        const at = onHead(Math.min(0.97, y), round, 1);
        each(at, new Vector3(at.x / HEAD.x, at.y / HEAD.y, at.z / HEAD.z).normalize(), round, y, n);
      }
    }
  };
  if (name === 'curls') {
    shell(clay, 1.05, hairline(0.5, 0.06, -0.42));
    spread(74, hairline(0.47, 0.02, -0.44), (at, way) => clay.ball(at.addScaledVector(way, 0.016 + chance() * 0.014), 0.034 + chance() * 0.016));
  } else if (name === 'tufts') {
    shell(clay, 1.05, hairline(0.5, 0.05, -0.4));
    spread(46, hairline(0.44, 0, -0.42), (at, way, _round, y) => {
      const lean = way.clone().add(new Vector3((chance() - 0.5) * 0.5, 0.34 + y * 0.2, (chance() - 0.5) * 0.4 - 0.1)).normalize();
      clay.lump(at.addScaledVector(way, -0.012), lean, 0.085 + chance() * 0.05, 0.03 + chance() * 0.009, 0.3);
    });
  } else if (name === 'short' || name === 'bun' || name === 'puffs') {
    // A parting on one side, and a wave of it over the forehead.
    shell(clay, 1.075, hairline(0.5, 0.04, -0.5), (round, share) => 0.05 * (1 - share) * Math.max(0, Math.cos(round - 0.5)) + 0.02 * share);
    if (name === 'bun') {
      clay.ball(new Vector3(0, HEAD.y * 1.18, -HEAD.z * 0.42), 0.062, 0.92);
    } else if (name === 'puffs') {
      [-1, 1].forEach((side) => clay.ball(new Vector3(side * HEAD.x * 0.98, HEAD.y * 0.88, -HEAD.z * 0.16), 0.068));
    }
  } else if (name === 'bob') {
    shell(clay, 1.1, (round) => mix(0.34, -0.72, soft(0.62, 0.98, turned(round))), (round, share) => 0.05 * (1 - share) * soft(0.7, 1.4, turned(round)));
  } else if (name === 'long') {
    shell(clay, 1.09, (round) => mix(0.42, -0.94, soft(0.72, 1.16, turned(round))), (_round, share) => 0.03 * (1 - share));
    // What hangs down his back.
    clay.rows(Array.from({ length: 12 }, (_, i) => {
      const s = i / 11;
      const [wide, deep] = [0.118 * mix(1, 0.72, s ** 2) * (s > 0.99 ? 0.1 : 1), 0.045 * mix(1, 0.7, s) * (s > 0.99 ? 0.1 : 1)];
      return Array.from({ length: 24 }, (__, k) => new Vector3(Math.cos((k / 12) * Math.PI) * wide, -0.02 - s * 0.25, -0.082 - Math.sin((k / 12) * Math.PI) * -deep + s * 0.01));
    }).reverse());
  } else if (name === 'cap' || name === 'beanie') {
    // Some hair looks out from under it.
    shell(clay, 1.035, hairline(0.3, -0.06, -0.5));
  }
  return clay;
}

/** What he wears on his head belongs to the accent, not to the hair. */
function hatOf(name: string): BufferGeometry | null {
  const clay = new Clay();
  if (name === 'cap') {
    shell(clay, 1.1, hairline(0.34, 0.26, 0.12), (_round, share) => 0.03 * share);
    const brim = (up: number, size: number): Vector3[] => Array.from({ length: 25 }, (_, k) => {
      const turn = (k / 24) * Math.PI;
      return new Vector3(Math.cos(turn) * 0.103 * size, HEAD.y * 0.37 + up - 0.016 * Math.cos(turn) ** 2, 0.074 + Math.sin(turn) * 0.125 * size);
    });
    clay.rows([brim(0.004, 0.02), brim(0.005, 1), brim(-0.005, 1), brim(-0.004, 0.02)], false);
    clay.ball(new Vector3(0, HEAD.y * 1.13, 0), 0.012, 0.7);
    return clay.done();
  }
  if (name === 'beanie') {
    shell(clay, 1.12, hairline(0.42, 0.1, -0.1), (_round, share) => 0.05 * share);
    const fold = Array.from({ length: 9 }, (_, i) => Array.from({ length: 72 }, (__, k) => {
      const round = (k / 72) * 2 * Math.PI;
      const s = (i / 8) * 2 * Math.PI;
      const y = hairline(0.42, 0.1, -0.1)(round);
      return onHead(y + 0.13 + Math.cos(s) * -0.15, round, 1.13 + Math.sin(s) * 0.05);
    }));
    clay.rows(fold);
    clay.ball(new Vector3(0, HEAD.y * 1.3, 0), 0.04);
    return clay.done();
  }
  return null;
}

// ---- all of him --------------------------------------------------------------------------------------------------------

const COLORS: Record<string, string> = { skin: '#f0c8a4', hair: '#2b2320', top: '#3f6fd8', sleeve: '', legs: '#39404f', shoe: '#1d2433', sole: '#f3efe6', accent: '#ff8a3d', eyes: '#17120f' };

/** Builds him. His feet are at 0, he is 1 high, and looks at you. */
export function hostOf(look: HostLook, stuff: Stuff): Host {
  const color = (name: string): string => look.colors[name] || (name === 'sleeve' ? look.colors.top : '') || COLORS[name];
  const made = new Map<string, MeshPhysicalMaterial>();
  const cloth = (name: string): MeshPhysicalMaterial => {
    if (!made.has(name)) {
      made.set(name, stuff('matte', color(name)));
    }
    return made.get(name) as MeshPhysicalMaterial;
  };
  const group = new Group();
  const parts = new Map<string, Object3D>();
  const named = <T extends Object3D>(name: string, node: T): T => {
    parts.set(name, node);
    node.name = name;
    node.matrixAutoUpdate = false;
    group.add(node);
    return node;
  };
  const tube = (name: string, count: number, round = 18): Hose => {
    const hose = new Hose(count, round);
    const mesh = Object.assign(new Mesh(hose.geometry, cloth(name)), { frustumCulled: false });
    // A shirt and its sleeves are one piece of cloth when they have one colour: no line where they meet.
    if (name === 'top' || (name === 'sleeve' && color('sleeve') === color('top'))) {
      mesh.userData.piece = 1;
    }
    group.add(mesh);
    return hose;
  };

  // The head, with everything that is on it.
  const head = named('head', new Group());
  const skull = new Clay().rows(Array.from({ length: 41 }, (_, i) => Array.from({ length: 64 }, (__, k) => onHead(-Math.cos((i / 40) * Math.PI) * 0.99999, (k / 64) * 2 * Math.PI, 1))));
  head.add(new Mesh(skull.done(), cloth('skin')));
  [-1, 1].forEach((side) => {
    const ear = new Mesh(new SphereGeometry(1, 24, 18), cloth('skin'));
    ear.scale.set(0.016, 0.034, 0.025);
    ear.position.set(side * HEAD.x * 0.985, -0.012, -0.012);
    ear.rotation.set(0, side * 0.35, side * -0.1);
    head.add(ear);
  });
  const hair = new Group();
  head.add(hair);
  if (look.hair !== 'none') {
    hair.add(new Mesh(hairOf(look.hair).done(), cloth('hair')));
  }
  const hat = hatOf(look.hair);
  if (hat) {
    head.add(new Mesh(hat, cloth('accent')));
  }
  const eyes = [0, 1].map(() => new Patch(cloth('eyes')));
  const brows = [0, 1].map(() => new Patch(look.hair === 'none' ? cloth('eyes') : cloth('hair'), 3));
  const white = stuff('matte', '#ffffff');
  const glints = [0, 1].map(() => new Patch(white, 3));
  // The face throws no shadow on itself, and there is no line round the light in an eye.
  [...eyes, ...brows, ...glints].forEach(({ mesh }) => {
    mesh.userData.painted = true;
    head.add(mesh);
  });

  if (look.extras.includes('headband')) {
    const band = new Clay().rows(Array.from({ length: 9 }, (_, i) => Array.from({ length: 64 }, (__, k) => {
      const s = (i / 8) * 2 * Math.PI;
      return onHead(0.52 + Math.cos(s) * -0.1, (k / 64) * 2 * Math.PI, 1.075 + Math.sin(s) * 0.03);
    })));
    head.add(new Mesh(band.done(), cloth('accent')));
  }
  if (look.extras.includes('glasses')) {
    [-1, 1].forEach((side) => {
      const ring = new Mesh(new TorusGeometry(0.0385, 0.0042, 12, 48), cloth('eyes'));
      ring.position.set(side * EYE_X * 1.06, EYE_Y, faceAt(EYE_X * 1.06, EYE_Y) + 0.008);
      ring.rotation.y = side * 0.2;
      const arm = new Mesh(new RoundedBoxGeometry(0.004, 0.006, 0.1, 2, 0.0015), cloth('eyes'));
      arm.position.set(side * HEAD.x * 0.95, EYE_Y + 0.006, 0.05);
      arm.rotation.y = side * -0.16;
      head.add(ring, arm);
    });
    const bridge = new Mesh(new RoundedBoxGeometry(0.018, 0.005, 0.005, 2, 0.002), cloth('eyes'));
    bridge.position.set(0, EYE_Y + 0.008, HEAD.z + 0.01);
    head.add(bridge);
  }
  if (look.extras.includes('headphones')) {
    const over = look.hair === 'none' || look.hair === 'short' ? 0 : 0.02;
    const bow = new Mesh(new TorusGeometry(HEAD.x * 1.13 + over, 0.011, 14, 48, Math.PI), cloth('shoe'));
    bow.scale.y = (HEAD.y * 1.16 + over) / (HEAD.x * 1.13 + over);
    bow.position.set(0, -0.006, -0.012);
    head.add(bow);
    [-1, 1].forEach((side) => {
      const can = new Mesh(new RoundedBoxGeometry(0.034, 0.078, 0.066, 5, 0.016), cloth('accent'));
      can.position.set(side * (HEAD.x * 1.12 + over * 0.6), -0.012, -0.012);
      head.add(can);
    });
  }

  // The chest is where his neck comes out of his shirt.
  const chest = named('chest', new Group());
  const collar = new Mesh(new TorusGeometry(0.04, look.top === 'hood' ? 0.02 : 0.0125, 14, 40).rotateX(Math.PI / 2), cloth(look.extras.includes('scarf') ? 'accent' : 'sleeve'));
  collar.position.set(0, 0.012, 0.002);
  if (look.extras.includes('scarf')) {
    collar.scale.set(1.18, 1.9, 1.18);
    const end = new Mesh(new RoundedBoxGeometry(0.042, 0.13, 0.016, 4, 0.007), cloth('accent'));
    end.position.set(0.034, -0.062, 0.062);
    end.rotation.set(-0.06, 0, 0.1);
    chest.add(end);
  }
  chest.add(collar);
  if (look.top === 'hood') {
    const hood = new Mesh(new SphereGeometry(1, 32, 24), cloth('top'));
    hood.scale.set(0.082, 0.05, 0.05);
    hood.position.set(0, -0.004, -0.066);
    hood.rotation.x = 0.5;
    chest.add(hood);
    [-1, 1].forEach((side) => {
      const string = new Mesh(new RoundedBoxGeometry(0.0055, 0.062, 0.0055, 2, 0.0025), cloth('sole'));
      string.position.set(side * 0.022, -0.046, 0.0685);
      string.rotation.x = -0.1;
      chest.add(string);
    });
  }
  if (look.extras.includes('backpack')) {
    const pack = new Mesh(new RoundedBoxGeometry(0.15, 0.19, 0.08, 5, 0.03), cloth('accent'));
    pack.position.set(0, -0.11, -0.105);
    chest.add(pack);
  }

  const hands = ([0, 1] as const).map((which) => new HandBody(which, () => cloth('skin')));
  named('left hand', hands[0].node);
  named('right hand', hands[1].node);
  const feet = ['left foot', 'right foot'].map((name) => {
    const foot = named(name, new Group());
    const sole = new Mesh(new RoundedBoxGeometry(0.082, 0.03, 0.198, 5, 0.014), cloth('sole'));
    sole.position.set(0, -0.041, 0.04);
    const egg = (wide: number, high: number, deep: number, y: number, z: number, of: string): Mesh => {
      const mesh = new Mesh(new SphereGeometry(1, 32, 24), cloth(of));
      mesh.scale.set(wide, high, deep);
      mesh.position.set(0, y, z);
      return mesh;
    };
    foot.add(sole, egg(0.0385, 0.05, 0.05, -0.012, -0.008, 'shoe'), egg(0.039, 0.035, 0.07, -0.016, 0.066, 'shoe'), egg(0.037, 0.024, 0.034, -0.02, 0.108, 'sole'));
    [0.028, 0.052].forEach((z, i) => {
      const lace = new Mesh(new RoundedBoxGeometry(0.05, 0.008, 0.011, 2, 0.0035), cloth('sole'));
      lace.position.set(0, 0.0215 - i * 0.0045, z);
      lace.rotation.x = 0.34;
      foot.add(lace);
    });
    return foot;
  });

  const [trunk, neck] = [tube('top', 20, 28), tube('skin', 5)];
  const pelvis = new Mesh(new SphereGeometry(1, 32, 24), cloth('legs'));
  pelvis.scale.set(0.083, 0.062, 0.061);
  group.add(pelvis);
  const bare = look.top === 'tee';
  const sleeves = [0, 1].map(() => tube('sleeve', 20));
  const arms = bare ? [0, 1].map(() => tube('skin', 16, 14)) : [];
  const legs = [0, 1].map(() => tube('legs', 26, 20));
  const socks = [0, 1].map(() => tube('sole', 5, 14));

  let plan: Acting | null = null;
  const was = new Quaternion();
  const place = (node: Object3D, at: Vector3, turn: Quaternion): void => {
    node.position.copy(at);
    node.quaternion.copy(turn);
    node.updateMatrix();
  };

  const faceNow = (face: Face, looking: [number, number]): void => {
    const [dx, dy] = [looking[0] * 0.026, looking[1] * 0.02];
    eyes.forEach((eye, which) => {
      const side = which ? 1 : -1;
      const { up, low, wide } = face.eyes[which];
      // What looks aside is nearer to the edge of the face there, and a little narrower.
      const [cx, cy] = [side * EYE_X + dx, EYE_Y + dy];
      const narrow = 1 - 0.16 * Math.abs(looking[0]) * (Math.sign(looking[0]) === side ? 1 : 0.2);
      eye.put((i, share) => [cx + (i / (FACE_POINTS - 1) * 2 - 1) * EYE_WIDE * wide * narrow, cy + mix(low[i], up[i], share) * EYE_HIGH], 0.0022);
      const open = Math.min(1, Math.max(0, (up[(FACE_POINTS - 1) / 2] - low[(FACE_POINTS - 1) / 2] - 0.9) / 0.5)) * face.shine;
      glints[which].mesh.visible = open > 0.02;
      glints[which].put((i, share) => {
        const s = (i / (FACE_POINTS - 1)) * 2 - 1;
        const high = Math.sqrt(Math.max(0, 1 - s * s));
        return [cx - EYE_WIDE * 0.3 + s * 0.0062 * open, cy + EYE_HIGH * 0.42 + (share * 2 - 1) * high * 0.0085 * open];
      }, 0.0034);
      const brow: Brows = face.brows;
      const [high, slant, bow] = [brow.high[which], brow.slant[which], brow.bow];
      brows[which].put((i, share) => {
        const s = (i / (FACE_POINTS - 1)) * 2 - 1;
        const thick = 0.0066 * Math.sqrt(Math.max(0.02, 1 - s ** 4)) * brow.thick;
        // Its inner end goes down when he is cross, and up when he is sad.
        return [cx + s * 0.027, cy + 0.0625 + high * 0.03 - s * side * slant * 0.03 + (1 - s * s) * bow * 0.012 + (share - 0.5) * thick * 2];
      }, 0.0026);
    });
  };

  const body = (now: State, late: Quaternion): void => {
    const up = new Vector3(0, 1, 0).applyQuaternion(now.chest);
    const shoulders = now.neck;
    place(head, now.headAt, now.head);
    // Hair is where the head was a moment ago.
    hair.quaternion.copy(now.head).invert().multiply(late);
    place(chest, shoulders, now.chest);
    hands.forEach((hand, which) => {
      place(hand.node, now.hands[which].at, now.hands[which].turn);
      hand.put(now.hands[which]);
    });
    feet.forEach((foot, which) => place(foot, now.feet[which].at, now.feet[which].turn));

    const across = new Vector3(1, 0, 0);
    const [low, high] = [across.clone().applyQuaternion(now.pelvis), across.clone().applyQuaternion(now.chest)];
    const pelvisUp = new Vector3(0, 1, 0).applyQuaternion(now.pelvis);
    pelvis.position.copy(now.hips).addScaledVector(pelvisUp, -0.012);
    pelvis.quaternion.copy(now.pelvis);
    const hem = now.hips.clone().addScaledVector(pelvisUp, -0.034);
    const spine = bent(hem, now.hips.clone().addScaledVector(pelvisUp, 0.11), shoulders.clone().addScaledVector(up, 0.004), 18, 0.8);
    // Inside its hem one sees nothing.
    const line = [hem.clone().addScaledVector(pelvisUp, 0.004), ...spine, shoulders.clone().addScaledVector(up, 0.02)];
    const sides = line.map((_, i) => low.clone().lerp(high, i / (line.length - 1)));
    trunk.put(line, (i) => sides[i], (s, i) => {
      if (!i) {
        return [0.05, 0.035];
      }
      const wide = s < 0.4 ? mix(0.11, 0.091, soft(0, 0.4, s)) : s < 0.78 ? mix(0.091, 0.103, soft(0.4, 0.74, s)) : mix(0.103, 0.034, soft(0.79, 1.02, s) ** 1.2);
      const deep = s < 0.4 ? mix(0.081, 0.066, soft(0, 0.4, s)) : s < 0.78 ? mix(0.066, 0.068, soft(0.4, 0.75, s)) : mix(0.068, 0.034, soft(0.8, 1.02, s));
      return [wide, deep];
    });
    const nape = now.headAt.clone().add(new Vector3(0, -HEAD.y * 0.72, -0.012).applyQuaternion(now.head));
    neck.put(Array.from({ length: 5 }, (_, i) => shoulders.clone().lerp(nape, i / 4)), () => high, () => [0.032, 0.031]);

    [0, 1].forEach((which) => {
      const side = which ? 1 : -1;
      const { at, turn, elbow } = now.hands[which];
      const shoulder = new Vector3(side * 0.08, -0.038 + now.raise[which], 0).applyQuaternion(now.chest).add(shoulders);
      const wrist = new Vector3(0, -0.033 * LARGE, 0).applyQuaternion(turn).add(at);
      const hint = elbow.clone().applyQuaternion(now.chest);
      const { at: over, stretch } = jointOf(shoulder, wrist, ARM, FOREARM, hint);
      const arm = bent(shoulder, over, wrist, 30, 0.5);
      const ref = new Vector3(0, 0, 1).applyQuaternion(now.chest);
      const sideOf = (points: Vector3[]) => {
        const way = points[points.length - 1].clone().sub(points[0]).normalize();
        const flat = Math.abs(way.dot(ref)) > 0.9 ? new Vector3(0, 1, 0) : ref;
        return () => flat;
      };
      const thin = Math.max(0.62, 1 / Math.sqrt(stretch));
      const covered = bare ? 0.5 / Math.max(1, stretch * 0.9) : 0.985;
      const cloth1 = along(arm, 0, covered, 18);
      const cuff = cloth1[17].clone().lerp(cloth1[16], 0.1);
      sleeves[which].put([...cloth1, cuff, cuff.clone().lerp(cloth1[16], 0.5)], sideOf(cloth1), (_s, i) => {
        if (i > 17) {
          return i === 18 ? [0.02, 0.02] : [0.012, 0.012];
        }
        const s = i / 17;
        const far = bare ? mix(0.034, 0.041, soft(0.1, 1, s)) : mix(0.036, 0.029, s) + 0.005 * soft(0.9, 0.97, s);
        const cap = Math.sqrt(Math.max(0.05, 1 - Math.max(0, 1 - s / 0.07) ** 2));
        return [far * cap * thin, far * cap * thin];
      });
      if (bare) {
        const skin = along(arm, Math.max(0, covered - 0.14), 1, 16);
        arms[which].put(skin, sideOf(skin), (s) => [mix(0.0215, 0.0182, s) * thin, mix(0.0215, 0.0182, s) * thin]);
      }
      const foot = now.feet[which];
      const hip = new Vector3(side * 0.05, -0.022, 0.004).applyQuaternion(now.pelvis).add(now.hips);
      const ankle = new Vector3(0, 0.016, -0.004).applyQuaternion(foot.turn).add(foot.at);
      const knee = jointOf(hip, ankle, LEG, SHIN, now.knees[which].clone().applyQuaternion(now.pelvis));
      const leg = bent(hip, knee.at, ankle, 30, 0.42);
      const thinner = Math.max(0.66, 1 / Math.sqrt(knee.stretch));
      const trouser = along(leg, 0, 0.95, 24);
      const end = trouser[23].clone().lerp(trouser[22], 0.1);
      legs[which].put([...trouser, end, end.clone().lerp(trouser[22], 0.5)], sideOf(trouser), (_s, i) => {
        if (i > 23) {
          return i === 24 ? [0.03, 0.03] : [0.016, 0.016];
        }
        const s = i / 23;
        const far = mix(0.05, 0.0445, soft(0, 0.5, s)) + 0.0085 * soft(0.55, 1, s);
        return [far * thinner, far * thinner];
      });
      socks[which].put(Array.from({ length: 5 }, (_, i) => leg[26].clone().lerp(ankle.clone().add(new Vector3(0, -0.02, 0).applyQuaternion(foot.turn)), i / 4)), () => new Vector3(0, 0, 1).applyQuaternion(foot.turn), () => [0.028, 0.028]);
    });
  };

  let [last, deep] = ['', false];
  return {
    group,
    parts,
    sign(time) {
      group.updateWorldMatrix(true, false);
      plan ??= acting(look.acts, look.you);
      return JSON.stringify(plan.at(time, group.matrixWorld.clone().invert()), (_, value: unknown) => (typeof value === 'number' ? Math.round(value * 1e5) : value));
    },
    put(time) {
      // Two who look at each other would ask each other for ever.
      if (deep) {
        return;
      }
      group.updateWorldMatrix(true, false);
      const inward = group.matrixWorld.clone().invert();
      const key = `${time} ${inward.elements.join()}`;
      if (key === last) {
        return;
      }
      last = key;
      deep = true;
      try {
        plan ??= acting(look.acts, look.you);
        const now = plan.at(time, inward);
        was.copy(plan.at(time - 0.05, inward).head);
        body(now, was.slerp(now.head, 0.45));
        faceNow(now.face, now.looking);
      } finally {
        deep = false;
      }
    },
  };
}
