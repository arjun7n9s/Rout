// Light and dark, measured: what a colourist would say about a frame before anything else. Many layers over a dark picture turn
// into murk, and whoever built them is the last to see it.
import { nativeImage } from 'electron';

export interface Values {
  /** How light the darkest and the lightest parts are, 0 to 100 as the eye sees it. */
  black: number;
  white: number;
  /** Percent of the frame that is truly dark, that is calm, and that is faint detail in the dark: murk. */
  deep: number;
  calm: number;
  murk: number;
  /** Percent of the frame that is light, and how light the lighter fifth of it is at least. */
  light: number;
  fifth: number;
}

export interface Still {
  path: string;
  time: number;
}

const WIDE = 192;
/** What counts as one place: seven pixels of a frame made 192 wide. */
const REACH = 3;
const LINEAR = Float64Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));

export function valuesOf(path: string): Values | null {
  const whole = nativeImage.createFromPath(path);
  if (whole.isEmpty()) {
    return null;
  }
  const small = whole.resize({ width: WIDE, quality: 'best' });
  const { width, height } = small.getSize();
  const pixels = small.toBitmap();
  const light = new Float64Array(width * height);
  // Sums over everything above and to the left, so that a mean over any box is four numbers.
  const sum = new Float64Array((width + 1) * (height + 1));
  const squares = new Float64Array(sum.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      const shine = 0.0722 * LINEAR[pixels[at]] + 0.7152 * LINEAR[pixels[at + 1]] + 0.2126 * LINEAR[pixels[at + 2]];
      const value = shine > 0.008856 ? 116 * Math.cbrt(shine) - 16 : 903.3 * shine;
      light[y * width + x] = value;
      const to = (y + 1) * (width + 1) + x + 1;
      sum[to] = value + sum[to - 1] + sum[to - width - 1] - sum[to - width - 2];
      squares[to] = value * value + squares[to - 1] + squares[to - width - 1] - squares[to - width - 2];
    }
  }
  let [deep, calm, murk] = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [left, right, top, bottom] = [Math.max(0, x - REACH), Math.min(width, x + REACH + 1), Math.max(0, y - REACH), Math.min(height, y + REACH + 1)];
      const box = (from: Float64Array): number => (from[bottom * (width + 1) + right] - from[top * (width + 1) + right] - from[bottom * (width + 1) + left] + from[top * (width + 1) + left]) / ((right - left) * (bottom - top));
      const mean = box(sum);
      const spread = Math.sqrt(Math.max(0, box(squares) - mean * mean));
      deep += mean < 4 ? 1 : 0;
      calm += spread < 1.2 ? 1 : 0;
      murk += spread >= 1.2 && spread < 7.5 && mean < 38 ? 1 : 0;
    }
  }
  const sorted = light.toSorted();
  const share = (count: number): number => Math.round((count / light.length) * 100);
  return { black: Math.round(sorted[Math.floor(sorted.length * 0.02)]), white: Math.round(sorted[Math.floor(sorted.length * 0.98)]), deep: share(deep), calm: share(calm), murk: share(murk), light: share(light.reduce((count, value) => count + (value > 34 ? 1 : 0), 0)), fifth: Math.round(sorted[Math.floor(sorted.length * 0.8)]) };
}

/** The frames in which faint detail fills the dark and nothing gives the eye a rest. */
export function murky(stills: Still[]): Array<{ time: number } & Values> {
  return stills.flatMap(({ path, time }) => {
    const seen = valuesOf(path);
    return seen && seen.murk > 30 && seen.calm < 26 ? [{ time, ...seen }] : [];
  });
}

/** In words, for the agent. Over a whole film only when it's more than a shot or two that are meant that way. */
export function aboutMurk(stills: Still[], film = false): string {
  const found = murky(stills);
  if (!found.length || (film && found.length < stills.length * 0.3)) {
    return '';
  }
  const worst = found.reduce((a, b) => (b.murk > a.murk ? b : a));
  return `Murky at ${found.map(({ time }) => `${Math.round(time * 100) / 100} s`).join(', ')}: ${worst.murk}% of the frame is faint detail in the dark, only ${worst.deep}% is really black, ${worst.calm}% is calm. The eye has nowhere to rest and nothing stands out. Give the ground real black or real light, blur or empty it, and keep the contrast for the one thing that counts (craft: value-first).`;
}

/** A frame that is dim all over: next to nothing in it is light, and it isn't black either. */
export const isDim = ({ light, fifth }: Pick<Values, 'light' | 'fifth'>): boolean => light < 4 && fifth > 12;

/** What to say about a shot without light. room: it was filmed in the studio. */
export function aboutDim(stills: Still[], room = false): string {
  const seen = stills.flatMap(({ path, time }) => {
    const values = valuesOf(path);
    return values ? [{ time, ...values }] : [];
  });
  const dim = seen.filter(isDim);
  if (!dim.length || dim.length < seen.length * 0.5) {
    return '';
  }
  return `Dim at ${dim.map(({ time }) => `${Math.round(time * 100) / 100} s`).join(', ')}: only ${Math.max(...dim.map(({ light }) => light))}% of the frame is light, and the rest is dark grey, not black. Nothing stands off from what is behind it. ${
    room ? 'A dark screen disappears in a dark room. Light the wall behind it: wall: 1.4 in the colour of the screen, or with tone a colour from the other side (guide 3d).' : 'Give it one thing that is really light, or a ground that is really black.'
  }`;
}

