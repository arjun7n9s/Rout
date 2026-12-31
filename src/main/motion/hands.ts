// What a person does to one clip that takes more than a number: seeing it whole while its camera is set, having its light
// measured, and running it at other speeds. The last makes a new piece out of what was filmed. That stays as it is.
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { FilmClip, Paced, Speeds, TimelineEdit } from '../../shared/motion';
import { speedAt, type Righted } from '../../shared/shot';
import { onBench } from './bench';
import { look } from './engine';
import { probe, stamp, type Film, type Recipe } from './films';
import { levels, righted, treat, type Treatment } from './footage';
import { retimed } from './retime';
import { framesAt } from './study';

function clipOf(film: Film, id: string): FilmClip & { src: string } {
  const clip = film.timeline?.clips.find((one) => one.id === id);
  if (!clip?.src || clip.kind === 'audio') {
    throw new Error('There is no picture there any more.');
  }
  return clip as FilmClip & { src: string };
}

/** The clip as it was filmed, at shares of its time: without the camera and the look it was given here. */
export async function asFilmed(film: Film, id: string, shares: number[]): Promise<string[]> {
  const clip = clipOf(film, id);
  const address = (path: string): string => `rout-film://${film.id}/${film.rel(path).split('/').map(encodeURIComponent).join('/')}`;
  if (clip.kind === 'image') {
    return shares.map(() => address(film.path(clip.src)));
  }
  const times = shares.map((share) => clip.from + Math.min(0.98, Math.max(0.01, share)) * clip.duration * clip.rate);
  if (clip.kind === 'scene') {
    const { stills } = await film.alone(clip.src, (page) => look(film, { page, at: times }));
    return stills.map(({ path }) => address(path));
  }
  return (await framesAt(film.path(clip.src), times, film.own('cache', 'frames'), 720)).map(address);
}

/** Where the thing one looks at is, in percent of the picture. Null when nothing stands out. */
export async function subjectOf(film: Film, id: string): Promise<[number, number] | null> {
  const clip = clipOf(film, id);
  const path = clip.kind === 'image' ? film.path(clip.src) : clip.kind === 'video' ? (await framesAt(film.path(clip.src), [clip.from + clip.duration * clip.rate * 0.6], film.own('cache', 'frames'), 720))[0] : null;
  const place = path ? await onBench<{ x: number; y: number } | null>('where', { src: path }).catch(() => null) : null;
  return place ? [Math.round(place.x * 100), Math.round(place.y * 100)] : null;
}

/** What its blacks, whites and greys need, by what is in it. */
export async function rightOf(film: Film, id: string): Promise<Righted> {
  const clip = clipOf(film, id);
  if (clip.kind === 'scene') {
    throw new Error('Scenes have the colours they were given. This is for footage and photos.');
  }
  return righted(await levels(film.path(clip.src), clip.kind === 'image' ? 0 : clip.from, clip.kind === 'image' ? 0 : clip.duration * clip.rate));
}

/** Which second of the source a moment of a piece shows. */
function sourceAt(recipe: Recipe | null, shown: number): number {
  if (!recipe) {
    return shown;
  }
  const { curve } = recipe.speeds ?? {};
  if (!curve) {
    return recipe.from + shown * (typeof recipe.how.speed === 'number' ? recipe.how.speed : 1);
  }
  const next = Math.min(curve.length - 1, Math.max(1, curve.findIndex(([, at]) => at >= shown)));
  const [[a, x], [b, y]] = [curve[next - 1], curve[next]];
  return recipe.from + a + ((b - a) * (shown - x)) / Math.max(1e-6, y - x);
}
const shownAt = (curve: Array<[number, number]>, second: number): number => {
  const next = Math.min(curve.length - 1, Math.max(1, curve.findIndex(([at]) => at >= second)));
  const [[a, x], [b, y]] = [curve[next - 1], curve[next]];
  return x + ((y - x) * (second - a)) / Math.max(1e-6, b - a);
};

/** Writes down how a piece was made, unless it can't be made again a little differently. */
export async function remember(film: Film, rel: string, path: string, { from = 0, to, ...how }: Treatment): Promise<void> {
  const [info, src] = [await probe(path), film.rel(path)];
  if (!info?.duration || src.startsWith('..') || src.startsWith('.rout/') || how.hold || how.reverse) {
    return;
  }
  const end = Math.min(info.duration, to ?? info.duration);
  if (!Array.isArray(how.speed)) {
    await film.keepRecipe(rel, { src, from, to: end, how });
    return;
  }
  const given = how.speed.map(([at, speed]): [number, number] => [Number(at) - from, Number(speed)]).sort((a, b) => a[0] - b[0]);
  const curve = retimed(given, end - from);
  const long = (curve[curve.length - 1] ?? [0, 1])[1];
  // As the editor shows it: how fast at which share of its time.
  const points = Array.from({ length: 9 }, (_, i): [number, number] => {
    const [a, b] = [Math.max(0, i / 8 - 0.02), Math.min(1, i / 8 + 0.02)].map((share) => sourceAt({ src, from: 0, to: end, how: {}, speeds: { points: [], keep: true, curve } }, share * long));
    return [i / 8, Math.round(((b - a) / ((Math.min(1, i / 8 + 0.02) - Math.max(0, i / 8 - 0.02)) * long)) * 100) / 100];
  });
  await film.keepRecipe(rel, { src, from, to: end, how, speeds: { points, keep: true, curve } });
}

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

