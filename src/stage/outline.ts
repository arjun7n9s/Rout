// Makes flat things solid: a logo, an icon, letters of any font. The picture is read once, its edges are followed finer than
// a pixel, and every piece gets a front, a back, sides and a small bevel for the light to catch.
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from 'three';

export type Point = [number, number];
/** One piece of a drawing: its outside and the holes in it. y goes up. */
export interface Piece {
  outside: Point[];
  holes: Point[][];
}

const area = (loop: Point[]): number => loop.reduce((sum, [x, y], i) => {
  const [nx, ny] = loop[(i + 1) % loop.length];
  return sum + (x * ny - nx * y) / 2;
}, 0);

const holds = (loop: Point[], [x, y]: Point): boolean => {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [[ax, ay], [bx, by]] = [loop[i], loop[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) {
      inside = !inside;
    }
  }
  return inside;
};

/** Leaves out every point that lies on the way anyway. */
function plain(loop: Point[], slack: number): Point[] {
  if (loop.length < 8) {
    return loop;
  }
  const far = loop.reduce((best, point, i) => (Math.hypot(point[0] - loop[0][0], point[1] - loop[0][1]) > Math.hypot(loop[best][0] - loop[0][0], loop[best][1] - loop[0][1]) ? i : best), 0);
  const line = [...loop, loop[0]];
  const kept = new Set([0, far]);
  const parts: Array<[number, number]> = [[0, far], [far, loop.length]];
  for (let part = parts.pop(); part; part = parts.pop()) {
    const [from, to] = part;
    const [[ax, ay], [bx, by]] = [line[from], line[to]];
    const long = Math.hypot(bx - ax, by - ay) || 1e-9;
    let [worst, at] = [slack, -1];
    for (let i = from + 1; i < to; i++) {
      const off = Math.abs((bx - ax) * (line[i][1] - ay) - (by - ay) * (line[i][0] - ax)) / long;
      if (off > worst) {
        [worst, at] = [off, i];
      }
    }
    if (at > 0) {
      kept.add(at);
      parts.push([from, at], [at, to]);
    }
  }
  return [...kept].sort((a, b) => a - b).map((i) => loop[i]);
}

/** Reading pixels cuts a tip off every corner. Where two long sides nearly meet, they meet again. */
function sharp(loop: Point[], tip = 2.4): Point[] {
  const made: Point[] = [];
  for (let i = 0; i < loop.length; i++) {
    const [before, a, b, after] = [-1, 0, 1, 2].map((k) => loop[(i + k + loop.length) % loop.length]);
    const [ux, uy, vx, vy] = [a[0] - before[0], a[1] - before[1], after[0] - b[0], after[1] - b[1]];
    const [short, u, v] = [Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(ux, uy), Math.hypot(vx, vy)];
    const bend = (ux * vy - uy * vx) / (u * v || 1);
    if (loop.length > 4 && short < tip && u > short * 4 && v > short * 4 && Math.abs(bend) > 0.35) {
      const along = ((b[0] - a[0]) * vy - (b[1] - a[1]) * vx) / (ux * vy - uy * vx);
      const corner: Point = [a[0] + ux * along, a[1] + uy * along];
      if (along > -0.2 && Math.hypot(corner[0] - a[0], corner[1] - a[1]) < tip * 4) {
        made.push(corner);
        i++;
        continue;
      }
    }
    made.push(a);
  }
  return made;
}

