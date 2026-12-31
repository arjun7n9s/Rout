// What Rout knows about editing and motion graphics, technique by technique: what each is for, its numbers, and for most of
// them a scene that does it. Looked up by what a viewer should see or feel. What Rout learns from the person's tutorials and
// films is kept next to it, in the same form.
import { app } from 'electron';
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type { Technique } from '../../shared/motion';
import { onBench } from './bench';
import { look } from './engine';
import { bringStudio, Film, gsap, motionResources } from './films';
import { attr, parse } from './markup';

/** The host the previews live at: rout-film://craft/ */
export const CRAFT_HOST = 'craft';
export const GROUPS: Record<string, string> = {
  joins: 'From shot to shot',
  camera: 'Camera',
  type: 'Type',
  cards: 'Names, captions, cards',
  paper: 'Paper and documents',
  data: 'Data and maps',
  studio: 'In three dimensions',
  screens: 'Screens',
  shapes: 'Shapes and marks',
  light: 'Light',
  old: 'Old and printed',
  energy: 'Energy',
  time: 'Time',
  footage: 'Footage',
  showing: 'Making it visible',
  cutting: 'Cutting',
  rhythm: 'Rhythm',
  story: 'Story',
  sound: 'Sound',
  colour: 'Colour',
  frame: 'The frame',
  feeling: 'Feelings',
};

const shipped = (): string => join(motionResources(), 'craft');
const ownFolder = (): string => join(app.getPath('userData'), 'motion', 'craft');
const roomFolder = (): string => join(app.getPath('userData'), 'motion', 'craft-room');

function fields(text: string): Record<string, string> {
  return Object.fromEntries([...text.matchAll(/^([a-z]+): (.+)$/gm)].map(([, name, value]) => [name, value.trim()]));
}

function technique(id: string, title: string, text: string, more: Partial<Technique>): Technique {
  const { group = 'type', also = '', feels = '', use = '', not = '', how = '', sound = '', see = '', with: friends = '' } = fields(text);
  return { id, title, group, also, feels, use, not, how, sound, with: friends.split(/,\s*/).filter(Boolean), see: see.split(/,\s*/).map(Number).filter(Number.isFinite), moves: false, own: false, ...more };
}

async function moving(folder: string, own: boolean): Promise<Technique[]> {
  const names = (await readdir(folder).catch(() => [])).filter((name) => name.endsWith('.html')).sort();
  return Promise.all(
    names.map(async (name) => {
      const path = join(folder, name);
      const code = await readFile(path, 'utf8');
      const head = /<!--([\s\S]*?)-->/.exec(code)?.[1].trim() ?? '';
      return technique(name.slice(0, -5), head.split(/\r?\n/)[0], head, { moves: true, own, seconds: Number(/data-duration="([\d.]+)"/.exec(code)?.[1]) || 3 });
    }),
  );
}

let known: Promise<Technique[]> | null = null;

