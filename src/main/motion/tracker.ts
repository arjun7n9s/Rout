// Follows something through a video: where it is in every frame, how much larger or smaller it got and how it turned.
// Many small points are followed from frame to frame (Lucas-Kanade, on three sizes of the picture) and followed back
// again; only those that return to where they came from have a say, and the middle one of them decides. A box never holds
// only the thing: it is learned which spots in it go along and which belong to what's behind, and those lose their say.
// So that small errors don't add up, the thing is compared with how it looked at the start.

export interface Path {
  /** One entry for each frame. x and y are the middle in pixels of the small picture, turn is in degrees. */
  x: Float32Array;
  y: Float32Array;
  size: Float32Array;
  turn: Float32Array;
  /** 1 where it was really seen. */
  seen: Uint8Array;
}

export interface Frames {
  data: Uint8Array;
  width: number;
  height: number;
  count: number;
}

interface Level {
  data: Float32Array;
  width: number;
  height: number;
}

const LEVELS = 3;
const REACH = 7;

function pyramid(frames: Frames, n: number): Level[] {
  const { width, height } = frames;
  const first = Float32Array.from(frames.data.subarray(n * width * height, (n + 1) * width * height));
  const levels: Level[] = [{ data: first, width, height }];
  for (let l = 1; l < LEVELS; l++) {
    const from = levels[l - 1];
    const [w, h] = [from.width >> 1, from.height >> 1];
    const data = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const at = y * 2 * from.width + x * 2;
        data[y * w + x] = (from.data[at] + from.data[at + 1] + from.data[at + from.width] + from.data[at + from.width + 1]) / 4;
      }
    }
    levels.push({ data, width: w, height: h });
  }
  return levels;
}

function at({ data, width, height }: Level, x: number, y: number): number {
  const cx = Math.min(width - 1.001, Math.max(0, x));
  const cy = Math.min(height - 1.001, Math.max(0, y));
  const [ix, iy] = [cx | 0, cy | 0];
  const [fx, fy] = [cx - ix, cy - iy];
  const i = iy * width + ix;
  return (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) + (data[i + width] * (1 - fx) + data[i + width + 1] * fx) * fy;
}

const SIDE = REACH * 2 + 1;
const patch = new Float32Array(SIDE * SIDE);
const alongX = new Float32Array(SIDE * SIDE);
const alongY = new Float32Array(SIDE * SIDE);

/** Where a point of one frame went in the next, or null when there is nothing to hold on to. */
function step(from: Level[], to: Level[], x: number, y: number, guess: [number, number]): [number, number] | null {
  let [dx, dy] = [guess[0] / 2 ** LEVELS, guess[1] / 2 ** LEVELS];
  for (let l = LEVELS - 1; l >= 0; l--) {
    dx *= 2;
    dy *= 2;
    const [a, b] = [from[l], to[l]];
    const [px, py] = [x / 2 ** l, y / 2 ** l];
    let [xx, xy, yy] = [0, 0, 0];
    for (let j = 0, i = 0; j < SIDE; j++) {
      for (let k = 0; k < SIDE; k++, i++) {
        const [sx, sy] = [px + k - REACH, py + j - REACH];
        const gx = (at(a, sx + 1, sy) - at(a, sx - 1, sy)) / 2;
        const gy = (at(a, sx, sy + 1) - at(a, sx, sy - 1)) / 2;
        patch[i] = at(a, sx, sy);
        alongX[i] = gx;
        alongY[i] = gy;
        xx += gx * gx;
        xy += gx * gy;
        yy += gy * gy;
      }
    }
    const det = xx * yy - xy * xy;
    if (det < 1e-3 * (xx + yy) ** 2 || xx + yy < 60) {
      if (l === 0) {
        return null;
      }
      continue;
    }
    for (let round = 0; round < 10; round++) {
      let [ex, ey] = [0, 0];
      for (let j = 0, i = 0; j < SIDE; j++) {
        for (let k = 0; k < SIDE; k++, i++) {
          const off = patch[i] - at(b, px + dx + k - REACH, py + dy + j - REACH);
          ex += off * alongX[i];
          ey += off * alongY[i];
        }
      }
      const [mx, my] = [(yy * ex - xy * ey) / det, (xx * ey - xy * ex) / det];
      dx += mx;
      dy += my;
      if (mx * mx + my * my < 0.0009) {
        break;
      }
    }
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) > 90 / 2 ** l) {
      return null;
    }
  }
  return [x + dx, y + dy];
}

/** The middle value, where some count more than others. */
function middle(values: Array<[value: number, weight: number]>): number {
  const sorted = values.sort((a, b) => a[0] - b[0]);
  const half = sorted.reduce((sum, [, weight]) => sum + weight, 0) / 2;
  let sum = 0;
  return sorted.find(([, weight]) => (sum += weight) >= half)?.[0] ?? 0;
}

interface Pose {
  x: number;
  y: number;
  size: number;
  turn: number;
}

