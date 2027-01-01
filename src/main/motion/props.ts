// The prop house: eighty thousand models that people made and gave away, with a line about what each one shows. The
// catalogue is a file Rout fetches once (scripts/props.py makes it). A model comes when a film wants it, from the Objaverse
// collection, with the name of who made it.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { toolsHome } from './programs';
import { getStone, hasStone } from './stones';

export const PROPS_FILE = 'props/props-1.gz';

export interface Prop {
  uid: string;
  title: string;
  /** What it shows, as somebody who looked at it put it. */
  shows: string;
  maker: string;
  /** CC0: nobody has to be named. The others are CC BY. */
  free: boolean;
  /** It comes with movements of its own. */
  moves: boolean;
  faces: number;
  megabytes: number;
  thumb: string;
  url: string;
  page: string;
}

interface House {
  sizes: string[];
  makers: string[];
  each: number;
  rows: Array<[title: string, tags: string, shows: string, maker: string]>;
  words: Array<{ title: string[]; tags: Set<string>; shows: string[] }>;
  numbers: Buffer;
}

/** What the numbers of a model say, bit by bit. */
const [FREE, MOVES, SCENE, , HASHED, FINE, PICKED] = [1, 2, 4, 8, 16, 32, 64];
/** Words that don't say what a thing is. */
const IDLE = new Set('a an the of with and or in on for to 3d model models low poly lowpoly realistic free old modern simple big small single'.split(' '));

/** One and many are the same thing. */
export function stem(word: string): string {
  const plain = word.toLowerCase();
  if (plain.length > 4 && plain.endsWith('ies')) {
    return `${plain.slice(0, -3)}y`;
  }
  if (plain.length > 4 && /(ses|xes|ches|shes)$/.test(plain)) {
    return plain.slice(0, -2);
  }
  return plain.length > 3 && /[^s]s$/.test(plain) ? plain.slice(0, -1) : plain;
}
const stems = (line: string): string[] => (line.match(/[\p{L}\p{N}]+/gu) ?? []).map(stem);

export async function readHouse(file: string): Promise<House> {
  const all = await promisify(gunzip)(await readFile(file));
  const length = all.readUInt32LE(0);
  const [head, ...lines] = all.toString('utf8', 4, 4 + length).split('\n');
  const { sizes, makers, each } = JSON.parse(head) as { sizes: string[]; makers: string[]; each: number };
  const rows = lines.map((line) => line.split('\t') as House['rows'][number]);
  const words = rows.map(([title, tags, shows]) => ({ title: stems(title), tags: new Set(stems(tags)), shows: stems(shows) }));
  return { sizes, makers, each, rows, words, numbers: all.subarray(4 + length) };
}

/** How well a model fits what is looked for, by its words: null when it's something else. */
function fits(house: House, i: number, words: string[]): number | null {
  const { title, tags, shows } = house.words[i];
  // In English the last word says what it is, the ones before which kind: a jet engine is an engine.
  const thing = words[words.length - 1];
  const [named, seen] = [title.indexOf(thing), shows.indexOf(thing)];
  if (named < 0 && seen < 0 && !tags.has(thing)) {
    return null;
  }
  let score = 0;
  if (named >= 0) {
    // "Car engine" is no car: what comes after a thing is what it really is.
    const after = title[named + 1];
    score += 4 - (after && /^\p{L}/u.test(after) && !IDLE.has(after) ? 1.5 : 0) + Math.max(0, 2 - 0.5 * Math.max(0, title.length - words.length));
  }
  score += seen < 0 ? 0 : seen < 5 ? 3 : 1;
  score += tags.has(thing) ? 1 : 0;
  for (const word of words.slice(0, -1)) {
    score += title.includes(word) ? 2.5 : shows.includes(word) ? 1.5 : tags.has(word) ? 1 : -1;
  }
  const at = i * house.each;
  const [flags, size, likes] = [house.numbers[at + 49], house.numbers[at + 50], house.numbers[at + 52] / 20];
  return score + (flags & PICKED ? 1 : 0) + (flags & FINE ? 0.8 : 0) + 0.25 * likes - (flags & SCENE ? 1.5 : 0) - (size > 110 ? 0.5 : 0);
}

function propAt(house: House, i: number): Prop {
  const [title, , shows, maker] = house.rows[i];
  const one = house.numbers.subarray(i * house.each, (i + 1) * house.each);
  const [uid, folder] = [one.toString('hex', 0, 16), one.toString('hex', 16, 32)];
  const [part, flags, size, faces] = one.subarray(48, 52);
  const picture = flags & HASHED ? one.toString('hex', 32, 48) : house.sizes[one[32]];
  return {
    uid,
    title,
    shows,
    maker: house.makers[Number(maker)] ?? 'Unknown',
    free: Boolean(flags & FREE),
    moves: Boolean(flags & MOVES),
    faces: Math.round(2 ** (faces / 12)),
    megabytes: Math.max(0.1, Math.round((size * 131072) / 1e5) / 10),
    thumb: `https://media.sketchfab.com/models/${uid}/thumbnails/${folder}/${picture}.jpeg`,
    url: `https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/000-${String(part).padStart(3, '0')}/${uid}.glb`,
    page: `https://sketchfab.com/3d-models/${uid}`,
  };
}

/** The models that fit some words best. */
export function lookIn(house: House, what: string, count: number): Prop[] {
  const all = [...new Set(stems(what))];
  const words = all.filter((word) => !IDLE.has(word));
  const wanted = words.length ? words : all;
  if (!wanted.length) {
    return [];
  }
  const found: Array<[score: number, i: number]> = [];
  for (let i = 0; i < house.rows.length; i++) {
    const score = fits(house, i, wanted);
    if (score !== null) {
      found.push([score, i]);
    }
  }
  return found.sort((a, b) => b[0] - a[0]).slice(0, count).map(([, i]) => propAt(house, i));
}

let house: Promise<House> | null = null;
let closing: NodeJS.Timeout | null = null;

/** Opens the prop house. It stays open for a while: whoever needs one thing needs another. */
async function opened(): Promise<House> {
  if (!hasStone('props')) {
    await getStone('props');
  }
  house ??= readHouse(join(toolsHome(), PROPS_FILE)).catch((error: Error) => {
    house = null;
    throw error;
  });
  if (closing) {
    clearTimeout(closing);
  }
  closing = setTimeout(() => (house = null), 10 * 60_000);
  closing.unref();
  return house;
}

export const findProps = async (what: string, count: number): Promise<Prop[]> => lookIn(await opened(), what, count);

/** The one with this number, for somebody who wrote it down. */
export async function propOf(uid: string): Promise<Prop | null> {
  const open = await opened();
  const wanted = Buffer.from(uid, 'hex');
  for (let i = 0; i < open.rows.length; i++) {
    if (wanted.length === 16 && open.numbers.compare(wanted, 0, 16, i * open.each, i * open.each + 16) === 0) {
      return propAt(open, i);
    }
  }
  return null;
}
