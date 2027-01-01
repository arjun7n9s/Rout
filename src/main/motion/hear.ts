// Listening for those who can't: how loud, where it's quiet, where the beat is, and who says what when.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { settled } from './breath';
import { engineReady, soundClips, writeSound } from './engine';
import type { Film } from './films';
import { probe } from './films';
import { bytes, ffmpeg, locate, must, run, toolsHome } from './programs';
import { rhythm, type Rhythm } from './rhythm';

export interface Word {
  text: string;
  start: number;
  end: number;
}

/** Something worked out about a file, kept until the file changes. */
export async function kept<T>(path: string, folder: string, what: string, make: () => Promise<T>): Promise<T> {
  const info = await stat(path);
  const key = createHash('sha1').update(`${what}|${path.toLowerCase()}|${info.size}|${info.mtimeMs}`).digest('hex').slice(0, 20);
  const file = join(folder, `${what.split(' ')[0]}-${key}.json`);
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    const made = await make();
    await mkdir(folder, { recursive: true });
    await writeFile(file, JSON.stringify(made));
    return made;
  }
}

/** The sound of a file as numbers, one channel. */
export async function samples(path: string, rate: number, range?: [number, number]): Promise<Float32Array> {
  const program = await locate('ffmpeg');
  if (!program) {
    throw new Error('FFmpeg is missing.');
  }
  const cut = range ? ['-ss', String(range[0]), '-t', String(range[1] - range[0])] : [];
  const all = await bytes(program, ['-v', 'error', '-nostdin', ...cut, '-i', path, '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-']);
  return new Float32Array(all.buffer.slice(all.byteOffset, all.byteOffset + all.length - (all.length % 4)));
}

export const PEAKS_PER_SECOND = 50;

/** How loud each fiftieth of a second is (0 to 255): what a waveform is drawn from. */
export function peaks(path: string, folder: string): Promise<number[]> {
  return kept(path, folder, 'peaks', async () => {
    const wave = await samples(path, 8000);
    const step = 8000 / PEAKS_PER_SECOND;
    return Array.from({ length: Math.ceil(wave.length / step) }, (_, i) => {
      let loudest = 0;
      for (let j = i * step; j < Math.min(wave.length, (i + 1) * step); j++) {
        loudest = Math.max(loudest, Math.abs(wave[j]));
      }
      return Math.min(255, Math.round(255 * loudest ** 0.7));
    });
  });
}

export function beatsOf(path: string, folder: string): Promise<Rhythm> {
  return kept(path, folder, 'rhythm', async () => rhythm(await samples(path, 22_050), 22_050));
}

export interface Loudness {
  /** Loudness of the whole (LUFS), the loudest peak (dBTP), and the range between quiet and loud (LU). One channel counts
   * as two, because that's how a film plays it. */
  lufs: number | null;
  peak: number | null;
  range: number | null;
  silences: Array<[number, number]>;
}

export async function loudness(path: string): Promise<Loudness> {
  const program = await locate('ffmpeg');
  if (!program) {
    throw new Error('FFmpeg is missing.');
  }
  const ran = await run(program, ['-hide_banner', '-nostdin', '-i', path, '-vn', '-af', 'aformat=channel_layouts=stereo,silencedetect=noise=-42dB:d=0.35,ebur128=peak=true', '-f', 'null', '-'], { timeout: 180_000 });
  const summary = ran.stderr.slice(ran.stderr.lastIndexOf('Summary:'));
  const value = (pattern: RegExp): number | null => {
    const found = Number(pattern.exec(summary)?.[1]);
    return Number.isFinite(found) ? found : null;
  };
  const starts = [...ran.stderr.matchAll(/silence_start: (-?[\d.]+)/g)].map((match) => Math.max(0, Number(match[1])));
  const ends = [...ran.stderr.matchAll(/silence_end: ([\d.]+)/g)].map((match) => Number(match[1]));
  return {
    lufs: value(/I:\s+(-?[\d.]+) LUFS/),
    peak: value(/Peak:\s+(-?[\d.]+) dBFS/),
    range: value(/LRA:\s+([\d.]+) LU/),
    silences: starts.map((start, i) => [round(start), round(ends[i] ?? start)] as [number, number]).filter(([start, end]) => end > start),
  };
}

