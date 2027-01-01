// Where one thing on screen becomes another. Finding cuts is easy: one frame is unlike the last. Much good editing has
// hardly any, the camera travels from idea to idea instead. So this compares what the half second before a moment
// looked like with the half second after it, and only then asks whether the change was a cut or a move.

export interface Shot {
  start: number;
  end: number;
  /** How it came in: a cut, or a move that took this many seconds. */
  by: 'cut' | 'move';
  took: number;
  /** How much moves inside it: 0 is a still picture, 1 is lively, 3 and more is wild. */
  motion: number;
}

export const WIDTH = 64;
export const HEIGHT = 36;
export const FPS = 15;
const COLUMNS = 16;
const ROWS = 9;
const BINS = 64;
const SIZE = COLUMNS * ROWS * 3 + BINS;

/** What a frame looks like in a few hundred numbers: colour by place, and how much there is of each colour. */
function features(frames: Uint8Array): Float32Array[] {
  const bytes = WIDTH * HEIGHT * 3;
  const count = Math.floor(frames.length / bytes);
  const cell = (WIDTH / COLUMNS) * (HEIGHT / ROWS);
  return Array.from({ length: count }, (_, n) => {
    const out = new Float32Array(SIZE);
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const at = n * bytes + (y * WIDTH + x) * 3;
        const [r, g, b] = [frames[at], frames[at + 1], frames[at + 2]];
        const place = (Math.floor((y * ROWS) / HEIGHT) * COLUMNS + Math.floor((x * COLUMNS) / WIDTH)) * 3;
        out[place] += r / 255 / cell;
        out[place + 1] += g / 255 / cell;
        out[place + 2] += b / 255 / cell;
        out[COLUMNS * ROWS * 3 + (((r >> 6) << 4) | ((g >> 6) << 2) | (b >> 6))] += 1 / (WIDTH * HEIGHT);
      }
    }
    return out;
  });
}

/** 0 for the same picture, near 1 for black against white. */
function apart(a: Float32Array, b: Float32Array): number {
  let place = 0;
  let color = 0;
  const split = COLUMNS * ROWS * 3;
  for (let i = 0; i < split; i++) {
    place += Math.abs(a[i] - b[i]);
  }
  for (let i = split; i < SIZE; i++) {
    color += Math.abs(a[i] - b[i]);
  }
  return 0.62 * (place / split) + 0.38 * (color / 2);
}

