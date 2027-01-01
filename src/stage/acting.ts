// How a host acts. Measured on drawn figures that are good to watch: a pose stands still for half a second or a whole one,
// the way to the next takes two or three frames, and it is there on the word that matters. So there are poses, and a spring
// between them that goes a little too far and comes back. talk() reads the words that are spoken and gives him a pose for
// those that mean something: wide arms for "everything", two fingers close together for "tiny".
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

type Three = [number, number, number];

/** How many points the lids of an eye have. The one in the middle is its middle. */
export const FACE_POINTS = 21;

export interface Brows {
  high: [number, number];
  slant: [number, number];
  bow: number;
  thick: number;
}
export interface Face {
  /** The upper and the lower line of each eye, in halves of its height, and how wide it is. */
  eyes: Array<{ up: number[]; low: number[]; wide: number }>;
  brows: Brows;
  /** How much light is in them. */
  shine: number;
  /** For those who have a mouth: how it is bent (1 laughs, -1 is sad), how wide it is, how far open. */
  mouth: Three;
}
export interface Hand {
  /** The middle of the palm. Its fingers go along its y, its palm looks along its z. */
  at: Vector3;
  turn: Quaternion;
  curls: Three;
  spread: number;
  /** How far the thumb stands off, and how much it lies over the palm. */
  thumb: [number, number];
  elbow: Vector3;
  /** It holds something: then it is there and nowhere else, whoever's hand it is. */
  exact?: boolean;
}
export interface Foot {
  at: Vector3;
  turn: Quaternion;
  exact?: boolean;
}
/** Where everything of him is, in shares of his height, from between his feet. */
export interface State {
  hips: Vector3;
  pelvis: Quaternion;
  chest: Quaternion;
  neck: Vector3;
  head: Quaternion;
  headAt: Vector3;
  raise: [number, number];
  hands: [Hand, Hand];
  feet: [Foot, Foot];
  knees: [Vector3, Vector3];
  face: Face;
  /** Where his eyes go on his face, -1 to 1 each way. */
  looking: [number, number];
}

type Spot = (time: number) => Three;
export interface Act {
  at: number;
  do: 'pose' | 'face' | 'look' | 'stand' | 'talk' | 'walk';
  name?: string;
  /** The hand that does it, as seen in the picture: left or right. */
  hand?: string;
  /** A place in the studio: what he points at, takes, or looks at. */
  to?: Spot | null;
  /** How long the way there takes. Nothing said: three frames, and he is there on the moment. */
  seconds?: number;
  /** stand: how high the seat is, in shares of his height. */
  seat?: number;
  /** walk: in how many steps, and where he stands in the studio at a moment. */
  steps?: number;
  path?: Spot;
  /** talk: the words with their times, until when, and how lively he is from 0 to 1. */
  words?: Array<[string, number, number]>;
  until?: number;
  lively?: number;
  seed?: number;
  own?: boolean;
}

type HandSpec = [frame: 'chest' | 'head' | 'hips', at: Three, fingers: Three, palm: Three, grip: string, elbow?: Three];
interface PoseSpec {
  /** right is the hand that does something. left: 'same' does the same. Who isn't named rests. */
  right?: HandSpec;
  left?: HandSpec | 'same';
  /** Forward, to the right, and turned to the right, in degrees. The head's are on top of that. */
  lean?: Three;
  head?: Three;
  raise?: number;
  up?: number;
  /** His feet leave the ground, the left one and the right one: somebody who means it does so with all of him. */
  kick?: [number, number];
  /** Looks past you: to the right and up, in degrees. */
  gaze?: [number, number];
  face?: string;
  /** What keeps moving in it: a hand that waves, a finger, both hands round each other. */
  wave?: { what: 'hand' | 'head' | 'roll' | 'shake'; much: number; often: number };
  /** His arm goes to a place, or his foot. */
  aims?: 'point' | 'grab' | 'foot';
}

const GRIPS: Record<string, { curls: Three; spread: number; thumb: [number, number] }> = {
  open: { curls: [0.06, 0.04, 0.09], spread: 0.27, thumb: [0.98, 0] },
  flat: { curls: [0.02, 0.01, 0.03], spread: 0.05, thumb: [0.42, 0.1] },
  soft: { curls: [0.3, 0.36, 0.43], spread: 0.09, thumb: [0.62, 0.25] },
  point: { curls: [0, 1, 1], spread: 0.02, thumb: [0.5, 0.95] },
  fist: { curls: [1, 1, 1], spread: 0, thumb: [0.55, 1] },
  grab: { curls: [0.52, 0.48, 0.52], spread: 0.17, thumb: [0.9, 0.6] },
  two: { curls: [0, 0, 1], spread: 0.28, thumb: [0.5, 1] },
  three: { curls: [0, 0, 0], spread: 0.25, thumb: [0.45, 1] },
  thumb: { curls: [1, 1, 1], spread: 0, thumb: [1.5, 0] },
  pinch: { curls: [0.56, 0.24, 0.16], spread: 0.12, thumb: [0.5, 0.62] },
};

