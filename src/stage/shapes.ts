// Simple things nobody has to look for: a ball, a block, a person, a key, a glass dome. Each is a few lines of numbers with
// round edges, because nothing in the world has sharp ones, and its parts have names like those of any other model.
import {
  BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, Group, LatheGeometry, Mesh, MeshPhysicalMaterial, PlaneGeometry, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export interface ShapeLook {
  name: string;
  /** In metres. What is round is as wide as it is deep. */
  wide: number;
  high: number;
  deep: number;
  /** How round its edges are, in metres. Nothing given: as they are on such a thing. */
  round: number | null;
  /** How thick a ring or a wall is, in metres. */
  thick: number | null;
  /** Written on a key, a coin, a block. */
  words: string;
  font: string;
  ink: string;
}

/** What it is made of and its colour, or something else for a part of it. */
type Stuff = (name?: string, color?: string) => MeshPhysicalMaterial;

/** An outline from the axis and back to it, its corners cut round: [far from the axis, up, how round]. */
function turned(corners: Array<[far: number, up: number, round?: number]>, fine = 96): LatheGeometry {
  const points: Vector2[] = [];
  corners.forEach(([far, up, round = 0], i) => {
    const here = new Vector2(far, up);
    const [before, after] = [corners[i - 1], corners[i + 1]];
    if (!round || !before || !after) {
      points.push(here);
      return;
    }
    const [back, on] = [new Vector2(before[0], before[1]).sub(here), new Vector2(after[0], after[1]).sub(here)];
    const much = Math.min(round, back.length() / 2, on.length() / 2);
    const [from, to] = [here.clone().addScaledVector(back.normalize(), much), here.clone().addScaledVector(on.normalize(), much)];
    for (let k = 0; k <= 8; k++) {
      const s = k / 8;
      points.push(new Vector2((1 - s) ** 2 * from.x + 2 * s * (1 - s) * here.x + s * s * to.x, (1 - s) ** 2 * from.y + 2 * s * (1 - s) * here.y + s * s * to.y));
    }
  });
  return new LatheGeometry(points, fine);
}

/** A body whose outline is a rectangle with round corners at every height: [half as wide, half as deep, up, how round]. */
function stacked(rows: Array<[wide: number, deep: number, up: number, round: number]>, fine = 24): BufferGeometry {
  const around = fine * 4;
  const places: number[] = [];
  for (const [wide, deep, up, round] of rows) {
    const r = Math.min(round, wide, deep);
    for (let i = 0; i < around; i++) {
      const corner = Math.floor(i / fine);
      const turn = ((corner + (i % fine) / (fine - 1)) * Math.PI) / 2;
      const [sx, sz] = [[1, 1], [-1, 1], [-1, -1], [1, -1]][corner];
      places.push(sx * (wide - r) + Math.cos(turn) * r, up, sz * (deep - r) + Math.sin(turn) * r);
    }
  }
  const index: number[] = [];
  for (let row = 0; row + 1 < rows.length; row++) {
    for (let i = 0; i < around; i++) {
      const [a, b] = [row * around + i, row * around + ((i + 1) % around)];
      index.push(a, a + around, b, b, a + around, b + around);
    }
  }
  const made = new BufferGeometry();
  made.setAttribute('position', new BufferAttribute(new Float32Array(places), 3));
  made.setIndex(index);
  made.computeVertexNormals();
  return made;
}

/** Words on a flat side: their own sheet, a hair above what they are printed on. */
async function printed({ words, font, ink }: ShapeLook, wide: number, high: number, stuff: Stuff): Promise<Mesh> {
  const canvas = document.createElement('canvas');
  const factor = 1024 / Math.max(wide, high);
  [canvas.width, canvas.height] = [Math.round(wide * factor), Math.round(high * factor)];
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D;
  const [, weight = '700', family = 'Inter'] = /^\s*(\d{3})?\s*(.+)$/.exec(font) ?? [];
  const sized = (size: number): string => `${weight} ${size}px "${family.replace(/"/g, '')}", sans-serif`;
  await document.fonts.load(sized(100), words);
  pen.font = sized(100);
  const rows = words.split('\n');
  const long = Math.max(...rows.map((row) => pen.measureText(row).width), 1);
  const size = Math.min((100 * canvas.width * 0.86) / long, (canvas.height * 0.74) / rows.length);
  Object.assign(pen, { font: sized(size), fillStyle: ink, textAlign: 'center', textBaseline: 'alphabetic' });
  rows.forEach((row, i) => pen.fillText(row, canvas.width / 2, canvas.height / 2 + (i - (rows.length - 1) / 2) * size * 1.08 + size * 0.36));
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  const material = stuff('satin', '#ffffff');
  Object.assign(material, { map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const sheet = new Mesh(new PlaneGeometry(wide, high), material);
  sheet.name = 'words';
  return sheet;
}

const SHAPES: Record<string, (look: ShapeLook, stuff: Stuff) => Promise<Mesh[]> | Mesh[]> = {
  ball: ({ wide, high, deep }, stuff) => {
    const ball = new Mesh(new SphereGeometry(0.5, 128, 80), stuff());
    ball.geometry.scale(wide, high, deep);
    return [ball];
  },
  box: async (look, stuff) => {
    const { wide, high, deep, round, words } = look;
    const edge = Math.min(round ?? Math.min(wide, high, deep) * 0.08, Math.min(wide, high, deep) / 2);
    const box = new Mesh(new RoundedBoxGeometry(wide, high, deep, 6, Math.max(0.001, edge)), stuff());
    if (!words) {
      return [box];
    }
    const sheet = await printed(look, wide * 0.9, high * 0.9, stuff);
    sheet.position.z = deep / 2 + 0.001;
    return [box, sheet];
  },
  can: ({ wide, high, round }, stuff) => {
    const [r, edge] = [wide / 2, round ?? Math.min(wide, high) * 0.06];
    return [new Mesh(turned([[0, 0], [r, 0, edge], [r, high, edge], [0, high]]), stuff())];
  },
  pill: ({ wide, high }, stuff) => [new Mesh(new CapsuleGeometry(wide / 2, Math.max(0.001, high - wide), 32, 96), stuff())],
  cone: ({ wide, high, round }, stuff) => {
    const edge = round ?? wide * 0.06;
    return [new Mesh(turned([[0, 0], [wide / 2, 0, edge], [0.004 * wide, high, edge], [0, high]]), stuff())];
  },
  plate: ({ wide, high, round }, stuff) => {
    const edge = round ?? high * 0.35;
    return [new Mesh(turned([[0, 0], [wide / 2, 0, edge], [wide / 2, high, edge], [0, high]], 160), stuff())];
  },
  coin: async (look, stuff) => {
    const { wide, high, deep, round, words } = look;
    const [r, rim] = [wide / 2, wide * 0.055];
    const edge = round ?? deep * 0.2;
    const coin = new Mesh(turned([[0, deep * 0.08], [r - rim, deep * 0.08, edge], [r - rim * 0.8, 0, edge], [r, 0, edge], [r, deep, edge], [r - rim * 0.8, deep, edge], [r - rim, deep * 0.92, edge], [0, deep * 0.92]], 160), stuff());
    coin.geometry.rotateX(Math.PI / 2);
    coin.geometry.translate(0, high / 2, -deep / 2);
    if (!words) {
      return [coin];
    }
    const sheet = await printed(look, wide * 0.62, high * 0.62, stuff);
    sheet.position.set(0, high / 2, deep * 0.42 + 0.001);
    return [coin, sheet];
  },
  ring: ({ wide, thick }, stuff) => {
    const r = (thick ?? wide * 0.14) / 2;
    return [new Mesh(new TorusGeometry(wide / 2 - r, r, 48, 160), stuff())];
  },
  pipe: ({ wide, high, thick, round }, stuff) => {
    const wall = thick ?? wide * 0.08;
    const edge = round ?? wall * 0.3;
    const [r, inner] = [wide / 2, wide / 2 - wall];
    return [new Mesh(turned([[inner, high / 2], [inner, 0, edge], [r, 0, edge], [r, high, edge], [inner, high, edge], [inner, high / 2]]), stuff())];
  },
  /** A bell of thin glass on a foot, for what is precious, kept apart or can't get out. */
  dome: ({ wide, high }, stuff) => {
    const [r, foot] = [wide / 2, high * 0.055];
    const [glass, wall, tall] = [r * 0.9, r * 0.022, high * 0.945];
    const outline = (off: number, turn: boolean): Vector2[] => {
      const bow = Array.from({ length: 33 }, (_, i) => (i / 32) * (Math.PI / 2)).map((angle) => new Vector2(Math.max(0.0001, (glass - off) * Math.cos(angle)), tall - glass * 0.96 + (glass * 0.96 - off) * Math.sin(angle)));
      // Up the wall in small steps, so that it breaks like glass and not like a fence.
      const wallUp = Array.from({ length: 24 }, (_, i) => new Vector2(glass - off, ((tall - glass * 0.96) * i) / 24));
      const all = [...wallUp, ...bow];
      return turn ? all.reverse() : all;
    };
    const thin = stuff('glass', '#ffffff');
    Object.assign(thin, { thickness: 0.012, dispersion: 0, roughness: 0, attenuationDistance: Infinity, specularIntensity: 1, envMapIntensity: 1.5 });
    const bell = new Mesh(new LatheGeometry([...outline(0, false), ...outline(wall, true)], 128), thin);
    bell.position.y = foot;
    const knob = new Mesh(new SphereGeometry(r * 0.085, 48, 32), stuff('gloss', '#e9edf5'));
    knob.position.y = foot + tall + r * 0.06;
    const stand = new Mesh(turned([[0, 0], [r, 0, foot * 0.3], [r, foot * 0.62, foot * 0.25], [r * 0.95, foot, foot * 0.2], [0, foot]], 128), stuff());
    return [Object.assign(bell, { name: 'glass' }), Object.assign(knob, { name: 'knob' }), Object.assign(stand, { name: 'foot' })];
  },
  /** One somebody: a head and a body, without a face, an age or a job. */
  person: ({ high, wide }, stuff) => {
    const [s, flat] = [high, wide / (high * 0.42)];
    const body = new Mesh(turned([[0, 0], [0.13 * s, 0, 0.04 * s], [0.155 * s, 0.34 * s, 0.1 * s], [0.208 * s, 0.6 * s, 0.1 * s], [0.06 * s, 0.685 * s, 0.05 * s], [0, 0.69 * s]]), stuff());
    body.scale.set(flat, 1, flat * 0.72);
    const head = new Mesh(new SphereGeometry(0.128 * s, 64, 48), stuff());
    head.position.y = 0.868 * s;
    return [Object.assign(body, { name: 'body' }), Object.assign(head, { name: 'head' })];
  },
  /** One key of a keyboard, as large as you like, with what is printed on it. */
  key: async (look, stuff) => {
    const { wide, high, deep, words } = look;
    const small = Math.min(wide, deep);
    const [w, d] = [wide / 2, deep / 2];
    const inset = small * 0.11;
    const r = small * 0.13;
    // It has a floor, so that a key that is cut in two is full inside.
    const rows: Array<[number, number, number, number]> = [[0.0005, 0.0005, 0, r], [w * 0.985, d * 0.985, 0, r], [w, d, high * 0.05, r]];
    for (let i = 1; i <= 8; i++) {
      const s = i / 8;
      rows.push([w - inset * s ** 1.15, d - inset * s ** 1.15, high * (0.05 + 0.83 * s), r]);
    }
    const [tw, td] = [w - inset, d - inset];
    for (let i = 1; i <= 8; i++) {
      const turn = (i / 8) * (Math.PI / 2);
      const e = small * 0.045;
      rows.push([tw - e * (1 - Math.cos(turn)), td - e * (1 - Math.cos(turn)), high * 0.88 + high * 0.12 * Math.sin(turn), r]);
    }
    // Its top is a shallow bowl, where the finger lies.
    for (let i = 1; i <= 14; i++) {
      const s = 1 - i / 14;
      rows.push([Math.max(0.0005, (tw - small * 0.045) * s), Math.max(0.0005, (td - small * 0.045) * s), high * (1 - 0.07 * (1 - s * s)), r * s]);
    }
    const cap = new Mesh(stacked(rows), stuff());
    if (!words) {
      return [Object.assign(cap, { name: 'cap' })];
    }
    const sheet = await printed(look, tw * 1.62, td * 1.62, stuff);
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.y = high * 0.985;
    return [Object.assign(cap, { name: 'cap' }), sheet];
  },
  /** Points to the right until you turn it. */
  arrow: ({ wide, high, deep, thick, round }, stuff) => {
    const shaft = thick ?? high * 0.36;
    const edge = round ?? Math.min(shaft, deep) * 0.25;
    const long = wide - high * 0.72;
    const body = new Mesh(new RoundedBoxGeometry(long + edge, shaft, deep, 6, edge), stuff());
    body.position.set(-wide / 2 + long / 2, high / 2, 0);
    // The head is a flat triangle with round corners, as thick as the shaft.
    const points: Array<[number, number]> = [[wide / 2, 0], [wide / 2 - high * 0.78, high / 2], [wide / 2 - high * 0.78, -high / 2]];
    const middle = [(points[0][0] + points[1][0] + points[2][0]) / 3, 0];
    const rows = [[0.94, -deep / 2], [1, -deep / 2 + edge * 0.6], [1, deep / 2 - edge * 0.6], [0.94, deep / 2], [0.0005, deep / 2]] as const;
    const fine = 10;
    const outline = points.flatMap((corner, i) => {
      const [before, after] = [points[(i + 2) % 3], points[(i + 1) % 3]];
      const toward = (other: [number, number]): [number, number] => {
        const far = Math.hypot(other[0] - corner[0], other[1] - corner[1]);
        return [corner[0] + ((other[0] - corner[0]) / far) * edge * 1.6, corner[1] + ((other[1] - corner[1]) / far) * edge * 1.6];
      };
      const [a, b] = [toward(before), toward(after)];
      return Array.from({ length: fine }, (_, k): [number, number] => {
        const s = k / (fine - 1);
        return [(1 - s) ** 2 * a[0] + 2 * s * (1 - s) * corner[0] + s * s * b[0], (1 - s) ** 2 * a[1] + 2 * s * (1 - s) * corner[1] + s * s * b[1]];
      });
    });
    const places: number[] = [];
    const index: number[] = [];
    [[0.0005, -deep / 2] as const, ...rows].forEach(([share, z], row) => {
      outline.forEach(([x, y], i) => {
        places.push(middle[0] + (x - middle[0]) * share, y * share + high / 2, z);
        if (row) {
          const [n, next] = [outline.length, (i + 1) % outline.length];
          const [p, q] = [(row - 1) * n + i, (row - 1) * n + next];
          index.push(p, q, p + n, q, q + n, p + n);
        }
      });
    });
    const head = new BufferGeometry();
    head.setAttribute('position', new BufferAttribute(new Float32Array(places), 3));
    head.setIndex(index);
    const sharp = head.toNonIndexed();
    sharp.computeVertexNormals();
    return [Object.assign(body, { name: 'shaft' }), Object.assign(new Mesh(sharp, stuff()), { name: 'head' })];
  },
  drop: ({ wide, high }, stuff) => {
    const r = wide / 2;
    const points = Array.from({ length: 65 }, (_, i) => {
      const t = (i / 64) * Math.PI;
      return new Vector2(Math.max(0, r * Math.sin(t) * (t > Math.PI / 2 ? Math.sin(t) ** 0.55 * (0.45 + 0.55 * Math.sin(t)) : 1)), (high * (1 - Math.cos(t))) / 2);
    });
    return [new Mesh(new LatheGeometry(points, 128), stuff())];
  },
};

/** Those that turn round their middle. The others stand, and turn round their foot. */
export const ROLLS = new Set(['ball', 'ring', 'coin', 'arrow']);

/** The shape as a model: its foot at 0, its parts by name. */
export async function shapeOf(look: ShapeLook, stuff: Stuff): Promise<Group> {
  const made = new Group();
  const meshes = await SHAPES[look.name](look, stuff);
  for (const mesh of meshes) {
    mesh.name ||= look.name;
    made.add(mesh);
  }
  return made;
}