/** Seconds of a piece that aren't seen, at both ends, to pull its edges out by hand. */
const HANDLE = 1;

/** Runs a clip at other speeds. What it was made of is made again from what was filmed, so nothing gets worse by trying. */
export async function respeed(film: Film, id: string, wish: Speeds, signal?: AbortSignal, by: 'you' | 'agent' = 'you'): Promise<string> {
  if (!Array.isArray(wish.points) || !wish.points.length || wish.points.some((one) => !Array.isArray(one) || !one.every((value) => Number.isFinite(value)))) {
    throw new Error('Speeds are [share of its time, speed] points, like [[0,1],[0.5,0.3],[1,1]].');
  }
  const clip = clipOf(film, id);
  if (clip.kind !== 'video') {
    throw new Error('Only footage can run at other speeds.');
  }
  const recipe = await film.recipe(clip.src);
  const src = recipe?.src ?? clip.src;
  const info = await probe(film.path(src));
  if (!info?.duration) {
    throw new Error('What was filmed is gone.');
  }
  const seen = { from: sourceAt(recipe, clip.from), to: sourceAt(recipe, clip.from + clip.duration * clip.rate), seconds: clip.duration, whole: info.duration };
  const { from, to, seconds, speed } = paced(wish, seen);
  const [first, last] = [speed[0][1], speed[speed.length - 1][1]];
  const start = Math.max(0, from - HANDLE * first);
  const end = Math.min(info.duration, to + HANDLE * last);
  const even = speed.every(([, value]) => Math.abs(value - first) < 0.004);
  const points: Array<[number, number]> = [[start, first], ...speed.filter(([at]) => at > start + 0.001 && at < end - 0.001), [end, last]];
  const curve = even ? [[0, 0], [end - start, (end - start) / first]] as Array<[number, number]> : retimed(points.map(([at, value]): [number, number] => [at - start, value]), end - start);
  const how = { ...recipe?.how, speed: even ? (Math.abs(first - 1) < 0.004 ? undefined : first) : points };
  const piece = `assets/cut/${stamp()}-${(src.split('/').pop() ?? 'clip').replace(/\.[a-z0-9]+$/i, '').replace(/[^\w-]+/g, '-').toLowerCase().slice(0, 40)}.mp4`;
  await mkdir(dirname(film.path(piece)), { recursive: true });
  await treat(film, film.path(src), film.path(piece), { ...how, from: start, to: end }, signal);
  await film.keepRecipe(piece, { src, from: start, to: end, how, speeds: { points: wish.points, keep: wish.keep, curve } });
  const lead = shownAt(curve, from - start);
  const now = film.timeline?.clips.find((one) => one.id === id);
  if (!now) {
    throw new Error('The clip was taken out meanwhile.');
  }
  // What comes after it on its lane goes along when it got longer or shorter.
  const more = seconds - now.duration;
  const later = Math.abs(more) < 0.002 ? [] : (film.timeline?.clips ?? []).filter((one) => one.kind !== 'audio' && one.lane === now.lane && one.id !== id && one.movable && one.start >= now.start + now.duration - 0.06);
  const move = (one: FilmClip): TimelineEdit => ({ op: 'move', id: one.id, start: Math.round((one.start + more) * 1000) / 1000 });
  await film.edit(
    [...(more > 0 ? later.map(move) : []), { op: 'swap', id, src: piece, from: Math.round(lead * 1000) / 1000, duration: Math.round(seconds * 1000) / 1000 }, ...(more > 0 ? [] : later.map(move))],
    by,
    `changed the speed of ${clip.name}`,
  );
  const short = wish.keep && seconds < clip.duration - 0.02;
  return short ? `There is only ${info.duration.toFixed(1)} s of it, so it got ${(clip.duration - seconds).toFixed(1)} s shorter` : even ? `${clip.name} runs at ${Math.round(first * 100) / 100}×` : `${clip.name} has its ramp`;
}

/** How a clip runs now, and how much more was filmed than is seen of it. */
export async function speedsOf(film: Film, id: string): Promise<Paced> {
  const clip = clipOf(film, id);
  const recipe = await film.recipe(clip.src);
  const info = clip.kind === 'video' ? await probe(film.path(recipe?.src ?? clip.src)) : null;
  const constant = (typeof recipe?.how.speed === 'number' ? recipe.how.speed : 1) * clip.rate;
  return {
    points: recipe?.speeds?.points ?? [[0, constant], [1, constant]],
    keep: recipe?.speeds?.keep ?? true,
    src: recipe?.src ?? clip.src,
    from: sourceAt(recipe, clip.from),
    used: sourceAt(recipe, clip.from + clip.duration * clip.rate) - sourceAt(recipe, clip.from),
    whole: info?.duration ?? 0,
  };
}
