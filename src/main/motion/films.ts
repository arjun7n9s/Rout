// A film is a folder: index.html is the timeline, compositions/ its scenes, assets/ its media. People, agents and Rout
// all change the same files. This keeps an open film up to date, remembers every state it was in, and brings any back.
import { app, shell } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, watch, type FSWatcher } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import type { AssetKind, FilmAsset, FilmClip, FilmState, FilmSummary, FilmTimeline, FilmView, MotionEvent, SoundPlan, TimelineEdit } from '../../shared/motion';
import { applyEdit, attr, kindOfFile, onlyScene, onlySound, parse, readTimeline, remix, rootOf, setText } from './markup';
import type { Treatment } from './footage';
import type { Span } from './mix';
import { download, locate, run, toolsHome } from './programs';
import { rateOf } from './retime';
import { saidScript, type Spoken, spokenIn } from './said';

export const motionResources = (): string => (app.isPackaged ? join(process.resourcesPath, 'motion') : join(app.getAppPath(), 'resources', 'motion'));

const GSAP = { url: 'https://cdn.jsdelivr.net/npm/gsap@3.15.1/dist/gsap.min.js', sha256: '3d1bea374ab1b703cc5c4105358eec63c4465efdc573931dc116e34a0a190c1b' };

/** The animation library films are written with. Its licence is free but its own, so it comes from its makers, once. */
export async function gsap(): Promise<string> {
  const path = join(toolsHome(), 'lib', 'gsap-3.15.1.min.js');
  if (!existsSync(path)) {
    await download(GSAP, path);
  }
  return path;
}

/** What history keeps: the words and code of a film. Media only ever gets added, so it needs no copies. */
const TEXT = /\.(html?|css|m?js|json|md|svg|vtt|srt)$/i;
const LEFT_OUT = new Set(['.rout', '.hyperframes', '.git', 'node_modules', 'renders', 'vendor']);
const MAX_TEXT = 1024 * 1024;
/** Pages Rout writes into a film for a moment, to draw one scene alone. */
const PASSING = /^\.alone-/;

export const filmId = (path: string): string => `m${createHash('sha1').update(resolve(path).toLowerCase()).digest('hex').slice(0, 14)}`;

export function assetKind(path: string): AssetKind {
  const kind = kindOfFile(path);
  return kind === 'video' || kind === 'audio' || kind === 'image' ? kind : /\.(woff2?|ttf|otf)$/i.test(path) ? 'font' : 'other';
}

