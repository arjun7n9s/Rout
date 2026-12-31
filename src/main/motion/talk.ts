// Cutting somebody who talks by their words: what is left out is chosen in the text, and the joins fall where it's quiet.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { probe, type Film, stamp } from './films';
import { peaks, PEAKS_PER_SECOND, transcribe, type Word } from './hear';
import { ffmpeg } from './programs';
import { shownAt } from './retime';

const plain = (word: string): string => word.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}']/gu, '');
const FILLER = /^(u+m+|u+h+|e+r+m*|h+m+|m+h*m+|a+h+m*|ä+h+m*|e+h+m*|euh+)$/;
const MEANT_TWICE = new Set(['very', 'no', 'yes', 'really', 'so', 'much', 'many', 'that', 'had', 'long', 'far', 'bye', 'ha', 'more', 'again', 'never', 'blah', 'go', 'wait', 'okay', 'ok']);

export interface Talked {
  words: Word[];
  /** Seconds of the new file where two pieces meet. */
  joins: number[];
  seconds: number;
  was: number;
  said: { fillers: number; repeats: number; pauses: number };
}

/** "12-18", "7", or the words themselves, as places in the list. */
function meant(words: Word[], asked: string): number[] {
  const range = /^\s*(\d+)\s*(?:-|–|to)\s*(\d+)\s*$/.exec(asked) ?? /^\s*(\d+)()\s*$/.exec(asked);
  if (range) {
    const [a, b] = [Number(range[1]), Number(range[2] || range[1])];
    return words.map((_, i) => i).filter((i) => i >= Math.min(a, b) && i <= Math.max(a, b));
  }
  const wanted = asked.split(/\s+/).map(plain).filter(Boolean);
  const found: number[] = [];
  for (let i = 0; wanted.length && i + wanted.length <= words.length; i++) {
    if (wanted.every((word, k) => plain(words[i + k].text) === word)) {
      found.push(...wanted.map((_, k) => i + k));
    }
  }
  if (!found.length) {
    throw new Error(`"${asked}" isn't in what is said. Use the numbers of the words, like 12-18.`);
  }
  return found;
}

/** Sounds that aren't words, and starts that were given up: the second try is the good one. */
function slips(words: Word[]): { fillers: number[]; repeats: number[] } {
  const said = words.map((word) => plain(word.text));
  const fillers = said.flatMap((word, i) => (FILLER.test(word) ? [i] : []));
  const real = said.map((_, i) => i).filter((i) => !fillers.includes(i));
  const repeats = new Set<number>();
  for (const long of [5, 4, 3, 2, 1]) {
    for (let k = 0; k + long * 2 <= real.length; k++) {
      const [a, b] = [real.slice(k, k + long), real.slice(k + long, k + long * 2)];
      const same = a.every((i, n) => said[i] && said[i] === said[b[n]]);
      if (same && !a.some((i) => repeats.has(i)) && !(long === 1 && MEANT_TWICE.has(said[a[0]]))) {
        a.forEach((i) => repeats.add(i));
      }
    }
  }
  return { fillers, repeats: [...repeats] };
}

export async function wordsOf(film: Film, path: string, language: string, signal?: AbortSignal): Promise<Word[]> {
  return transcribe(path, film.own('cache'), language, signal);
}

/** The words with their numbers, a line for each breath. */
export function numbered(words: Word[]): string {
  const { fillers, repeats } = slips(words);
  const lines: string[] = [];
  let line: string[] = [];
  words.forEach((word, i) => {
    const pause = i ? word.start - words[i - 1].end : 0;
    if (line.length && (pause > 0.45 || (/[.?!]$/.test(words[i - 1].text) && line.length > 3))) {
      lines.push(line.join(' '));
      line = [];
    }
    if (!line.length) {
      line.push(`[${i}] ${word.start.toFixed(1)} s${pause > 0.7 ? ` (after ${pause.toFixed(1)} s of silence)` : ''}:`);
    }
    line.push(fillers.includes(i) || repeats.includes(i) ? `{${word.text}}` : word.text);
  });
  return [...lines, line.join(' ')].filter(Boolean).join('\n');
}

