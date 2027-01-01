// What is written in a picture, and where. Windows has a reader of its own: nothing to download, nothing leaves the computer.
// Shown a frame as small as it is on a phone, it also says which words nobody will ever read there.
import { mkdir, rm } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { motionResources, stamp } from './films';
import { wordsIn } from './markup';
import { ffmpeg, run } from './programs';

export interface Word {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Page {
  /** The picture's own size. All places are in its own pixels, however small it was read. */
  width: number;
  height: number;
  /** The lines, for each of the widths it was read at. */
  read: Word[][][];
}

/** A film fills the width of a phone, seven centimetres. Read this many pixels wide, type gets lost where eyes lose it too. */
export const PHONE = 640;

/** Reads pictures (png, jpg) at one or more widths, 0 is their own. Null where there is no reader, or a picture can't be opened. */
export async function readPictures(orders: Array<{ path: string; wide: number[] }>, signal?: AbortSignal): Promise<Array<Page | null>> {
  if (!orders.length) {
    return [];
  }
  const nothing = orders.map(() => null);
  try {
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(motionResources(), 'bench', 'read.ps1')];
    const ran = await run('powershell.exe', args, { input: JSON.stringify(orders.map(({ path, wide }) => ({ path: resolve(path), wide }))), timeout: 60_000, signal });
    const answer = JSON.parse(ran.stdout) as Array<{ width: number; height: number; pages: Array<Array<Array<[string, number, number, number, number]>>> } | null> | null;
    return (
      answer?.map((one) => one && { width: one.width, height: one.height, read: one.pages.map((lines) => columns(lines.map((line) => line.map(([text, x, y, width, height]) => ({ text, x, y, width, height }))))) }) ?? nothing
    );
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    console.error('Could not read the pictures', error);
    return nothing;
  }
}

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const spelled = (text: string): string[] => (text.match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => word.toLowerCase());

/** The reader takes two columns for one line now and then. A gap wider than the letters are high parts them. */
const columns = (lines: Word[][]): Word[][] =>
  lines.flatMap((line) => {
    const parts: Word[][] = [];
    for (const word of line) {
      const last = parts.at(-1)?.at(-1);
      if (last && word.x - last.x - last.width < Math.max(word.height, last.height) * 1.6) {
        parts.at(-1)?.push(word);
      } else {
        parts.push([word]);
      }
    }
    return parts;
  });

