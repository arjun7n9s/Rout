// The studio: things in three dimensions, filmed the way a camera does it. For every frame it takes many pictures, each with
// the lens, the lamps and the moment a little elsewhere, and adds them up. That gives soft shadows, focus that falls off,
// blur in what moves and clean edges, all of them the real thing. While a film plays there is time for a few pictures; when
// it stands still, or is written, for all of them.
// kit.stage() in the film's kit says what is in the studio and where it is at a moment. This only draws it.
import {
  AddEquation, AdditiveBlending, AmbientLight, BackSide, Box3, BoxGeometry, BufferAttribute, CircleGeometry, Color, CustomBlending, DataTexture, DirectionalLight, DoubleSide, Euler,
  ExtrudeGeometry, FloatType, FrontSide, GLSL3, Group, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, NearestFilter, NoBlending, NormalBlending, NoToneMapping, type Object3D, OneFactor, OrthographicCamera, PCFShadowMap, PerspectiveCamera, Plane,
  PlaneGeometry, PMREMGenerator, RawShaderMaterial, Scene, Shape, ShapeGeometry, SpotLight, SRGBColorSpace, Texture, TextureLoader, Vector2, Vector3,
  WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type Piece, solid, trace } from './outline';

/** Where something is, how it stands and how big it is. Metres and degrees. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
  /** How bright its pictures shine: 0 is a screen that is off. */
  glow: number;
}

/** Parts that move as one, round a hinge: a place in the box round them, from -0.5 to 0.5 each way. */
export interface Moved {
  names: string[];
  hinge: [number, number, number];
  pose: Pose;
}

export interface ThingNow {
  pose: Pose;
  parts: Moved[];
  /** The picture on a part: its file, and where in it we are when it's a film. */
  screens: Array<{ part: string; src: string; time: number }>;
  /** How far its parts are pulled from each other: at 1 the outermost have gone half the size of the thing. */
  apart: number;
  hidden: boolean;
}

export interface ThingSpec {
  /** A GLB with named parts, a picture that floats like a pane of glass, or something flat made solid: a logo, words. */
  kind: 'model' | 'card' | 'solid';
  src: string;
  words: string;
  /** For words, as CSS says it: 900 Anton. */
  font: string;
  /** A model: its longest side in metres. A card, a logo, words: how wide they are. */
  size: number;
  /** A card's corners, as a share of its width, how thick it is in metres, and how much the room is mirrored in it. */
  round: number;
  thick: number;
  gloss: number;
  /** Something solid: how deep it is and how big its bevel, both as a share of its height. */
  deep: number;
  bevel: number;
  /** What it's made of, and its colour. Without one a logo keeps its own. */
  stuff: string;
  color: string;
  /** Along which line its parts come apart: x, y or z, or nothing for every direction. */
  axis: string;
  /** How a model is turned before it is put down, in degrees: something that lies can stand this way. */
  set: [number, number, number];
  /** A card that lies on the ground, its picture up. */
  flat: boolean;
  /** A card that shows only a part of its picture: x, y, width, height in percent of it. */
  part?: [number, number, number, number] | null;
  /** Parts of its picture that can come out of it, by name, in percent of the picture too. */
  cuts?: Record<string, [number, number, number, number]> | null;
}

/** Everything the studio needs to know about one moment. */
export interface Moment {
  camera: { x: number; y: number; z: number; tx: number; ty: number; tz: number; lens: number; roll: number; focus: number; blur: number };
  light: { key: number; rim: number; fill: number; wall: number; warm: number; turn: number; exposure: number; contrast: number; bloom: number; grain: number; edge: number };
  things: ThingNow[];
}

export interface Studio {
  things: ThingSpec[];
  /** Every picture that is on a part at some time, by the thing. */
  pictures: Array<{ thing: number; part: string; src: string }>;
  look: string;
  /** 'matte', 'gloss' or 'none'. */
  floor: string;
  /** A colour, or null for see-through. */
  back: string | null;
  /** The colour of the light on the wall. Without one it is that of the screens. */
  tone?: string | null;
  at: (time: number) => Moment;
}

interface Rig {
  /** The room that is mirrored in things: soft boxes and strips. Direction, size, colour, power. */
  room: Array<{ at: [number, number, number]; size: [number, number]; color: string; power: number }>;
  walls: [string, number];
  key: { at: [number, number, number]; color: string; power: number; soft: number };
  rim: { at: [number, number, number]; color: string; power: number };
  sky: { top: string; low: string; power: number };
  /** How dark a shadow on the ground gets, and how much of the lamp's light the ground shows. */
  shade: number;
  pool: number;
}

const RIGS: Record<string, Rig> = {
  // A white room, big soft boxes: everything can be read. Two black sheets give glass and metal their edges.
  soft: {
    room: [{ at: [0, 6, 0], size: [9, 9], color: '#ffffff', power: 2.6 }, { at: [-7, 2.5, 3], size: [5, 5], color: '#fff6ea', power: 3.6 }, { at: [7, 2, 1], size: [3, 5], color: '#eaf2ff', power: 2.2 }, { at: [-8, 2.5, -4.5], size: [2.6, 9], color: '#000000', power: 1 }, { at: [8, 2.5, 6], size: [2.2, 9], color: '#000000', power: 1 }],
    walls: ['#c9ced6', 0.55],
    key: { at: [-4.5, 7, 5], color: '#fff6ea', power: 1.95, soft: 2.6 },
    rim: { at: [5, 4, -6], color: '#e8f0ff', power: 0.6 },
    sky: { top: '#ffffff', low: '#d5dbe4', power: 1 },
    shade: 0.72,
    pool: 0,
  },
  // A dark room, strips of light along the edges, and low in front something pale that the faces of things mirror: for metal,
  // glass and screens.
  dark: {
    room: [{ at: [-6, 3, -2], size: [1.1, 7], color: '#ffffff', power: 16 }, { at: [6, 3, -2.5], size: [0.8, 7], color: '#dfe9ff', power: 13 }, { at: [0, 7, 1], size: [7, 1.6], color: '#ffffff', power: 7 }, { at: [0, 3.4, 9], size: [10, 5], color: '#dfe6f5', power: 0.2 }, { at: [0, -0.7, 9], size: [15, 4.6], color: '#c4d2ee', power: 0.34 }],
    walls: ['#06070a', 1],
    key: { at: [-3, 7, 3.5], color: '#ffffff', power: 1.5, soft: 1.6 },
    rim: { at: [4.5, 3.5, -6], color: '#d6e4ff', power: 2.6 },
    sky: { top: '#8ea2c4', low: '#0a0c10', power: 0.42 },
    shade: 1,
    pool: 0.05,
  },
  // One warm lamp from the left, a cold edge from behind: a story.
  lamp: {
    room: [{ at: [-5, 3, 3], size: [2.4, 2.4], color: '#ffb468', power: 14 }, { at: [6, 3, -4], size: [1, 6], color: '#6f9dff', power: 9 }],
    walls: ['#0d0a09', 1],
    key: { at: [-5, 4.5, 3.5], color: '#ffb873', power: 3, soft: 0.8 },
    rim: { at: [5.5, 3.5, -5], color: '#7aa4ff', power: 2.4 },
    sky: { top: '#3b4a6b', low: '#0b0807', power: 0.35 },
    shade: 1,
    pool: 0.09,
  },
  // Outside, a low sun: hard shadows.
  sun: {
    room: [{ at: [-6, 4, 3], size: [1.2, 1.2], color: '#ffe2b8', power: 60 }],
    walls: ['#8fb4e3', 0.8],
    key: { at: [-6, 4.6, 3.6], color: '#ffe6c2', power: 2.9, soft: 0.1 },
    rim: { at: [5, 3, -5], color: '#bfd6ff', power: 0.3 },
    sky: { top: '#a9c8f2', low: '#c9b79d', power: 0.8 },
    shade: 0.85,
    pool: 0,
  },
  // Two coloured tubes in the dark.
  neon: {
    room: [{ at: [-5.5, 2.5, 0.5], size: [0.7, 7], color: '#ff2f7d', power: 30 }, { at: [5.5, 2.5, -0.5], size: [0.7, 7], color: '#22c7ff', power: 30 }, { at: [0, 7, 0], size: [3, 3], color: '#8d7bff', power: 1.6 }, { at: [0, -0.7, 9], size: [15, 4.6], color: '#8a78d8', power: 0.1 }],
    walls: ['#07060c', 1],
    key: { at: [-5, 4, 3], color: '#ff4d93', power: 2.1, soft: 1.1 },
    rim: { at: [5, 3.5, -3], color: '#3bd0ff', power: 3 },
    sky: { top: '#3a2f6b', low: '#0a0812', power: 0.45 },
    shade: 1,
    pool: 0.08,
  },
};

