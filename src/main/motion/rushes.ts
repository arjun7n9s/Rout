// Raw footage: every clip of a pile gone through once, and a first cut out of the best of it. What makes a moment good is
// worked out in sift.ts. Here the files are read, and the pieces that are used are made ready for the timeline.
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { basename, dirname, extname } from 'node:path';
import type { TimelineEdit } from '../../shared/motion';
import { hideChildConsole } from '../console';
import { STYLES } from './compose';
import { balanced } from './desk';
import { probe, type Film } from './films';
import { treat, type Levels } from './footage';
import { beatsOf, kept, peaks, PEAKS_PER_SECOND, samples } from './hear';
import { pretty } from './markup';
import { locate, run } from './programs';
import { arrange, bestIn, heardIn, slotsFor, type Heard, type Moment, type Pace, type Rush, type Shot, type Survey } from './sift';
import createSifter from './sift-worker?nodeWorker';
import { makeTrack } from './sound';

/** Room to pull the edges of a shot out again by hand, in seconds. */
const HANDLE = 1;

/** What cameras and phones put before a name somebody gave a clip later: P1012036-, IMG_2034 , 20260612_143022_. */
const COUNTED = /^(?:[a-z]{1,5}[-_ ]?)?\d{3,}(?:[-_ ]?\d+)*[-_. ]+(?=.*[a-z]{3})/i;
export const called = (rel: string): string => pretty(basename(rel, extname(rel)).replace(COUNTED, ''));

/** Does something for each, a few at a time. */
async function each<T, R>(list: T[], most: number, work: (one: T, i: number) => Promise<R>): Promise<R[]> {
  const made = new Array<R>(list.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(most, list.length) }, async () => {
      while (next < list.length) {
        const i = next++;
        made[i] = await work(list[i], i);
      }
    }),
  );
  return made;
}

function sift(program: string, path: string, signal?: AbortSignal): Promise<Survey> {
  return new Promise((resolve, reject) => {
    const worker = createSifter({});
    const end = (error?: Error, survey?: Survey): void => {
      signal?.removeEventListener('abort', stop);
      void worker.terminate();
      if (survey) {
        resolve(survey);
      } else {
        reject(error ?? new Error('Stopped.'));
      }
    };
    const stop = (): void => end();
    signal?.addEventListener('abort', stop, { once: true });
    worker.once('message', ({ survey, error }: { survey?: Survey; error?: string }) => end(new Error(error), survey));
    worker.once('error', (error) => end(error instanceof Error ? error : new Error(String(error))));
    worker.postMessage({ program, path, hide: hideChildConsole() });
  });
}

/** When it was filmed, if the camera wrote it down. */
async function takenAt(path: string): Promise<string> {
  const program = await locate('ffprobe');
  const ran = program ? await run(program, ['-v', 'error', '-show_entries', 'format_tags=creation_time', '-of', 'default=nk=1:nw=1', path], { timeout: 15_000 }).catch(() => null) : null;
  const time = Date.parse(ran?.stdout.trim() ?? '');
  // Cameras whose clock was never set all filmed on the first of January.
  return Number.isFinite(time) && time > Date.UTC(2005, 0, 2) ? new Date(time).toISOString() : '';
}

export interface Gone extends Rush {
  moments: Moment[];
  heard: Heard | null;
}

