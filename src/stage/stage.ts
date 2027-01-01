// The studio: things in three dimensions, filmed the way a camera does it. For every frame it takes many pictures, each with
// the lens, the lamps and the moment a little elsewhere, and adds them up. That gives soft shadows, focus that falls off,
// blur in what moves and clean edges, all of them the real thing. While a film plays there is time for a few pictures; when
// it stands still, or is written, for all of them.
// kit.stage() in the film's kit says what is in the studio and where it is at a moment. This only draws it.
import {
  AddEquation, AdditiveBlending, AmbientLight, AnimationMixer, BackSide, Box3, BoxGeometry, BufferAttribute, CircleGeometry, Color, CustomBlending, DataTexture, DirectionalLight, DoubleSide,
  EquirectangularReflectionMapping, Euler, ExtrudeGeometry, FloatType, Fog, FrontSide, GLSL3, Group, HalfFloatType, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, type Material, Matrix4,
  Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, NearestFilter, NoBlending, NoColorSpace, NormalBlending, NoToneMapping, type Object3D, OneFactor, OrthographicCamera,
  PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry, PMREMGenerator, Quaternion, RawShaderMaterial, RepeatWrapping, Scene, Shape, ShapeGeometry, SkinnedMesh, SpotLight, SRGBColorSpace,
  Texture, TextureLoader, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { dustOf, type Dust, scattered } from './dust';
import { cutoutOf, isCutout, measure } from './cutouts';
import { type Field, type FieldLook, fieldOf, type GlobeLook, globeOf } from './field';
import { type CreatureLook, creatureOf } from './creature';
import { type Host, type HostLook, hostOf } from './host';
import { type Line, type LineLook, type LineNow, lineOf } from './lines';
import { type Piece, solid, trace } from './outline';
import { type Page, pageOf, type Shelf } from './pages';
import { DRAW_LINES, type Keep, keepAll, keyFrom, lampColors, overPage, type Paint, paintOf, penOf, rimFrom, shadowOf, tall, type Touch, touchOf, worked } from './paints';
import { breakUp, groundsIn, partsOf, pullPieces, type Shard } from './pieces';
import { ROLLS, type ShapeLook, shapeOf } from './shapes';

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
  /** A part of a page: how bright the line of light round it is. */
  edge?: number;
}

/** A place on a thing: metres from its foot, or one of its sides, or two of them: 'front right'. */
export type Inside = [number, number, number] | string;
const SIDES: Record<string, [axis: 0 | 1 | 2, way: 1 | -1]> = { left: [0, -1], right: [0, 1], bottom: [1, -1], top: [1, 1], back: [2, -1], front: [2, 1] };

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
  /** How bright a page is behind what has come out of it: 1 is as bright as they are. */
  page?: number;
  hidden: boolean;
  /** Which of its paints is where: on all of it or on some parts, and how far one has run over the other, and which way. */
  paint: Array<{ names: string[]; from: number; to: number; share: number; along: [number, number, number]; line: string }>;
  /** It is cut open: what of it is away, from which side, and what one sees there. */
  cut: { sides: string[]; much: number; color: string; full: boolean } | null;
  /** So many seconds ago it was hit there (-0.5 to 0.5 each way), so hard. */
  burst: { time: number; from: [number, number, number]; power: number } | null;
  /** How much of it has fallen into grains. */
  gone: number;
  /** A movement it came with, and where in it we are. */
  play: { name: string; time: number; loop: boolean } | null;
  /** Of many: where each has gone from its place. Five numbers for one: x, y, z, its turn, its size. */
  each: Float32Array | null;
  /** Of many: some in another colour, and how much of it. */
  marks: Array<{ which: number[]; color: string; much: number }>;
  /** A line: where it goes now. */
  way: LineNow | null;
  /** A field: how high each is, its colour from 0 to 1, its size, and how far it has gone sideways. */
  field: { high: Float32Array; tint: Float32Array; size: Float32Array | null; aside: Float32Array | null } | null;
  /** A host: the moment he acts. */
  host?: number | null;
}

export interface ThingSpec {
  /** A GLB with named parts, a picture that floats like a pane of glass, or something flat made solid: a logo, words. A simple shape, a line, a field, a globe, somebody who tells it. */
  kind: 'model' | 'card' | 'solid' | 'shape' | 'line' | 'field' | 'globe' | 'host';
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
  /** What it's made of, and its colour. Without one a logo keeps its own, and its sides have the colour of side. */
  stuff: string;
  color: string;
  side?: string;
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
  /** The colour of the line of light round some of these parts. */
  edges?: Record<string, string>;
  /** All paints it has on at some time. The first is the one it starts with. */
  paints?: Paint[];
  /** A model in one piece: into how many it is taken where nothing holds it together. */
  pieces?: number;
  /** How many shards it can break into. */
  shards?: number;
  /** Parts of a model that stay away, and whether it keeps the ground it was photographed on. */
  without?: string[];
  /** Parts that no cut goes through: what is inside a case stays whole when the case is cut open. */
  whole?: string[];
  /** Parts that stay when the rest breaks. */
  stays?: string[];
  ground?: boolean;
  /** Where each of many stands: x, y, z, its turn in degrees, its size. */
  many?: Array<[number, number, number, number, number]> | null;
  shape?: ShapeLook;
  line?: LineLook;
  field?: FieldLook;
  globe?: GlobeLook;
  host?: HostLook;
  /** Another thing that gets arms, legs and a face, and which one: it goes along with him from then on. */
  creature?: CreatureLook;
  rides?: number;
}

/** Everything the studio needs to know about one moment. */
export interface Moment {
  camera: { x: number; y: number; z: number; tx: number; ty: number; tz: number; lens: number; roll: number; focus: number; blur: number };
  light: { key: number; rim: number; fill: number; wall: number; warm: number; turn: number; exposure: number; contrast: number; bloom: number; grain: number; edge: number; fringe?: number; brush?: number; fog: number; skyTurn: number; skyShown: number };
  things: ThingNow[];
  /** How far each thing that becomes another has come. */
  dust: number[];
}

