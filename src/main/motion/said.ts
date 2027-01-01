// What is said in a film, word by word, on the film's own clock. Scenes hang their pictures on it (kit.said), and Rout goes
// along it to see whether the eye is shown what the ear is told. Only arithmetic in here.
import type { FilmTimeline } from '../../shared/motion';

/** A word, when it starts and when it ends. */
export type Spoken = [text: string, start: number, end: number];

export interface Phrase {
  text: string;
  start: number;
  end: number;
}

const round = (value: number): number => Math.round(value * 1000) / 1000;

/** The words of every voice on the timeline, where they are heard. known: the words of a sound file, on the file's clock. */
export function spokenIn(timeline: FilmTimeline | null, known: (src: string) => Spoken[] | undefined): Spoken[] {
  return (timeline?.clips ?? [])
    .filter(({ kind, src, hidden }) => (kind === 'audio' || kind === 'video') && src && !hidden)
    .flatMap(({ src, start, duration, from, rate }) =>
      (known(src as string) ?? []).flatMap(([text, a, b]): Spoken[] => {
        const [begin, end] = [start + (a - from) / rate, start + (b - from) / rate];
        return begin >= start - 0.02 && begin < start + duration - 0.02 ? [[text, round(begin), round(Math.min(end, start + duration))]] : [];
      }),
    )
    .sort((a, b) => a[1] - b[1]);
}

/** Words without times of their own, spread over the line they stand in by how long they take to say. */
export function spreadOver(lines: Array<{ text: string; start: number; end: number }>): Spoken[] {
  return lines.flatMap(({ text, start, end }) => {
    const words = text.split(/\s+/).filter(Boolean);
    const long = (word: string): number => word.length + (/[,;:]$/.test(word) ? 4 : /[.!?]$/.test(word) ? 6 : 2);
    const whole = words.reduce((sum, word) => sum + long(word), 0) || 1;
    let at = start;
    return words.map((word): Spoken => {
      const from = at;
      at += ((end - start) * long(word)) / whole;
      return [word, round(from), round(Math.min(end, at - 0.03))];
    });
  });
}