export const POSES: Record<string, PoseSpec> = {
  rest: {},
  explain: { right: ['chest', [0.155, -0.15, 0.2], [0.35, 0.3, 1], [-0.25, 1, 0.15], 'open'], left: 'same', lean: [9, 0, 0], head: [-3, 0, 0] },
  offer: { right: ['chest', [0.225, -0.1, 0.17], [0.85, 0.28, 0.7], [-0.1, 1, 0.2], 'open'], lean: [5, 6, 15], head: [-2, 10, -8] },
  point: { aims: 'point', lean: [4, 0, 0] },
  grab: { aims: 'grab', lean: [0, 0, 0] },
  foot: { aims: 'foot', lean: [-12, 4, 0], head: [6, -4, 0] },
  you: { right: ['chest', [0.125, 0.0, 0.31], [-0.34, 0.16, 1], [-0.25, -1, 0.1], 'point', [0.9, -0.8, 0]], lean: [15, -4, -14], head: [-7, -9, 5] },
  me: { right: ['chest', [0.02, -0.115, 0.1], [-1, 0.25, 0.08], [0, 0, -1], 'flat', [1, -0.5, 0.1]], lean: [-7, 3, 0], head: [-3, 9, 0] },
  shrug: { right: ['chest', [0.215, -0.08, 0.12], [0.9, 0.28, 0.45], [-0.05, 1, 0.35], 'open', [0.5, -0.8, -0.5]], left: 'same', raise: 0.03, lean: [-6, 3, 0], head: [1, 17, 0], face: 'puzzled' },
  think: { right: ['head', [0.045, -0.155, 0.128], [-0.35, 0.9, -0.05], [-0.25, 0, -1], 'point', [0.5, -1, 0.2]], left: ['chest', [0.03, -0.215, 0.12], [1, 0.08, 0.15], [0, 1, 0.2], 'soft'], lean: [5, 7, 0], head: [-5, 9, 8], gaze: [26, 22], face: 'think' },
  idea: { right: ['chest', [0.17, 0.125, 0.13], [0.05, 1, 0.12], [-0.35, 0, 1], 'point', [0.8, -0.8, -0.1]], lean: [-8, -6, -5], head: [-7, -8, 0], up: 0.01, kick: [0.05, 0], face: 'wide' },
  wide: { right: ['chest', [0.325, 0.06, 0.1], [0.95, 0.5, 0.2], [-0.25, 0.1, 1], 'open', [0.3, -1, -0.2]], left: 'same', lean: [-11, 0, 0], head: [-8, 0, 0], kick: [0.08, 0.05], face: 'happy' },
  // So small: two hands with hardly anything between them, and he looks at it.
  small: { right: ['chest', [0.041, -0.02, 0.24], [-0.02, 0.55, 0.8], [-1, 0, 0.1], 'flat', [1, -0.75, 0]], left: 'same', lean: [14, 0, 0], head: [5, -10, 0], gaze: [0, -16], face: 'squint' },
  stop: { right: ['chest', [0.105, -0.005, 0.295], [0.04, 1, 0.02], [0, 0, 1], 'flat', [0.8, -0.7, 0]], lean: [-9, 3, -8], head: [-1, 4, 4], face: 'firm' },
  no: { right: ['chest', [0.13, 0.03, 0.215], [0, 1, 0.1], [-0.12, 0, 1], 'point', [0.8, -0.8, 0]], lean: [7, -4, 0], head: [1, -6, 0], face: 'firm', wave: { what: 'hand', much: 21, often: 3.1 } },
  yes: { right: ['chest', [0.14, -0.02, 0.25], [-0.3, 0.05, 1], [-1, 0, -0.25], 'thumb', [0.8, -0.8, 0]], lean: [6, 5, 0], head: [2, 11, 0], face: 'happy' },
  cheer: { right: ['chest', [0.215, 0.265, 0.06], [0.3, 1, 0], [-0.25, 0, 1], 'fist', [1, -0.2, 0]], left: 'same', lean: [-13, 0, 0], head: [-10, 0, 0], up: 0.02, kick: [0.14, 0.1], face: 'happy' },
  despair: { right: ['head', [0.128, 0.055, 0.06], [-0.45, 0.9, -0.15], [-1, -0.1, -0.35], 'open', [1, -0.3, 0.35]], left: 'same', lean: [24, 0, 0], head: [14, 0, 0], face: 'shut' },
  facepalm: { right: ['head', [0.03, 0.012, 0.15], [-0.45, 0.9, 0], [0, 0, -1], 'flat', [0.8, -0.8, 0.2]], lean: [13, 5, 0], head: [12, 6, 0], face: 'shut' },
  chop: { right: ['chest', [0.055, -0.125, 0.25], [-0.3, -0.12, 1], [-1, 0, 0], 'flat'], left: ['chest', [-0.05, -0.19, 0.21], [0.55, 0.05, 0.85], [0.1, 1, 0], 'flat'], lean: [13, 0, -4], head: [-4, 0, 0], face: 'firm' },
  weigh: { right: ['chest', [0.19, -0.03, 0.19], [0.35, 0.25, 1], [-0.1, 1, 0.15], 'open'], left: ['chest', [-0.19, -0.17, 0.19], [-0.35, 0.1, 1], [0.1, 1, 0.15], 'open'], lean: [3, -9, 0], head: [0, -8, 0], face: 'puzzled' },
  whisper: { right: ['head', [0.125, -0.085, 0.13], [-0.1, 0.95, 0.35], [-1, 0, 0.4], 'flat', [0.7, -1, 0]], lean: [21, -6, 0], head: [-5, 10, -9], face: 'open' },
  crossed: { right: ['chest', [-0.085, -0.135, 0.11], [-1, 0.2, -0.2], [0, -0.3, -1], 'soft', [0.9, -0.5, 0.2]], left: ['chest', [0.08, -0.165, 0.13], [1, 0.16, -0.1], [0, -0.3, -1], 'soft', [-0.9, -0.5, 0.2]], lean: [-10, 0, 0], head: [5, 5, 0], face: 'firm' },
  hips: { right: ['hips', [0.118, 0.05, 0.02], [-0.5, -0.35, 0.75], [-1, 0.15, -0.2], 'soft', [1, 0.1, -0.5]], left: 'same', lean: [-6, 4, 0], head: [-1, 6, 0] },
  wave: { right: ['chest', [0.215, 0.18, 0.11], [0.12, 1, 0.05], [0, 0, 1], 'open', [0.9, -0.6, 0]], lean: [-3, -6, 0], head: [-2, -9, 0], face: 'happy', wave: { what: 'hand', much: 24, often: 2.4 } },
  one: { right: ['chest', [0.155, 0.06, 0.2], [0, 1, 0.08], [0, 0, 1], 'point', [0.8, -0.8, 0]], lean: [5, 5, 0], head: [-1, -6, 0] },
  two: { right: ['chest', [0.155, 0.06, 0.2], [0, 1, 0.08], [0, 0, 1], 'two', [0.8, -0.8, 0]], lean: [5, -3, 0], head: [-1, 6, 0] },
  three: { right: ['chest', [0.155, 0.06, 0.2], [0, 1, 0.08], [0, 0, 1], 'three', [0.8, -0.8, 0]], lean: [5, 5, 0], head: [-1, -6, 0] },
  lean: { right: ['chest', [0.038, -0.215, 0.215], [-0.55, 0, 0.85], [-0.7, -0.5, -0.4], 'soft'], left: ['chest', [-0.032, -0.235, 0.2], [0.55, 0, 0.85], [0.7, -0.5, -0.4], 'soft'], lean: [26, 0, 0], head: [-13, 4, 0] },
  roll: { right: ['chest', [0.085, -0.1, 0.22], [-0.9, 0.1, 0.4], [0, 0, -1], 'soft'], left: ['chest', [-0.085, -0.15, 0.22], [0.9, 0.1, 0.4], [0, 0, -1], 'soft'], lean: [8, 3, 0], head: [-2, 6, 0], wave: { what: 'roll', much: 0.05, often: 1.6 } },
  listen: { right: ['head', [0.158, 0.012, 0.022], [0.12, 1, 0.12], [-0.25, 0, 1], 'flat', [1, -0.5, -0.1]], lean: [6, 11, 0], head: [0, 11, -16], gaze: [-20, 0], face: 'open' },
  up: { right: ['chest', [0.135, 0.24, 0.11], [0.1, 1, 0.12], [-0.35, 0, 1], 'point', [0.9, -0.6, 0]], lean: [-9, 4, 0], head: [-6, -5, 0], gaze: [5, 40], face: 'wide' },
  down: { right: ['chest', [0.115, -0.265, 0.215], [-0.02, -1, 0.3], [-0.3, -0.25, -1], 'point', [1, 0.1, -0.3]], lean: [14, 0, 0], head: [2, 7, 0], gaze: [3, -38], face: 'open' },
  // He taps on his wrist.
  time: { right: ['chest', [0.062, -0.058, 0.245], [-0.72, -0.62, -0.1], [-0.3, -0.4, -0.9], 'point', [1, -0.2, 0]], left: ['chest', [0.05, -0.135, 0.19], [1, 0.1, 0.12], [0.05, -1, 0.2], 'fist', [-0.9, -0.5, 0.1]], lean: [8, 0, 0], head: [3, -7, 0], gaze: [-2, -26], face: 'puzzled' },
  phone: { right: ['head', [0.148, -0.055, 0.03], [-0.12, 1, 0.1], [-1, 0, 0.1], 'grab', [1, -0.7, 0]], lean: [3, 7, 0], head: [0, 12, -6], gaze: [-12, 4], face: 'open' },
  cold: { right: ['chest', [-0.105, -0.085, 0.095], [-1, 0.45, -0.25], [0, -0.2, -1], 'flat', [0.8, -0.8, 0.3]], left: ['chest', [0.105, -0.115, 0.115], [1, 0.45, -0.2], [0, -0.2, -1], 'flat', [-0.8, -0.8, 0.3]], raise: 0.028, lean: [13, 0, 0], head: [7, 0, 0], face: 'sad', wave: { what: 'shake', much: 0.0045, often: 11 } },
  hot: { right: ['head', [0.165, 0.005, 0.14], [0, 1, 0.15], [-1, 0, -0.25], 'flat', [0.9, -0.8, 0]], lean: [-9, -5, 0], head: [-7, -7, 0], face: 'bored', wave: { what: 'hand', much: 20, often: 3.6 } },
  sleep: { right: ['head', [0.078, -0.128, 0.07], [-0.8, 0.6, 0], [-0.55, -0.7, -0.15], 'flat', [0.9, -0.8, 0.2]], left: ['head', [0.02, -0.15, 0.085], [-0.1, 0.95, 0], [0.6, 0.5, -0.4], 'flat', [-0.8, -0.8, 0.3]], lean: [5, 9, 0], head: [6, 17, 0], face: 'shut' },
  strong: { right: ['chest', [0.255, 0.1, 0.03], [-0.55, 0.85, 0.15], [-0.85, -0.4, -0.2], 'fist', [1, -0.55, 0]], left: 'same', lean: [-9, 0, 0], head: [2, 0, 0], face: 'firm' },
  love: { right: ['chest', [0.03, -0.1, 0.108], [-1, 0.35, 0.05], [0, 0, -1], 'flat', [0.9, -0.8, 0.1]], left: ['chest', [-0.02, -0.125, 0.1], [1, 0.3, 0.05], [0, 0, -1], 'flat', [-0.9, -0.8, 0.1]], lean: [-5, 5, 0], head: [-2, 12, 0], face: 'happy' },
  money: { right: ['chest', [0.15, 0.0, 0.225], [-0.05, 0.95, 0.35], [-0.35, 0.1, 1], 'pinch', [0.9, -0.8, 0]], lean: [6, 5, -4], head: [-2, 8, 3], face: 'squint', wave: { what: 'hand', much: 9, often: 4.5 } },
  push: { right: ['chest', [0.1, -0.03, 0.325], [0.05, 1, -0.05], [0, 0, 1], 'flat', [1, -0.4, 0]], left: 'same', lean: [17, 0, 0], head: [-7, 0, 0], face: 'firm' },
  search: { right: ['head', [0.07, 0.082, 0.15], [-1, 0.1, -0.1], [0, -1, -0.25], 'flat', [1, -0.2, 0]], lean: [17, 0, 0], head: [-4, 0, 0], gaze: [14, 2], face: 'squint' },
};

