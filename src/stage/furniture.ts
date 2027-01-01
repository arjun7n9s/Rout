// A place to be in: a room, a sofa, a desk, a lamp, a blackboard. Nobody has to look for them, and because they are built like
// everything else here they take every paint. Metres; each stands on its foot with its front to you.
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Group, LatheGeometry, Mesh, type MeshPhysicalMaterial, type Object3D, RepeatWrapping, SphereGeometry, SRGBColorSpace, type Texture, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface Place {
  wide: number;
  high: number;
  deep: number;
  /** Its colours, the most important one first. */
  colors: string[];
  /** room: what its walls and its floor are made of, and what it has: a slanted roof, a window. */
  with: Record<string, string>;
}
type Stuff = (name?: string, color?: string) => MeshPhysicalMaterial;
type Made = Array<Mesh | Group>;

function dice(seed: number): () => number {
  let state = seed * 9301 + 49297;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state & 0xfffffff) / 0x10000000;
  };
}

const sheets = new Map<string, Texture>();
/** Something drawn once that many things are covered with. */
function sheet(name: string, size: number, draw: (pen: CanvasRenderingContext2D, size: number) => void): Texture {
  let made = sheets.get(name);
  if (!made) {
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
    draw(canvas.getContext('2d') as CanvasRenderingContext2D, size);
    made = Object.assign(new CanvasTexture(canvas), { colorSpace: SRGBColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: 8 });
    sheets.set(name, made);
  }
  return made;
}

/** Grain that runs along u, a metre of it, in greys: the colour comes from the wood. */
const grain = (): Texture => sheet('grain', 1024, (pen, size) => {
  const chance = dice(5);
  pen.fillStyle = '#e9e4dd';
  pen.fillRect(0, 0, size, size);
  for (let i = 0; i < 150; i++) {
    const [y, much, slow] = [chance() * size, 2 + chance() * 12, 1 + Math.floor(chance() * 3)];
    pen.strokeStyle = `rgba(${chance() > 0.24 ? '40,24,12' : '255,246,230'},${0.07 + chance() * 0.2})`;
    pen.lineWidth = 0.8 + chance() ** 3 * 6;
    for (const row of [-size, 0, size]) {
      pen.beginPath();
      for (let x = 0; x <= size; x += 16) {
        pen.lineTo(x, y + row + Math.sin((x / size) * 2 * Math.PI * slow + i) * much);
      }
      pen.stroke();
    }
  }
  for (let i = 0; i < 3; i++) {
    const [x, y] = [chance() * size, chance() * size];
    for (let r = 4; r < 30; r += 5) {
      pen.strokeStyle = `rgba(48,26,12,${0.34 - r * 0.009})`;
      pen.lineWidth = 2;
      pen.beginPath();
      pen.ellipse(x, y, r * 2.1, r, 0, 0, 2 * Math.PI);
      pen.stroke();
    }
  }
});

/** The outside of a thing gets its picture from where it is, not from how it was built: grain runs along the longest side. */
function grained(mesh: Mesh, seed: number, long?: 0 | 1 | 2): Mesh {
  const { position, normal } = mesh.geometry.attributes;
  mesh.geometry.computeBoundingBox();
  const size = (mesh.geometry.boundingBox as { getSize: (target: Vector3) => Vector3 }).getSize(new Vector3()).toArray();
  const along = long ?? (size.indexOf(Math.max(...size)) as 0 | 1 | 2);
  const [a, b] = [0, 1, 2].filter((axis) => axis !== along);
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const at = [position.getX(i), position.getY(i), position.getZ(i)];
    const faces = [normal.getX(i), normal.getY(i), normal.getZ(i)].map(Math.abs);
    uv[i * 2] = at[along] + seed * 0.37;
    uv[i * 2 + 1] = (faces[a] > faces[b] ? at[b] : at[a]) + seed * 0.61;
  }
  mesh.geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  return mesh;
}