/** What is said, in pieces of a few words, the way one takes it in: a pause or a full stop ends one. */
export function phrasesOf(words: Spoken[], most = 8): Phrase[] {
  const groups: Spoken[][] = [];
  for (const word of words) {
    const last = groups.at(-1);
    const before = last?.at(-1);
    if (!last || !before || last.length >= most || word[1] - before[2] > 0.42 || /[.!?…]["”’)]*$/.test(before[0]) || (last.length > 3 && /[,;:—–]$/.test(before[0]))) {
      groups.push([word]);
    } else {
      last.push(word);
    }
  }
  // A word alone belongs to what comes right after it, or came right before.
  const whole = groups.reduce<Spoken[][]>((list, group, i) => {
    const before = list.at(-1);
    const ended = before && /[.!?…]["”’)]*$/.test(before.at(-1)?.[0] ?? '');
    if (before && !ended && (group.length === 1 || before.length === 1) && before.length + group.length <= most + 1 && group[0][1] - (before.at(-1) as Spoken)[2] < 0.6) {
      before.push(...group);
    } else {
      list.push([...groups[i]]);
    }
    return list;
  }, []);
  return whole.map((group) => ({ text: group.map(([text]) => text).join(' '), start: group[0][1], end: (group.at(-1) as Spoken)[2] }));
}

const plain = (text: string): string[] => text.toLowerCase().normalize('NFKD').replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];

/** Everywhere a few words are said one after the other, whatever stands between them. */
export function findSaid(words: Spoken[], what: string): Phrase[] {
  const wanted = plain(what);
  const all = words.flatMap(([text, start, end]) => plain(text).map((word) => ({ word, start, end })));
  if (!wanted.length) {
    return [];
  }
  return all.flatMap((_, i) => (wanted.every((word, k) => all[i + k]?.word === word) ? [{ text: what, start: all[i].start, end: all[i + wanted.length - 1].end }] : []));
}

/**
 * From when to when a scene plays that goes with these words: from a little before the first to a little before what is said
 * after the last. Long stretches are given by their beginning and their end: "when you put them on … the cabin is gone".
 */
export function spanOf(words: Spoken[], says: string): { start: number; end: number } | null {
  const [first, last] = says.includes('…') || says.includes('...') ? says.split(/…|\.\.\./).map((part) => part.trim()) : [says, says];
  const few = (text: string, tail: boolean): Phrase[] => {
    const all = text.split(/\s+/).filter(Boolean);
    // The whole of it, or at least how it begins or ends.
    for (const count of [all.length, 5, 3, 2]) {
      const found = count <= all.length && count > 0 ? findSaid(words, (tail ? all.slice(-count) : all.slice(0, count)).join(' ')) : [];
      if (found.length) {
        return found;
      }
    }
    return [];
  };
  const from = few(first, false)[0];
  const to = from && few(last || first, true).find(({ end }) => end > from.start);
  if (!from || !to) {
    return null;
  }
  const next = words.find(([, start]) => start >= to.end - 0.02);
  // Under the first words of a film the picture is there from its first frame: nobody waits in front of a black one.
  const opens = from.start < 0.35 || (from.start < 1.5 && from.start <= words[0][1] + 0.01);
  return { start: opens ? 0 : round(from.start - 0.12), end: round(next ? Math.max(to.end, next[1] - 0.12) : to.end + 0.6) };
}

/** The words of a film as a script its pages load: what kit.said looks things up in. */
export function saidScript(words: Spoken[], timeline: FilmTimeline | null): string {
  const scenes: Record<string, [start: number, seconds: number]> = {};
  for (const { id, src, start, duration, kind } of timeline?.clips ?? []) {
    if (kind !== 'scene' && kind !== 'graphic') {
      continue;
    }
    for (const name of [id, src?.split('/').pop()?.replace(/\.html?$/i, '')]) {
      if (name && !(name in scenes)) {
        scenes[name] = [start, duration];
      }
    }
  }
  return `// What is said and when. Rout writes this; kit.said reads it.\nwindow.__said = ${JSON.stringify({ words, scenes })};\n`;
}

/** What is heard during a scene, on the scene's clock: when this is the same, nothing in the scene has to be drawn anew. */
export const heardDuring = (words: Spoken[], start: number, seconds: number): Spoken[] =>
  words.filter(([, a]) => a >= start - 0.6 && a < start + seconds + 0.6).map(([text, a, b]) => [text, round(a - start), round(b - start)]);

// ---- whether the picture goes along --------------------------------------------------------------------------------------

/** A film this small is enough to see something new arrive. */
export const SMALL = { wide: 128, high: 72, rate: 12 } as const;
const [COLUMNS, ROWS] = [SMALL.wide / 8, SMALL.high / 8];

function slope(frame: Uint8Array, at: number, down: boolean): Float32Array {
  const [long, across] = down ? [SMALL.high, SMALL.wide] : [SMALL.wide, SMALL.high];
  const sums = new Float32Array(long);
  for (let i = 0; i < long; i++) {
    for (let k = 0; k < across; k++) {
      const dot = at + (down ? i * SMALL.wide + k : k * SMALL.wide + i) * 3;
      sums[i] += (frame[dot] * 0.3 + frame[dot + 1] * 0.59 + frame[dot + 2] * 0.11) / across;
    }
  }
  return sums.subarray(1).map((value, i) => value - sums[i]);
}

/** How many dots the whole picture has slid one way. */
function slid(before: Float32Array, after: Float32Array, reach = 6): number {
  let [best, least] = [0, Infinity];
  for (let step = -reach; step <= reach; step++) {
    let [sum, count] = [0, 0];
    for (let i = Math.max(0, -step); i < before.length - Math.max(0, step); i++) {
      sum += Math.abs(before[i] - after[i + step]);
      count++;
    }
    if (sum / count < least) {
      [best, least] = [step, sum / count];
    }
  }
  return best;
}

/** For every frame of a small film: how much of the picture is new since a quarter of a second ago, a camera that moves left out. */
export function newness(frames: Uint8Array, gap = 3): number[] {
  const size = SMALL.wide * SMALL.high * 3;
  const count = Math.floor(frames.length / size);
  const slopes = Array.from({ length: count }, (_, i) => [slope(frames, i * size, false), slope(frames, i * size, true)]);
  return Array.from({ length: count }, (_, i) => {
    if (i < gap) {
      return 0;
    }
    const [dx, dy] = [0, 1].map((way) => slid(slopes[i - gap][way], slopes[i][way]));
    const blocks = new Float32Array(COLUMNS * ROWS);
    for (let y = 0; y < SMALL.high; y++) {
      const from = (y - dy + SMALL.high) % SMALL.high;
      for (let x = 0; x < SMALL.wide; x++) {
        const now = i * size + (y * SMALL.wide + x) * 3;
        const then = (i - gap) * size + (from * SMALL.wide + ((x - dx + SMALL.wide) % SMALL.wide)) * 3;
        blocks[(y >> 3) * COLUMNS + (x >> 3)] += Math.max(Math.abs(frames[now] - frames[then]), Math.abs(frames[now + 1] - frames[then + 1]), Math.abs(frames[now + 2] - frames[then + 2])) / 64;
      }
    }
    return blocks.reduce((sum, off) => sum + Math.min(1, Math.max(0, (off - 14) / 30)), 0) / blocks.length;
  });
}

/** The moments at which something new is there, in seconds. */
export function arrivals(fresh: number[], least = 0.03): number[] {
  const found: number[] = [];
  fresh.forEach((value, i) => {
    if (value >= least && value >= Math.max(...fresh.slice(Math.max(0, i - 3), i + 4)) && (!found.length || i - found[found.length - 1] > 3)) {
      found.push(i);
    }
  });
  return found.map((i) => i / SMALL.rate);
}

/** How well the picture at each phrase fits it, against the other phrases of the film. near[picture][phrase] as the model gave it. */
export function fitting(near: number[][]): { fits: number[]; mean: number } {
  const count = near.length;
  if (count < 3) {
    return { fits: near.map(() => 0), mean: 0 };
  }
  const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
  const rows = near.map(mean);
  const columns = near.map((_, k) => mean(near.map((row) => row[k])));
  const all = mean(rows);
  // Some phrases are near every picture and some pictures near every phrase. That says nothing about the two together.
  const own = near.map((row, i) => row.map((value, k) => value - rows[i] - columns[k] + all));
  const spread = Math.max(0.002, Math.sqrt(mean(own.flat().map((value) => value * value))));
  const fits = own.map((row, i) => Math.round((row[i] / spread) * 100) / 100);
  return { fits, mean: Math.round(mean(fits) * 100) / 100 };
}

/** Measured on eight explainers millions of people watched to the end: how many phrases bring something new, and how well pictures fit words. */
export const MASTERS = { fresh: [0.7, 0.96], fits: [0.5, 1.4] } as const;
