// Drawing films without a browser: bloodmotion (Blood, Apache-2.0) makes the stills an agent looks at, checks a film
// for faults, and writes the finished video. It reads the same pages the preview plays.
import { app, nativeImage } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import { availableParallelism, freemem } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { FilmClip } from '../../shared/motion';
import { developed } from './develop';
import type { Film } from './films';
import { engineFolder, ffmpeg, run, type Ran, type RunOptions } from './programs';

const engineProgram = (): string => join(engineFolder(), 'bloodmotion.exe');
export const engineReady = (): boolean => existsSync(engineProgram());

// Stills come one after the other (each takes all the processor it can get); a long export doesn't hold them up.
let line: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = line.then(work, work);
  line = next.catch(() => undefined);
  return next;
}

/** The engine takes [ ] and { } in a path for a pattern. A film in such a folder is reached through a door without them. */
export async function doorTo(root: string): Promise<string> {
  if (!/[[\]{}]/.test(root)) {
    return root;
  }
  const door = join(app.getPath('userData'), 'motion', 'doors', createHash('sha1').update(root.toLowerCase()).digest('hex').slice(0, 12));
  if (!existsSync(door)) {
    await mkdir(dirname(door), { recursive: true });
    // One that leads nowhere any more is in the way.
    await unlink(door).catch(() => undefined);
    await symlink(root, door, 'junction');
  }
  return door;
}

async function engine(film: Film, args: string[], options: RunOptions = {}): Promise<Ran> {
  if (!engineReady()) {
    throw new Error("Motion's film engine isn't here yet. Get it from the Tools panel.");
  }
  const door = await doorTo(film.root);
  // A film's scripts may read the film, and no other file of this computer.
  return run(engineProgram(), args.map((arg) => arg.replace(film.root, () => door)), { ...options, cwd: door, env: { BM_INSIDE: door, ...options.env } });
}

function answer<T>(ran: Ran): T {
  const text = ran.stdout.trim();
  const at = text.indexOf('{');
  if (at < 0) {
    throw new Error((ran.stderr.trim() || text || `The film engine stopped (${ran.code}).`).split(/\r?\n/).filter(Boolean).slice(0, 4).join(' '));
  }
  const data = JSON.parse(text.slice(at)) as T & { error?: { title?: string; message?: string } };
  if (data.error) {
    throw new Error(data.error.message || data.error.title || 'The film engine could not do that.');
  }
  return data;
}

export interface Still {
  time: number;
  path: string;
  label?: string;
}

export interface Looked {
  stills: Still[];
  sheets: string[];
}

interface SnapshotAnswer {
  outputDir: string;
  frames: Still[];
  contactSheets?: string[];
}

let looks = 0;
const newLook = (film: Film): string => film.own('looks', `${Date.now().toString(36)}-${(looks++).toString(36)}`);

/** Old looks aren't worth their space: the frames go when a few newer ones are there, the sheets a little later. The
 * chat keeps the ones it shows in a folder of its own. A look of the last minutes stays whole however many came after
 * it: an agent asks for six at once, and whoever asked for the first may still be reading it. */
async function tidy(film: Film): Promise<void> {
  const folder = film.own('looks');
  const names = (await readdir(folder).catch(() => [])).filter((name) => name !== 'shown' && !(Date.now() - parseInt(name, 36) < 600_000)).sort();
  await Promise.all(names.slice(0, -40).map((name) => rm(join(folder, name), { recursive: true, force: true })));
  for (const name of names.slice(-40)) {
    const frames = (await readdir(join(folder, name)).catch(() => [])).filter((file) => file.endsWith('.png'));
    await Promise.all(frames.map((file) => rm(join(folder, name, file), { force: true })));
  }
}