/** Everything a carpenter here needs, in the colours of one thing. */
function workshop(stuff: Stuff) {
  let count = 0;
  const box = (name: string, color: string, [w, h, d]: number[], [x, y, z]: number[], { round = Math.min(w, h, d) * 0.12, of = 'matte', turn = [0, 0, 0] as number[] } = {}): Mesh => {
    const wood = of === 'wood';
    const material = stuff(wood ? 'matte' : of, color);
    if (wood) {
      material.map = grain();
    }
    const mesh = new Mesh(new RoundedBoxGeometry(w, h, d, 4, Math.min(round, Math.min(w, h, d) / 2.01)), material);
    if (wood) {
      grained(mesh, ++count);
    }
    mesh.position.set(x, y, z);
    mesh.rotation.set(turn[0], turn[1], turn[2]);
    return Object.assign(mesh, { name });
  };
  const wood = (name: string, color: string, size: number[], at: number[], more: { round?: number; turn?: number[] } = {}): Mesh => box(name, color, size, at, { round: 0.006, ...more, of: 'wood' });
  const round = (name: string, color: string, profile: Array<[number, number]>, [x, y, z]: number[], { of = 'matte', fine = 40 } = {}): Mesh => {
    const mesh = new Mesh(new LatheGeometry(profile.map(([far, up]) => new Vector2(far, up)), fine), stuff(of, color));
    mesh.position.set(x, y, z);
    return Object.assign(mesh, { name });
  };
  /** A rod from one place to another. */
  const rod = (name: string, color: string, from: number[], to: number[], thick: number, of = 'matte'): Mesh => {
    const [a, b] = [new Vector3(...from), new Vector3(...to)];
    const mesh = new Mesh(new CylinderGeometry(thick / 2, thick / 2, a.distanceTo(b), 14), stuff(of, color));
    mesh.position.copy(a).lerp(b, 0.5);
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
    return Object.assign(mesh, { name });
  };
  const ball = (name: string, color: string, far: number, [x, y, z]: number[], of = 'matte'): Mesh => {
    const mesh = new Mesh(new SphereGeometry(far, 28, 20), stuff(of, color));
    mesh.position.set(x, y, z);
    return Object.assign(mesh, { name });
  };
  return { box, wood, round, rod, ball };
}

const tint = (color: string, much: number): string => {
  const made = new Color(color);
  return `#${(much > 0 ? made.lerp(new Color('#ffffff'), much) : made.multiplyScalar(1 + much)).getHexString()}`;
};
/** A flat side that throws light: a window, the mouth of a lamp. */
const shines = (mesh: Mesh, color: string, wide: number, high: number, way: Vector3, { right = new Vector3(1, 0, 0), power = 1 } = {}): Mesh => {
  const up = new Vector3().crossVectors(way, right).normalize().multiplyScalar(high);
  mesh.userData.panel = { middle: new Vector3(), right: right.clone().multiplyScalar(wide), up, front: way, tint: new Color(color), power };
  mesh.material = Object.assign(mesh.material as MeshPhysicalMaterial, { userData: { glows: 1.3 } });
  return mesh;
};

/** A leaf that bends down with its tip. */
function leaf(long: number, wide: number, hang: number): BufferGeometry {
  const [rows, places, order] = [10, [] as number[], [] as number[]];
  for (let i = 0; i <= rows; i++) {
    const s = i / rows;
    const half = (wide / 2) * Math.sin(Math.PI * Math.min(1, 0.06 + s * 0.94)) ** 0.8;
    const [z, y] = [long * s * (1 - 0.25 * hang * s), long * (0.55 * s - hang * s * s)];
    places.push(-half, y + half * 0.3, z, 0, y, z, half, y + half * 0.3, z);
    if (i < rows) {
      const a = i * 3;
      order.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4);
    }
  }
  const made = new BufferGeometry();
  made.setAttribute('position', new BufferAttribute(new Float32Array(places), 3));
  made.setIndex(order);
  made.computeVertexNormals();
  return made;
}

