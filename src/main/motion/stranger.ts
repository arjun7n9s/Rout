// Somebody who had nothing to do with the film watches it and says what a friend wouldn't. It's a new conversation with an
// agent that knows neither the plan nor the work that went into it, only what is on the screen.
import { join } from 'node:path';
import type { AgentId } from '../../shared/types';
import { onBench } from './bench';
import { styleOf, techniques } from './craft';
import { errand } from './errand';
import type { Film } from './films';
import { asLines, earsFor, mixdown, sensible, transcribe } from './hear';
import { framesAt, paceOfFilm } from './study';

export interface Remark {
  from: number;
  to: number;
  weak: string;
  instead: string;
  technique?: string;
}

export interface View {
  /** What they take it to be about, from the pictures alone. */
  about: string;
  stays: boolean;
  why: string;
  remarks: Remark[];
}

const ON_A_SHEET = 24;
const SHEETS = 4;

/** The film as sheets of frames with their times, small enough to see all of it at once. */
async function sheets(film: Film, folder: string, signal?: AbortSignal): Promise<{ files: string[]; perSecond: number }> {
  // It was drawn small to be measured, and that drawing is enough to look at.
  await paceOfFilm(film, signal);
  const seconds = film.timeline?.duration ?? 1;
  const count = Math.min(ON_A_SHEET * SHEETS, Math.max(12, Math.round(seconds * 2)));
  const times = Array.from({ length: count }, (_, i) => ((i + 0.5) * seconds) / count);
  const frames = await framesAt(film.own('cache', 'pace.mp4'), times, film.own('cache', 'frames'), 480, signal);
  const ratio = (film.timeline?.width ?? 16) / (film.timeline?.height ?? 9);
  const files: string[] = [];
  for (let n = 0; n < frames.length; n += ON_A_SHEET) {
    const out = join(folder, `stranger-${n / ON_A_SHEET + 1}.jpg`);
    await onBench('sheet', { cells: frames.slice(n, n + ON_A_SHEET).map((src, i) => ({ src, label: `${times[n + i].toFixed(1)} s` })), columns: ratio < 1 ? 8 : 6, width: 1536, ratio, out });
    files.push(out);
  }
  return { files, perSecond: Math.round((count / seconds) * 10) / 10 };
}

/** What is said, and when. */
async function spoken(film: Film, signal?: AbortSignal): Promise<string> {
  const ears = earsFor('en') ? 'en' : 'auto';
  if (!earsFor(ears)) {
    return '';
  }
  const mix = await mixdown(film, film.own('cache', 'mix.wav'), signal).catch(() => null);
  return mix ? asLines(sensible(await transcribe(mix, film.own('cache'), ears, signal).catch(() => [])).words) : '';
}

function read(answer: string, seconds: number, known: Set<string>): View {
  let data: Partial<View>;
  try {
    data = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)) as Partial<View>;
  } catch {
    throw new Error("What came back wasn't about the film.");
  }
  const remarks = (Array.isArray(data.remarks) ? data.remarks : [])
    .filter((one) => one && one.weak && one.instead)
    .slice(0, 5)
    .map((one) => ({
      from: Math.min(seconds, Math.max(0, Number(one.from) || 0)),
      to: Math.min(seconds, Math.max(0, Number(one.to) || seconds)),
      weak: String(one.weak).slice(0, 400),
      instead: String(one.instead).slice(0, 500),
      ...(one.technique && known.has(String(one.technique)) ? { technique: String(one.technique) } : {}),
    }));
  return { about: String(data.about ?? '').slice(0, 300), stays: data.stays !== false, why: String(data.why ?? '').slice(0, 300), remarks };
}

