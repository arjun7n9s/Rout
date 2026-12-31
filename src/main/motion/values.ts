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
  return { black: Math.round(sorted[Math.floor(sorted.length * 0.02)]), white: Math.round(sorted[Math.floor(sorted.length * 0.98)]), deep: share(deep), calm: share(calm), murk: share(murk) };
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