const radians = (degrees: number): number => (degrees * Math.PI) / 180;
/** Numbers that fill a square evenly however many are taken, always the same ones. */
const spread = (index: number, base: number): number => {
  let [value, share, i] = [0, 1 / base, index + 1];
  while (i > 0) {
    value += share * (i % base);
    i = Math.floor(i / base);
    share /= base;
  }
  return value;
};
const disk = (a: number, b: number): [number, number] => [Math.sqrt(a) * Math.cos(2 * Math.PI * b), Math.sqrt(a) * Math.sin(2 * Math.PI * b)];
const url = (src: string): string => new URL(src, document.baseURI).toString();

let renderer: WebGLRenderer | null = null;
const textures = new Map<string, Promise<Texture>>();
const rooms = new Map<string, Texture>();

function machine(): WebGLRenderer {
  if (!renderer) {
    renderer = new WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.toneMapping = NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.setClearColor(0x000000, 0);
    // Glass with nothing behind it stays empty. three.js would put white there, and asks this just before it does.
    const own = renderer;
    own.getClearAlpha = () => {
      own.setClearColor(0x000000, 0);
      return 1;
    };
    renderer.autoClear = false;
  }
  return renderer;
}

function pictureOf(src: string): Promise<Texture> {
  let made = textures.get(src);
  if (!made) {
    made = new TextureLoader().loadAsync(url(src)).catch(() => {
      throw new Error(`${src} can't be opened as a picture.`);
    }).then((texture) => {
      texture.colorSpace = SRGBColorSpace;
      texture.minFilter = LinearMipmapLinearFilter;
      texture.magFilter = LinearFilter;
      texture.anisotropy = 16;
      return texture;
    });
    textures.set(src, made);
  }
  return made;
}

const MOVING = /\.(mp4|webm|mov|m4v)(\?|$)/i;
/** A film on a screen. It shows the moment it was asked for as soon as it has found it. */
interface Reel {
  video: HTMLVideoElement;
  pen: CanvasRenderingContext2D;
  texture: Texture;
  at: number;
}

async function reelOf(src: string): Promise<Reel> {
  const video = document.createElement('video');
  Object.assign(video, { crossOrigin: 'anonymous', muted: true, playsInline: true, preload: 'auto', src: url(src) });
  await new Promise<void>((done, fail) => {
    video.addEventListener('loadeddata', () => done(), { once: true });
    video.addEventListener('error', () => fail(new Error(`${src} can't be played.`)), { once: true });
  });
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: video.videoWidth, height: video.videoHeight });
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D;
  pen.drawImage(video, 0, 0);
  const texture = new Texture(canvas);
  Object.assign(texture, { colorSpace: SRGBColorSpace, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 16, needsUpdate: true });
  return { video, pen, texture, at: -1 };
}

function wind(reel: Reel, time: number): Promise<boolean> {
  const wanted = Math.min(Math.max(0, time), Math.max(0, reel.video.duration - 0.03));
  if (Math.abs(reel.at - wanted) < 0.004) {
    return Promise.resolve(false);
  }
  reel.at = wanted;
  return new Promise((done) => {
    reel.video.addEventListener('seeked', () => {
      reel.pen.drawImage(reel.video, 0, 0);
      reel.texture.needsUpdate = true;
      tints.delete(reel.texture);
      done(true);
    }, { once: true });
    reel.video.currentTime = wanted + 0.004;
  });
}

/** A lamp behind cloth: bright in the middle, soft at its edges. */
let cloth: Texture | null = null;
function softly(): Texture {
  if (!cloth) {
    const size = 64;
    const cover = new Uint8Array(size * size * 4).fill(255);
    const edge = (i: number): number => Math.min(1, Math.min(i + 0.5, size - i - 0.5) / (size * 0.22));
    for (let i = 0; i < size * size; i++) {
      const much = edge(i % size) * edge(Math.floor(i / size));
      cover[i * 4 + 3] = Math.round(255 * much * much * (3 - 2 * much));
    }
    cloth = new DataTexture(cover, size, size);
    cloth.magFilter = LinearFilter;
    cloth.needsUpdate = true;
  }
  return cloth;
}

/** The room things are mirrored in. */
function roomOf(look: string): Texture {
  let made = rooms.get(look);
  if (!made) {
    const rig = RIGS[look];
    const room = new Scene();
    room.add(new Mesh(new BoxGeometry(24, 16, 24), new MeshBasicMaterial({ color: new Color(rig.walls[0]).multiplyScalar(rig.walls[1]), side: BackSide })));
    for (const { at, size, color, power } of rig.room) {
      const box = new Mesh(new PlaneGeometry(...size), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power), side: DoubleSide, map: softly(), transparent: true, blending: power > 1 || color === '#000000' ? NormalBlending : AdditiveBlending, depthWrite: false }));
      box.position.set(...at);
      box.lookAt(0, 0.8, 0);
      room.add(box);
    }
    const maker = new PMREMGenerator(machine());
    made = maker.fromScene(room, 0.012).texture;
    maker.dispose();
    rooms.set(look, made);
  }
  return made;
}

/** Things take from the room what they mirror. The light that comes from everywhere is a lamp of its own, with shadows. */
function lit<T extends MeshStandardMaterial>(material: T): T {
  // Both sides are drawn, except of glass: its back would be seen through its front.
  const clear = ((material as unknown as MeshPhysicalMaterial).transmission ?? 0) > 0;
  material.side = clear ? FrontSide : DoubleSide;
  material.shadowSide = DoubleSide;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\niblIrradiance *= .1;');
  };
  return material;
}

/** What things can be made of. */
function stuffOf(name: string, color: string): MeshPhysicalMaterial {
  const kinds: Record<string, [string, ConstructorParameters<typeof MeshPhysicalMaterial>[0]]> = {
    matte: ['#e9e9ec', { roughness: 0.85 }],
    satin: ['#e9e9ec', { roughness: 0.42 }],
    gloss: ['#e9e9ec', { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 }],
    chrome: ['#f4f6fa', { roughness: 0.07, metalness: 1 }],
    steel: ['#b9bfc9', { roughness: 0.34, metalness: 1 }],
    gold: ['#ffc65c', { roughness: 0.17, metalness: 1 }],
    copper: ['#f29a72', { roughness: 0.22, metalness: 1 }],
    glass: ['#ffffff', { roughness: 0.02, transmission: 1, ior: 1.5, thickness: 0.5, attenuationColor: '#b9d6ff', attenuationDistance: 1.1, dispersion: 3 }],
    frost: ['#ffffff', { roughness: 0.32, transmission: 1, ior: 1.4, thickness: 0.4, attenuationColor: '#d6e6ff', attenuationDistance: 1.6 }],
    glow: ['#ffffff', { roughness: 0.6 }],
  };
  const [own, how] = kinds[name] ?? kinds.satin;
  const made = new MeshPhysicalMaterial({ ...how, color: name === 'glow' ? '#000000' : color || own });
  if (name === 'glow') {
    made.emissive.set(color || own);
    made.userData.glows = 1.8;
  }
  return made;
}

