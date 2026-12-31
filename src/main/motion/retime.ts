// The arithmetic of time: how many frames a second, and speed ramps.
import type { Speeds } from '../../shared/motion';
import { speedAt } from '../../shared/shot';

const RATES = [24, 25, 30, 50, 60];

/** The rate a file is shown at: the one it was filmed with, or half of it, or a quarter, when it was filmed for slow motion. */
export function shownAt(rate: number): number {
  if (!(rate > 0)) {
    return 30;
  }
  let value = rate;
  while (value > 62) {
    value /= 2;
  }
  if (value < 23) {
    // Old film and screens that move now and then: every frame as often as the next.
    return [30, 24, 25].find((one) => Math.abs(one / value - Math.round(one / value)) < 0.03) ?? 30;
  }
  const near = RATES.reduce((best, one) => (Math.abs(one - value) < Math.abs(best - value) ? one : best));
  return Math.abs(near - value) < near * 0.03 ? near : value > 40 ? 60 : 30;
}

/**
 * The rate a film should have, going by its footage: 50 frames can't be spread evenly over 30, and one sees that in every pan.
 * Whatever most of the footage fits into, without a frame left out if possible. Without footage it's 30.
 */
export function rateOf(footage: Array<{ rate: number; seconds: number }>): number {
  const fits = (film: number): number =>
    footage.reduce((sum, { rate, seconds }) => {
      const own = shownAt(rate);
      return sum + seconds * (film % own === 0 ? 1 : own % film === 0 ? 0.9 : 0);
    }, 0);
  return [30, ...RATES].reduce((best, one) => (fits(one) > fits(best) + 1e-6 ? one : best));
}

/** When every moment of the source is shown, if it runs at these speeds. */
export function retimed(points: Array<[number, number]>, length: number): Array<[number, number]> {
  const steps = Math.min(90, Math.max(12, Math.ceil(length * 12)));
  const speedAt = (time: number): number => {
    const next = points.findIndex(([at]) => at > time);
    if (next < 0) {
      return points.at(-1)?.[1] ?? 1;
    }
    if (next === 0) {
      return points[0][1];
    }
    const [[a, from], [b, to]] = [points[next - 1], points[next]];
    const t = (time - a) / (b - a);
    return from + (to - from) * t * t * (3 - 2 * t);
  };
  const out: Array<[number, number]> = [[0, 0]];
  for (let i = 1, shown = 0; i <= steps; i++) {
    const [a, b] = [((i - 1) / steps) * length, (i / steps) * length];
    // Halfway is close enough on pieces this short.
    shown += (b - a) / Math.min(16, Math.max(0.08, speedAt((a + b) / 2)));
    out.push([b, shown]);
  }
  return out;
}

/**
 * What each picture of a retimed clip shows, counted in frames of the clip. A moment between two frames has to be drawn.
 * Where it runs fast a picture shows several: all that went by while the shutter was open, which is half of the time.
 * curve is what retimed gives, rate how many pictures come out for a second, own how many frames the clip has for one.
 * fine: the fast ones may have drawn moments too.
 */
export function moments(curve: Array<[number, number]>, { rate, own, last, fine = true }: { rate: number; own: number; last: number; fine?: boolean }): number[][] {
  const count = Math.max(1, Math.round((curve.at(-1) as [number, number])[1] * rate));
  let k = 1;
  const at = Array.from({ length: count }, (_, n) => {
    while (k < curve.length - 1 && curve[k][1] < n / rate) {
      k++;
    }
    const [[a, x], [b, y]] = [curve[k - 1], curve[k]];
    return (a + ((b - a) * (n / rate - x)) / Math.max(1e-9, y - x)) * own;
  });
  const step = at.map((value, n) => (n < count - 1 ? at[n + 1] - value : value - (at[n - 1] ?? value)));
  // At its own speed, or a whole multiple of it, frames are shown as they were filmed. How far they have to be moved for
  // that is made up for on the way there and back, where nobody can tell.
  const moved: Array<[number, number]> = [];
  for (let from = 0; from < count; ) {
    const whole = Math.round(step[from]);
    let to = from;
    while (whole >= 1 && to < count && Math.abs(step[to] - whole) < 0.02) {
      to++;
    }
    if (to - from >= 4) {
      const first = Math.round(at[from]);
      for (let n = from; n < to; n++) {
        moved.push([n, first + (n - from) * whole - at[n]]);
      }
    }
    from = Math.max(to, from + 1);
  }
  let next = 0;
  return at.map((value, n) => {
    while (next < moved.length && moved[next][0] < n) {
      next++;
    }
    const [before, after] = [moved[next - 1] ?? moved[next] ?? [n, 0], moved[next] ?? moved[next - 1] ?? [n, 0]];
    const by = after[0] <= n || after[0] === before[0] ? after[1] : before[1] + ((after[1] - before[1]) * (n - before[0])) / (after[0] - before[0]);
    const middle = Math.min(last, Math.max(0, value + by));
    const open = step[n] / 2;
    if ((step[n] * rate) / own <= 1.25) {
      return [Math.round(middle * 1000) / 1000];
    }
    const apart = (fine ? [1 / 3, 1 / 2] : []).find((one) => open / one <= 12) ?? Math.ceil(open / 12);
    const seen: number[] = [];
    for (let i = Math.ceil((middle - open / 2) / apart); i * apart <= middle + open / 2; i++) {
      if (i * apart >= 0 && i * apart <= last) {
        seen.push(Math.round(i * apart * 1000) / 1000);
      }
    }
    return seen.length ? seen : [Math.round(middle)];
  });
}

/** How many of them no camera saw. */
export const toDraw = (plan: number[][]): number => plan.flat().filter((moment) => moment % 1 > 0.04 && moment % 1 < 0.96).length;

export interface Stretch {
  /** Which part of the source is seen, how long it's then, and the speed at moments of the source. */
  from: number;
  to: number;
  seconds: number;
  speed: Array<[number, number]>;
}

/**
 * How much of the source it takes to run a clip at these speeds. keep: it stays as long as it is, so every cut stays where it
 * is, and shows more or less of what was filmed. Without, the same stretch is shown in more or less time.
 */
export function paced({ points, keep }: Speeds, seen: { from: number; to: number; seconds: number; whole: number }): Stretch {
  const sorted = [...points].sort((a, b) => a[0] - b[0]).map(([share, speed]): [number, number] => [Math.min(1, Math.max(0, share)), Math.min(10, Math.max(0.1, speed))]);
  const steps = 48;
  const speeds = Array.from({ length: steps + 1 }, (_, i) => speedAt(sorted, i / steps));
  const mean = speeds.slice(1).reduce((sum, speed, i) => sum + (speed + speeds[i]) / 2, 0) / steps;
  let seconds = keep ? seen.seconds : (seen.to - seen.from) / mean;
  seconds = Math.min(seconds, seen.whole / mean);
  const takes = seconds * mean;
  const from = Math.max(0, Math.min(seen.from, seen.whole - takes));
  let gone = 0;
  const speed = speeds.map((value, i): [number, number] => {
    gone += i ? ((value + speeds[i - 1]) / 2 / steps) * seconds : 0;
    return [from + gone, value];
  });
  return { from, to: from + takes, seconds, speed };
}