/** Lines of the lids in halves of the eye's height, from his left corner in the picture to the right one. inner is 1 where the nose is. */
const LIDS: Record<string, (s: number, inner: number) => [up: number, low: number]> = (() => {
  const round = (s: number): number => (1 - Math.min(1, Math.abs(s)) ** 2.5) ** (1 / 2.5);
  return {
    open: (s) => [round(s), -round(s)],
    half: (s) => [Math.min(round(s), 0.12), -round(s)],
    squint: (s) => [round(s) * 0.34, -round(s) * 0.4],
    // An arch: he laughs with his eyes.
    happy: (s) => [0.52 * (1 - s * s) + 0.1 - 0.22 * Math.abs(s) ** 6, 0.52 * (1 - s * s) * 0.94 - 0.24 + 0.1 * Math.abs(s) ** 6],
    shut: (s) => [-0.16 * (1 - s * s) + 0.11 * round(s), -0.16 * (1 - s * s) - 0.11 * round(s)],
    firm: (s, inner) => [Math.min(round(s), 0.48 - 0.42 * s * inner), -round(s)],
    sad: (s, inner) => [Math.min(round(s), 0.5 + 0.42 * s * inner), -round(s)],
  };
})();
const FACES: Record<string, { eyes: [string, string]; mouth: Three; wide?: number; high?: [number, number]; slant?: [number, number]; bow?: number; thick?: number; shine?: number }> = {
  open: { eyes: ['open', 'open'], mouth: [0.55, 0.9, 0], bow: 0.5 },
  wide: { eyes: ['open', 'open'], mouth: [0, 0.42, 1], wide: 1.14, high: [0.75, 0.75], bow: 1 },
  happy: { eyes: ['happy', 'happy'], mouth: [1, 1.15, 0.6], wide: 1.25, high: [0.3, 0.3], bow: 1, shine: 0 },
  shut: { eyes: ['shut', 'shut'], mouth: [-0.45, 0.7, 0], wide: 1.15, high: [-0.5, -0.5], bow: 0.4, shine: 0 },
  firm: { eyes: ['firm', 'firm'], mouth: [-0.35, 0.75, 0], high: [-0.75, -0.75], slant: [-0.5, -0.5], bow: 0, thick: 1.15 },
  sad: { eyes: ['sad', 'sad'], mouth: [-1, 0.8, 0], high: [-0.1, -0.1], slant: [0.55, 0.55], bow: 0.2 },
  bored: { eyes: ['half', 'half'], mouth: [-0.1, 0.7, 0], high: [-0.62, -0.62], bow: 0 },
  squint: { eyes: ['squint', 'squint'], mouth: [-0.15, 0.55, 0], wide: 1.1, high: [-0.7, -0.35], slant: [-0.2, 0], bow: 0.2, shine: 0 },
  think: { eyes: ['open', 'open'], mouth: [-0.1, 0.45, 0], wide: 0.96, high: [-0.3, 0.7], slant: [-0.25, 0.1], bow: 0.7 },
  puzzled: { eyes: ['open', 'open'], mouth: [-0.4, 0.6, 0], high: [0.75, 0.1], slant: [0.3, 0.3], bow: 0.7 },
  wink: { eyes: ['happy', 'open'], mouth: [0.9, 1, 0], wide: 1.1, high: [-0.3, 0.5], bow: 0.9 },
};

// ---- words -------------------------------------------------------------------------------------------------------------