export const PLACES: Record<string, (look: Place, stuff: Stuff) => Made> = {
  /**
   * A room without its front, for a camera to look into. walls: wood, plain, brick, tiles. floor: wood, plain, tiles. roof: slant, flat, none.
   * window: left, right, none: on the wall behind, and it throws light. Its walls throw no shadow: the lamps of the studio shine in.
   */
  room: ({ wide, high, deep, colors, with: has }, stuff) => {
    const { box, wood } = workshop(stuff);
    const [wall = '#5a4636', ground = '#4a3524', beam = tint(ground, -0.3), sky = '#8fd0ff'] = colors;
    const chance = dice(11);
    const made: Mesh[] = [];
    const back = -deep / 2;
    const uneven = (color: string, much = 0.16): string => tint(color, (chance() - 0.62) * much);
    /** One side, board by board or stone by stone. put says where something flat with a size goes that lies so far along and up. */
    const cover = (name: string, of: string, color: string, long: number, tall: number, put: (along: number, up: number, w: number, h: number) => { size: number[]; at: number[] }): void => {
      const flat = (along: number, up: number, w: number, h: number, tone: string, as: 'wood' | 'box', round = 0.004): void => {
        const { size, at } = put(along, up, w, h);
        made.push(as === 'wood' ? wood(name, tone, size, at, { round }) : box(name, tone, size, at, { round }));
      };
      if (of === 'wood') {
        const count = Math.round(long / 0.24);
        for (let i = 0; i < count; i++) {
          flat(-long / 2 + ((i + 0.5) * long) / count, tall / 2, long / count - 0.006, tall, uneven(color), 'wood');
        }
      } else if (of === 'brick' || of === 'tiles') {
        const [w, h] = of === 'brick' ? [0.44, 0.15] : [0.5, 0.5];
        for (let row = 0; row * h < tall - 0.01; row++) {
          const shift = of === 'brick' && row % 2 ? w / 2 : 0;
          for (let x = -long / 2 - shift; x < long / 2 - 0.01; x += w) {
            const [from, to] = [Math.max(-long / 2, x), Math.min(long / 2, x + w)];
            const top = Math.min(tall, (row + 1) * h);
            flat((from + to) / 2, (row * h + top) / 2, to - from - 0.012, top - row * h - 0.012, uneven(color, 0.3), 'box', 0.008);
          }
        }
      } else {
        flat(0, tall / 2, long, tall, color, 'box', 0.002);
      }
    };
    cover('floor', has.floor ?? 'wood', ground, wide, deep, (along, up, w, h) => ({ size: [w, 0.02, h], at: [along, -0.01, up - deep / 2] }));
    cover('back wall', has.walls ?? 'wood', wall, wide, high, (along, up, w, h) => ({ size: [w, h, 0.03], at: [along, up, back - 0.015] }));
    [-1, 1].forEach((side) => cover(side < 0 ? 'left wall' : 'right wall', has.walls ?? 'wood', wall, deep, high, (along, up, w, h) => ({ size: [0.03, h, w], at: [(side * wide) / 2 + side * 0.015, up, along] })));
    made.push(wood('skirting', beam, [wide, 0.13, 0.03], [0, 0.065, back + 0.015]));
    if (has.roof !== 'none') {
      const slanted = has.roof !== 'flat';
      const [top, low] = [high, slanted ? high * 0.62 : high];
      // Under a roof: high in front, low at the back. Boards, and beams across them.
      const long = Math.hypot(deep, top - low + (slanted ? high * 0.38 : 0));
      const lean = slanted ? Math.atan2(high * 0.76, deep) : 0;
      const middle = slanted ? low + high * 0.38 : high;
      const count = Math.round(wide / 0.32);
      for (let i = 0; i < count; i++) {
        made.push(wood('roof', uneven(tint(wall, -0.25)), [wide / count - 0.006, 0.024, long * 1.04], [-wide / 2 + ((i + 0.5) * wide) / count, middle + 0.012, 0], { turn: [lean * -1, 0, 0] }));
      }
      for (let i = 0; i <= 3; i++) {
        const x = -wide / 2 + 0.12 + (i * (wide - 0.24)) / 3;
        made.push(wood(`beam ${i + 1}`, beam, [0.13, 0.15, long * 1.04], [x, middle - 0.075, 0], { round: 0.012, turn: [lean * -1, 0, 0] }));
      }
      made.push(wood('crossbeam', beam, [wide, 0.16, 0.14], [0, slanted ? high * 0.86 : high - 0.16, slanted ? back + deep * 0.4 : back + 0.2], { round: 0.014 }));
    }
    if ((has.window ?? 'right') !== 'none') {
      const x = (has.window ?? 'right') === 'left' ? -wide * 0.27 : wide * 0.27;
      const [w, h, y] = [Math.min(1.15, wide * 0.2), Math.min(0.95, high * 0.32), has.roof === 'none' || has.roof === 'flat' ? high * 0.58 : high * 0.42];
      const pane = box('window', sky, [w, h, 0.012], [x, y, back + 0.02], { of: 'glow', round: 0.002 });
      made.push(shines(pane, sky, w, h, new Vector3(0, 0, 1), { power: 2.4 }));
      for (const [size, at] of [[[w + 0.14, 0.07, 0.07], [x, y + h / 2 + 0.03, back + 0.035]], [[w + 0.2, 0.06, 0.15], [x, y - h / 2 - 0.03, back + 0.07]], [[0.07, h + 0.06, 0.07], [x - w / 2 - 0.03, y, back + 0.035]], [[0.07, h + 0.06, 0.07], [x + w / 2 + 0.03, y, back + 0.035]], [[0.035, h, 0.04], [x, y, back + 0.035]], [[w, 0.035, 0.04], [x, y, back + 0.035]]]) {
        made.push(wood('window frame', beam, size, at, { round: 0.008 }));
      }
    }
    made.forEach((mesh) => (mesh.userData.clear = true));
    return made;
  },

  sofa: ({ wide: w, high: h, deep: d, colors }, stuff) => {
    const { box, rod } = workshop(stuff);
    const [cloth = '#8a4a38', cushion = tint(cloth, 0.1), accent = '#d8b35a', leg = '#2e2018'] = colors;
    const count = w / h > 1.9 ? (w / h > 3 ? 3 : 2) : 1;
    const inner = w * 0.79;
    const made: Mesh[] = [
      box('base', tint(cloth, -0.2), [w * 0.96, h * 0.27, d * 0.9], [0, h * 0.235, 0], { round: h * 0.05 }),
      box('back', cloth, [w * 0.95, h * 0.62, d * 0.2], [0, h * 0.64, -d * 0.37], { round: h * 0.09, turn: [-0.13, 0, 0] }),
      ...[-1, 1].map((side) => box(side < 0 ? 'left arm' : 'right arm', cloth, [w * 0.105, h * 0.6, d * 0.97], [side * (w / 2 - w * 0.0525), h * 0.4, 0], { round: w * 0.045 })),
      ...[-1, 1].flatMap((x) => [-1, 1].map((z) => rod('leg', leg, [x * w * 0.43, 0, z * d * 0.38], [x * w * 0.42, h * 0.13, z * d * 0.37], 0.035))),
    ];
    for (let i = 0; i < count; i++) {
      const x = -inner / 2 + ((i + 0.5) * inner) / count;
      made.push(box(`seat ${i + 1}`, cushion, [(inner / count) * 0.985, h * 0.2, d * 0.7], [x, h * 0.465, d * 0.09], { round: h * 0.075 }));
      made.push(box(`cushion ${i + 1}`, cushion, [(inner / count) * 0.96, h * 0.42, d * 0.17], [x, h * 0.735, -d * 0.215], { round: h * 0.08, turn: [-0.2, 0, 0] }));
    }
    if (count > 1) {
      made.push(box('pillow', accent, [h * 0.42, h * 0.42, h * 0.14], [-inner / 2 + h * 0.2, h * 0.73, -d * 0.06], { round: h * 0.066, turn: [-0.34, 0.2, 0.18] }));
    }
    return made;
  },

  desk: ({ wide: w, high: h, deep: d, colors }, stuff) => {
    const { box, wood, ball } = workshop(stuff);
    const [top = '#8a5a34', body = tint(top, -0.3), metal = '#d2b06a'] = colors;
    const made: Mesh[] = [wood('top', top, [w, h * 0.055, d], [0, h * 0.9725, 0], { round: 0.012 })];
    const side = w * 0.3;
    made.push(box('drawers', body, [side, h * 0.82, d * 0.84], [w / 2 - side / 2 - w * 0.03, h * 0.535, 0], { round: 0.01 }));
    for (let i = 0; i < 3; i++) {
      const y = h * (0.235 + i * 0.27);
      made.push(wood(`drawer ${i + 1}`, top, [side * 0.88, h * 0.235, 0.02], [w / 2 - side / 2 - w * 0.03, y + h * 0.03, d * 0.42 + 0.004], { round: 0.008 }));
      made.push(ball('knob', metal, 0.016, [w / 2 - side / 2 - w * 0.03, y + h * 0.03, d * 0.42 + 0.026]));
    }
    [-1, 1].forEach((z) => made.push(wood('leg', body, [0.055, h * 0.945, 0.055], [-w / 2 + w * 0.05, h * 0.4725, z * d * 0.4], { round: 0.008 })));
    made.push(wood('rail', body, [w * 0.62, h * 0.1, 0.03], [-w * 0.13, h * 0.89, -d * 0.38]));
    return made;
  },

  table: ({ wide: w, high: h, deep: d, colors }, stuff) => {
    const { wood } = workshop(stuff);
    const [top = '#8a5a34', leg = tint(top, -0.3)] = colors;
    return [
      wood('top', top, [w, h * 0.07, d], [0, h * 0.965, 0], { round: 0.016 }),
      ...[-1, 1].flatMap((x) => [-1, 1].map((z) => wood('leg', leg, [0.06, h * 0.93, 0.06], [x * (w / 2 - 0.07), h * 0.465, z * (d / 2 - 0.07)], { round: 0.01 }))),
    ];
  },

  chair: ({ wide: w, high: h, deep: d, colors }, stuff) => {
    const { box, wood, rod } = workshop(stuff);
    const [seat = '#c8603c', frame = '#3a2a20'] = colors;
    const up = h * 0.52;
    return [
      box('seat', seat, [w, h * 0.06, d * 0.94], [0, up, 0], { round: h * 0.028 }),
      box('back', seat, [w * 0.94, h * 0.32, h * 0.04], [0, h * 0.82, -d * 0.45], { round: h * 0.019, turn: [-0.12, 0, 0] }),
      ...[-1, 1].flatMap((x) => [rod('leg', frame, [x * w * 0.47, 0, d * 0.45], [x * w * 0.4, up, d * 0.36], 0.03), rod('leg', frame, [x * w * 0.47, 0, -d * 0.5], [x * w * 0.38, h * 0.95, -d * 0.44], 0.03)]),
      wood('rail', frame, [w * 0.84, 0.022, 0.022], [0, up * 0.42, d * 0.41]),
    ];
  },

  stool: ({ wide: w, high: h, colors }, stuff) => {
    const { round, rod } = workshop(stuff);
    const [seat = '#c8603c', frame = '#3a2a20'] = colors;
    return [
      round('seat', seat, [[0, h * 0.86], [w * 0.46, h * 0.86], [w * 0.5, h * 0.9], [w * 0.5, h * 0.96], [w * 0.46, h], [0, h]], [0, 0, 0]),
      ...[0, 1, 2, 3].map((i) => {
        const turn = (i / 4) * 2 * Math.PI + Math.PI / 4;
        return rod('leg', frame, [Math.sin(turn) * w * 0.52, 0, Math.cos(turn) * w * 0.52], [Math.sin(turn) * w * 0.34, h * 0.87, Math.cos(turn) * w * 0.34], 0.032);
      }),
      Object.assign(round('ring', frame, [[w * 0.42, h * 0.3], [w * 0.45, h * 0.315], [w * 0.42, h * 0.33], [w * 0.39, h * 0.315], [w * 0.42, h * 0.3]], [0, 0, 0])),
    ];
  },

  /** A lamp for a desk. Its head hangs out to the left and shines down. */
  lamp: ({ wide: w, high: h, colors }, stuff) => {
    const { round, rod, ball } = workshop(stuff);
    const [metal = '#e0a83c', light = '#ffd9a0'] = colors;
    const [foot, elbow, head] = [[w * 0.3, h * 0.05, 0], [w * 0.42, h * 0.6, 0], [-w * 0.16, h * 0.9, 0]];
    const shade = round('shade', metal, [[w * 0.06, h * 0.09], [w * 0.1, h * 0.075], [w * 0.3, -h * 0.14], [w * 0.28, -h * 0.14], [w * 0.09, h * 0.05], [0, h * 0.06]], head, { fine: 96 });
    shade.rotation.z = 0.3;
    const bulb = ball('bulb', light, w * 0.1, [head[0] - h * 0.012, head[1] - h * 0.05, 0], 'glow');
    shines(bulb, light, w * 0.6, w * 0.6, new Vector3(0.24, -1, 0.1).normalize(), { right: new Vector3(0, 0, 1), power: 34 });
    return [
      round('foot', metal, [[0, 0], [w * 0.24, 0], [w * 0.24, h * 0.03], [w * 0.2, h * 0.05], [0, h * 0.055]], [w * 0.3, 0, 0]),
      rod('arm', metal, foot, elbow, w * 0.05), rod('arm', metal, elbow, head, w * 0.05), ball('joint', metal, w * 0.05, elbow), shade, bulb,
    ];
  },

  /** A blackboard on two legs. What is drawn lies on its part slate. */
  board: ({ wide: w, high: h, deep: d, colors }, stuff) => {
    const { box, wood, rod, ball } = workshop(stuff);
    const [frame = '#9a5f2c', slate = '#1d3a2c', metal = '#4b5563'] = colors;
    const [sw, sh] = [w * 0.9, h * 0.56];
    const thick = w * 0.055;
    const top = new Group();
    top.name = 'board';
    top.position.set(0, h - sh / 2 - thick, 0);
    top.rotation.x = -0.07;
    const plate = box('slate', slate, [sw, sh, 0.02], [0, 0, 0.012], { round: 0.002 });
    top.add(
      plate,
      wood('rail', frame, [w, thick, 0.06], [0, sh / 2 + thick / 2, 0], { round: 0.01 }), wood('rail', frame, [w, thick, 0.06], [0, -sh / 2 - thick / 2, 0], { round: 0.01 }),
      ...[-1, 1].map((side) => wood('post', frame, [thick, sh, 0.06], [side * (sw / 2 + thick / 2), 0, 0], { round: 0.01 })),
      ...[-1, 1].flatMap((x) => [-1, 1].map((y) => box('plate', metal, [thick * 1.9, thick * 1.5, 0.012], [x * (sw / 2 + thick * 0.15), y * (sh / 2 + thick * 0.4), 0.034], { round: 0.004 }))),
      ...[-1, 1].flatMap((x) => [-1, 1].map((y) => ball('bolt', '#e0b04a', thick * 0.17, [x * (sw / 2 + thick * 0.4), y * (sh / 2 + thick * 0.5), 0.04]))),
      wood('tray', frame, [w * 0.34, 0.018, 0.085], [w * 0.16, -sh / 2 - thick * 0.7, 0.068], { round: 0.006 }),
      ...[0.06, 0.13, 0.24].map((x, i) => {
        const chalk = rod('chalk', i === 1 ? '#ffd46b' : '#f4f1e8', [w * x, -sh / 2 - thick * 0.7 + 0.02, 0.07 + i * 0.006], [w * x + 0.085, -sh / 2 - thick * 0.7 + 0.02, 0.075 - i * 0.008], 0.018);
        return chalk;
      }),
    );
    const legs = [-1, 1].flatMap((side) => [
      wood('leg', frame, [thick * 0.8, h * 0.66, 0.05], [side * w * 0.43, h * 0.32, d * 0.16], { round: 0.008, turn: [-0.22, 0, 0] }),
      wood('leg', frame, [thick * 0.8, h * 0.66, 0.05], [side * w * 0.43, h * 0.32, -d * 0.2], { round: 0.008, turn: [0.22, 0, 0] }),
      ...[1, -1].map((z) => ball('wheel', metal, 0.028, [side * w * 0.43, 0.028, z * d * 0.3])),
    ]);
    return [top, ...legs];
  },

  /** A carpet, with a border and a figure in its middle. */
  rug: ({ wide: w, deep: d, colors }, stuff) => {
    const { box } = workshop(stuff);
    const [ground = '#7c2f2a', figure = '#d9b36a', border = '#22304a'] = colors;
    const mesh = box('rug', '#ffffff', [w, 0.014, d], [0, 0.007, 0], { round: 0.006 });
    const { position } = mesh.geometry.attributes;
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
      uv[i * 2] = position.getX(i) / w + 0.5;
      uv[i * 2 + 1] = position.getZ(i) / d + 0.5;
    }
    mesh.geometry.setAttribute('uv', new BufferAttribute(uv, 2));
    (mesh.material as MeshPhysicalMaterial).map = sheet(`rug ${ground} ${figure} ${border}`, 1024, (pen, size) => {
      const fill = (color: string, inset: number): void => {
        pen.fillStyle = color;
        pen.fillRect(inset, inset, size - inset * 2, size - inset * 2);
      };
      [[border, 0], [figure, 40], [border, 52], [figure, 128], [ground, 140]].forEach(([color, inset]) => fill(color as string, inset as number));
      pen.fillStyle = figure;
      for (let i = 0; i < 22; i++) {
        for (const [x, y] of [[66 + i * 42.5, 90], [66 + i * 42.5, size - 90], [90, 66 + i * 42.5], [size - 90, 66 + i * 42.5]]) {
          pen.save();
          pen.translate(x, y);
          pen.rotate(Math.PI / 4);
          pen.fillRect(-9, -9, 18, 18);
          pen.restore();
        }
      }
      pen.translate(size / 2, size / 2);
      const star = (color: string, far: number, points: number, deepness: number): void => {
        pen.fillStyle = color;
        pen.beginPath();
        for (let i = 0; i <= points * 2; i++) {
          const [turn, r] = [(i / points) * Math.PI, i % 2 ? far * deepness : far];
          pen.lineTo(Math.cos(turn) * r, Math.sin(turn) * r);
        }
        pen.fill();
      };
      star(figure, 300, 8, 0.72); star(border, 272, 8, 0.72); star(figure, 176, 8, 0.6); star(ground, 150, 8, 0.6); star(figure, 64, 4, 0.5);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y]) => {
        pen.save();
        pen.translate(x * 268, y * 268);
        star(figure, 74, 4, 0.45);
        star(border, 46, 4, 0.5);
        pen.restore();
      });
    });
    return [mesh];
  },

  /** Books in rows, a box, something round: nobody looks at it, and without it the wall is empty. */
  shelf: ({ wide: w, high: h, deep: d, colors }, stuff) => {
    const { box, wood, ball } = workshop(stuff);
    const [frame = '#6b4529', ...books] = colors;
    const spines = books.length ? books : ['#a33b2e', '#2f5d8a', '#d3a13c', '#3d6b4f', '#8c8478', '#573a6b'];
    const chance = dice(23);
    const made: Mesh[] = [
      ...[-1, 1].map((side) => wood('side', frame, [0.032, h, d], [side * (w / 2 - 0.016), h / 2, 0])),
      wood('top', frame, [w, 0.032, d], [0, h - 0.016, 0]),
      box('back', tint(frame, -0.45), [w - 0.05, h - 0.04, 0.012], [0, h / 2, -d / 2 + 0.012]),
    ];
    const rows = Math.max(2, Math.round(h / 0.42));
    const room = (h - 0.06) / rows;
    for (let row = 0; row < rows; row++) {
      const y = 0.03 + row * room;
      made.push(wood('board', frame, [w - 0.06, 0.026, d * 0.96], [0, y, 0]));
      let x = -w / 2 + 0.05;
      const stop = w / 2 - 0.05 - (chance() > 0.5 ? w * 0.28 * chance() : 0);
      while (x < stop - 0.03) {
        const [thick, tall] = [0.022 + chance() * 0.034, room * (0.56 + chance() * 0.3)];
        if (chance() > 0.9) {
          x += 0.07;
        } else {
          const lean = chance() > 0.86 ? 0.16 : 0;
          made.push(box('book', spines[Math.floor(chance() * spines.length)], [thick, tall, d * (0.6 + chance() * 0.2)], [x + thick / 2 + lean * tall * 0.4, y + 0.013 + tall / 2, 0.01], { round: 0.004, turn: [0, 0, -lean] }));
          x += thick + 0.003 + lean * tall * 0.9;
        }
      }
      if (stop < w / 2 - 0.16) {
        made.push(row % 2 ? ball('ball', spines[(row + 2) % spines.length], Math.min(0.075, room * 0.24), [(stop + w / 2) / 2, y + 0.013 + Math.min(0.075, room * 0.24), 0.02]) : box('box', tint(spines[(row + 1) % spines.length], 0.1), [w / 2 - stop - 0.09, room * 0.4, d * 0.62], [(stop + w / 2) / 2, y + 0.013 + room * 0.2, 0.01], { round: 0.008 }));
      }
    }
    return made;
  },

  crate: ({ wide: w, high: h, deep: d, colors }, stuff) => {
    const { wood, box } = workshop(stuff);
    const [plank = '#a9773f'] = colors;
    const made: Mesh[] = [box('inside', tint(plank, -0.5), [w * 0.95, h * 0.96, d * 0.95], [0, h * 0.49, 0], { round: 0.004 })];
    for (let i = 0; i < 3; i++) {
      const y = h * (0.17 + i * 0.33);
      [-1, 1].forEach((side) => made.push(wood('plank', tint(plank, i % 2 ? 0.04 : -0.06), [w * 0.97, h * 0.29, 0.02], [0, y, side * (d / 2 - 0.01)]), wood('plank', tint(plank, i % 2 ? -0.05 : 0.03), [0.02, h * 0.29, d * 0.97], [side * (w / 2 - 0.01), y, 0], {})));
      made.push(wood('lid', tint(plank, i % 2 ? 0.06 : 0), [w, 0.02, d * 0.31], [0, h - 0.01, d * (-0.33 + i * 0.33)]));
    }
    [-1, 1].forEach((x) => [-1, 1].forEach((z) => made.push(wood('corner', tint(plank, -0.2), [0.05, h, 0.05], [x * (w / 2 - 0.018), h / 2, z * (d / 2 - 0.018)]))));
    return made;
  },

  plant: ({ wide: w, high: h, colors }, stuff) => {
    const { round } = workshop(stuff);
    const [green = '#3f7d4a', pot = '#c0623c'] = colors;
    const made: Mesh[] = [
      round('pot', pot, [[0, 0], [w * 0.2, 0], [w * 0.27, h * 0.25], [w * 0.3, h * 0.255], [w * 0.3, h * 0.3], [w * 0.26, h * 0.3], [w * 0.25, h * 0.27], [0, h * 0.27]], [0, 0, 0]),
    ];
    const chance = dice(3);
    for (let i = 0; i < 15; i++) {
      const material = stuff('matte', tint(green, (chance() - 0.5) * 0.3));
      const steep = 0.15 + (i / 15) * 1.05;
      const one = new Mesh(leaf(h * (0.5 + 0.22 * chance()), w * (0.16 + 0.08 * chance()), 0.28 + steep * 0.3), material);
      one.position.set(0, h * 0.27, 0);
      one.rotation.set(-1.25 + steep, i * 2.4, 0, 'YXZ');
      made.push(Object.assign(one, { name: `leaf ${i + 1}` }));
    }
    return made;
  },

  /** An old television. What runs on it lies on its part screen. */
  tv: ({ wide: w, high: h, deep: d, colors }, stuff) => {
    const { box, wood, rod, ball, round } = workshop(stuff);
    const [body = '#7a4a2a', front = '#1c1e22', metal = '#c9ccd2'] = colors;
    const [tall, low] = [h * 0.66, h * 0.16];
    const dial = (y: number): Mesh => {
      const knob = round('dial', metal, [[0, 0], [w * 0.042, 0], [w * 0.038, 0.022], [0, 0.024]], [w * 0.39, y, d * 0.475]);
      knob.rotation.x = Math.PI / 2;
      return knob;
    };
    return [
      wood('case', body, [w, tall, d * 0.9], [0, low + tall / 2, 0], { round: w * 0.05 }),
      box('front', front, [w * 0.93, tall * 0.88, 0.03], [0, low + tall / 2, d * 0.45], { round: 0.014 }),
      box('screen', '#0b0d10', [w * 0.7, tall * 0.76, 0.05], [-w * 0.095, low + tall / 2, d * 0.455], { round: 0.024, of: 'gloss' }),
      dial(low + tall * 0.72), dial(low + tall * 0.52),
      ...[0.34, 0.28, 0.22].map((y) => box('slit', '#0b0d10', [w * 0.11, tall * 0.02, 0.012], [w * 0.39, low + tall * y, d * 0.468])),
      ...[-1, 1].flatMap((x) => [-1, 1].map((z) => rod('leg', '#2e2018', [x * w * 0.42, 0, z * d * 0.36], [x * w * 0.36, low + 0.01, z * d * 0.3], 0.03))),
      ...[-1, 1].map((side) => rod('aerial', metal, [side * 0.02, low + tall, -d * 0.1], [side * w * 0.34, h * 0.99, -d * 0.16], 0.009)), ball('aerial foot', front, w * 0.06, [0, low + tall, -d * 0.1]),
    ];
  },

  /** Something to hang a picture in: it lies on its part picture. */
  frame: ({ wide: w, high: h, deep: d, colors }, stuff) => {
    const { box, wood } = workshop(stuff);
    const [edge = '#2b2019', paper = '#efe7d6'] = colors;
    const thick = Math.min(w, h) * 0.055;
    return [
      box('picture', paper, [w - thick * 1.6, h - thick * 1.6, 0.01], [0, h / 2, 0], { round: 0.001 }),
      wood('frame', edge, [w, thick, d], [0, h - thick / 2, 0]), wood('frame', edge, [w, thick, d], [0, thick / 2, 0]),
      ...[-1, 1].map((side) => wood('frame', edge, [thick, h - thick * 1.9, d], [side * (w / 2 - thick / 2), h / 2, 0])),
    ];
  },
};

