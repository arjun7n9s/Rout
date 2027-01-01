// Finding things for a film and bringing them in: free photos, footage, music, sounds, icons, fonts, 3D models, grounds and
// skies to put them in, and ready motion blocks. Everything that comes from someone else gets its credit written down where
// the film can show it.
import { net } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, posix } from 'node:path';
import { motionResources, probe, type Film } from './films';
import { fontPack } from './fonts';
import { commons, commonsCredit, type CommonsPage, encyclopedia, nasa, type NasaItem, nature, openverse, pexels, pixabay, wellcome } from './pictures';
import { download, ffmpeg } from './programs';
import { findProps, type Prop, propOf, stem } from './props';
import { reels } from './reels';
import { AGENT, type Bare, json, plain, query, short } from './web';

export const FIND_KINDS = ['photo', 'video', 'music', 'sound', 'icon', 'font', 'block', '3d', 'ground', 'sky'] as const;
export type FindKind = (typeof FIND_KINDS)[number];

export interface Found extends Bare {
  id: string;
  kind: FindKind;
}

// ---- where to look ---------------------------------------------------------------------------------------------------

/** Words that say nothing about what is seen. Archives look for them all the same. */
const IDLE = /^(an?|the|of|at|in|on|to|and|or|from|for|with|by|old|vintage|archival|archives?|internet|prelinger|newsreels?|footage|films?|videos?|clips?|movies?|public|domain|free|stock|hd|4k)$/i;
export const wordsOf = (what: string): string[] =>
  [...new Set((what.replace(/\b\d+:\d+\b/g, ' ').match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length > 1 && !IDLE.test(word)).map((word) => word.toLowerCase()))].slice(0, 7);

/** Archives of films that belong to everybody, the last one because a government made them for its people. */
const ARCHIVES: Record<string, string> = { prelinger: 'Prelinger Archives', universal_newsreels: 'Universal Newsreels', FedFlix: 'US government films' };
/** What people gave away as stock footage, where they say so themselves. The archive's big open shelf is left out: too much of it is not the uploader's to give. */
const GIVEN = '(collection:stock_footage AND licenseurl:(*publicdomain* OR *licenses\\/by\\/* OR *licenses\\/by-sa\\/*))';

interface OldFilm {
  identifier: string;
  title: string;
  year?: string;
  collection?: string | string[];
  creator?: string | string[];
  licenseurl?: string;
}

/** Whose it is, as far as the archive knows. */
function rightsOf({ collection = [], licenseurl = '', creator }: OldFilm): string {
  const home = [collection].flat().map((name) => ARCHIVES[name]).find(Boolean);
  if (home || /publicdomain/i.test(licenseurl)) {
    return `${home ?? 'Internet Archive'}, public domain`;
  }
  const open = /creativecommons\.org\/licenses\/([a-z-]+)\/([\d.]+)/i.exec(licenseurl);
  return `${[creator].flat()[0] ?? 'Internet Archive'}, ${open ? `CC ${open[1].toUpperCase()} ${open[2]}` : 'rights not stated: look at the page before you publish it'}`;
}

/** Old films nobody owns: advertising, newsreels, classroom films. The look of half the documentaries there are. */
async function archive(what: string, count: number): Promise<Bare[]> {
  const words = wordsOf(what);
  if (!words.length) {
    return [];
  }
  const fields = ['identifier', 'title', 'year', 'collection', 'creator', 'licenseurl'].map((name) => `fl[]=${name}`).join('&');
  const wanted = `(${words.join(' AND ')}) AND (collection:(${Object.keys(ARCHIVES).join(' OR ')}) OR ${GIVEN}) AND mediatype:(movies)`;
  const data = await json<{ response: { docs: OldFilm[] } }>(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(wanted)}&${fields}&rows=${count}&output=json`);
  return data.response.docs.map((item) => ({
    title: short(plain(item.title)),
    thumb: `https://archive.org/services/img/${item.identifier}`,
    url: `archive:${item.identifier}`,
    page: `https://archive.org/details/${item.identifier}`,
    credit: `${short(plain(item.title), 60)}${item.year ? ` (${item.year})` : ''}, ${rightsOf(item)}`,
    detail: `${item.year ? `${item.year} · ` : ''}archive film · ${rightsOf(item).split(', ').pop()}`,
    name: plain(item.title),
  }));
}

async function icons(what: string, count: number): Promise<Bare[]> {
  const data = await json<{ icons: string[]; collections?: Record<string, { name: string; license?: { title: string } }> }>(`https://api.iconify.design/search?${query({ query: what, limit: Math.max(32, count) })}`);
  return data.icons.slice(0, count).map((icon) => {
    const [set, name] = icon.split(':');
    const about = data.collections?.[set];
    const licence = about?.license?.title ?? 'open licence';
    return {
      title: icon,
      thumb: `https://api.iconify.design/${set}/${name}.svg?height=240&color=white`,
      url: `https://api.iconify.design/${set}/${name}.svg?height=256`,
      page: `https://icon-sets.iconify.design/${set}/${name}/`,
      credit: `${about?.name ?? set}, ${licence}`,
      detail: `${about?.name ?? set} · ${licence}`,
      name: `icon-${name}`,
    };
  });
}

interface FontInfo {
  family: string;
  category: string;
  popularity: number;
  fonts: Record<string, unknown>;
  subsets: string[];
}
let fontList: Promise<FontInfo[]> | null = null;