/** What words look like when somebody says them with his hands. aside: he points at what he talks about, when there is something. */
const MEANS: Array<[RegExp, string[], string?]> = [
  [/^(hello|hi|hey|welcome|bye|goodbye|hiya)$/, ['wave']],
  [/^(think|thinks|thought|wonder|imagine|maybe|perhaps|guess|remember|guessing)$/, ['think']],
  [/^(idea|trick|key|important|rule|fact|note|answer|because|reason)$/, ['idea']],
  [/^(why|how|what|who|whose|really|anyway)$/, ['shrug'], 'asked'],
  [/^(all|every|everything|everyone|everywhere|world|huge|big|biggest|whole|entire|giant|massive|millions|billions|million|billion|universe|ocean|planet|wide|open)$/, ['wide']],
  [/^(small|smaller|tiny|little|thin|slightly|micro\w*|nano\w*|atoms?|bits?|grain|fraction|narrow|close|almost)$/, ['small']],
  [/^(no|not|never|nothing|none|dont|cant|isnt|wont|doesnt|without|neither|wrong|nobody)$/, ['no', 'stop']],
  [/^(stop|stops|wait|but|however|except|until|careful|warning)$/, ['stop']],
  [/^(yes|right|correct|works|worked|done|good|sure|fixed|solved|perfect|agree)$/, ['yes']],
  [/^(great|amazing|cool|awesome|wow|best|finally|win|wins|won|hooray|incredible|brilliant|beautiful|free|yippee)$/, ['cheer', 'wide']],
  [/^(bad|lost|fail\w*|broke|broken|dead|problem|problems|worst|crash\w*|terrible|sadly|ouch|mess|disaster|hurts?)$/, ['despair', 'facepalm'], 'sad'],
  [/^(one|once|first|single|only)$/, ['one']],
  [/^(two|second|twice|both|double|pair)$/, ['two']],
  [/^(three|third)$/, ['three']],
  [/^(this|that|these|those|here|there|look|see|watch|shows?|called|picture|map|board)$/, ['aside', 'offer']],
  [/^(or|versus|between|instead|than|balance|compare|compared|same|different|either|trade|weigh\w*)$/, ['weigh']],
  [/^(exactly|precisely|cut|cuts|split|splits|straight|must|always|simply|fast|faster|quick|instantly)$/, ['chop']],
  [/^(around|again|loop|circle|turns?|spins?|cycle|process|keeps?|repeat|over|round|mix|mixes)$/, ['roll']],
  [/^(listen|hear|hears|heard|sound|sounds|loud|noise|quiet|ear|ears|music)$/, ['listen']],
  [/^(secret|secretly|whisper|quietly|between us|truth)$/, ['whisper']],
  [/^(find|finds|search|looking|far|distance|away|horizon|hunt)$/, ['search']],
  [/^(above|up|sky|satellites?|space|high|higher|highest|top|roof|stars?|moon|overhead|rises?|grows?|growing|planes?|clouds?)$/, ['up']],
  [/^(below|down|under|underneath|ground|floor|falls?|falling|drops?|dropped|sinks?|deep|bottom)$/, ['down']],
  [/^(time|times|clocks?|late|later|early|seconds?|minutes?|hours?|soon|ticks?|ticking|deadline|microseconds?|milliseconds?)$/, ['time']],
  [/^(phones?|calls?|calling|rings?|ringing)$/, ['phone']],
  [/^(cold|colder|freez\w*|frozen|ice|icy|winter|snow|chill\w*)$/, ['cold']],
  [/^(hot|hotter|heat|heats|warm|warmer|burn\w*|fire|summer|sweat\w*)$/, ['hot']],
  [/^(sleeps?|sleeping|asleep|tired|bed|dreams?|night|boring|bored)$/, ['sleep']],
  [/^(strong|stronger|power|powerful|energy|force|forces|muscles?|hard|harder)$/, ['strong']],
  [/^(love|loves|loved|heart|hearts|dear|cares?|thanks?)$/, ['love']],
  [/^(money|pays?|paid|costs?|price|cheap|expensive|dollars?|euros?|rich|buy|buys|sells?|bill|bills)$/, ['money']],
  [/^(push\w*|press\w*|shov\w*|sends?|sent|throws?|launch\w*)$/, ['push']],
  [/^(you|your|yours|yourself|youre|youve|youll)$/, ['you']],
  [/^(i|me|my|mine|myself|im|ive)$/, ['me']],
];
/** Words that carry nothing by themselves. */
const SMALL = /^(a|an|the|of|to|in|and|is|it|its|for|on|with|as|at|by|be|was|are|so|if|then|from|into|has|have|had|will|would|can|could|just|very|too|also|were|been|up|out|off|do|does|did|them|they|their|we|our|us|he|she|his|her|which|when|while|that|this|you|your|i)$/;
const TURNS = ['explain', 'offer', 'chop', 'explain', 'offer', 'rest', 'weigh', 'lean', 'offer', 'explain'];
/** How long a pose that says something has to be away before it may come again, in seconds. */
const AGAIN: Record<string, number> = { you: 7, me: 9, despair: 12, facepalm: 14, cheer: 8, think: 7, shrug: 6, wide: 5, no: 5, stop: 5, idea: 7, small: 5, whisper: 12, listen: 10, search: 9, roll: 8, wave: 20, aside: 3.5, up: 6, down: 7, time: 7, phone: 9, cold: 9, hot: 9, sleep: 12, strong: 8, love: 9, money: 8, push: 7 };

