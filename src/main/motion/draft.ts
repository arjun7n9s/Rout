// A storyboard that moves. As soon as the shots stand, the film does too: each lies on the timeline with the scene of the
// technique it names, on its own time, with stand-ins in it. Whoever makes the film changes what is there instead of starting
// with an empty page, and the person watches it become theirs.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BoardShot, FilmClip, Technique } from '../../shared/motion';
import { asScene, fitting, movesOf, techniques } from './craft';
import type { Film } from './films';
import { attr, parse, rootOf } from './markup';
import { heardDuring, type Spoken } from './said';
import { isStudio, madeOf, shortName } from './worlds';

/** What nobody has touched yet carries a mark, in the corner of the picture. */
const MARK = /\s*<div class="kit-draft"[^>]*>[^<]*<\/div>/;
export const isDraft = (html: string): boolean => MARK.test(html);
export const unmarked = (html: string): string => html.replace(new RegExp(MARK, 'g'), '');

const clock = (value: number): string => String(Math.round(value * 100) / 100);
const shared = (a: { from: number; to: number }, b: { start: number; duration: number }): number => Math.max(0, Math.min(a.to, b.start + b.duration) - Math.max(a.from, b.start));

/** The scene of a technique as a stand-in: as long as its shot, marked, and with what is said over it in its script. */
export function standIn(html: string, seconds: number, label: string, heard: Spoken[] = []): string {
  const root = rootOf(parse(html));
  if (!root) {
    return html;
  }
  const length = root.attrs.find(({ name }) => name === 'data-duration');
  const words = heard.slice(0, 40).map(([word, start]) => `${word} ${clock(Math.max(0, start))}`).join(' · ');
  const script = html.slice(root.close).replace(/^(\s*)(window\.__timelines\[)/m, (_, space: string, rest: string) => `${words ? `${space}// The voice in here, with the second each word comes: ${words.replace(/\s+/g, ' ')}\n${space}// kit.said('two words of it') is that second. Hang what happens on them.\n` : ''}${space}${rest}`);
  const marked = `${html.slice(0, root.close).trimEnd()}\n  <div class="kit-draft">${label}</div>\n${script}`;
  return length ? `${marked.slice(0, length.start)}data-duration="${clock(seconds)}"${marked.slice(length.end)}` : marked;
}

const safe = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** A shot nobody knows a movement for yet: what will be seen stands there in words, like on a card pinned to a wall. */
export function inWords(name: string, shot: BoardShot, number: number, { width, height }: { width: number; height: number }): string {
  const seconds = clock(shot.to - shot.from);
  return `<template>
<style>
  #root { position: absolute; inset: 0; overflow: hidden; background: #16181d; color: #f5f3ee; font-family: var(--text, Inter, sans-serif); }
  #${name}-card { position: absolute; left: 9%; right: 9%; top: 24%; font: 600 ${Math.round(Math.min(width, height) * 0.058)}px/1.2 var(--text, Inter, sans-serif); letter-spacing: -.02em; }
  #${name}-card small { display: block; margin-bottom: .8em; font-size: .5em; letter-spacing: 0; color: #9aa1ac; }
</style>
<div id="root" data-composition-id="${name}" data-width="${width}" data-height="${height}" data-duration="${seconds}">
  <div id="${name}-card"><small>Shot ${number}</small>${safe(shot.see)}</div>
  <div class="kit-draft">${number}</div>
</div>
<script>
(() => {
  const tl = gsap.timeline({ paused: true });
  tl.fromTo('#${name}-card', { x: 0 }, { x: -18, duration: ${seconds}, ease: 'none' }, 0);
  window.__timelines['${name}'] = tl;
})();
</script>
</template>
`;
}

/** What to take for a shot: the technique it names, or the nearest one that moves and is made of what the shot is made of. */
async function moveFor(shot: BoardShot, all: Technique[]): Promise<Technique | null> {
  const moving = (one?: Technique): one is Technique => Boolean(one?.moves && !one.style);
  const suits = async (one: Technique): Promise<boolean> => !isStudio(shot.world) || madeOf(await movesOf(one)) === 'studio';
  const named = all.find((one) => one.id === shot.technique);
  if (moving(named) && (await suits(named))) {
    return named;
  }
  for (const { one, fit } of await fitting([shot.see, ...(shot.things ?? []), shot.words ?? ''].join(' '), { count: 14 })) {
    if (fit > 6 && moving(one) && (await suits(one))) {
      return one;
    }
  }
  return moving(named) ? named : null;
}

export interface Laid {
  shot: number;
  name: string;
  from: number;
  to: number;
  /** The technique it was taken from and how long that is by itself, or nothing when only its words stand there. */
  technique?: string;
  made?: number;
}

interface Shown {
  clip: FilmClip;
  html: string;
}

/** What one sees on the timeline, with the page of every scene. */
async function shownIn(film: Film): Promise<Shown[]> {
  const clips = (film.timeline?.clips ?? []).filter(({ kind, hidden }) => kind !== 'audio' && !hidden);
  return Promise.all(clips.map(async (clip) => ({ clip, html: clip.kind === 'scene' && clip.src ? await readFile(film.path(clip.src), 'utf8').catch(() => '') : '' })));
}

async function takeAway(film: Film, drafts: Shown[]): Promise<void> {
  if (drafts.length) {
    await film.edit(drafts.map(({ clip }) => ({ op: 'remove' as const, id: clip.id })), 'agent', 'Took drafts away');
    await Promise.all(drafts.map(({ clip }) => rm(film.path(clip.src as string), { force: true })));
  }
}

/** Lays every shot of the plan on the timeline that nothing has been built for yet. Drafts of an earlier plan make room. */
export async function layOut(film: Film, shots: BoardShot[], voice: Spoken[] = film.spoken): Promise<Laid[]> {
  const shown = await shownIn(film);
  await takeAway(film, shown.filter(({ html }) => isDraft(html)));
  const built = shown.filter(({ html }) => !isDraft(html));
  const open = shots.map((shot, i) => ({ shot, number: i + 1 })).filter(({ shot }) => shot.to - shot.from > 0.2 && built.reduce((sum, { clip }) => sum + shared(shot, clip), 0) < (shot.to - shot.from) * 0.5);
  if (!open.length) {
    return [];
  }
  const all = await techniques();
  const folder = film.path('compositions');
  await mkdir(folder, { recursive: true });
  const taken = new Set((await readdir(folder)).map((file) => file.replace(/\.html$/, '')));
  const size = film.timeline ?? { width: 1920, height: 1080 };
  const laid: Laid[] = [];
  for (const { shot, number } of open) {
    const word = shortName(shot.things?.[0] ?? '');
    const stem = word && word !== 'thing' ? word : `shot-${number}`;
    let name = stem;
    for (let n = 2; taken.has(name); n++) {
      name = `${stem}-${n}`;
    }
    taken.add(name);
    const seconds = shot.to - shot.from;
    const move = await moveFor(shot, all);
    const html = move ? standIn((await asScene(film, move.id, name)).html, seconds, `${number}`, heardDuring(voice, shot.from, seconds)) : inWords(name, shot, number, size);
    await writeFile(join(folder, `${name}.html`), html);
    laid.push({ shot: number, name, from: shot.from, to: shot.to, ...(move ? { technique: move.id, made: move.seconds } : {}) });
  }
  await film.edit(laid.map(({ name, from, to }) => ({ op: 'add' as const, src: `compositions/${name}.html`, start: from, duration: to - from })), 'agent', 'Laid the storyboard out');
  return laid;
}

/** The plan as it lies on the timeline now, for the agent. */
export function aboutDraft(laid: Laid[], plan: BoardShot[]): string {
  if (!laid.length) {
    return '';
  }
  const peak = laid.find(({ shot }) => plan[shot - 1]?.peak);
  const line = ({ shot, name, from, to, technique, made }: Laid): string =>
    `- ${shot} ${name}, ${clock(from)} to ${clock(to)} s: ${technique ? `${technique}${made && made > (to - from) * 1.25 ? ` (made for ${clock(made)} s: bring its moments together)` : ''}` : 'no technique fits, only your words stand there'}`;
  return `It stands in the viewer already, as a draft that moves: every shot is a scene on your times, taken from its technique, with stand-ins in it.\n${laid.map(line).join('\n')}\nThis is the film now, and from here on you change what is there, one scene after the other${peak ? `, ${peak.name} first: it is the peak` : ''}. Read compositions/<name>.html, then scene with name and changes: your things (find, model, what you draw on a device or a card), your words, your colours, the moments of the voice (kit.said). Its camera and its light are right: keep them. One ground and one accent in all of them. What you build new over a draft takes its place, and two shots that are one movement may become one scene. The number in the corner goes when you change a scene. As long as one is there, the film isn't done.`;
}

/** What somebody hears who wants to build a shot that is going to be made by itself. */
export const HELD = 'Not in this turn: every shot of the plan is made in a conversation of its own, as soon as you end this one. What you can do for it now: make the plan better (storyboard, all of it again), get the material that is missing, then end your turn.';

/** The plan as it lies on the timeline, for the one who hands its shots out. */
export function aboutHanding(laid: Laid[], plan: BoardShot[]): string {
  const line = ({ shot, name, from, to, technique }: Laid): string => `- ${shot} ${name}, ${clock(from)} to ${clock(to)} s: ${technique ?? 'no technique fits, only your words stand there'}`;
  return `It stands in the viewer already, as a draft that moves: every shot is a scene on your times, taken from its technique, with stand-ins in it.\n${laid.map(line).join('\n')}\nYou don't make these yourself. As soon as you end this turn, each of them is made in a conversation of its own, by somebody who gets this plan, the draft, the words of the voice, and has nothing else to do; three at a time. First those in which a thing or a place is seen for the first time, and the others take it over from there. So what counts now is the plan, and that everything they need is there:
1. They know nothing but what stands in it. Is every shot a picture somebody can build from your words alone: what it is, what it looks like (stuff, colour, size), what it does on which word, what the next shot takes over from it? Say so in see, and call storyboard again.
2. What comes back has the same name in things, in every shot it is in${laid.some(({ shot }) => plan[shot - 1]?.things?.length) ? '' : ' (so far no shot says what stands in it)'}. That is how they know that it has to look the same.
3. Get what can't be made from simple shapes: things with a name of their own (find kind 3d, then get), photos, footage, paintings. Look at it, and put the name of its file into the shot's pictures. Have the music made, and put the voice on the timeline.
4. Then end your turn with one short sentence. When the shots are there, the film comes back to you, for the joins, the sound and the last look.`;
}

/** Whoever builds something over a draft has no more use for it. */
export async function takePlace(film: Film, src: string): Promise<string[]> {
  const shown = await shownIn(film);
  const own = shown.find(({ clip }) => clip.src === src)?.clip;
  const under = own ? shown.filter(({ clip, html }) => clip.src !== src && isDraft(html) && shared({ from: own.start, to: own.start + own.duration }, clip) >= clip.duration * 0.5) : [];
  await takeAway(film, under);
  return under.map(({ clip }) => clip.id);
}

/** Drafts that lie where somebody is about to put something else. */
export async function draftsUnder(film: Film, start: number, seconds: number): Promise<string> {
  const under = (await shownIn(film)).filter(({ clip, html }) => isDraft(html) && shared({ from: start, to: start + seconds }, clip) >= clip.duration * 0.5);
  return under.length
    ? `\n\nThere is a draft of it in the film already, in a studio, with its camera and its light: ${under.map(({ clip, html }) => `${clip.src} (${clock(clip.start)} to ${clock(clip.start + clip.duration)} s${from(html) ? `, from ${from(html)}` : ''})`).join(', ')}. Read it and change that one: scene with name and changes.`
    : '';
}

/** What somebody hears who writes a scene from nothing where a draft lies: its code, and what to do with it. */
export async function insteadOf(film: Film, src: string, start: number, seconds: number): Promise<string> {
  const drafts = (await shownIn(film)).filter(({ html }) => isDraft(html) && from(html));
  const lies = drafts.find(({ clip }) => clip.src === src) ?? drafts.find(({ clip }) => shared({ from: start, to: start + seconds }, clip) >= clip.duration * 0.5);
  if (!lies) {
    return '';
  }
  const one = (await techniques()).find(({ id }) => id === from(lies.html));
  const name = (lies.clip.src as string).replace(/^.*\/|\.html$/g, '');
  return `Not written: this shot is there already, as the scene ${name}, and it moves. It does ${one ? `${one.id} (${one.title.toLowerCase()})` : 'what its technique does'}, with a camera, a light and a rhythm somebody has worked on. Make it yours: scene with name "${name}" and changes, your things for its stand-ins, your words, your colours, and its moments on the words that are noted in its script. Do the same with the other drafts. Another technique fits better? scene with from. Only if nothing of it fits this shot, send your html again with anew: true.\n\n${unmarked(lies.html).trim()}`;
}

/** The technique a scene was taken from. */
const from = (html: string): string | null => {
  const root = rootOf(parse(html));
  return root && attr(root, 'data-from');
};

/** What stands between the brackets of a call, one piece for each thing it is given. */
function givenTo(code: string, open: number): string[] {
  const pieces = [''];
  let [deep, quote] = [0, ''];
  for (let i = open + 1; i < code.length; i++) {
    const sign = code[i];
    if (quote) {
      quote = sign === quote && code[i - 1] !== '\\' ? '' : quote;
    } else if (/['"`]/.test(sign)) {
      quote = sign;
    } else if (/[([{]/.test(sign)) {
      deep++;
    } else if (/[)\]}]/.test(sign) && deep-- === 0) {
      break;
    } else if (sign === ',' && !deep) {
      pieces.push('');
      continue;
    }
    pieces[pieces.length - 1] += sign;
  }
  return pieces.map((piece) => piece.trim());
}

/** What somebody reads in a scene: the text on its page, names beside things, words made solid or printed. */
function readIn(html: string): Set<string> {
  const page = html.replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, '<i>').split(/<[^>]+>/);
  const script = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(([, code]) => code).join('\n');
  const labels = [...script.matchAll(/\.label\(/g)].flatMap(({ index, 0: call }) => /^(['"`])(.+)\1$/.exec(givenTo(script, index + call.length - 1)[2] ?? '')?.[2] ?? []);
  const named = [...labels, ...[...script.matchAll(/\b(?:words|note|textContent)\s*:\s*(['"`])((?:(?!\1).)+)\1/g)].map(([, , words]) => words)];
  return new Set([...page, ...named].map((words) => words.replace(/&\w+;/g, ' ').replace(/\s+/g, ' ').trim()).filter((words) => (words.match(/\p{L}/gu) ?? []).length > 2));
}

/** Words of the example a scene was taken from that are still in it, and have nothing to do with this film. */
export function foreign(html: string, example: string, known: string): string[] {
  const now = readIn(html);
  const about = known.toLowerCase();
  return [...readIn(example)].filter((words) => now.has(words) && !about.includes(words.toLowerCase()));
}

/** Everything in the film that is still a stand-in: drafts nobody touched, pictures and words of an example. */
export async function standIns(film: Film, plan: BoardShot[]): Promise<string[]> {
  const all = await techniques();
  const known = [...film.spoken.map(([word]) => word), ...plan.flatMap(({ see, words = '', things = [] }) => [see, words, ...things])].join(' ');
  const found = await Promise.all((await shownIn(film)).map(async ({ clip, html }) => {
    if (isDraft(html)) {
      return `${clip.src} is still a draft: nothing of this film is in it yet. Put its own things, words and moments into it (scene with name and changes), or take it off the timeline.`;
    }
    const example = all.find((one) => one.id === from(html) && one.moves && !one.own);
    const words = example ? foreign(html, await movesOf(example), known) : [];
    const pictures = [...new Set([...html.matchAll(/assets\/example-[\w-]+\.\w+/g)].map(([path]) => path))];
    return words.length || pictures.length ? `${clip.src} still shows what belongs to the example${words.length ? `: the words ${words.slice(0, 5).map((one) => `“${one.slice(0, 60)}”`).join(', ')}` : ''}${pictures.length ? `${words.length ? ' and' : ':'} ${pictures.slice(0, 5).join(', ')}` : ''}. Put this film's own in their place.` : '';
  }));
  return found.filter(Boolean);
}

/** Example pictures no page of the film names any more. */
export async function tidyExamples(film: Film): Promise<void> {
  const folder = film.path('assets');
  const given = (await readdir(folder).catch(() => [])).filter((file) => file.startsWith('example-'));
  if (!given.length) {
    return;
  }
  const scenes = (await readdir(film.path('compositions')).catch(() => [])).filter((file) => file.endsWith('.html')).map((file) => film.path(`compositions/${file}`));
  const pages = (await Promise.all([film.path('index.html'), ...scenes].map((path) => readFile(path, 'utf8').catch(() => '')))).join('\n');
  await Promise.all(given.filter((file) => !pages.includes(file) && existsSync(join(folder, file))).map((file) => rm(join(folder, file), { force: true })));
}