async function fonts(what: string, count: number): Promise<Bare[]> {
  fontList ??= json<{ familyMetadataList: FontInfo[] }>('https://fonts.google.com/metadata/fonts', { timeout: 25_000 }).then((data) => data.familyMetadataList);
  const list = await fontList.catch((error: Error) => {
    fontList = null;
    throw error;
  });
  const words = what.toLowerCase().split(/\s+/).filter(Boolean);
  const score = (font: FontInfo): number => {
    const about = `${font.family} ${font.category} ${font.subsets.join(' ')}`.toLowerCase();
    const heavy = Object.keys(font.fonts).some((weight) => Number.parseInt(weight, 10) >= 800);
    return words.reduce((sum, word) => sum + (font.family.toLowerCase().includes(word) ? 6 : about.includes(word) ? 3 : /bold|heavy|black|poster/.test(word) && heavy ? 1 : 0), 0);
  };
  return list
    .map((font) => ({ font, score: score(font) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.font.popularity - b.font.popularity)
    .slice(0, count)
    .map(({ font }) => ({
      title: font.family,
      url: `font:${font.family}`,
      page: `https://fonts.google.com/specimen/${font.family.replace(/ /g, '+')}`,
      credit: `${font.family}, Google Fonts, open licence`,
      detail: `${font.category} · ${Object.keys(font.fonts).join(' ')}`,
      name: font.family,
    }));
}

interface Block {
  n: string;
  k: 'b' | 'c';
  t: string;
  d: string;
  g: string[];
  s?: number;
  z?: [number, number];
  l?: string;
  f: Array<[string, string]>;
  p: string;
}
interface Blocks {
  source: string;
  commit: string;
  posters: string;
  items: Block[];
}
let blockList: Blocks | null = null;
const blocks = (): Blocks => (blockList ??= JSON.parse(readFileSync(join(motionResources(), 'blocks.json'), 'utf8')) as Blocks);

function findBlocks(what: string, count: number, tall: boolean): Bare[] {
  const { items, posters, source } = blocks();
  const words = what.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 1);
  const stems = words.map((word) => word.replace(/(ing|ed|s)$/, ''));
  return items
    .map((item) => {
      const name = `${item.n} ${item.t}`.toLowerCase();
      const about = item.d.toLowerCase();
      let score = stems.reduce((sum, stem) => sum + (name.includes(stem) ? 5 : 0) + (item.g.some((tag) => tag.includes(stem)) ? 3 : 0) + (about.includes(stem) ? 2 : 0), 0);
      // WebGPU isn't drawn by the film engine on Windows yet.
      score -= item.g.includes('webgpu') ? 50 : 0;
      score -= item.z && item.z[1] > item.z[0] !== tall ? 1.5 : 0;
      return { item, score };
    })
    .filter(({ score }) => score > 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ item }) => ({
      title: item.t,
      thumb: item.p ? item.p.replace('~/', posters) : undefined,
      url: `block:${item.n}`,
      page: source,
      credit: `${item.t}, HyperFrames catalog, ${item.l ?? 'Apache-2.0'}`,
      detail: `${item.k === 'b' ? 'scene' : 'piece to paste in'}${item.s ? ` · ${Math.round(item.s * 10) / 10} s` : ''}${item.z ? ` · ${item.z.join('×')}` : ''} · ${short(item.d, 120)}`,
      name: item.n,
    }));
}

interface Haven {
  name: string;
  description?: string;
  tags?: string[];
  categories?: string[];
  nsfw?: boolean;
}
type HavenKind = 'models' | 'textures' | 'hdris';
const havens = new Map<HavenKind, Promise<Record<string, Haven>>>();
const HAVEN: Record<HavenKind, [scheme: string, detail: string]> = {
  models: ['polyhaven', 'model with textures · CC0'],
  textures: ['ground', 'a material for the ground or the walls of a studio · CC0'],
  hdris: ['sky', 'a place all round: its light and its view · CC0'],
};

/** Poly Haven: models, materials and whole skies, photographed and given away. */
async function haven(kind: HavenKind, what: string, count: number): Promise<Bare[]> {
  const list = havens.get(kind) ?? json<Record<string, Haven>>(`https://api.polyhaven.com/assets?t=${kind}`, { timeout: 30_000 });
  havens.set(kind, list);
  list.catch(() => havens.delete(kind));
  const words = (what.match(/[\p{L}\p{N}]+/gu) ?? []).map(stem);
  const [scheme, detail] = HAVEN[kind];
  return Object.entries(await list)
    .filter(([, item]) => !item.nsfw)
    .map(([id, item]) => {
      const [name, tags, about] = [item.name.toLowerCase(), [...(item.tags ?? []), ...(item.categories ?? [])], (item.description ?? '').toLowerCase()];
      return { id, item, score: words.reduce((sum, word) => sum + (name.includes(word) ? 5 : 0) + (tags.some((tag) => tag.toLowerCase().includes(word)) ? 2 : 0) + (about.includes(word) ? 1 : 0), 0) };
    })
    .filter(({ score }) => score > 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ id, item }) => ({
      title: item.name,
      thumb: `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?height=300`,
      url: `${scheme}:${id}`,
      page: `https://polyhaven.com/a/${id}`,
      credit: `${item.name}, Poly Haven, CC0`,
      detail,
      name: id,
    }));
}

const propCredit = ({ title, maker, free }: Prop): string => `“${title}” by ${maker}, ${free ? 'CC0' : 'CC BY 4.0'}, via Sketchfab and Objaverse`;

/** The prop house: somebody has built nearly everything there is, and gave it away. */
async function props(what: string, count: number): Promise<Bare[]> {
  return (await findProps(what, count)).map((prop) => ({
    title: prop.title,
    thumb: prop.thumb,
    url: `prop:${prop.uid}`,
    page: prop.page,
    credit: propCredit(prop),
    detail: `${prop.shows ? `${prop.shows} · ` : ''}${prop.megabytes} MB${prop.moves ? ' · moves by itself' : ''} · ${prop.free ? 'CC0' : `by ${prop.maker}, CC BY`}`,
    name: slug(prop.title).slice(0, 30).replace(/-+$/, '') || 'model',
  }));
}