const plain = (word: string): string => word.toLowerCase().normalize('NFKD').replace(/[’']/g, '').replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Gives him something to do for what is said: a pose on words that mean one, otherwise one of those people talk with, and
 * none for longer than a breath. busy: when he has something to do already.
 */
export function talk({ words = [], at: from, until = Infinity, lively = 0.6, seed = 1, to = null }: Act, busy: Array<[number, number]> = []): Act[] {
  const said = words.filter(([, start]) => start >= from - 0.02 && start < until).map(([text, start, stop], i, all) => {
    const word = plain(text);
    const pause = i ? start - all[i - 1][2] : 1;
    const begins = !i || /[.!?:;]["”’)]?$/.test(all[i - 1][0]);
    const rest = all.slice(i, i + 14);
    const ends = rest.findIndex(([one]) => /[.!?]["”’)]?$/.test(one));
    const asked = ends >= 0 && /\?/.test(rest[ends][0]);
    return { word, start, stop, pause, begins, asked, loud: /!/.test(text) };
  });
  const made: Act[] = [];
  const last = new Map<string, number>();
  let [turn, before, side] = [seed * 3, '', seed % 2];
  const short = 1.05 - 0.6 * lively;
  let now = from - short;
  const free = (time: number): boolean => busy.every(([a, b]) => time < a || time > b);
  while (now < (said.at(-1)?.start ?? -1) && made.length < 400) {
    const low = now + short;
    const near = said.filter(({ start }) => start >= low && start < low + 1.15 - 0.45 * lively && free(start));
    const pool = near.length ? near : said.filter(({ start }) => start >= low && free(start)).slice(0, 1);
    if (!pool.length) {
      break;
    }
    const weighed = pool.map((one) => {
      const means = MEANS.find(([words1, , only]) => words1.test(one.word) && (only !== 'asked' || one.asked));
      const pose = means?.[1].map((name) => (name === 'aside' && !to ? 'offer' : name)).find((name) => name !== before && one.start - (last.get(name) ?? -99) >= (AGAIN[name] ?? 4));
      const weight = (pose ? 2.1 : 0) + (/\d/.test(one.word) ? 1.5 : 0) + (one.word.length >= 7 ? 1 : one.word.length >= 5 ? 0.6 : 0) + (one.pause > 0.2 ? 1.1 : 0) + (one.begins ? 0.7 : 0) - (!pose && SMALL.test(one.word) ? 1.5 : 0) - (one.start - low) * 0.5;
      return { ...one, pose, sad: means?.[2] === 'sad', weight };
    });
    const best = weighed.reduce((a, b) => (b.weight > a.weight ? b : a));
    let name = best.pose;
    if (!name) {
      do {
        name = TURNS[turn++ % TURNS.length];
      } while (name === before);
    }
    last.set(name, best.start);
    // One hand, then the other. Who has something beside him talks with that hand.
    side = name === before ? side : 1 - side;
    made.push({ at: best.start, do: 'pose', name: name === 'aside' ? 'point' : name, hand: name === 'aside' ? '' : side ? 'right' : 'left', to: name === 'aside' ? to : null, own: true });
    before = name;
    now = best.start + (name === 'rest' ? 0.3 : 0);
  }
  const end = said.at(-1);
  if (end && made.length && free(end.stop + 0.45)) {
    made.push({ at: end.stop + 0.45, do: 'pose', name: 'rest', seconds: 0.16, own: true });
  }
  return made;
}

/** Nobody sits the same way for a whole talk: every few sentences he crosses his legs or stretches them. */
function shift({ at: from, until = Infinity, lively = 0.6, seed = 1 }: Act, poses: Act[], grounds: Act[]): Act[] {
  const made: Act[] = [];
  const base = (time: number): Act | undefined => grounds.findLast(({ at }) => at <= time);
  const ways = ['cross', 'sit', 'lounge', 'sit'];
  let [last, n] = [from, seed];
  for (const { at, own } of poses) {
    const now = base(at);
    if (!own || at < from || at > until || at - last < 7 - 4 * lively || now?.name === 'stand' || !now || grounds.some((other) => Math.abs(other.at - at) < 1.5)) {
      continue;
    }
    made.push({ at: at - 0.05, do: 'stand', name: ways[n++ % ways.length], seat: now.seat, seconds: 0.11, own: true });
    last = at;
  }
  return made;
}

// ---- where everything is -----------------------------------------------------------------------------------------------

const degrees = (value: number): number => (value * Math.PI) / 180;
/** Forward, to the right of the picture, and turned to the right of it. */
const leaning = ([nod, tilt, turn]: Three): Quaternion => new Quaternion().setFromEuler(new Euler(degrees(nod), degrees(turn), -degrees(tilt), 'YXZ'));
const UP = new Vector3(0, 1, 0);
export const SPINE: [number, number] = [0.11, 0.155];
const NECK: [number, number] = [0.012, 0.142];

/** A hand whose fingers go one way and whose palm looks another. */
function facing(fingers: Vector3, palm: Vector3): Quaternion {
  const y = fingers.clone().normalize();
  const z = palm.clone().addScaledVector(y, -palm.dot(y));
  if (z.lengthSq() < 1e-6) {
    z.set(-y.z, y.x, y.y).addScaledVector(y, -z.dot(y));
  }
  z.normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z));
}

const flipped = ([frame, [x, y, z], [fx, fy, fz], [px, py, pz], grip, elbow]: HandSpec): HandSpec => [frame, [-x, y, z], [-fx, fy, fz], [-px, py, pz], grip, elbow && [-elbow[0], elbow[1], elbow[2]]];
/** The same pose with the other hand. */
const mirrored = (spec: PoseSpec): PoseSpec => {
  const other = (one: Three | undefined): Three | undefined => one && [one[0], -one[1], -one[2]];
  const left = spec.left === 'same' ? spec.right && flipped(spec.right) : spec.left;
  return { ...spec, right: left && flipped(left), left: spec.right && flipped(spec.right), lean: other(spec.lean), head: other(spec.head), gaze: spec.gaze && [-spec.gaze[0], spec.gaze[1]], kick: spec.kick && [spec.kick[1], spec.kick[0]] };
};

interface Ground {
  hips: Vector3;
  pelvis: Quaternion;
  lean: Three;
  feet: [Foot, Foot];
  knees: [Vector3, Vector3];
  rest: [HandSpec, HandSpec];
}
export const STANCES = ['stand', 'sit', 'cross', 'lounge', 'wide'];
/** How he stands or sits, before he does anything. */
function groundOf(name: string, seat: number): Ground {
  const foot = (x: number, y: number, z: number, out: number, toes = 0): Foot => ({ at: new Vector3(x, 0.056 + y, z), turn: new Quaternion().setFromEuler(new Euler(degrees(-toes), degrees(out), 0, 'YXZ')) });
  const pair = (one: HandSpec): [HandSpec, HandSpec] => [flipped(one), one];
  if (name === 'stand' || name === 'wide') {
    const far = name === 'wide' ? 0.125 : 0.07;
    return {
      hips: new Vector3(0, name === 'wide' ? 0.47 : 0.486, 0), pelvis: new Quaternion(), lean: [0, 0, 0],
      feet: [foot(-far, 0, 0.005, -14), foot(far, 0, -0.005, 14)],
      knees: [new Vector3(-0.1, 0, 1), new Vector3(0.1, 0, 1)],
      rest: pair(['hips', [0.15, -0.085, 0.022], [0.03, -1, 0.12], [-1, 0, 0.2], 'soft', [0.9, 0, -0.6]]),
    };
  }
  const hips = new Vector3(0, seat + 0.052, name === 'lounge' ? 0.05 : 0);
  const feet: [Foot, Foot] =
    name === 'lounge' ? [foot(-0.075, 0.012, 0.44, -10, 42), foot(0.085, 0.012, 0.4, 14, 38)]
    : name === 'cross' ? [foot(-0.065, 0, 0.2, -8), { at: new Vector3(-0.085, seat + 0.125, 0.3), turn: new Quaternion().setFromEuler(new Euler(degrees(6), degrees(-38), degrees(8), 'YXZ')) }]
    : [foot(-0.09, 0, 0.215, -10), foot(0.09, 0, 0.235, 12)];
  return {
    hips, pelvis: leaning([name === 'lounge' ? -14 : -3, 0, 0]), lean: name === 'lounge' ? [-7, 0, 0] : [3, 0, 0], feet,
    knees: [new Vector3(-0.22, 1, 0.5), new Vector3(name === 'cross' ? 0.5 : 0.22, 1, 0.5)],
    rest: pair(['hips', [0.09, name === 'cross' ? 0.07 : 0.062, 0.145], [-0.12, -0.2, 1], [0, -1, -0.2], 'soft', [1, -0.3, -0.5]]),
  };
}

/**
 * On his way. Each foot stands where it was put down until the other one is past it: nothing slides, however fast he goes. His
 * arms swing against his legs, and he goes down a little with every step. much: 0 is how he stands, 1 is walking.
 */
function walking(ground: Ground, { at, seconds, steps, path }: Required<Act>, time: number, inward: Matrix4, much: number): Ground {
  const [from, to, here] = [at, at + seconds, Math.min(time, at + seconds)].map((when) => new Vector3(...path(when)));
  const far = from.distanceTo(to);
  if (far < 1e-4) {
    return ground;
  }
  const along = to.clone().sub(from).divideScalar(far);
  const step = far / steps;
  const done = Math.min(steps - 1e-6, here.distanceTo(from) / step);
  const [n, u] = [Math.floor(done), done % 1];
  const local = (point: Vector3): Vector3 => point.clone().applyMatrix4(inward);
  const way = local(from.clone().add(along)).sub(local(from)).setY(0).normalize();
  const aside = new Vector3(way.z, 0, -way.x);
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), way);
  const swing = u * u * (3 - 2 * u);
  // A foot comes down in front of him, and he goes over it. Only the first and the last one are where he stands.
  const down = (k: number): number => (k <= 0 ? 0 : k >= steps ? far : (k + 0.42) * step);
  const feet = [0, 1].map((which): Foot => {
    // The right one goes first. What a foot has under it is where it came down last.
    const mine = (n + which) % 2 === 1;
    const spot = local(from.clone().addScaledVector(along, mine ? lerp(down(n - 1), down(n + 1), swing) : down(n)));
    const side = aside.x < 0 ? -1 : 1;
    spot.addScaledVector(aside, (which ? 1 : -1) * 0.042 * side);
    spot.y = 0.056 + (mine ? 0.06 * Math.sin(Math.PI * u) : 0);
    // Heel first, then off the toes.
    const toes = mine ? 26 * (u - 0.35) : -14 * Math.max(0, u - 0.55);
    return { at: spot, turn: turn.clone().multiply(new Quaternion().setFromEuler(new Euler(degrees(-toes), 0, 0))) };
  }) as [Foot, Foot];
  const arm = Math.cos(Math.PI * u) * (n % 2 ? -1 : 1);
  const half = new Quaternion().slerp(turn, 0.62);
  const handAt = (which: 0 | 1): HandSpec => {
    const [flip, out] = [which ? 1 : -1, way.clone().multiplyScalar(0.135 * arm * (which ? 1 : -1)).applyQuaternion(half.clone().invert())];
    return ['hips', [flip * 0.135 + out.x, -0.05 + Math.abs(out.z) * 0.35, out.z + 0.03], [flip * 0.05, -1, 0.25 + out.z * 3], [-flip, 0, 0.2], 'soft', [flip * 0.7, -0.1, -0.9]];
  };
  const mix1 = (a: Vector3, b: Vector3): Vector3 => a.clone().lerp(b, much);
  return {
    hips: mix1(ground.hips, new Vector3(ground.hips.x, Math.max(0.452, ground.hips.y - 0.022) + 0.02 * Math.sin(Math.PI * u), ground.hips.z)),
    pelvis: ground.pelvis.clone().slerp(half, much),
    lean: [lerp(ground.lean[0], 7, much), lerp(ground.lean[1], 2.5 * arm, much), lerp(ground.lean[2], -5 * arm, much)],
    feet: [0, 1].map((which) => ({ at: mix1(ground.feet[which].at, feet[which].at), turn: ground.feet[which].turn.clone().slerp(feet[which].turn, much) })) as [Foot, Foot],
    knees: [0, 1].map((which) => mix1(ground.knees[which], new Vector3((which ? 1 : -1) * 0.05, 0.1, 1))) as [Vector3, Vector3],
    rest: much > 0.5 ? [handAt(0), handAt(1)] : ground.rest,
  };
}

/** How far something has come that was let go a moment ago: after that many seconds it is there for the first time, then a little too far. */
export function arrived(time: number, seconds: number): number {
  if (time <= 0) {
    return 0;
  }
  const damp = 0.7;
  const root = Math.sqrt(1 - damp * damp);
  const fast = (Math.PI - Math.acos(damp)) / (Math.max(0.01, seconds) * root);
  const turn = fast * root * time;
  return 1 - Math.exp(-damp * fast * time) * (Math.cos(turn) + (damp / root) * Math.sin(turn));
}

const lerp = (a: number, b: number, much: number): number => a + (b - a) * much;
const both = <T>(a: T[], b: T[], make: (one: T, other: T) => T): [T, T] => [make(a[0], b[0]), make(a[1], b[1])];
function faceOf(name: string): Face {
  const { eyes, mouth, wide = 1, high = [0, 0], slant = [0, 0], bow = 0, thick = 1, shine = 1 } = FACES[name] ?? FACES.open;
  return {
    eyes: eyes.map((lid, which) => {
      const points = Array.from({ length: FACE_POINTS }, (_, i) => LIDS[lid]((i / (FACE_POINTS - 1)) * 2 - 1, which ? -1 : 1));
      return { up: points.map(([up]) => up), low: points.map(([, low]) => low), wide };
    }),
    brows: { high, slant, bow, thick },
    shine,
    mouth,
  };
}
const faceBetween = (a: Face, b: Face, much: number): Face => ({
  eyes: a.eyes.map((eye, which) => ({
    up: eye.up.map((value, i) => lerp(value, b.eyes[which].up[i], much)),
    low: eye.low.map((value, i) => lerp(value, b.eyes[which].low[i], much)),
    wide: lerp(eye.wide, b.eyes[which].wide, much),
  })),
  brows: { high: both(a.brows.high, b.brows.high, (one, other) => lerp(one, other, much)), slant: both(a.brows.slant, b.brows.slant, (one, other) => lerp(one, other, much)), bow: lerp(a.brows.bow, b.brows.bow, much), thick: lerp(a.brows.thick, b.brows.thick, much) },
  shine: lerp(a.shine, b.shine, much),
  mouth: a.mouth.map((value, i) => lerp(value, b.mouth[i], much)) as Three,
});

/** From one pose to another. Hands go in an arc round him, not through him. */
function between(a: State, b: State, much: number, out = 0): State {
  const spot = (one: Vector3, other: Vector3): Vector3 => one.clone().lerp(other, much);
  const turn = (one: Quaternion, other: Quaternion): Quaternion => new Quaternion().slerpQuaternions(one, other, much);
  const near = Math.min(1, Math.max(0, much));
  const hands = both(a.hands as Hand[], b.hands as Hand[], (one, other) => {
    const at = spot(one.at, other.at);
    const far = one.at.distanceTo(other.at);
    if (out && far > 0.03) {
      const away = one.at.clone().lerp(other.at, 0.5).sub(b.neck).setY(0);
      away.z = Math.max(away.z, 0.05);
      at.addScaledVector(away.normalize(), far * 0.16 * out);
    }
    return {
      at, turn: turn(one.turn, other.turn),
      curls: one.curls.map((value, i) => lerp(value, other.curls[i], near)) as Three,
      spread: lerp(one.spread, other.spread, near),
      thumb: [lerp(one.thumb[0], other.thumb[0], near), lerp(one.thumb[1], other.thumb[1], near)] as [number, number],
      elbow: one.elbow.clone().lerp(other.elbow, near),
      exact: other.exact,
    };
  });
  return {
    hips: spot(a.hips, b.hips), pelvis: turn(a.pelvis, b.pelvis), chest: turn(a.chest, b.chest), neck: spot(a.neck, b.neck), head: turn(a.head, b.head), headAt: spot(a.headAt, b.headAt),
    raise: [lerp(a.raise[0], b.raise[0], much), lerp(a.raise[1], b.raise[1], much)],
    hands,
    feet: both(a.feet as Foot[], b.feet as Foot[], (one, other) => ({ at: spot(one.at, other.at), turn: turn(one.turn, other.turn), exact: other.exact })),
    knees: both(a.knees as Vector3[], b.knees as Vector3[], (one, other) => one.clone().lerp(other, near)),
    face: a.face, looking: [lerp(a.looking[0], b.looking[0], near), lerp(a.looking[1], b.looking[1], near)],
  };
}

export interface Acting {
  at: (time: number, inward: Matrix4) => State;
  /** What he does and when, with what he thought of himself. */
  acts: Act[];
}

const LEAD = 0.065;
const SNAP = 0.085;

/** Everything he does, as one movement that can be asked for any moment. you: where the camera is. */
export function acting(given: Act[], you: Spot | null = null): Acting {
  const byTime = (a: Act, b: Act): number => a.at - b.at;
  const own = given.filter((act) => act.do !== 'talk');
  // What somebody asked for is not talked over.
  const busy = own.filter((act) => act.do === 'pose').map(({ at }): [number, number] => [at - 0.34, at + 0.75]);
  const talks = given.filter((act) => act.do === 'talk');
  const poses = [{ at: -10, do: 'pose', name: 'rest' } as Act, ...own.filter((act) => act.do === 'pose'), ...talks.flatMap((act) => talk(act, busy))].sort(byTime);
  const grounds = own.filter((act) => act.do === 'stand').sort(byTime);
  grounds.push(...talks.flatMap((act) => shift(act, poses, grounds)));
  grounds.sort(byTime);
  const faces = own.filter((act) => act.do === 'face').sort(byTime);
  const looks = own.filter((act) => act.do === 'look').sort(byTime);
  const walks = own.filter((act) => act.do === 'walk').sort(byTime);
  for (const { name = '' } of poses) {
    if (!POSES[name]) {
      throw new Error(`There is no pose called ${name}. It is ${Object.keys(POSES).join(', ')}.`);
    }
  }
  for (const { name = '' } of faces) {
    if (!FACES[name]) {
      throw new Error(`There is no face called ${name}. It is ${Object.keys(FACES).join(', ')}.`);
    }
  }
  const startOf = ({ at, seconds }: Act): number => (seconds === undefined ? at - LEAD : at);
  const longOf = ({ seconds }: Act): number => Math.max(0.03, seconds ?? SNAP);

  /** How he stands: from one way to another he takes his time. */
  const standing = (time: number, inward: Matrix4): { ground: Ground; seat: number } => {
    const all = grounds.length ? grounds : [{ at: -1, do: 'stand', name: 'stand' } as Act];
    let now = groundOf(all[0].name ?? 'stand', all[0].seat ?? 0.26);
    all.slice(1).forEach((act) => {
      const much = arrived(time - act.at, act.seconds ?? 0.2);
      if (much > 0) {
        const next = groundOf(act.name ?? 'stand', act.seat ?? all[0].seat ?? 0.26);
        now = {
          hips: now.hips.clone().lerp(next.hips, much), pelvis: now.pelvis.clone().slerp(next.pelvis, Math.min(1, much)), lean: now.lean.map((value, i) => lerp(value, next.lean[i], much)) as Three,
          feet: both(now.feet as Foot[], next.feet as Foot[], (a, b) => ({ at: a.at.clone().lerp(b.at, much).add(new Vector3(0, 0.05 * Math.sin(Math.PI * Math.min(1, much)), 0)), turn: a.turn.clone().slerp(b.turn, Math.min(1, much)) })),
          knees: both(now.knees as Vector3[], next.knees as Vector3[], (a, b) => a.clone().lerp(b, Math.min(1, much))), rest: much > 0.5 ? next.rest : now.rest,
        };
      }
    });
    for (const walk of walks) {
      const since = time - walk.at;
      const long = walk.seconds ?? 1;
      if (walk.path && since > 0 && since < long + 0.4) {
        now = walking(now, walk as Required<Act>, time, inward, since < long ? Math.min(1, since / 0.07) : 1 - Math.min(1, arrived(since - long, 0.1)));
      }
    }
    return { ground: now, seat: 0 };
  };

  const inside = (to: Spot, time: number, inward: Matrix4): Vector3 => new Vector3(...to(time)).applyMatrix4(inward);

  /** Which way he looks: at you, or at what he was told to. */
  const gazeAt = (time: number, head: Vector3, inward: Matrix4): Vector3 => {
    const ahead = you ? inside(you, time, inward).sub(head).normalize() : new Vector3(0, 0, 1);
    return looks.reduce((now, act) => {
      const much = Math.min(1, arrived(time - startOf(act), act.seconds ?? 0.1));
      return much > 0 ? now.lerp(act.to ? inside(act.to, time, inward).sub(head).normalize() : ahead, much).normalize() : now;
    }, ahead.clone());
  };

  /** One pose, as it is at a moment. */
  const goal = (act: Act, time: number, inward: Matrix4): State => {
      const { ground } = standing(time, inward);
    const since = time - startOf(act);
    const base = POSES[act.name ?? 'rest'];
    const [hips, pelvis] = [ground.hips.clone(), ground.pelvis];
    const target = act.to ? inside(act.to, time, inward) : null;
    const spec = base.aims ? base : act.hand === 'left' ? mirrored(base) : base;
    hips.y += spec.up ?? 0;
    const lean = (spec.lean ?? [0, 0, 0]).map((value, i) => value + ground.lean[i]) as Three;
    let aim = 0;
    if (spec.aims && target) {
      // He turns to what he points at, but never his back to you.
      const way = target.clone().sub(hips);
      aim = Math.max(-26, Math.min(26, (Math.atan2(way.x, Math.abs(way.z) + 0.25) * 180) / Math.PI * 0.36));
      lean[2] += spec.aims === 'foot' ? 0 : aim;
      lean[1] += spec.aims === 'grab' ? Math.sign(way.x) * 4 : 0;
    }
    const chest = pelvis.clone().multiply(leaning(lean));
    const neck = hips.clone().addScaledVector(UP.clone().applyQuaternion(pelvis), SPINE[0]).addScaledVector(UP.clone().applyQuaternion(chest), SPINE[1]);

    // The head turns to what he looks at, and his eyes go the rest of the way.
    const [nod, tilt, turn] = spec.head ?? [0, 0, 0];
    const guess = neck.clone().addScaledVector(UP, NECK[0] + NECK[1]);
    const gaze = gazeAt(time, guess, inward);
    if (spec.aims && target && since < 0.62 && !looks.some(({ at }) => at > act.at - 0.5 && at < time)) {
      // First he looks there himself, then back at you: one follows his eyes.
      const back = since > 0.5 ? Math.min(1, arrived(since - 0.5, 0.08)) : 0;
      gaze.lerp(target.clone().sub(guess).normalize(), 1 - back).normalize();
    }
    if (spec.gaze) {
      gaze.applyQuaternion(leaning([-spec.gaze[1], 0, spec.gaze[0]]));
    }
    // No neck turns further than that.
    const [aside, high] = [Math.max(-1.25, Math.min(1.25, Math.atan2(gaze.x, gaze.z))), Math.asin(Math.max(-1, Math.min(1, gaze.y)))];
    const swing = spec.wave?.what === 'head' ? Math.sin(since * spec.wave.often * 2 * Math.PI) * spec.wave.much : 0;
    const head = leaning([nod - ((high * 180) / Math.PI) * 0.62 + lean[0] * 0.25, tilt + lean[1] * 0.4, turn + ((aside * 180) / Math.PI) * 0.72 + swing]);
    const headAt = neck.clone().addScaledVector(UP.clone().applyQuaternion(chest), NECK[0]).addScaledVector(UP.clone().applyQuaternion(head), NECK[1]);
    const eyes = gaze.clone().applyQuaternion(head.clone().invert());

    const frames = { chest: [neck, chest], head: [headAt, head], hips: [hips, pelvis] } as const;
    const handOf = ([frame, at, fingers, palm, grip, elbow]: HandSpec, which: 0 | 1): Hand => {
      const [origin, turned] = frames[frame];
      const side = which ? 1 : -1;
      return {
        at: new Vector3(...at).applyQuaternion(turned).add(origin),
        turn: turned.clone().multiply(facing(new Vector3(...fingers), new Vector3(...palm))),
        ...GRIPS[grip],
        elbow: new Vector3(...(elbow ?? [side * 0.8, -0.65, -0.35])),
      };
    };
    const left = spec.left === 'same' ? spec.right && flipped(spec.right) : spec.left;
    const hands: [Hand, Hand] = [handOf(left ?? ground.rest[0], 0), handOf(spec.right ?? ground.rest[1], 1)];
    const feet = ground.feet.map(({ at, turn: way }) => ({ at: at.clone(), turn: way.clone() })) as [Foot, Foot];
    const knees = ground.knees.map((knee) => knee.clone()) as [Vector3, Vector3];
    // Who sits throws his feet up, who stands goes up on his toes a little.
    const sits = ground.hips.y < 0.45;
    (spec.kick ?? []).forEach((much, which) => {
      feet[which].at.add(new Vector3((which ? 1 : -1) * much * 0.35, much * (sits ? 1 : 0.35), much * (sits ? 0.9 : 0)));
      feet[which].turn.multiply(new Quaternion().setFromEuler(new Euler(degrees(-much * (sits ? 240 : -160)), 0, 0)));
    });

    if (spec.aims && target) {
      const asked = act.hand === 'left' ? 0 : act.hand === 'right' ? 1 : target.x > hips.x ? 1 : 0;
      const side = asked ? 1 : -1;
      if (spec.aims === 'foot') {
        const way = target.clone().sub(hips).normalize();
        // His sole is against it, and his toes look up.
        feet[asked] = { at: target.clone().addScaledVector(way, -0.05), turn: facing(way.clone().negate(), UP), exact: true };
        knees[asked].set(side * 0.1, 1, 0.3);
      } else {
        const shoulder = new Vector3(side * 0.08, -0.038, 0).applyQuaternion(chest).add(neck);
        const way = target.clone().sub(shoulder);
        const far = way.length();
        way.divideScalar(far || 1);
        // Pointing is done from where he is. What he takes he reaches, however long his arm has to be for that.
        const reach = spec.aims === 'grab' ? Math.max(0.05, far - 0.03) : Math.min(0.338, Math.max(0.12, far - 0.07));
        hands[asked] = {
          at: shoulder.clone().addScaledVector(way, reach),
          turn: facing(way, spec.aims === 'grab' ? new Vector3(-side * 0.2, 0.15, 1) : new Vector3(-side * 0.5, -1, 0.1)),
          ...GRIPS[spec.aims === 'grab' ? 'grab' : 'point'],
          elbow: new Vector3(side * 0.5, -1, -0.15),
          exact: spec.aims === 'grab',
        };
      }
    }
    if (spec.wave && spec.wave.what !== 'head') {
      const { what, much, often } = spec.wave;
      const fade = Math.min(1, Math.max(0, (since - 0.06) / 0.1));
      const swinging = since * often * 2 * Math.PI;
      if (what === 'shake') {
        // All of him trembles, and his teeth would if he had any.
        const off = Math.sin(swinging) * much * fade;
        [neck, headAt, ...hands.map(({ at }) => at)].forEach((one) => (one.x += off));
      } else if (what === 'hand') {
        const which = act.hand === 'left' ? 0 : 1;
        hands[which].turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), degrees(much) * Math.sin(swinging) * fade));
        hands[which].at.x += Math.sin(swinging) * 0.012 * fade;
      } else {
        // Round each other, like somebody who winds wool.
        hands.forEach((hand, which) => hand.at.add(new Vector3(0, Math.sin(swinging + which * Math.PI), Math.cos(swinging + which * Math.PI)).multiplyScalar(much * fade)));
      }
    }
    const raise = spec.raise ?? 0;
    return { hips, pelvis, chest, neck, head, headAt, raise: [raise, raise], hands, feet, knees, face: faceOf('open'), looking: [Math.max(-1, Math.min(1, eyes.x * 2.6)), Math.max(-1, Math.min(1, eyes.y * 2.6))] };
  };

  const froms: State[] = [];
  const bodyAt = (time: number, inward: Matrix4): State => {
    let n = poses.length - 1;
    while (n > 0 && startOf(poses[n]) > time) {
      n--;
    }
    // Where each pose sets out from is where the one before had got to.
    for (let i = froms.length; i <= n; i++) {
      froms.push(i ? blend(i - 1, startOf(poses[i]), inward) : goal(poses[0], -1, inward));
    }
    return blend(n, time, inward);
  };
  const blend = (n: number, time: number, inward: Matrix4): State => {
    const [since, long] = [time - startOf(poses[n]), longOf(poses[n])];
    const now = goal(poses[n], time, inward);
    // By then the spring has come to rest, and he stands quite still: that is what makes a pose one.
    return !n || since > long * 4 ? now : between(froms[n], now, arrived(since, long), Math.sin(Math.PI * Math.min(1, since / long)));
  };

  // A face comes with a pose, unless somebody asked for another one. It stays until the next of either.
  const asked = faces.map((act) => ({ at: startOf(act), name: act.name ?? 'open' }));
  const moods = poses
    .map((act, i) => ({ at: i ? startOf(act) + 0.02 : -10, name: POSES[act.name ?? 'rest'].face ?? 'open', own: act.own }))
    // What he does by himself leaves a face alone that somebody asked for. A pose that was asked for brings its own.
    .filter(({ at, own }, i) => !i || !asked.some((face) => face.at <= at + 0.12 && face.at > at - (own ? 1.8 : 0.12)))
    .concat(asked.map((face) => ({ ...face, own: false })))
    .sort((a, b) => a.at - b.at);
  const faceAt = (time: number): Face => {
    const n = Math.max(0, moods.findLastIndex(({ at }) => at <= time));
    const much = Math.min(1, (time - moods[n].at) / 0.07);
    const now = n && much < 1 ? faceBetween(faceOf(moods[n - 1].name), faceOf(moods[n].name), much) : faceOf(moods[n].name);
    // He blinks every few seconds, and when he looks somewhere else.
    let shut = 0;
    for (let [k, at] = [0, 1.3]; at < time + 0.2; k++) {
      shut = Math.max(shut, lid(time - at));
      at += 2.1 + 2.3 * Math.abs(Math.sin(k * 12.9898 + 4.1) * 43758.5453 % 1);
    }
    looks.forEach((act) => (shut = Math.max(shut, lid(time - startOf(act)))));
    return shut ? faceBetween(now, { ...now, eyes: faceOf('shut').eyes, shine: 0 }, shut) : now;
  };
  const lid = (since: number): number => (since < 0 || since > 0.2 ? 0 : since < 0.05 ? since / 0.05 : since < 0.09 ? 1 : 1 - (since - 0.09) / 0.11);

  return {
    acts: [...poses.slice(1), ...grounds, ...faces, ...looks].sort(byTime),
    at: (time, inward) => ({ ...bodyAt(time, inward), face: faceAt(time) }),
  };
}