/** Percent of a frame that has something in it, and percent that is perfectly even, as only a drawing is. */
export function fillOf(path: string): { full: number; even: number } | null {
  const whole = nativeImage.createFromPath(path);
  if (whole.isEmpty()) {
    return null;
  }
  const size = whole.getSize();
  const small = whole.resize(size.width >= size.height ? { width: 256, quality: 'best' } : { height: 256, quality: 'best' });
  const { width, height } = small.getSize();
  const pixels = small.toBitmap();
  const [across, down] = [width >> 3, height >> 3];
  const blocks = Array.from({ length: across * down }, (_, i) => {
    const [left, top] = [(i % across) * 8, Math.floor(i / across) * 8];
    const [low, high, sum] = [[255, 255, 255], [0, 0, 0], [0, 0, 0]];
    for (let y = top; y < top + 8; y++) {
      for (let x = left; x < left + 8; x++) {
        for (let k = 0; k < 3; k++) {
          const value = pixels[(y * width + x) * 4 + k];
          low[k] = Math.min(low[k], value);
          high[k] = Math.max(high[k], value);
          sum[k] += value / 64;
        }
      }
    }
    return { spread: Math.max(high[0] - low[0], high[1] - low[1], high[2] - low[2]), mean: sum };
  });
  // The ground is the colour most of it has.
  const kinds = new Map<string, number[][]>();
  for (const { mean } of blocks) {
    const key = mean.map((value) => Math.floor(value / 24)).join();
    kinds.set(key, [...(kinds.get(key) ?? []), mean]);
  }
  const most = [...kinds.values()].reduce((a, b) => (b.length > a.length ? b : a), []);
  const ground = [0, 1, 2].map((k) => most.reduce((sum, mean) => sum + mean[k], 0) / Math.max(1, most.length));
  const full = blocks.filter(({ spread, mean }) => spread > 16 || Math.max(...mean.map((value, k) => Math.abs(value - ground[k]))) > 26).length;
  const light = (x: number, y: number): number => (pixels[(y * width + x) * 4] * 0.11 + pixels[(y * width + x) * 4 + 1] * 0.59 + pixels[(y * width + x) * 4 + 2] * 0.3);
  let even = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 1; x < width; x++) {
      even += Math.abs(light(x, y) - light(x - 1, y)) <= 0.5 ? 1 : 0;
    }
  }
  return { full: Math.round((full / blocks.length) * 100), even: Math.round((even / (height * (width - 1))) * 100) };
}

/** A drawn scene with next to nothing in it: a slide. In drawn films people like to watch, half of the frame is filled. */
export function aboutEmpty(stills: Still[]): string {
  const seen = stills.flatMap(({ path, time }) => {
    const fill = fillOf(path);
    return fill ? [{ time, ...fill }] : [];
  });
  const middle = seen.map(({ full }) => full).sort((a, b) => a - b)[Math.floor(seen.length / 2)] ?? 100;
  return middle >= 35 ? '' : `This is a slide: thin lines and small type on an empty ground. Only ${middle}% of the frame has anything in it. In drawn films people watch to the end it is half of it and more. Make a thing of it in the studio (guide 3d), or make what counts as large as the frame, in flat colour, and throw the small labels out.`;
}

/** The light and colour of a whole frame in three numbers: how light, green to red, blue to yellow, as the eye measures them. */
function moodOf(path: string): number[] | null {
  const whole = nativeImage.createFromPath(path);
  if (whole.isEmpty()) {
    return null;
  }
  const pixels = whole.resize({ width: 64, quality: 'best' }).toBitmap();
  const curve = (value: number): number => (value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116);
  const sum = [0, 0, 0];
  for (let i = 0; i < pixels.length; i += 4) {
    const [b, g, r] = [LINEAR[pixels[i]], LINEAR[pixels[i + 1]], LINEAR[pixels[i + 2]]];
    const [x, y, z] = [curve((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), curve(0.2126 * r + 0.7152 * g + 0.0722 * b), curve((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)];
    sum[0] += 116 * y - 16;
    sum[1] += 500 * (x - y);
    sum[2] += 200 * (y - z);
  }
  return sum.map((value) => (value * 4) / pixels.length);
}

/** How far apart the frames of a film are in light and colour: what nine of ten pairs stay under. */
export function apartIn(moods: number[][]): number {
  const far = moods.flatMap((one, i) => moods.slice(i + 1).map((other) => Math.hypot(...one.map((value, k) => value - other[k])))).sort((a, b) => a - b);
  return far.length ? far[Math.floor((far.length - 1) * 0.9)] : 0;
}

/** Whether one could see from across the room that something changes in this film. A good one stays above thirty. */
export function aboutMood(stills: Still[]): string {
  const moods = stills.map(({ path }) => moodOf(path)).filter((mood) => mood !== null);
  if (moods.length < 8 || apartIn(moods) >= 18) {
    return '';
  }
  const light = moods.map(([value]) => value).sort((a, b) => a - b)[Math.floor(moods.length / 2)];
  return `The film has one light and one colour from its first second to its last: every frame is about as ${light < 32 ? 'dark' : light > 68 ? 'bright' : 'grey'} as the others. One should see its turn from across the room. What comes before it needs another light than what comes after: cold against warm, bright against dark, crowded against empty. One hard change of the whole frame does more than ten effects.`;
}