/** What a film can use out of a folder somebody drops: pictures, footage, sound, fonts, models, notes. */
async function usable(folder: string, depth = 0): Promise<string[]> {
  const found: string[] = [];
  for (const one of (await readdir(folder, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(folder, one.name);
    if (one.isDirectory() && depth < 2 && !one.name.startsWith('.') && !LEFT_OUT.has(one.name)) {
      found.push(...(await usable(path, depth + 1)));
    } else if (one.isFile() && (assetKind(path) !== 'other' || /\.(glb|gltf|txt|md|srt|vtt|pdf)$/i.test(path))) {
      found.push(path);
    }
    if (found.length >= 80) {
      break;
    }
  }
  return found.slice(0, 80);
}

let stamps = 0;
/** A name nobody else gets, not even in the same millisecond. */
export const stamp = (): string => `${Date.now().toString(36)}-${(stamps++).toString(36)}`;

export interface MediaInfo {
  duration: number;
  width: number;
  height: number;
  /** Frames a second. */
  rate: number;
  /** Which numbers it has for a colour. Files often don't say, and then their size tells. */
  matrix: 'bt601' | 'bt709' | 'bt2020';
  sound: boolean;
}

const matrixOf = (said: string, height: number): MediaInfo['matrix'] => (/2020/.test(said) ? 'bt2020' : /709/.test(said) || (height >= 720 && !/170|470|601/.test(said)) ? 'bt709' : 'bt601');

const probes = new Map<string, Promise<MediaInfo | null>>();

/** Length and size of a media file. */
export async function probe(path: string): Promise<MediaInfo | null> {
  const info = await stat(path).catch(() => null);
  const program = await locate('ffprobe');
  if (!info || !program) {
    return null;
  }
  const key = `${path}|${info.mtimeMs}|${info.size}`;
  let answer = probes.get(key);
  if (!answer) {
    answer = run(program, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,duration,avg_frame_rate,color_space', '-of', 'json', path], { timeout: 20_000 })
      .then((ran) => {
        const data = JSON.parse(ran.stdout) as { format?: { duration?: string }; streams?: Array<{ codec_type?: string; width?: number; height?: number; avg_frame_rate?: string; color_space?: string }> };
        const picture = data.streams?.find((stream) => stream.codec_type === 'video');
        const [frames, over] = (picture?.avg_frame_rate ?? '').split('/').map(Number);
        return {
          duration: Number(data.format?.duration) || 0,
          width: picture?.width ?? 0,
          height: picture?.height ?? 0,
          rate: frames && over ? frames / over : 0,
          matrix: matrixOf(picture?.color_space ?? '', picture?.height ?? 0),
          sound: Boolean(data.streams?.some((stream) => stream.codec_type === 'audio')),
        };
      })
      .catch(() => null);
    probes.set(key, answer);
  }
  return answer;
}

interface Moment {
  id: string;
  at: number;
  by: 'you' | 'agent' | 'files';
  label: string;
  files: Record<string, string>;
}

async function writeWhole(target: string, content: string | Buffer): Promise<void> {
  await mkdir(dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, content);
  for (let tries = 1; ; tries++) {
    try {
      await rename(temp, target);
      return;
    } catch (error) {
      // Something is reading it this instant (a preview, a virus scanner).
      if (tries === 20) {
        await rm(temp, { force: true });
        throw error;
      }
      await new Promise((done) => setTimeout(done, 25 * tries));
    }
  }
}

/** The picture that stands for a film in lists. Its address changes with it, or the window would go on showing the old one. */
function posterOf(root: string, id: string): string | null {
  try {
    return `rout-film://${id}/.rout/poster.jpg?v=${Math.round(statSync(join(root, '.rout', 'poster.jpg')).mtimeMs)}`;
  } catch {
    return null;
  }
}

/** How a piece of footage came to be, so that it can be made again a little differently, from what was filmed. */
export interface Recipe {
  src: string;
  from: number;
  to: number;
  how: Partial<Treatment>;
  /** When it runs at other speeds: as they were asked for, and when each second of the source (after from) is shown. */
  speeds?: { points: Array<[number, number]>; keep: boolean; curve: Array<[number, number]> };
}

/** What Rout knows about a sound of the film: the part it plays, and when somebody speaks in it. */
export interface KnownSound {
  role?: SoundPlan['role'];
  /** For an effect: what it is. whoosh, hit, tick, … */
  kind?: string;
  speech?: Span[];
  /** Every word in it, on its own clock. */
  words?: Spoken[];
  /** The size of the file this was true for. */
  bytes?: number;
}

/** The studio for things in three dimensions (src/stage) is built along with Rout. A film carries it with it, like its kit. */
export async function bringStudio(folder: string): Promise<void> {
  const [built, own] = [join(app.getAppPath(), 'out', 'stage', 'stage.js'), join(folder, 'assets', 'vendor', 'stage.js')];
  const [current, here] = await Promise.all([built, own].map((path) => readFile(path, 'utf8').catch(() => null)));
  if (!existsSync(dirname(own))) {
    return;
  }
  if (current !== null && current !== here) {
    await writeWhole(own, current);
  }
  // Two things nearly every film about something new needs: a phone and a laptop, for studio.device().
  await Promise.all(['phone.glb', 'laptop.glb'].map(async (name) => {
    const [from, to] = [join(motionResources(), 'craft', 'stock', name), join(folder, 'assets', 'vendor', name)];
    const [given, there] = await Promise.all([from, to].map((path) => stat(path).catch(() => null)));
    if (given && given.size !== there?.size) {
      await cp(from, to);
    }
  }));
}

export class Film {
  readonly id: string;
  readonly root: string;
  name: string;
  opened = Date.now();
  version = 1;
  timeline: FilmTimeline | null = null;
  problem: string | null = null;
  assets: FilmAsset[] = [];
  view: FilmView = { time: 0, playing: false };
  /** What the person changed by hand since the agent last looked, in words. */
  readonly byHand: string[] = [];
  /** While an agent works, its changes belong to one step of the history. */
  agentWorking = false;
  private watcher: FSWatcher | null = null;
  private settle: NodeJS.Timeout | null = null;
  private moments: Moment[] = [];
  private now = -1;
  private line: Promise<unknown> = Promise.resolve();
  private readonly lengths = new Map<string, number | null>();
  private readonly sounding = new Set<string>();
  /** The footage in each thing on the timeline, a clip or a scene with some in it. */
  private readonly footage = new Map<string, Array<{ rate: number; seconds: number }>>();
  private sounds: Record<string, KnownSound> = {};

  constructor(root: string, private readonly emit: (event: MotionEvent) => void) {
    this.root = resolve(root);
    this.id = filmId(this.root);
    this.name = basename(this.root);
  }

  /** One thing at a time: edits, history and reading never overlap. */
  private queue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.line.then(work, work);
    this.line = next.catch(() => undefined);
    return next;
  }

  path(rel: string): string {
    const full = resolve(this.root, rel || '.');
    if (full.toLowerCase() !== this.root.toLowerCase() && !full.toLowerCase().startsWith(this.root.toLowerCase() + sep)) {
      throw new Error('That path is outside the film.');
    }
    return full;
  }

  rel(path: string): string {
    return relative(this.root, path).split(sep).join('/');
  }

  own(...parts: string[]): string {
    return join(this.root, '.rout', ...parts);
  }

  /** A film has the kit it was made with. If nobody changed it, it gets the current one: the guides speak of that. */
  private async freshKit(): Promise<void> {
    const kept = (await this.readOwn<Record<string, string>>('kit.json')) ?? {};
    const mark = (text: string): string => createHash('sha1').update(text).digest('hex');
    for (const name of ['kit.js', 'kit.css']) {
      const own = this.path(`assets/vendor/${name}`);
      const here = await readFile(own, 'utf8').catch(() => null);
      const current = await readFile(join(motionResources(), 'starter', 'assets', 'vendor', name), 'utf8');
      if (here !== null && here !== current && kept[name] === mark(here)) {
        await writeWhole(own, current);
        kept[name] = mark(current);
      } else if (here === current) {
        kept[name] = mark(current);
      }
    }
    await this.writeOwn('kit.json', kept);
    await bringStudio(this.root);
  }

  async load(): Promise<void> {
    await mkdir(this.own(), { recursive: true });
    await this.freshKit().catch((error) => console.error('Could not look after the kit', error));
    const saved = await this.readOwn<{ name?: string }>('film.json');
    this.name = saved?.name || this.name;
    this.sounds = (await this.readOwn<Record<string, KnownSound>>('sounds.json')) ?? {};
    const log = await this.readOwn<{ moments: Moment[]; now: number }>('history/log.json');
    if (log && Array.isArray(log.moments)) {
      this.moments = log.moments;
      this.now = Math.min(log.now, log.moments.length - 1);
    }
    await this.queue(async () => {
      await this.read();
      await this.record('files', this.moments.length ? 'Changed outside Rout' : 'Opened');
    });
    try {
      this.watcher = watch(this.root, { recursive: true }, (_kind, file) => this.onFile(String(file ?? '')));
      this.watcher.on('error', () => undefined);
    } catch (error) {
      console.error('Could not watch the film', error);
    }
  }

  close(): void {
    this.watcher?.close();
    this.watcher = null;
    if (this.settle) {
      clearTimeout(this.settle);
    }
  }

  async readOwn<T>(name: string): Promise<T | null> {
    try {
      return JSON.parse(await readFile(this.own(name), 'utf8')) as T;
    } catch {
      return null;
    }
  }

  async writeOwn(name: string, data: unknown): Promise<void> {
    await writeWhole(this.own(name), JSON.stringify(data));
  }

  private onFile(file: string): void {
    const first = file.split(/[\\/]/)[0];
    if (LEFT_OUT.has(first) || PASSING.test(first) || /\.(tmp|part)$/i.test(file) || !file) {
      return;
    }
    if (this.settle) {
      clearTimeout(this.settle);
    }
    this.settle = setTimeout(() => {
      this.settle = null;
      void this.queue(async () => {
        await this.read();
        if (!this.agentWorking) {
          await this.record('files', 'Changed outside Rout');
        }
        this.version++;
        this.tell();
      });
    }, 180);
  }

  /** Reads the timeline and the media from disk. */
  private async read(): Promise<void> {
    const index = join(this.root, 'index.html');
    let html: string;
    try {
      html = await readFile(index, 'utf8');
    } catch {
      this.timeline = null;
      this.problem = 'This folder has no index.html yet.';
      this.assets = await this.findAssets();
      return;
    }
    const first = readTimeline(html);
    await Promise.all((first?.clips ?? []).map((clip) => (clip.src ? this.measure(clip.src) : null)));
    this.timeline = readTimeline(html, (src) => this.lengths.get(src) ?? null);
    this.problem = this.timeline ? null : 'index.html has no film in it yet.';
    this.assets = await this.findAssets();
    await this.writeSaid(html).catch((error) => console.error('Could not write down what is said', error));
  }

  /** Every word that is spoken in the film, on the film's clock. */
  get spoken(): Spoken[] {
    return spokenIn(this.timeline, (src) => this.knownSound(src).words);
  }

  /** Scenes can ask when something is said (kit.said). For that the words lie beside the kit, and the film's page loads them. */
  private async writeSaid(html: string): Promise<void> {
    const words = this.spoken;
    const file = this.path('assets/vendor/said.js');
    const here = await readFile(file, 'utf8').catch(() => '');
    if (!words.length && !here) {
      return;
    }
    const script = saidScript(words, this.timeline);
    if (script !== here) {
      await writeWhole(file, script);
    }
    const end = html.search(/<\/head>/i);
    if (end >= 0 && !html.includes('vendor/said.js')) {
      await writeWhole(join(this.root, 'index.html'), `${html.slice(0, end)}<script src="assets/vendor/said.js"></script>\n${html.slice(end)}`);
    }
  }

  /** Frames a second: as many as its footage has, so that nothing in it stutters. */
  get rate(): number {
    const clips = this.timeline?.clips.filter((clip) => clip.src && !clip.hidden) ?? [];
    return rateOf(clips.flatMap((clip) => (this.footage.get(clip.src as string) ?? []).map(({ rate, seconds }) => ({ rate, seconds: Math.min(seconds, clip.duration) }))));
  }

  /** The length of a file on the timeline, so clips without one can be drawn. */
  private async measure(src: string): Promise<void> {
    if (/^(https?:|data:)/i.test(src)) {
      return;
    }
    try {
      const path = this.path(decodeURIComponent(src));
      if (/\.html?$/i.test(src)) {
        const tags = parse(await readFile(path, 'utf8'));
        const root = rootOf(tags);
        const length = Number(root && attr(root, 'data-duration'));
        this.lengths.set(src, length > 0 ? length : null);
        const inside = await Promise.all(
          tags
            .filter((tag) => tag.name === 'video' && attr(tag, 'src'))
            .map(async (tag) => ({ rate: (await probe(this.path(decodeURIComponent(attr(tag, 'src') as string))))?.rate ?? 0, seconds: Number(attr(tag, 'data-duration')) || length || 1 }))
            .map((one) => one.catch(() => ({ rate: 0, seconds: 0 }))),
        );
        this.footage.set(src, inside.filter(({ rate }) => rate > 0));
      } else {
        const info = await probe(path);
        this.lengths.set(src, info && info.duration > 0 ? info.duration : null);
        this.footage.set(src, info?.rate && info.duration > 0.2 && assetKind(path) === 'video' ? [{ rate: info.rate, seconds: Infinity }] : []);
        if (info?.sound) {
          this.sounding.add(src);
        }
      }
    } catch {
      this.lengths.set(src, null);
    }
  }

  private async findAssets(): Promise<FilmAsset[]> {
    const credits = (await this.readOwn<Record<string, { text: string }>>('credits.json')) ?? {};
    const found: Array<FilmAsset & { at: number }> = [];
    const walk = async (folder: string): Promise<void> => {
      for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) {
          if (!LEFT_OUT.has(entry.name)) {
            await walk(path);
          }
        } else if (assetKind(entry.name) !== 'other' && found.length < 2000) {
          const info = await stat(path).catch(() => null);
          const rel = this.rel(path);
          if (info) {
            found.push({ path: rel, kind: assetKind(entry.name), size: info.size, at: info.birthtimeMs, ...(credits[rel] ? { credit: credits[rel].text } : {}) });
          }
        }
      }
    };
    await walk(join(this.root, 'assets'));
    return found.sort((a, b) => b.at - a.at).map(({ at: _at, ...asset }) => asset);
  }

  /** The film's words and code, by path. */
  private async texts(): Promise<Map<string, string>> {
    const files = new Map<string, string>();
    const walk = async (folder: string): Promise<void> => {
      for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) {
          if (!LEFT_OUT.has(entry.name)) {
            await walk(path);
          }
        } else if (TEXT.test(entry.name) && !PASSING.test(entry.name) && files.size < 1500) {
          const info = await stat(path).catch(() => null);
          if (info && info.size <= MAX_TEXT) {
            files.set(this.rel(path), await readFile(path, 'utf8').catch(() => ''));
          }
        }
      }
    };
    await walk(this.root);
    return files;
  }

  /** Does something with one scene as if it were the whole film. */
  async alone<T>(scene: string, work: (page: string, seconds: number) => Promise<T>): Promise<T> {
    const rel = this.rel(this.path(scene));
    const html = await readFile(this.path(rel), 'utf8').catch(() => null);
    if (html === null) {
      throw new Error(`There is no ${rel} in this film.`);
    }
    const own = parse(html).find((tag) => attr(tag, 'data-composition-id') !== null);
    const placed = this.timeline?.clips.find((clip) => clip.src === rel);
    const length = Number(own && attr(own, 'data-duration')) || placed?.duration || 4;
    const page = join(this.root, `.alone-${process.pid}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.html`);
    await writeFile(page, onlyScene(await readFile(join(this.root, 'index.html'), 'utf8'), rel, length));
    try {
      return await work(page, length);
    } finally {
      await rm(page, { force: true });
    }
  }

  /** A name for exactly these words and this code: pictures drawn from them can be kept under it. */
  async fingerprint(): Promise<string> {
    const hash = createHash('sha1');
    for (const [rel, text] of [...(await this.texts())].sort(([a], [b]) => a.localeCompare(b))) {
      hash.update(`${rel}\u0000${text}\u0000`);
    }
    return hash.digest('hex').slice(0, 16);
  }

  /** Remembers the film as it is now, if it isn't what it was. Returns the state's name. */
  private async record(by: Moment['by'], label: string): Promise<string> {
    const files: Record<string, string> = {};
    for (const [rel, text] of await this.texts()) {
      const sha = createHash('sha1').update(text).digest('hex');
      files[rel] = sha;
      const kept = this.own('history', 'objects', sha.slice(0, 2), sha);
      if (!existsSync(kept)) {
        await writeWhole(kept, text);
      }
    }
    const current = this.moments[this.now];
    const same = current && Object.keys(current.files).length === Object.keys(files).length && Object.entries(files).every(([rel, sha]) => current.files[rel] === sha);
    if (same) {
      return current.id;
    }
    this.moments.splice(this.now + 1);
    const id = createHash('sha1').update(`${Date.now()}${JSON.stringify(files)}`).digest('hex').slice(0, 12);
    this.moments.push({ id, at: Date.now(), by, label, files });
    if (this.moments.length > 400) {
      this.moments.splice(0, this.moments.length - 400);
    }
    this.now = this.moments.length - 1;
    await this.writeOwn('history/log.json', { moments: this.moments, now: this.now });
    return id;
  }

  /** The file as it was in a remembered state, or null when the film didn't have it. */
  async past(state: string, rel: string): Promise<string | null> {
    const sha = this.moments.find((moment) => moment.id === state)?.files[rel];
    return sha ? readFile(this.own('history', 'objects', sha.slice(0, 2), sha), 'utf8').catch(() => null) : null;
  }

  private async bring(moment: Moment): Promise<void> {
    const now = await this.texts();
    for (const [rel, sha] of Object.entries(moment.files)) {
      const text = await readFile(this.own('history', 'objects', sha.slice(0, 2), sha), 'utf8');
      if (now.get(rel) !== text) {
        await writeWhole(this.path(rel), text);
      }
    }
    for (const rel of now.keys()) {
      if (!(rel in moment.files)) {
        await rm(this.path(rel), { force: true });
      }
    }
  }

  /** Remember this state under a name: before an agent starts, and when it's done. */
  remember(by: Moment['by'], label: string): Promise<string> {
    return this.queue(() => this.record(by, label));
  }

  step(direction: -1 | 1): Promise<string | null> {
    return this.queue(async () => {
      if (direction < 0) {
        await this.record('files', 'Changed outside Rout');
      }
      const from = this.moments[this.now];
      const target = this.moments[this.now + direction];
      if (!target) {
        return null;
      }
      await this.bring(target);
      this.now += direction;
      await this.writeOwn('history/log.json', { moments: this.moments, now: this.now });
      await this.read();
      this.version++;
      this.tell();
      const label = direction < 0 ? from.label : target.label;
      this.byHand.push(`${direction < 0 ? 'undid' : 'redid'} "${label}"`);
      return label;
    });
  }

  /** Goes back to a remembered state, as a new step: what is undone this way can be redone. */
  restore(state: string, label: string): Promise<boolean> {
    return this.queue(async () => {
      const target = this.moments.find((moment) => moment.id === state);
      if (!target) {
        return false;
      }
      await this.record('files', 'Changed outside Rout');
      await this.bring(target);
      await this.record('you', label);
      await this.read();
      this.version++;
      this.byHand.push(label);
      this.tell();
      return true;
    });
  }

  /** What is known about a sound of the film, as long as its file is the same. */
  knownSound(src: string): KnownSound {
    const rel = decodeURIComponent(src);
    const known = this.sounds[rel];
    try {
      return known && (known.bytes === undefined || known.bytes === statSync(this.path(rel)).size) ? known : {};
    } catch {
      return {};
    }
  }

  async recipe(rel: string): Promise<Recipe | null> {
    return (await this.readOwn<Record<string, Recipe>>('recipes.json'))?.[rel] ?? null;
  }

  async keepRecipe(rel: string, recipe: Recipe): Promise<void> {
    await this.queue(async () => {
      const all = (await this.readOwn<Record<string, Recipe>>('recipes.json')) ?? {};
      // Pieces that are gone don't need one.
      const kept = Object.fromEntries(Object.entries(all).filter(([one]) => existsSync(this.path(one))));
      await this.writeOwn('recipes.json', { ...kept, [rel]: recipe });
    });
  }

  async learnSound(src: string, more: KnownSound): Promise<void> {
    const rel = decodeURIComponent(src);
    const info = await stat(this.path(rel)).catch(() => null);
    this.sounds[rel] = { ...this.knownSound(rel), ...more, ...(info ? { bytes: info.size } : {}) };
    await this.writeOwn('sounds.json', this.sounds);
    if (more.words) {
      await this.queue(() => this.read());
    }
  }

  /** The film's page with nothing but its sound, or with the part of it that `heard` picks. */
  async soundPage<T>(heard: (clip: FilmClip) => boolean, work: (page: string) => Promise<T>): Promise<T> {
    const page = `.alone-sound-${stamp()}.html`;
    await writeFile(this.path(page), onlySound(await readFile(join(this.root, 'index.html'), 'utf8'), heard));
    try {
      return await work(page);
    } finally {
      await rm(this.path(page), { force: true });
    }
  }

  /** Changes the timeline. All of it or nothing. */
  edit(edits: TimelineEdit[], by: 'you' | 'agent', label: string): Promise<void> {
    return this.queue(async () => {
      const index = join(this.root, 'index.html');
      const before = await readFile(index, 'utf8');
      for (const edit of edits) {
        if (edit.op === 'add' || edit.op === 'swap') {
          if (!existsSync(this.path(edit.src))) {
            throw new Error(`There is no ${edit.src} in this film.`);
          }
          await this.measure(edit.src);
        }
      }
      const lengthOf = (src: string): number | null => this.lengths.get(src) ?? null;
      const changed = edits.reduce((html, edit) => applyEdit(html, edit, lengthOf, (src) => this.sounding.has(src)), before);
      const after = remix(changed, lengthOf, (src) => this.knownSound(src).speech ?? []);
      if (after === before) {
        return;
      }
      await writeWhole(index, after);
      await this.read();
      if (by === 'you') {
        await this.record('you', label);
        this.byHand.push(label);
      }
      this.version++;
      this.tell();
    });
  }

  /** A font or a library every scene may use goes into the film's page, once. */
  inHead(markup: string): Promise<void> {
    return this.queue(async () => {
      const index = join(this.root, 'index.html');
      const html = await readFile(index, 'utf8');
      const address = /(?:href|src)="([^"]+)"/.exec(markup)?.[1] ?? markup;
      const end = html.search(/<\/head>/i);
      if (end >= 0 && !html.includes(address)) {
        await writeWhole(index, `${html.slice(0, end)}${markup}\n${html.slice(end)}`);
      }
    });
  }

  /** Changes the words of one element. False when it holds more than words, or a script wrote it. */
  editText(file: string, id: string, text: string): Promise<boolean> {
    return this.queue(async () => {
      const path = this.path(file);
      const next = setText(await readFile(path, 'utf8'), id, text);
      if (next === null) {
        return false;
      }
      await writeWhole(path, next);
      await this.record('you', `Changed the text "${text.slice(0, 40)}"`);
      this.byHand.push(`changed the text of #${id} in ${file} to "${text}"`);
      this.version++;
      this.tell();
      return true;
    });
  }

  async rename(name: string): Promise<void> {
    this.name = name.trim().slice(0, 80) || this.name;
    await this.writeOwn('film.json', { ...(await this.readOwn<object>('film.json')), name: this.name });
    this.tell();
  }

  private crediting: Promise<void> = Promise.resolve();

  /** Where something came from. One after the other: pictures arrive side by side, and each has to stay in the list. */
  credit(rel: string, text: string, url: string): Promise<void> {
    this.crediting = this.crediting
      .then(async () => {
        const credits = (await this.readOwn<Record<string, { text: string; url: string }>>('credits.json')) ?? {};
        credits[rel] = { text, url };
        await this.writeOwn('credits.json', credits);
      })
      .catch((error) => console.error('Could not keep a credit', error));
    return this.crediting;
  }

  /** A name in assets/ that isn't taken. */
  freeName(name: string): string {
    const clean = basename(name).replace(/[^\w.\- ]+/g, '').trim().replace(/\s+/g, '-').slice(-70) || 'file';
    const extension = extname(clean);
    const stem = clean.slice(0, clean.length - extension.length).toLowerCase() || 'file';
    for (let n = 1; ; n++) {
      const rel = `assets/${n === 1 ? stem : `${stem}-${n}`}${extension.toLowerCase()}`;
      if (!existsSync(this.path(rel))) {
        return rel;
      }
    }
  }

  /** Copies files into the film, and what a film can use out of folders. Files that are in it already stay where they are. */
  async bringIn(paths: string[]): Promise<string[]> {
    const placed: string[] = [];
    await mkdir(this.path('assets'), { recursive: true });
    const files = (await Promise.all(paths.map(async (path) => ((await stat(path).catch(() => null))?.isDirectory() && !resolve(path).toLowerCase().startsWith(this.root.toLowerCase()) ? usable(resolve(path)) : [path])))).flat();
    for (const path of files) {
      const full = resolve(path);
      if (full.toLowerCase().startsWith(this.root.toLowerCase() + sep)) {
        placed.push(this.rel(full));
        continue;
      }
      if (!(await stat(full).catch(() => null))?.isFile()) {
        continue;
      }
      const rel = this.freeName(basename(full));
      await cp(full, this.path(rel));
      placed.push(rel);
    }
    return placed;
  }

  summary(): FilmSummary {
    return {
      id: this.id,
      name: this.name,
      path: this.root,
      opened: this.opened,
      duration: this.timeline?.duration ?? 0,
      poster: posterOf(this.root, this.id),
    };
  }

  state(): FilmState {
    return {
      ...this.summary(),
      timeline: this.timeline,
      rate: this.rate,
      problem: this.problem,
      assets: this.assets,
      version: this.version,
      canUndo: this.now > 0,
      canRedo: this.now < this.moments.length - 1,
    };
  }

  tell(): void {
    this.emit({ type: 'film', film: this.state() });
  }

  /** Something other than files changed what the film looks like in lists (a new poster). */
  reveal(rel = ''): void {
    // A test has nobody to show it to.
    if (process.env.ROUT_TEST_AGENT) {
      return;
    }
    if (rel) {
      shell.showItemInFolder(this.path(rel));
    } else {
      void shell.openPath(this.root);
    }
  }
}

