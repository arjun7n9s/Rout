// Who plays what in the sound of a film, how loud each of them is, and whether the voice comes through.
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { FilmClip, SoundPlan, TimelineEdit } from '../../shared/motion';
import { soundClips, writeSound } from './engine';
import { type Film, probe } from './films';
import { beatsOf, earsFor, loudness, mixdown, samples, sensible, shares, transcribe } from './hear';
import { type Span, tapeStop, valueAt } from './mix';
import { bytes, ffmpeg, locate } from './programs';
import { wav } from './synth';

export type Role = NonNullable<SoundPlan['role']>;

export interface Seat {
  clip: FilmClip;
  role: Role;
  /** Loudness of the part that is used, before its volume. Null for sounds too short or too quiet to say. */
  lufs: number | null;
  peak: number;
}

/** Where everybody sits, in LUFS: the voice first, the rest around it. */
const LEVELS = { voice: -16, music: -19, leading: -15, place: -34, under: -23.5 };
/** A line is easy to follow when it stands this many dB above the rest. */
export const HEARD = 7;
/** How far music steps back under a voice, in dB. */
const ROOM = 12;
const MUSIC = /music|score|soundtrack|song|theme|track|beat|lofi|melod|instrumental/i;
const PLACE = /ambien|atmos|room[- ]?tone|wind|rain|crowd|street|forest|sea|static|\bair\b/i;

const round = (value: number, places = 1): number => Math.round(value * 10 ** places) / 10 ** places;
const db = (factor: number): number => 20 * Math.log10(Math.max(1e-6, factor));

/** When somebody speaks in a sound of the film. Listened for once, then known. */
export async function speechIn(film: Film, src: string, signal?: AbortSignal): Promise<Span[]> {
  const known = film.knownSound(src).speech;
  if (known) {
    return known;
  }
  const path = film.path(decodeURIComponent(src));
  const length = (await probe(path))?.duration ?? 0;
  let spans: Span[] = [];
  // The quick English ears do: when somebody speaks counts here, not what they say.
  const ears = earsFor('en') ? 'en' : earsFor('auto') ? 'auto' : null;
  if (length >= 0.4 && length < 900 && ears) {
    const heard = await transcribe(path, film.own('cache'), ears, signal).catch(() => []);
    const { words, foreign } = sensible(heard);
    spans = (foreign ? heard : words).reduce<Span[]>((list, word) => {
      const last = list.at(-1);
      if (last && word.start - last[1] < 0.35) {
        last[1] = Math.max(last[1], word.end);
      } else {
        list.push([word.start, word.end]);
      }
      return list;
    }, []);
    // A crowd murmurs and a song has a line here and there. Somebody who speaks fills more of it.
    if (length > 8 && spans.reduce((sum, [start, end]) => sum + end - start, 0) < length * 0.25) {
      spans = [];
    }
  } else if (/voice|narrat|speech|dialog|interview/i.test(src)) {
    let at = 0;
    for (const [start, end] of (await loudness(path)).silences) {
      if (start - at > 0.1) {
        spans.push([at, start]);
      }
      at = end;
    }
    if (length - at > 0.1) {
      spans.push([at, length]);
    }
  }
  await film.learnSound(src, { speech: spans });
  return spans;
}

async function roleOf(film: Film, clip: FilmClip, signal?: AbortSignal): Promise<Role> {
  const src = clip.src as string;
  const said = clip.mix?.role ?? film.knownSound(src).role;
  if (said) {
    return said;
  }
  const name = `${src} ${clip.name}`;
  if (clip.kind === 'audio' && clip.duration > 5 && MUSIC.test(name)) {
    return 'music';
  }
  if ((await speechIn(film, src, signal)).length) {
    return 'voice';
  }
  if (clip.duration < 6) {
    return 'effect';
  }
  return !PLACE.test(name) && (await beatsOf(film.path(decodeURIComponent(src)), film.own('cache')).catch(() => null))?.bpm ? 'music' : 'place';
}

/** What has been measured stays known: a film can have a hundred small sounds, and few of them change. */
const measured = new Map<string, Promise<Pick<Seat, 'lufs' | 'peak'>>>();

