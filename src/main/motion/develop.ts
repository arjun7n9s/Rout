// Rout's end of the darkroom (darkroom.ts). Before the film engine draws anything, the painted shots and studios of a film
// are developed: each becomes a take in .rout/takes, once for every change, and the engine gets pages that play those takes.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { onBench } from './bench';
import type { Order, Pins, Rehearsal, Take } from './darkroom';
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

async function orderOf(film: Film, src: string, html: string, rest: Pick<Order, 'out' | 'ffmpeg' | 'fps' | 'size' | 'pictures' | 'at'>): Promise<Order> {
  const index = await readFile(film.path('index.html'), 'utf8').catch(() => '');
  return { root: film.root, scene: src, width: film.timeline?.width ?? 1920, height: film.timeline?.height ?? 1080, fonts: { css: fontStyles(index + html), pack: fontPack() ?? '' }, ...rest };
}

const percent = (share: number): string => `${Math.round(share * 1000) / 10}%`;

/**
 * How full the studios of a scene are where they are fullest: of the picture's surface, and of a coarse net over it, which thin
 * lines fill too. Nothing at all is a fault, the camera looks past everything. Very little is worth a word.
 */
export function aboutVoid(name: string, studios: Rehearsal['studios']): { fault?: string; small?: string } {
  const fullest = studios.reduce((best, one) => ({ area: Math.max(best.area, one.area), net: Math.max(best.net, one.net) }), { area: 0, net: 0 });
  if (!studios.length || fullest.area >= 0.025 || fullest.net >= 0.06) {
    return {};
  }
  return fullest.area < 0.003 && fullest.net < 0.015
    ? { fault: `Nothing that stands in the studio of ${name} is ever in the picture: the camera looks past it, or there is nothing. studio.see(at, thing, { fill: 0.7 }) finds it. And what is drawn over an empty studio is a slide: lay it on a thing (studio.card('#map'), studio.device('phone', { screen: '#app' })).` }
    : { small: `What stands in the studio of ${name} takes up ${percent(fullest.area)} of the picture where it is fullest. Go near: studio.see(at, thing, { fill: 0.7 }).` };
}

/**
 * Plays scenes the way they are watched, and jumps through them the way they are drawn. What isn't the same then is a fault:
 * the video wouldn't be what the preview was. A studio one sees nothing of is one too. In words for the director, or nothing.
 */
export async function rehearsed(film: Film, sources: string[]): Promise<{ faults: string[]; weigh: string[] }> {
  const studiosOf: Array<ReturnType<typeof aboutVoid>> = [];
  const slips = await Promise.all(
    sources.slice(0, 24).map(async (src) => {
      const html = await readFile(film.path(src), 'utf8').catch(() => '');
      const order = html && (await orderOf(film, src, html, { out: '', ffmpeg: '', fps: 30, size: 1, pictures: 1 }));
      // A scene that doesn't even run is the film engine's to complain about.
      const { slips: found, studios } = (order && (await onBench<Rehearsal>('rehearse', { ...order }).catch(() => null))) || { slips: [], studios: [] };
      studiosOf.push(aboutVoid(basename(src, '.html'), studios));
      return found.slice(0, 4).map(({ name, at, what }) => `${sources.length > 1 ? `${basename(src, '.html')} ` : ''}${name} ${what} (${at} s)`);
    }),
  );
  const all = slips.flat();
  const order = all.length
    ? [`Rout draws frames in any order, and here the order shows: ${all.slice(0, 6).join('; ')}. Give a movement both its ends with fromTo (immediateRender: false for all but the first one of a thing), let no two movements of the same property overlap, and let nothing depend on callbacks or on where a thing happens to be.`]
    : [];
  return { faults: [...studiosOf.flatMap(({ fault }) => fault ?? []), ...order], weigh: studiosOf.flatMap(({ small }) => small ?? []) };
}

/**
 * How finely a scene is drawn ahead. For the finished film every frame is made of forty pictures, and that takes its time. To
 * measure it, small and fewer do. And for somebody who looks at some moments, only those are drawn.
 */
type Grade = Pick<Order, 'fps' | 'size' | 'pictures' | 'at'>;
const FINE = 40;
const ROUGH: Grade = { fps: 15, size: 0.5, pictures: 8 };
const nameOf = ({ fps, size, pictures, at }: Grade): string =>
  at ? `at-${createHash('sha1').update(at.join()).digest('hex').slice(0, 10)}` : pictures === FINE ? `${fps}x${size}` : `rough-${fps}x${size}`;

const stemOf = (src: string): string => basename(src).replace(/\.\w+$/, '').replace(/[^\w-]+/g, '-');

/** A scene as it is now: its name, and a number that changes with everything one could see in its shots. */
async function versionOf(film: Film, src: string, html: string): Promise<string> {
  const hash = createHash('sha1').update(`4 ${film.timeline?.width}x${film.timeline?.height}\u0000${html}`);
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
  return `${stemOf(src)}.${hash.digest('hex').slice(0, 14)}`;
}

/** Its page with shots that were developed in full, when there is one. */
const inFull = (film: Film, version: string): string | null => [`${film.rate}x1`, '30x1', '60x1'].map((one) => film.own('takes', `${version}-${one}`, 'scene.html')).find((one) => existsSync(one)) ?? null;

/**
 * The page of a scene whose studio was developed in full before, for the preview: it plays that, as fine and as smooth as
 * the finished film. null when the scene has changed since, or nobody has written the film yet: then it is drawn live.
 */