/** Follows the edges of a drawing. ink is how much of each pixel is covered, 0 to 1, with nothing at the border. */
export function trace(ink: ArrayLike<number>, width: number, height: number, slack = 0.3): Piece[] {
  const next = new Int32Array(width * height * 2).fill(-1);
  const upright = width * height;
  const covered = (i: number): boolean => ink[i] >= 0.5;
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const i = y * width + x;
      const code = (covered(i) ? 1 : 0) + (covered(i + 1) ? 2 : 0) + (covered(i + width + 1) ? 4 : 0) + (covered(i + width) ? 8 : 0);
      if (code === 0 || code === 15) {
        continue;
      }
      const [top, right, bottom, left] = [i, upright + i + 1, i + width, upright + i];
      const full = code === 5 || code === 10 ? ink[i] + ink[i + 1] + ink[i + width] + ink[i + width + 1] >= 2 : false;
      // From where to where the edge runs through this square, with what is covered on its left.
      const ways: Record<number, number[]> = {
        1: [left, top], 2: [top, right], 3: [left, right], 4: [right, bottom], 6: [top, bottom], 7: [left, bottom], 8: [bottom, left], 9: [bottom, top],
        11: [bottom, right], 12: [right, left], 13: [right, top], 14: [top, left], 5: full ? [left, bottom, right, top] : [left, top, right, bottom], 10: full ? [top, left, bottom, right] : [top, right, bottom, left],
      };
      const way = ways[code];
      for (let k = 0; k < way.length; k += 2) {
        next[way[k]] = way[k + 1];
      }
    }
  }
  const spot = (edge: number): Point => {
    const flat = edge < upright;
    const i = flat ? edge : edge - upright;
    const j = flat ? i + 1 : i + width;
    const share = (0.5 - ink[i]) / (ink[j] - ink[i]);
    const [x, y] = [i % width, Math.floor(i / width)];
    return flat ? [x + share, height - y] : [x, height - y - share];
  };
  const loops: Point[][] = [];
  for (let start = 0; start < next.length; start++) {
    if (next[start] < 0) {
      continue;
    }
    const loop: Point[] = [];
    for (let edge = start; next[edge] >= 0; ) {
      loop.push(spot(edge));
      const after = next[edge];
      next[edge] = -1;
      edge = after;
    }
    // Specks are dirt.
    if (Math.abs(area(loop)) > 6) {
      loops.push(sharp(plain(loop, slack)));
    }
  }
  const pieces = loops.filter((loop) => area(loop) > 0).sort((a, b) => area(a) - area(b)).map((outside): Piece => ({ outside, holes: [] }));
  for (const hole of loops.filter((loop) => area(loop) < 0)) {
    pieces.find(({ outside }) => holds(outside, hole[0]))?.holes.push(hole);
  }
  // From left to right, the way they are read.
  const left = ({ outside }: Piece): number => Math.min(...outside.map(([x]) => x));
  return pieces.sort((a, b) => left(a) - left(b));
}

const STEPS = 5;

/** How far it is from a point in a direction to the next edge. */
function room(loops: Point[][], [x, y]: Point, dx: number, dy: number): number {
  let near = Infinity;
  for (const loop of loops) {
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const [[ax, ay], [bx, by]] = [loop[j], loop[i]];
      const [ex, ey] = [bx - ax, by - ay];
      const across = dx * ey - dy * ex;
      if (Math.abs(across) > 1e-9) {
        const far = ((ax - x) * ey - (ay - y) * ex) / across;
        const along = ((ax - x) * dy - (ay - y) * dx) / across;
        if (far > 0.01 && far < near && along >= 0 && along <= 1) {
          near = far;
        }
      }
    }
  }
  return near;
}

interface Joint {
  /** Where the bevel ends on the front. */
  inner: Point;
  /** Which way the side looks just before this point and just after it. */
  before: Point;
  after: Point;
}

/** What happens at every point of an outline: how far the bevel goes in, and whether light runs over it or breaks. */
function joints(loop: Point[], all: Point[][], bevel: number): Joint[] {
  const count = loop.length;
  const sides = loop.map(([x, y], i) => {
    const [nx, ny] = loop[(i + 1) % count];
    const long = Math.hypot(nx - x, ny - y) || 1e-9;
    return { x: (ny - y) / long, y: (x - nx) / long, long };
  });
  const made = loop.map(([x, y], i): Joint => {
    const [a, b] = [sides[(i + count - 1) % count], sides[i]];
    const straight = a.x * b.x + a.y * b.y;
    const reach = 1 / Math.max(0.3, 1 + straight);
    const [mx, my] = [-(a.x + b.x) * reach, -(a.y + b.y) * reach];
    const long = Math.hypot(mx, my) || 1e-9;
    // In a thin stroke the bevels of both sides share the room there is.
    const deep = bevel ? Math.min(bevel, (0.42 * room(all, [x, y], mx / long, my / long)) / long) : 0;
    // Round corners shine as one surface, and the long side next to a short one stays flat.
    const [wa, wb] = [a.long * a.long, b.long * b.long];
    const [sx, sy] = [a.x * wa + b.x * wb, a.y * wa + b.y * wb];
    const size = Math.hypot(sx, sy) || 1e-9;
    const round = straight > 0.5;
    return { inner: [x + mx * deep, y + my * deep], before: round ? [sx / size, sy / size] : [a.x, a.y], after: round ? [sx / size, sy / size] : [b.x, b.y] };
  });
  // Sides shorter than the bevel would turn round. They end in one point instead.
  for (let pass = 0; pass < 24; pass++) {
    let turned = 0;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const [p, q] = [made[i].inner, made[j].inner];
      const way = (q[0] - p[0]) * (loop[j][0] - loop[i][0]) + (q[1] - p[1]) * (loop[j][1] - loop[i][1]);
      if (way < -1e-9) {
        const middle: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        [made[i].inner, made[j].inner] = [middle, [...middle]];
        turned++;
      }
    }
    if (!turned) {
      break;
    }
  }
  return made;
}

