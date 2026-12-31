// Light and dark, measured: what a colourist would say about a frame before anything else. A muddy one is easy to make with
// many layers and hard to see for somebody who built it.
import { nativeImage } from 'electron';

export interface Values {
  /** How light the darkest and the lightest parts are, 0 to 100 as the eye sees it. */
  black: number;
  white: number;
  /** How much of the frame lies in the dark greys, and how much of it is edges, in percent. */
  mud: number;
  busy: number;
}

const WIDE = 192;
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));

export function valuesOf(path: string): Values | null {
  const whole = nativeImage.createFromPath(path);
  if (whole.isEmpty()) {
    return null;
  }
  const small = whole.resize({ width: WIDE, quality: 'best' });
  const { width, height } = small.getSize();
  const pixels = small.toBitmap();
  const light = new Float32Array(width * height);
  for (let i = 0; i < light.length; i++) {
    const y = 0.0722 * LINEAR[pixels[i * 4]] + 0.7152 * LINEAR[pixels[i * 4 + 1]] + 0.2126 * LINEAR[pixels[i * 4 + 2]];
    light[i] = y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
  }
  const sorted = light.toSorted();
  let [mud, busy] = [0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      mud += light[at] > 6 && light[at] < 32 ? 1 : 0;
      if (x < width - 1 && y < height - 1) {
        busy += Math.hypot(light[at + 1] - light[at], light[at + width] - light[at]) > 7 ? 1 : 0;
      }
    }
  }
  const round = (value: number): number => Math.round(value);
  return { black: round(sorted[Math.floor(sorted.length * 0.02)]), white: round(sorted[Math.floor(sorted.length * 0.98)]), mud: round((mud / light.length) * 100), busy: round((busy / light.length) * 100) };
}

/** Which of these frames are muddy: dark greys everywhere, and a ground as restless as what stands on it. */
export function murky(stills: Array<{ path: string; time: number }>): Array<{ time: number; mud: number; busy: number }> {
  return stills.flatMap(({ path, time }) => {
    const seen = valuesOf(path);
    return seen && seen.mud > 42 && seen.busy > 22 ? [{ time, mud: seen.mud, busy: seen.busy }] : [];
  });
}

export function aboutMurk(stills: Array<{ path: string; time: number }>): string {
  const found = murky(stills);
  if (!found.length) {
    return '';
  }
  const worst = found.reduce((a, b) => (b.mud + b.busy > a.mud + a.busy ? b : a));
  return `Muddy at ${found.map(({ time }) => `${Math.round(time * 100) / 100} s`).join(', ')}: ${worst.mud}% of the frame are dark greys, and the ground is as restless as what stands on it. Give it real black or real light, calm the ground, and leave the contrast to the one thing that counts (craft: value-first).`;
}