/** One letter read wrong, two in a long word, is still the word. */
function alike(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const allowed = Math.max(a.length, b.length) > 7 ? 2 : Math.min(a.length, b.length) > 3 ? 1 : 0;
  if (!allowed || Math.abs(a.length - b.length) > allowed) {
    return false;
  }
  let before = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const now = [i];
    for (let j = 1; j <= b.length; j++) {
      now[j] = Math.min(before[j] + 1, now[j - 1] + 1, before[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    before = now;
  }
  return before[b.length] <= allowed;
}

export interface Line {
  text: string;
  /** How large the type is, about, in pixels of the picture. */
  size: number;
  words: number;
  /** Whether somebody with a phone can read it. */
  phone: boolean;
  /** Where it is: x, y, width, height in the picture's pixels. */
  box: [number, number, number, number];
}

/** The box around some words. */
const around = (words: Word[]): [number, number, number, number] => {
  const [left, top] = [Math.min(...words.map(({ x }) => x)), Math.min(...words.map(({ y }) => y))];
  return [left, top, Math.max(...words.map(({ x, width }) => x + width)) - left, Math.max(...words.map(({ y, height }) => y + height)) - top];
};

/** How large the type is that a word is set in, from how high its letters reach: an x is half of it, a d three quarters. */
function sizeOf({ text, height }: Word): number {
  const up = /[bdfhklt\p{Lu}\p{N}]/u.test(text);
  const down = /[gjpqy]/.test(text);
  return height / (up && down ? 0.97 : up || down ? 0.75 : 0.54);
}

/** The lines worth talking about, with what becomes of them on a phone. Icons read as letters are left out. */
export function linesOf(page: Page): Line[] {
  const [own, small = []] = page.read;
  const seen = small.flat().map((word) => ({ ...word, plain: plain(word.text) }));
  return own.flatMap((line): Line[] => {
    const real = line.filter((word) => plain(word.text).length > 2);
    if (!real.length) {
      return [];
    }
    const found = real.filter((word) => {
      const wanted = plain(word.text);
      return seen.some((one) => Math.abs(one.y + one.height / 2 - word.y - word.height / 2) < word.height && one.x < word.x + word.width * 1.5 && one.x + one.width > word.x - word.width * 0.5 && alike(one.plain, wanted));
    });
    const sizes = real.map(sizeOf).sort((a, b) => a - b);
    return [{ text: line.map(({ text }) => text).join(' '), size: Math.round(sizes[Math.floor(sizes.length / 2)]), words: real.length, phone: found.length * 2 >= real.length, box: around(line) }];
  });
}

export interface ReadStill {
  time: number;
  lines: Line[];
  /** The frame's own size, which the boxes of its lines are given in. */
  size?: [number, number];
}

/** Frames of a film, read as they are and as a phone shows them. */
export async function readStills(stills: Array<{ path: string; time: number }>, signal?: AbortSignal): Promise<ReadStill[]> {
  const some = stills.slice(0, 16);
  const pages = await readPictures(some.map(({ path }) => ({ path, wide: [0, PHONE] })), signal);
  return pages.flatMap((page, i) => (page ? [{ time: some[i].time, lines: linesOf(page), size: [page.width, page.height] as [number, number] }] : []));
}

/** What a scene itself says, in its page and in its script. Everything else one can read in it is on a picture. */
export function ownWords(html: string): string[] {
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(([, code]) => code).join('\n');
  const quoted = [...scripts.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)].map(([, , words]) => words);
  const page = html.replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, ' ').split(/<[^>]+>/);
  return [wordsIn(html, 40_000), ...page, ...quoted].map((piece) => piece.trim()).filter(Boolean);
}

const round = (value: number): number => Math.round(value * 100) / 100;
/** A picture with this many words on it is a screen, a page, a document. */
const SCREENFUL = 24;

/**
 * What a phone does to a scene, in words for the agent: the scene's own type that is too small, and screens shown so small
 * that they are a pattern. `own` is what the scene itself says.
 */
export function aboutReading(stills: ReadStill[], own: string[]): string {
  const said: string[] = [];
  const known = new Set(own.flatMap(spelled));
  const pieces = own.map(plain);
  const mine = (line: Line): boolean => {
    const words = spelled(line.text).filter((word) => word.length > 2);
    // One word alone is easily on a button too.
    return words.length > 1 ? words.filter((word) => known.has(word)).length >= words.length * 0.6 : pieces.some((piece) => alike(piece, plain(line.text)));
  };
  // Many small lines at once are a drawn screen, even when the scene wrote them itself.
  const caption = new Set(
    stills.flatMap(({ lines }) => {
      const ours = lines.filter(mine);
      return ours.filter(({ phone }) => !phone).length > 4 ? ours.filter(({ phone }) => phone) : ours;
    }),
  );
  const small = new Map<string, { text: string; size: number; ever: boolean }>();
  for (const line of caption) {
    const key = plain(line.text);
    const before = small.get(key);
    small.set(key, { text: line.text, size: Math.max(line.size, before?.size ?? 0), ever: line.phone || Boolean(before?.ever) });
  }
  const lost = [...small.values()].filter(({ ever, size }) => !ever && size < 60);
  if (lost.length) {
    said.push(`Too small for a phone: ${lost.slice(0, 4).map(({ text, size }) => `“${text.slice(0, 48)}” (about ${size} px)`).join(', ')}. Type is read there from 40 px on.`);
  }
  const screens = stills.map(({ time, lines }) => {
    const theirs = lines.filter((line) => !caption.has(line));
    const count = (list: Line[]): number => list.reduce((sum, { words }) => sum + words, 0);
    return { time, words: count(theirs), read: count(theirs.filter(({ phone }) => phone)), sizes: theirs.map(({ size }) => size) };
  });
  const full = screens.filter(({ words }) => words >= SCREENFUL);
  const blind = full.filter(({ words, read }) => read < words * 0.12);
  if (blind.length > 1 && blind.length >= stills.length * 0.5) {
    const sizes = blind.flatMap((one) => one.sizes).sort((a, b) => a - b);
    const words = Math.round(blind.reduce((sum, one) => sum + one.words, 0) / blind.length);
    said.push(
      `Nobody can read the screen at ${blind.map(({ time }) => `${round(time)} s`).join(', ')}: about ${words} words, type of ${sizes[Math.floor(sizes.length / 2)]} px. On a phone that is a pattern: right for a mess, or for a first look at the whole, one second long. Whatever is to be understood here has to come nearer, until its type has 40 px and more: look (file, words) says where it is, cam.at(picture, at, { part }) goes there, kit.lift takes it out of the window.`,
    );
  }
  return said.join('\n');
}