const round = (value: number): number => Math.round(value * 100) / 100;

export const WHISPER_FOLDER = 'whisper-b5907';
const listener = (): string => join(toolsHome(), WHISPER_FOLDER, 'whisper-cli.exe');

/** Which transcriber is here: the big one knows a hundred languages, the small one English, and is quick. */
export function earsFor(language: string): string | null {
  const [english, all] = ['whisper-en.bin', 'whisper-all.bin'].map((name) => join(toolsHome(), 'models', name));
  if (!existsSync(listener())) {
    return null;
  }
  const isEnglish = /^en/i.test(language);
  return isEnglish && existsSync(english) ? english : existsSync(all) ? all : (isEnglish || /^(auto)?$/i.test(language)) && existsSync(english) ? english : null;
}

/** What is said, word by word. */
export function transcribe(path: string, folder: string, language = 'auto', signal?: AbortSignal): Promise<Word[]> {
  const model = earsFor(language);
  if (!model) {
    throw new Error("Rout can't write down speech yet. Get Ears from the Tools panel in Motion.");
  }
  const small = /-en\.bin$/.test(model);
  return kept(path, folder, `said ${language} ${small ? 'en' : 'all'}`, async () => {
    const stem = join(folder, `words-${randomUUID()}`);
    await mkdir(folder, { recursive: true });
    try {
      await ffmpeg(['-i', path, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', `${stem}.wav`], { signal });
      const threads = Math.max(2, Math.round(availableParallelism() * 0.7));
      const quick = small ? ['-bs', '1', '-bo', '1', '-nf'] : [];
      await must(listener(), ['-m', model, '-f', `${stem}.wav`, '-l', small ? 'en' : language || 'auto', '-ml', '1', '-sow', '-oj', '-of', stem, '-np', '-t', String(threads), ...quick], { timeout: 60 * 60_000, signal });
      const heard = JSON.parse(await readFile(`${stem}.json`, 'utf8')) as { transcription: Array<{ text: string; offsets: { from: number; to: number } }> };
      const words: Word[] = [];
      for (const row of heard.transcription) {
        // Letters of one word can be cut between two of its lines; and (music) isn't a word.
        const text = row.text.replace(/\uFFFD/g, '');
        if (!text.trim() || /^\s*[[(♪*]/.test(text)) {
          continue;
        }
        const last = words.at(-1);
        if (last && !/^\s/.test(text)) {
          last.text += text.trim();
          last.end = row.offsets.to / 1000;
        } else {
          words.push({ text: text.trim(), start: row.offsets.from / 1000, end: row.offsets.to / 1000 });
        }
      }
      return await settle(path, words);
    } finally {
      await Promise.all([rm(`${stem}.wav`, { force: true }), rm(`${stem}.json`, { force: true })]);
    }
  });
}

/**
 * Times for words that are known already: what was heard gives the moments, the script gives the spelling. Matches
 * letter by letter, so "Siebe" heard as "Zeeber" and "1837" heard as "18 37" still find their places.
 */
export function alignTo(script: string, heard: Word[]): Word[] {
  const plain = (text: string): string => text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
  const wanted = script.replace(/\[([^\]]+)\]\(\/[^)]*\/\)/g, '$1').split(/\s+/).filter((word) => plain(word));
  const letters = wanted.flatMap((word, index) => [...plain(word)].map((letter) => ({ letter, index })));
  const sounds = heard.flatMap((word) => {
    const list = [...plain(word.text)];
    return list.map((letter, i) => ({ letter, start: word.start + ((word.end - word.start) * i) / list.length, end: word.start + ((word.end - word.start) * (i + 1)) / list.length }));
  });
  const [n, m] = [letters.length, sounds.length];
  if (!n || !m || n * m > 40_000_000) {
    return heard;
  }
  // The cheapest way to turn one row of letters into the other.
  const cost = new Uint16Array((n + 1) * (m + 1));
  for (let i = 0; i <= n; i++) {
    cost[i * (m + 1)] = i;
  }
  for (let j = 0; j <= m; j++) {
    cost[j] = j;
  }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const at = i * (m + 1) + j;
      cost[at] = Math.min(cost[at - m - 2] + (letters[i - 1].letter === sounds[j - 1].letter ? 0 : 1), cost[at - 1] + 1, cost[at - m - 1] + 1);
    }
  }
  const starts = new Array<number | undefined>(wanted.length);
  const ends = new Array<number | undefined>(wanted.length);
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const at = i * (m + 1) + j;
    const same = letters[i - 1].letter === sounds[j - 1].letter;
    if (cost[at] === cost[at - m - 2] + (same ? 0 : 1)) {
      const { index } = letters[i - 1];
      starts[index] = sounds[j - 1].start;
      ends[index] ??= sounds[j - 1].end;
      i--;
      j--;
    } else if (cost[at] === cost[at - 1] + 1) {
      j--;
    } else {
      i--;
    }
  }
  let last = 0;
  return wanted.map((text, i) => {
    const start = Math.max(last, starts[i] ?? last);
    const next = starts.slice(i + 1).find((time) => time !== undefined);
    const end = Math.max(start + 0.04, Math.min(ends[i] ?? start + 0.2, next ?? Infinity));
    last = start;
    return { text, start: round(start), end: round(end) };
  });
}

