// Things that stick to something in a video: finds the path (tracker.ts) and leaves it in the film where scenes can use it.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { probe, type Film } from './films';
import { bytes, locate } from './programs';
import type { Path } from './tracker';
import createTracker from './track-worker?nodeWorker';

const FPS = 30;
const WIDE = 640;
const MOST = 40;

function followed(message: object): Promise<Path> {
  return new Promise((resolve, reject) => {
    const worker = createTracker({});
    worker.once('message', (answer: { path?: Path; error?: string }) => {
      void worker.terminate();
      if (answer.path) {
        resolve(answer.path);
      } else {
        reject(new Error(answer.error));
      }
    });
    worker.once('error', reject);
    worker.postMessage(message);
  });
}

export interface Tracked {
  rel: string;
  name: string;
  /** Seconds of the video it was looked for in. */
  from: number;
  to: number;
  /** Stretches where it wasn't to be seen. */
  lost: Array<[number, number]>;
  /** Some places to check: second, and left, top, width and height in percent. */
  places: Array<{ time: number; box: [number, number, number, number] }>;
}

const round = (value: number, places = 2): number => Math.round(value * 10 ** places) / 10 ** places;

/** box: left, top, width, height in percent of the picture, as the thing stands at second `at`. */
export async function track(film: Film, path: string, name: string, at: number, box: [number, number, number, number], range?: [number, number], signal?: AbortSignal): Promise<Tracked> {
  const info = await probe(path);
  const program = await locate('ffmpeg');
  if (!info?.duration || !info.width || !program) {
    throw new Error('That file has no moving picture.');
  }
  const from = Math.max(0, range?.[0] ?? Math.max(0, at - MOST / 2));
  const to = Math.min(info.duration, range?.[1] ?? info.duration, from + MOST);
  if (at < from || at > to) {
    throw new Error(`Second ${at} is outside ${round(from)} to ${round(to)}.`);
  }
  const width = Math.min(WIDE, info.width);
  const height = Math.round(((width / info.width) * info.height) / 2) * 2;
  const data = await bytes(program, ['-v', 'error', '-nostdin', '-ss', String(from), '-t', String(to - from), '-i', path, '-an', '-vf', `fps=${FPS},scale=${width}:${height},format=gray`, '-f', 'rawvideo', '-'], signal);
  const count = Math.floor(data.length / (width * height));
  if (count < 2) {
    throw new Error('There is hardly anything to follow in that stretch.');
  }
  const [left, top, wide, high] = [(box[0] / 100) * width, (box[1] / 100) * height, (box[2] / 100) * width, (box[3] / 100) * height];
  if (wide < 8 || high < 8) {
    throw new Error('That is too small to follow: at least two percent of the picture.');
  }
  const start = Math.min(count - 1, Math.round((at - from) * FPS));
  const made = await followed({ frames: { data: new Uint8Array(data.buffer, data.byteOffset, count * width * height).slice(), width, height, count }, start, box: [left, top, wide, high] });

  const lost: Array<[number, number]> = [];
  for (let n = 0; n < count; n++) {
    if (!made.seen[n]) {
      const last = lost.at(-1);
      if (last && n / FPS - last[1] < 0.15) {
        last[1] = n / FPS;
      } else {
        lost.push([n / FPS, n / FPS]);
      }
    }
  }
  const gone = lost.filter(([a, b]) => b - a > 0.2).map(([a, b]): [number, number] => [round(from + a), round(from + b)]);
  const row = (values: Float32Array, scale: number, places: number): string => `[${[...values].map((value) => round(value * scale, places)).join(',')}]`;
  const rel = `assets/track-${name}.js`;
  await mkdir(dirname(film.path(rel)), { recursive: true });
  await writeFile(
    film.path(rel),
    `// Where "${name}" is in a video, ${FPS} times a second from ${round(from)} s on: x and y in percent, how large it got, how it turned. For kit.follow.\n(window.routTracks ??= {})[${JSON.stringify(name)}] = { from: ${round(from, 3)}, fps: ${FPS}, shape: [${info.width}, ${info.height}], lost: ${JSON.stringify(gone)},\nx: ${row(made.x, 100 / width, 2)},\ny: ${row(made.y, 100 / height, 2)},\nsize: ${row(made.size, 1, 3)},\nturn: ${row(made.turn, 1, 1)} };\n`,
  );
  await film.inHead(`<script src="${rel}"></script>`);
  const places = Array.from({ length: 8 }, (_, i) => Math.round(((i + 0.5) / 8) * (count - 1))).map((n) => {
    const [w, h] = [wide * made.size[n], high * made.size[n]];
    return { time: from + n / FPS, box: [((made.x[n] - w / 2) / width) * 100, ((made.y[n] - h / 2) / height) * 100, (w / width) * 100, (h / height) * 100] as [number, number, number, number] };
  });
  return { rel, name, from, to: from + count / FPS, lost: gone, places };
}