/** The films Rout knows, newest first, and the ones that are open. */
export class Films {
  private readonly open = new Map<string, Film>();
  private known: Array<{ path: string; opened: number; name: string; duration: number }> = [];

  constructor(private readonly emit: (event: MotionEvent) => void) {
    try {
      this.known = JSON.parse(readFileSync(this.file(), 'utf8')) as typeof this.known;
    } catch {
      this.known = [];
    }
  }

  private file(): string {
    return join(app.getPath('userData'), 'motion', 'films.json');
  }

  private async save(): Promise<void> {
    await writeWhole(this.file(), JSON.stringify(this.known));
  }

  get(id: string): Film | null {
    return this.open.get(id) ?? null;
  }

  must(id: string): Film {
    const film = this.open.get(id);
    if (!film) {
      throw new Error('That film is not open.');
    }
    return film;
  }

  /** Open films, and those that can be: a folder that's gone isn't listed. */
  rootOf(id: string): string | null {
    return this.open.get(id)?.root ?? this.known.find((film) => filmId(film.path) === id)?.path ?? null;
  }

  list(): FilmSummary[] {
    return this.known
      .filter((film) => existsSync(film.path))
      .sort((a, b) => b.opened - a.opened)
      .map((film) => {
        const id = filmId(film.path);
        const open = this.open.get(id);
        if (open) {
          return open.summary();
        }
        return { id, name: film.name, path: film.path, opened: film.opened, duration: film.duration, poster: posterOf(film.path, id) };
      });
  }

