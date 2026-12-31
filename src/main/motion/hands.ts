// What a person does to one clip that takes more than a number: seeing it whole while its camera is set, having its light
// measured, and running it at other speeds. The last makes a new piece out of what was filmed. That stays as it is.
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Filmed, FilmClip, Paced, Speeds, TimelineEdit } from '../../shared/motion';
import type { Righted } from '../../shared/shot';
import { onBench } from './bench';
import { look } from './engine';
import { probe, stamp, type Film, type Recipe } from './films';
import { levels, righted, treat, type Treatment } from './footage';
import { paced, retimed } from './retime';
import { called, goThrough, rawIn } from './rushes';
import { bestIn } from './sift';
import { framesAt } from './study';

function clipOf(film: Film, id: string): FilmClip & { src: string } {
  const clip = film.timeline?.clips.find((one) => one.id === id);
  if (!clip?.src || clip.kind === 'audio') {
    throw new Error('There is no picture there any more.');
  }
  return clip as FilmClip & { src: string };
}

const addressIn = (film: Film) => (path: string): string => `rout-film://${film.id}/${film.rel(path).split('/').map(encodeURIComponent).join('/')}`;

/** The clip as it was filmed, at shares of its time: without the camera and the look it was given here. */
export async function asFilmed(film: Film, id: string, shares: number[]): Promise<string[]> {
  const clip = clipOf(film, id);
  const address = addressIn(film);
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

/** Seconds of a piece that aren't seen, at both ends, to pull its edges out by hand. */
const HANDLE = 1;

/** Runs a clip at other speeds. What it was made of is made again from what was filmed, so nothing gets worse by trying. moment: from there on, or out of another file. */
export async function respeed(film: Film, id: string, wish: Speeds, signal?: AbortSignal, by: 'you' | 'agent' = 'you', moment?: { src: string; from: number }): Promise<string> {
  if (!Array.isArray(wish.points) || !wish.points.length || wish.points.some((one) => !Array.isArray(one) || !one.every((value) => Number.isFinite(value)))) {
    throw new Error('Speeds are [share of its time, speed] points, like [[0,1],[0.5,0.3],[1,1]].');
  }
  const clip = clipOf(film, id);
  if (clip.kind !== 'video') {
    throw new Error('Only footage can run at other speeds.');
  }
  const recipe = await film.recipe(clip.src);
  const src = moment?.src ?? recipe?.src ?? clip.src;
  const info = await probe(film.path(src));
  if (!info?.duration) {
    throw new Error('What was filmed is gone.');
  }
  const used = sourceAt(recipe, clip.from + clip.duration * clip.rate) - sourceAt(recipe, clip.from);
  const begins = moment?.from ?? sourceAt(recipe, clip.from);
  const seen = { from: begins, to: begins + used, seconds: clip.duration, whole: info.duration };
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

/** All that was filmed for a clip, or another file of the film, from beginning to end. */
export async function filmedOf(film: Film, id: string, other?: string): Promise<Filmed> {
  const clip = clipOf(film, id);
  const recipe = await film.recipe(clip.src);
  const own = recipe?.src ?? clip.src;
  const src = other ?? own;
  const info = await probe(film.path(src));
  if (clip.kind !== 'video' || !info?.duration) {
    throw new Error('Only footage has other moments.');
  }
  const used = Math.min(info.duration, sourceAt(recipe, clip.from + clip.duration * clip.rate) - sourceAt(recipe, clip.from));
  const [frames, gone] = await Promise.all([
    framesAt(film.path(src), Array.from({ length: 10 }, (_, i) => ((i + 0.5) / 10) * info.duration), film.own('cache', 'frames'), 200),
    goThrough(film, [src]).catch(() => []),
  ]);
  const best = gone.flatMap(({ survey }) => bestIn(survey, used, { most: 5, apart: 0.4 })).filter(({ score }) => score > 0.3).map(({ from }) => from);
  return { src, whole: info.duration, from: src === own ? sourceAt(recipe, clip.from) : Math.min(best[0] ?? 0, info.duration - used), used, pictures: frames.map(addressIn(film)), best };
}

/** The raw footage of the film, with a picture of each. */
export async function rawsOf(film: Film): Promise<Array<{ src: string; name: string; picture: string }>> {
  return Promise.all(
    rawIn(film).slice(0, 80).map(async (src) => {
      const info = await probe(film.path(src));
      const [picture] = await framesAt(film.path(src), [(info?.duration ?? 1) * 0.4], film.own('cache', 'frames'), 200);
      return { src, name: called(src), picture: addressIn(film)(picture) };
    }),
  );
}

/** Shows another moment in a clip, or another file: the cut, the camera and the look stay. */
export async function remoment(film: Film, id: string, moment: { src: string; from: number }, signal?: AbortSignal): Promise<void> {
  const clip = clipOf(film, id);
  const recipe = await film.recipe(clip.src);
  if (recipe?.speeds) {
    await respeed(film, id, recipe.speeds, signal, 'you', moment);
    return;
  }
  const info = await probe(film.path(moment.src));
  if (!info?.duration) {
    throw new Error('That file is gone.');
  }
  const used = Math.min(info.duration, clip.duration * clip.rate);
  const from = Math.min(info.duration - used, Math.max(0, moment.from));
  const round = (value: number): number => Math.round(value * 1000) / 1000;
  const another = moment.src !== (recipe?.src ?? clip.src);
  const more: TimelineEdit[] = another ? [{ op: 'set', id, name: called(moment.src) }] : [];
  const label = another ? `put ${called(moment.src)} in the place of ${clip.name}` : `chose another moment of ${clip.name}`;
  if (!recipe) {
    await film.edit([{ op: 'swap', id, src: moment.src, from: round(from), duration: round(used / clip.rate) }, ...more], 'you', label);
    return;
  }
  const [start, end] = [Math.max(0, from - HANDLE), Math.min(info.duration, from + used + HANDLE)];
  const { width = 1920, height = 1080 } = film.timeline ?? {};
  const shaky = another ? ((await goThrough(film, [moment.src]).catch(() => []))[0]?.survey.shaky ?? 0) > 1.1 : recipe.how.steady;
  const shape = Math.abs(info.width / info.height - width / height) > 0.03 || info.width > 2200 ? (width === height ? 'square' : width > height ? 'wide' : 'tall') : undefined;
  const how = { ...recipe.how, steady: shaky, shape, ...(recipe.how.balance ? { balance: await levels(film.path(moment.src), from, used, signal) } : {}) };
  const piece = `assets/cut/${stamp()}-${called(moment.src).replace(/[^\w-]+/g, '-').toLowerCase().slice(0, 40)}.mp4`;
  await mkdir(dirname(film.path(piece)), { recursive: true });
  await treat(film, film.path(moment.src), film.path(piece), { ...how, from: start, to: end, quick: true }, signal);
  await film.keepRecipe(piece, { src: moment.src, from: start, to: end, how });
  await film.edit([{ op: 'swap', id, src: piece, from: round(from - start), duration: round(used / clip.rate) }, ...more], 'you', label);
}