/** A flat side that shines: where it is on its part, for the light it throws. */
interface Panel {
  middle: Vector3;
  right: Vector3;
  up: Vector3;
  front: Vector3;
  /** Its colour, when it has no picture. */
  tint?: Color;
}

interface Part {
  node: Object3D;
  /** How it stands by itself, and what it stands in, there and back. */
  rest: Matrix4;
  home: Matrix4;
  back: Matrix4;
  /** The room it takes up in the thing. */
  box: Box3;
  /** Where it goes when the thing comes apart. */
  way: Vector3;
}

interface Thing {
  holder: Group;
  /** Parts by name, with how they stand when nobody moves them. */
  parts: Map<string, Part>;
  faces: Map<string, Mesh>;
  /** How big it is and where its middle is, from its foot, when nobody moves it. */
  size: Vector3;
  centre: Vector3;
  /** What stands on the ground turns round its foot, a card round its middle. This is how high that is. */
  lift: number;
}

const loaded = async (src: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = url(src);
  await image.decode();
  return image;
};

/** Draws words or a logo once, large, and says how much of every pixel is covered. */
async function inkOf(spec: ThingSpec): Promise<{ ink: Float32Array; width: number; height: number }> {
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (!pen) {
    throw new Error('No canvas');
  }
  if (spec.words) {
    const [, weight, family] = /^\s*(\d{3}|bold|normal)?\s*(.+)$/.exec(spec.font) ?? [];
    const font = (size: number): string => `${weight ?? '800'} ${size}px ${/[,"']/.test(family) ? family : `"${family}"`}, sans-serif`;
    await document.fonts.load(font(100), spec.words);
    pen.font = font(100);
    const rows = spec.words.split('\n');
    const wide = Math.max(...rows.map((row) => pen.measureText(row).width), 1);
    const size = Math.min(720, (100 * 3900) / wide, 3000 / rows.length);
    canvas.width = Math.ceil((wide * size) / 100 + size * 0.6);
    canvas.height = Math.ceil(size * (0.5 + rows.length * 1.1));
    Object.assign(pen, { font: font(size), textAlign: 'center', textBaseline: 'alphabetic', fillStyle: '#000' });
    rows.forEach((row, i) => pen.fillText(row, canvas.width / 2, size * (1.05 + i * 1.02)));
  } else {
    const image = await loaded(spec.src);
    const [w, h] = [image.naturalWidth || 1000, image.naturalHeight || 1000];
    const factor = 2000 / Math.max(w, h);
    canvas.width = Math.ceil(w * factor) + 8;
    canvas.height = Math.ceil(h * factor) + 8;
    pen.drawImage(image, 4, 4, canvas.width - 8, canvas.height - 8);
  }
  const { width, height } = canvas;
  const { data } = pen.getImageData(0, 0, width, height);
  const ink = new Float32Array(width * height);
  let clear = false;
  for (let i = 0; i < ink.length; i++) {
    ink[i] = data[i * 4 + 3] / 255;
    clear ||= ink[i] < 0.02 && i % width > 4 && i % width < width - 5 && i > width * 5 && i < width * (height - 5);
  }
  if (!clear) {
    // A logo on a plain ground: what has another colour than the corner is the logo.
    const corner = (6 * width + 6) * 4;
    const off = (i: number): number => Math.hypot(data[i * 4] - data[corner], data[i * 4 + 1] - data[corner + 1], data[i * 4 + 2] - data[corner + 2]) * ink[i];
    const most = ink.reduce((high, _, i) => Math.max(high, off(i)), 1);
    ink.forEach((_, i) => (ink[i] = Math.min(1, (off(i) / most) * 1.6)));
  }
  return { ink, width, height };
}

/** The dot of an i belongs to its stem: what stands above each other is one letter. */
function letters(pieces: Piece[]): Piece[][] {
  const reach = (piece: Piece): [number, number] => [Math.min(...piece.outside.map(([x]) => x)), Math.max(...piece.outside.map(([x]) => x))];
  const made: Array<{ from: number; to: number; pieces: Piece[] }> = [];
  for (const piece of pieces) {
    const [from, to] = reach(piece);
    const under = made.find((one) => Math.min(to, one.to) - Math.max(from, one.from) > 0.6 * Math.min(to - from, one.to - one.from));
    if (under) {
      Object.assign(under, { from: Math.min(from, under.from), to: Math.max(to, under.to) });
      under.pieces.push(piece);
    } else {
      made.push({ from, to, pieces: [piece] });
    }
  }
  return made.sort((a, b) => a.from - b.from).map((one) => one.pieces);
}

/** A rectangle with round corners, its middle at 0. */
function rounded(width: number, height: number, round: number): Shape {
  const outline = new Shape();
  const [w, h] = [width / 2, height / 2];
  outline.moveTo(-w + round, -h);
  outline.lineTo(w - round, -h);
  outline.absarc(w - round, -h + round, round, -Math.PI / 2, 0, false);
  outline.lineTo(w, h - round);
  outline.absarc(w - round, h - round, round, 0, Math.PI / 2, false);
  outline.lineTo(-w + round, h);
  outline.absarc(-w + round, h - round, round, Math.PI / 2, Math.PI, false);
  outline.lineTo(-w, -h + round);
  outline.absarc(-w + round, -h + round, round, Math.PI, Math.PI * 1.5, false);
  return outline;
}