/** Seven thousand sounds under CC0, collected by Robj1925. The first shelves were recorded and made for videos like these. */
const SOUNDS = 'https://raw.githubusercontent.com/Robj1925/free-sfx-library/813cc8a0956de622a273504a2d173e1462894e3b';
const SHELVES = ['sfx-kit', 'soundkit', 'barty-motion-graphics', 'jinglescript-sfx', 'redeclipse-ambience', 'kenney-interface-sounds'];
interface Shelf {
  sources: string[];
  categories: string[];
  items: Array<[path: string, source: number, category: number, seconds: number, channels: number]>;
}
let shelf: Promise<Shelf> | null = null;

/** How well a sound fits some words, by its name, its drawer and its shelf. Each word has to be somewhere. */
export function soundFits(path: string, category: string, source: string, words: string[]): number | null {
  const named = (path.split('/').pop() ?? path).toLowerCase();
  const all = `${path} ${category}`.toLowerCase();
  if (!words.length || !words.every((word) => all.includes(word))) {
    return null;
  }
  const place = SHELVES.indexOf(source);
  return words.reduce((sum, word) => sum + (named.includes(word) ? 2 : 1), 0) + (place < 0 ? 0 : 3 - place * 0.4);
}

async function shelved(what: string, count: number, music: boolean): Promise<Bare[]> {
  shelf ??= json<Shelf>(`${SOUNDS}/docs/sounds.json`, { timeout: 25_000 });
  const { items, sources, categories } = await shelf.catch((error: Error) => {
    shelf = null;
    throw error;
  });
  const words = [...new Set((what.match(/[\p{L}\p{N}]+/gu) ?? []).map(stem))].filter((word) => !/^(sound|effect|sfx|noise|music|track|background)$/.test(word));
  const found = items.flatMap(([path, source, category, seconds]) => {
    const bed = categories[category] === 'music-beds';
    // With music every bed is worth a listen: there are only twenty-five.
    const score = bed !== music ? null : (soundFits(path, categories[category], sources[source], words) ?? (bed ? 0 : null));
    return score === null ? [] : [{ path, source: sources[source], category: categories[category], seconds, score }];
  });
  // The same recording lies on more than one of the shelves.
  const same = ({ path, seconds }: { path: string; seconds: number }): string => `${path.split('/').pop()} ${seconds.toFixed(1)}`;
  return found
    .sort((a, b) => b.score - a.score || a.path.length - b.path.length)
    .filter((one, i, all) => all.findIndex((other) => same(other) === same(one)) === i)
    .slice(0, count)
    .map(({ path, source, category, seconds }) => {
      const title = (path.split('/').pop() ?? path).replace(/\.\w+$/, '');
      return {
        title,
        url: `${SOUNDS}/sounds/${source}/${path.split('/').map(encodeURIComponent).join('/')}`,
        page: 'https://github.com/Robj1925/free-sfx-library',
        credit: `${title}, ${source}, CC0, via free-sfx-library`,
        detail: `${Math.round(seconds * 100) / 100} s · ${category} · CC0`,
        name: title,
      };
    });
}

/** One from each in turn, so no source fills the page. */
function mix(lists: Bare[][], count: number): Bare[] {
  const out: Bare[] = [];
  const seen = new Set<string>();
  for (let i = 0; out.length < count && lists.some((list) => i < list.length); i++) {
    for (const list of lists) {
      const item = list[i];
      if (item && !seen.has(item.url) && out.length < count) {
        seen.add(item.url);
        out.push(item);
      }
    }
  }
  return out;
}

/** What came within a few seconds, when that is enough: a library that is slow today doesn't hold up all the others. */
async function gathered(works: Array<Promise<Bare[]>>, enough: number): Promise<Bare[][]> {
  const lists = works.map((): Bare[] => []);
  const all = Promise.all(works.map((work, i) => work.then((list) => (lists[i] = list)))).then(() => true);
  for (const wait of [6000, 6000]) {
    const whole = await Promise.race([all, new Promise<boolean>((done) => setTimeout(() => done(false), wait))]);
    if (whole || lists.flat().length >= enough) {
      return lists;
    }
  }
  await all;
  return lists;
}