export async function developedBefore(film: Film, src: string): Promise<string | null> {
  const html = await readFile(film.path(src), 'utf8').catch(() => '');
  return STUDIO.test(html) ? inFull(film, await versionOf(film, src, html)) : null;
}

/** The scene's page with its shots developed, or null when it has none. */
async function sceneOf(film: Film, src: string, grade: Grade): Promise<string | null> {
  const html = await readFile(film.path(src), 'utf8').catch(() => '');
  if (!SHOT.test(html)) {
    return null;
  }
  const version = await versionOf(film, src, html);
  const key = `${version}-${nameOf(grade)}`;
  const page = film.own('takes', key, 'scene.html');
  if (existsSync(page)) {
    return page;
  }
  // What is there already in full is good enough for a look.
  const full = grade.at || grade.pictures < FINE ? inFull(film, version) : null;
  if (full) {
    return full;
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
    const order = await orderOf(film, src, html, { out: draft, ffmpeg, ...grade });
    const { takes, pins, seconds } = await onBench<{ takes: Take[]; pins: Pins[]; seconds: number }>('develop', { ...order });
    const placed = takes.map((take) => ({ ...take, path: film.own('takes', key, basename(take.path)) }));
    await writeFile(join(draft, 'scene.html'), withTakes(film, html, placed, pins, grade.fps, seconds));
    await rm(film.own('takes', key), { recursive: true, force: true });
    await rename(draft, film.own('takes', key));
    void forget(film);
    return page;
  })();
  making.set(page, work);
  return work.finally(() => making.delete(page));
}

/** How many versions of a scene are worth their space: a take in full is tens of megabytes. */
const WORTH = { full: 2, rough: 1, at: 4 };

/** Clears the takes of older versions, and those of scenes the film doesn't have any more. */
async function forget(film: Film): Promise<void> {
  const folder = film.own('takes');
  const names = (await readdir(folder).catch(() => [])).filter((name) => !name.endsWith('.making'));
  const dated = await Promise.all(names.map(async (name) => ({ name, at: (await stat(join(folder, name)).catch(() => null))?.mtimeMs ?? 0 })));
  const scenes = new Set((film.timeline?.clips ?? []).flatMap((clip) => (clip.src ? [stemOf(clip.src)] : [])));
  const seen = new Map<string, number>();
  const old = dated
    .sort((a, b) => b.at - a.at)
    .filter(({ name, at }) => {
      const [, stem, kind] = /^(.+)\.[0-9a-f]{14}-(rough|at)?/.exec(name) ?? [];
      if (!stem || (!scenes.has(stem) && Date.now() - at > 3_600_000)) {
        return true;
      }
      const group = `${stem} ${kind}`;
      seen.set(group, (seen.get(group) ?? 0) + 1);
      return (seen.get(group) as number) > WORTH[(kind ?? 'full') as keyof typeof WORTH];
    });
  await Promise.all(old.map(({ name }) => rm(join(folder, name), { recursive: true, force: true })));
}

export interface Drawable {
  /** What to hand to the film engine: a page, or the film's folder. */
  page: string;
  /** The film's own names in place of the takes', in what the engine says. */
  plain: (text: string) => string;
  done: () => Promise<void>;
}

export interface Wanted {
  fps?: number;
  size?: number;
  /** Only these moments of the page are looked at. */
  at?: number[];
  /** One moment in so many seconds is enough. */
  every?: number;
  /** It is measured, not looked at. */
  rough?: boolean;
}

/** The film, or one page of it, as the film engine can draw it. */
export async function developed(film: Film, page: string | null, { fps = film.rate, size = 1, at, every, rough }: Wanted = {}): Promise<Drawable> {
  const asIs: Drawable = { page: page ?? film.root, plain: (text) => text, done: async () => undefined };
  const html = await readFile(page ?? film.path('index.html'), 'utf8').catch(() => '');
  const names = new Map<string, string>();
  let out = html;
  const placed = parse(html).flatMap((tag) => (attr(tag, 'data-composition-src') ? [{ src: attr(tag, 'data-composition-src') as string, start: Number(attr(tag, 'data-start')) || 0, seconds: Number(attr(tag, 'data-duration')) || 0 }] : []));
  const gradeOf = (src: string): Grade => {
    if (rough) {
      return ROUGH;
    }
    if (!at && !every) {
      return { fps, size, pictures: FINE };
    }
    const own = placed.filter((one) => one.src === src);
    const moments = own.flatMap(({ start, seconds }) => (at ? at.map((time) => time - start).filter((time) => time > -0.1 && time < seconds + 0.1) : Array.from({ length: Math.max(1, Math.round(seconds / (every as number))) }, (_, i) => (i + 0.5) * (every as number))));
    const wanted = [...new Set(moments.map((time) => Math.round(Math.max(0, time) * 1000) / 1000))].sort((a, b) => a - b);
    return { fps: 30, size, pictures: FINE, at: wanted.length ? wanted : [0] };
  };
  for (const src of new Set(placed.map((one) => one.src))) {
    const made = await sceneOf(film, src, gradeOf(src)).catch(async (error: Error) => {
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
  const own = page?.replace(/\.html$/, '.dev.html') ?? film.path(`.alone-film-${rough ? 'rough' : at || every ? 'look' : `${fps}-${size}`}.html`);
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