/** The transcriber is up to half a second off. Lay what it heard on the recording itself. */
async function settle(path: string, words: Word[]): Promise<Word[]> {
  const step = 160;
  const wave = await samples(path, 16_000);
  const level = Array.from({ length: Math.ceil(wave.length / step) }, (_, i) => {
    let power = 0;
    for (let j = i * step; j < Math.min(wave.length, (i + 1) * step); j++) {
      power += wave[j] * wave[j];
    }
    return Math.sqrt(power / step);
  });
  const quiet = Math.max(0.003, (level.toSorted((a, b) => a - b)[Math.floor(level.length * 0.9)] ?? 0) * 0.07);
  return settled(words, level).map((word) => {
    let start = Math.round(word.start * 100);
    let end = Math.max(start + 1, Math.round(word.end * 100));
    while (start < end - 5 && (level[start] ?? 0) < quiet) {
      start++;
    }
    while (end > start + 5 && (level[end - 1] ?? 0) < quiet) {
      end--;
    }
    return { text: word.text, start: start / 100, end: end / 100 };
  });
}

/** The English model makes up English when it hears another language, and says it over and over. */
export function sensible(words: Word[]): { words: Word[]; foreign: boolean } {
  if (words.length < 24) {
    // And over music it hears politeness.
    const all = words.map((word) => word.text).join(' ').toLowerCase().replace(/[^\p{L}\s]/gu, '').trim();
    const madeUp = /^((thank you|thanks|thanks for watching|thank you for watching|you|bye|bye bye|the end|oh|so|okay|hmm|im sorry|please subscribe)\s*)+$/.test(all);
    return { words: madeUp ? [] : words.filter((word) => word.end - word.start < 2.5), foreign: false };
  }
  const threes = words.slice(2).map((_, i) => words.slice(i, i + 3).map((word) => word.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).join(' '));
  const own = new Set(threes).size / threes.length;
  return own < 0.55 ? { words: [], foreign: true } : { words, foreign: false };
}

/** Words as lines with times, a new one at every breath. What an agent reads instead of listening. */
export function asLines(words: Word[]): string {
  const lines: Word[][] = [];
  for (const word of words) {
    const line = lines.at(-1);
    const last = line?.at(-1);
    if (!line || !last || word.start - last.end > 0.45 || (/[.!?]$/.test(last.text) && line.length > 3) || line.length >= 16) {
      lines.push([word]);
    } else {
      line.push(word);
    }
  }
  return lines.map((line) => `${line[0].start.toFixed(2)}–${(line.at(-1) as Word).end.toFixed(2)}  ${line.map((word) => word.text).join(' ')}`).join('\n');
}