/** The box is a grid in the thing's own terms, and every cell has earned some trust. */
const CELLS = 14;

interface Spot {
  x: number;
  y: number;
  cell: number;
}

/** The places in the box that are easiest to find again: corners, not edges and not plain ground. */
function corners(level: Level, pose: Pose, width: number, height: number, trust: Float32Array, most: number): Spot[] {
  const found: Array<Spot & { good: number }> = [];
  const [cos, sin] = [Math.cos(pose.turn), Math.sin(pose.turn)];
  for (let j = 0; j < CELLS; j++) {
    for (let k = 0; k < CELLS; k++) {
      const [u, v] = [((k + 0.5) / CELLS - 0.5) * width * pose.size * 0.96, ((j + 0.5) / CELLS - 0.5) * height * pose.size * 0.96];
      const [x, y] = [pose.x + u * cos - v * sin, pose.y + u * sin + v * cos];
      if (x < 4 || y < 4 || x > level.width - 5 || y > level.height - 5) {
        continue;
      }
      let [xx, xy, yy] = [0, 0, 0];
      for (let b = -3; b <= 3; b++) {
        for (let a = -3; a <= 3; a++) {
          const gx = at(level, x + a + 1, y + b) - at(level, x + a - 1, y + b);
          const gy = at(level, x + a, y + b + 1) - at(level, x + a, y + b - 1);
          xx += gx * gx;
          xy += gx * gy;
          yy += gy * gy;
        }
      }
      found.push({ x, y, cell: j * CELLS + k, good: (xx + yy) / 2 - Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy) });
    }
  }
  return found
    .filter(({ good, cell }) => good > 40 && trust[cell] > 0.12)
    .sort((a, b) => Math.min(b.good, 4000) * trust[b.cell] - Math.min(a.good, 4000) * trust[a.cell])
    .slice(0, most);
}

const LOOKS = 28;

/** How the thing looks, as a small even picture of itself, however large and turned it is now. */
function likeness(level: Level, pose: Pose, width: number, height: number): Float32Array {
  const [cos, sin] = [Math.cos(pose.turn), Math.sin(pose.turn)];
  const seen = new Float32Array(LOOKS * LOOKS);
  for (let j = 0, i = 0; j < LOOKS; j++) {
    for (let k = 0; k < LOOKS; k++, i++) {
      const [u, v] = [((k + 0.5) / LOOKS - 0.5) * width * pose.size, ((j + 0.5) / LOOKS - 0.5) * height * pose.size];
      seen[i] = at(level, pose.x + u * cos - v * sin, pose.y + u * sin + v * cos);
    }
  }
  return seen;
}

/** 1 for the same look in any light. Only the spots that belong to the thing are asked. */
function alike(a: Float32Array, b: Float32Array, trust: Float32Array): number {
  const weight = (i: number): number => trust[((((i / LOOKS) | 0) * CELLS) / LOOKS | 0) * CELLS + (((i % LOOKS) * CELLS) / LOOKS | 0)] ** 2;
  let [sum, ma, mb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    const w = weight(i);
    sum += w;
    ma += w * a[i];
    mb += w * b[i];
  }
  ma /= sum || 1;
  mb /= sum || 1;
  let [ab, aa, bb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    const w = weight(i);
    ab += w * (a[i] - ma) * (b[i] - mb);
    aa += w * (a[i] - ma) ** 2;
    bb += w * (b[i] - mb) ** 2;
  }
  return ab / Math.sqrt(aa * bb || 1);
}