/** All of it. What the person's films taught Rout comes first and wins over a shipped one with the same name. */
export function techniques(): Promise<Technique[]> {
  known ??= (async () => {
    const ideas = await readFile(join(shipped(), 'ideas.md'), 'utf8').catch(() => '');
    const written = [...ideas.matchAll(/^## ([\w-]+): (.+)\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm)].map(([, id, title, text]) => technique(id, title.trim(), text, {}));
    const [own, given] = await Promise.all([moving(ownFolder(), true), moving(shipped(), false)]);
    const taken = new Set(own.map((one) => one.id));
    const order = Object.keys(GROUPS);
    return [...own, ...given.filter((one) => !taken.has(one.id)), ...written.filter((one) => !taken.has(one.id))].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  })();
  return known;
}

const codeOf = (one: Technique): Promise<string> => readFile(join(one.own ? ownFolder() : shipped(), `${one.id}.html`), 'utf8');

// ---- looking it up ---------------------------------------------------------------------------------------------------

const EMPTY = new Set('a an and are as at be but by can do for from get give has have how i if in into is it its like make me more my not of on one or our should so some something that the their them then there they this to up us use want was we what when where which who will with you your film video scene shot add show put look looks feel feels feeling cool nice good really very just please rout over our we us everything all any also only than too let lets need needs wants like about into onto out off way ways thing things people person every each other another between during after before start end begin'.split(' '));
const WEIGHTS: Array<[keyof Technique, number]> = [['title', 4], ['id', 4], ['also', 3], ['feels', 2.6], ['use', 1.8], ['how', 0.8], ['sound', 0.4]];

/** Words that change more than their ending. */
const SAME: Record<string, string> = { grew: 'grow', grown: 'grow', growth: 'grow', growing: 'grow', fell: 'fall', falling: 'fall', shook: 'shake', shaking: 'shake', wrote: 'write', written: 'write', drew: 'draw', drawn: 'draw', torn: 'tear', tore: 'tear', broke: 'break', broken: 'break', froze: 'freeze', frozen: 'freeze', spoke: 'speak', spoken: 'speak', faster: 'fast', sadness: 'sad', happiness: 'happy', loneliness: 'lonely', angry: 'anger', photos: 'photo', picture: 'photo', pictures: 'photo', image: 'photo', images: 'photo', clip: 'footage', clips: 'footage', color: 'colour', colors: 'colour', grey: 'gray', title: 'title', titles: 'title' };
const words = (text: string): string[] =>
  (text.toLowerCase().match(/[\p{L}\d]+/gu) ?? [])
    .filter((word) => word.length > 1 && !EMPTY.has(word))
    .map((word) => SAME[word] ?? (word.length > 4 ? word.replace(/(ings?|ies|ied|ers?|ed|es|ly|s)$/, '') : word));

/** The techniques that fit what somebody said, best first, with how well they fit. */
export async function fitting(said: string, { count = 6, group }: { count?: number; group?: string } = {}): Promise<Array<{ one: Technique; fit: number }>> {
  const all = await techniques();
  const asked = [...new Set(words(said))];
  const phrases = (said.toLowerCase().match(/[\p{L}\d]+/gu) ?? []).map((word, i, list) => `${word} ${list[i + 1] ?? ''}`.trim());
  if (!asked.length) {
    return [];
  }
  const indexed = all.map((one) => ({ one, parts: WEIGHTS.map(([field, weight]) => ({ weight, words: words(String(one[field])) })) }));
  const rare = new Map(asked.map((word) => [word, Math.log(1 + all.length / (1 + indexed.filter(({ parts }) => parts.some((part) => part.words.includes(word))).length))]));
  return indexed
    .filter(({ one }) => !group || one.group === group)
    .map(({ one, parts }) => {
      let fit = 0;
      for (const word of asked) {
        const best = Math.max(...parts.map((part) => (part.words.includes(word) ? part.weight : 0)));
        fit += best * (rare.get(word) ?? 0);
      }
      const names = one.also.split(/,\s*/).concat(one.title.toLowerCase());
      fit += phrases.some((phrase) => phrase.includes(' ') && names.some((name) => name.includes(phrase))) ? 6 : 0;
      return { one, fit };
    })
    .filter(({ fit }) => fit > 0)
    .sort((a, b) => b.fit - a.fit)
    .slice(0, count);
}

const inShort = (one: Technique): string => `${one.id}${one.moves ? '' : ' (written)'}: ${one.title}. ${one.use ? `For ${one.use.replace(/\.$/, '')}. ` : ''}${one.how}`;

/** A few lines that go along with what the person said, so that nobody has to think of asking. */
export async function hints(said: string, count = 5): Promise<string> {
  const whole = await fitting(said, { count });
  const best = whole[0]?.fit ?? 0;
  const found = new Map(whole.filter(({ fit }) => fit > 7 && fit > best * 0.45).map(({ one }) => [one.id, one]));
  // Somebody who asks for four things gets something for each of them, not five things for the loudest.
  const wishes = said.split(/[.!?;\n]+|,\s+(?=(?:and|then|that|it)\b)/i).filter((part) => part.trim().split(/\s+/).length > 3);
  if (wishes.length > 2) {
    for (const wish of wishes.slice(0, 12)) {
      const [first] = await fitting(wish, { count: 1 });
      if (first && first.fit > 11) {
        found.set(first.one.id, first.one);
      }
    }
  }
  const good = [...found.values()].slice(0, count + 4);
  return good.length ? `From Rout's techniques, these may fit (craft gives you each with its scene):\n${good.map((one) => `- ${one.id}: ${one.title}. ${(one.use || one.feels).replace(/\.$/, '')}`).join('\n')}` : '';
}

/** Everything that is known, by name. For the tool's description. */
export async function everything(): Promise<string> {
  const all = await techniques();
  return Object.entries(GROUPS)
    .map(([group, title]) => [title, all.filter((one) => one.group === group).map((one) => one.id)] as const)
    .filter(([, ids]) => ids.length)
    .map(([title, ids]) => `${title}: ${ids.join(', ')}`)
    .join('. ');
}

function inFull(one: Technique): string {
  const lines: Array<[string, string]> = [['feels', one.feels], ['for', one.use], ['not', one.not], ['how', one.how], ['sound', one.sound], ['goes with', one.with.join(', ')]];
  return [`# ${one.id}: ${one.title}`, ...lines.filter(([, value]) => value).map(([name, value]) => `${name}: ${value}`)].join('\n');
}

export async function answerTo({ ask, names = [], group }: { ask?: string; names?: string[]; group?: string }): Promise<{ text: string; draw: Technique[] }> {
  const all = await techniques();
  if (names.length) {
    const found = names.map((name) => all.find((one) => one.id === name.trim().toLowerCase()) ?? null);
    const parts = await Promise.all(
      found.map(async (one, i) => {
        if (!one) {
          return `There is no ${names[i]}. Look with ask.`;
        }
        if (!one.moves) {
          return inFull(one);
        }
        const code = (await codeOf(one)).replace(/<!--[\s\S]*?-->\s*/, '');
        // Long outlines (a map) are data, not something to read.
        const short = code.replace(/'d', '(M[^']{900,})'/g, (_, path: string) => `'d', '${path.slice(0, 60)}… (${path.length} characters, they come along with scene from: "${one.id}")'`);
        return `${inFull(one)}\nThe scene that does it. Put it into the film with scene (from: "${one.id}", and changes for your words, pictures and times), or take what you need from it. stock/ holds example pictures only.\n${short}`;
      }),
    );
    return { text: parts.join('\n\n'), draw: found.filter((one): one is Technique => Boolean(one?.moves)).slice(0, 4) };
  }
  if (ask) {
    const found = (await fitting(ask, { count: 7, group })).map(({ one }) => one);
    if (!found.length) {
      return { text: `Nothing fits those words. Say it another way: what one sees, or how it should feel. ${await everything()}`, draw: [] };
    }
    return { text: `${found.map((one) => `- ${inShort(one)}`).join('\n')}\nGive name for the whole of one or several, with their scenes.`, draw: found.filter((one) => one.moves).slice(0, 4) };
  }
  if (group) {
    return { text: all.filter((one) => one.group === group).map((one) => `- ${inShort(one)}`).join('\n') || `Groups: ${Object.keys(GROUPS).join(', ')}.`, draw: [] };
  }
  return { text: await everything(), draw: [] };
}

// ---- the room they are drawn in --------------------------------------------------------------------------------------

let ready: Promise<Film> | null = null;

/** A film nobody opens, that has every technique in it: here they are drawn, and from here the previews play. */
export function room(): Promise<Film> {
  ready ??= (async () => {
    const folder = roomFolder();
    await mkdir(join(folder, 'compositions'), { recursive: true });
    await cp(join(motionResources(), 'starter'), folder, { recursive: true });
    await cp(await gsap(), join(folder, 'assets', 'vendor', 'gsap.min.js'));
    await bringStudio(folder);
    await cp(join(shipped(), 'stock'), join(folder, 'stock'), { recursive: true });
    await cp(join(ownFolder(), 'stock'), join(folder, 'stock'), { recursive: true }).catch(() => undefined);
    const all = await techniques();
    await Promise.all(all.filter((one) => one.moves).map(async (one) => writeFile(join(folder, 'compositions', `${one.id}.html`), await codeOf(one))));
    return new Film(folder, () => undefined);
  })();
  ready.catch(() => (ready = null));
  return ready;
}

export const roomRoot = (): string => roomFolder();

/** Moments of techniques as strips under each other, to see what they do. */
export async function drawn(list: Technique[], out: string, signal?: AbortSignal): Promise<string | null> {
  const film = await room();
  const cells: Array<{ src: string; label: string }> = [];
  for (const one of list) {
    const at = (one.see.length ? one.see : [0.1, 0.3, 0.5, 0.7, 0.9].map((share) => share * (one.seconds ?? 3))).slice(0, 5);
    const made = await film.alone(`compositions/${one.id}.html`, (page) => look(film, { at, page }, signal)).catch(() => null);
    if (made) {
      cells.push(...Array.from({ length: 5 }, (_, i) => ({ src: made.stills[Math.min(i, made.stills.length - 1)].path, label: `${one.id} ${made.stills[Math.min(i, made.stills.length - 1)].time.toFixed(2)} s` })));
    }
  }
  if (!cells.length) {
    return null;
  }
  await onBench('sheet', { cells, columns: 5, width: 1500, out });
  return out;
}

// ---- into a film, and out of one -------------------------------------------------------------------------------------

/** A technique as a scene of a film, under the scene's own name, its example pictures beside it. */
export async function asScene(film: Film, id: string, name: string): Promise<{ html: string; examples: string[] }> {
  const one = (await techniques()).find((other) => other.id === id);
  if (!one?.moves) {
    throw new Error(`There is no moving technique called ${id}. Look with craft.`);
  }
  let html = (await codeOf(one)).replace(/<!--[\s\S]*?-->\s*/, '').replaceAll(`data-composition-id="${id}"`, `data-composition-id="${name}"`).replaceAll(`__timelines['${id}']`, `__timelines['${name}']`);
  const examples: string[] = [];
  for (const picture of new Set([...html.matchAll(/stock\/([\w-]+\.\w+)/g)].map(([, file]) => file))) {
    const from = [join(ownFolder(), 'stock', picture), join(shipped(), 'stock', picture)].find((path) => existsSync(path));
    if (from) {
      const rel = `assets/example-${picture}`;
      await mkdir(film.path('assets'), { recursive: true });
      await cp(from, film.path(rel));
      html = html.replaceAll(`stock/${picture}`, rel);
      examples.push(rel);
    }
  }
  return { html, examples };
}

export interface Lesson {
  id: string;
  title: string;
  group: string;
  also: string;
  feels: string;
  use: string;
  not: string;
  how: string;
  sound: string;
  see: number[];
}

/** Keeps a scene as a technique of this person's Rout, with what it is for. Its pictures come along. */
export async function learn(film: Film, src: string, lesson: Lesson): Promise<Technique> {
  let html = (await readFile(film.path(src), 'utf8')).replace(/<!--[\s\S]*?-->\s*/, '');
  const own = parse(html).find((tag) => attr(tag, 'data-composition-id') !== null);
  const was = own && attr(own, 'data-composition-id');
  if (!was) {
    throw new Error(`${src} is not a scene.`);
  }
  html = html.replaceAll(`data-composition-id="${was}"`, `data-composition-id="${lesson.id}"`).replaceAll(`__timelines['${was}']`, `__timelines['${lesson.id}']`).replaceAll(`__timelines["${was}"]`, `__timelines['${lesson.id}']`);
  await mkdir(join(ownFolder(), 'stock'), { recursive: true });
  let size = 0;
  for (const picture of new Set([...html.matchAll(/assets\/(?!vendor\/)[^"')\s]+/g)].map(([found]) => found))) {
    const info = await stat(film.path(decodeURIComponent(picture))).catch(() => null);
    size += info?.size ?? 0;
    if (!info || size > 40e6) {
      throw new Error(info ? 'Its pictures and clips are more than 40 MB together: use smaller ones as examples.' : `${picture} is named in it and isn't in the film.`);
    }
    const name = `${lesson.id}-${basename(decodeURIComponent(picture), extname(picture)).replace(/[^\w-]+/g, '-')}${extname(picture)}`;
    await cp(film.path(decodeURIComponent(picture)), join(ownFolder(), 'stock', name));
    html = html.replaceAll(picture, `stock/${name}`);
  }
  const line = (value: string): string => value.replace(/\s+/g, ' ').replace(/--+>?/g, ' ').trim();
  const head = [line(lesson.title), `group: ${lesson.group in GROUPS ? lesson.group : 'type'}`, ...(['also', 'feels', 'use', 'not', 'how', 'sound'] as const).filter((name) => lesson[name]).map((name) => `${name}: ${line(lesson[name])}`), ...(lesson.see.length ? [`see: ${lesson.see.join(', ')}`] : [])];
  await writeFile(join(ownFolder(), `${lesson.id}.html`), `<!--\n${head.join('\n')}\n-->\n${html}`);
  known = null;
  ready = null;
  const made = (await techniques()).find((one) => one.id === lesson.id);
  if (!made) {
    throw new Error('It could not be kept.');
  }
  return made;
}

export async function unlearn(id: string): Promise<void> {
  if (/^[\w-]+$/.test(id)) {
    await rm(join(ownFolder(), `${id}.html`), { force: true });
    known = null;
    ready = null;
  }
}

/** The picture a technique is shown with before it plays. */
export async function posterOf(id: string): Promise<Buffer | null> {
  const given = join(shipped(), 'posters', `${id}.webp`);
  const own = join(ownFolder(), 'posters', `${id}.jpg`);
  return readFile(existsSync(own) ? own : given).catch(() => null);
}

/** A technique on a page of its own that plays over and over, sized to its window. */
export async function previewPage(id: string): Promise<string | null> {
  const one = (await techniques()).find((other) => other.id === id && other.moves);
  if (!one) {
    return null;
  }
  await room();
  const body = /<template>([\s\S]*)<\/template>/.exec(await codeOf(one))?.[1] ?? '';
  const play = (name: string, seconds: number): void => {
    const stage = document.querySelector<HTMLElement>('#stage') as HTMLElement;
    const fit = (): void => void (stage.style.transform = `scale(${innerWidth / 1920})`);
    addEventListener('resize', fit);
    fit();
    const timeline = (window as unknown as { __timelines: Record<string, { time(at: number): void }> }).__timelines[name];
    const began = performance.now();
    const step = (now: number): void => {
      timeline.time(Math.min(seconds - 0.01, ((now - began) / 1000) % (seconds + 0.5)));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  return `<!doctype html><html><head><meta charset="utf-8"><base href="/"><link rel="stylesheet" href="/assets/vendor/kit.css"><script src="/assets/vendor/gsap.min.js"></script><script src="/assets/vendor/kit.js"></script><script>window.__timelines = {};</script>
<style>:root{--ground:#101114;--ink:#f5f3ee;--accent:#ffd92e;--display:"Archivo Black",sans-serif;--text:"Inter",sans-serif}html,body{margin:0;height:100%;overflow:hidden;background:#000}#stage{position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:0 0;font-family:var(--text)}</style></head>
<body><div id="stage">${body}</div><script>(${play.toString()})(${JSON.stringify(id)}, ${one.seconds ?? 3});</script></body></html>`;
}