/** Pictures of the film: at given moments, or evenly over a stretch of it. */
export function look(film: Film, what: { at?: number[]; range?: [number, number]; count?: number; page?: string }, signal?: AbortSignal): Promise<Looked> {
  return inTurn(async () => {
    const out = newLook(film);
    // Moments spread over the whole film or a part of it are moments too: nothing else is drawn.
    const [from, to] = what.range ?? [0, film.timeline?.duration ?? 0];
    const count = what.count ?? 8;
    const at = what.at?.length ? what.at : !what.page && to > from ? Array.from({ length: count }, (_, i) => from + ((i + 0.5) * (to - from)) / count) : null;
    const drawable = await developed(film, what.page ?? null, at ? { at } : {});
    const args = ['snapshot', drawable.page, '--json', '-o', out];
    if (at) {
      args.push('--at', at.map((time) => String(Math.round(time * 1000) / 1000)).join(','), '--no-end');
    } else {
      if (what.range) {
        args.push('--range', what.range.map((time) => String(Math.round(time * 1000) / 1000)).join(','));
      }
      args.push('--frames', String(what.count ?? 8));
    }
    const data = answer<SnapshotAnswer>(await engine(film, args, { timeout: 180_000, signal }).finally(drawable.done));
    void tidy(film);
    return { stills: data.frames, sheets: data.contactSheets ?? [] };
  });
}

/** A smaller copy of a picture (JPEG), optionally of just a part of it. What an agent gets to see. */
export async function shrink(path: string, target: string, width: number, crop?: [number, number, number, number]): Promise<{ width: number; height: number }> {
  let picture = nativeImage.createFromPath(path);
  if (picture.isEmpty()) {
    picture = nativeImage.createFromBuffer(await readFile(path));
  }
  if (crop) {
    const size = picture.getSize();
    const [x, y, w, h] = crop.map(Math.round);
    const left = Math.min(size.width - 8, Math.max(0, x));
    const top = Math.min(size.height - 8, Math.max(0, y));
    picture = picture.crop({ x: left, y: top, width: Math.max(8, Math.min(w, size.width - left)), height: Math.max(8, Math.min(h, size.height - top)) });
  }
  if (picture.getSize().width > width || crop) {
    picture = picture.resize({ width: Math.min(width, crop ? width : picture.getSize().width), quality: 'best' });
  }
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, picture.toJPEG(84));
  return picture.getSize();
}

export interface Checked {
  errors: string[];
  warnings: string[];
}

interface CheckAnswer {
  errors?: string[];
  warnings?: string[];
  unsupported?: Array<{ kind: string; name: string; where?: string; count?: number; effect?: string }>;
}

/** The same fault in every letter of a word is one fault. */
function gather(lines: string[]): string[] {
  const groups = new Map<string, { code: string; where: string; what: string; times: Set<string>; parts: number }>();
  const plain: string[] = [];
  for (const text of lines) {
    const found = /^(\S+) (.+?) at ([\d., ]+)s: (.*)$/s.exec(text);
    if (!found) {
      plain.push(text);
      continue;
    }
    const [, code, selector, times, what] = found;
    const where = selector.replace(/(\s*>\s*(span|div|i|b|em|strong)(:nth-of-type\(\d+\))?)+$/, '').replace(/:nth-of-type\(1\)/g, '') || selector;
    const key = `${code}|${where}|${what.replace(/[\d.]+/g, '#')}`;
    const group = groups.get(key) ?? { code, where, what, times: new Set<string>(), parts: 0 };
    times.split(',').forEach((time) => group.times.add(time.trim()));
    group.parts++;
    groups.set(key, group);
  }
  const told = [...groups.values()].map(({ code, where, what, times, parts }) => {
    const all = [...times].map(Number).sort((a, b) => a - b);
    const when = all.length > 3 ? `${all[0]}–${all.at(-1)}` : all.join(', ');
    return `${code}: ${where}${parts > 1 ? ` (${parts} parts)` : ''} at ${when} s. ${what}`;
  });
  return [...plain, ...told];
}