/** Everybody who is heard, with their part and how loud they are. */
export async function seats(film: Film, signal?: AbortSignal): Promise<Seat[]> {
  await mkdir(film.own('cache'), { recursive: true });
  const clips = soundClips(film);
  const list: Array<Seat | null> = clips.map(() => null);
  const roles: Role[] = [];
  for (const clip of clips) {
    roles.push(await roleOf(film, clip, signal));
  }
  const measure = async (clip: FilmClip, i: number): Promise<void> => {
    const path = film.path(decodeURIComponent(clip.src as string));
    const info = await probe(path);
    if (!info?.sound) {
      return;
    }
    const used = clip.duration * clip.rate;
    const key = `${path} ${(await stat(path)).mtimeMs} ${clip.from} ${used}`;
    const known = measured.get(key) ?? (async () => {
      const part = clip.from > 0.05 || used < info.duration - 0.05;
      const cut = film.own('cache', `seat-${i}.wav`);
      if (part) {
        await ffmpeg(['-ss', String(clip.from), '-t', String(used), '-i', path, '-vn', '-c:a', 'pcm_s16le', cut], { signal });
      }
      const { lufs, peak } = await loudness(part ? cut : path);
      await rm(cut, { force: true });
      return { lufs: lufs !== null && lufs > -60 ? lufs : null, peak: peak ?? -60 };
    })();
    measured.set(key, known);
    known.catch(() => measured.delete(key));
    list[i] = { clip, role: roles[i], ...(await known) };
  };
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < clips.length) {
      const i = next++;
      await measure(clips[i], i);
    }
  }));
  return list.filter((seat): seat is Seat => seat !== null);
}

/** Gives everybody their level: voices even, music that makes room for them, places far back, effects under the voice. */
export async function balanced(film: Film, signal?: AbortSignal): Promise<{ seats: Seat[]; edits: TimelineEdit[] }> {
  const all = await seats(film, signal);
  const spoken = all.some(({ role }) => role === 'voice');
  const words = film.spoken;
  const edits = all.flatMap(({ clip, role, lufs, peak }): TimelineEdit[] => {
    const plan: SoundPlan = { ...clip.mix, role };
    let { volume } = clip;
    if (role === 'effect') {
      // How loud a hit should be is a matter of taste. Only what would drown the rest is taken down, and what lies under words.
      const under = words.reduce((sum, [, start, end]) => sum + Math.max(0, Math.min(end, clip.start + clip.duration) - Math.max(start, clip.start)), 0);
      volume = Math.min(volume, 10 ** ((-5 - peak) / 20), lufs !== null && under > 0.12 ? 10 ** ((LEVELS.under - lufs) / 20) : 9);
    } else if (lufs !== null) {
      // A place is far back. When it is the story, a hum everybody is meant to hear, it was made louder on purpose, and may be.
      const place = Math.min(LEVELS.place + 8, Math.max(LEVELS.place - 4, lufs + db(clip.volume)));
      const level = role === 'voice' ? LEVELS.voice : role === 'place' ? place : spoken ? LEVELS.music : LEVELS.leading;
      volume = Math.min(3.9, 10 ** ((level - lufs) / 20));
    }
    if (role === 'music' && spoken) {
      plan.room ??= ROOM;
    }
    return [
      ...(Math.abs(volume - clip.volume) > 0.015 ? [{ op: 'set' as const, id: clip.id, volume: round(volume, 2) }] : []),
      ...(JSON.stringify(plan) !== JSON.stringify(clip.mix) ? [{ op: 'sound' as const, id: clip.id, plan }] : []),
    ];
  });
  return { seats: all, edits };
}

