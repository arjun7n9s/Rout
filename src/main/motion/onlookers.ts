// Where people look all through a film, for the light in the viewer that goes where their eyes go.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { EyeTrack } from '../../shared/motion';
import type { Film } from './films';
import { gazes, placeOf, tooFar, type Gaze } from './gaze';
import { ffmpeg } from './programs';
import { jumpsOf, paceOfFilm } from './study';

/** Five looks a second. A long film gets fewer, so that nobody waits long. */
const EVERY = 0.2;
const MOST = 240;

/** Frames by what is on them: after a small change most of a film looks the way it did. */
const known = new Map<string, Gaze>();
const tracks = new Map<string, { of: string; made: Promise<EyeTrack | null> }>();

async function watch(film: Film): Promise<EyeTrack | null> {
  const pace = await paceOfFilm(film);
  const every = Math.max(EVERY, pace.seconds / MOST);
  const folder = film.own('cache', 'eyes');
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await ffmpeg(['-i', film.own('cache', 'pace.mp4'), '-vf', `fps=${1 / every},scale=480:-2`, '-q:v', '4', join(folder, 'f%04d.jpg')]);
  const files = (await readdir(folder)).sort().map((name) => join(folder, name));
  const marks = await Promise.all(files.map(async (path) => createHash('sha1').update(await readFile(path)).digest('hex')));
  const fresh = marks.flatMap((mark, i) => (known.has(mark) || marks.indexOf(mark) < i ? [] : [i]));
  // In small lots: a sheet or a cutout somebody waits for gets its turn in between.
  for (let at = 0; at < fresh.length; at += 24) {
    const some = fresh.slice(at, at + 24);
    const seen = await gazes(some.map((i) => ({ path: files[i], time: i * every })), { wait: true });
    if (seen.length < some.length) {
      return null;
    }
    some.forEach((i, n) => known.set(marks[i], seen[n]));
  }
  const all = marks.map((mark) => known.get(mark) as Gaze);
  for (const old of [...known.keys()].slice(0, Math.max(0, known.size - 2000))) {
    known.delete(old);
  }
  if (!all.length) {
    return null;
  }
  const { across, down } = all[0].map;
  const cells = new Uint8Array(all.length * across * down);
  all.forEach(({ map }, i) => cells.set(map.cells, i * across * down));
  const far = tooFar(await jumpsOf(film, pace).catch(() => []));
  return {
    every,
    looks: all.map(({ spots }) => spots.slice(0, 3).map(({ x, y, share }) => ({ x, y, share }))),
    heat: { across, down, cells },
    cuts: (pace.cuts ?? []).map(({ at }) => at),
    far: far.map(({ at, seconds, far: way, from, to }) => ({ at, words: `People look ${placeOf(from, false)}, and the next shot wants them ${placeOf(to, false)}, ${Math.round(way * 100)}% of the picture away. It's over after ${Math.round(seconds * 10) / 10} s.` })),
  };
}

/** Everything the light needs, for the film as it is now. Nothing when the eyes can't be had. */
export async function eyesOver(film: Film): Promise<EyeTrack | null> {
  if (!film.timeline?.clips.length) {
    return null;
  }
  const of = await film.fingerprint();
  const last = tracks.get(film.id);
  if (last?.of === of) {
    return last.made;
  }
  const made = (last?.made ?? Promise.resolve(null)).catch(() => null).then(() => watch(film));
  const track = { of, made };
  tracks.set(film.id, track);
  const forget = (): void => {
    if (tracks.get(film.id) === track) {
      tracks.delete(film.id);
    }
  };
  made.then((done) => done ?? forget(), forget);
  return made;
}