/** Everything the engine finds wrong with a film, and files it names that aren't there. Or with one scene, on its page. */
export function check(film: Film, signal?: AbortSignal, scene?: { src: string; page: string }): Promise<Checked> {
  return inTurn(async () => {
    const drawable = await developed(film, scene?.page ?? null, { every: 0.5 });
    const data = JSON.parse(drawable.plain(JSON.stringify(answer<CheckAnswer>(await engine(film, ['check', drawable.page, '--json'], { timeout: 180_000, signal }).finally(drawable.done))))) as CheckAnswer;
    const cannot = (data.unsupported ?? []).filter((item) => item.effect !== 'harmless');
    const scenes = scene ? [{ id: basename(scene.src, '.html'), src: scene.src }] : (film.timeline?.clips ?? []).filter((clip) => clip.kind === 'scene' && clip.src).map((clip) => ({ id: clip.id, src: clip.src as string }));
    const covered = scene ? (data.errors ?? []) : await whileTheyPlay(film, data.errors ?? []);
    const errors = [
      ...(await missingFiles(film, scene ? [scene.src] : ['index.html', ...scenes.map((one) => one.src)])),
      ...(await scenesInOrder(film, scenes)),
      ...gather(covered.filter((line) => !COVERED.test(line))),
      ...cannot.map((item) => `not_drawn: ${item.name}${item.where ? ` in ${item.where}` : ''}. The film engine can't draw this; make it another way.`),
    ];
    const under = gather(covered.filter((line) => COVERED.test(line))).map((line) => `${line} Fine when the next shot lies on top of it; then hide the one before, it costs time to draw.`);
    return { errors, warnings: [...under, ...gather(data.warnings ?? [])] };
  });
}

const COVERED = /^text_occluded /;

/** Leaves out what the engine finds in a scene while that scene isn't playing: nobody sees it then. */
async function whileTheyPlay(film: Film, lines: string[]): Promise<string[]> {
  const scenes = await Promise.all((film.timeline?.clips ?? []).filter((clip) => clip.kind === 'scene' && clip.src).map(async (clip) => ({ clip, html: await readFile(film.path(clip.src as string), 'utf8').catch(() => '') })));
  return lines.flatMap((line) => {
    const [, head, times, what] = /^(\S+ .+?) at ([\d., ]+)s: ([\s\S]*)$/.exec(line) ?? [];
    const id = /#([\w-]+)/.exec(head ?? '')?.[1];
    const home = id && scenes.find(({ html }) => new RegExp(`id\\s*=\\s*["']${id}["']`).test(html))?.clip;
    if (!home) {
      return [line];
    }
    const seen = times.split(',').map(Number).filter((time) => time >= home.start - 0.05 && time <= home.start + home.duration + 0.05);
    return seen.length ? [`${head} at ${seen.join(', ')} s: ${what}`] : [];
  });
}