async function build(spec: ThingSpec, pictureFor: (part: string, src: string) => Texture): Promise<Thing> {
  const holder = new Group();
  const parts: Thing['parts'] = new Map();
  const faces: Thing['faces'] = new Map();
  const part = (name: string, node: Object3D): void => {
    node.updateMatrix();
    node.updateWorldMatrix(true, true);
    const box = new Box3().setFromObject(node);
    const home = (node.parent as Object3D).matrixWorld.clone();
    parts.set(name, { node, rest: node.matrix.clone(), home, back: home.clone().invert(), box, way: box.getCenter(new Vector3()) });
    node.matrixAutoUpdate = false;
  };
  const done = (lift = 0): Thing => {
    holder.updateMatrixWorld(true);
    const box = new Box3().setFromObject(holder);
    const [size, centre] = [box.getSize(new Vector3()), box.getCenter(new Vector3())];
    // A part of a part goes along with it and has no way of its own.
    const [own, others] = [[...parts.values()], new Set([...parts.values()].map(({ node }) => node))];
    const inside = (node: Object3D | null): boolean => Boolean(node && (others.has(node) || inside(node.parent)));
    own.forEach(({ way, node }) => {
      way.sub(centre);
      if (inside(node.parent)) {
        way.setScalar(0);
      }
      if (spec.axis) {
        way.set(spec.axis === 'x' ? way.x : 0, spec.axis === 'y' ? way.y : 0, spec.axis === 'z' ? way.z : 0);
      }
    });
    if (spec.kind === 'card') {
      // What comes out of a screen comes towards you, one in front of the other.
      own.forEach(({ way }, i) => way.set(way.x * 0.35, way.y * 0.35, size.x * (0.2 + 0.14 * i)));
    }
    const most = Math.max(1e-6, ...own.map(({ way }) => way.length()));
    own.forEach(({ way }) => way.multiplyScalar(Math.max(size.x, size.y, size.z) / 2 / most));
    // The lowest part stays where it is, so nothing goes through the ground.
    const lowest = spec.kind === 'card' ? 0 : Math.min(0, ...own.map(({ way }) => way.y));
    own.forEach(({ way, node }) => (way.y -= inside(node.parent) ? 0 : lowest));
    return { holder, parts, faces, size, centre, lift };
  };
  if (spec.kind === 'card') {
    const texture = pictureFor('card', spec.src);
    const image = texture.image as { width: number; height: number };
    const whole = (spec.part ?? [0, 0, 100, 100]).map((value) => value / 100);
    const width = spec.size;
    const height = (spec.size * image.height * whole[3]) / (image.width * whole[2]);
    const edge = (): MeshStandardMaterial => lit(new MeshStandardMaterial({ color: '#8d949e', roughness: 0.3, metalness: 0.9 }));
    /** A pane with a part of the picture on its front, exactly from edge to edge. Its front is at 0. */
    const pane = ([across, down, wide, high]: number[], w: number, h: number, thick: number): Mesh => {
      const round = Math.min(spec.round * spec.size, h / 2, w / 2);
      const body = new ExtrudeGeometry(rounded(w, h, round), { depth: thick, bevelEnabled: false, curveSegments: 24 });
      const [place, uv] = [body.attributes.position, body.attributes.uv];
      for (let i = 0; i < place.count; i++) {
        uv.setXY(i, across + (place.getX(i) / w + 0.5) * wide, 1 - down - high + (place.getY(i) / h + 0.5) * high);
      }
      body.translate(0, 0, -thick);
      const mesh = new Mesh(body, [screenOf(texture, spec.gloss), edge()]);
      mesh.castShadow = true;
      mesh.userData.panel = { middle: new Vector3(), right: new Vector3(w, 0, 0), up: new Vector3(0, h, 0), front: new Vector3(0, 0, 1) } satisfies Panel;
      return mesh;
    };
    const sheet = new Group();
    const mesh = pane(whole, width, height, spec.thick);
    sheet.add(mesh);
    if (spec.flat) {
      sheet.rotation.x = -Math.PI / 2;
      sheet.position.y = spec.thick;
    }
    holder.add(sheet);
    faces.set('card', mesh);
    for (const [name, cut] of Object.entries(spec.cuts ?? {})) {
      const [x, y, w, h] = cut.map((value) => value / 100);
      const [wide, high] = [(width * w) / whole[2], (height * h) / whole[3]];
      const [left, up] = [((x + w / 2 - whole[0]) / whole[2] - 0.5) * width, (0.5 - (y + h / 2 - whole[1]) / whole[3]) * height];
      // Where it was it leaves a dark place behind.
      const gone = new Mesh(new ShapeGeometry(rounded(wide, high, Math.min(spec.round * spec.size, high / 2, wide / 2))), new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.62 }));
      gone.position.set(left, up, 0.0012);
      const piece = pane([x, y, w, h], wide, high, Math.max(spec.thick, 0.014));
      piece.position.set(left, up, 0.0036);
      // The screen it came out of lights the room for both.
      piece.userData.cut = true;
      sheet.add(gone, piece);
      holder.updateMatrixWorld(true);
      part(name, piece);
      faces.set(name, piece);
    }
    return done(spec.flat ? 0 : height / 2);
  }
  if (spec.kind === 'solid') {
    const { ink, width, height } = await inkOf(spec);
    const pieces = trace(ink, width, height);
    if (!pieces.length) {
      throw new Error(`There is nothing to make solid in ${spec.src || `"${spec.words}"`}.`);
    }
    const points = pieces.flatMap(({ outside }) => outside);
    const [left, right] = [Math.min(...points.map(([x]) => x)), Math.max(...points.map(([x]) => x))];
    const [low, high] = [Math.min(...points.map(([, y]) => y)), Math.max(...points.map(([, y]) => y))];
    const factor = spec.size / (right - left);
    const stand = new Group();
    stand.scale.setScalar(factor);
    stand.position.set((-(left + right) / 2) * factor, -low * factor, 0);
    holder.add(stand);
    const side = lit(stuffOf(spec.stuff, spec.color));
    // A logo without a colour of its own choice keeps the ones it was drawn in.
    const front = spec.src && !spec.color && !['chrome', 'steel', 'gold', 'copper', 'glass', 'frost'].includes(spec.stuff) ? lit(stuffOf(spec.stuff, '#ffffff')) : side;
    if (front !== side) {
      const texture = await pictureOf(spec.src);
      const own = [front.emissive, front.userData.glows ? 'emissiveMap' : 'map'] as const;
      front[own[1]] = texture;
      side.color.set('#2a2c31');
      side.emissive.set(0);
    }
    (spec.words ? letters(pieces) : pieces.map((piece) => [piece])).forEach((group, i) => {
      const letter = new Group();
      for (const piece of group) {
        const mesh = new Mesh(solid(piece, spec.deep * (high - low), spec.bevel * (high - low), width, height), [front, side]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        letter.add(mesh);
        faces.set(`${i + 1}${faces.has(`${i + 1}`) ? `+${faces.size}` : ''}`, mesh);
      }
      stand.add(letter);
      holder.updateMatrixWorld(true);
      part(String(i + 1), letter);
    });
    if (spec.stuff === 'glow') {
      // About half of the box round letters is letters.
      const panel: Panel = { middle: new Vector3((left + right) / 2, (low + high) / 2, 0), right: new Vector3(right - left, 0, 0), up: new Vector3(0, (high - low) / 2, 0), front: new Vector3(0, 0, 1), tint: new Color(spec.color || '#ffffff') };
      ([...faces.values()][0] as Mesh).userData.panel = panel;
    }
    return done();
  }
  const { scene } = await new GLTFLoader().loadAsync(url(spec.src));
  // It stands on the ground, in the middle, as big as it was asked for.
  const [sx, sy, sz] = spec.set.map(radians);
  scene.rotation.set(sx, sy, sz, 'YXZ');
  scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(scene);
  const [size, middle] = [box.getSize(new Vector3()), box.getCenter(new Vector3())];
  const factor = spec.size / Math.max(size.x, size.y, size.z, 1e-6);
  const stand = new Group();
  stand.scale.setScalar(factor);
  scene.position.set(-middle.x, -box.min.y, -middle.z);
  stand.add(scene);
  holder.add(stand);
  holder.updateMatrixWorld(true);
  scene.traverse((node) => {
    const mesh = node as Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      [mesh.material].flat().forEach((material) => lit(material as MeshStandardMaterial));
    }
    if (node.name && node !== scene && !parts.has(node.name)) {
      part(node.name, node);
      if (mesh.isMesh) {
        faces.set(node.name, mesh);
      }
    }
  });
  return done();
}

/** A picture that shines by itself like a screen, with a little of the room in its glass. */
function screenOf(texture: Texture, gloss: number): MeshPhysicalMaterial {
  return lit(new MeshPhysicalMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: texture, roughness: 0.6, specularIntensity: 0.25, clearcoat: gloss, clearcoatRoughness: 0.09 }));
}

/** The colour a picture throws into the room. */
const tints = new Map<Texture, Color>();
function tintOf(texture: Texture): Color {
  let tint = tints.get(texture);
  if (!tint) {
    const dot = document.createElement('canvas');
    dot.width = dot.height = 8;
    const pen = dot.getContext('2d', { willReadFrequently: true });
    pen?.drawImage(texture.image as CanvasImageSource, 0, 0, 8, 8);
    const data = pen?.getImageData(0, 0, 8, 8).data ?? new Uint8ClampedArray(256);
    tint = new Color(0, 0, 0);
    for (let i = 0; i < 64; i++) {
      tint.add(new Color().setRGB(data[i * 4] / 255, data[i * 4 + 1] / 255, data[i * 4 + 2] / 255, SRGBColorSpace));
    }
    tint.multiplyScalar(1 / 64);
    tints.set(texture, tint);
  }
  return tint;
}