export async function strangersView(film: Film, { agent, wish, folder }: { agent: AgentId; wish: string; folder: string }, signal?: AbortSignal): Promise<View & { sheets: string[] }> {
  const all = await techniques();
  const [{ files, perSecond }, words, style] = await Promise.all([sheets(film, folder, signal), spoken(film, signal), styleOf(film)]);
  // Without this, every film is asked to explain itself, and ends as a diagram.
  const manner = style?.style
    ? `\nIt's cut in a manner of its own, “${style.title}”: ${style.how}. Its pictures: ${style.style.pictures}. Its type: ${style.style.type}. It is made for ${style.use}, and not ${style.not}. Judge it as a film of that kind. What you suggest keeps to that manner, its kind of pictures and its type. A remark that turns it into another kind of film, a diagram, an explanation, a list, helps nobody.`
    : '';
  const list = all.filter((one) => one.moves || one.group === 'showing').map((one) => `${one.id}: ${one.title}`).join('; ');
  const ask = `You edit short films for a living and have seen thousands. Somebody you don't know made the one in these pictures. You see it for the first time, and you owe nobody anything.

The pictures are its frames in reading order, ${perSecond} for every second, each with its time. It is ${film.timeline?.duration} s long.
${words ? `What is spoken, and when:\n${words}\n` : 'Nobody speaks in it.\n'}
It was ordered with these words: “${wish.slice(0, 1200)}”${manner}

Watch it the way people do: on a phone, with the sound off and the thumb ready to go on. First write down what you take it to be about: what it is, for whom, and what it wants from one, only from what can be seen and read in the pictures. Don't guess from the order. ${style ? 'It may leave open what its manner leaves open, but not what it is about.' : "If it can't be told, that is your first remark."} Then say what you would tell a colleague you respect: not whether it's good, but what to change so that people watch to the end and show it to somebody. Look for, in this order:
1. Something the voice talks about and the picture only names. A word on a photo is a label, not an idea. What would one see if it really happened in front of us?
2. The first two seconds: a question, or an announcement?
3. The same shot again: the same composition, the same kind of picture with the same kind of word, the same way to arrive.
4. No peak. Is there a shot one would describe to a friend?
5. Pictures that are wrong for the words, or hard to read: the subject small, cut off, covered, dark on dark, two things fighting.
6. A stretch in which nothing changes.
7. One mood from start to end: nothing in light, colour or size tells that something has changed.
8. A stretch that belongs to another film: other pictures, other type, other colours than before, and the story gives no reason.
9. A picture that only illustrates one word, and not what is being said: a rocket for growth, a globe for the internet.
Leave small things alone while there are big ones. Don't praise. Don't ask for words that repeat what one sees anyway, and for nothing the person ruled out. What they asked for by name stays in the film: say how it would work, not that it should go.

Answer with JSON and nothing else: {"about":"what you take it to be, in one or two sentences","stays":true,"why":"one sentence: where the thumb moves, or what holds it","remarks":[{"from":7.5,"to":9.5,"weak":"what is weak, concretely","instead":"what one would see there instead, so that somebody could build it, in one or two sentences","technique":"an id from the list, if one of them does it"}]}. Three to five remarks, the one that changes most first. Use no tools and look at nothing else.

Techniques there are: ${list}`;
  return errand({ agent, ask: [ask], show: files, effort: 'medium', signal }, async (_room, answer) => ({ ...read(answer, film.timeline?.duration ?? 0, new Set(all.map((one) => one.id))), sheets: files }));
}

const time = (value: number): string => String(Math.round(value * 10) / 10);

/** What reached somebody who had the sound off. Only the one who made it knows whether that is what it says. */
export const understood = (view: View): string => (view.about ? `With the sound off they took it to be: “${view.about}” If that isn't what the film is there to say, say it, early and large.` : '');

/** The remarks as lines for the one who made the film. */
export const remarksInWords = (view: View): string[] =>
  view.remarks.map(({ from, to, weak, instead, technique }) => `${time(from)}–${time(to)} s: ${weak.replace(/\.?$/, '.')} Instead: ${instead.replace(/\.?$/, '.')}${technique ? ` (craft: ${technique})` : ''}`);