/** The raw footage of a film: its videos, without what Rout made itself. */
export const rawIn = (film: Film): string[] => film.assets.filter(({ kind, path }) => kind === 'video' && !/^assets\/(cut|vendor|3d)\//.test(path)).map(({ path }) => path);

/** Goes through clips, each only once as long as it doesn't change. */
export async function goThrough(film: Film, files: string[], tell: (done: number) => void = () => undefined, signal?: AbortSignal): Promise<Gone[]> {
  const program = await locate('ffmpeg');
  if (!program) {
    throw new Error('FFmpeg is missing. Tools says how to get it.');
  }
  let done = 0;
  const gone = await each(files, Math.min(5, Math.max(2, Math.floor(availableParallelism() / 3))), async (rel): Promise<(Gone & { clock: string }) | null> => {
    const path = film.path(rel);
    const info = await probe(path);
    if (!info?.width || info.duration < 0.6) {
      return null;
    }
    const [survey, heard] = await Promise.all([
      kept(path, film.own('cache'), 'rushes 3', () => sift(program, path, signal)),
      info.sound ? kept(path, film.own('cache'), 'heard 1', async () => heardIn(await samples(path, 8000), 8000)) : null,
    ]);
    tell(++done / files.length);
    return { rel, seconds: info.duration, taken: '', clock: await takenAt(path), survey, heard, moments: bestIn(survey, Math.min(2.6, info.duration)) };
  });
  const found = gone.filter((one) => one !== null);
  // One clip without a time would end up anywhere. Then the names tell: cameras count.
  const clocks = found.every(({ clock }) => clock) && new Set(found.map(({ clock }) => clock)).size > found.length * 0.8;
  return found.map(({ clock, ...one }) => ({ ...one, taken: clocks ? clock : basename(one.rel) })).sort((a, b) => a.taken.localeCompare(b.taken, 'en', { numeric: true }));
}

export interface Wish {
  seconds: number;
  pace: Pace;
  /** A song that is in the film, a style Rout writes one in, or nothing. */
  music?: string;
  style?: string;
  files?: string[];
  /** Only these moments, in this order: a clip and a second of it. */
  picks?: Array<{ rel: string; at: number }>;
}

export interface Cut {
  shots: Array<Shot & { piece: string }>;
  music: string | null;
  bpm: number;
  start: number;
  seconds: number;
}

/** Shots of the last few cuts are kept, so that one can go back to them. Older ones that aren't in the film go. */
async function forget(film: Film): Promise<void> {
  const names = await readdir(film.path('assets/cut')).catch(() => []);
  const dated = await Promise.all(names.map(async (name) => ({ name, at: (await stat(film.path(`assets/cut/${name}`)).catch(() => null))?.mtimeMs ?? 0 })));
  const cuts = [...new Set(dated.sort((a, b) => b.at - a.at).map(({ name }) => name.split('-')[0]))].slice(0, 4);
  const used = new Set(film.timeline?.clips.map(({ src }) => src));
  await Promise.all(names.filter((name) => !cuts.includes(name.split('-')[0]) && !used.has(`assets/cut/${name}`)).map((name) => rm(film.path(`assets/cut/${name}`), { force: true })));
}

/** What the cut goes by: beats, hits, and how loud it is at a moment, as a share of its own loudest. */
async function rhythmOf(film: Film, rel: string) {
  const path = film.path(rel);
  const [beat, waves] = await Promise.all([beatsOf(path, film.own('cache')), peaks(path, film.own('cache'))]);
  const span = PEAKS_PER_SECOND * 2;
  const level = (at: number): number => {
    const part = waves.slice(Math.max(0, Math.round(at * PEAKS_PER_SECOND)), Math.round(at * PEAKS_PER_SECOND) + span);
    return part.length ? part.reduce((sum, value) => sum + value, 0) / part.length : 0;
  };
  const levels = Array.from({ length: Math.ceil(waves.length / span) }, (_, i) => level(i * 2)).filter((value) => value > 4).sort((a, b) => a - b);
  const [low, high] = [levels[Math.floor(levels.length * 0.05)] ?? 0, levels[Math.floor(levels.length * 0.95)] ?? 1];
  return { beats: beat.steady > 0.25 ? beat.beats : [], bpm: beat.bpm, hits: beat.hits, loud: (at: number) => (high - low < 12 ? 0.6 : (level(at) - low) / (high - low)) };
}

/** A first cut on the timeline: the best moments of the pile, on the beat, levelled in light and colour, with their own sound far behind the music. */
export async function roughCut(film: Film, wish: Wish, by: 'you' | 'agent', tell: (share: number, words: string) => void = () => undefined, signal?: AbortSignal): Promise<Cut> {
  const files = wish.files?.length ? wish.files : wish.picks?.length ? [...new Set(wish.picks.map(({ rel }) => rel))] : rawIn(film);
  if (files.length < 2 && !wish.picks?.length) {
    throw new Error('A first cut needs at least two clips. Put the raw footage into the film first.');
  }
  if (wish.style && !STYLES[wish.style]) {
    throw new Error(`There is no music called "${wish.style}". There is ${Object.keys(STYLES).join(', ')}.`);
  }
  const seconds = Math.min(600, Math.max(4, wish.seconds));
  tell(0, 'Going through the clips');
  const rushes = await goThrough(film, files, (share) => tell(share * 0.5, 'Going through the clips'), signal);
  if (!rushes.length) {
    throw new Error('None of these files has a moving picture.');
  }

  let music = wish.music ?? null;
  let rhythm: (Parameters<typeof slotsFor>[2] & { bpm: number }) | null = null;
  if (music) {
    rhythm = await rhythmOf(film, music);
  } else if (wish.style) {
    tell(0.5, 'Writing music for it');
    // It begins with room, opens after a third, and lets go at the end.
    const energy: Array<[number, number]> = [[0, 0.35], [Math.round(seconds * 0.14), 0.6], [Math.round(seconds * 0.36), 0.9], [Math.round(seconds * 0.84), 0.45]];
    const track = await makeTrack({ style: wish.style, seconds: seconds + 0.6, energy, seed: Math.round(Math.random() * 1000) });
    music = film.freeName('music.wav');
    await writeFile(film.path(music), track.wav);
    await film.learnSound(music, { role: 'music', speech: [] });
    rhythm = { beats: track.beats ?? [], bpm: track.bpm ?? 0, loud: (at) => (energy.findLast(([from]) => from <= at) ?? energy[0])[1] };
  }

  const slots = slotsFor(seconds, wish.pace, rhythm);
  const shots = arrange(rushes, slots, wish.picks);
  const frame = film.timeline ?? { width: 1920, height: 1080 };
  const shape = frame.width === frame.height ? 'square' : frame.width > frame.height ? 'wide' : 'tall';
  const stamp = Date.now().toString(36).slice(-4);
  let ready = 0;
  /** What its scopes showed in these seconds, taken together. */
  const levelsOf = ({ survey: { scopes } }: Gone, from: number, to: number): Levels => {
    const some = scopes.slice(Math.min(scopes.length - 1, Math.floor(from)), Math.max(Math.floor(from) + 1, Math.ceil(to)));
    const middle = (pick: (one: Levels) => number): number => some.reduce((sum, one) => sum + pick(one), 0) / some.length;
    const each = (name: 'low' | 'mid' | 'high'): number[] => [0, 1, 2].map((c) => middle((one) => one[name][c]));
    const grey = some.flatMap((one) => (one.grey ? [one.grey] : []));
    return { low: each('low'), mid: each('mid'), high: each('high'), colour: middle((one) => one.colour), grey: grey.length * 2 > some.length ? [0, 1, 2].map((c) => grey.reduce((sum, one) => sum + one[c], 0) / grey.length) : null };
  };
  // Shaky ones take longest, so they go first.
  const shaky = (rel: string): boolean => (rushes.find((one) => one.rel === rel)?.survey.shaky ?? 0) > 1.1;
  const line = shots.map((shot, i) => ({ shot, i })).sort((a, b) => Number(shaky(b.shot.rel)) - Number(shaky(a.shot.rel)));
  const made = await each(line, 5, async ({ shot, i }) => {
    const rush = rushes.find((one) => one.rel === shot.rel) as Gone;
    const info = await probe(film.path(shot.rel));
    const from = Math.max(0, shot.from - HANDLE);
    const to = Math.min(rush.seconds, shot.from + shot.duration + HANDLE);
    const piece = `assets/cut/${stamp}-${String(i + 1).padStart(2, '0')}-${called(shot.rel).replace(/[^\w-]+/g, '-').toLowerCase().slice(0, 40)}.mp4`;
    await mkdir(dirname(film.path(piece)), { recursive: true });
    const other = info?.width ? Math.abs(info.width / info.height - frame.width / frame.height) > 0.03 : false;
    const how = { balance: levelsOf(rush, from, to), steady: shaky(shot.rel), ...(other || (info?.width ?? 0) > 2200 ? { shape } : {}) };
    await treat(film, film.path(shot.rel), film.path(piece), { ...how, from, to, quick: true }, signal);
    await film.keepRecipe(piece, { src: shot.rel, from, to, how });
    tell(0.55 + (0.4 * ++ready) / shots.length, 'Getting the shots ready');
    return { ...shot, piece, lead: shot.from - from };
  });
  const pieces = made.sort((a, b) => a.start - b.start);

  // Another try takes the place of the last one. What somebody has built stays, and the cut goes behind it.
  const there = film.timeline?.clips ?? [];
  const seen = there.filter(({ kind }) => kind !== 'audio');
  const again = seen.length > 0 && seen.every(({ src }) => src?.startsWith('assets/cut/'));
  const old = again ? there.filter(({ kind, mix }) => kind !== 'audio' || mix?.role === 'music') : [];
  const start = seen.length && !again ? (film.timeline?.duration ?? 0) : 0;
  const edits: TimelineEdit[] = old.map(({ id }) => ({ op: 'remove', id }));
  edits.push(...pieces.map((shot): TimelineEdit => ({ op: 'add', src: shot.piece, name: called(shot.rel), start: Math.round((start + shot.start) * 1000) / 1000, duration: shot.duration, from: Math.round(shot.lead * 1000) / 1000, lane: 0 })));
  const end = Math.max(...pieces.map((shot) => shot.start + shot.duration));
  if (music && !there.some((clip) => clip.src === music && !old.includes(clip))) {
    edits.push({ op: 'add', src: music, start, duration: end, from: 0 });
  }
  await film.edit(edits, by, `laid a first cut of ${pieces.length} shots`);

  // What the clips sound like themselves stays, as the place it is: far behind the music, or alone.
  tell(0.97, 'Mixing the sound');
  const own = new Set(pieces.map(({ piece }) => piece));
  const clips = film.timeline?.clips.filter(({ src }) => src && own.has(src)) ?? [];
  const soft = clips.map(({ id }): TimelineEdit => ({ op: 'set', id, fadeIn: 0.1, fadeOut: 0.1, ...(music ? {} : { volume: 0.9 }) }));
  const tail = film.timeline?.clips.find(({ src }) => music && src === music);
  await film.edit([...clips.map(({ id }): TimelineEdit => ({ op: 'sound', id, plan: { role: 'place' } })), ...soft, ...(tail ? [{ op: 'set' as const, id: tail.id, fadeOut: 1.6 }] : [])], 'agent', 'mixed it');
  if (music) {
    const { edits: levels } = await balanced(film, signal).catch(() => ({ edits: [] as TimelineEdit[] }));
    await film.edit(levels, 'agent', 'mixed it');
  }
  void forget(film);
  return { shots: pieces, music, bpm: rhythm?.bpm ?? 0, start, seconds: end };
}