/** box: left, top, width and height in pixels, as the thing stands in frame `start`. */
export function follow(frames: Frames, start: number, box: [number, number, number, number]): Path {
  const { count } = frames;
  const [, , width, height] = box;
  const path: Path = { x: new Float32Array(count), y: new Float32Array(count), size: new Float32Array(count).fill(1), turn: new Float32Array(count), seen: new Uint8Array(count) };
  const begin: Pose = { x: box[0] + width / 2, y: box[1] + height / 2, size: 1, turn: 0 };
  const write = (n: number, pose: Pose, seen: boolean): void => {
    path.x[n] = pose.x;
    path.y[n] = pose.y;
    path.size[n] = pose.size;
    path.turn[n] = (pose.turn * 180) / Math.PI;
    path.seen[n] = seen ? 1 : 0;
  };
  write(start, begin, true);
  const first = pyramid(frames, start);
  const model = likeness(first[0], begin, width, height);

  // What moves differently from the rest loses trust quickly, and earns it slowly.
  const trust = new Float32Array(CELLS * CELLS).fill(0.5);
  for (const way of [1, -1]) {
    let pose = { ...begin };
    let before = first;
    let speed: [number, number] = [0, 0];
    let lost = 0;
    for (let n = start + way; n >= 0 && n < count; n += way) {
      const now = pyramid(frames, n);
      const kept: Array<{ from: Spot; to: [number, number]; weight: number }> = [];
      if (lost < 10) {
        for (const from of corners(before[0], pose, width, height, trust, 70)) {
          const to = step(before, now, from.x, from.y, speed);
          const back = to && step(now, before, to[0], to[1], [from.x - to[0], from.y - to[1]]);
          if (to && back && Math.hypot(back[0] - from.x, back[1] - from.y) < 0.8) {
            kept.push({ from, to, weight: trust[from.cell] ** 2 });
          }
        }
      }
      const enough = kept.length >= 5 && kept.reduce((sum, { weight }) => sum + weight, 0) > 0.5;
      if (enough) {
        const [mx, my] = [middle(kept.map(({ from, to, weight }) => [to[0] - from.x, weight])), middle(kept.map(({ from, to, weight }) => [to[1] - from.y, weight]))];
        const near = kept.filter(({ from, to }) => Math.hypot(to[0] - from.x - mx, to[1] - from.y - my) < 2.5 + Math.hypot(mx, my) * 0.2);
        const [grown, turned]: [Array<[number, number]>, Array<[number, number]>] = [[], []];
        for (let i = 0; i < near.length; i++) {
          for (let j = i + 1; j < near.length; j++) {
            const [ax, ay] = [near[j].from.x - near[i].from.x, near[j].from.y - near[i].from.y];
            const [bx, by] = [near[j].to[0] - near[i].to[0], near[j].to[1] - near[i].to[1]];
            const far = Math.hypot(ax, ay);
            if (far > 6) {
              const weight = near[i].weight * near[j].weight * far;
              grown.push([Math.hypot(bx, by) / far, weight]);
              turned.push([Math.atan2(ax * by - ay * bx, ax * bx + ay * by), weight]);
            }
          }
        }
        const size = grown.length > 8 ? Math.min(1.12, Math.max(0.89, middle(grown))) : 1;
        const turn = turned.length > 8 ? Math.min(0.14, Math.max(-0.14, middle(turned))) : 0;
        // Turned and grown around its own middle: then where do its points say the middle went?
        const [c, s] = [Math.cos(turn) * size, Math.sin(turn) * size];
        const expected = ({ x, y }: Spot): [number, number] => [pose.x + (x - pose.x) * c - (y - pose.y) * s, pose.y + (x - pose.x) * s + (y - pose.y) * c];
        const [dx, dy] = [middle(near.map(({ from, to, weight }) => [to[0] - expected(from)[0], weight])), middle(near.map(({ from, to, weight }) => [to[1] - expected(from)[1], weight]))];
        for (const { from, to } of kept) {
          const [ex, ey] = expected(from);
          const off = Math.hypot(to[0] - ex - dx, to[1] - ey - dy);
          trust[from.cell] += off < 0.9 ? (1 - trust[from.cell]) * 0.12 : off > 1.6 ? -trust[from.cell] * 0.3 : 0;
        }
        speed = [mx, my];
        pose = { x: pose.x + dx, y: pose.y + dy, size: Math.min(8, Math.max(0.12, pose.size * size)), turn: pose.turn + turn };
        lost = 0;
      } else {
        lost++;
        speed = [speed[0] * 0.8, speed[1] * 0.8];
        pose = { ...pose, x: pose.x + speed[0], y: pose.y + speed[1] };
      }
      // Back to where it really is, as long as it still looks like itself.
      let best = { like: alike(model, likeness(now[0], pose, width, height), trust), pose };
      const reach = lost ? 6 : 2;
      for (const near of [reach, reach / 2, 0.5]) {
        const centre = best.pose;
        for (const [ox, oy] of [[-near, 0], [near, 0], [0, -near], [0, near]]) {
          const tried = { ...centre, x: centre.x + ox, y: centre.y + oy };
          const like = alike(model, likeness(now[0], tried, width, height), trust);
          if (like > best.like + 0.002) {
            best = { like, pose: tried };
          }
        }
      }
      if (best.like > 0.72) {
        const pull = lost ? 1 : 0.35;
        pose = { ...pose, x: pose.x + (best.pose.x - pose.x) * pull, y: pose.y + (best.pose.y - pose.y) * pull };
        lost = best.like > 0.85 ? 0 : lost;
      }
      const outside = pose.x < 0 || pose.y < 0 || pose.x > frames.width || pose.y > frames.height;
      write(n, pose, enough && !outside);
      before = now;
    }
  }
  return calm(path);
}

/** Without the last trembling, which nobody would believe a label. */
function calm(path: Path): Path {
  const weights = [0.06, 0.24, 0.4, 0.24, 0.06];
  const soft = (values: Float32Array): Float32Array => values.map((_, i) => weights.reduce((sum, weight, k) => sum + weight * values[Math.min(values.length - 1, Math.max(0, i + k - 2))], 0));
  return { ...path, x: soft(path.x), y: soft(path.y), size: soft(soft(path.size)), turn: soft(soft(path.turn)) };
}