function average(list: Float32Array[], from: number, to: number): Float32Array {
  const out = new Float32Array(SIZE);
  for (let n = from; n < to; n++) {
    for (let i = 0; i < SIZE; i++) {
      out[i] += list[n][i] / (to - from);
    }
  }
  return out;
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** Splits a video, given as small RGB frames at 15 a second, into the things it shows. */
export function scenes(frames: Uint8Array, seconds: number): Shot[] {
  const look = features(frames);
  const n = look.length;
  if (n < 6) {
    return [{ start: 0, end: round(seconds), by: 'cut', took: 0, motion: 0 }];
  }
  const step = look.map((one, i) => (i ? apart(look[i - 1], one) : 0));
  const half = 7;
  const change = new Float32Array(n);
  for (let i = 2; i < n - 2; i++) {
    const [from, to] = [Math.max(0, i - half), Math.min(n, i + half)];
    const [left, right] = [average(look, from, i), average(look, i, to)];
    // What changes anyway, on either side, isn't a new scene.
    let own = 0;
    for (let k = from; k < i; k++) {
      own += apart(look[k], left) / (i - from) / 2;
    }
    for (let k = i; k < to; k++) {
      own += apart(look[k], right) / (to - i) / 2;
    }
    change[i] = Math.max(0, apart(left, right) - 0.72 * own);
  }
  const usual = [...change].sort((a, b) => a - b)[Math.floor(n * 0.6)];
  const least = Math.max(0.045, usual * 1.9);
  // A single frame can be a cut on its own, however lively its surroundings.
  const calm = [...step].sort((a, b) => a - b)[Math.floor(n * 0.8)];
  const found: Array<{ at: number; score: number }> = [];
  for (let i = 2; i < n - 1; i++) {
    const peak = change[i] >= least && change[i] >= Math.max(...change.slice(Math.max(0, i - 5), i)) && change[i] > Math.max(...change.slice(i + 1, i + 6));
    const jump = step[i] > Math.max(0.07, calm * 3.2) && step[i] > 2.2 * Math.max(step[i - 1], step[i + 1] ?? 0) && change[i] > 0.035;
    // The first moments of a film are it beginning, not a change.
    if ((peak && i > 6) || jump) {
      found.push({ at: i, score: change[i] + (jump ? 1 : 0) });
    }
  }
  // Two finds close together are one change: a move takes a while, a cut doesn't.
  const edges: Array<{ at: number; score: number }> = [];
  for (const one of found) {
    const last = edges.at(-1);
    if (last && one.at - last.at < (one.score > 1 && last.score > 1 ? 4 : 9)) {
      if (one.score > last.score) {
        edges[edges.length - 1] = one;
      }
    } else {
      edges.push(one);
    }
  }
  const starts = edges.map(({ at }) => {
    const [from, to] = [Math.max(1, at - half), Math.min(n - 1, at + half)];
    let sum = 0;
    let top = 0;
    let where = at;
    for (let i = from; i <= to; i++) {
      sum += step[i];
      if (step[i] > top) {
        top = step[i];
        where = i;
      }
    }
    // In a lively picture a cut is one step among many, and still several times as large as those around it.
    const others = [...step.slice(from, where), ...step.slice(where + 1, to + 1)].sort((a, b) => a - b);
    const busy = others[Math.floor(others.length * 0.85)] ?? 0;
    if ((top > 0.52 * sum && top > 0.05) || (top > 3.8 * busy && top > 0.1)) {
      return { at: where / FPS, by: 'cut' as const, took: 0 };
    }
    // The stretch in which most of the change happens.
    let run = 0;
    let [begin, end] = [from, to];
    for (let i = from; i <= to; i++) {
      run += step[i];
      if (run < sum * 0.12) {
        begin = i;
      }
      if (run < sum * 0.88) {
        end = i;
      }
    }
    return { at: at / FPS, by: 'move' as const, took: Math.max(1, end - begin) / FPS };
  });
  return [{ at: 0, by: 'cut' as const, took: 0 }, ...starts].map((one, i, list) => {
    const end = list[i + 1]?.at ?? seconds;
    const [a, b] = [Math.ceil(one.at * FPS) + 2, Math.floor(end * FPS) - 2];
    let moved = 0;
    for (let k = a; k < b; k++) {
      moved += step[k] ?? 0;
    }
    return { start: round(one.at), end: round(end), by: one.by, took: round(one.took), motion: round(b > a ? (moved / (b - a)) * FPS * 2.2 : 0) };
  });
}

export interface Weak {
  /** Stretches where nothing moves, in seconds. */
  still: Array<[number, number]>;
  /** Stretches where one colour fills nearly the whole frame. */
  empty: Array<[number, number]>;
}

/** Where a film sags: small RGB frames at 15 a second in, the stretches worth a second look out. */
export function weakness(frames: Uint8Array): Weak {
  const bytes = WIDTH * HEIGHT * 3;
  const count = Math.floor(frames.length / bytes);
  const moving = new Float32Array(count);
  const bare = new Float32Array(count);
  const bins = new Uint16Array(4096);
  for (let n = 0; n < count; n++) {
    bins.fill(0);
    let change = 0;
    let top = 0;
    for (let i = 0; i < bytes; i += 3) {
      const at = n * bytes + i;
      const [r, g, b] = [frames[at], frames[at + 1], frames[at + 2]];
      if (n) {
        change += Math.abs(r - frames[at - bytes]) + Math.abs(g - frames[at + 1 - bytes]) + Math.abs(b - frames[at + 2 - bytes]);
      }
      const bin = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      top = Math.max(top, ++bins[bin]);
    }
    moving[n] = change / bytes;
    bare[n] = top / (WIDTH * HEIGHT);
  }
  const runs = (is: (n: number) => boolean, least: number): Array<[number, number]> => {
    const found: Array<[number, number]> = [];
    let from = -1;
    for (let n = 1; n <= count; n++) {
      if (n < count && is(n)) {
        from = from < 0 ? n - 1 : from;
      } else if (from >= 0) {
        if ((n - from) / FPS >= least) {
          found.push([round(from / FPS), round(n / FPS)]);
        }
        from = -1;
      }
    }
    return found;
  };
  // Grain and a camera that breathes are movement a viewer doesn't count. One lively frame doesn't end a dull stretch.
  const calm = (n: number): boolean => moving[n] < 0.55 || ((moving[n - 1] ?? 0) < 0.55 && (moving[n + 1] ?? 0) < 0.55 && moving[n] < 1.4);
  return { still: runs(calm, 1.3), empty: runs((n) => bare[n] > 0.74, 1.2) };
}
