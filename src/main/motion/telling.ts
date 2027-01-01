// Goes along what is said in a film and looks at the picture at each phrase: does something new come with it, and does it
// show what one hears? Explainers people watch to the end do both for nearly every phrase. That was measured, see said.ts.
import { join } from 'node:path';
import { onBench } from './bench';
import type { Film } from './films';
import { canJudge } from './judge';
import { bytes, locate } from './programs';
import { arrivals, fitting, MASTERS, newness, type Phrase, phrasesOf, SMALL } from './said';
import { framesAt, paceOfFilm } from './study';

export interface Told extends Phrase {
  /** Something new comes into the picture while this is said. */
  fresh: boolean;
  /** How well the picture fits it, against all other phrases of the film. */
  fit?: number;
}

export interface Telling {
  phrases: Told[];
  fresh: number;
  fit?: number;
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** What the eye gets for every phrase. null when nobody speaks in the film, or next to nothing. */
export async function tellingOf(film: Film, signal?: AbortSignal, wait = false): Promise<Telling | null> {
  const phrases = phrasesOf(film.spoken).slice(0, 90);
  if (phrases.length < 3) {
    return null;
  }
  await paceOfFilm(film, signal);
  const small = film.own('cache', 'pace.mp4');
  const program = await locate('ffmpeg');
  const frames = program ? await bytes(program, ['-v', 'error', '-nostdin', '-i', small, '-an', '-vf', `fps=${SMALL.rate},scale=${SMALL.wide}:${SMALL.high}:flags=area`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], signal) : Buffer.alloc(0);
  const new_ = arrivals(newness(frames));
  // Pictures come a little before the word, or with it.
  const told: Told[] = phrases.map((phrase) => ({ ...phrase, fresh: new_.some((time) => time >= phrase.start - 0.4 && time <= phrase.end + 0.12) }));
  const fresh = told.filter((one) => one.fresh).length / told.length;
  if (!(await canJudge(wait))) {
    return { phrases: told, fresh };
  }
  const files = await framesAt(small, told.map(({ start, end }) => Math.min((film.timeline?.duration ?? end) - 0.05, (start + end) / 2 + 0.12)), film.own('cache', 'frames'), 480, signal);
  const near = await onBench<Array<{ near: number[] } | null>>('sense', { files, texts: told.map(({ text }) => text) }).catch(() => null);
  if (!near || near.some((one) => !one)) {
    return { phrases: told, fresh };
  }
  const { fits, mean } = fitting(near.map((one) => (one as { near: number[] }).near));
  return { phrases: told.map((one, i) => ({ ...one, fit: fits[i] })), fresh, fit: mean };
}

/** The phrases that want another picture, the worst first. */
export const poor = ({ phrases }: Telling): Told[] => phrases.filter(({ fresh, fit }) => !fresh || (fit !== undefined && fit < -0.3)).sort((a, b) => (a.fit ?? 0) - Number(!a.fresh) - ((b.fit ?? 0) - Number(!b.fresh)));

const quoted = (list: Told[], most: number): string => list.slice(0, most).map(({ start, text }) => `${round(start)} s “${text}”`).join('; ');

export function tellingInWords(telling: Telling): { lines: string[]; notes: string[] } {
  const { phrases, fresh, fit } = telling;
  const percent = (value: number): string => `${Math.round(value * 100)}%`;
  const still = phrases.filter((one) => !one.fresh);
  const off = phrases.filter((one) => one.fit !== undefined && one.fit < -0.3).sort((a, b) => (a.fit as number) - (b.fit as number));
  const lines = [
    `${phrases.length} phrases are spoken. With ${percent(fresh)} of them something new comes into the picture; in eight explainers people watch to the end it is ${percent(MASTERS.fresh[0])} to ${percent(MASTERS.fresh[1])}.`,
    fit === undefined ? '' : `How well the pictures go with the words: ${fit}. Those explainers have ${MASTERS.fits[0]} to ${MASTERS.fits[1]}, pictures in any order have 0. A small model says it, so trust your own eyes more.`,
  ].filter(Boolean);
  const notes = [
    fresh < 0.66 ? `Nothing new comes while one hears: ${quoted(still, 7)}. Each of these wants its own thing to see: a part that lights up, an object that arrives, a closer look.` : '',
    fit !== undefined && fit < 0.35 && off.length ? `The picture shows something else than what is said at ${quoted(off, 6)}. Show the noun of the phrase itself.` : '',
  ].filter(Boolean);
  return { lines, notes };
}

/** Every phrase under the picture it is heard over. */
export async function tellingSheets(film: Film, { phrases }: Telling, shown: (name: string) => string, signal?: AbortSignal): Promise<string[]> {
  const files = await framesAt(join(film.own('cache'), 'pace.mp4'), phrases.map(({ start, end }) => (start + end) / 2 + 0.12), film.own('cache', 'frames'), 480, signal);
  const sheets: string[] = [];
  for (let from = 0; from < Math.min(60, phrases.length); from += 20) {
    const out = shown(`telling-${from}`);
    await onBench('sheet', { cells: phrases.slice(from, from + 20).map(({ start, text, fresh, fit }, i) => ({ src: files[from + i], label: `${round(start)} ${text}`, tone: !fresh || (fit ?? 0) < -0.3 ? '#ffb38a' : undefined })), columns: 4, width: 1500, out });
    sheets.push(out);
  }
  return sheets;
}