/** The triangles of a front, or null when they don't fill it: then its outline crosses itself. */
function filled(loops: Vector2[][]): number[][] | null {
  const triangles = ShapeUtils.triangulateShape(loops[0], loops.slice(1));
  const all = loops.flat();
  const covered = triangles.reduce((sum, [a, b, c]) => sum + Math.abs((all[b].x - all[a].x) * (all[c].y - all[a].y) - (all[c].x - all[a].x) * (all[b].y - all[a].y)) / 2, 0);
  const wanted = loops.reduce((sum, loop) => sum + ShapeUtils.area(loop), 0);
  return Math.abs(covered - wanted) <= wanted * 0.02 + 2 ? triangles : null;
}

/**
 * A piece with depth. It stands around z = 0, its bevel is part of its outline, not on top of it. The first group is its
 * front and back, with the drawing it was cut from laid over them, the second its sides. wide and tall are the drawing's.
 */
export function solid({ outside, holes }: Piece, deep: number, bevel: number, wide: number, tall: number): BufferGeometry {
  const [places, normals]: [number[], number[]] = [[], []];
  const loops = [outside, ...holes];
  let edge = Math.min(bevel, deep / 2);
  let corners = loops.map((loop) => joints(loop, loops, edge));
  const inner = (): Vector2[][] => corners.map((loop) => loop.map(({ inner: [x, y] }) => new Vector2(x, y)));
  let front = inner();
  let triangles = filled(front);
  for (; !triangles && edge > 0; triangles = filled(front)) {
    edge = edge > bevel / 5 ? edge / 2 : 0;
    corners = loops.map((loop) => joints(loop, loops, edge));
    front = inner();
  }
  // From the front over its bevel, along the side and over the other bevel to the back.
  const rings = Array.from({ length: (STEPS + 1) * 2 }, (_, k) => {
    const ahead = k <= STEPS;
    const turn = ((ahead ? k : 2 * STEPS + 1 - k) / STEPS) * (Math.PI / 2);
    const z = deep / 2 - edge * (1 - Math.cos(turn));
    return { inset: 1 - Math.sin(turn), z: ahead ? z : -z, out: Math.sin(turn), along: ahead ? Math.cos(turn) : -Math.cos(turn) };
  });
  loops.forEach((loop, l) => {
    const corner = (which: number, ring: (typeof rings)[number], [nx, ny]: Point): void => {
      const [[x, y], [ix, iy]] = [loop[which], corners[l][which].inner];
      places.push(x + (ix - x) * ring.inset, y + (iy - y) * ring.inset, ring.z);
      normals.push(nx * ring.out, ny * ring.out, ring.along);
    };
    for (let i = 0; i < loop.length; i++) {
      const j = (i + 1) % loop.length;
      const [here, there] = [corners[l][i].after, corners[l][j].before];
      for (let k = 0; k < rings.length - 1; k++) {
        const [near, far] = [rings[k], rings[k + 1]];
        corner(i, near, here);
        corner(i, far, here);
        corner(j, far, there);
        corner(i, near, here);
        corner(j, far, there);
        corner(j, near, there);
      }
    }
  });
  const around = places.length / 3;
  const all = front.flat();
  for (const triangle of triangles ?? ShapeUtils.triangulateShape(front[0], front.slice(1))) {
    for (const [order, z] of [[triangle, deep / 2], [[...triangle].reverse(), -deep / 2]] as const) {
      for (const i of order) {
        places.push(all[i].x, all[i].y, z);
        normals.push(0, 0, Math.sign(z));
      }
    }
  }
  const made = new BufferGeometry();
  made.setAttribute('position', new BufferAttribute(new Float32Array(places), 3));
  made.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  made.setAttribute('uv', new BufferAttribute(new Float32Array(Array.from({ length: (places.length / 3) * 2 }, (_, i) => places[Math.floor(i / 2) * 3 + (i % 2)] / (i % 2 ? tall : wide))), 2));
  made.addGroup(around, places.length / 3 - around, 0);
  made.addGroup(0, around, 1);
  return made;
}