/** What makes a scene stand still or move someone else's things without a word from the engine. */
async function scenesInOrder(film: Film, scenes: Array<{ id: string; src: string }>): Promise<string[]> {
  const faults: string[] = [];
  for (const { id, src } of scenes) {
    const html = await readFile(film.path(src), 'utf8').catch(() => '');
    if (!html) {
      continue;
    }
    const root = /data-composition-id\s*=\s*["']([^"']+)["']/i.exec(html)?.[1];
    if (root && root !== id) {
      faults.push(`scene_name: ${src} calls itself "${root}" and is on the timeline as "${id}". The place on the timeline, the scene's data-composition-id and its window.__timelines key have to be the same word.`);
    } else if (!html.includes(`__timelines['${id}']`) && !html.includes(`__timelines["${id}"]`) && !html.includes(`__timelines.${id}`)) {
      faults.push(`no_timeline: ${src} never registers window.__timelines['${id}'], so nothing in it moves.`);
    }
    if (/\bkit\.\w+\s*\(/.test(html) && !/window\.kit\(\s*document\s*\)/.test(html)) {
      faults.push(`kit_scope: ${src} uses the kit without its own page. Start its script with const kit = window.kit(document); or its selectors reach into other scenes.`);
    }
  }
  return faults;
}

async function missingFiles(film: Film, pages: string[]): Promise<string[]> {
  const lost = new Map<string, string>();
  for (const page of new Set(pages)) {
    const html = await readFile(film.path(page), 'utf8').catch(() => null);
    if (html === null) {
      lost.set(page, 'index.html');
      continue;
    }
    for (const [, one, two, three] of html.matchAll(/(?:\s(?:src|href|data-composition-src)\s*=\s*["']([^"'#]+)["'])|url\(\s*["']?([^"')]+)["']?\s*\)|\bfrom\s+["'](\.[^"']+)["']/gi)) {
      const src = (one ?? two ?? three ?? '').split(/[?#]/)[0].trim();
      if (!src || /^(data:|blob:|#|\/__rout|about:|javascript:|\$\{)/i.test(src) || /[{}<>]/.test(src)) {
        continue;
      }
      if (/^(https?:)?\/\//i.test(src)) {
        lost.set(src, `${page}, but films can't load from the internet: bring it in with get`);
        continue;
      }
      // Scenes name files from the film's folder, whatever folder they are in themselves.
      const found = [src, join(dirname(page), src)].some((path) => {
        try {
          return existsSync(film.path(decodeURIComponent(path)));
        } catch {
          return false;
        }
      });
      if (!found) {
        lost.set(src, page);
      }
    }
  }
  return [...lost].slice(0, 12).map(([src, page]) => `missing_file: ${src} is named in ${page}${/internet/.test(page) ? '' : ' and is not in the film'}.`);
}

export interface Exported {
  path: string;
  rel: string;
  seconds: number;
  bytes: number;
}

export type Quality = 'draft' | 'standard' | 'high';

/** The whole film, small and quick, to measure it. Only what changed since the last time is drawn. */
export function sketch(film: Film, out: string, signal?: AbortSignal): Promise<string> {
  return inTurn(async () => {
    await mkdir(dirname(out), { recursive: true });
    await rm(out, { force: true });
    const shape = (film.timeline?.width ?? 16) / (film.timeline?.height ?? 9);
    const size = [['landscape', 16 / 9], ['portrait', 9 / 16], ['square', 1]].find(([, ratio]) => Math.abs(shape - (ratio as number)) < 0.01)?.[0];
    const { page } = await developed(film, null, { rough: true });
    const ran = await engine(film, ['render', page, '-o', out, '--quality', 'draft', '--fps', '15', ...(size ? ['--resolution', `${size}-480p`] : [])], { timeout: 600_000, signal });
    if (ran.code !== 0 || !existsSync(out)) {
      throw new Error((ran.stderr.trim() || ran.stdout.trim()).split(/\r?\n/).slice(-3).join(' ').slice(-300) || "The film couldn't be drawn.");
    }
    return out;
  });
}

/** A small moving sample of one page, silent and quick, for the person to choose from. */
export function sample(film: Film, page: string, out: string, signal?: AbortSignal): Promise<void> {
  return inTurn(async () => {
    await mkdir(dirname(out), { recursive: true });
    const shape = (film.timeline?.width ?? 16) / (film.timeline?.height ?? 9);
    const size = [['landscape', 16 / 9], ['portrait', 9 / 16], ['square', 1]].find(([, ratio]) => Math.abs(shape - (ratio as number)) < 0.01)?.[0];
    const drawable = await developed(film, page, { fps: 30 });
    const ran = await engine(film, ['render', drawable.page, '-o', out, '--quality', 'draft', '--no-cache', ...(size ? ['--resolution', `${size}-720p`] : [])], { timeout: 180_000, signal }).finally(drawable.done);
    if (ran.code !== 0 || !existsSync(out)) {
      throw new Error((ran.stderr.trim() || ran.stdout.trim()).split(/\r?\n/).slice(-3).join(' ').slice(-300) || 'The sample could not be drawn.');
    }
  });
}

/** The finished video, with its sound. After a change, only frames that look different are drawn again. */
export async function exportFilm(
  film: Film,
  options: { quality: Quality; name?: string; fps?: number; range?: [number, number]; resolution?: string },
  onProgress: (share: number) => void,
  signal?: AbortSignal,
): Promise<Exported> {
  const stem = (options.name || film.name).replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').trim().slice(0, 60) || 'film';
  await mkdir(film.path('renders'), { recursive: true });
  let rel = `renders/${stem}.mp4`;
  for (let n = 2; existsSync(film.path(rel)); n++) {
    rel = `renders/${stem} ${n}.mp4`;
  }
  const making = `${film.path(rel)}.making.mp4`;
  const fps = options.fps ?? film.rate;
  const { page } = await developed(film, null, { fps, size: /4k|2160/i.test(options.resolution ?? '') ? 2 : 1 });
  const args = ['render', page, '-o', making, '--quality', options.quality, '--progress', '--fps', String(fps)];
  if (options.range) {
    args.push('--start', String(options.range[0]), '--end', String(options.range[1]));
  }
  if (options.resolution) {
    args.push('--resolution', options.resolution);
  }
  // One drawing process can take a gigabyte, and more than eight only stand in each other's way.
  const most = Math.max(2, Math.min(8, availableParallelism() - 2, Math.floor((freemem() * 0.7) / 1.1e9)));
  const draw = (hands: number): Promise<Ran> =>
    engine(film, [...args, '-w', String(hands)], {
      timeout: 60 * 60_000,
      signal,
      onLine: (text) => {
        const share = /(\d+)\s*(?:\/|of)\s*(\d+)/.exec(text);
        const percent = /(\d+(?:\.\d+)?)\s*%/.exec(text);
        if (share && Number(share[2]) > 0) {
          onProgress(Math.min(1, Number(share[1]) / Number(share[2])));
        } else if (percent) {
          onProgress(Math.min(1, Number(percent[1]) / 100));
        }
      },
    });
  try {
    let ran = await draw(most);
    // A heavy film can be too much for that many at once.
    if (ran.code !== 0 && most > 2 && !signal?.aborted && /drawing process|memory/i.test(ran.stderr)) {
      ran = await draw(2);
    }
    const made = await stat(making).catch(() => null);
    if (ran.code !== 0 || !made?.size) {
      throw new Error((ran.stderr.trim() || ran.stdout.trim()).split(/\r?\n/).filter(Boolean).slice(-3).join(' ') || 'The film engine wrote no video.');
    }
    await rename(making, film.path(rel));
    const seconds = options.range ? options.range[1] - options.range[0] : (film.timeline?.duration ?? 0);
    return { path: film.path(rel), rel, seconds, bytes: made.size };
  } finally {
    await rm(making, { force: true }).catch(() => undefined);
  }
}

/** The sound of a film without its picture, exactly as the finished video has it: curves, effects and all. */
export function writeSound(film: Film, out: string, heard: (clip: FilmClip) => boolean = () => true, signal?: AbortSignal): Promise<string> {
  return inTurn(async () => {
    await mkdir(dirname(out), { recursive: true });
    const video = `${out}.mp4`;
    try {
      const ran = await film.soundPage(heard, (page) => engine(film, ['render', page, '-o', video, '--quality', 'draft', '--fps', '10', '--no-cache'], { timeout: 300_000, signal }));
      if (ran.code !== 0 || !existsSync(video)) {
        throw new Error((ran.stderr.trim() || ran.stdout.trim()).split(/\r?\n/).slice(-3).join(' ').slice(-300) || "The film's sound couldn't be written.");
      }
      await ffmpeg(['-i', video, '-vn', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', out], { signal });
      return out;
    } finally {
      await rm(video, { force: true });
    }
  });
}

/** Clips that make sound, in the order they start. */
export function soundClips(film: Film): FilmClip[] {
  return (film.timeline?.clips ?? []).filter((clip) => clip.src && !clip.hidden && clip.volume > 0 && (clip.kind === 'audio' || clip.kind === 'video')).sort((a, b) => a.start - b.start);
}