export async function talk(
  film: Film,
  path: string,
  out: string,
  { drop = [], order = [], gap = 0.22, tidy = true, language = 'auto' }: { drop?: string[]; order?: string[]; gap?: number; tidy?: boolean; language?: string },
  signal?: AbortSignal,
): Promise<Talked> {
  const info = await probe(path);
  if (!info?.duration || !info.sound) {
    throw new Error('Nobody can be heard in that file.');
  }
  const words = await wordsOf(film, path, language, signal);
  if (!words.length) {
    throw new Error('No words were heard in that file.');
  }
  const { fillers, repeats } = tidy ? slips(words) : { fillers: [], repeats: [] };
  const gone = new Set([...drop.flatMap((asked) => meant(words, asked)), ...fillers, ...repeats]);
  const kept = (order.length ? order.flatMap((asked) => meant(words, asked)) : words.map((_, i) => i)).filter((i) => !gone.has(i));
  if (!kept.length) {
    throw new Error('Nothing would be left.');
  }

  // How loud it is, fifty times a second: joins go to the quietest moment close to the word.
  const level = await peaks(path, film.own('cache'));
  const quiet = (from: number, to: number, near: number): number => {
    let best = { at: near, cost: Infinity };
    for (let t = from; t <= to; t += 1 / PEAKS_PER_SECOND) {
      const cost = (level[Math.round(t * PEAKS_PER_SECOND)] ?? 0) + Math.abs(t - near) * 60;
      if (cost < best.cost) {
        best = { at: t, cost };
      }
    }
    return best.at;
  };

  const FPS = shownAt(info.rate);
  const pieces: Array<{ start: number; end: number; words: number[] }> = [];
  let pauses = 0;
  kept.forEach((i, k) => {
    const last = pieces.at(-1);
    const before = kept[k - 1];
    const pause = words[i].start - (words[i - 1]?.end ?? 0);
    if (last && before === i - 1 && pause <= gap + 0.13) {
      last.words.push(i);
      return;
    }
    if (last && before === i - 1) {
      pauses++;
    }
    pieces.push({ start: 0, end: 0, words: [i] });
  });
  for (const piece of pieces) {
    const [a, b] = [piece.words[0], piece.words.at(-1) as number];
    const before = words[a - 1]?.end ?? 0;
    const after = words[b + 1]?.start ?? info.duration;
    const [start, end] = [words[a].start, words[b].end];
    // A little air on both sides, but nothing of the neighbours that were left out.
    const lead = Math.min(0.09, Math.max(0, (start - before) / 2));
    const tail = Math.min(Math.max(0.09, gap - 0.05), Math.max(0, (after - end) / 2));
    piece.start = Math.floor(Math.max(0, quiet(start - lead, Math.max(start - lead, start - 0.02), start - lead)) * FPS) / FPS;
    piece.end = Math.ceil(Math.min(info.duration, quiet(end + tail * 0.5, end + tail, end + tail)) * FPS) / FPS;
  }
  const merged = pieces.filter((piece) => piece.end - piece.start > 0.05);

  const graph: string[] = [];
  const picture = info.width > 0;
  merged.forEach(({ start, end }, i) => {
    const long = end - start;
    if (picture) {
      graph.push(`[0:v]trim=start=${start.toFixed(4)}:end=${end.toFixed(4)},setpts=PTS-STARTPTS,fps=${FPS}[v${i}]`);
    }
    graph.push(`[0:a]atrim=start=${start.toFixed(4)}:end=${end.toFixed(4)},asetpts=PTS-STARTPTS,afade=t=in:d=0.012,afade=t=out:st=${Math.max(0, long - 0.014).toFixed(4)}:d=0.014[a${i}]`);
  });
  graph.push(`${merged.map((_, i) => `${picture ? `[v${i}]` : ''}[a${i}]`).join('')}concat=n=${merged.length}:v=${picture ? 1 : 0}:a=1${picture ? '[v]' : ''}[a]`);
  const script = film.own('cache', `talk-${stamp()}.txt`);
  await mkdir(dirname(script), { recursive: true });
  await writeFile(script, graph.join(';\n'));
  await ffmpeg(
    ['-i', path, '-/filter_complex', script, ...(picture ? ['-map', '[v]', '-c:v', 'libx264', '-preset', 'fast', '-crf', '17', '-pix_fmt', 'yuv420p', '-g', '15'] : []), '-map', '[a]', ...(picture ? ['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart'] : ['-c:a', 'pcm_s16le']), out],
    { signal, timeout: 3_600_000 },
  );

  const round = (value: number): number => Math.round(value * 100) / 100;
  const now: Word[] = [];
  const joins: number[] = [];
  let at = 0;
  for (const [n, piece] of merged.entries()) {
    if (n) {
      joins.push(round(at));
    }
    now.push(...piece.words.map((i) => ({ text: words[i].text, start: round(at + words[i].start - piece.start), end: round(at + words[i].end - piece.start) })));
    at += piece.end - piece.start;
  }
  return { words: now, joins, seconds: round(at), was: info.duration, said: { fillers: fillers.length, repeats: repeats.length, pauses } };
}