/**
 * Big words that stand in the same place, shot after shot. That is a template, and by the third one everybody has seen it.
 * What runs along the bottom are captions, and they belong in one place.
 */
export function aboutTemplate(stills: ReadStill[], width: number, height: number): string {
  const titles = new Map<string, { text: string; x: number; y: number; size: number }>();
  for (const { lines } of stills) {
    const [big] = lines.filter(({ size, box }) => size > height * 0.06 && box[1] < height * 0.72).sort((a, b) => b.size - a.size);
    if (big && !titles.has(plain(big.text))) {
      titles.set(plain(big.text), { text: big.text, x: big.box[0], y: big.box[1], size: big.size });
    }
  }
  const all = [...titles.values()];
  const same = all.map((one) => all.filter((other) => Math.abs(one.x - other.x) < width * 0.03 && Math.abs(one.y - other.y) < height * 0.05 && Math.abs(Math.log(one.size / other.size)) < 0.18)).reduce((most, group) => (group.length > most.length ? group : most), []);
  if (same.length < 3) {
    return '';
  }
  return `${same.slice(0, 5).map(({ text }) => `“${text.slice(0, 30)}”`).join(', ')} stand in the same place in the same size: that is a template, and people see it by the third. Each shot is built round its own thing: one with the words alone, as large as the frame, one with them behind it or right on it, one from the other side, one without any.`;
}

export interface Written {
  text: string;
  /** Its part of the picture in percent: from left, from top, width, height. What the kit goes by. */
  part: [number, number, number, number];
}

/** What is written on a picture and where: all of it, or the places of some words. Null when it can't be read here. */
export async function written(path: string, wanted: string, room: string, signal?: AbortSignal): Promise<Written[] | null> {
  // The reader opens png and jpg on every Windows. Anything else becomes one first.
  const plainFile = /^\.(png|jpe?g|bmp)$/i.test(extname(path));
  const file = plainFile ? path : join(room, `read-${stamp()}.png`);
  if (!plainFile) {
    await mkdir(room, { recursive: true });
    await ffmpeg(['-i', path, '-frames:v', '1', file], { timeout: 30_000, signal });
  }
  const [page] = await readPictures([{ path: file, wide: [0] }], signal);
  if (!plainFile) {
    await rm(file, { force: true });
  }
  return page && placesOf(page, wanted);
}

/** The words looked for, wherever they are on it. Without any: every line, from the top. */
export function placesOf(page: Page, wanted: string): Written[] {
  const share = (value: number, whole: number): number => Math.round((value / whole) * 10_000) / 100;
  const place = (words: Word[]): Written => {
    const [x, y, width, height] = around(words);
    return { text: words.map(({ text }) => text).join(' '), part: [share(x, page.width), share(y, page.height), share(width, page.width), share(height, page.height)] };
  };
  const looked = spelled(wanted);
  if (!looked.length) {
    return page.read[0].filter((line) => line.some(({ text }) => plain(text).length > 1)).sort((a, b) => a[0].y - b[0].y || a[0].x - b[0].x).map(place);
  }
  const whole = looked.join('');
  return page.read[0].flatMap((line) => {
    const found: Written[] = [];
    for (let from = 0; from < line.length; from++) {
      let run = '';
      for (let to = from; to < line.length && run.length < whole.length; to++) {
        run += plain(line[to].text);
        if (run && alike(run, whole)) {
          found.push(place(line.slice(from, to + 1)));
          break;
        }
      }
    }
    return found;
  });
}