/** What each mix on disk was made from. */
const mixes = new Map<string, string>();

/** Everything the film plays, mixed the way it will be, to measure it. Null when it's silent. */
export async function mixdown(film: Film, out: string, signal?: AbortSignal): Promise<string | null> {
  const heard = soundClips(film);
  // Curves and effects are the film engine's; without any, putting the files together is quicker and the same.
  if (engineReady() && heard.some((clip) => clip.mix || clip.curve || clip.fadeIn || clip.fadeOut)) {
    const mark = createHash('sha1').update(JSON.stringify(heard)).digest('hex').slice(0, 16);
    if (mixes.get(out) !== mark || !existsSync(out)) {
      await writeSound(film, out, undefined, signal);
      mixes.set(out, mark);
    }
    return out;
  }
  mixes.delete(out);
  const clips = [];
  for (const clip of soundClips(film)) {
    const path = film.path(decodeURIComponent(clip.src as string));
    if ((await probe(path))?.sound) {
      clips.push({ ...clip, path });
    }
  }
  const length = film.timeline?.duration ?? 0;
  if (!clips.length || !length) {
    return null;
  }
  const chains = clips.map((clip, i) => {
    const speed: string[] = [];
    for (let left = clip.rate; Math.abs(left - 1) > 0.001; ) {
      const part = Math.min(2, Math.max(0.5, left));
      speed.push(`atempo=${part}`);
      left /= part;
    }
    return `[${i}:a]${['aresample=48000', 'aformat=channel_layouts=stereo', 'asetpts=PTS-STARTPTS', ...speed, `volume=${clip.volume}`, `adelay=${Math.round(clip.start * 1000)}:all=1`].join(',')}[s${i}]`;
  });
  const inputs = clips.flatMap((clip) => ['-ss', String(clip.from), '-t', String(clip.duration * clip.rate), '-i', clip.path]);
  const mix = `${clips.map((_, i) => `[s${i}]`).join('')}amix=inputs=${clips.length}:normalize=0:duration=longest,apad,atrim=0:${length}[mix]`;
  await mkdir(dirname(out), { recursive: true });
  await ffmpeg([...inputs, '-filter_complex', `${chains.join(';')};${mix}`, '-map', '[mix]', '-c:a', 'pcm_s16le', out], { timeout: 300_000, signal });
  return out;
}

/**
 * How much of each part is in the mix. Written by itself a part isn't as loud as among the others: one channel alone fills
 * both sides, and next to a stereo sound it is spread over them, 3 dB down. What happened is in the sound: the parts, each by
 * its share, have to add up to the mix (least squares).
 */
export function shares(tracks: Float32Array[], mix: Float32Array): number[] {
  const count = tracks.length;
  const length = Math.min(mix.length, ...tracks.map((track) => track.length));
  const [sums, goal] = [Array.from({ length: count }, () => new Float64Array(count)), new Float64Array(count)];
  for (let i = 0; i < count; i++) {
    for (let k = i; k < count; k++) {
      let sum = 0;
      for (let n = 0; n < length; n++) {
        sum += tracks[i][n] * tracks[k][n];
      }
      sums[i][k] = sums[k][i] = sum;
    }
    for (let n = 0; n < length; n++) {
      goal[i] += tracks[i][n] * mix[n];
    }
    // A track with nothing on it has any share there is.
    sums[i][i] += 1e-9 * length;
  }
  for (let i = 0; i < count; i++) {
    for (let row = i + 1; row < count; row++) {
      const factor = sums[row][i] / sums[i][i];
      for (let k = i; k < count; k++) {
        sums[row][k] -= factor * sums[i][k];
      }
      goal[row] -= factor * goal[i];
    }
  }
  const found = new Array<number>(count).fill(1);
  for (let i = count - 1; i >= 0; i--) {
    found[i] = (goal[i] - found.slice(i + 1).reduce((sum, share, k) => sum + share * sums[i][i + 1 + k], 0)) / sums[i][i];
  }
  return found.map((share) => (Number.isFinite(share) && share > 0.05 && share < 8 ? share : 1));
}