  async openAt(path: string): Promise<Film> {
    const id = filmId(path);
    const already = this.open.get(id);
    if (already) {
      return already;
    }
    if (!(await stat(path).catch(() => null))?.isDirectory()) {
      throw new Error('That folder is gone.');
    }
    const film = new Film(path, (event) => {
      this.emit(event);
      if (event.type === 'film') {
        this.note(film);
      }
    });
    this.open.set(id, film);
    try {
      await film.load();
    } catch (error) {
      this.open.delete(id);
      film.close();
      throw error;
    }
    this.note(film);
    return film;
  }

  private note(film: Film): void {
    const entry = { path: film.root, opened: film.opened, name: film.name, duration: film.timeline?.duration ?? 0 };
    const at = this.known.findIndex((item) => filmId(item.path) === film.id);
    if (at >= 0) {
      this.known[at] = entry;
    } else {
      this.known.push(entry);
    }
    void this.save().catch(() => undefined);
  }

  /** A new film from the starter, in its own folder. */
  async create(options: { name: string; width: number; height: number; parent?: string }): Promise<Film> {
    const parent = options.parent ?? (process.env.ROUT_FILMS || join(app.getPath('videos'), 'Rout'));
    const stem = options.name.replace(/[<>:"/\\|?*[\]{}\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 60) || 'Untitled film';
    let folder = join(parent, stem);
    for (let n = 2; existsSync(folder); n++) {
      folder = join(parent, `${stem} ${n}`);
    }
    await mkdir(folder, { recursive: true });
    const library = await gsap();
    await cp(join(motionResources(), 'starter'), folder, { recursive: true });
    await cp(library, join(folder, 'assets', 'vendor', 'gsap.min.js'));
    await bringStudio(folder);
    await mkdir(join(folder, 'compositions'), { recursive: true });
    const index = join(folder, 'index.html');
    await writeFile(index, applyEdit(await readFile(index, 'utf8'), { op: 'film', width: options.width, height: options.height }));
    await mkdir(join(folder, '.rout'), { recursive: true });
    await writeFile(join(folder, '.rout', 'film.json'), JSON.stringify({ name: options.name.trim().slice(0, 80) || 'Untitled film', made: Date.now() }));
    return this.openAt(folder);
  }

  async forget(id: string): Promise<void> {
    this.open.get(id)?.close();
    this.open.delete(id);
    this.known = this.known.filter((film) => filmId(film.path) !== id);
    await this.save();
    this.emit({ type: 'films', films: this.list() });
  }

  closeAll(): void {
    for (const film of this.open.values()) {
      film.close();
    }
    this.open.clear();
  }
}