/** How far each stretch of speech stands above everything else that plays at the time, in dB. */
export async function clarity(film: Film, all: Seat[], signal?: AbortSignal): Promise<Array<{ start: number; end: number; over: number }>> {
  const voices = new Set(all.filter(({ role }) => role === 'voice').map(({ clip }) => clip.id));
  if (!voices.size || voices.size === all.length) {
    return [];
  }
  const RATE = 8000;
  const [voice, rest] = [film.own('cache', 'voices.wav'), film.own('cache', 'rest.wav')];
  await writeSound(film, voice, (clip) => voices.has(clip.id), signal);
  await writeSound(film, rest, (clip) => !voices.has(clip.id), signal);
  // Where words live. A bass under a voice doesn't hide it.
  const narrow = async (path: string): Promise<Float32Array> => {
    const out = path.replace('.wav', '-mid.wav');
    await ffmpeg(['-i', path, '-af', 'highpass=f=350,lowpass=f=3600', '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_s16le', out], { signal });
    return samples(out, RATE);
  };
  const [speaks, others] = [await narrow(voice), await narrow(rest)];
  // As loud as they are among each other, not as each is by itself.
  const mix = await mixdown(film, film.own('cache', 'mix.wav'), signal);
  const [ours, theirs] = mix ? shares([await samples(voice, RATE), await samples(rest, RATE)], await samples(mix, RATE)) : [1, 1];
  const power = (wave: Float32Array, start: number, end: number): number => {
    let sum = 0;
    const [from, to] = [Math.max(0, Math.floor(start * RATE)), Math.min(wave.length, Math.ceil(end * RATE))];
    for (let i = from; i < to; i++) {
      sum += wave[i] * wave[i];
    }
    return Math.sqrt(sum / Math.max(1, to - from));
  };
  const spans: Span[] = [];
  for (const { clip } of all.filter(({ role }) => role === 'voice')) {
    for (const [a, b] of await speechIn(film, clip.src as string, signal)) {
      const [from, to] = [Math.max(a, clip.from), Math.min(b, clip.from + clip.duration * clip.rate)];
      if (to - from > 0.25) {
        spans.push([clip.start + (from - clip.from) / clip.rate, clip.start + (to - clip.from) / clip.rate]);
      }
    }
  }
  // In pieces of about a second and a half, or one loud hit hides in a long sentence.
  return spans
    .sort((a, b) => a[0] - b[0])
    .flatMap(([start, end]) => {
      const pieces = Math.max(1, Math.round((end - start) / 1.5));
      return Array.from({ length: pieces }, (_, i): Span => [start + ((end - start) * i) / pieces, start + ((end - start) * (i + 1)) / pieces]);
    })
    .map(([start, end]) => ({ start: round(start, 2), end: round(end, 2), over: round(db(power(speaks, start, end) * ours) - db(power(others, start, end) * theirs)) }));
}

/** The moment a sound is stopped like a tape, as a clip of its own: the last beat, slowing down. */
export async function stopped(film: Film, clip: FilmClip, at: number): Promise<Extract<TimelineEdit, { op: 'add' }>> {
  const RATE = 48_000;
  const SLOWS = 0.85;
  const program = await locate('ffmpeg');
  if (!program) {
    throw new Error('FFmpeg is missing.');
  }
  const from = clip.from + (at - clip.start) * clip.rate;
  const all = await bytes(program, ['-v', 'error', '-nostdin', '-ss', String(from), '-t', '1', '-i', film.path(decodeURIComponent(clip.src as string)), '-vn', '-ac', '2', '-ar', String(RATE), '-f', 'f32le', '-']);
  const both = new Float32Array(all.buffer.slice(all.byteOffset, all.byteOffset + all.length - (all.length % 8)));
  const side = (which: number): Float32Array => tapeStop(Float32Array.from({ length: both.length / 2 }, (_, i) => both[i * 2 + which]), Math.round(RATE * SLOWS));
  const rel = film.freeName(`${clip.id}-stop.wav`);
  await mkdir(dirname(film.path(rel)), { recursive: true });
  await writeFile(film.path(rel), wav({ left: side(0), right: side(1) }));
  await film.learnSound(rel, { role: 'effect', speech: [] });
  return { op: 'add', id: stopName(clip.id, at), src: rel, start: round(at, 3), duration: SLOWS, volume: round(clip.volume * (clip.curve ? valueAt(clip.curve, at - clip.start - 0.05) : 1), 2) };
}

export const stopName = (id: string, at: number): string => `${id}-stop-${Math.round(at * 100)}`;

/** Every sound with its part, for the agent. */
export function seatsInWords(all: Seat[]): string {
  return all
    .map(({ clip, role, lufs, peak }) => {
      const loud = lufs !== null ? `${round(lufs + db(clip.volume))} LUFS` : `peak ${round(peak + db(clip.volume))} dB`;
      return `- ${clip.id}: ${role}, ${round(clip.start, 2)}–${round(clip.start + clip.duration, 2)} s, volume ${clip.volume}, ${loud}`;
    })
    .join('\n');
}