/** quiet: who didn't answer. loose: nothing has all the words, these have two of them. */
export async function search(kind: FindKind, what: string, count: number, tall = false, again = false): Promise<{ items: Bare[]; quiet: string[]; loose?: boolean }> {
  const quiet: string[] = [];
  const ask = async (name: string, work: Promise<Bare[]>): Promise<Bare[]> =>
    work.catch((error: Error) => {
      quiet.push(`${name}: ${error.message}`);
      return [];
    });
  const sources: Record<FindKind, () => Array<Promise<Bare[]>>> = {
    photo: () => [
      ask('Pixabay', pixabay(what, 'photo', count, tall)),
      ask('Pexels', pexels(what, 'photo', count, tall)),
      ask('Wikipedia', encyclopedia(what, count)),
      ask('Openverse', openverse(what, 'images', count)),
      ask('Wikimedia Commons', commons(what, 'bitmap', count)),
      ask('iNaturalist', nature(what, Math.min(10, count))),
      ask('Wellcome Collection', wellcome(what, Math.min(8, count))),
      ask('NASA', nasa(what, 'image', Math.min(8, count))),
    ],
    video: () => [
      ask('Pixabay', pixabay(what, 'video', count, tall)),
      ask('Pexels', pexels(what, 'video', count, tall)),
      ask('Internet Archive', archive(what, count)),
      ask('Wikimedia Commons', commons(what, 'video', count)),
      ask('NASA', nasa(what, 'video', count)),
    ],
    music: () => [ask('Openverse', openverse(what, 'audio', count, 'music')), ask('the sound shelf', shelved(what, 6, true)), ask('Wikimedia Commons', commons(`${what} music`, 'audio', 4))],
    sound: () => [ask('the film sounds', reels(what, count)), ask('the sound shelf', shelved(what, count, false)), ...(again ? [] : [ask('Openverse', openverse(what, 'audio', count, 'sound_effect'))])],
    icon: () => [ask('Iconify', icons(what, count))],
    font: () => [ask('Google Fonts', fonts(what, count))],
    block: () => [Promise.resolve(findBlocks(what, count, tall))],
    '3d': () => [ask('the prop house', props(what, count)), ask('Poly Haven', haven('models', what, count))],
    ground: () => [ask('Poly Haven', haven('textures', what, count))],
    sky: () => [ask('Poly Haven', haven('hdris', what, count))],
  };
  const items = mix(await gathered(sources[kind](), count), count);
  // Every library wants all of the words. Too many of them, and the best picture there is stays where it is. Two that stand
  // next to each other belong together.
  const words = wordsOf(what);
  // A recording is called by one word, "sword" and not "sword swing": of two, each may do alone.
  const parts = words.length > 2 ? words.slice(1, 6).map((word, i) => `${words[i]} ${word}`) : kind === 'sound' && words.length === 2 ? words : [];
  if (items.length > 2 || !parts.length || !/photo|video|music|sound/.test(kind)) {
    return { items, quiet };
  }
  const more = await Promise.all(parts.map((part) => search(kind, part, Math.ceil(count / 2), tall, true)));
  const all = [...items, ...mix(more.map((one) => one.items), count * 2)];
  return { items: all.filter(({ url }, i) => all.findIndex((other) => other.url === url) === i).slice(0, count), quiet: [...new Set([...quiet, ...more.flatMap((one) => one.quiet)])], loose: true };
}

/** The small pictures of what was found, on disk, for the sheet an agent looks at. */
export async function thumbs(items: Found[], folder: string): Promise<Map<string, string>> {
  await mkdir(folder, { recursive: true });
  const got = new Map<string, string>();
  await Promise.all(
    items.map(async (item) => {
      if (!item.thumb) {
        return;
      }
      try {
        const answer = await net.fetch(item.thumb, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(6_000) });
        const type = answer.headers.get('content-type') ?? '';
        if (answer.ok && /^image\//.test(type)) {
          const path = join(folder, `${item.id}${/svg/.test(type) ? '.svg' : /png/.test(type) ? '.png' : '.jpg'}`);
          await writeFile(path, Buffer.from(await answer.arrayBuffer()));
          got.set(item.id, path);
        }
      } catch {
        // It's listed without a picture.
      }
    }),
  );
  return got;
}

// ---- bringing in -----------------------------------------------------------------------------------------------------

const EXTENSIONS: Array<[RegExp, string]> = [
  [/jpe?g/, '.jpg'], [/png/, '.png'], [/webp/, '.webp'], [/svg/, '.svg'], [/gif/, '.gif'], [/avif/, '.avif'], [/tiff?/, '.tif'],
  [/quicktime/, '.mov'], [/webm/, '.webm'], [/mp4/, '.mp4'], [/ogg|opus/, '.ogg'], [/mpeg|mp3/, '.mp3'], [/wav/, '.wav'], [/flac/, '.flac'], [/aac|m4a/, '.m4a'],
];
const MAX_BYTES = 400 * 1024 * 1024;

export interface Brought {
  /** Files that are in the film now, the main one first. */
  files: string[];
  text: string;
}

async function nasaFile(collection: string): Promise<string> {
  const files = (await json<string[]>(collection)).map((href) => encodeURI(decodeURI(href.replace(/^http:/, 'https:'))));
  const wanted = [/~large\.(jpg|png)$/i, /~medium\.(jpg|mp4)$/i, /~orig\.(jpe?g|png)$/i, /~mobile\.mp4$/i, /~small\.(jpg|mp4)$/i, /\.(jpe?g|png|mp4)$/i];
  const found = wanted.map((pattern) => files.find((file) => pattern.test(file))).find(Boolean);
  if (!found) {
    throw new Error('NASA has no usable file for this one.');
  }
  return found;
}

async function archiveFile(id: string): Promise<string> {
  const data = await json<{ result?: Array<{ name: string; format?: string; size?: string; height?: string }> }>(`https://archive.org/metadata/${encodeURIComponent(id)}/files`);
  const films = (data.result ?? []).filter((file) => /\.(mp4|m4v|mpe?g|mov|ogv)$/i.test(file.name) && Number(file.size) < MAX_BYTES);
  const best = films.sort((a, b) => Number(/\.mp4$/i.test(b.name)) - Number(/\.mp4$/i.test(a.name)) || Number(b.height ?? 0) - Number(a.height ?? 0) || Number(a.size) - Number(b.size))[0];
  if (!best) {
    throw new Error('The archive has no video file of a workable size for this one.');
  }
  return `https://archive.org/download/${encodeURIComponent(id)}/${best.name.split('/').map(encodeURIComponent).join('/')}`;
}

export interface Meant {
  url: string;
  credit?: string;
  page?: string;
}

