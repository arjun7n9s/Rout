// Sounds of real things. What sound editors in Hollywood recorded from the thirties to the nineties, saved by Craig Smith at
// the University of Southern California and given to everybody under CC0: a baby cries, a jet passes, a clock ticks.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { motionResources } from './films';
import { stem } from './props';
import type { Bare } from './web';

interface Reel {
  title: string;
  /** The words of its name, and those of the drawer it lies in. */
  words: string[];
  drawer: string[];
  seconds: number;
  shelf: string;
  file: string;
}

/** What people call the same thing. */
const SAME = [
  'airplane aeroplane plane aircraft airliner', 'cry weep sob', 'car auto automobile', 'whoosh swoosh swish', 'hum drone', 'walk footstep step foot', 'laugh laughter giggle', 'phone telephone', 'hit impact thud bang punch slam',
  'engine motor', 'crowd audience people walla', 'clap applause', 'gun pistol rifle', 'shot gunshot', 'explosion blast explode', 'ship boat', 'scream shriek yell', 'bell chime', 'creak squeak', 'fire flame', 'child kid', 'cash coin money',
  'rip tear', 'break smash shatter crash', 'typewriter typing', 'siren alarm', 'crackle sizzle', 'splash plop', 'chew eat crunch', 'street traffic',
].map((line) => new Set(line.split(' ')));

/** "crying" and "cries" are both cry, "rolling" and "rolls" are roll. */
export function bare(word: string): string {
  const plain = stem(word);
  const cut = plain.length > 5 ? plain.replace(/(ing|ed)$/, '') : plain;
  return cut.length > 3 && /([bdgmnprt])\1$/.test(cut) && cut !== plain ? cut.slice(0, -1) : cut;
}
const wordsIn = (text: string): string[] => (text.replace(/([a-z])([A-Z])/g, '$1 $2').match(/[\p{L}\p{N}]+/gu) ?? []).map(bare);
const alike = (one: string, other: string): boolean => one === other || (one.length > 3 && other.startsWith(one)) || (other.length > 3 && one.startsWith(other)) || SAME.some((set) => set.has(one) && set.has(other));

/** The catalogue: "# shelf", then a line for each recording on it. */
export function readReels(text: string): Reel[] {
  let shelf = '';
  return text.split('\n').flatMap((line): Reel[] => {
    if (line.startsWith('# ')) {
      shelf = line.slice(2);
      return [];
    }
    const [file, seconds] = line.split('\t');
    if (!seconds) {
      return [];
    }
    const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
    // "TICK/CLOCKTick_Bomb timing device_CS_USC", "G08-02-Jet flies by", "R15-26-Long Baby Cries"
    const title = file.slice(folder ? folder.length + 1 : 0).replace(/^[A-Z]+\w*(-[\w ]+)?_(?=\S)|^[GR]\d+-\d+\w?[-_ ]*/, '').replace(/_CS_USC$/, '').replace(/\?s\b/g, '’s').replace(/[_?]+/g, ' ').trim();
    const drawer = `${shelf.replace(/^(GOLD_TAPE_[\d._]+|Red_Library_|SSE_Library_)/, '').replace(/_/g, ' ').toLowerCase()} ${folder.toLowerCase()}`;
    return [{ title, words: wordsIn(title), drawer: wordsIn(drawer), seconds: Number(seconds), shelf, file }];
  });
}

/** What fits some words, the best first. Every word has to be somewhere. */
export function reelsFor(reels: Reel[], what: string): Reel[] {
  const words = [...new Set((what.match(/[\p{L}\p{N}]+/gu) ?? []).map(bare))].filter((word) => word.length > 1 && !/^(sound|effect|sfx|noise|the|of|in|on|an|and|with|from)$/.test(word));
  const found = reels.flatMap((reel) => {
    let score = 0;
    for (const word of words) {
      const own = reel.words.some((one) => alike(word, one));
      if (!own && !reel.drawer.some((one) => alike(word, one))) {
        return [];
      }
      score += own ? (reel.words.includes(word) ? 3.8 : 3) : 1;
    }
    // The newest tapes are the cleanest ones. A name that says much else is about something else.
    return [{ reel, score: score + (reel.shelf.startsWith('SSE') ? 1 : reel.shelf.startsWith('GOLD') ? 0.4 : 0) - reel.words.length * 0.12 }];
  });
  return words.length ? found.sort((a, b) => b.score - a.score).map(({ reel }) => reel) : [];
}