export interface Studio {
  things: ThingSpec[];
  /** Every picture that is on a part at some time, by the thing. shelf: it is a piece of the scene's own page. */
  pictures: Array<{ thing: number; part: string; src: string; shelf?: Shelf | null }>;
  look: string;
  /** 'matte', 'gloss' or 'none'. */
  floor: string;
  /** A colour, or null for see-through. */
  back: string | null;
  /** The colour of the light on the wall. Without one it is that of the screens. */
  tone?: string | null;
  /** Other colours for the lamps of the look: the key lamp, the one behind, the air. */
  lamps?: { key?: string; rim?: string; air?: string } | null;
  /** A place all round, as a .hdr: it lights the things, and is seen behind them. */
  sky?: string | null;
  /** What the ground is made of: a folder with color.jpg, normal.jpg and rough.jpg, and how many metres one piece of it is. */
  ground?: { folder: string; tile: number } | null;
  /** Things that become others: which, which, the size of a grain in metres, cubes or balls, and how far they fly. */
  dust?: Array<{ from: number; to: number; grain: number; blocks: boolean; lift: number; count: number }>;
  /** How much a hand trembles that draws the lines, in pixels. */
  wobble?: number;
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
function lit<T extends MeshStandardMaterial>(material: T, touch: Touch, keep: Keep = keepAll()): T {
  // Both sides are drawn, except of glass: its back would be seen through its front.
  const clear = ((material as unknown as MeshPhysicalMaterial).transmission ?? 0) > 0;
  material.side = clear ? FrontSide : DoubleSide;
  material.shadowSide = DoubleSide;
  return worked(material, touch, keep, undefined, 'own');
}

/** Some models have their light painted on and want none. In a studio they get some all the same. */
function standard(material: Material): MeshStandardMaterial {
  if ((material as MeshStandardMaterial).isMeshStandardMaterial) {
    return material as MeshStandardMaterial;
  }
  const { color, map, vertexColors, transparent, opacity, alphaTest, name } = material as MeshBasicMaterial;
  return Object.assign(new MeshStandardMaterial({ color, map, vertexColors, transparent, opacity, alphaTest, roughness: 0.75, metalness: 0 }), { name });
}

/** The same shape once more, in something else. */
function twin(mesh: Mesh, material: Material | Material[]): Mesh {
  const skinned = mesh as SkinnedMesh;
  if (skinned.isSkinnedMesh) {
    const made = new SkinnedMesh(mesh.geometry, material);
    made.bind(skinned.skeleton, skinned.bindMatrix);
    made.frustumCulled = false;
    return made;
  }
  const many = mesh as InstancedMesh;
  if (many.isInstancedMesh) {
    const made = new InstancedMesh(mesh.geometry, material, many.count);
    made.instanceMatrix = many.instanceMatrix;
    made.instanceColor = many.instanceColor;
    made.frustumCulled = false;
    return made;
  }
  return new Mesh(mesh.geometry, material);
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
  /** How much stronger it is than a screen of its size: a lamp is. */
  power?: number;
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

/** A mesh in one of its paints, and the side of a line that runs over it on which that is seen. */
interface Skin {
  mesh: Mesh;
  keep: Keep;
  /** The same once more, for the lines that are drawn round it. */
  pen: Mesh | null;
}

interface Body {
  base: Mesh;
  /** The parts it belongs to. */
  names: Set<string>;
  skins: Skin[];
  /** How it lies in its thing, when there are many of it. */
  lies: Matrix4;
}

interface Thing {
  holder: Group;
  touch: Touch;
  bodies: Body[];
  /** Other names its parts go by. */
  also: Map<string, string>;
  /** What was left out because it was only the ground it stood on. */
  left: string[];
  moves: AnimationMixer | null;
  clips: Array<{ name: string; seconds: number }>;
  broken: { group: Group; shards: Shard[] } | null;
  line: Line | null;
  field: Field | null;
  host: Host | null;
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

async function build(spec: ThingSpec, pictureFor: (part: string, src: string) => Texture, lined: boolean, shown: Set<string>, mount: { thing: Thing; spec: ThingSpec } | null): Promise<Thing> {
  const holder = new Group();
  const parts: Thing['parts'] = new Map();
  const faces: Thing['faces'] = new Map();
  const touch = touchOf(spec.size);
  const whole = new Set<string>();
  const extra: Pick<Thing, 'also' | 'left' | 'moves' | 'clips' | 'line' | 'field' | 'host'> = { also: new Map(), left: [], moves: null, clips: [], line: null, field: null, host: null };
  /** Takes stock of what has been built: every mesh in every paint it wears at some time. */
  const bodied = (): Body[] => {
    const box = new Box3().setFromObject(holder);
    const axis = (name: string): { low: number; high: number } => {
      const k = name === 'x' ? 'x' : name === 'z' ? 'z' : 'y';
      return { low: box.min[k], high: box.max[k] };
    };
    const meshes: Mesh[] = [];
    holder.traverse((node) => {
      if ((node as Mesh).isMesh) {
        meshes.push(node as Mesh);
      }
    });
    const back = holder.matrixWorld.clone().invert();
    const paints = spec.paints?.length ? spec.paints : [{ name: 'own', color: '', colors: [], lines: '', thick: 2, axis: 'y' }];
    return meshes.map((base, number) => {
      const names = new Set([...parts].filter(([, { node }]) => node === base || node.getObjectById(base.id)).map(([name]) => name));
      // A screen stays a screen, whatever its thing is painted with.
      const plain = Boolean(base.userData.panel) || [...names].some((name) => shown.has(name)) || ![base.material].flat().every((material) => (material as MeshStandardMaterial).isMeshStandardMaterial);
      if (!plain && paints.length > 1) {
        // Parts made of the same stuff can be painted one by one.
        base.material = Array.isArray(base.material) ? base.material.map((material) => material.clone()) : base.material.clone();
      }
      const own = [base.material].flat() as MeshStandardMaterial[];
      const mine = [...names].some((name) => whole.has(name)) ? { ...touch, cutOn: { value: 0 } } : touch;
      const skins = paints.map((paint, i): Skin => {
        const keep = keepAll();
        const kept = plain || (paint.name === 'own' && i === paints.findIndex((one) => one.name === 'own'));
        if (kept && i) {
          return { mesh: base, keep, pen: null };
        }
        if (kept && !plain) {
          own.forEach((material) => lit(material, mine, keep));
        }
        const mesh = kept ? base : twin(base, own.length > 1 ? own.map((material) => paintOf(paint, material, mine, keep, stuffOf, axis(paint.axis))) : paintOf(paint, own[0], mine, keep, stuffOf, axis(paint.axis)));
        if (spec.many) {
          [mesh.material].flat().forEach((material) => (material.defines = { ...material.defines, MARKED: '' }));
        }
        const solidly = paint.name !== 'xray';
        Object.assign(mesh, { castShadow: solidly && base.castShadow, receiveShadow: solidly });
        if (!kept) {
          base.add(mesh);
        }
        if (solidly && !plain) {
          mesh.customDepthMaterial = shadowOf(mine, keep);
        }
        let pen: Mesh | null = null;
        // What is painted on something has no line round it.
        if (lined && !base.userData.painted) {
          const piece = (base.userData.piece as number | undefined) === undefined ? number : 400 + (base.userData.piece as number);
          pen = twin(base, penOf(mine, keep, paint.lines, paint.thick, (piece * 0.618) % 1 + piece));
          pen.layers.set(1);
          base.add(pen);
        }
        return { mesh, keep, pen };
      });
      return { base, names, skins, lies: back.clone().multiply(base.matrixWorld) };
    });
  };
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
    touch.deep.value = 1.6 / Math.max(size.x, size.y, size.z, 1e-3);
    touch.grain.value = 30 / Math.max(size.x, size.y, size.z, 1e-3);
    const bodies = bodied();
    let broken: Thing['broken'] = null;
    if (spec.shards) {
      const group = new Group();
      const shards = breakUp(bodies.filter(({ names }) => !spec.stays?.some((name) => names.has(name))).map(({ base }) => base), spec.shards, holder);
      // A shard is painted like what it was a part of.
      shards.forEach((shard) => group.add(shard.group));
      group.visible = false;
      holder.add(group);
      broken = { group, shards };
    }
    return { holder, parts, faces, size, centre, lift, touch, bodies, broken, ...extra };
  };
  if (spec.kind === 'card') {
    const texture = pictureFor('card', spec.src);
    const image = texture.image as { width: number; height: number };
    const whole = (spec.part ?? [0, 0, 100, 100]).map((value) => value / 100);
    const width = spec.size;
    const height = (spec.size * image.height * whole[3]) / (image.width * whole[2]);
    const edge = (): MeshStandardMaterial => lit(new MeshStandardMaterial({ color: '#8d949e', roughness: 0.3, metalness: 0.9 }), touch);
    /** A pane with a part of the picture on its front, exactly from edge to edge. Its front is at 0. */
    const pane = ([across, down, wide, high]: number[], w: number, h: number, thick: number): Mesh => {
      const round = Math.min(spec.round * spec.size, h / 2, w / 2);
      const body = new ExtrudeGeometry(rounded(w, h, round), { depth: thick, bevelEnabled: false, curveSegments: 24 });
      const [place, uv] = [body.attributes.position, body.attributes.uv];
      for (let i = 0; i < place.count; i++) {
        uv.setXY(i, across + (place.getX(i) / w + 0.5) * wide, 1 - down - high + (place.getY(i) / h + 0.5) * high);
      }
      body.translate(0, 0, -thick);
      const mesh = new Mesh(body, [screenOf(texture, spec.gloss, touch), edge()]);
      mesh.castShadow = true;
      mesh.userData.panel = { middle: new Vector3(), right: new Vector3(w, 0, 0), up: new Vector3(0, h, 0), front: new Vector3(0, 0, 1) } satisfies Panel;
      return mesh;
    };
    const sheet = new Group();
    // What was cut out of a photo stands there as it is, without a pane.
    const alone = !/^#/.test(spec.src) && !MOVING.test(spec.src) && isCutout(image as HTMLImageElement);
    const mesh = alone ? cutoutOf(image as HTMLImageElement, whole, width, height) : pane(whole, width, height, spec.thick);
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
      if (spec.edges?.[name]) {
        const rim = spec.size * 0.0046;
        const round = Math.min(spec.round * spec.size, high / 2, wide / 2);
        const ring = rounded(wide + rim * 2, high + rim * 2, round + rim);
        ring.holes.push(rounded(wide, high, round));
        const light = Object.assign(stuffOf('glow', spec.edges[name]), { transparent: true });
        const edge = new Mesh(new ExtrudeGeometry(ring, { depth: rim, bevelEnabled: false, curveSegments: 24 }), light);
        edge.position.z = -rim * 0.5;
        edge.visible = false;
        piece.add(edge);
        piece.userData.edge = edge;
      }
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
    const side = lit(stuffOf(spec.stuff, spec.color), touch);
    // A logo without a colour of its own choice keeps the ones it was drawn in.
    const front = spec.src && !spec.color && !['chrome', 'steel', 'gold', 'copper', 'glass', 'frost'].includes(spec.stuff) ? lit(stuffOf(spec.stuff, '#ffffff'), touch) : side;
    if (front !== side) {
      const texture = await pictureOf(spec.src);
      const own = [front.emissive, front.userData.glows ? 'emissiveMap' : 'map'] as const;
      front[own[1]] = texture;
      side.color.set(spec.side || '#2a2c31');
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
  if (spec.kind === 'line' || spec.kind === 'field' || spec.kind === 'globe') {
    if (spec.kind === 'line') {
      extra.line = lineOf(spec.line as LineLook);
      holder.add(extra.line.mesh);
    } else if (spec.kind === 'field') {
      extra.field = fieldOf(spec.field as FieldLook);
      holder.add(extra.field.mesh);
    } else {
      const ball = globeOf(spec.globe as GlobeLook, holder);
      holder.updateMatrixWorld(true);
      part('earth', ball);
      lit(ball.material as MeshStandardMaterial, touch);
    }
    holder.updateMatrixWorld(true);
    return done();
  }
  if (spec.kind === 'host') {
    const woken = mount && creatureOf(spec.creature as CreatureLook, mount.thing.size, mount.spec.shape?.name === 'ball', stuffOf);
    const host = woken || hostOf(spec.host as HostLook, stuffOf);
    extra.host = host;
    host.group.scale.setScalar(woken ? woken.high : spec.size);
    host.group.traverse((node) => {
      if ((node as Mesh).isMesh) {
        Object.assign(node, { castShadow: !node.userData.painted, receiveShadow: !node.userData.painted });
      }
    });
    holder.add(host.group);
    holder.updateMatrixWorld(true);
    // As he is before he has anything to do.
    host.put(-5);
    holder.updateMatrixWorld(true);
    host.parts.forEach((node, name) => part(name, node));
    const made = done();
    if (woken && mount) {
      woken.seat.add(mount.thing.holder);
    }
    return made;
  }
  const file =
    spec.kind === 'shape'
      ? { scene: await shapeOf(spec.shape as ShapeLook, (name = spec.stuff, color = spec.color) => Object.assign(stuffOf(name, color), name === 'glow' ? { userData: { glows: 1.8, orb: true } } : {})), animations: [], asset: {} }
      : await new GLTFLoader().loadAsync(url(spec.src));
  const { scene, animations } = file;
  // Models from a library have names and grounds of their own. What was built for a film is taken by its word.
  const library = /sketchfab/i.test(String((file.asset as { generator?: string }).generator ?? ''));
  scene.traverse((node) => {
    const mesh = node as Mesh;
    if (mesh.isMesh) {
      // Light goes through glass, and through the walls of a room that is open to the lamps.
      mesh.castShadow = !(((mesh.material as MeshPhysicalMaterial).transmission ?? 0) > 0.5) && !mesh.userData.clear;
      mesh.receiveShadow = true;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(standard) : standard(mesh.material);
    }
  });
  if (library && !spec.ground) {
    groundsIn(scene).forEach((mesh) => {
      extra.left.push((mesh.userData.name as string | undefined) ?? (mesh.name || 'a plane'));
      mesh.removeFromParent();
    });
  }
  const [sx, sy, sz] = spec.set.map(radians);
  if (animations.length) {
    extra.moves = new AnimationMixer(scene);
    extra.clips = animations.map(({ name, duration }) => ({ name, seconds: duration }));
    animations.forEach((clip) => {
      const action = (extra.moves as AnimationMixer).clipAction(clip);
      action.play();
      action.weight = 0;
    });
    // It stands the way its first movement begins: before that, people hold their arms out like a cross.
    (extra.moves as AnimationMixer).clipAction(animations[0]).weight = 1;
    extra.moves.setTime(0);
  }
  if (spec.pieces) {
    pullPieces(scene, spec.pieces);
  }
  const exact = (): { parts: Map<string, Object3D>; also: Map<string, string> } => {
    const all = new Map<string, Object3D>();
    scene.traverse((node) => {
      if (node.name && node !== scene && !all.has(node.name) && (!spec.pieces || /^piece \d+$/.test(node.name))) {
        all.set(node.name, node);
      }
    });
    return { parts: all, also: new Map() };
  };
  const named = library && !spec.pieces ? partsOf(scene) : exact();
  const found = (name: string, why: string): string => {
    const own = named.also.get(name) ?? name;
    if (!named.parts.has(own)) {
      throw new Error(`There is no part "${name}" to ${why}. It has ${[...named.parts.keys()].slice(0, 30).join(', ')}.`);
    }
    return own;
  };
  (spec.without ?? []).forEach((name) => named.parts.get(found(name, 'leave out'))?.removeFromParent());
  (spec.whole ?? []).forEach((name) => whole.add(found(name, 'keep whole')));
  [...named.parts].forEach(([name, node]) => {
    let root: Object3D | null = node;
    while (root && root !== scene) {
      root = root.parent;
    }
    if (!root) {
      named.parts.delete(name);
    }
  });
  extra.also = named.also;
  // It stands on the ground, in the middle, as big as it was asked for.
  scene.rotation.set(sx, sy, sz, 'YXZ');
  scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(scene);
  const [size, middle] = [box.getSize(new Vector3()), box.getCenter(new Vector3())];
  const factor = spec.size / Math.max(size.x, size.y, size.z, 1e-6);
  const stand = new Group();
  stand.scale.setScalar(factor);
  // A ball rolls, a coin spins: round their middles.
  const rolls = spec.kind === 'shape' && ROLLS.has((spec.shape as ShapeLook).name);
  scene.position.set(-middle.x, rolls ? -middle.y : -box.min.y, -middle.z);
  stand.add(scene);
  holder.add(stand);
  holder.updateMatrixWorld(true);
  if (spec.many) {
    const meshes: Mesh[] = [];
    scene.traverse((node) => (node as Mesh).isMesh && meshes.push(node as Mesh));
    for (const mesh of meshes) {
      const many = new InstancedMesh(mesh.geometry, mesh.material, spec.many.length);
      many.name = mesh.name;
      many.applyMatrix4(mesh.matrix);
      Object.assign(many, { castShadow: true, receiveShadow: true, frustumCulled: false });
      many.userData = mesh.userData;
      [...mesh.children].forEach((child) => many.add(child));
      mesh.parent?.add(many);
      mesh.removeFromParent();
      for (const [name, node] of named.parts) {
        if (node === mesh) {
          named.parts.set(name, many);
        }
      }
      for (let i = 0; i < spec.many.length; i++) {
        many.setColorAt(i, new Color('#ffffff'));
      }
    }
    holder.updateMatrixWorld(true);
  }
  for (const [name, node] of named.parts) {
    part(name, node);
    if ((node as Mesh).isMesh) {
      faces.set(name, node as Mesh);
    } else {
      // A group with one mesh in it can carry a picture too.
      const inside: Mesh[] = [];
      node.traverse((below) => (below as Mesh).isMesh && inside.push(below as Mesh));
      if (inside.length === 1) {
        faces.set(name, inside[0]);
      }
    }
  }
  return done(rolls ? (size.y * factor) / 2 : 0);
}

/** A picture that shines by itself like a screen, with a little of the room in its glass. */
function screenOf(texture: Texture, gloss: number, touch: Touch): MeshPhysicalMaterial {
  return lit(new MeshPhysicalMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: texture, roughness: 0.6, specularIntensity: 0.25, clearcoat: gloss, clearcoatRoughness: 0.09 }), touch);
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
function dress(mesh: Mesh, texture: Texture, gloss: number, touch: Touch): void {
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
  mesh.material = [screenOf(texture, gloss, touch), old];
}

/** What a paint makes of a colour, for the grains a thing falls into. */
function colourOf(paint?: Paint): ((was: Color) => Color) | undefined {
  if (!paint || paint.name === 'own') {
    return undefined;
  }
  const colors = (paint.name === 'palette' || paint.name === 'flat' || paint.name === 'ramp') && paint.colors.length ? paint.colors : [paint.color || '#dcd8d0'];
  const stops = colors.map((color) => new Color(color));
  return (was) => {
    const much = Math.min(1, Math.max(0, 0.2126 * was.r + 0.7152 * was.g + 0.0722 * was.b)) ** 0.42 * (stops.length - 1);
    const low = Math.floor(much);
    return stops[low].clone().lerp(stops[Math.min(stops.length - 1, low + 1)], much - low);
  };
}

/** Plays a movement a model came with, as it is at a moment. */
function play(thing: Thing, { name, time, loop }: NonNullable<ThingNow['play']>): void {
  const player = thing.moves as AnimationMixer;
  const chosen = thing.clips.find((clip) => clip.name === name) ?? thing.clips[0];
  const root = player.getRoot() as Object3D;
  for (const { name: one } of thing.clips) {
    const clip = player.existingAction(one, root);
    if (clip) {
      clip.weight = one === chosen.name ? 1 : 0;
      clip.enabled = true;
    }
  }
  // What plays moves by itself, and its parts go along.
  thing.parts.forEach(({ node }) => (node.matrixAutoUpdate = true));
  player.setTime(loop ? time % Math.max(0.01, chosen.seconds) : Math.min(time, chosen.seconds - 0.001));
}

/** Everything about the surface of a thing at a moment: its paints, where it is cut, what it has broken into. */
function wear(thing: Thing, now: ThingNow, spec: ThingSpec, ground: boolean): void {
  const { holder, touch, bodies, size, centre, broken, lift } = thing;
  const [low, high] = [new Vector3(centre.x - size.x / 2, centre.y - size.y / 2, centre.z - size.z / 2), new Vector3(centre.x + size.x / 2, centre.y + size.y / 2, centre.z + size.z / 2)];
  const longest = Math.max(size.x, size.y, size.z);
  holder.updateMatrixWorld(true);
  touch.intoThing.value.copy(holder.matrixWorld).invert();
  touch.gone.value = now.gone;
  touch.lineWide.value = now.gone > 0 && now.gone < 1 ? 0.004 * longest : 0;
  touch.lineColor.value.set('#ffffff');

  // A cut takes away what lies on one side, or the corner between two.
  const planes = now.cut ? now.cut.sides.map((side) => SIDES[side]) : [];
  touch.cutOn.value = now.cut && now.cut.much > 0.001 ? planes.length : 0;
  if (now.cut) {
    planes.forEach(([axis, sign], i) => {
      const plane = i ? touch.cutB.value : touch.cutA.value;
      const edge = sign > 0 ? high.getComponent(axis) - now.cut!.much * size.getComponent(axis) : low.getComponent(axis) + now.cut!.much * size.getComponent(axis);
      plane.set(Number(axis === 0) * sign, Number(axis === 1) * sign, Number(axis === 2) * sign, edge * sign);
    });
    touch.capColor.value.set(now.cut.color);
    touch.capOn.value = now.cut.full ? 1 : 0;
    touch.lineColor.value.set(now.cut.color).lerp(new Color('#ffffff'), 0.35);
    touch.lineWide.value = 0.0045 * longest;
  }

  const burst = now.burst && broken ? now.burst : null;
  for (const body of bodies) {
    const gone = burst && !spec.stays?.some((name) => body.names.has(name));
    const change = now.paint.findLast(({ names }) => !names.length || names.some((name) => body.names.has(name)));
    const { from, to, share, along, line } = change ?? { from: 0, to: 0, share: 1, along: [0, 1, 0], line: '' };
    const running = share > 0 && share < 1 && body.skins[from].mesh !== body.skins[to].mesh;
    if (running) {
      const way = new Vector3(...(along as [number, number, number]));
      const corners = [low, high].map((corner) => corner.toArray().map((value, k) => value * way.getComponent(k)));
      const [a, b] = [corners[0].reduce((sum, value, k) => sum + Math.min(value, corners[1][k]), 0), corners[0].reduce((sum, value, k) => sum + Math.max(value, corners[1][k]), 0)];
      const edge = a + (b - a) * (share * 1.02 - 0.01);
      body.skins[to].keep.keep.value.set(way.x, way.y, way.z, edge);
      body.skins[from].keep.keep.value.set(-way.x, -way.y, -way.z, -edge);
      if (line) {
        touch.lineColor.value.set(line);
        touch.lineWide.value = 0.011 * longest;
      }
    }
    const seen = new Set(running ? [from, to] : [share >= 1 ? to : from]);
    const meshes = new Set([...seen].map((i) => body.skins[i].mesh));
    if (!meshes.has(body.base)) {
      // Its skins hang on it, so it can't be hidden: it steps out of the camera's sight.
      body.base.layers.mask = 0;
    }
    body.skins.forEach(({ mesh, keep, pen }, i) => {
      const on = seen.has(i) && !gone && now.gone < 0.999;
      keep.keepOn.value = running && seen.has(i) ? 1 : 0;
      if (mesh === body.base) {
        mesh.layers.mask = meshes.has(mesh) && !gone && now.gone < 0.999 ? 1 : 0;
      } else {
        mesh.visible = on;
      }
      if (pen) {
        pen.visible = on;
      }
    });
    const many = body.base as InstancedMesh;
    if (many.isInstancedMesh && spec.many) {
      place(many, body, holder, spec.many, now);
    }
  }
  if (broken) {
    broken.group.visible = Boolean(burst);
    if (burst) {
      const wearing = (mesh: Mesh): Skin['mesh'] => {
        const body = bodies.find(({ base }) => base === mesh.userData.of);
        const change = body && now.paint.findLast(({ names }) => !names.length || names.some((name) => body.names.has(name)));
        return body?.skins[change?.to ?? 0].mesh ?? mesh;
      };
      const hit = new Vector3(...burst.from).multiply(size).add(centre);
      const scale = Math.max(1e-4, now.pose.scale);
      // The ground, seen from the thing. Turned things fall past it a little, which nobody sees.
      const under = ground ? -(now.pose.y + lift) / scale : -1e6;
      broken.shards.forEach((shard) => {
        fling(shard, burst.time, hit, burst.power, longest, scale, under);
        shard.group.children.forEach((child) => {
          const mesh = child as Mesh;
          mesh.material = [wearing(mesh).material].flat()[mesh.userData.stuff as number] ?? mesh.material;
        });
      });
    }
  }
}

const [flight, spinning, turnNow, lying] = [new Vector3(), new Vector3(), new Quaternion(), new Quaternion()];
/** Where a shard is so many seconds after the blow. It flies, comes down, slides a little and lies still. */
function fling(shard: Shard, time: number, hit: Vector3, power: number, size: number, scale: number, under: number): void {
  const { group, middle, reach, flat, chance: [a, b, c, d] } = shard;
  flight.copy(middle).sub(hit);
  const far = flight.length() / size;
  // The crack runs through it first.
  const t = Math.max(0, time - far * 0.09);
  flight.normalize().add(spinning.set(a - 0.5, b * 0.5, c - 0.5).multiplyScalar(0.7));
  const speed = (power * size * (1.1 + 1.7 * d)) / (0.55 + far * 1.4);
  const [vx, vy, vz] = [flight.x * speed, flight.y * speed * 0.75 + speed * 0.34, flight.z * speed];
  const pull = 9.8 / scale;
  const floor = under + reach * 0.1;
  // When it reaches the ground, if it does.
  const drop = middle.y - floor;
  const landing = drop > 0 ? (vy + Math.sqrt(vy * vy + 2 * pull * drop)) / pull : 0;
  const air = Math.min(t, landing);
  const slide = t > landing ? 0.16 * (1 - Math.exp(-(t - landing) / 0.16)) : 0;
  group.position.set(middle.x + vx * (air + slide), Math.max(Math.min(middle.y, floor), middle.y + vy * air - 0.5 * pull * air * air), middle.z + vz * (air + slide));
  const turn = (air + slide * 0.7) * (3 + 9 * b) * Math.min(1.4, power);
  group.quaternion.copy(turnNow.setFromAxisAngle(spinning.set(a - 0.5, c - 0.5, d - 0.5).normalize(), turn));
  // It comes down on its biggest side: nothing stays standing on an edge.
  const down = drop > 0 && landing > 0 ? Math.min(1, Math.max(0, (t - landing * 0.6) / (landing * 0.4 + 0.07))) : 0;
  if (down) {
    lying.setFromUnitVectors(spinning.copy(flat).multiplyScalar(flat.y < 0 ? -1 : 1), new Vector3(0, 1, 0));
    lying.premultiply(turnNow.setFromAxisAngle(new Vector3(0, 1, 0), a * 6.3));
    group.quaternion.slerp(lying, down * down * (3 - 2 * down));
  }
}

const [placed, sized, offset, upright] = [new Matrix4(), new Vector3(), new Vector3(), new Vector3(0, 1, 0)];
/** Puts each of many where it stands. */
function place(mesh: InstancedMesh, body: Body, holder: Group, spots: NonNullable<ThingSpec['many']>, now: ThingNow): void {
  const lies = body.lies.copy(holder.matrixWorld).invert().multiply(mesh.matrixWorld);
  const back = lies.clone().invert();
  const white = new Color('#ffffff');
  const own = now.each;
  spots.forEach(([x, y, z, turn, scale], i) => {
    const k = i * 5;
    offset.set(x + (own?.[k] ?? 0), y + (own?.[k + 1] ?? 0), z + (own?.[k + 2] ?? 0));
    turnNow.setFromAxisAngle(upright, radians(turn + (own?.[k + 3] ?? 0)));
    placed.compose(offset, turnNow, sized.setScalar(Math.max(1e-5, scale * (own?.[k + 4] ?? 1)))).premultiply(back).multiply(lies);
    mesh.setMatrixAt(i, placed);
    if (now.marks.length) {
      const tint = white.clone();
      now.marks.forEach(({ which, color, much }) => which.includes(i) && tint.lerp(new Color(color), much));
      mesh.setColorAt(i, tint);
    }
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor && now.marks.length) {
    mesh.instanceColor.needsUpdate = true;
  }
}

/** A place all round, photographed: its picture, what things mirror of it, and where its light comes from. */
interface Sky {
  picture: Texture;
  room: Texture;
  /** A direction its light comes from, for two numbers by chance, and the colour of that light. Bright places come often. */
  lamp: (a: number, b: number, at: Vector3, color: Color) => void;
  /** All of its light together, and how it has to be exposed to be seen well. */
  power: number;
  shown: number;
}
const skies = new Map<string, Promise<Sky>>();
function skyOf(src: string): Promise<Sky> {
  const known = skies.get(src);
  if (known) {
    return known;
  }
  const made = new HDRLoader().setDataType(FloatType).loadAsync(url(src)).catch(() => {
    throw new Error(`${src} can't be opened as a sky.`);
  }).then((picture): Sky => {
    picture.mapping = EquirectangularReflectionMapping;
    const maker = new PMREMGenerator(machine());
    const room = maker.fromEquirectangular(picture).texture;
    maker.dispose();
    const { data, width, height } = picture.image as { data: Float32Array; width: number; height: number };
    const [wide, high] = [96, 48];
    const light = new Float32Array(wide * high * 3);
    const bright = (i: number): number => data[i] * 0.3 + data[i + 1] * 0.6 + data[i + 2] * 0.1;
    // How bright it is where one looks: from a little under the horizon to half way up.
    const seen: number[] = [];
    for (let y = Math.floor(height * 0.22); y < height * 0.56; y += 6) {
      for (let x = 0; x < width; x += 6) {
        seen.push(bright((y * width + x) * 4));
      }
    }
    seen.sort((a, b) => a - b);
    const sunny = Math.max(1e-6, seen[Math.floor(seen.length * 0.97)]) * 8;
    // The sun is a hundred thousand times as bright as the sky next to it. Here it gives twice as much light as all the rest.
    const [rest, sun] = [0, 0].map((_, which) => {
      let much = 0;
      for (let y = 0; y < height; y++) {
        const around = Math.sin(((y + 0.5) / height) * Math.PI);
        for (let x = 0; x < width; x++) {
          const value = bright((y * width + x) * 4);
          much += value > sunny === Boolean(which) ? value * around : 0;
        }
      }
      return much;
    });
    const less = Math.min(1, (2.2 * rest) / Math.max(1e-9, sun));
    for (let y = 0; y < height; y++) {
      const around = Math.sin(((y + 0.5) / height) * Math.PI) / (height * width);
      for (let x = 0; x < width; x++) {
        const from = (y * width + x) * 4;
        const cell = (Math.floor((y / height) * high) * wide + Math.floor((x / width) * wide)) * 3;
        const much = bright(from) > sunny ? around * less : around;
        for (let c = 0; c < 3; c++) {
          light[cell + c] += data[from + c] * much;
        }
      }
    }
    const sums = new Float64Array(wide * high);
    let sum = 0;
    for (let i = 0; i < wide * high; i++) {
      // From below only what the ground throws back.
      const up = Math.floor(i / wide) < high / 2 ? 1 : 0.25;
      sum += (light[i * 3] * 0.3 + light[i * 3 + 1] * 0.6 + light[i * 3 + 2] * 0.1) * up;
      sums[i] = sum;
    }
    return {
      picture,
      room,
      power: sum,
      shown: 0.62 / Math.max(1e-6, seen[Math.floor(seen.length * 0.8)]),
      lamp(a, b, at, color) {
        const wanted = a * sum;
        let [low, top] = [0, sums.length - 1];
        while (low < top) {
          const middle = (low + top) >> 1;
          if (sums[middle] < wanted) {
            low = middle + 1;
          } else {
            top = middle;
          }
        }
        const [row, col] = [Math.floor(low / wide), low % wide];
        const left = low ? sums[low - 1] : 0;
        const inside = (wanted - left) / Math.max(1e-12, sums[low] - left);
        const [theta, phi] = [((row + b) / high) * Math.PI, ((col + inside) / wide - 0.5) * 2 * Math.PI];
        at.set(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
        const [red, green, blue] = [light[low * 3], light[low * 3 + 1], light[low * 3 + 2]];
        const much = Math.max(1e-12, red * 0.3 + green * 0.6 + blue * 0.1);
        color.setRGB(red / much, green / much, blue / much);
      },
    };
  });
  skies.set(src, made);
  return made;
}

const grounds = new Map<string, Promise<{ color: Texture; normal: Texture | null; rough: Texture | null }>>();
/** A ground to stand on: its colour, its relief, how rough it is. Only the first has to be there. */
function groundOf(folder: string): Promise<{ color: Texture; normal: Texture | null; rough: Texture | null }> {
  const at = folder.replace(/\/$/, '');
  const known = grounds.get(at);
  if (known) {
    return known;
  }
  const one = async (name: string, needed = false): Promise<Texture | null> => {
    try {
      const texture = await new TextureLoader().loadAsync(url(`${at}/${name}.jpg`));
      Object.assign(texture, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: 16, colorSpace: needed ? SRGBColorSpace : NoColorSpace });
      return texture;
    } catch {
      if (needed) {
        throw new Error(`There is no ground in ${at}: it needs a color.jpg. find kind ground brings one.`);
      }
      return null;
    }
  };
  const made = Promise.all([one('color', true), one('normal'), one('rough')]).then(([color, normal, rough]) => ({ color: color as Texture, normal, rough }));
  grounds.set(at, made);
  return made;
}

const FULL = `in vec3 position; out vec2 v; void main() { v = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
/** Adds one of the pictures to the sum. */
const ADD = `precision highp float; in vec2 v; out vec4 result; uniform sampler2D one; uniform float share; void main() { result = min(texture(one, v), vec4(40.)) * share; }`;
/** What is so bright that it shines over its edges. */
const BRIGHT = `precision highp float; in vec2 v; out vec4 result; uniform sampler2D sum; void main() { vec3 c = texture(sum, v).rgb; result = vec4(min(c * smoothstep(.55, 1.5, max(c.r, max(c.g, c.b))), vec3(12.)), 1.); }`;
/** From light to a picture: the back, the lens, film. Colours of screens and brands stay what they are, only the brightest give way. */
const FINISH = `precision highp float; in vec2 v; out vec4 result;
  uniform sampler2D sum, bright; uniform vec3 back, light; uniform float solid, exposure, contrast, bloom, grain, edge, fringe, time; uniform vec2 size;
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
    // A cheap lens: towards the edges the colours don't meet any more.
    if (fringe > 0.) { vec2 off = (v - .5) * dot(p, p) * fringe * .0065; c.r = texture(sum, v - off).r; c.b = texture(sum, v + off).b; }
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

/**
 * As if it was painted: each spot takes the colour of the quietest side round it, so areas run together and edges stay (Kuwahara's
 * filter, with the soft sectors of Kyprianidis, Kang and Döllner). What is sharp keeps its detail, what is far from there gets a broad brush.
 */
const PAINTED = `precision highp float; in vec2 v; out vec4 result; uniform sampler2D sum, shape; uniform vec2 size; uniform float brush, focus, known;
  void main() {
    float far = known > .5 ? texture(shape, v).w : 0.;
    float off = far > 0. ? smoothstep(.1, .55, abs(far - focus) / focus) : 1.;
    float reach = brush * size.y / 1080. * off;
    vec4 was = texture(sum, v);
    if (reach < 1.) { result = was; return; }
    vec4 mean[8]; vec3 square[8];
    for (int k = 0; k < 8; k++) { mean[k] = vec4(0.); square[k] = vec3(0.); }
    int r = int(ceil(reach));
    float flatly = 2. / reach, bow = (flatly + .836) / .3003;
    for (int y = -r; y <= r; y++) for (int x = -r; x <= r; x++) {
      vec2 p = vec2(x, y) / reach;
      if (dot(p, p) > 1.2) continue;
      vec3 c = sqrt(clamp(texture(sum, v + vec2(x, y) / size).rgb, 0., 4.));
      float w[8]; float all = 0.;
      for (int turn = 0; turn < 2; turn++) {
        vec2 q = turn == 0 ? p : .7071 * vec2(p.x - p.y, p.x + p.y);
        float a = flatly - bow * q.x * q.x, b = flatly - bow * q.y * q.y;
        vec4 side = max(vec4(0.), vec4(q.y + a, -q.x + b, -q.y + a, q.x + b)); side *= side;
        for (int k = 0; k < 4; k++) { w[k * 2 + turn] = side[k]; all += side[k]; }
      }
      float near = exp(-3.125 * dot(p, p)) / max(all, 1e-5);
      for (int k = 0; k < 8; k++) { float share = w[k] * near; mean[k] += vec4(c * share, share); square[k] += c * c * share; }
    }
    vec4 made = vec4(0.);
    for (int k = 0; k < 8; k++) {
      mean[k].rgb /= max(mean[k].w, 1e-5);
      vec3 spread = abs(square[k] / max(mean[k].w, 1e-5) - mean[k].rgb * mean[k].rgb);
      float quiet = 1. / (1. + pow(900. * (spread.r + spread.g + spread.b), 4.));
      made += vec4(mean[k].rgb * quiet, quiet);
    }
    vec3 c = made.rgb / max(made.w, 1e-9);
    result = vec4(mix(was.rgb, c * c, smoothstep(1., 2., reach)), was.a);
  }`;

export interface Drawn {
  /** Draws the studio as it is at a moment, with so many pictures, into a canvas of the page. shutter is how long it is open. */
  draw(canvas: HTMLCanvasElement, time: number, width: number, height: number, pictures: number, shutter: number): void;
  /** Winds the films on screens to a moment, paints the pages on them, and says whether there was anything to do. Everything else is there already. */
  ready(time: number): Promise<boolean>;
  /** Whether a page on a screen looks different by now, so that it has to be painted before anything is drawn. */
  stale(): boolean;
  /**
   * Where a point of a thing, or beside some of its parts, is in the picture: 0 to 1 from left and top, and how far off.
   * inside: a place on it, in its own metres, that goes wherever it goes.
   */
  where(time: number, shape: number, thing: number, names: string[], point: [number, number, number], inside?: Inside): { x: number; y: number; far: number; seen: boolean };
  /** How much of the picture what stands in the studio takes up at a moment, without ground and sky: of its surface, and of a coarse net over it, which also catches thin lines. 0 to 1. */
  cover(time: number, shape: number): { area: number; net: number };
  /** The parts of each thing by name, the movements it came with, and what of it was left out. */
  parts: string[][];
  clips: Array<Array<{ name: string; seconds: number }>>;
  left: string[][];
  /** What a part is called here, for a name its maker gave it. null when there is none. */
  called(thing: number, name: string): string | null;
  /** How big a thing or some of its parts are and where their middle is, from its foot, and where that is with it in a pose. */
  box(thing: number, names: string[]): { size: number[]; middle: number[] };
  /** Where the middle of a thing or its parts, or a place on them, is in the world when it stands like that. */
  spot(now: ThingNow, thing: number, names: string[], inside?: Inside): number[];
}

/** Builds a studio. It can be drawn once everything in it is here. */
export async function open(studio: Studio): Promise<Drawn> {
  const gl = machine();
  const look = studio.look in RIGS ? studio.look : 'soft';
  const own = RIGS[look];
  const { key: keyTone, rim: rimTone, air } = studio.lamps ?? {};
  const rig: Rig = { ...own, key: { ...own.key, color: keyTone ?? own.key.color }, rim: { ...own.rim, color: rimTone ?? own.rim.color }, sky: { ...own.sky, top: air ?? own.sky.top } };
  // Pictures for screens have to be here before the first frame that shows them. A film is wound for each screen it is on.
  const reels = new Map<string, Reel>();
  const pictures = new Map<string, Texture>();
  // A page is painted once, however many screens it is on.
  const pages = new Map<Shelf, Promise<Page>>();
  await Promise.all(studio.pictures.map(async ({ thing, part, src, shelf }) => {
    const name = `${thing} ${part} ${src}`;
    if (shelf) {
      if (!pages.has(shelf)) {
        pages.set(shelf, pageOf(shelf));
      }
      pictures.set(name, (await (pages.get(shelf) as Promise<Page>)).texture);
    } else if (MOVING.test(src)) {
      const reel = await reelOf(src);
      reels.set(name, reel);
      pictures.set(name, reel.texture);
    } else {
      pictures.set(name, await pictureOf(src));
    }
  }));
  const living = await Promise.all(pages.values());
  overPage.value = studio.back === null;
  const lined = studio.things.some(({ paints }) => paints?.some(({ lines }) => lines));
  const coming: Array<Promise<Thing>> = [];
  studio.things.forEach((spec, i) => {
    const mount = spec.rides === undefined ? Promise.resolve(null) : coming[spec.rides].then((thing) => ({ thing, spec: studio.things[spec.rides as number] }));
    coming.push(
      mount
        .then((one) => build(spec, (part, src) => pictures.get(`${i} ${part} ${src}`) as Texture, lined, new Set(studio.pictures.filter(({ thing }) => thing === i).map(({ part }) => part)), one))
        .catch((error: Error) => {
          throw new Error(spec.src ? `${spec.src} can't be opened: ${error.message}` : error.message);
        }),
    );
  });
  const things = await Promise.all(coming);
  const cutouts = things.flatMap(({ faces }) => [...faces.values()].filter(({ userData }) => userData.cutout).map(({ material }) => material as Material));
  const sky = studio.sky ? await skyOf(studio.sky) : null;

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

  /** A place on a thing or on some of its parts: where somebody said, or the middle of them. */
  const placeOn = (thing: number, names: string[], inside?: Inside): [number, number, number] => {
    if (Array.isArray(inside)) {
      return inside;
    }
    const { size, middle } = boxOf(thing, names);
    const at = [...middle] as [number, number, number];
    for (const [axis, way] of (inside ?? '').split(' ').flatMap((side) => (SIDES[side] ? [SIDES[side]] : []))) {
      at[axis] += (size[axis] / 2) * way;
    }
    return at;
  };

  const scene = new Scene();
  scene.environment = sky ? sky.room : roomOf(look);
  things.forEach(({ holder }, i) => (studio.things.some(({ rides }) => rides === i) ? null : scene.add(holder)));
  const dusts = (studio.dust ?? []).map(({ from, to, grain, blocks, lift, count }, n): Dust => {
    const grains = (i: number, seed: number): ReturnType<typeof scattered> => scattered(things[i].bodies.map(({ base }) => base), things[i].holder, count, seed, colourOf(studio.things[i].paints?.[0]));
    const made = dustOf(grains(from, n * 2 + 3), grains(to, n * 2 + 4), { grain, blocks, lift });
    scene.add(made.mesh);
    return made;
  });
  const [key, around, rim, fill] = [new DirectionalLight(), new DirectionalLight(), new DirectionalLight(), new AmbientLight(0xffffff, 0)];
  for (const [lamp, pixels] of [[key, 2048], [around, 1024]] as const) {
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(pixels, pixels);
    lamp.shadow.radius = 1.6;
    lamp.shadow.bias = -0.0006;
    lamp.shadow.normalBias = 0.014;
  }
  scene.add(key, key.target, around, around.target, rim, rim.target, fill);
  // A screen that is on lights what stands around it.
  const panels = things.flatMap(({ faces }) => [...faces.values()].filter((mesh) => mesh.userData.panel)).length + studio.pictures.length;
  const shining = Array.from({ length: Math.min(3, panels) }, () => new SpotLight(0xffffff, 0, 0, 1.5, 1, 2));
  shining.forEach((lamp) => scene.add(lamp, lamp.target));

  const seeThrough = studio.back === null;
  const back = new Color(studio.back ?? '#000000');
  // What is far off goes over into the air.
  const fog = new Fog(back.getHex(), 1, 2);
  scene.fog = null;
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
  const laid = studio.ground ? await groundOf(studio.ground.folder) : null;
  if (laid && studio.ground) {
    // A real ground. Far off it goes over into the back, or lets the sky be seen.
    const { tile } = studio.ground;
    const material = new MeshStandardMaterial({ map: laid.color, normalMap: laid.normal, roughnessMap: laid.rough, roughness: 1, metalness: 0, transparent: true });
    for (const texture of [laid.color, laid.normal, laid.rough]) {
      texture?.repeat.set(80 / tile, 80 / tile);
    }
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { reach });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 floorAt;').replace('#include <project_vertex>', '#include <project_vertex>\nfloorAt = (modelMatrix * vec4(transformed, 1.)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 floorAt; uniform vec3 reach;')
        .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\niblIrradiance *= .1;')
        .replace('#include <opaque_fragment>', `diffuseColor.a = 1. - smoothstep(reach.z * ${sky ? '2.4' : '.9'}, reach.z * ${sky ? '6.' : '2.6'}, length(floorAt.xz - reach.xy));\n#include <opaque_fragment>`);
    };
    floor = new Mesh(new PlaneGeometry(80, 80).rotateX(-Math.PI / 2), material);
    floor.receiveShadow = true;
    floor.renderOrder = -1;
    scene.add(floor);
  } else if (studio.floor !== 'none') {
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

  // What stands on the ground is seen before it, also from inside when it is cut open.
  if (floor) {
    Object.assign(floor.material, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 24 });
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
  // For lines: what is seen once more, as shapes and pens, and then the picture with the lines in it.
  const shapes = lined ? new WebGLRenderTarget(16, 16, { type: HalfFloatType, count: 2, minFilter: NearestFilter, magFilter: NearestFilter }) : null;
  const inked = lined ? new WebGLRenderTarget(16, 16, { type: HalfFloatType, depthBuffer: false }) : null;
  const draw = shapes ? pass(DRAW_LINES, { one: { value: one.texture }, shape: { value: shapes.textures[0] }, pen: { value: shapes.textures[1] }, size: { value: new Vector2(1, 1) }, wobble: { value: studio.wobble ?? 0 }, tick: { value: 0 } }) : null;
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
    ...Object.fromEntries(['exposure', 'contrast', 'bloom', 'grain', 'edge', 'fringe', 'time'].map((name) => [name, { value: 0 }])),
  });
  const canvas1 = new WebGLRenderTarget(16, 16, { type: HalfFloatType, depthBuffer: false });
  const paintedOver = pass(PAINTED, { sum: { value: sum.texture }, shape: { value: shapes?.textures[0] ?? null }, size: { value: new Vector2(1, 1) }, brush: { value: 0 }, focus: { value: 1 }, known: { value: shapes ? 1 : 0 } });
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
  const [eye, aim, side, up, away, spot, turned, step, hinged] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Matrix4(), new Matrix4(), new Matrix4()];