/** Lays a picture over the biggest flat side of a part: a screen, a label, a page. */
function dress(mesh: Mesh, texture: Texture, gloss: number): void {
  const known = mesh.userData as { dressed?: Texture; plain?: boolean; panel?: Panel };
  if (known.dressed === texture) {
    return;
  }
  known.dressed = texture;
  const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  const place = geometry.attributes.position;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const sides: Array<{ normal: Vector3; area: number }> = [];
  const sideOf = new Int32Array(place.count / 3);
  for (let i = 0; i < place.count; i += 3) {
    a.fromBufferAttribute(place, i);
    b.fromBufferAttribute(place, i + 1).sub(a);
    c.fromBufferAttribute(place, i + 2).sub(a);
    const normal = b.cross(c);
    const area = normal.length() / 2;
    normal.normalize();
    let side = sides.findIndex((one) => one.normal.dot(normal) > 0.999);
    if (side < 0) {
      side = sides.push({ normal: normal.clone(), area: 0 }) - 1;
    }
    sides[side].area += area;
    sideOf[i / 3] = side;
  }
  // Of the two big sides of a panel, the one that looks to the front or up is the one with the picture.
  const biggest = Math.max(...sides.map((one) => one.area));
  const seen = ({ normal }: { normal: Vector3 }): number => normal.z + normal.y * 0.6;
  const front = sides.reduce((best, one, i) => (one.area > biggest * 0.8 && seen(one) > seen(sides[best]) ? i : best), sides.findIndex((one) => one.area === biggest));
  const { normal } = sides[front];
  const right = Math.abs(normal.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0).cross(normal).normalize();
  const up = normal.clone().cross(right);
  const uv = new Float32Array(place.count * 2);
  const [low, high] = [new Vector3(Infinity, Infinity, -Infinity), new Vector3(-Infinity, -Infinity, -Infinity)];
  for (let i = 0; i < place.count; i++) {
    a.fromBufferAttribute(place, i);
    uv[i * 2] = a.dot(right);
    uv[i * 2 + 1] = a.dot(up);
    if (sideOf[Math.floor(i / 3)] === front) {
      low.set(Math.min(low.x, uv[i * 2]), Math.min(low.y, uv[i * 2 + 1]), Math.max(low.z, a.dot(normal)));
      high.set(Math.max(high.x, uv[i * 2]), Math.max(high.y, uv[i * 2 + 1]), low.z);
    }
  }
  // The picture fills the side and loses its edges rather than its shape.
  const image = texture.image as { width: number; height: number };
  const [wide, tall] = [high.x - low.x, high.y - low.y];
  const fit = image.width / image.height / (wide / tall);
  const [fx, fy] = fit > 1 ? [1 / fit, 1] : [1, fit];
  geometry.clearGroups();
  const order: number[] = [];
  for (const wanted of [true, false]) {
    for (let i = 0; i < sideOf.length; i++) {
      if ((sideOf[i] === front) === wanted) {
        order.push(i * 3, i * 3 + 1, i * 3 + 2);
      }
    }
  }
  const shining = sideOf.reduce((count, side) => count + (side === front ? 3 : 0), 0);
  geometry.setIndex(order);
  geometry.addGroup(0, shining, 0);
  geometry.addGroup(shining, order.length - shining, 1);
  for (let i = 0; i < place.count; i++) {
    uv[i * 2] = 0.5 + ((uv[i * 2] - low.x) / wide - 0.5) * fx;
    uv[i * 2 + 1] = 0.5 + ((uv[i * 2 + 1] - low.y) / tall - 0.5) * fy;
  }
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  const old = [mesh.material].flat()[known.plain ? 1 : 0] as MeshStandardMaterial;
  known.plain = true;
  known.panel = {
    middle: right.clone().multiplyScalar((low.x + high.x) / 2).addScaledVector(up, (low.y + high.y) / 2).addScaledVector(normal, low.z),
    right: right.clone().multiplyScalar(wide),
    up: up.clone().multiplyScalar(tall),
    front: normal.clone(),
  };
  mesh.geometry = geometry;
  mesh.material = [screenOf(texture, gloss), old];
}

