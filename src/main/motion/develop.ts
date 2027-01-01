// Rout's end of the darkroom (darkroom.ts). Before the film engine draws anything, the painted shots and studios of a film
// are developed: each becomes a take in .rout/takes, once for every change, and the engine gets pages that play those takes.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { onBench } from './bench';
import type { Order, Pins, Slip, Take } from './darkroom';
import type { Film } from './films';
import { fontPack, fontStyles } from './fonts';
import { attr, parse, seconds as written } from './markup';
import { locate } from './programs';
import { heardDuring } from './said';

const SHOT = /class\s*=\s*["'][^"']*\bkit-shot\b/;
const STUDIO = /class\s*=\s*["'][^"']*\bkit-stage\b/;
const making = new Map<string, Promise<string>>();

const inShot = (html: string) => parse(html).filter((tag) => (attr(tag, 'class') ?? '').split(/\s+/).includes('kit-shot'));

/** A scene with its takes in place of its painted shots. */
function withTakes(film: Film, html: string, takes: Take[], pins: Pins[], fps: number, length: number): string {
  let out = html;
  for (const [shot, tag] of [...inShot(html).entries()].reverse()) {
    const own = takes.filter((take) => take.shot === shot);
    const name = attr(tag, 'id') ?? `shot-${shot}`;
    const videos = own.map((take) => `<video id="${name}-${take.front ? 'front' : 'take'}" class="kit-take${take.front ? ' front' : ''}" src="${film.rel(take.path)}" muted playsinline data-start="0" data-duration="${written(length)}" data-media-start="0" data-track-index="${70 + shot * 2 + (take.front ? 1 : 0)}"></video>`);
    const labels = pins.find((one) => one.shot === shot);
    const path = labels ? `<div class="kit-pins" hidden data-fps="${fps}" data-spots="${JSON.stringify(labels.spots)}"></div>` : '';
    out = out.slice(0, tag.open) + videos.join('') + path + out.slice(tag.open);
  }
  return out;
}

async function orderOf(film: Film, src: string, html: string, rest: Pick<Order, 'out' | 'ffmpeg' | 'fps' | 'size'>): Promise<Order> {
  const index = await readFile(film.path('index.html'), 'utf8').catch(() => '');
  return { root: film.root, scene: src, width: film.timeline?.width ?? 1920, height: film.timeline?.height ?? 1080, fonts: { css: fontStyles(index + html), pack: fontPack() ?? '' }, ...rest };
}

/**
 * Plays scenes the way they are watched, and jumps through them the way they are drawn. What isn't the same then is a fault:
 * the video wouldn't be what the preview was. In words for the director, or nothing.
 */
export async function rehearsed(film: Film, sources: string[]): Promise<string[]> {
  const slips = await Promise.all(
    sources.slice(0, 24).map(async (src) => {
      const html = await readFile(film.path(src), 'utf8').catch(() => '');
      const order = html && (await orderOf(film, src, html, { out: '', ffmpeg: '', fps: 30, size: 1 }));
      // A scene that doesn't even run is the film engine's to complain about.
      const found = order ? await onBench<Slip[]>('rehearse', { ...order }).catch(() => []) : [];
      return found.slice(0, 4).map(({ name, at, what }) => `${sources.length > 1 ? `${basename(src, '.html')} ` : ''}${name} ${what} (${at} s)`);
    }),
  );
  const all = slips.flat();
  return all.length
    ? [`Rout draws frames in any order, and here the order shows: ${all.slice(0, 6).join('; ')}. Give a movement both its ends with fromTo (immediateRender: false for all but the first one of a thing), let no two movements of the same property overlap, and let nothing depend on callbacks or on where a thing happens to be.`]
    : [];
}

/** The scene's page with its shots developed, or null when it has none. */
async function sceneOf(film: Film, src: string, fps: number, size: number): Promise<string | null> {
  const html = await readFile(film.path(src), 'utf8').catch(() => '');
  if (!SHOT.test(html)) {
    return null;
  }
  const hash = createHash('sha1').update(`3 ${fps} ${size} ${film.timeline?.width}x${film.timeline?.height}\u0000${html}`);
  for (const vendor of ['kit.js', ...(STUDIO.test(html) ? ['stage.js'] : [])]) {
    hash.update(await readFile(film.path(`assets/vendor/${vendor}`), 'utf8').catch(() => ''));
  }
  // The files it names: pictures in the page, and what its script puts into a studio.
  for (const [, picture] of html.matchAll(/["'`(]((?:\.\/)?(?:assets|stock)\/(?!vendor\/)[^"'`()]+\.\w+)["'`)]/gi)) {
    const info = await stat(film.path(decodeURIComponent(picture))).catch(() => null);
    hash.update(`${picture} ${info?.size} ${info?.mtimeMs}`);
  }
  // Pictures that hang on words move when those do.
  if (/\bsaid\s*\(/.test(html) || /\.said\b/.test(html)) {
    const placed = film.timeline?.clips.find((clip) => clip.src === src);
    hash.update(JSON.stringify(placed ? heardDuring(film.spoken, placed.start, placed.duration) : film.spoken));
  }
  const stem = basename(src).replace(/\.\w+$/, '').replace(/[^\w-]+/g, '-');
  const key = `${stem}.${hash.digest('hex').slice(0, 14)}`;
  const page = film.own('takes', key, 'scene.html');
  if (existsSync(page)) {
    return page;
  }
  const known = making.get(page);
  if (known) {
    return known;
  }
  const work = (async () => {
    const ffmpeg = await locate('ffmpeg');
    if (!ffmpeg) {
      throw new Error('FFmpeg is missing.');
    }
    const draft = film.own('takes', `${key}.making`);
    await rm(draft, { recursive: true, force: true });
    const order = await orderOf(film, src, html, { out: draft, ffmpeg, fps, size });
    const { takes, pins, seconds } = await onBench<{ takes: Take[]; pins: Pins[]; seconds: number }>('develop', { ...order });
    const placed = takes.map((take) => ({ ...take, path: film.own('takes', key, basename(take.path)) }));
    await writeFile(join(draft, 'scene.html'), withTakes(film, html, placed, pins, fps, seconds));
    await rm(film.own('takes', key), { recursive: true, force: true });
    await rename(draft, film.own('takes', key));
    void forget(film, stem);
    return page;
  })();
  making.set(page, work);
  return work.finally(() => making.delete(page));
}

/** Of every scene, only the takes of its last few versions are worth their space. */
async function forget(film: Film, stem: string): Promise<void> {
  const folder = film.own('takes');
  const names = (await readdir(folder).catch(() => [])).filter((name) => name.startsWith(`${stem}.`) && !name.endsWith('.making'));
  const dated = await Promise.all(names.map(async (name) => ({ name, at: (await stat(join(folder, name)).catch(() => null))?.mtimeMs ?? 0 })));
  await Promise.all(dated.sort((a, b) => b.at - a.at).slice(3).map(({ name }) => rm(join(folder, name), { recursive: true, force: true })));
}

export interface Drawable {
  /** What to hand to the film engine: a page, or the film's folder. */
  page: string;
  /** The film's own names in place of the takes', in what the engine says. */
  plain: (text: string) => string;
  done: () => Promise<void>;
}

/** The film, or one page of it, as the film engine can draw it. */
export async function developed(film: Film, page: string | null, { fps = 30, size = 1 } = {}): Promise<Drawable> {
  const asIs: Drawable = { page: page ?? film.root, plain: (text) => text, done: async () => undefined };
  const html = await readFile(page ?? film.path('index.html'), 'utf8').catch(() => '');
  const names = new Map<string, string>();
  let out = html;
  for (const src of new Set([...html.matchAll(/data-composition-src\s*=\s*["']([^"']+)["']/gi)].map(([, found]) => found))) {
    const made = await sceneOf(film, src, fps, size).catch(async (error: Error) => {
      if (STUDIO.test(await readFile(film.path(src), 'utf8').catch(() => ''))) {
        throw new Error(`The studio in ${src} can't be drawn: ${error.message.replace(/^(Uncaught )?(\(in promise\) )?(Error: )?/, '')}`);
      }
      // Painted shots the engine can draw by itself, it only takes long.
      console.error(`Could not develop ${src}`, error);
      return null;
    });
    if (made) {
      names.set(film.rel(made), src);
      out = out.replaceAll(`"${src}"`, `"${film.rel(made)}"`).replaceAll(`'${src}'`, `'${film.rel(made)}'`);
    }
  }
  if (!names.size) {
    return asIs;
  }
  const temporary = page !== null;
  // The whole film keeps its page, so the engine finds again what it has already drawn.
  const own = page?.replace(/\.html$/, '.dev.html') ?? film.path(`.alone-film-${fps}-${size}.html`);
  await mkdir(film.own('takes'), { recursive: true });
  await writeFile(own, out);
  return {
    page: own,
    plain: (text) => [...names].reduce((words, [made, src]) => words.replaceAll(made, src), text),
    done: async () => {
      if (temporary) {
        await rm(own, { force: true });
      }
    },
  };
}