  /** What was drawn last, and whether a page or a film on a screen has changed since. */
  const drawn = { sign: '', count: 0, touched: true };
  /** Everything about a moment in a word. Two moments with the same one look the same. */
  const signed = (now: Moment): string =>
    JSON.stringify({ ...now, acting: now.things.map(({ host }, i) => (typeof host === 'number' ? things[i].host?.sign(host) : 0)) }, (name, value: unknown) =>
      name === 'host' ? undefined : typeof value === 'number' ? Math.round(value * 1e5) : value instanceof Float32Array ? Array.from(value, (one) => Math.round(one * 1e4)).join() : value);

  const put = ({ things: now }: Pick<Moment, 'things'>): void => now.forEach(set);
  /** Puts one thing where it is now, and its parts, paints and pieces. */
  const set = (now: ThingNow, i: number): void => {
      const { pose, parts, screens, apart, hidden } = now;
      const { holder, parts: known, faces, lift, moves: player } = things[i];
      holder.visible = !hidden;
      holder.position.set(pose.x, pose.y + lift, pose.z);
      holder.rotation.set(radians(pose.rx), radians(pose.ry), radians(pose.rz), 'YXZ');
      holder.scale.setScalar(Math.max(1e-4, pose.scale));
      if (now.way) {
        things[i].line?.put(now.way);
        return;
      }
      if (now.field) {
        things[i].field?.put(now.field.high, now.field.tint, now.field.size, now.field.aside);
        return;
      }
      if (typeof now.host === 'number') {
        things[i].host?.put(now.host);
      }
      if (player && now.play) {
        play(things[i], now.play);
      }
      const moves = new Map<string, Matrix4>();
      for (const { names, hinge, pose: own } of parts) {
        // Round the hinge, then along, in metres of the thing.
        const { size, middle } = boxOf(i, names);
        const [hx, hy, hz] = middle.map((value, k) => value + size[k] * hinge[k]);
        step.makeRotationFromEuler(new Euler(radians(own.rx), radians(own.ry), radians(own.rz), 'YXZ')).scale(spot.setScalar(Math.max(1e-4, own.scale)));
        const move = new Matrix4().makeTranslation(hx + own.x, hy + own.y, hz + own.z).multiply(step).multiply(hinged.makeTranslation(-hx, -hy, -hz));
        for (const name of names) {
          const before = moves.get(name);
          moves.set(name, before ? move.clone().multiply(before) : move);
        }
      }
      for (const [name, part] of things[i].host ? [] : known) {
        const move = moves.get(name);
        if (part.node.matrixAutoUpdate || (!move && !apart && !part.node.userData.moved)) {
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
        if (mesh?.userData.cutout) {
          continue;
        }
        if (mesh && texture && studio.things[i].kind === 'card') {
          ([mesh.material].flat()[0] as MeshPhysicalMaterial).emissiveMap = texture;
        } else if (mesh && texture) {
          dress(mesh, texture, studio.things[i].gloss, things[i].touch);
        }
      }
      const poses = new Map(parts.flatMap(({ names, pose: own }) => names.map((name) => [name, own] as const)));
      for (const [name, mesh] of faces) {
        const own = poses.get(name)?.glow ?? (name === 'card' ? (now.page ?? 1) : 1);
        const edge = mesh.userData.edge as Mesh | undefined;
        if (edge) {
          const much = poses.get(name)?.edge ?? 0;
          edge.visible = much > 0.002;
          Object.assign(edge.material, { emissiveIntensity: much * 1.8, opacity: Math.min(1, much * 1.5) });
        }
        for (const material of [mesh.material].flat() as MeshPhysicalMaterial[]) {
          if (material.userData.glows || mesh.userData.panel) {
            material.emissiveIntensity = pose.glow * own * ((material.userData.glows as number | undefined) ?? 1);
          }
        }
      }
      wear(things[i], now, studio.things[i], studio.floor !== 'none' || Boolean(studio.ground));
  };

  /** From where a part was at rest to where it is now, in the world. */
  const carried = (thing: number, name: string): Matrix4 => {
    const part = things[thing].parts.get(name);
    return part ? turned.copy(part.home).multiply(part.rest).invert().premultiply(part.node.matrixWorld) : turned.copy(things[thing].holder.matrixWorld);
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
        const { middle, right, up: high, front, tint, power = 1 } = one.mesh.userData.panel as Panel;
        const [material] = [one.mesh.material].flat() as MeshPhysicalMaterial[];
        one.mesh.updateWorldMatrix(true, false);
        const at = (much: number, target: Vector3): Vector3 => target.copy(middle).addScaledVector(right, a - 0.5).addScaledVector(high, b - 0.5).applyMatrix4(one.mesh.matrixWorld).addScaledVector(spot.copy(front).transformDirection(one.mesh.matrixWorld), much);
        at(0.02, lamp.position);
        at(1, lamp.target.position);
        const size = one.mesh.getWorldScale(new Vector3());
        lamp.intensity = right.length() * high.length() * size.x * size.y * material.emissiveIntensity * power;
        lamp.color.copy(tint ?? tintOf(material.emissiveMap as Texture));
      }
    });
  };

  return {
    parts: things.map(({ parts }) => [...parts.keys()]),
    box: boxOf,
    clips: things.map(({ clips }) => clips),
    left: things.map(({ left }) => left),
    called: (thing, name) => (things[thing].parts.has(name) ? name : (things[thing].also.get(name) ?? null)),
    spot(now, thing, names, inside) {
      set(now, thing);
      const { holder, lift } = things[thing];
      holder.updateMatrixWorld(true);
      const [x, y, z] = placeOn(thing, names, inside);
      return new Vector3(x, y - (names.length ? 0 : lift), z).applyMatrix4(names.length ? carried(thing, names[0]) : holder.matrixWorld).toArray();
    },
    async ready(time) {
      const wound = await Promise.all(studio.at(time).things.flatMap(({ screens }, i) => screens.map(({ part, src, time: at }) => {
        const reel = reels.get(`${i} ${part} ${src}`);
        return reel ? wind(reel, at) : false;
      })));
      const painted = await Promise.all(living.map(async (page) => {
        const fresh = await page.paint();
        if (fresh) {
          tints.delete(page.texture);
        }
        return fresh;
      }));
      const changed = wound.some(Boolean) || painted.some(Boolean);
      drawn.touched ||= changed;
      return changed;
    },
    stale: () => living.some((page) => page.stale()),
    where(time, shape, thing, names, point, inside) {
      const now = studio.at(time);
      put(now);
      frame(now.camera, shape);
      const { holder, parts, lift } = things[thing];
      holder.updateWorldMatrix(true, true);
      const aside = holder.localToWorld(new Vector3(...point)).sub(holder.localToWorld(new Vector3()));
      const at = parts.has(names[0])
        ? // Beside the middle of the parts, or a place on them, wherever they have gone.
          new Vector3(...placeOn(thing, names, inside)).applyMatrix4(carried(thing, names[0])).add(aside)
        : inside
          ? holder.localToWorld(new Vector3(...placeOn(thing, [], inside)).sub(new Vector3(0, lift, 0))).add(aside)
          : holder.localToWorld(new Vector3(point[0], point[1] - lift, point[2]));
      const far = at.clone().applyMatrix4(camera.matrixWorldInverse).z;
      at.project(camera);
      return { x: at.x / 2 + 0.5, y: 0.5 - at.y / 2, far: -far, seen: far < 0 && holder.visible };
    },
    cover(time, shape) {
      const [wide, high, cell] = [480, 270, 10];
      const small = new WebGLRenderTarget(wide, high);
      const now = studio.at(time);
      put(now);
      frame(now.camera, shape);
      const [air, backdrop] = [scene.fog, scene.background];
      Object.assign(scene, { fog: null, background: null });
      if (floor) {
        floor.visible = false;
      }
      gl.setRenderTarget(small);
      gl.setViewport(0, 0, wide, high);
      wipe();
      gl.render(scene, camera);
      const pixels = new Uint8Array(wide * high * 4);
      gl.readRenderTargetPixels(small, 0, 0, wide, high, pixels);
      Object.assign(scene, { fog: air, background: backdrop });
      if (floor) {
        floor.visible = true;
      }
      small.dispose();
      let area = 0;
      const net = new Set<number>();
      for (let i = 0; i < wide * high; i++) {
        // What shines or is thin glass covers little, and is there all the same.
        if (Math.max(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2], pixels[i * 4 + 3]) > 20) {
          area++;
          net.add(Math.floor(Math.floor(i / wide) / cell) * (wide / cell) + Math.floor((i % wide) / cell));
        }
      }
      return { area: area / (wide * high), net: net.size / ((wide / cell) * (high / cell)) };
    },
    draw(canvas, time, width, height, count, shutter) {
      if (one.width !== width || one.height !== height) {
        one.setSize(width, height);
        sum.setSize(width, height);
        drawn.touched = true;
        halo.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
        mirror?.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
      }
      if (shapes && (shapes.width !== width || shapes.height !== height)) {
        shapes.setSize(width, height);
        inked?.setSize(width, height);
      }
      if (gl.domElement.width < width || gl.domElement.height < height) {
        gl.setSize(Math.max(gl.domElement.width, width), Math.max(gl.domElement.height, height), false);
      }
      let now = studio.at(time);
      // What stands still isn't drawn again: a pose that is held, a camera at rest. Only the grain of the film goes on.
      const [opens, shuts] = [studio.at(Math.max(0, time - shutter / 2)), studio.at(time + shutter / 2)].map(signed);
      const sign = opens === shuts ? `${opens} ${studio.wobble ? Math.floor(time * 8) : ''}` : '';
      const still = Boolean(sign) && sign === drawn.sign && count <= drawn.count && !drawn.touched;
      if (!still) {
        gl.setRenderTarget(sum);
        gl.setViewport(0, 0, width, height);
        wipe();
      }
      Object.assign(drawn, { sign, count: still ? drawn.count : count, touched: false });
      aspect.value = width / height;
      spill.value = 0;
      haze.value.copy(back).lerp(new Color('#ffffff'), 0.06).multiplyScalar(0.55 * now.light.fill * (look === 'soft' || look === 'sun' ? 0.2 : 1));
      for (let i = 0; i < (still ? 0 : count); i++) {
        const chance = (base: number): number => (count === 1 ? 0.5 : spread(i, base));
        // The shutter is open for a while, and things move meanwhile.
        now = studio.at(Math.max(0, time + (chance(2) - 0.5) * shutter));
        put(now);
        cutouts.forEach((material) => (material.alphaTest = measure(i, count)));
        const { camera: lens, light } = now;
        dusts.forEach((dust, n) => {
          const { from, to } = (studio.dust ?? [])[n];
          const share = now.dust[n] ?? 0;
          dust.mesh.visible = share > 0 && share < 1;
          if (dust.mesh.visible) {
            dust.place(share, things[from].holder.matrixWorld, things[to].holder.matrixWorld);
          }
        });
        if (i === 0 && light.wall > 0) {
          haze.value.add(wallTone().multiplyScalar(0.12 * light.wall));
          spill.value = 0.55 * Math.min(1, light.wall);
        }
        frame(lens, width / height, count === 1 ? [0, 0] : disk(chance(3), chance(5)));
        // Each thing knows from where it is seen: that tells the inside of a cut from the back of a leaf.
        things.forEach(({ touch }) => touch.eyeIn.value.copy(camera.position).applyMatrix4(touch.intoThing.value));
        camera.setViewOffset(width, height, chance(7) - 0.5, chance(11) - 0.5, width, height);
        camera.updateProjectionMatrix();

        const spin = radians(light.turn);
        const lampAt = (at: [number, number, number], soft: number, a: number, b: number): Vector3 => {
          const [dx, dy] = disk(a, b);
          spot.set(at[0] * Math.cos(spin) + at[2] * Math.sin(spin), at[1], -at[0] * Math.sin(spin) + at[2] * Math.cos(spin));
          return spot.add(new Vector3(dx * soft, dy * soft * 0.6, -dx * soft * 0.7)).normalize().multiplyScalar(14);
        };
        const tint = new Color(1 + light.warm * 0.22, 1, 1 - light.warm * 0.3);
        const middle = new Vector3(lens.tx, Math.max(0.6, lens.ty * 0.6), lens.tz);
        const far = Math.min(9, Math.max(2.2, eye.distanceTo(aim) * 0.9));
        keyFrom.value.set(...rig.key.at).applyAxisAngle(upright, spin).normalize();
        rimFrom.value.set(...rig.rim.at).applyAxisAngle(upright, spin).normalize();
        tall.value = height;
        lampColors.key.value.set(rig.key.color).multiply(tint).multiplyScalar(Math.min(1.6, light.key));
        lampColors.rim.value.set(rig.rim.color).multiplyScalar(light.rim);
        scene.fog = light.fog > 0 && !seeThrough ? fog : null;
        fog.near = eye.distanceTo(aim) * (1.5 - 0.9 * Math.min(1, light.fog));
        fog.far = eye.distanceTo(aim) * (1.5 + 5 / Math.max(0.05, light.fog));
        reach.value.set(lens.tx, lens.tz, far);
        for (const lamp of [key, around]) {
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
        around.position.copy(middle).add(spot.set(Math.cos(round) * flatness, h, Math.sin(round) * flatness).multiplyScalar(14));
        around.target.position.copy(middle);
        around.color.copy(low).lerp(high, h);
        around.intensity = everywhere;
        if (sky) {
          // Under a real sky each picture has the light come from another place of it, the bright ones most often.
          sky.lamp(chance(19), chance(23), spot, around.color);
          spot.applyAxisAngle(upright, radians(light.skyTurn));
          around.position.copy(middle).addScaledVector(spot, 14);
          around.intensity = light.fill * Math.PI * 1.15;
          scene.environmentRotation.y = radians(light.skyTurn);
          scene.background = light.skyShown > 0 && !seeThrough ? sky.picture : null;
          scene.backgroundRotation.y = scene.environmentRotation.y;
          // Photographs of places differ a hundredfold in how bright they are.
          scene.backgroundIntensity = sky.shown * light.skyShown * light.fill;
        }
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
        scene.environmentIntensity = sky ? (1.15 / Math.max(1e-9, sky.power * Math.PI * 2)) * light.fill : 0.55 + 0.45 * light.fill;
        if (!sky) {
          scene.environmentRotation.y = spin;
        }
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
        if (shapes && inked && draw) {
          // The same once more for the lines: only what has a pen is seen now.
          const [air, backdrop] = [scene.fog, scene.background];
          Object.assign(scene, { fog: null, background: null });
          camera.layers.set(1);
          gl.setRenderTarget(shapes);
          gl.setViewport(0, 0, width, height);
          wipe();
          gl.render(scene, camera);
          camera.layers.set(0);
          Object.assign(scene, { fog: air, background: backdrop });
          draw.uniforms.size.value.set(width, height);
          draw.uniforms.tick.value = Math.floor(time * 8);
          render(draw, inked, width, height);
          add.uniforms.one.value = inked.texture;
        }
        add.uniforms.share.value = 1 / count;
        render(add, sum, width, height);
      }
      const { light, camera: lens } = now;
      let all = sum.texture;
      if ((light.brush ?? 0) > 0) {
        if (canvas1.width !== width || canvas1.height !== height) {
          canvas1.setSize(width, height);
        }
        if (!still) {
          paintedOver.uniforms.size.value.set(width, height);
          Object.entries({ brush: light.brush, focus: lens.focus }).forEach(([name, value]) => (paintedOver.uniforms[name].value = value));
          render(paintedOver, canvas1, width, height);
        }
        all = canvas1.texture;
      }
      bright.uniforms.sum.value = all;
      finish.uniforms.sum.value = all;
      render(bright, halo, halo.width, halo.height);
      Object.entries({ exposure: light.exposure, contrast: light.contrast, bloom: light.bloom, grain: light.grain, edge: light.edge, fringe: light.fringe ?? 0, time }).forEach(([name, value]) => (finish.uniforms[name].value = value));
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