const FULL = `in vec3 position; out vec2 v; void main() { v = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
/** Adds one of the pictures to the sum. */
const ADD = `precision highp float; in vec2 v; out vec4 result; uniform sampler2D one; uniform float share; void main() { result = min(texture(one, v), vec4(40.)) * share; }`;
/** What is so bright that it shines over its edges. */
const BRIGHT = `precision highp float; in vec2 v; out vec4 result; uniform sampler2D sum; void main() { vec3 c = texture(sum, v).rgb; result = vec4(min(c * smoothstep(.55, 1.5, max(c.r, max(c.g, c.b))), vec3(12.)), 1.); }`;
/** From light to a picture: the back, the lens, film. Colours of screens and brands stay what they are, only the brightest give way. */
const FINISH = `precision highp float; in vec2 v; out vec4 result;
  uniform sampler2D sum, bright; uniform vec3 back, light; uniform float solid, exposure, contrast, bloom, grain, edge, time; uniform vec2 size;
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec3 kept(vec3 c) {
    float peak = max(c.r, max(c.g, c.b)); if (peak < .76) return c;
    float d = .24; float next = 1. - d * d / (peak + d - .76); c *= next / peak;
    return mix(c, vec3(next), 1. - 1. / (.08 * (peak - next) + 1.));
  }
  vec3 shown(vec3 c) { return mix(12.92 * c, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
  vec3 around(float lod) {
    vec2 one = exp2(lod) / size * 2.; vec3 all = vec3(0.);
    for (int i = 0; i < 4; i++) all += textureLod(bright, v + (vec2(i & 1, i >> 1) - .5) * one, lod).rgb;
    return all * .25;
  }
  void main() {
    vec4 c = texture(sum, v);
    vec2 p = (v - .5) * vec2(size.x / size.y, 1.);
    vec3 halo = (around(1.) + around(2.) + around(3.) + around(4.) + around(5.) + around(6.)) * bloom * .16;
    vec3 ground = back + light * exp(-dot(p - vec2(0., .06), p - vec2(0., .06)) * 3.2);
    float cover = solid > .5 ? 1. : clamp(c.a + max(halo.r, max(halo.g, halo.b)), 0., 1.);
    vec3 all = solid > .5 ? (c.rgb + halo) * exposure + ground * (1. - c.a) : (c.rgb + halo) * exposure / max(cover, .0001);
    all *= 1. - edge * smoothstep(.35, 1.15, length(p)) * solid;
    vec3 seen = shown(clamp(kept(all), 0., 1.));
    seen += (contrast - 1.) * 4. * (seen - .5) * seen * (1. - seen);
    seen += (hash(v * size + time * 61.7) - .5) * grain * .06 * (1. - abs(seen.g - .45));
    result = vec4(clamp(seen, 0., 1.) * cover, cover);
  }`;

export interface Drawn {
  /** Draws the studio as it is at a moment, with so many pictures, into a canvas of the page. shutter is how long it is open. */
  draw(canvas: HTMLCanvasElement, time: number, width: number, height: number, pictures: number, shutter: number): void;
  /** Winds the films on screens to a moment, and says whether there was anything to wind. Everything else is there already. */
  ready(time: number): Promise<boolean>;
  /** Where a point of a thing, or beside some of its parts, is in the picture: 0 to 1 from left and top, and how far off. */
  where(time: number, shape: number, thing: number, names: string[], point: [number, number, number]): { x: number; y: number; far: number; seen: boolean };
  /** The parts of each thing by name. */
  parts: string[][];
  /** How big a thing or some of its parts are and where their middle is, from its foot, and where that is with it in a pose. */
  box(thing: number, names: string[]): { size: number[]; middle: number[] };
  spot(thing: number, names: string[], pose: Pose): number[];
}

/** Builds a studio. It can be drawn once everything in it is here. */
export async function open(studio: Studio): Promise<Drawn> {
  const gl = machine();
  const look = studio.look in RIGS ? studio.look : 'soft';
  const rig = RIGS[look];
  // Pictures for screens have to be here before the first frame that shows them. A film is wound for each screen it is on.
  const reels = new Map<string, Reel>();
  const pictures = new Map<string, Texture>();
  await Promise.all(studio.pictures.map(async ({ thing, part, src }) => {
    const name = `${thing} ${part} ${src}`;
    if (MOVING.test(src)) {
      const reel = await reelOf(src);
      reels.set(name, reel);
      pictures.set(name, reel.texture);
    } else {
      pictures.set(name, await pictureOf(src));
    }
  }));
  const things = await Promise.all(studio.things.map((spec, i) => build(spec, (part, src) => pictures.get(`${i} ${part} ${src}`) as Texture).catch((error: Error) => {
    throw new Error(spec.src ? `${spec.src} can't be opened: ${error.message}` : error.message);
  })));

  const boxes = new Map<string, { size: number[]; middle: number[] }>();
  /** The room some parts take up together, or the whole thing: how big it is, and its middle from the thing's foot. */
  const boxOf = (thing: number, names: string[]): { size: number[]; middle: number[] } => {
    const key = `${thing} ${names.join('+')}`;
    let known = boxes.get(key);
    if (!known) {
      const { size, centre, lift, parts } = things[thing];
      const all = names.flatMap((name) => parts.get(name)?.box ?? []);
      const box = all.reduce((sum, one) => sum.union(one), new Box3());
      known = all.length ? { size: box.getSize(new Vector3()).toArray(), middle: box.getCenter(new Vector3()).toArray() } : { size: size.toArray(), middle: [centre.x, centre.y + lift, centre.z] };
      boxes.set(key, known);
    }
    return known;
  };

  const scene = new Scene();
  scene.environment = roomOf(look);
  things.forEach(({ holder }) => scene.add(holder));
  const [key, sky, rim, fill] = [new DirectionalLight(), new DirectionalLight(), new DirectionalLight(), new AmbientLight(0xffffff, 0)];
  for (const [lamp, pixels] of [[key, 2048], [sky, 1024]] as const) {
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(pixels, pixels);
    lamp.shadow.radius = 1.6;
    lamp.shadow.bias = -0.0006;
    lamp.shadow.normalBias = 0.014;
  }
  scene.add(key, key.target, sky, sky.target, rim, rim.target, fill);
  // A screen that is on lights what stands around it.
  const shining = Array.from({ length: Math.min(3, studio.things.filter(({ kind, stuff }) => kind !== 'solid' || stuff === 'glow').length) }, () => new SpotLight(0xffffff, 0, 0, 1.5, 1, 2));
  shining.forEach((lamp) => scene.add(lamp, lamp.target));

  const seeThrough = studio.back === null;
  const back = new Color(studio.back ?? '#000000');
  const gloss = !seeThrough && studio.floor === 'gloss';
  const mirror = gloss ? new WebGLRenderTarget(16, 16, { type: HalfFloatType }) : null;
  // Behind things the back is a little lighter, as if a lamp stood there. The ground takes that over where it ends.
  const haze = { value: new Color(0, 0, 0) };
  // A lamp on the wall also falls on the ground in front of it.
  const spill = { value: 0 };
  const aspect = { value: 16 / 9 };
  // What reaches the ground where nothing stands in the way. Less than that is a shadow.
  const open = { value: new Color(1, 1, 1) };
  // Where the camera looks, and how far round there things have shadows.
  const reach = { value: new Vector3(0, 0, 4) };
  let floor: Mesh | null = null;
  if (studio.floor !== 'none') {
    const material = new MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, blending: NoBlending });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        mirror: { value: mirror?.texture ?? null },
        kind: { value: seeThrough ? 0 : gloss ? 2 : 1 },
        sheet: { value: back },
        pool: { value: back.clone().lerp(new Color('#ffffff'), rig.pool).sub(back) },
        open,
        reach,
        haze,
        spill,
        aspect,
        shade: { value: rig.shade },
      });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec4 seenAt; varying vec3 floorAt;').replace('#include <project_vertex>', '#include <project_vertex>\nseenAt = gl_Position; floorAt = (modelMatrix * vec4(transformed, 1.)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 seenAt; varying vec3 floorAt; uniform sampler2D mirror; uniform float kind, shade, aspect, spill; uniform vec3 sheet, pool, open, reach, haze;')
        .replace('#include <lights_fragment_maps>', '')
        .replace(
          '#include <opaque_fragment>',
          `// The ground has the colour of the back, and on it only what falls there: a shadow, the light of a lamp, a mirror image.
          vec3 much = reflectedLight.directDiffuse / max(open, vec3(.02));
          float away = length(floorAt.xz - reach.xy);
          // Further away it goes over into the back, without a line between them.
          float here = 1. - smoothstep(reach.z * .55, reach.z * 2., away);
          if (kind < .5) {
            gl_FragColor = vec4(0., 0., 0., (1. - min(1., dot(much, vec3(.3, .6, .1)))) * shade * here);
          } else {
            vec3 hue = open / max(open.r, max(open.g, open.b));
            float close = exp(-away * away * .09);
            vec2 p = seenAt.xy / seenAt.w * .5 * vec2(aspect, 1.) - vec2(0., .06);
            vec3 ground = sheet * mix(vec3(1.), min(much, vec3(1.6)), shade) + pool * much * hue * close + haze * exp(-dot(p, p) * 3.2) * mix(1. - close, min(1., dot(much, vec3(.3, .6, .1))), spill);
            if (kind > 1.5) {
              vec4 other = texture2D(mirror, seenAt.xy / seenAt.w * .5 + .5);
              float flatly = 1. - max(dot(normalize(vViewPosition), normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz)), 0.);
              ground = mix(ground, other.rgb + ground * (1. - other.a), .14 + .5 * pow(flatly, 3.));
            }
            gl_FragColor = vec4(ground * here, here);
          }`,
        );
    };
    floor = new Mesh(new CircleGeometry(40, 64).rotateX(-Math.PI / 2), material);
    floor.receiveShadow = true;
    floor.renderOrder = -1;
    scene.add(floor);
  }

  const camera = new PerspectiveCamera(30, 1, 0.05, 120);
  const under = new PerspectiveCamera();
  const cut = [new Plane(new Vector3(0, 1, 0), 0.001)];
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sheet = new Mesh(new PlaneGeometry(2, 2));
  const pass = (fragmentShader: string, uniforms: Record<string, { value: unknown }>, more = {}): RawShaderMaterial =>
    new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: FULL, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, ...more });
  const add = pass(ADD, { one: { value: null }, share: { value: 1 } }, { transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendEquation: AddEquation });
  const one = new WebGLRenderTarget(16, 16, { type: HalfFloatType, samples: 0 });
  const sum = new WebGLRenderTarget(16, 16, { type: FloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
  const halo = new WebGLRenderTarget(8, 8, { type: HalfFloatType, depthBuffer: false, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true });
  const bright = pass(BRIGHT, { sum: { value: sum.texture } });
  const finish = pass(FINISH, {
    sum: { value: sum.texture },
    bright: { value: halo.texture },
    back: { value: back },
    light: haze,
    solid: { value: seeThrough ? 0 : 1 },
    size: { value: new Vector2(1, 1) },
    ...Object.fromEntries(['exposure', 'contrast', 'bloom', 'grain', 'edge', 'time'].map((name) => [name, { value: 0 }])),
  });
  const wipe = (): void => {
    gl.setClearColor(0x000000, 0);
    gl.clear();
  };
  const render = (material: RawShaderMaterial, target: WebGLRenderTarget | null, width: number, height: number): void => {
    sheet.material = material;
    gl.setRenderTarget(target);
    gl.setViewport(0, 0, width, height);
    gl.render(sheet, flat);
  };
  const [eye, aim, side, up, away, spot, turned, step, place] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Matrix4(), new Matrix4(), new Matrix4()];

  const put = ({ things: now }: Moment): void => {
    now.forEach(({ pose, parts, screens, apart, hidden }, i) => {
      const { holder, parts: known, faces, lift } = things[i];
      holder.visible = !hidden;
      holder.position.set(pose.x, pose.y + lift, pose.z);
      holder.rotation.set(radians(pose.rx), radians(pose.ry), radians(pose.rz), 'YXZ');
      holder.scale.setScalar(Math.max(1e-4, pose.scale));
      const moves = new Map<string, Matrix4>();
      for (const { names, hinge, pose: own } of parts) {
        // Round the hinge, then along, in metres of the thing.
        const { size, middle } = boxOf(i, names);
        const [hx, hy, hz] = middle.map((value, k) => value + size[k] * hinge[k]);
        step.makeRotationFromEuler(new Euler(radians(own.rx), radians(own.ry), radians(own.rz), 'YXZ')).scale(spot.setScalar(Math.max(1e-4, own.scale)));
        const move = new Matrix4().makeTranslation(hx + own.x, hy + own.y, hz + own.z).multiply(step).multiply(place.makeTranslation(-hx, -hy, -hz));
        for (const name of names) {
          const before = moves.get(name);
          moves.set(name, before ? move.clone().multiply(before) : move);
        }
      }
      for (const [name, part] of known) {
        const move = moves.get(name);
        if (!move && !apart && !part.node.userData.moved) {
          continue;
        }
        part.node.userData.moved = Boolean(move ?? apart);
        turned.makeTranslation(part.way.x * apart, part.way.y * apart, part.way.z * apart);
        if (move) {
          turned.multiply(move);
        }
        part.node.matrix.copy(part.back).multiply(turned).multiply(part.home).multiply(part.rest);
        part.node.matrixWorldNeedsUpdate = true;
      }
      for (const { part, src } of screens) {
        const [mesh, texture] = [faces.get(part), pictures.get(`${i} ${part} ${src}`)];
        if (mesh && texture && studio.things[i].kind === 'card') {
          ([mesh.material].flat()[0] as MeshPhysicalMaterial).emissiveMap = texture;
        } else if (mesh && texture) {
          dress(mesh, texture, studio.things[i].gloss);
        }
      }
      for (const mesh of faces.values()) {
        for (const material of [mesh.material].flat() as MeshPhysicalMaterial[]) {
          if (material.userData.glows || mesh.userData.panel) {
            material.emissiveIntensity = pose.glow * ((material.userData.glows as number | undefined) ?? 1);
          }
        }
      }
    });
  };

  /** Puts the camera where it is now. The light goes through another point of its lens each time: that is what blurs. */
  const frame = (lens: Moment['camera'], shape: number, [lx, ly]: [number, number] = [0, 0]): void => {
    eye.set(lens.x, lens.y, lens.z);
    aim.set(lens.tx, lens.ty, lens.tz);
    away.copy(aim).sub(eye);
    const sharp = lens.focus > 0 ? lens.focus : away.length();
    away.normalize();
    side.copy(away).cross(up.set(0, 1, 0)).normalize();
    up.copy(side).cross(away);
    camera.position.copy(eye).addScaledVector(side, (lx * lens.blur) / 1000).addScaledVector(up, (ly * lens.blur) / 1000);
    camera.up.copy(up).applyAxisAngle(away, radians(lens.roll));
    camera.lookAt(spot.copy(eye).addScaledVector(away, sharp));
    // Lenses are named the way photographers do it: 24 is wide, 50 is what the eye sees, 100 is close and flat.
    camera.fov = (2 * Math.atan(12 / Math.max(8, lens.lens)) * 180) / Math.PI;
    camera.aspect = shape;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  };

  /** The colour a lamp on the wall has: the one it was given, or that of what is on the screens, as bright as a colour gets. */
  const wallTone = (): Color => {
    const made = new Color(0, 0, 0);
    if (studio.tone) {
      made.set(studio.tone);
    } else {
      for (const mesh of things.flatMap(({ holder, faces }) => (holder.visible ? [...faces.values()] : []))) {
        const { panel, cut: piece } = mesh.userData as { panel?: Panel; cut?: boolean };
        const { emissiveMap, emissiveIntensity } = [mesh.material].flat()[0] as MeshPhysicalMaterial;
        if (panel && !piece && (panel.tint || emissiveMap)) {
          made.add((panel.tint ?? tintOf(emissiveMap as Texture)).clone().multiplyScalar(emissiveIntensity));
        }
      }
    }
    const most = Math.max(made.r, made.g, made.b);
    // A little stronger than on the screen: seen as a glow, a colour gets paler.
    return most > 1e-4 ? made.setRGB((made.r / most) ** 1.5, (made.g / most) ** 1.5, (made.b / most) ** 1.5) : made.set('#aab4c8');
  };

  /** Screens as lamps: each picture taken has the light come from another point of them. */
  const shine = (a: number, b: number): void => {
    const panels = things.flatMap(({ holder, faces }) => [...faces.values()].filter((mesh) => mesh.userData.panel && !mesh.userData.cut && holder.visible).map((mesh) => ({ mesh })));
    shining.forEach((lamp, i) => {
      const one = panels[i];
      lamp.intensity = 0;
      if (one) {
        const { middle, right, up: high, front, tint } = one.mesh.userData.panel as Panel;
        const [material] = [one.mesh.material].flat() as MeshPhysicalMaterial[];
        one.mesh.updateWorldMatrix(true, false);
        const at = (much: number, target: Vector3): Vector3 => target.copy(middle).addScaledVector(right, a - 0.5).addScaledVector(high, b - 0.5).applyMatrix4(one.mesh.matrixWorld).addScaledVector(spot.copy(front).transformDirection(one.mesh.matrixWorld), much);
        at(0.02, lamp.position);
        at(1, lamp.target.position);
        const size = one.mesh.getWorldScale(new Vector3());
        lamp.intensity = right.length() * high.length() * size.x * size.y * material.emissiveIntensity;
        lamp.color.copy(tint ?? tintOf(material.emissiveMap as Texture));
      }
    });
  };

  return {
    parts: things.map(({ parts }) => [...parts.keys()]),
    box: boxOf,
    spot(thing, names, pose) {
      const { lift } = things[thing];
      const [x, y, z] = boxOf(thing, names).middle;
      return new Vector3(x, y - lift, z).multiplyScalar(pose.scale).applyEuler(new Euler(radians(pose.rx), radians(pose.ry), radians(pose.rz), 'YXZ')).add(new Vector3(pose.x, pose.y + lift, pose.z)).toArray();
    },
    async ready(time) {
      const wound = await Promise.all(studio.at(time).things.flatMap(({ screens }, i) => screens.map(({ part, src, time: at }) => {
        const reel = reels.get(`${i} ${part} ${src}`);
        return reel ? wind(reel, at) : false;
      })));
      return wound.some(Boolean);
    },
    where(time, shape, thing, names, point) {
      const now = studio.at(time);
      put(now);
      frame(now.camera, shape);
      const { holder, parts, lift } = things[thing];
      holder.updateWorldMatrix(true, true);
      const part = parts.get(names[0]);
      const at = part
        ? // Beside the middle of the parts, wherever they have gone.
          new Vector3(...boxOf(thing, names).middle).applyMatrix4(turned.copy(part.home).multiply(part.rest).invert().premultiply(part.node.matrixWorld)).add(holder.localToWorld(new Vector3(...point)).sub(holder.localToWorld(new Vector3())))
        : holder.localToWorld(new Vector3(point[0], point[1] - lift, point[2]));
      const far = at.clone().applyMatrix4(camera.matrixWorldInverse).z;
      at.project(camera);
      return { x: at.x / 2 + 0.5, y: 0.5 - at.y / 2, far: -far, seen: far < 0 && holder.visible };
    },
    draw(canvas, time, width, height, count, shutter) {
      if (one.width !== width || one.height !== height) {
        one.setSize(width, height);
        sum.setSize(width, height);
        halo.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
        mirror?.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
      }
      if (gl.domElement.width < width || gl.domElement.height < height) {
        gl.setSize(Math.max(gl.domElement.width, width), Math.max(gl.domElement.height, height), false);
      }
      gl.setRenderTarget(sum);
      gl.setViewport(0, 0, width, height);
      wipe();
      let now = studio.at(time);
      aspect.value = width / height;
      spill.value = 0;
      haze.value.copy(back).lerp(new Color('#ffffff'), 0.06).multiplyScalar(0.55 * now.light.fill * (look === 'soft' || look === 'sun' ? 0.2 : 1));
      for (let i = 0; i < count; i++) {
        const chance = (base: number): number => (count === 1 ? 0.5 : spread(i, base));
        // The shutter is open for a while, and things move meanwhile.
        now = studio.at(Math.max(0, time + (chance(2) - 0.5) * shutter));
        put(now);
        const { camera: lens, light } = now;
        if (i === 0 && light.wall > 0) {
          haze.value.add(wallTone().multiplyScalar(0.12 * light.wall));
          spill.value = 0.55 * Math.min(1, light.wall);
        }
        frame(lens, width / height, count === 1 ? [0, 0] : disk(chance(3), chance(5)));
        camera.setViewOffset(width, height, chance(7) - 0.5, chance(11) - 0.5, width, height);
        camera.updateProjectionMatrix();

        const spin = radians(light.turn);
        const lampAt = (at: [number, number, number], soft: number, a: number, b: number): Vector3 => {
          const [dx, dy] = disk(a, b);
          spot.set(at[0] * Math.cos(spin) + at[2] * Math.sin(spin), at[1], -at[0] * Math.sin(spin) + at[2] * Math.cos(spin));
          return spot.add(new Vector3(dx * soft, dy * soft * 0.6, -dx * soft * 0.7)).normalize().multiplyScalar(14);
        };
        const tint = new Color(1 + light.warm * 0.22, 1, 1 - light.warm * 0.3);
        const middle = new Vector3(lens.tx, 0.6, lens.tz);
        const far = Math.min(9, Math.max(2.2, eye.distanceTo(aim) * 0.9));
        reach.value.set(lens.tx, lens.tz, far);
        for (const lamp of [key, sky]) {
          Object.assign(lamp.shadow.camera, { left: -far, right: far, top: far, bottom: -far, near: 0.5, far: 30 });
          lamp.shadow.camera.updateProjectionMatrix();
        }
        key.position.copy(middle).add(lampAt(rig.key.at, rig.key.soft, chance(13), chance(17)));
        key.target.position.copy(middle);
        key.color.set(rig.key.color).multiply(tint);
        key.intensity = rig.key.power * light.key;
        // The light of the room comes from everywhere, one direction for each picture. What it can't reach stays dark.
        const [low, high] = [new Color(rig.sky.low), new Color(rig.sky.top)];
        const everywhere = rig.sky.power * light.fill * Math.PI * 0.75;
        const [h, round] = [0.12 + 0.88 * chance(19), 2 * Math.PI * chance(23)];
        const flatness = Math.sqrt(1 - h * h);
        sky.position.copy(middle).add(spot.set(Math.cos(round) * flatness, h, Math.sin(round) * flatness).multiplyScalar(14));
        sky.target.position.copy(middle);
        sky.color.copy(low).lerp(high, h);
        sky.intensity = everywhere;
        rim.position.copy(middle).add(lampAt(rig.rim.at, 0.8, chance(29), chance(31)));
        rim.target.position.copy(middle);
        rim.color.set(rig.rim.color);
        rim.intensity = rig.rim.power * light.rim;
        // The same for the ground, without anything in the way: over all pictures the sky is as bright as its mean.
        const down = (lamp: DirectionalLight): number => Math.max(0, (lamp.position.y - middle.y) / 14);
        open.value.setRGB(0, 0, 0);
        for (let k = 0; k < 8; k++) {
          const level = 0.12 + (0.88 * (k + 0.5)) / 8;
          open.value.add(low.clone().lerp(high, level).multiplyScalar((level * everywhere) / 8));
        }
        open.value.add(key.color.clone().multiplyScalar(key.intensity * down(key))).add(rim.color.clone().multiplyScalar(rim.intensity * down(rim))).multiplyScalar(1 / Math.PI);
        scene.environmentIntensity = 0.55 + 0.45 * light.fill;
        scene.environmentRotation.y = spin;
        shine(chance(43), chance(47));
        gl.shadowMap.needsUpdate = true;

        if (mirror && floor) {
          // What the ground mirrors is the studio from below. It isn't quite smooth, so it leans a little another way each time:
          // what touches it is mirrored sharp, and what is higher up softer and softer.
          const [nx, nz] = disk(chance(37), chance(41)).map((lean) => lean * 0.022);
          const n = spot.set(nx, 1, nz).normalize();
          const off = 2 * (n.x * lens.tx + n.z * lens.tz);
          turned.set(1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, off * n.x, -2 * n.x * n.y, 1 - 2 * n.y * n.y, -2 * n.y * n.z, off * n.y, -2 * n.x * n.z, -2 * n.y * n.z, 1 - 2 * n.z * n.z, off * n.z, 0, 0, 0, 1);
          under.copy(camera);
          under.matrixAutoUpdate = false;
          under.matrixWorldAutoUpdate = false;
          under.matrixWorld.copy(turned.multiply(camera.matrixWorld));
          under.matrixWorldInverse.copy(under.matrixWorld).invert();
          floor.visible = false;
          gl.clippingPlanes = cut;
          gl.setRenderTarget(mirror);
          gl.setViewport(0, 0, mirror.width, mirror.height);
          wipe();
          const facing = gl.getContext();
          facing.frontFace(facing.CW);
          gl.render(scene, under);
          facing.frontFace(facing.CCW);
          gl.clippingPlanes = [];
          floor.visible = true;
        }
        gl.setRenderTarget(one);
        gl.setViewport(0, 0, width, height);
        wipe();
        gl.render(scene, camera);

        add.uniforms.one.value = one.texture;
        add.uniforms.share.value = 1 / count;
        render(add, sum, width, height);
      }
      const { light } = now;
      render(bright, halo, halo.width, halo.height);
      Object.entries({ exposure: light.exposure, contrast: light.contrast, bloom: light.bloom, grain: light.grain, edge: light.edge, time }).forEach(([name, value]) => (finish.uniforms[name].value = value));
      finish.uniforms.size.value.set(width, height);
      render(finish, null, width, height);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const pen = canvas.getContext('2d');
      pen?.clearRect(0, 0, width, height);
      pen?.drawImage(gl.domElement, 0, gl.domElement.height - height, width, height, 0, 0, width, height);
    },
  };
}