/** How loud a recording is, a hundred times a second, in dB. */
function levelsOf(wave: Float32Array, rate: number): number[] {
  const step = Math.max(1, Math.round(rate / 100));
  const levels: number[] = [];
  for (let i = 0; i + step <= wave.length; i += step) {
    let sum = 0;
    for (let k = i; k < i + step; k++) {
      sum += wave[k] * wave[k];
    }
    levels.push(10 * Math.log10(sum / step + 1e-9));
  }
  return levels;
}

/** On these tapes somebody says first what is coming: "R twenty-eight, fifty-two, baby cries". */
export const ANNOUNCED = /GOLD_TAPE_|Red_Library_/;

/**
 * When he has finished, in seconds, 0 when nobody spoke. He takes a breath between the number and the name, so it is the last
 * of his longer pauses in the first seconds that counts.
 */
export function afterSlate(wave: Float32Array, rate: number): number {
  const levels = levelsOf(wave, rate).slice(0, 700);
  const loudest = Math.max(...levels.slice(0, 300));
  const begins = levels.findIndex((level) => level > loudest - 14);
  if (begins < 0 || begins > 200) {
    return 0;
  }
  const pauses: Array<{ from: number; to: number }> = [];
  levels.forEach((level, i) => {
    if (i < begins + 45 || level > loudest - 20) {
      return;
    }
    const last = pauses.at(-1);
    if (last && last.to === i) {
      last.to = i + 1;
    } else {
      pauses.push({ from: i, to: i + 1 });
    }
  });
  const real = pauses.filter(({ from, to }) => to - from >= 5 && from < 360);
  const longest = Math.max(0, ...real.map(({ from, to }) => to - from));
  const end = real.findLast(({ from, to }) => to - from >= longest * 0.6);
  return end ? Math.max(end.from + 2, end.to - 3) / 100 : 0;
}

/**
 * Where on a recording something is heard: sound editors record a thing five times in a row. In seconds, in order, each with
 * how loud it gets. What never falls silent is one. wave: numbers from -1 to 1, rate of them a second.
 */
export function takesOn(wave: Float32Array, rate: number): Array<{ from: number; to: number; loud: number }> {
  const levels = levelsOf(wave, rate);
  if (!levels.length) {
    return [];
  }
  const sorted = [...levels].sort((a, b) => a - b);
  const [floor, middle, peak] = [0.12, 0.5, 0.998].map((share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]);
  const gate = Math.max(floor + 9, peak - 30);
  const heard = levels.map((level) => level > middle - 12);
  const all = [{ from: heard.indexOf(true) / 100, to: Math.min(wave.length / rate, (heard.lastIndexOf(true) + 1) / 100), loud: peak }];
  if (peak - floor < 16) {
    return all;
  }
  const gathered = (pause: number): Array<{ from: number; to: number; loud: number }> => {
    const takes: Array<{ from: number; to: number; loud: number }> = [];
    levels.forEach((level, i) => {
      if (level < gate) {
        return;
      }
      const last = takes.at(-1);
      if (last && i / 100 - last.to < pause) {
        last.to = (i + 1) / 100;
        last.loud = Math.max(last.loud, level);
      } else {
        takes.push({ from: i / 100, to: (i + 1) / 100, loud: level });
      }
    });
    return takes;
  };
  let takes = gathered(0.3);
  // A clock ticks: that is one thing, however many ticks it has.
  const pauses = takes.slice(1).map(({ from }, i) => from - takes[i].to).sort((a, b) => a - b);
  if (pauses.length > 4 && pauses[Math.floor(pauses.length / 2)] < 0.5) {
    takes = gathered(0.8);
  }
  const real = takes.filter(({ from, to, loud }) => to - from >= 0.03 && loud > peak - 22);
  return real.length ? real.map(({ from, to, loud }) => ({ from: Math.max(0, Math.round((from - 0.02) * 100) / 100), to: Math.min(wave.length / rate, Math.round((to + 0.12) * 100) / 100), loud })) : all;
}

let catalogue: Promise<Reel[]> | null = null;

export async function reels(what: string, count: number): Promise<Bare[]> {
  catalogue ??= readFile(join(motionResources(), 'reels.txt'), 'utf8').then(readReels);
  return reelsFor(await catalogue, what).slice(0, count).map(({ title, seconds, shelf, file, drawer }) => ({
    title,
    url: `https://archive.org/download/${shelf}/${file.split('/').map(encodeURIComponent).join('/')}.${seconds < 50 ? 'flac' : 'mp3'}`,
    page: `https://archive.org/details/${shelf}`,
    credit: `${title}, USC Optical Sound Effects Library, CC0, via the Internet Archive`,
    detail: `${Math.round(seconds * 10) / 10} s · film sound, ${[...new Set(drawer)].slice(0, 2).join(' ')} · CC0`,
    name: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36).replace(/-+$/, '') || 'sound',
  }));
}