/** What has one name is one part: all planks of a wall, all legs of a table. Each keeps its own colour in it. */
function together(parent: Object3D): void {
  const groups = new Map<string, Mesh[]>();
  for (const node of parent.children) {
    const mesh = node as Mesh;
    if (!mesh.isMesh) {
      together(node);
    } else if (!mesh.userData.panel) {
      const key = `${mesh.name} ${(mesh.material as MeshPhysicalMaterial).map?.uuid ?? ''}`;
      groups.set(key, [...(groups.get(key) ?? []), mesh]);
    }
  }
  for (const all of groups.values()) {
    if (all.length < 2) {
      continue;
    }
    const shapes = all.map((mesh) => {
      mesh.updateMatrix();
      const one = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(mesh.matrix);
      const { r, g, b } = (mesh.material as MeshPhysicalMaterial).color;
      const count = one.attributes.position.count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        colors.set([r, g, b], i * 3);
      }
      Object.keys(one.attributes).filter((name) => !['position', 'normal', 'uv'].includes(name)).forEach((name) => one.deleteAttribute(name));
      if (!one.attributes.uv) {
        one.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
      }
      return one.setAttribute('color', new BufferAttribute(colors, 3));
    });
    const [first] = all;
    const material = first.material as MeshPhysicalMaterial;
    material.color.set('#ffffff');
    material.vertexColors = true;
    const mesh = new Mesh(mergeGeometries(shapes), material);
    Object.assign(mesh, { name: first.name, userData: first.userData });
    parent.add(mesh);
    all.forEach((one) => one.removeFromParent());
  }
}

/** One of them, standing where it was built. */
export function placeOf(name: string, look: Place, stuff: Stuff): Group {
  const made = new Group();
  made.add(...PLACES[name](look, stuff));
  together(made);
  return made;
}