/** The file somebody means by the address of a page about it, as one finds them on the web. */
export async function meant(address: string): Promise<Meant> {
  const [, id, own] = /^https?:\/\/(?:www\.)?archive\.org\/(?:details|embed|download)\/([^/?#]+)(?:\/([^?#]+))?/i.exec(address) ?? [];
  if (id) {
    const about = (await json<{ result?: Omit<OldFilm, 'identifier'> }>(`https://archive.org/metadata/${id}/metadata`).catch(() => null))?.result;
    return { url: own && /\/download\//i.test(address) ? address : `archive:${decodeURIComponent(id)}`, page: `https://archive.org/details/${id}`, credit: about && `${short(plain(about.title ?? id), 60)}${about.year ? ` (${about.year})` : ''}, ${rightsOf({ identifier: id, ...about })}` };
  }
  const [, file] = /^https?:\/\/(?:commons\.(?:m\.)?wikimedia\.org\/wiki\/(?:File:|Special:(?:FilePath|Redirect\/file)\/)|upload\.wikimedia\.org\/wikipedia\/commons\/\w\/\w\w\/)([^/?#]+)$/i.exec(address.split(/[?#]/)[0]) ?? [];
  if (file) {
    const title = `File:${decodeURIComponent(file).replace(/_/g, ' ')}`;
    const data = await json<{ query?: { pages?: Record<string, CommonsPage> } }>(`https://commons.wikimedia.org/w/api.php?${query({ action: 'query', format: 'json', titles: title, prop: 'imageinfo', iiprop: 'url|extmetadata' })}`).catch(() => null);
    const info = Object.values(data?.query?.pages ?? {})[0]?.imageinfo?.[0];
    return { url: info?.url.split('?')[0] ?? `https://commons.wikimedia.org/wiki/Special:FilePath/${file}`, page: info?.descriptionurl ?? address, credit: commonsCredit(info) };
  }
  const [, photo] = /^https?:\/\/images\.nasa\.gov\/details[/-]([^/?#]+?)(?:\.html)?(?:[?#].*)?$/i.exec(address) ?? [];
  if (photo) {
    const item = (await json<{ collection: { items: NasaItem[] } }>(`https://images-api.nasa.gov/search?${query({ nasa_id: decodeURIComponent(photo) })}`)).collection.items[0];
    if (item) {
      return { url: `nasa:${item.href.replace(/^http:/, 'https:')}`, page: address, credit: `${short(plain(item.data[0].title), 60)}, NASA` };
    }
  }
  return { url: address };
}

/** What a file is by its first bytes, for servers that don't say. */
function kindOf(data: Buffer): string {
  const head = data.toString('latin1', 0, 16);
  return (
    [
      [/^RIFF....WAVE/s, '.wav'], [/^RIFF....WEBP/s, '.webp'], [/^ID3|^\u00ff[\u00fb\u00f3\u00f2]/, '.mp3'], [/^fLaC/, '.flac'], [/^OggS/, '.ogg'],
      [/^\u0089PNG/, '.png'], [/^\u00ff\u00d8\u00ff/, '.jpg'], [/^GIF8/, '.gif'], [/^.{4}ftypM4A/s, '.m4a'], [/^.{4}ftyp/s, '.mp4'], [/^\u001aE\u00df\u00a3/, '.webm'],
    ] as Array<[RegExp, string]>
  ).find(([pattern]) => pattern.test(head))?.[1] ?? '';
}

async function fetched(address: string, signal?: AbortSignal): Promise<{ type: string; data: Buffer }> {
  const ask = (): Promise<Response> => net.fetch(address, { headers: { 'User-Agent': AGENT }, signal: signal ?? AbortSignal.timeout(300_000) });
  let answer = await ask();
  // Libraries that are free for everybody let programs in one at a time. Who waits gets what they came for.
  for (const seconds of [8, 20, 40]) {
    if (answer.status !== 429 && answer.status !== 503) {
      break;
    }
    await new Promise((done) => setTimeout(done, Math.min(60, Number(answer.headers.get('retry-after')) || seconds) * 1000));
    signal?.throwIfAborted();
    answer = await ask();
  }
  if (!answer.ok) {
    throw new Error(`${new URL(address).hostname} answered ${answer.status}.${answer.status === 429 ? ' That is too many at once: wait a minute.' : ''}`);
  }
  const type = (answer.headers.get('content-type') ?? '').toLowerCase();
  if (/text\/html/.test(type)) {
    throw new Error('That address is a web page, not a file. Use capture to take a picture of it, or watch for a video.');
  }
  if (Number(answer.headers.get('content-length')) > MAX_BYTES) {
    throw new Error('That file is over 400 MB. Bring in a part of it with from and to.');
  }
  return { type, data: Buffer.from(await answer.arrayBuffer()) };
}

/** Downloads a file into the film's assets. */
export async function bringUrl(film: Film, url: string, name: string, credit: string, page: string, cut?: [number, number], signal?: AbortSignal): Promise<string> {
  const real = url.startsWith('nasa:') ? await nasaFile(url.slice(5)) : url.startsWith('archive:') ? await archiveFile(url.slice(8)) : url;
  if (!/^https?:\/\//i.test(real)) {
    throw new Error('That is not an address Rout can download from.');
  }
  await mkdir(film.path('assets'), { recursive: true });
  // Only the wanted seconds of a long film: FFmpeg reads just those from the web.
  if (cut) {
    const rel = film.freeName(`${name}.mp4`);
    const part = ['-ss', String(cut[0]), '-t', String(Math.min(180, cut[1] - cut[0]))];
    const write = async (before: string[], from: string, after: string[]): Promise<boolean> => {
      await ffmpeg(['-y', ...before, '-i', from, ...after, '-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-g', '15', '-c:a', 'aac', '-movflags', '+faststart', film.path(rel)], { timeout: 300_000, signal });
      return (await stat(film.path(rel))).size > 4096;
    };
    // FFmpeg asks for many pieces at once, which Wikimedia doesn't like, and some old formats can't be entered in the middle.
    // Then all of it comes, once.
    if (/wikimedia\.org$/i.test(new URL(real).hostname) || !(await write(['-user_agent', AGENT, ...part], real, []).catch(() => false))) {
      signal?.throwIfAborted();
      const whole = film.own('cache', `whole-${Date.now().toString(36)}${extname(new URL(real).pathname)}`);
      await mkdir(dirname(whole), { recursive: true });
      await writeFile(whole, (await fetched(real, signal)).data);
      const there = await write([], whole, part).finally(() => rm(whole, { force: true }));
      if (!there) {
        await rm(film.path(rel), { force: true });
        throw new Error(`There is nothing at ${cut[0]} to ${cut[1]} s of it. It may be shorter than that.`);
      }
    }
    await film.credit(rel, credit, page);
    return rel;
  }
  const { type, data } = await fetched(real, signal);
  const own = extname(new URL(real).pathname).toLowerCase();
  const extension = EXTENSIONS.find(([pattern]) => pattern.test(type))?.[1] ?? (/^\.\w{2,5}$/.test(own) ? own : kindOf(data));
  if (!extension) {
    throw new Error(`Rout doesn't know what to do with a file of the kind "${type || 'unknown'}".`);
  }
  const rel = await place(film, data, `${name}${extension}`);
  await film.credit(rel, credit, page);
  return rel;
}

/** Puts a file in assets/ in a form films can use: old and odd video formats are turned into MP4, TIFF into JPEG. */
async function place(film: Film, data: Buffer, name: string): Promise<string> {
  const extension = extname(name).toLowerCase();
  const change = { '.tif': '.jpg', '.ogv': '.mp4', '.webm': '.mp4', '.mov': '.mp4', '.mkv': '.mp4', '.flac': '.wav' }[extension];
  if (!change) {
    const rel = film.freeName(name);
    await writeFile(film.path(rel), data);
    return rel;
  }
  const rel = film.freeName(name.slice(0, -extension.length) + change);
  const raw = film.own('cache', `in${Date.now()}${extension}`);
  await mkdir(dirname(raw), { recursive: true });
  await writeFile(raw, data);
  try {
    const how = change === '.mp4' ? ['-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-g', '15', '-c:a', 'aac', '-movflags', '+faststart'] : [];
    await ffmpeg(['-i', raw, ...how, film.path(rel)], { timeout: 600_000 });
  } finally {
    await rm(raw, { force: true });
  }
  return rel;
}

/** What a file is, in a line. */
export async function describeFile(film: Film, rel: string): Promise<string> {
  const path = film.path(rel);
  const info = await probe(path);
  const size = (await stat(path)).size;
  const parts = [
    info?.width ? `${info.width}×${info.height}` : '',
    info && info.duration > 0.1 && !/\.(jpe?g|png|webp|svg|gif)$/i.test(rel) ? `${Math.round(info.duration * 100) / 100} s` : '',
    info?.sound && info.width ? 'with sound' : '',
    size > 1e6 ? `${(size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1000))} KB`,
  ];
  return `${rel} (${parts.filter(Boolean).join(', ')})`;
}

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** A Google font as files in the film. Returns the stylesheet to link and how to use it. */
export async function bringFont(film: Film, wanted: string): Promise<Brought> {
  const [family, weights = ''] = wanted.split(':').map((part) => part.trim());
  const list = weights.split(/[,; ]+/).filter((weight) => /^\d{3}$/.test(weight));
  const browser = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36';
  const ask = async (axis: string): Promise<string | null> => {
    const answer = await net.fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}${axis}&display=block`, { headers: { 'User-Agent': browser }, signal: AbortSignal.timeout(15_000) });
    return answer.ok ? answer.text() : null;
  };
  const css = (list.length ? await ask(`:wght@${list.sort().join(';')}`) : null) ?? (await ask(':wght@100..900')) ?? (await ask(':wght@400;700')) ?? (await ask(''));
  if (!css) {
    throw new Error(`Google Fonts has no family called "${family}". Look for one with find, kind font.`);
  }
  // Only the alphabets the film is likely to need: Latin, and the font's own when it's made for another.
  const faces = [...css.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*(@font-face\s*\{[^}]+\})/g)].map(([, script, face]) => ({ script, face }));
  const own = faces.filter(({ script }) => !/latin|vietnamese|cyrillic|greek|math|symbols/.test(script));
  const kept = (faces.length ? faces.filter(({ script }) => /^latin/.test(script)).concat(own.length <= 8 ? own : []) : [...css.matchAll(/@font-face\s*\{[^}]+\}/g)].map(([face]) => ({ script: '', face }))).slice(0, 40);
  const folder = `assets/fonts/${slug(family)}`;
  await mkdir(film.path(folder), { recursive: true });
  const files = new Map<string, string>();
  let sheet = '';
  for (const { face } of kept) {
    const url = /url\((https:[^)]+)\)/.exec(face)?.[1];
    if (!url) {
      continue;
    }
    let name = files.get(url);
    if (!name) {
      name = `${files.size}.woff2`;
      files.set(url, name);
      await download({ url }, film.path(`${folder}/${name}`));
    }
    sheet += `${face.replace(url, name)}\n`;
  }
  await writeFile(film.path(`${folder}/font.css`), sheet);
  await film.credit(`${folder}/font.css`, `${family}, Google Fonts, open licence`, `https://fonts.google.com/specimen/${family.replace(/ /g, '+')}`);
  await film.inHead(`<link rel="stylesheet" href="${folder}/font.css">`);
  const have = [...new Set([...sheet.matchAll(/font-weight:\s*([\d ]+)/g)].map((match) => match[1].trim()))].join(', ');
  return {
    files: [`${folder}/font.css`],
    text: `${family} is in the film (weights ${have || '400'}) and linked in index.html. Use font-family: "${family}" in any scene.`,
  };
}

/** page: a plain script that index.html loads for every scene. as: data, which becomes a script with this name. */
const LIBS: Record<string, { url: string; use: string; page?: boolean; as?: string }> = {
  three: { url: 'https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.min.js', use: 'In a scene: <script type="module"> import * as THREE from "./assets/vendor/three.module.min.js"; … register the timeline at the end of the module. Render inside the timeline\'s onUpdate, from the timeline\'s time only.' },
  lottie: { url: 'https://cdn.jsdelivr.net/npm/lottie-web@5.13.0/build/player/lottie_svg.min.js', page: true, use: 'lottie.loadAnimation({ autoplay: false, … }), then goToAndStop(time * 1000) from the timeline.' },
  d3: { url: 'https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js', page: true, use: 'Use d3 for scales, shapes and maps. Animate with the timeline, not with d3 transitions.' },
topojson: { url: 'https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js', page: true, use: 'topojson.feature(WORLD, WORLD.objects.countries) turns map data into shapes for d3.geoPath.' },
  world: { url: 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json', page: true, as: 'WORLD', use: 'Every country as a shape: WORLD.objects.countries, each with properties.name. Get d3 and topojson too. Guide explain has a map that works.' },
  us: { url: 'https://cdn.jsdelivr.net/npm/us-atlas@3.0.1/states-10m.json', page: true, as: 'US', use: 'The states as shapes: US.objects.states, each with properties.name. Get d3 and topojson too.' },
};
const GSAP = 'https://cdn.jsdelivr.net/npm/gsap@3.15.1/dist';

/** A script library as a file in the film, together with the pieces it asks for. */
async function vendor(film: Film, url: string): Promise<string> {
  const name = basename(new URL(url).pathname).replace(/[^\w.@-]/g, '') || 'library.js';
  const rel = `assets/vendor/${name}`;
  if (!existsSync(film.path(rel))) {
    await download({ url }, film.path(rel));
    const text = await readFile(film.path(rel), 'utf8');
    for (const [, next] of text.slice(0, 4000).matchAll(/from\s*["'](\.\/[^"']+)["']/g)) {
      await vendor(film, new URL(next, url).toString());
    }
  }
  return rel;
}

export async function bringLibrary(film: Film, wanted: string): Promise<Brought> {
  const plugin = /^gsap(?:\/(\w+))?$/i.exec(wanted);
  if (plugin) {
    const rel = await vendor(film, `${GSAP}/${plugin[1] ?? 'gsap'}.min.js`);
    await film.inHead(`<script src="${rel}"></script>`);
    return { files: [rel], text: `${rel} is in the film and loaded in index.html.${plugin[1] ? ` Call gsap.registerPlugin(${plugin[1]}) before you use it.` : ''}` };
  }
  const found = LIBS[wanted.toLowerCase()];
  if (!found) {
    throw new Error(`Known libraries: gsap, gsap/SplitText (or another plugin), ${Object.keys(LIBS).join(', ')}. For any other give the address of its file.`);
  }
  let rel: string;
  if (found.as) {
    // Films can't read data from a file, but they can load a script.
    rel = `assets/vendor/${wanted.toLowerCase()}.js`;
    const answer = await net.fetch(found.url, { signal: AbortSignal.timeout(60_000) });
    if (!answer.ok) {
      throw new Error(`The download answered ${answer.status}.`);
    }
    await mkdir(dirname(film.path(rel)), { recursive: true });
    await writeFile(film.path(rel), `window.${found.as} = ${await answer.text()};\n`);
  } else {
    rel = await vendor(film, found.url);
  }
  if (found.page) {
    await film.inHead(`<script src="${rel}"></script>`);
  }
  return { files: [rel], text: `${rel} is in the film${found.page ? ' and loaded in index.html' : ''}. ${found.use}` };
}

/** Films load nothing from the web, so what a block loads from there is brought in and its addresses changed. */
async function localize(film: Film, html: string): Promise<string> {
  const pack = fontPack();
  const known = pack ? (JSON.parse(readFileSync(join(pack, 'names.json'), 'utf8')) as Record<string, string>) : {};
  const families = [...html.matchAll(/https:\/\/fonts\.googleapis\.com[^"')\s]+/gi)].flatMap(([address]) => [...address.replace(/&amp;/g, '&').matchAll(/family=([^&:]+)/g)].map(([, family]) => decodeURIComponent(family.replace(/\+/g, ' '))));
  for (const family of new Set(families)) {
    if (!known[family.toLowerCase()]) {
      await bringFont(film, family);
    }
  }
  let text = html
    .replace(/<link[^>]+(?:rel="preconnect"|fonts\.googleapis\.com)[^>]*>\s*/gi, '')
    .replace(/@import\s+(?:url\(\s*)?["']?https:\/\/fonts\.googleapis\.com[^;]*;\s*/gi, '');
  const remote = new Set([...text.matchAll(/(?:src=|from\s*|import\()\s*["'](https?:\/\/[^"']+\.m?js[^"']*)["']/g)].map((match) => match[1]));
  for (const url of remote) {
    text = text.replaceAll(url, await vendor(film, url));
  }
  return text;
}

/** A ready block from the catalog, as files in the film. */
export async function bringBlock(film: Film, name: string): Promise<Brought> {
  const { items, commit, source } = blocks();
  const item = items.find((one) => one.n === name);
  if (!item) {
    throw new Error(`There is no block called "${name}". Look for one with find, kind block.`);
  }
  const base = `https://raw.githubusercontent.com/heygen-com/hyperframes/${commit}/registry/${item.k === 'b' ? 'blocks' : 'components'}/${item.n}/`;
  const files: string[] = [];
  let notes = '';
  for (const [path, target] of item.f) {
    const answer = await net.fetch(base + path.split('/').map(encodeURIComponent).join('/'), { signal: AbortSignal.timeout(30_000) });
    if (!answer.ok) {
      throw new Error(`The catalog answered ${answer.status} for ${path}.`);
    }
    if (/\.md$/i.test(path)) {
      notes += `\n\n${short(await answer.text(), 1800)}`;
      continue;
    }
    const rel = posix.normalize(target);
    if (existsSync(film.path(rel)) && /\.html$/i.test(rel)) {
      throw new Error(`${rel} is in this film already.`);
    }
    await mkdir(dirname(film.path(rel)), { recursive: true });
    if (/\.html$/i.test(path)) {
      const html = await localize(film, await answer.text());
      await writeFile(film.path(rel), html);
      const head = /^\s*(?:<!doctype[^>]*>)?\s*<!--([\s\S]*?)-->/i.exec(html)?.[1];
      notes += head ? `\n\n${short(head.trim(), 1500)}` : '';
    } else {
      await writeFile(film.path(rel), Buffer.from(await answer.arrayBuffer()));
    }
    files.push(rel);
  }
  await film.credit(files[0], `${item.t}, HyperFrames catalog, ${item.l ?? 'Apache-2.0'}`, source);
  const use =
    item.k === 'b'
      ? `It's a whole scene${item.s ? ` of ${item.s} s` : ''}. Read it, change its words, colours and timing to fit the film, then put it on the timeline with timeline (op add, src ${files[0]}).`
      : "It's a piece to paste into a scene of yours, not a scene by itself. Read it and follow the notes in it.";
  return { files, text: `${files.join(', ')} ${files.length > 1 ? 'are' : 'is'} in the film. ${use}${notes}` };
}

/** A Poly Haven model with its textures. */
export async function bringModel(film: Film, id: string): Promise<Brought> {
  type Entry = { url: string; include?: Record<string, { url: string }> };
  const data = await json<{ gltf?: Record<string, { gltf: Entry }> }>(`https://api.polyhaven.com/files/${encodeURIComponent(id)}`);
  const entry = data.gltf?.['1k']?.gltf ?? data.gltf?.['2k']?.gltf;
  if (!entry) {
    throw new Error('This one has no glTF model.');
  }
  const folder = `assets/3d/${slug(id)}`;
  const main = `${folder}/${basename(new URL(entry.url).pathname)}`;
  await download({ url: entry.url }, film.path(main));
  for (const [path, file] of Object.entries(entry.include ?? {})) {
    await download({ url: file.url }, film.path(posix.join(folder, path)));
  }
  await film.credit(main, `${id}, Poly Haven, CC0`, `https://polyhaven.com/a/${id}`);
  return { files: [main], text: `${main} is in the film with its textures.` };
}

/** A model out of the prop house. */
export async function bringProp(film: Film, uid: string, name = ''): Promise<Brought> {
  const prop = await propOf(uid.trim().toLowerCase());
  if (!prop) {
    throw new Error('The prop house has no model with that number. Look for one with find, kind 3d.');
  }
  const rel = film.freeName(`${slug(name) || slug(prop.title).slice(0, 30).replace(/-+$/, '') || 'model'}.glb`);
  await download({ url: prop.url }, film.path(rel));
  await film.credit(rel, propCredit(prop), prop.page);
  return { files: [rel], text: `${rel} is in the film: ${propCredit(prop)}.${prop.free ? '' : ' Its maker has to be named where the film is published: Rout has it in CREDITS.md.'}${prop.moves ? ' It has movements of its own: play them with .play(at).' : ''}` };
}

type HavenFiles = Record<string, Record<string, Record<string, { url: string }>>>;

/** A material to stand things on, or to build walls with: its colour, its relief and how rough it is. */
export async function bringGround(film: Film, id: string, name = ''): Promise<Brought> {
  const [files, list] = await Promise.all([json<HavenFiles>(`https://api.polyhaven.com/files/${encodeURIComponent(id)}`), json<Record<string, { dimensions?: number[] }>>('https://api.polyhaven.com/assets?t=textures', { timeout: 30_000 }).catch(() => null)]);
  const pick = (kind: RegExp, size: string): string | undefined => {
    const sizes = Object.entries(files).find(([key]) => kind.test(key))?.[1];
    return (sizes?.[size] ?? sizes?.['1k'])?.jpg?.url;
  };
  const wanted = { color: pick(/^(diff|col)/i, '2k'), normal: pick(/^nor_gl/i, '2k'), rough: pick(/^rough/i, '1k') };
  if (!wanted.color) {
    throw new Error('This one has no pictures Rout can lay on the ground.');
  }
  const folder = `assets/${slug(name) || slug(id)}`;
  await Promise.all(Object.entries(wanted).map(([part, address]) => address && download({ url: address }, film.path(`${folder}/${part}.jpg`))));
  await film.credit(`${folder}/color.jpg`, `${id}, Poly Haven, CC0`, `https://polyhaven.com/a/${id}`);
  const wide = (list?.[id]?.dimensions?.[0] ?? 2000) / 1000;
  return { files: [`${folder}/color.jpg`], text: `${folder} is in the film. In a studio: ground: '${folder}', tile: ${Math.round(wide * 10) / 10} (that is how many metres one piece of it measures in the world; choose what suits the size of your things).` };
}

/** A place all round, as light and as what is seen behind things. */
export async function bringSky(film: Film, id: string, name = ''): Promise<Brought> {
  const files = await json<HavenFiles>(`https://api.polyhaven.com/files/${encodeURIComponent(id)}`);
  const address = (files.hdri?.['2k'] ?? files.hdri?.['1k'])?.hdr?.url;
  if (!address) {
    throw new Error('This one has no sky Rout can use.');
  }
  const rel = film.freeName(`${slug(name) || slug(id)}.hdr`);
  await download({ url: address }, film.path(rel));
  await film.credit(rel, `${id}, Poly Haven, CC0`, `https://polyhaven.com/a/${id}`);
  return { files: [rel], text: `${rel} is in the film. In a studio: sky: '${rel}' lights things with it and shows it behind them, out of focus; skyTurn turns it, skyShown: 0 keeps only its light.` };
}
