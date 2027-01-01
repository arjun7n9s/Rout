// Everything an agent can do with a film besides writing its files: see it, hear it, check it, study other films, find
// and make material, and talk to the person. Every call shows up in the chat as a step with its pictures.
import { app } from 'electron';
import { existsSync } from 'node:fs';
import { appendFile, copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join } from 'node:path';
import type { BoardShot, MotionOption, SoundMove, SoundPlan, Speeds, TimelineEdit, World } from '../../shared/motion';
import { JOINS, LOOKS, setInWords } from '../../shared/shot';
import type { AgentId } from '../../shared/types';
import { onBench } from './bench';
import { objections, type Plan, shows, tooFew } from './board';
import { capture } from './capture';
import { answerTo, asScene, drawn, everything, fitting, forget, GROUPS, learn, styleOf, stylesFolder, techniques } from './craft';
import { EFFECTS, STYLES, type Score } from './compose';
import { balanced, clarity, HEARD, seats, seatsInWords, stopName, stopped } from './desk';
import { rehearsed } from './develop';
import { check, engineReady, look, sample, shrink, soundClips, type Exported, type Quality } from './engine';
import { assetKind, motionResources, probe, type Film, stamp } from './films';
import { GRADES, liftMoving, treat } from './footage';
import { aboutGaze, aboutJumps, gazes } from './gaze';
import { handOff } from './handoff';
import { remember, respeed } from './hands';
import { alignTo, asLines, beatsOf, earsFor, loudness, mixdown, peaks, PEAKS_PER_SECOND, samples, sensible, transcribe, type Word } from './hear';
import { DOUBTFUL, canJudge, inOrder, judged } from './judge';
import { bringBlock, bringFont, bringGround, bringLibrary, bringModel, bringProp, bringSky, bringUrl, describeFile, FIND_KINDS, meant, search, thumbs, type Brought, type Found, type FindKind } from './library';
import { wordsIn } from './markup';
import { writeFilm } from './master';
import type { Reply, Tool } from './mcp';
import { MOVES, planInWords, ROLES, type Span, THROUGH } from './mix';
import { paint } from './paint';
import { ffmpeg, must } from './programs';
import { afterSlate, ANNOUNCED, takesOn } from './reels';
import { aboutReading, ownWords, readStills, written } from './reader';
import { record, type Take } from './record';
import { build, languageOf, type Painted, portray, scriptFor, shapedInWords, show } from './shapes';
import { keepLook, lookOf, paintingLanes, paintShot, shotInWords, type Again, type ShotOrder } from './shots';
import { makeEffect, makeTrack, playScore } from './sound';
import { blender, hasStone, studio, type PainterId } from './stones';
import { phrasesOf, spanOf, type Spoken, spreadOver } from './said';
import { remarksInWords, strangersView, understood } from './stranger';
import { closeUp, describe, framesAt, judge, jumpsOf, paceOfFilm, paceOfReference, study } from './study';
import { numbered, talk, wordsOf } from './talk';
import { track } from './track';
import { goThrough, rawIn, roughCut } from './rushes';
import { bestIn, RATE, soundInWords, type Pace } from './sift';
import { aboutTake, followed, keepTake, takeOf } from './takes';
import { tellingInWords, tellingOf, tellingSheets } from './telling';
import { aboutDim, aboutEmpty, aboutMurk } from './values';
import { walk, type Step } from './walk';
import { aboutKickers, aboutManners, aboutScript, habitsOf, headlineOf, headlinesSoFar, wornMusic } from './habits';
import { aboutDraft, aboutHanding, draftsUnder, HELD, insteadOf, layOut, standIns, takePlace, tidyExamples, unmarked, type Laid } from './draft';
import { astray, beginnings, drawnSeconds, isStudio, madeOf, planOf, refused, sharesIn, strays, wantedDrawn, WORLDS } from './worlds';

export interface StepEnd {
  title?: string;
  detail?: string;
  images?: string[];
  failed?: boolean;
}

/** The side of the chat a tool sees. */
export interface Stage {
  step: (tool: string, title: string) => (end: StepEnd) => Promise<void>;
  choice: (question: string, options: MotionOption[], film?: boolean) => void;
  board: (plan: Plan) => void;
  movie: (made: Exported) => void;
  seek: (time: number) => void;
  /** Has the shots of a plan made one by one, each in a conversation of its own. False: whoever plans them makes them too. */
  hand?: (laid: Laid[], weak: string[]) => boolean;
  /** Whether a scene, or anything in this stretch of the film, waits for that. */
  held?: (src?: string, start?: number, seconds?: number) => boolean;
  /** What the person asked for lately, and which agent works on it. */
  wish: () => { agent: AgentId; wish: string };
}

const round = (value: number, places = 2): number => Math.round(value * 10 ** places) / 10 ** places;
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const num = (value: unknown): number | undefined => (value === undefined || value === null || value === '' || !Number.isFinite(Number(value)) ? undefined : Number(value));
const pair = (value: unknown): [number, number] | undefined => (Array.isArray(value) && value.length === 2 ? [Number(value[0]) || 0, Number(value[1]) || 0] : undefined);
const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

export const tasteFile = (): string => join(app.getPath('userData'), 'motion', 'taste.md');

const VOICES: Record<string, [string, string]> = {
  narrator: ['am_fenrir+am_michael', 'a man, warm and sure: documentaries'],
  heart: ['af_heart', 'a woman, natural and friendly: the best all-rounder'],
  bella: ['af_bella', 'a woman, lively: ads, tutorials'],
  nicole: ['af_nicole', 'a woman, close to the microphone, nearly whispering'],
  michael: ['am_michael', 'a man, calm: explainers'],
  fenrir: ['am_fenrir', 'a man, deeper'],
  puck: ['am_puck', 'a young man, light'],
  emma: ['bf_emma', 'a British woman'],
  george: ['bm_george', 'a British man, older'],
  fable: ['bm_fable', 'a British man, a storyteller'],
};

/** The film in words. */
export async function outline(film: Film): Promise<string> {
  const { timeline } = film;
  const lines = [`Film "${film.name}" in ${film.root}`];
  if (!timeline) {
    lines.push(film.problem ?? 'There is nothing in it yet.');
  } else {
    lines.push(`${timeline.width}×${timeline.height}, ${timeline.duration} s`);
    const show = async (title: string, kinds: string[]) => {
      const clips = timeline.clips.filter((clip) => kinds.includes(clip.kind)).sort((a, b) => a.start - b.start);
      if (!clips.length) {
        return;
      }
      lines.push(`\n${title}`);
      for (const clip of clips) {
        const words = clip.kind === 'scene' && clip.src ? wordsIn(await readFile(film.path(clip.src), 'utf8').catch(() => ''), 110) : '';
        const extra = [clip.from ? `from ${clip.from} s in` : '', clip.rate !== 1 ? `speed ${clip.rate}` : '', clip.kind === 'audio' || (clip.kind === 'video' && clip.volume) ? `volume ${clip.volume}` : '', clip.mix ? planInWords(clip.mix, clip.start) : '', clip.shot ? setInWords(clip.shot) : '', clip.hidden ? 'hidden' : ''].filter(Boolean).join(', ');
        lines.push(`  ${clip.start.toFixed(2)}–${(clip.start + clip.duration).toFixed(2)}  ${clip.id}  ${clip.src ?? '(in index.html)'}  lane ${clip.lane}${extra ? `  ${extra}` : ''}${words ? `  “${words}”` : ''}`);
      }
    };
    await show('Scenes', ['scene', 'graphic']);
    await show('Pictures and footage on the timeline', ['image', 'video']);
    await show('Sound', ['audio']);
    if (!timeline.clips.length) {
      lines.push('Nothing is on the timeline yet.');
    }
  }
  const shown = film.assets.slice(0, 40);
  if (shown.length) {
    lines.push(`\nMaterial in assets (${film.assets.length}): ${shown.map((asset) => asset.path.replace(/^assets\//, '')).join(', ')}${film.assets.length > shown.length ? ' …' : ''}`);
  }
  return lines.join('\n');
}

/** What the person did and sees, since the agent last heard. */
export function whatTheySee(film: Film): string {
  const lines: string[] = [];
  const { view, timeline } = film;
  const here = timeline?.clips.find((clip) => (clip.kind === 'scene' || clip.kind === 'graphic') && view.time >= clip.start && view.time < clip.start + clip.duration);
  if (timeline?.clips.length) {
    lines.push(`They are at ${round(view.time)} s${here ? `, in "${here.id}"${here.src ? ` (${here.src}, ${round(view.time - here.start)} s into it)` : ''}` : ''}.`);
  }
  if (view.target) {
    const { target } = view;
    lines.push(`They picked this in the picture: ${target.label}${target.text ? ` with the text "${target.text.slice(0, 120)}"` : ''}, selector ${target.selector}${target.file ? ` in ${target.file}` : ''}, at x ${Math.round(target.box.x)}, y ${Math.round(target.box.y)}, ${Math.round(target.box.width)}×${Math.round(target.box.height)}. "This" and "it" mean that.`);
  }
  const changes = film.byHand.splice(0);
  if (changes.length) {
    lines.push(`By hand, since your last turn, they ${changes.slice(-12).join('; ')}. Keep that.`);
  }
  return lines.join('\n');
}

export async function tasteOf(film: Film): Promise<string> {
  const read = (path: string) => readFile(path, 'utf8').then((words) => words.trim()).catch(() => '');
  const [always, here] = await Promise.all([read(tasteFile()), read(film.own('taste.md'))]);
  return [always && `What this person likes, in every film:\n${always}`, here && `For this film:\n${here}`].filter(Boolean).join('\n\n');
}

/** Puts other words in the place of some, each found exactly once: all of them or none. */
function changed(whole: string, changes: unknown, where: string): string {
  let words = whole;
  for (const [i, change] of ((changes ?? []) as Array<{ find: string; with: string }>).entries()) {
    // Files written on Windows end their lines in another way; what matters is the text.
    const find = words.includes(change.find) ? change.find : change.find.replace(/\r?\n/g, words.includes('\r\n') ? '\r\n' : '\n');
    const times = find ? words.split(find).length - 1 : 0;
    if (times !== 1) {
      throw new Error(`Change ${i + 1} ${times ? `fits ${times} places: give more of the text around it` : `isn't in ${where} as it is now`}. Nothing was changed.`);
    }
    words = words.replace(find, () => String(change.with));
  }
  return words;
}

/** Names that differ by a slip of the hand. */
function alike(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 2) {
    return false;
  }
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    row = row.reduce<number[]>((next, up, j) => [...next, j ? Math.min(up + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) : i], []);
  }
  return row[b.length] <= 2;
}

/** Words the way a film keeps them. */
const clocked = (words: Word[]): Spoken[] => words.map(({ text, start, end }) => [text, start, end]);

/** Where somebody speaks, from words with their times: gaps shorter than a breath don't count. */
const spansOf = (list: Array<{ start: number; end: number }>): Span[] =>
  list.reduce<Span[]>((spans, { start, end }) => {
    const last = spans.at(-1);
    if (last && start - last[1] < 0.35) {
      last[1] = Math.max(last[1], end);
      return spans;
    }
    return [...spans, [start, end]];
  }, []);

/** Backdrops that can be taken away exactly, and what in a picture they'd be mixed up with. */
const BACKDROPS: Array<[string, RegExp]> = [
  ['green (#00ff00)', /\b(green|leaf|leaves|plants?|trees?|grass|forest|jungle|frogs?|cactus|lime|olive|emerald|mint)\b/gi],
  ['magenta (#ff00ff)', /\b(magenta|pink|purple|violet|plum|lilac|lavender|fuchsia|mauve|rose)\b/gi],
  ['blue (#0000ff)', /\b(blue|navy|cobalt|azure|denim|jeans|indigo|cyan|turquoise|teal|purple|violet|water)\b/gi],
];

/** Asks for a picture that can be taken apart without a trace: things side by side on one flat colour none of them has. */
function onFlat(prompt: string, sheet: string[]): string {
  const clashes = BACKDROPS.map(([colour, words]) => ({ colour, count: prompt.match(words)?.length ?? 0 }));
  const { colour } = /#00ff00|green[- ]?screen|green background/i.test(prompt) ? clashes[0] : clashes.sort((a, b) => a.count - b.count)[0];
  const columns = sheet.length < 4 ? sheet.length : Math.ceil(sheet.length / 2);
  const order = sheet
    .map((name) => name.replace(/[-_]+/g, ' '))
    .reduce<string[][]>((rows, name, i) => (i % columns ? rows.at(-1)?.push(name) : rows.push([name]), rows), [])
    .map((row, i) => `row ${i + 1}: ${row.join(', ')}`)
    .join('; ');
  return [
    prompt,
    sheet.length > 1
      ? `This is one picture with exactly ${sheet.length} separate things (${order}). Each stands alone in its own cell, whole, as large as the cell allows, with a wide empty gap on every side. Nothing touches, nothing reaches into the next cell, nothing is added. No lines, frames, captions or text between them.`
      : 'It stands alone, whole, with empty space on every side.',
    `Behind everything is one flat, even, pure chroma key ${colour}, the same in every corner: no shadow, glow, floor or gradient on it. The things themselves have none of that colour, and no light of it on them.`,
  ].join('\n\n');
}

export function filmTools(film: Film, stage: Stage): Tool[] {
  const finds = new Map<string, Found>();
  /** The guides it has read. */
  const knows = new Set<string>();
  /** Whether the first lines of a studio scene were handed out. */
  let begun = false;
  /** The headline each scene has that was looked at, and '' for one without. */
  const headlines = new Map<string, string>();
  const shares = async (): Promise<{ line: string; note: string }> => sharesIn(film, (await styleOf(film))?.style?.drawn || undefined);
  let nextFind = 1;
  const shown = (name: string): string => film.own('looks', 'shown', `${stamp()}-${name}.jpg`);
  const cache = film.own('cache');
  /** Where people look in these frames, in words, and as a sheet when somebody wants to see it. */
  const seenBy = async (stills: Array<{ path: string; time: number }>, wanted: boolean, signal?: AbortSignal): Promise<{ words: string; sheets: string[] }> => {
    const seen = await gazes(stills, { wait: wanted }).catch(() => []);
    if (!seen.length) {
      return { words: wanted ? "Rout's eyes aren't here yet (Eyes, in the Tools panel)." : '', sheets: [] };
    }
    const read = stills.length <= 6 ? await readStills(stills, signal).catch(() => []) : [];
    if (!wanted) {
      return { words: aboutGaze(seen, read), sheets: [] };
    }
    const out = shown('eyes');
    await onBench('sheet', { cells: stills.map((still, i) => ({ src: still.path, label: `${round(still.time)} s`, eyes: seen[i].spots.slice(0, 4) })), out });
    return { words: aboutGaze(seen, read), sheets: [out] };
  };

  /** A tool whose call is a step in the chat. */
  const tool = (
    name: string,
    about: string,
    takes: Record<string, unknown>,
    title: (args: Record<string, unknown>) => string,
    run: (args: Record<string, unknown>, signal: AbortSignal) => Promise<Reply & { say?: StepEnd }>,
    more: Pick<Tool, 'needs' | 'looks' | 'outside'> = {},
  ): Tool => ({
    name,
    about,
    takes,
    ...more,
    run: async (args, signal) => {
      const finish = stage.step(name, title(args));
      try {
        const { say, ...reply } = await run(args, signal);
        await finish({ images: reply.images, ...say });
        return reply;
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        await finish({ detail: why, failed: true });
        throw error;
      }
    },
  });

  const asset = (value: unknown): string => {
    const path = text(value).replace(/^\/+/, '');
    const full = film.path(decodeURIComponent(path));
    if (!existsSync(full)) {
      throw new Error(`There is no ${path} in this film.`);
    }
    return full;
  };
  const save = async (data: Uint8Array, name: string): Promise<string> => {
    const rel = film.freeName(name);
    await mkdir(dirname(film.path(rel)), { recursive: true });
    await writeFile(film.path(rel), data);
    return rel;
  };
  const inStudio = async (take: Take, out: string, signal: AbortSignal): Promise<void> => {
    if (!(await studio())) {
      throw new Error('There is no Sound studio on this computer: it comes with some ChatGPT plans, by way of Codex. Leave brief out and Rout makes it itself.');
    }
    await record(take, out, signal);
  };
  const wordTimes = (words: Word[]): string => words.map((word) => `${word.text} ${word.start.toFixed(2)}`).join(' · ');

  async function cut(path: string, name: string, args: Record<string, unknown>, credit?: string): Promise<Reply & { say: StepEnd }> {
    const model = hasStone('cutout');
    const color = text(args.outline);
    const outline = color ? { color: /^white$/i.test(color) ? '#ffffff' : color, width: num(args.outline_width) ?? 1.6 } : null;
    const from = credit ?? film.assets.find((one) => film.path(one.path) === path)?.credit;
    const names = Array.isArray(args.names) ? args.names.map((one) => text(one).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).filter(Boolean) : [];
    if (args.each || names.length > 1) {
      // Several things on one sheet: a file for each.
      const stem = film.freeName(`${name}-1.webp`).replace(/-1\.webp$/, '');
      await mkdir(dirname(film.path(stem)), { recursive: true });
      const made = await onBench<{ each: Array<{ path: string; width: number; height: number }> }>('cutout', { src: path, each: `${film.path(stem).replace(/\\/g, '/')}-#.webp`, count: names.length, outline, model });
      const files = made.each.map((one, i) => ({ ...one, rel: `${stem}-${i + 1}.webp` }));
      const named = names.length === files.length;
      if (named) {
        for (const [i, file] of files.entries()) {
          const rel = film.freeName(`${names[i]}.webp`);
          await rename(film.path(file.rel), film.path(rel));
          file.rel = rel;
        }
      }
      if (from) {
        for (const file of files) {
          await film.credit(file.rel, from, '');
        }
      }
      const preview = shown('cutouts');
      await onBench('sheet', { cells: files.map((file) => ({ src: film.path(file.rel), label: `${file.rel.replace('assets/', '')} · ${file.width}×${file.height}`, checker: true })), columns: Math.min(4, files.length), width: 1400, ratio: 0.9, out: preview });
      const odd = names.length && !named ? ` You asked for ${names.length}: see which are missing or stuck together before you use them.` : '';
      return { text: `${plural(files.length, 'thing')}, transparent, trimmed, in reading order: ${files.map((file) => `${file.rel} (${file.width}×${file.height})`).join(', ')}.${odd} Look at their edges.`, images: [preview], say: { title: `Cut out ${plural(files.length, 'thing')}` } };
    }
    const rel = film.freeName(`${name}.webp`);
    const preview = shown('cutout');
    const made = await onBench<{ width: number; height: number; share: number }>('cutout', { src: path, out: film.path(rel), preview, outline, model });
    if (from) {
      await film.credit(rel, from, '');
    }
    return { text: `${rel} is ready: ${made.width}×${made.height}, transparent, trimmed to the subject. Look at its edges in the picture before you rely on it.`, images: [preview], say: { title: 'Cut out the subject' } };
  }

  return [
    tool(
      'film',
      'What is in the film right now, what the person is looking at, and what they changed since you last looked. Call it at the start of every turn. name gives the film a name (two to five words, like a title): do that once, as soon as you know what it is about.',
      { name: { type: 'string' } },
      () => 'Reading the film',
      async (args) => {
        if (text(args.name)) {
          await film.rename(text(args.name));
        }
        const see = whatTheySee(film);
        const style = await styleOf(film);
        const manner = style ? `Cut in the style ${style.title} (${style.id}): craft with its name has all of it.` : '';
        return { text: [await outline(film), manner, see].filter(Boolean).join('\n\n'), say: { title: 'Read the film' } };
      },
      { looks: true },
    ),

    tool(
      'look',
      'Shows you the film as it will be: real frames, drawn in a second or two. Without arguments: a sheet of every scene, the frames around every cut, and how it reads on a phone. at: single moments (one or two come large). from, to, count: a strip of frames in a row, to judge movement, with the sound under it. area zooms into a part. scene shows one scene by itself, also one that isn\'t on the timeline yet: that is how you try directions before you choose. file shows a picture or video from the film\'s assets instead; words with it reads what is written there and says exactly where, for the camera, the pointer and kit.lift. Look after every change you make, and look at moments in the middle of moves, not only at finished poses. With single moments it says where people look first, from a model that learned it from real eyes: that is how you know whether a frame says what you mean.',
      {
        at: { type: 'array', items: { type: 'number' }, maxItems: 16, description: 'Moments in seconds of the film' },
        from: { type: 'number' },
        to: { type: 'number' },
        count: { type: 'integer', minimum: 2, maximum: 24, description: 'Frames in the strip, 10 if not given' },
        area: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4, description: 'x, y, width, height in film pixels. With at' },
        scene: { type: 'string', description: 'A scene\'s file, like compositions/map.html. Times are the scene\'s own then' },
        file: { type: 'string', description: 'A picture or video in the film, like assets/plane.webp' },
        words: { type: 'string', description: 'With file: the words you want the place of, like "New folder", or "all" for everything written on it. Of a video, the frame at from' },
        eyes: { type: 'boolean', description: 'With at or scene: also a sheet that shows where people look first, second and third in each frame, as rings with numbers. Use it when something doesn\'t come out, and after you mended it' },
      },
      (args) => (args.file ? `${args.words ? 'Reading' : 'Looking at'} ${basename(text(args.file))}` : args.scene ? `Looking at ${basename(text(args.scene), '.html')} by itself` : Array.isArray(args.at) ? `Looking at ${args.at.map((time) => `${round(Number(time))} s`).slice(0, 4).join(', ')}${args.at.length > 4 ? ' …' : ''}` : args.from !== undefined ? `Watching ${round(Number(args.from))}–${round(Number(args.to))} s` : 'Looking through the film'),
      async (args, signal) => {
        const say = (title: string): StepEnd => ({ title });
        if (args.file && text(args.words)) {
          const path = asset(args.file);
          const info = await probe(path);
          const moves = Boolean(info?.width && info.duration > 0.2 && /\.(mp4|mov|webm|mkv|m4v)$/i.test(path));
          const [still] = moves ? await framesAt(path, [Math.min((info?.duration ?? 0) - 0.05, Math.max(0, num(args.from) ?? (info?.duration ?? 0) / 2))], film.own('cache', 'frames'), 3840, signal) : [path];
          const wanted = /^(all|everything|\*)$/i.test(text(args.words)) ? '' : text(args.words);
          const found = await written(still, wanted, cache, signal);
          if (!found) {
            throw new Error('Windows has no reader for pictures here. Look at the picture and measure.');
          }
          const out = shown('read');
          await onBench('sheet', { cells: [{ src: still, label: info?.width ? `${info.width}×${info.height}` : '', checker: true, boxes: wanted ? found.map(({ part }) => part) : [] }], width: 1200, ratio: info?.width ? Math.min(2.4, Math.max(0.6, info.width / info.height)) : 16 / 9, out });
          const lines = found.slice(0, 90).map((one) => `“${one.text}” [${one.part.join(', ')}]`);
          return {
            text: lines.length ? `On ${film.rel(path)}, each with its part of the picture in percent (x, y, width, height), as cam.at(picture, at, { part }), kit.lift and mouse.over take it:\n${lines.join('\n')}` : wanted ? `“${wanted}” isn't written on it, or can't be made out. words "all" gives everything there is.` : 'Nothing is written on it.',
            images: [out],
            say: { title: wanted ? `Looked for “${wanted.slice(0, 40)}” on ${basename(path)}` : `Read ${basename(path)}`, detail: wanted ? (found.length ? `found ${found.length === 1 ? 'it' : `${found.length} times`}` : 'not there') : plural(found.length, 'line') },
          };
        }
        if (args.file) {
          const path = asset(args.file);
          const info = await probe(path);
          const out = shown('file');
          if (info && info.duration > 0.2 && info.width && !/\.(png|jpe?g|webp|gif|svg|avif)$/i.test(path)) {
            const count = Math.min(16, Math.max(4, num(args.count) ?? 9));
            const [from, to] = [num(args.from) ?? 0, Math.min(info.duration, num(args.to) ?? info.duration)];
            const times = Array.from({ length: count }, (_, i) => from + ((i + 0.5) * (to - from)) / count);
            const frames = await framesAt(path, times, film.own('cache', 'frames'), 640, signal);
            await onBench('sheet', { cells: frames.map((src, i) => ({ src, label: `${times[i].toFixed(2)} s` })), ratio: info.width / info.height, out });
          } else if (/\.svg$/i.test(path)) {
            await onBench('sheet', { cells: [{ src: path, label: basename(path), checker: true }], width: 900, out });
          } else {
            await onBench('sheet', { cells: [{ src: path, label: info ? `${info.width}×${info.height}` : '', checker: true }], width: 1200, ratio: info?.width ? Math.min(2.4, Math.max(0.6, info.width / info.height)) : 16 / 9, out });
          }
          const take = await takeOf(film, film.rel(path));
          return { text: take ? aboutTake(take) : await describeFile(film, film.rel(path)), images: [out], say: say(`Looked at ${basename(path)}`) };
        }
        if (args.scene) {
          const wanted = text(args.scene);
          return film.alone(/\.html?$/i.test(wanted) ? wanted : `compositions/${wanted}.html`, async (page, seconds) => {
            const at = Array.isArray(args.at) && args.at.length ? args.at.map((time) => Math.min(Math.max(0, Number(time) || 0), seconds - 0.02)).slice(0, 16) : null;
            const range: [number, number] = [Math.max(0, num(args.from) ?? 0), Math.min(seconds, num(args.to) ?? seconds)];
            const made = await look(film, at ? { at, page } : { range, count: Math.min(24, Math.max(2, num(args.count) ?? 9)), page }, signal);
            const name = basename(wanted, '.html');
            let images = made.sheets;
            if (made.stills.length <= 2) {
              images = made.stills.map(() => shown('still'));
              await Promise.all(made.stills.map((still, i) => shrink(still.path, images[i], made.stills.length === 1 ? 1280 : 960)));
            }
            const eyes = await seenBy(made.stills, Boolean(args.eyes), signal);
            return { text: [`"${name}" by itself, ${seconds} s long, at ${made.stills.map((still) => `${round(still.time)} s`).join(', ')}. ${aboutMurk(made.stills)}`.trim(), eyes.words].filter(Boolean).join('\n'), images: [...images, ...eyes.sheets], say: say(`Looked at ${name} by itself`) };
          });
        }
        if (!film.timeline?.clips.length) {
          throw new Error('There is nothing on the timeline to look at yet. A scene can be looked at by itself: scene.');
        }
        const length = film.timeline.duration;
        if (Array.isArray(args.at) && args.at.length) {
          const at = args.at.map((time) => Math.min(Math.max(0, Number(time) || 0), Math.max(0, length - 0.02))).slice(0, 16);
          const made = await look(film, { at }, signal);
          const area = Array.isArray(args.area) && args.area.length === 4 ? (args.area.map(Number) as [number, number, number, number]) : undefined;
          let images = made.sheets;
          if (at.length <= 2 || area) {
            images = [];
            for (const still of made.stills.slice(0, 4)) {
              const out = shown('still');
              await shrink(still.path, out, area ? 1100 : at.length === 1 ? 1280 : 960, area);
              images.push(out);
            }
          }
          stage.seek(at[0]);
          const eyes = await seenBy(made.stills, Boolean(args.eyes), signal);
          return { text: [`Frames at ${made.stills.map((still) => `${round(still.time)} s`).join(', ')}. ${aboutMurk(made.stills)}`.trim(), eyes.words].filter(Boolean).join('\n'), images: [...images, ...eyes.sheets], say: say(`Looked at ${at.map((time) => `${round(time)} s`).slice(0, 4).join(', ')}${at.length > 4 ? ' …' : ''}`) };
        }
        if (args.from !== undefined || args.to !== undefined) {
          const from = Math.max(0, num(args.from) ?? 0);
          const to = Math.min(length, num(args.to) ?? length);
          if (to - from < 0.03) {
            throw new Error(`The film is ${length} s long: from has to be before to, inside it.`);
          }
          const count = Math.min(24, Math.max(2, num(args.count) ?? 10));
          const made = await look(film, { range: [from, to], count }, signal);
          const images: string[] = [];
          const mix = soundClips(film).some((clip) => clip.start < to && clip.start + clip.duration > from) ? await mixdown(film, join(cache, 'mix.wav'), signal).catch(() => null) : null;
          // Up to a dozen frames in a row over the sound; more would be too small to see.
          for (let n = 0; n < made.stills.length; n += 12) {
            const row = made.stills.slice(n, n + 12);
            const out = shown(`strip${n}`);
            const [start, end] = [row[0].time, (row.at(-1) as (typeof row)[number]).time + (to - from) / count];
            await onBench('strip', { frames: row.map((still) => ({ src: still.path, time: still.time })), from: start, to: end, peaks: mix ? await peaks(mix, cache) : [], perSecond: PEAKS_PER_SECOND, cuts: film.timeline.clips.filter((clip) => clip.kind === 'scene' && clip.start > 0).map((clip) => clip.start), out });
            images.push(out);
          }
          stage.seek(from);
          return { text: `${made.stills.length} frames from ${round(from)} to ${round(to)} s, left to right. Yellow lines are scene changes${mix ? ', green is the sound' : ''}. ${aboutMurk(made.stills)}`.trim(), images, say: say(`Watched ${round(from)}–${round(to)} s`) };
        }
        const made = await look(film, { review: true }, signal);
        const images = made.sheets;
        return { text: `First every scene just after its start and in its middle, then the frames around the cuts, then how it reads on a phone.${made.notes.length ? ` ${made.notes.join(' ')}` : ''} ${aboutMurk(made.stills)} Judge it like a strict editor: is every frame worth stopping on?`.replaceAll('  ', ' '), images, say: say('Looked through the film') };
      },
      { looks: true },
    ),

    tool(
      'scene',
      'Writes a scene and shows it to you in one go: the file, its place on the timeline, pictures of it and what is wrong with it. html is the whole file, as guide format describes it. To change a scene that is there, give changes instead: a piece of its text and what it becomes, each piece found exactly once, all of them or none. says puts it into the film where these words are spoken, as long as they last: the surest way in a film with a voice. start and duration do it by numbers; without any of them it stays where it is, or off the timeline. A scene can be as long as you like here, so never cut one into pieces or push it through a terminal.',
      {
        name: { type: 'string', description: 'One word. The scene is compositions/<name>.html, and its data-composition-id is the same word' },
        html: { type: 'string' },
        from: { type: 'string', description: 'Start from one of Rout\'s techniques instead of html: its name in craft, like whip-pan. Give your words, pictures and times as changes in the same call. Or a recording of an app, like assets/figma.mp4: a scene whose camera and pointer follow what was done in it' },
        changes: { type: 'array', maxItems: 60, items: { type: 'object', properties: { find: { type: 'string' }, with: { type: 'string' } }, required: ['find', 'with'] } },
        anew: { type: 'boolean', description: 'With html, where a draft lies: its idea doesn\'t fit this shot at all, and this takes its place' },
        says: { type: 'string', description: 'What is spoken over it, or how that begins and ends: "when you put them on … the cabin is gone"' },
        start: { type: 'number' },
        duration: { type: 'number' },
        at: { type: 'array', items: { type: 'number' }, maxItems: 12, description: 'Moments you want to see, in the scene\'s own seconds. Six across it if not given' },
      },
      (args) => `${text(args.html) || text(args.from) ? 'Building' : 'Changing'} the scene ${basename(text(args.name), '.html')}`,
      async (args, signal) => {
        const name = basename(text(args.name), '.html');
        if (!/^[a-z][\w-]*$/i.test(name)) {
          throw new Error('A scene is called by one word, like "deep".');
        }
        const src = `compositions/${name}.html`;
        let html = typeof args.html === 'string' ? args.html : '';
        let examples: string[] = [];
        if (!html.trim()) {
          if (text(args.from)) {
            const take = await takeOf(film, text(args.from));
            if (take) {
              html = followed(take, name, film.timeline ?? { width: 1920, height: 1080 });
            } else {
              ({ html, examples } = await asScene(film, text(args.from).toLowerCase(), name));
            }
          } else {
            html = await readFile(film.path(src), 'utf8').catch(() => '');
          }
          if (!html) {
            throw new Error(`There is no scene called "${name}" to change. Give its html.`);
          }
          html = changed(html, args.changes, 'the scene');
        }
        if (!/<template[\s>]/i.test(html)) {
          html = `<template>\n${html.trim()}\n</template>\n`;
        }
        let [start, length] = [num(args.start), num(args.duration)];
        if (text(args.says)) {
          const span = spanOf(film.spoken, text(args.says));
          if (!span) {
            throw new Error(film.spoken.length ? `Nobody says “${text(args.says)}” in this film. Give the first and the last words as they are spoken, with … between them.` : 'Nobody speaks in this film yet. Make the voice, put it on the timeline, and then the scenes.');
          }
          start ??= round(span.start, 3);
          length ??= round(span.end - start, 3);
          // The scene is as long as its words.
          html = html.replace(/(data-composition-id\s*=\s*["'][^"']*["'][^>]*?data-duration\s*=\s*["'])[\d.]+/i, (_, before: string) => `${before}${length}`);
        }
        const placed = film.timeline?.clips.find((clip) => clip.src === src);
        if (stage.held?.(src, start, length ?? placed?.duration)) {
          throw new Error(HELD);
        }
        // A drawing where the plan has a thing doesn't get into the film. Small changes to one that is there already do.
        if (!text(args.from) && typeof args.html === 'string' && !wantedDrawn(film) && !(await styleOf(film))?.style?.drawn) {
          const from = start ?? placed?.start;
          if (from !== undefined) {
            const seconds = length ?? placed?.duration ?? (Number(/data-duration\s*=\s*["']([\d.]+)["']/i.exec(html)?.[1]) || 4);
            const plan = await planOf(film);
            const no = refused(html, { start: from, seconds }, plan, await drawnSeconds(film, src), Math.max(film.timeline?.duration ?? 0, plan.at(-1)?.to ?? 0));
            if (no) {
              throw new Error(`${no}${await draftsUnder(film, from, seconds)}`);
            }
            // What lies there moves already, with a camera and a light that are right. Nobody starts from nothing beside it.
            const draft = args.anew === true ? '' : await insteadOf(film, src, from, seconds);
            if (draft) {
              throw new Error(draft);
            }
          }
        }
        // Somebody works on it, so it isn't a draft any more.
        if (text(args.html) || text(args.from) || (Array.isArray(args.changes) && args.changes.length)) {
          html = unmarked(html);
        }
        await mkdir(film.path('compositions'), { recursive: true });
        await writeFile(film.path(src), html);
        if (start !== undefined || length !== undefined) {
          const own = Number(/data-duration\s*=\s*["']([\d.]+)["']/i.exec(html)?.[1]) || 4;
          await film.edit(
            placed
              ? [...(start !== undefined ? [{ op: 'move' as const, id: placed.id, start }] : []), ...(length !== undefined ? [{ op: 'trim' as const, id: placed.id, duration: length }] : [])]
              : [{ op: 'add', src, start: start ?? film.timeline?.duration ?? 0, duration: length ?? own }],
            'agent',
            `Put ${name} in the film`,
          );
        }
        const gone = await takePlace(film, src);
        await tidyExamples(film);
        const clip = film.timeline?.clips.find((one) => one.src === src);
        const left = examples.filter((rel) => html.includes(rel));
        return film.alone(src, async (page, seconds) => {
          const at = Array.isArray(args.at) && args.at.length ? args.at.map((time) => Math.min(Math.max(0, Number(time) || 0), seconds - 0.02)) : [0.08, 0.25, 0.42, 0.6, 0.78, 0.95].map((share) => share * seconds);
          const made = await look(film, { at, page }, signal);
          const [found, read, seen, slips] = await Promise.all([check(film, signal, { src, page }), readStills(made.stills, signal), gazes(made.stills).catch(() => []), rehearsed(film, [src])]);
          const { warnings } = found;
          const off = clip ? astray(madeOf(html), clip.start, clip.duration, await planOf(film)) : '';
          const errors = [...(off ? [off] : []), ...slips.faults, ...found.errors];
          const head = aboutKickers(read, film.timeline?.width ?? 1920, 1);
          const titles = read.map((still) => headlineOf(still)).filter(Boolean);
          headlines.set(src, titles.length > read.length / 3 ? titles[0] : '');
          const talk = film.spoken.length && clip ? headlinesSoFar((film.timeline?.clips ?? []).flatMap((one) => (one.kind === 'scene' && one.src ? [headlines.get(one.src)] : [])), headlines.get(src) ?? '') : '';
          const weigh = [...(head ? [head] : []), ...(talk ? [talk] : []), ...slips.weigh, ...warnings.slice(0, 6), ...aboutManners(html)];
          let images = made.sheets;
          if (made.stills.length <= 2) {
            images = made.stills.map(() => shown('scene'));
            await Promise.all(made.stills.map((still, i) => shrink(still.path, images[i], 960)));
          }
          if (clip) {
            stage.seek(clip.start + Math.min(at[0], clip.duration / 2));
          }
          const so = await shares();
          const words = [
            `${src} is written${clip ? ` and plays from ${round(clip.start)} to ${round(clip.start + clip.duration)} s of the film` : ', off the timeline'}. By itself at ${made.stills.map((still) => `${round(still.time)} s`).join(', ')}:`,
            aboutMurk(made.stills),
            aboutDim(made.stills, html.includes('kit.stage(')),
            aboutReading(read, ownWords(html)),
            aboutGaze(seen, read),
            made.stills.length > 2 && madeOf(html) === 'drawn' ? aboutEmpty(made.stills) : '',
            so.line && clip ? `${so.line.replace('Made of', 'The film so far')}${so.note ? ` ${so.note}` : ''}` : '',
            errors.length ? `Errors, to be fixed:\n${errors.slice(0, 10).map((line) => `- ${line}`).join('\n')}` : 'Nothing is broken.',
            weigh.length ? `To be weighed:\n${weigh.map((line) => `- ${line}`).join('\n')}` : '',
            left.length ? `It still shows example pictures: ${left.join(', ')}. Put yours in their place with changes.` : '',
            gone.length ? `It took the place of ${gone.length === 1 ? 'the draft' : 'the drafts'} ${gone.join(', ')}.` : '',
          ];
          return { text: words.filter(Boolean).join('\n'), images, say: { title: `${text(args.html) || text(args.from) ? 'Built' : 'Changed'} the scene ${name}`, ...(errors.length ? { detail: `${plural(errors.length, 'fault')} to fix` } : {}) } };
        });
      },
      { needs: ['name'] },
    ),

    tool(
      'check',
      'Finds what is broken: text cut off, covered or hard to read, files that are missing, script errors, things the film engine cannot draw, stretches where nothing moves, lines gone before they can be read. Run it before you say something is finished, and fix the errors.',
      {},
      () => 'Checking the film',
      async (_args, signal) => {
        const scenes = [...new Set((film.timeline?.clips ?? []).flatMap(({ src }) => (src && /\.html$/i.test(src) ? [src] : [])))];
        const [found, slips, off, standing] = await Promise.all([check(film, signal), rehearsed(film, scenes), strays(film), planOf(film).then((plan) => standIns(film, plan))]);
        const warnings = [...slips.weigh, ...found.warnings];
        const errors = [...standing, ...off, ...slips.faults, ...found.errors];
        const body = [
          errors.length ? `Errors, to be fixed:\n${errors.slice(0, 16).map((line) => `- ${line}`).join('\n')}` : 'No errors.',
          warnings.length ? `Warnings, to be weighed (some are meant that way):\n${warnings.slice(0, 14).map((line) => `- ${line}`).join('\n')}` : '',
        ];
        return { text: body.filter(Boolean).join('\n\n'), say: { title: errors.length ? `Found ${plural(errors.length, 'fault')}` : 'Checked: nothing broken', detail: errors.slice(0, 6).join('\n') } };
      },
      { looks: true },
    ),

    tool(
      'pace',
      'Watches your film with a stopwatch, on its real frames: how many different things it shows, how long each stays, where nothing moves, where the frame is empty, and the same numbers for the reference you watched last. Takes a few seconds. Use it when the scenes stand and again before you finish.',
      {},
      () => 'Watching it with a stopwatch',
      async (_args, signal) => {
        if (!film.timeline?.clips.some((clip) => clip.kind !== 'audio')) {
          throw new Error('There is no picture to measure yet.');
        }
        const [own, model, style] = await Promise.all([paceOfFilm(film, signal), paceOfReference(film).catch(() => null), styleOf(film)]);
        const { table, notes } = judge(own, model, style);
        const eyes = aboutJumps(await jumpsOf(film, own, signal).catch(() => []));
        const along = await tellingOf(film, signal).catch(() => null);
        const { lines, notes: wants } = along ? tellingInWords(along) : { lines: [], notes: [] };
        const so = await shares();
        notes.push(...wants, ...(so.note ? [so.note] : []), ...habitsOf(film, own));
        return { text: `${[table, so.line, eyes, ...lines].filter(Boolean).join('\n')}\n\n${notes.length ? `Below the bar:\n${notes.map((note) => `- ${note}`).join('\n')}` : 'It keeps moving. Nothing to say about the pace.'}`, say: { title: notes.length ? `Found ${plural(notes.length, 'slow spot')}` : 'The pace holds', detail: `${own.things} things in ${round(own.seconds, 1)} s${model ? ` · reference ${model.things} in ${round(model.seconds, 1)} s` : ''}` } };
      },
      { looks: true },
    ),

    tool(
      'telling',
      'For a film somebody speaks in. Goes along the voice, phrase by phrase, and lays the picture that is there over the words one hears: does it show what is said, and does something new come with it? You get sheets with every phrase under its picture, the weak ones marked, and how explainers compare that people watch to the end. Cover the words with your hand: if the pictures alone don\'t tell it, they are only decoration. Use it when the scenes stand, mend the weak phrases, and use it again.',
      {},
      () => 'Following the voice, phrase by phrase',
      async (_args, signal) => {
        if (!film.timeline?.clips.some((clip) => clip.kind !== 'audio')) {
          throw new Error('There is no picture yet.');
        }
        const along = await tellingOf(film, signal, true);
        if (!along) {
          throw new Error('Nobody speaks in this film, or Rout doesn\'t know the words: listen to the voice once (listen with file), then it does.');
        }
        const { lines, notes } = tellingInWords(along);
        return { text: `${lines.join('\n')}\n\n${notes.length ? notes.map((note) => `- ${note}`).join('\n') : 'The eye goes along with the ear.'}`, images: await tellingSheets(film, along, shown, signal), say: { title: notes.length ? `The pictures leave the voice alone in ${plural(along.phrases.filter(({ fresh }) => !fresh).length, 'phrase')}` : 'The pictures go along with the voice', detail: `something new with ${Math.round(along.fresh * 100)}% of the phrases` } };
      },
      { looks: true },
    ),

    tool(
      'stranger',
      'Has somebody watch the film who has never seen it and knows nothing about your plan: they say where they would go on, what is only named and never shown, and what they would see there instead. Takes about a minute and a little of the person\'s plan. Rout does it by itself after a new film. Ask for it when the person wants an honest opinion, or when you made most of a film over.',
      {},
      () => 'Somebody who has never seen it watches the film',
      async (_args, signal) => {
        if (!film.timeline?.clips.some((clip) => clip.kind !== 'audio')) {
          throw new Error('There is nothing to watch yet.');
        }
        const view = await strangersView(film, { ...stage.wish(), folder: cache }, signal);
        const words = [understood(view), ...remarksInWords(view)].filter(Boolean);
        return { text: `They would ${view.stays ? 'stay to the end' : 'not have stayed'}: ${view.why}\n${words.map((line) => `- ${line}`).join('\n')}`, say: { title: view.stays ? 'A stranger watched it to the end' : 'A stranger would have gone on', detail: [view.why, ...words].filter(Boolean).join('\n'), images: view.sheets } };
      },
      { looks: true },
    ),

    tool(
      'listen',
      'Hears for you. Without a file: the film\'s whole mix, how loud it is and whether anything clips. With a sound or video file: its loudness, silences, tempo, beats and hits, and every word with the time it starts. Cut on these times. hear also hands you the sound itself, up to 30 seconds (from, to): if you can take in audio, judge a mix, a voice and a score by ear before you call them good.',
      {
        file: { type: 'string', description: 'A sound or video in the film' },
        language: { type: 'string', description: 'Two letters, like en, hi or te, when you know it' },
        words: { type: 'boolean', description: 'Give every word with its time, not only lines' },
        hear: { type: 'boolean', description: 'Only if audio in a tool\'s answer reaches you' },
        from: { type: 'number' },
        to: { type: 'number' },
      },
      (args) => (args.file ? `Listening to ${basename(text(args.file))}` : 'Listening to the film'),
      async (args, signal) => {
        const path = args.file ? asset(args.file) : await mixdown(film, join(cache, 'mix.wav'), signal);
        if (!path) {
          return { text: 'The film is silent: there is no sound on the timeline.', say: { title: 'The film is silent' } };
        }
        const [level, beat, info] = await Promise.all([loudness(path), beatsOf(path, cache), probe(path)]);
        const { words: speech, foreign } = sensible(args.file && earsFor(text(args.language) || 'auto') ? await transcribe(path, cache, text(args.language) || 'auto', signal).catch(() => [] as Word[]) : []);
        if (args.file && speech.length > 3) {
          // From now on scenes can hang things on these words.
          await film.learnSound(film.rel(path), { words: clocked(speech) });
        }
        const strong = beat.hits.toSorted((a, b) => b.strength - a.strength).slice(0, 40).sort((a, b) => a.time - b.time);
        const seconds = info?.duration ?? 0;
        const body = [
          `${args.file ? film.rel(path) : 'The whole film'}: ${round(seconds)} s, ${level.lufs ?? '?'} LUFS (film mixes sit at -14, a voice alone at -16), highest peak ${level.peak ?? '?'} dB${(level.peak ?? -9) > -0.5 ? ': too hot, bring it down' : ''}.`,
          level.silences.length ? `Silent: ${level.silences.slice(0, 24).map(([start, end]) => `${start}–${end}`).join(', ')}` : 'No silences.',
          beat.bpm ? `Beat: ${beat.bpm} bpm. Beats at ${beat.beats.slice(0, 64).map((time) => time.toFixed(2)).join(' ')}${beat.beats.length > 64 ? ' …' : ''}` : 'No steady beat.',
          strong.length && !speech.length ? `Strongest hits: ${strong.map((hit) => hit.time.toFixed(2)).join(' ')}` : '',
          speech.length ? `Said:\n${asLines(speech)}` : foreign ? 'There is speech, but not in English: "Ears for every language" (Tools panel in Motion) can write it down.' : args.file && !earsFor('en') ? 'Words: Ears isn\'t installed (Tools panel in Motion, 69 MB).' : '',
          speech.length && args.words ? `Every word:\n${wordTimes(speech)}` : '',
        ];
        const out = shown('sound');
        await onBench('strip', { frames: [], from: 0, to: Math.max(0.5, seconds), peaks: await peaks(path, cache), perSecond: PEAKS_PER_SECOND, words: seconds < 40 ? speech : [], beats: beat.beats, cuts: args.file ? [] : (film.timeline?.clips ?? []).filter((clip) => clip.kind === 'scene' && clip.start > 0).map((clip) => clip.start), out });
        let sound: string | undefined;
        if (args.hear) {
          const from = Math.min(Math.max(0, num(args.from) ?? 0), Math.max(0, seconds - 0.5));
          const to = Math.min(seconds, from + 30, num(args.to) ?? Infinity);
          sound = join(cache, 'heard.wav');
          await ffmpeg(['-ss', String(from), '-t', String(to - from), '-i', path, '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', sound], { signal });
          body.push(`The sound that comes with this is ${round(from)} to ${round(to)} s.`);
        }
        return { text: body.filter(Boolean).join('\n'), images: [out], ...(sound ? { sound } : {}), say: { title: args.file ? `Heard ${basename(path)}` : 'Heard the film', detail: `${level.lufs ?? '?'} LUFS${beat.bpm ? ` · ${beat.bpm} bpm` : ''}${speech.length ? ` · ${plural(speech.length, 'word')}` : ''}` } };
      },
      { looks: true },
    ),

    tool(
      'watch',
      'Watches someone else\'s video, from a link or a file, to learn how it is made: every cut and how long shots last, what moves, what is said over which shot, whether cuts follow the beat or the words, the colours, and sheets of all the shots. closer gives a strip of frames in a row for a stretch, to see how one move or transition works: use it on the three or four moments that make the style. It is for learning, not for taking: nothing of it goes into the film.',
      {
        source: { type: 'string', description: 'A link, or a file in the film or on this computer' },
        from: { type: 'number', description: 'Seconds. The first 90 if not given' },
        to: { type: 'number' },
        closer: { type: 'object', properties: { from: { type: 'number' }, to: { type: 'number' }, count: { type: 'integer', minimum: 3, maximum: 14 } }, required: ['from', 'to'], description: 'A strip of this stretch, after the video was watched once' },
      },
      (args) => (args.closer ? 'Looking closer at the reference' : 'Watching the reference'),
      async (args, signal) => {
        const from = Math.max(0, num(args.from) ?? 0);
        const to = Math.min(from + 600, Math.max(from + 1, num(args.to) ?? from + 90));
        const made = await study(film, text(args.source), [from, to], signal);
        const closer = args.closer as { from?: number; to?: number; count?: number } | undefined;
        if (closer) {
          const out = await closeUp(film, made, Number(closer.from), Number(closer.to), Math.min(14, Math.max(3, num(closer.count) ?? 10)), signal);
          return { text: `${closer.from}–${closer.to} s of "${made.title}", left to right. Yellow lines are cuts, green is the sound, violet ticks are beats.`, images: [out], say: { title: `Looked closer at ${closer.from}–${closer.to} s` } };
        }
        const shotImages: string[] = [];
        for (const [i, sheet] of made.sheets.slice(0, 3).entries()) {
          const out = shown(`shots${i}`);
          await copyFile(sheet, out).catch(async () => {
            await mkdir(dirname(out), { recursive: true });
            await copyFile(sheet, out);
          });
          shotImages.push(out);
        }
        return { text: `${describe(made)}\n\nUse closer on the moments that make this style, then write down what you learned with remember (where: style), in numbers.`, images: shotImages, say: { title: `Watched "${made.title.slice(0, 60)}"`, detail: `${plural(made.shots.length, 'shot')} in ${made.seconds} s${made.bpm ? ` · ${made.bpm} bpm` : ''}${made.words.length ? ` · ${plural(made.words.length, 'word')}` : ''}` } };
      },
      { needs: ['source'], looks: true, outside: true },
    ),

    tool(
      'find',
      'Looks for free material, looks at what it found, and shows you a sheet with what fits best first. photo: Openverse, Wikimedia Commons and NASA. video: old films from the Prelinger Archives, newsreels and the US government, stock people gave away, Commons and NASA. music: free recordings. sound: four thousand film sounds recorded from life (a baby cries, a jet from inside, glass breaks, a crowd gasps), and seven thousand whooshes, hits, risers, clicks and pops made for videos. icon: a quarter of a million icons. font: Google Fonts. block: 450 ready motion pieces to restyle (maps, charts, phones, social posts, captions, code, transitions, 3D). 3d: a prop house of eighty thousand real models for the studio: organs, engines, animals, buildings, food, gadgets, tools, people. ground: materials to lay under things (wood, concrete, sand). sky: whole places that light a studio. what is for the libraries: a plain noun with one or two words. shows is for the eye that goes through the finds: one sentence of what should be seen. like: a picture of the film the finds should go with, in colour and manner. Bring what you want in with get.',
      {
        what: { type: 'string' },
        kind: { type: 'string', enum: [...FIND_KINDS] },
        shows: { type: 'string', description: 'What should be seen, in a sentence: "a passenger asleep at an airplane window at night"' },
        like: { type: 'string', description: 'A picture in the film the finds should belong with' },
        count: { type: 'integer', minimum: 1, maximum: 24 },
      },
      (args) => `Looking for ${text(args.kind)}${/music|3d/.test(text(args.kind)) ? '' : 's'}: ${text(args.what)}`,
      async (args) => {
        const kind = text(args.kind) as FindKind;
        const tall = Boolean(film.timeline && film.timeline.height > film.timeline.width);
        const count = Math.min(24, num(args.count) ?? 12);
        const like = text(args.like) ? asset(args.like) : undefined;
        // What can be looked at is looked for widely, and looked through.
        const seen = /photo|video|3d|ground|sky/.test(kind) && (await canJudge());
        const { items, quiet, loose } = await search(kind, text(args.what), seen ? Math.max(36, count * 2) : count, tall);
        const silent = quiet.length ? ` Didn't answer: ${quiet.join('; ')}.` : '';
        if (!items.length) {
          return { text: `Nothing found for "${text(args.what)}".${silent || ' Try a plainer word, or make it: model, imagine, or drawn in the scene.'}`, say: { title: `Found no ${kind} of ${text(args.what)}` } };
        }
        // A picture that is smaller than half the frame is only worth a look when there is nothing else.
        const large = kind === 'photo' ? items.filter(({ pixels }) => !pixels || pixels >= 1000) : items;
        let found: Array<Found & { sure?: number }> = (large.length >= Math.min(4, count) ? large : items).map((item) => ({ ...item, kind, id: `${kind[0] === '3' ? 'd' : kind === 'sky' ? 'k' : kind[0]}${nextFind++}` }));
        const pictures = await thumbs(found, film.own('cache', 'found'));
        if (seen && pictures.size) {
          const shows = text(args.shows) || `${kind === '3d' ? 'a 3d model of ' : ''}${text(args.what)}`;
          const files = found.flatMap(({ id }) => pictures.get(id) ?? []);
          const verdicts = await judged(files, shows, { like, plain: `${kind === '3d' ? 'a 3d model of a ' : kind === 'sky' ? '' : 'a '}${text(args.what)}` }).catch((error: Error) => (console.error('Nobody looked through the finds', error), []));
          if (verdicts.length) {
            const byFile = new Map(files.map((file, i) => [file, verdicts[i]]));
            // A sky or a ground is what it is called; only their order is up to the look.
            found = inOrder(found, found.map(({ id }) => byFile.get(pictures.get(id) ?? '') ?? null), count).map(({ find, sure }) => ({ ...find, ...(/sky|ground/.test(kind) ? {} : { sure }) }));
          }
        }
        found = found.slice(0, count);
        found.forEach((item) => finds.set(item.id, item));
        const images: string[] = [];
        if (found.some(({ id }) => pictures.has(id))) {
          const out = shown('found');
          const whole = kind === 'icon' || kind === '3d';
          await onBench('sheet', { cells: found.filter((item) => pictures.has(item.id)).map((item) => ({ src: pictures.get(item.id), label: `${item.id} · ${item.title}` })), columns: 4, width: 1400, ratio: whole ? 1.3 : 1.5, contain: whole, out });
          images.push(out);
        }
        const best = Math.max(0, ...found.map(({ sure }) => sure ?? 0));
        const doubt = found.some(({ sure }) => sure !== undefined) && best < DOUBTFUL ? 'None of these really shows that. Say it another way, or make it: a model for the studio, drawn in the scene, or imagine.\n' : '';
        const line = (item: Found & { sure?: number }): string => `${item.id}: ${item.title} · ${item.detail}${kind === 'photo' || kind === 'video' ? ` · ${item.credit.split(',')[0]}` : ''}${item.sure !== undefined && item.sure < DOUBTFUL ? ' · doubtful' : ''}`;
        return {
          text: `${doubt}${loose ? 'Hardly anything has all of these words. Most of this has only some of them:\n' : ''}${found.map(line).join('\n')}${quiet.length ? `\n${silent.trim()}` : ''}\n\n${kind === 'sound' ? `sound with from: "${found[0].id}" and at puts one on the timeline so that it lands there.` : `get with from: "${found[0].id}" brings one in.`}`,
          images,
          say: { title: `Found ${plural(found.length, kind === '3d' ? 'model' : kind === 'music' ? 'track' : kind)}: ${text(args.what)}` },
        };
      },
      { needs: ['what', 'kind'], looks: true, outside: true },
    ),

    tool(
      'get',
      'Brings something into the film\'s assets and tells you how to use it. from: an id from find (p3), an address of a file or of its page at archive.org, Wikimedia Commons or NASA, a path on this computer, something you made with a tool of your own (its path, or the download link it came with: Rout can fetch what your sandbox can\'t, and keeps the link to itself), "font:Bebas Neue" (add weights like "font:Inter:400;900"), "block:whip-pan", or a library: "lib:three", "lib:gsap/SplitText", "lib:d3". start and end cut a piece out of a long video. Of a model you see all four sides and the names of its parts. Credits are kept for you.',
      {
        from: { type: 'string' },
        name: { type: 'string', description: 'What to call it, like "red-phone"' },
        start: { type: 'number' },
        end: { type: 'number' },
      },
      (args) => `Bringing in ${finds.get(text(args.from))?.title ?? (text(args.name) || text(args.from).split('?')[0].replace(/^.*[\\/]/, '').slice(0, 60))}`,
      async (args, signal) => {
        const wanted = text(args.from);
        const found = finds.get(wanted);
        const from = found?.url ?? wanted;
        const name = text(args.name) || (found?.name ?? basename(from.split(/[?#]/)[0], extname(from.split(/[?#]/)[0]))).slice(0, 48) || 'file';
        const [scheme, rest] = /^(font|block|lib|polyhaven|prop|ground|sky):(.+)$/i.exec(from)?.slice(1) ?? [];
        if (scheme) {
          const bring: Record<string, (film: Film, what: string, name?: string) => Promise<Brought>> = { font: bringFont, block: bringBlock, lib: bringLibrary, polyhaven: bringModel, prop: bringProp, ground: bringGround, sky: bringSky };
          const made = await bring[scheme.toLowerCase()](film, rest, text(args.name));
          const say = { title: `Brought in ${found?.title ?? rest}`, detail: found?.credit };
          if (!/\.(glb|gltf)$/i.test(made.files[0])) {
            return { text: made.text, say };
          }
          const out = shown('model');
          return { text: `${made.text}\n${shapedInWords(await show(film, made.files[0], out))}`, images: [out], say };
        }
        const start = num(args.start);
        const end = num(args.end);
        let rel: string;
        let credit = found?.credit;
        if (isAbsolute(from) && existsSync(from)) {
          rel = film.freeName(`${name}${extname(from)}`);
          await mkdir(dirname(film.path(rel)), { recursive: true });
          await copyFile(from, film.path(rel));
        } else {
          // A signed link opens a private file: neither the chat nor the credits get to see it.
          const address = new URL(from);
          const signed = !found && address.search.length > 40;
          const file = found ?? (signed ? { url: from, credit: 'Made for this film by the agent', page: '' } : await meant(from));
          credit = signed ? undefined : file.credit;
          rel = await bringUrl(film, file.url, name, file.credit ?? address.hostname, file.page ?? from, start !== undefined || end !== undefined ? [start ?? 0, end ?? (start ?? 0) + 20] : undefined, signal);
        }
        const images: string[] = [];
        const info = await probe(film.path(rel));
        if (info?.width) {
          const out = shown('got');
          const moving = info.duration > 0.2 && !/\.(png|jpe?g|webp|gif|svg|avif)$/i.test(rel);
          const frames = moving ? await framesAt(film.path(rel), [0.1, 0.35, 0.6, 0.85].map((share) => share * info.duration), film.own('cache', 'frames'), 480, signal) : [film.path(rel)];
          await onBench('sheet', { cells: frames.map((src) => ({ src, label: '', checker: !moving })), width: moving ? 1300 : 760, ratio: Math.min(2.2, Math.max(0.6, info.width / info.height)), out });
          images.push(out);
        }
        return { text: `${await describeFile(film, rel)} is in the film.${credit ? ` Credit: ${credit}` : ''}`, images, say: { title: `Brought in ${found?.title ?? basename(rel)}`, detail: credit } };
      },
      { needs: ['from'], outside: true },
    ),

    {
      name: 'imagine',
      about:
        'Has pictures painted, by an agent on this computer that can (it uses a plan the person already has, no key). Each takes about a minute, four are made side by side, so order everything the film needs in one go. A shot is the strongest: the whole frame as one painting, with set, actor and light together. poses paints it again with only the actor moved, lights with only the light changed, angles as a second camera sees the same moment. Rout holds the set still between them, pixel for pixel, measures how far away things are, and gives you the box for kit.shot, which plays it like a stop-motion take. look says once how the whole film is painted (technique and materials, lens, light, colours, background); every picture gets it from then on. For collages: sheet is one picture with up to eight separate things and you get each as a clean cutout with its name, described in the prompt in the same order; cutout is one thing. Leave their background to Rout. like: pictures of the film, to keep a character or a style.',
      takes: {
        look: { type: 'string', description: 'How every picture of this film is painted. Kept, so say it once, and again only to change it' },
        pictures: {
          type: 'array',
          minItems: 1,
          maxItems: 10,
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'One or two words: desk, desk-signal. Poses, lights and angles get their own names after it: desk-look, desk-dark' },
              prompt: { type: 'string', description: 'What is seen: the place, who does what, where in the frame, from where the light comes. Not needed with from' },
              from: { type: 'string', description: 'More poses, lights or angles of a shot the film has: its picture, like assets/desk.png' },
              shape: { type: 'string', enum: ['square', 'wide', 'tall'], description: 'A shot is wide if not given' },
              poses: {
                type: 'array',
                maxItems: 12,
                description: 'The actor moved, one small idea each, always told from the first picture: where the hands are, where the eyes look, what the mouth does. For a movement that flows, ask for the poses between as well and name the two they lie between in like',
                items: { type: 'object', properties: { name: { type: 'string' }, change: { type: 'string' }, like: { type: 'array', items: { type: 'string' }, maxItems: 2 } }, required: ['name', 'change'] },
              },
              lights: { type: 'array', maxItems: 4, description: 'The same frame with other lamps on: "only the screen lights his face, everything else is black"', items: { type: 'object', properties: { name: { type: 'string' }, change: { type: 'string' } }, required: ['name', 'change'] } },
              angles: { type: 'array', maxItems: 6, description: 'The same moment from another camera: "extreme close-up of his eyes, from below, 100 mm". Each is a shot you can cut to', items: { type: 'object', properties: { name: { type: 'string' }, view: { type: 'string' } }, required: ['name', 'view'] } },
              sheet: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 8, description: 'Names for the things on it, row by row: ["key","lamp","letter"]. Each becomes assets/<name>.webp' },
              cutout: { type: 'boolean', description: 'One thing, lifted off its background' },
              outline: { type: 'string', description: 'With sheet or cutout: a sticker edge in this colour, like white' },
              like: { type: 'array', items: { type: 'string' }, maxItems: 4 },
            },
            required: ['name'],
          },
        },
        by: { type: 'string', enum: ['codex', 'antigravity', 'grok-build'] },
      },
      needs: ['pictures'],
      outside: true,
      run: async (args, signal) => {
        if (text(args.look)) {
          await keepLook(film, text(args.look));
        }
        const look = await lookOf(film);
        const inLane = paintingLanes();
        const by = (text(args.by) || undefined) as PainterId | undefined;
        const list = (value: unknown): Array<Record<string, unknown>> => (Array.isArray(value) ? (value as Array<Record<string, unknown>>) : []);
        const names = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);
        const slug = (value: unknown): string => text(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        type Answer = { text: string; cells: Array<{ image: string; label: string }> };

        const things = async (one: Record<string, unknown>): Promise<Answer> => {
          const name = slug(one.name) || 'picture';
          const sheet = names(one.sheet).slice(0, 8);
          return inLane(async () => {
            const finish = stage.step('imagine', `Painting ${name.replace(/-/g, ' ')}${sheet.length > 1 ? ` (${sheet.length} in one go)` : ''}`);
            try {
              const style = look && `The style of the things (what it says about a background or a floor doesn't apply here): ${look}`;
              const raw = film.own('sheets', `${name}-${stamp()}`);
              const made = await paint({ prompt: onFlat([text(one.prompt), style].filter(Boolean).join('\n\n'), sheet), shape: (text(one.shape) || (sheet.length > 1 ? 'wide' : 'square')) as 'square' | 'wide' | 'tall', like: names(one.like).map(asset), by }, raw, signal);
              const lifted = await cut(made.path, name, { names: sheet, outline: one.outline }, `Made for this film with ${made.by}`);
              await finish({ title: `Painted ${name.replace(/-/g, ' ')}`, detail: `${sheet.length > 1 ? `${sheet.length} things, ` : ''}by ${made.by}`, images: lifted.images });
              return { text: lifted.text, cells: (lifted.images ?? []).slice(0, 1).map((image) => ({ image, label: name })) };
            } catch (error) {
              const why = error instanceof Error ? error.message : String(error);
              await finish({ detail: why, failed: true });
              return { text: `${name} wasn't made: ${why}`, cells: [] };
            }
          });
        };

        const shot = async (one: Record<string, unknown>): Promise<Answer> => {
          const name = slug(one.name) || 'shot';
          const own = (value: unknown): string => (slug(value).startsWith(`${name}-`) ? slug(value) : `${name}-${slug(value)}`);
          const again = (value: unknown, what: string): Again[] => list(value).filter((item) => slug(item.name) && text(item[what])).map((item) => ({ name: own(item.name), change: text(item[what]), like: names(item.like).map((ref) => (/[/.]/.test(ref) ? film.rel(asset(ref)) : own(ref))) }));
          const order: ShotOrder = {
            name,
            prompt: text(one.prompt),
            from: text(one.from) ? film.rel(asset(one.from)) : undefined,
            shape: (text(one.shape) || 'wide') as ShotOrder['shape'],
            like: names(one.like).map(asset),
            poses: again(one.poses, 'change'),
            lights: again(one.lights, 'change'),
            angles: again(one.angles, 'view'),
          };
          if (!order.from && !order.prompt) {
            throw new Error(`${name} needs a prompt, or from: a picture the film has already.`);
          }
          const cells: Answer['cells'] = [];
          const made = await paintShot(film, order, {
            by,
            look,
            inLane,
            signal,
            onPainting: (title) => {
              const finish = stage.step('imagine', title);
              return async ({ rel, name: what, note }, painter) => {
                if (!rel) {
                  return finish({ detail: note || 'Stopped', failed: true });
                }
                const image = shown(`painted-${what}`);
                await shrink(film.path(rel), image, 900);
                cells.push({ image, label: `${rel.replace(/^assets\/|\.\w+$/g, '')}${note ? ` · ${note.split(':')[0]}` : ''}` });
                return finish({ detail: `by ${painter}`, images: [image] });
              };
            },
          });
          return { text: shotInWords(order, made), cells: cells.sort((a, b) => a.label.localeCompare(b.label)) };
        };

        const wanted = list(args.pictures).slice(0, 10);
        const made = await Promise.all(wanted.map((one) => (names(one.sheet).length > 1 || one.cutout ? things(one) : shot(one))));
        const cells = made.flatMap((one) => one.cells);
        const words = made.map((one) => one.text).join('\n');
        if (!cells.length) {
          throw new Error(words || 'Stopped.');
        }
        // A few at a time, or they'd be too small to judge.
        const images: string[] = [];
        for (let i = 0; i < cells.length; i += 6) {
          const some = cells.slice(i, i + 6);
          if (some.length < 3 && !i) {
            images.push(...some.map((cell) => cell.image));
            break;
          }
          const out = shown(`painted-${i}`);
          await onBench('sheet', { cells: some.map(({ image, label }) => ({ src: image, label })), columns: Math.min(3, some.length), width: 1500, ratio: 16 / 9, contain: true, out });
          images.push(out);
        }
        return { text: words, images: images.slice(0, 4) };
      },
    },

    tool(
      'cutout',
      'Lifts the subject out of a photo: a transparent picture trimmed to it, with clean edges, in about a second. outline gives it a sticker edge. Works best when the subject is whole and in focus. With a video it lifts whoever moves in it, frame by frame, into a transparent video of the same size (up to 8 s, give from and to; it takes about half a minute for each second, so go on with something else): put words or a whole new world behind a person.',
      { image: { type: 'string', description: 'A picture or a video in the film' }, name: { type: 'string' }, outline: { type: 'string', description: 'A colour, like white' }, outline_width: { type: 'number', description: 'Percent of its size, 1.6 if not given' }, each: { type: 'boolean', description: 'Several things in one picture: a file for each' }, names: { type: 'array', items: { type: 'string' }, maxItems: 12, description: 'The same, when you know what they are: a name for each, in reading order' }, from: { type: 'number' }, to: { type: 'number' } },
      (args) => `Cutting out ${basename(text(args.image))}`,
      async (args, signal) => {
        const path = asset(args.image);
        const name = text(args.name) || `${basename(path, extname(path))}-cut`;
        if (assetKind(path) !== 'video') {
          return cut(path, name, args);
        }
        if (!hasStone('cutout')) {
          throw new Error('Cutouts isn\'t here yet. Ask the person to get it from the Tools panel in Motion (237 MB, once).');
        }
        const from = num(args.from) ?? 0;
        const rel = film.freeName(`${name}.webm`);
        const made = await liftMoving(film, path, film.path(rel), from, num(args.to) ?? Infinity, signal);
        const seconds = made.frames / 30;
        const frames = await framesAt(film.path(rel), [0.1, 0.4, 0.7, 0.95].map((share) => share * seconds), film.own('cache', 'frames'), 480, signal, true);
        const out = shown('lifted');
        await onBench('sheet', { cells: frames.map((src) => ({ src, label: '', checker: true })), columns: 4, width: 1400, ratio: made.width / made.height, out });
        return { text: `${rel} (${made.width}×${made.height}, ${round(seconds)} s) is the moving subject with nothing behind it. Put it exactly over the source with the same start, and what goes behind the person in between: <video muted playsinline> for both, source from ${from} s (data-media-start).`, images: [out], say: { title: 'Lifted the moving subject out', detail: plural(made.frames, 'frame') } };
      },
      { needs: ['image'] },
    ),

    tool(
      'rushes',
      'Goes through raw footage like an assistant does before the editor sits down: every clip from beginning to end, in seconds, however many there are. You hear where each is sharp and steady and where something happens in it (a flock takes off, a car goes past), and see the best moments on one sheet. With cut it also lays a first cut on the timeline: the best moment of every clip before the second of any, in the order they were filmed, each cut on a beat, sooner where the music is loud, light and colour set right, shaky ones steadied, shaped to the film, their own sound far behind the music. That is where an edit of a trip, a match, a party or a day begins, not where it ends: look at it, throw out what says nothing, open with the best, tell something with the order. picks makes the cut out of the moments you chose, in your order.',
      {
        files: { type: 'array', items: { type: 'string' }, description: 'Clips in assets. All videos of the film if not given' },
        cut: { type: 'boolean' },
        seconds: { type: 'number', description: 'How long the cut should be. 30 if not given' },
        pace: { type: 'string', enum: ['calm', 'even', 'fast'], description: 'Shots of 3 to 5 seconds, 2 to 3, or 1 to 2' },
        music: { type: 'string', description: 'A song in the film\'s assets to cut to' },
        style: { type: 'string', enum: Object.keys(STYLES), description: 'Or a style Rout writes the music in' },
        picks: { type: 'array', maxItems: 120, items: { type: 'object', properties: { file: { type: 'string' }, at: { type: 'number', description: 'The second of the clip that has to be in the shot' } }, required: ['file', 'at'] } },
      },
      (args) => (args.cut || args.picks ? 'Laying a first cut' : 'Going through the footage'),
      async (args, signal) => {
        const given = Array.isArray(args.files) ? args.files.map((file) => film.rel(asset(file))) : undefined;
        const name = (rel: string): string => basename(rel, extname(rel));
        if (args.cut || args.picks) {
          const picks = Array.isArray(args.picks) ? (args.picks as Array<{ file: string; at: number }>).map(({ file, at }) => ({ rel: film.rel(asset(file)), at: Number(at) || 0 })) : undefined;
          const made = await roughCut(film, { seconds: num(args.seconds) ?? 30, pace: (text(args.pace) || 'even') as Pace, music: args.music ? film.rel(asset(args.music)) : undefined, style: text(args.style) || undefined, files: given, picks }, 'agent', undefined, signal);
          stage.seek(made.start);
          const out = shown('cut');
          const frames = await Promise.all(made.shots.map(async (shot) => (await framesAt(film.path(shot.rel), [Math.max(0, shot.from + shot.duration / 2)], film.own('cache', 'frames'), 400, signal))[0]));
          await onBench('sheet', { cells: frames.map((src, i) => ({ src, label: `${(made.start + made.shots[i].start).toFixed(1)} s · ${name(made.shots[i].rel)}`.slice(0, 34) })), columns: made.shots.length > 12 ? 6 : 4, width: 1560, out });
          const last = made.shots.at(-1);
          return {
            text: [
              `${plural(made.shots.length, 'shot')} on the timeline from ${round(made.start)} to ${round(made.start + made.seconds)} s${made.music ? `, cut to ${made.music}${made.bpm ? ` (${round(made.bpm)} bpm)` : ''}` : ', without music'}.`,
              ...made.shots.map((shot) => `${(made.start + shot.start).toFixed(2)} s, ${shot.duration.toFixed(2)} s long: ${shot.rel} from ${shot.from.toFixed(1)} s, as ${shot.piece}`),
              `Every piece has a second more on both sides, so its edges can be pulled. To swap one, call this with picks, or put another stretch in with footage and timeline. Now make it a film: does the first shot make somebody stay, does something change between beginning and end, is ${last ? name(last.rel) : 'the last one'} an ending? Then titles, one ramp at most, and two or three real sounds that come up through the music (mix).`,
            ].join('\n'),
            images: [out],
            say: { title: `Laid a first cut of ${plural(made.shots.length, 'shot')}`, detail: `${round(made.seconds, 1)} s${made.bpm ? ` · ${round(made.bpm)} bpm` : ''}` },
          };
        }
        const files = given ?? rawIn(film);
        if (!files.length) {
          throw new Error('There is no footage in the film yet. The person drops it into the chat, or get brings it in.');
        }
        const gone = await goThrough(film, files, undefined, signal);
        const close = gone.length === 1;
        const cells = await Promise.all(
          gone.flatMap(({ rel, survey, moments }) =>
            (close ? bestIn(survey, 1.6, { most: 12, apart: 0.6 }).sort((a, b) => a.from - b.from) : moments.slice(0, gone.length > 24 ? 1 : 2)).map(async (moment) => ({
              src: (await framesAt(film.path(rel), [(moment.from + moment.to) / 2], film.own('cache', 'frames'), 400, signal))[0],
              label: `${name(rel).slice(0, 20)} · ${moment.from.toFixed(1)}–${moment.to.toFixed(1)}`,
            })),
          ),
        );
        const sheets: string[] = [];
        for (let from = 0; from < cells.length; from += 36) {
          const out = shown('rushes');
          await onBench('sheet', { cells: cells.slice(from, from + 36), columns: cells.length > 12 ? 6 : 4, width: 1560, out });
          sheets.push(out);
        }
        const hands = (shaky: number): string => (shaky < 0.35 ? 'on a stand' : shaky < 1.1 ? 'a calm hand' : shaky < 2.2 ? 'shaky, gets steadied' : 'very shaky');
        return {
          text: `${plural(gone.length, 'clip')}, ${Math.round(gone.reduce((sum, { seconds }) => sum + seconds, 0))} s of footage, in the order it was filmed. Moments as from–to, and how good they are (over 0.9 is good, under 0.5 hardly usable):\n${gone
            .map(({ rel, seconds, survey, moments, heard }) => {
              const loud = survey.event.map((value, i) => ({ value, at: i / RATE })).sort((a, b) => b.value - a.value)[0];
              return `${rel}  ${seconds.toFixed(1)} s, ${hands(survey.shaky)}, ${soundInWords(heard)}${survey.cuts.length ? `, has cuts at ${survey.cuts.map((cut) => cut.toFixed(1)).join(', ')}` : ''}: ${moments.map(({ from, to, score }) => `${from.toFixed(1)}–${to.toFixed(1)} (${score.toFixed(2)})`).join(', ')}${loud && loud.value > 1.2 ? `; most happens at ${loud.at.toFixed(1)} s` : ''}`;
            })
            .join('\n')}\nThese are measurements, not taste. Look at the sheet, and closer at a clip you like (this tool with only that file), then choose with picks, or have it cut with cut: true.`,
          images: sheets,
          say: { title: `Went through ${plural(gone.length, 'clip')}`, detail: `${Math.round(gone.reduce((sum, { seconds }) => sum + seconds, 0))} s of footage` },
        };
      },
      { looks: true },
    ),

    tool(
      'footage',
      `Gets a video ready for the timeline and saves it as a new file: a stretch of it, its speed, a look, another shape. speed: one number, or a ramp as [second of the source, speed] points like [[0,1],[2,1],[2.5,6],[3.4,0.3]]: it glides between them, blurs like a shutter where it's fast, and where it's slow the pictures between two frames are drawn, so it flows even at 0.2. hold freezes a moment. steady takes the shake out. balance sets blacks, whites and a colour cast right; match gives it the levels and colours of another picture or video of the film, so that shots from different places belong together: do one of them first, then a look over all of them. shape reframes it and follows the subject. closer makes a second size out of the same shot: 1.3 to 2 times closer on the subject, which it follows, or on a point (on). From 4K it loses nothing, from 1080p keep it under 1.6. look: ${Object.entries(GRADES).map(([name, { about }]) => `${name} (${about})`).join('; ')}. sound: voice cleans up speech, none drops it, only takes the sound of a stretch out as a file of its own (the wind of one shot under the next three, a wave heard before it's seen). still: takes one frame out as a picture. part: cuts a piece out of a picture or a video, sharp as it is. A plain trim or one constant speed doesn't need this: use timeline (from, duration, rate).`,
      {
        file: { type: 'string' },
        name: { type: 'string' },
        from: { type: 'number' },
        to: { type: 'number' },
        speed: { description: 'A number, or a list of [second, speed]' },
        reverse: { type: 'boolean' },
        mirror: { type: 'boolean' },
        hold: { type: 'object', properties: { at: { type: 'number' }, seconds: { type: 'number' } }, required: ['at', 'seconds'] },
        steady: { type: 'boolean' },
        balance: { type: 'boolean' },
        match: { type: 'string', description: 'A picture or video in the film to look like' },
        look: { type: 'string', enum: Object.keys(GRADES) },
        shape: { type: 'string', enum: ['wide', 'tall', 'square'] },
        closer: { type: 'number' },
        on: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'For closer: x and y of the middle, in percent. The subject if not given' },
        sound: { type: 'string', enum: ['keep', 'none', 'voice', 'only'] },
        still: { type: 'number', description: 'Only take the frame at this second, as a picture' },
        part: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4, description: 'Only this part: x, y, width, height in percent, as look with words says it' },
      },
      (args) => (args.still !== undefined ? `Taking a frame from ${basename(text(args.file))}` : args.part ? `Cutting a piece out of ${basename(text(args.file))}` : `Working on ${basename(text(args.file))}`),
      async (args, signal) => {
        let path = asset(args.file);
        const stem = text(args.name) || `${basename(path, extname(path))}-cut`;
        const out = shown('footage');
        const part = Array.isArray(args.part) && args.part.length === 4 ? args.part.map((value) => Math.min(100, Math.max(0, Number(value) || 0)) / 100) : null;
        // Even numbers, because a video can't be cut between two pixels of its colour.
        const piece = part ? `crop=max(8\\,floor(iw*${part[2]}/2)*2):max(8\\,floor(ih*${part[3]}/2)*2):floor(iw*${part[0]}/2)*2:floor(ih*${part[1]}/2)*2` : '';
        if (piece && assetKind(path) === 'image') {
          const rel = film.freeName(`${stem}.png`);
          await ffmpeg(['-i', path, '-frames:v', '1', '-vf', piece, film.path(rel)], { signal });
          await shrink(film.path(rel), out, 900);
          return { text: `${await describeFile(film, rel)} is in the film.`, images: [out], say: { title: `Cut ${basename(rel)} out of ${basename(path)}` } };
        }
        if (args.still !== undefined) {
          const rel = film.freeName(`${stem}.png`);
          await ffmpeg(['-ss', String(Math.max(0, num(args.still) ?? 0)), '-i', path, '-frames:v', '1', ...(piece ? ['-vf', piece] : []), film.path(rel)], { signal });
          await shrink(film.path(rel), out, 900);
          return { text: `${await describeFile(film, rel)} is in the film.`, images: [out], say: { title: `Took the frame at ${round(num(args.still) ?? 0)} s` } };
        }
        const from = film.assets.find((one) => film.path(one.path) === path)?.credit;
        if (piece) {
          const cut = join(cache, `piece-${stamp()}.mp4`);
          await mkdir(cache, { recursive: true });
          await ffmpeg(['-i', path, '-vf', piece, '-c:v', 'libx264', '-crf', '14', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'copy', cut], { timeout: 180_000, signal });
          path = cut;
        }
        const kind = text(args.sound) === 'only' ? 'audio' : assetKind(path);
        const rel = film.freeName(`${stem}${kind === 'audio' ? '.wav' : '.mp4'}`);
        const hold = args.hold as { at: number; seconds: number } | undefined;
        const how = {
          from: num(args.from),
          to: num(args.to),
          speed: Array.isArray(args.speed) ? (args.speed as Array<[number, number]>) : num(args.speed),
          reverse: Boolean(args.reverse),
          mirror: Boolean(args.mirror),
          ...(hold ? { hold: { at: Number(hold.at), seconds: Number(hold.seconds) } } : {}),
          steady: Boolean(args.steady),
          balance: Boolean(args.balance),
          ...(text(args.match) ? { match: asset(args.match) } : {}),
          look: text(args.look) || undefined,
          shape: text(args.shape) || undefined,
          closer: num(args.closer),
          ...(Array.isArray(args.on) && args.on.length === 2 ? { on: [Number(args.on[0]) / 100, Number(args.on[1]) / 100] as [number, number] } : {}),
          sound: text(args.sound) || undefined,
        };
        const made = await treat(film, path, film.path(rel), how, signal);
        if (kind === 'video' && !piece) {
          await remember(film, rel, path, how);
        }
        if (from) {
          await film.credit(rel, from, '');
        }
        const images: string[] = [];
        if (kind !== 'audio') {
          const count = 8;
          const info = await probe(film.path(rel));
          const frames = await framesAt(film.path(rel), Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * made.seconds), film.own('cache', 'frames'), 480, signal);
          await onBench('sheet', { cells: frames.map((src, i) => ({ src, label: `${(((i + 0.5) / count) * made.seconds).toFixed(1)} s` })), columns: 4, width: 1400, ratio: info?.height ? info.width / info.height : 16 / 9, out });
          images.push(out);
        }
        return { text: `${await describeFile(film, rel)} is ready.${made.notes.length ? ` ${made.notes.join(' ')}` : ''}`, images, say: { title: `Made ${basename(rel)}`, detail: `${round(made.seconds, 1)} s` } };
      },
      { needs: ['file'] },
    ),

    tool(
      'track',
      'Follows something that moves in a video, frame by frame, so that a name, an arrow, a blur or another picture can stick to it. at is the second of the video where it is plain to see, box is where it stands then: left, top, width, height in percent of the picture, snug around something with detail in it (a face, a wheel, a number plate, a logo), not around sky or a bare wall. Look at that frame first (look with file) to read the numbers off. In a scene, kit.follow(tl, \'#label\', \'<name>\', { on: \'#video\' }) puts an element on it.',
      {
        file: { type: 'string', description: 'A video in the film' },
        name: { type: 'string', description: 'One word for what it is: car, face' },
        at: { type: 'number' },
        box: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 },
        from: { type: 'number', description: 'Up to 40 s are followed. Around at, if not given' },
        to: { type: 'number' },
      },
      (args) => `Following the ${text(args.name) || 'thing'}`,
      async (args, signal) => {
        const path = asset(args.file);
        const name = text(args.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'thing';
        const [from, to] = [num(args.from), num(args.to)];
        const made = await track(film, path, name, num(args.at) ?? 0, (args.box as number[]).map(Number) as [number, number, number, number], from !== undefined || to !== undefined ? [from ?? 0, to ?? Infinity] : undefined, signal);
        const frames = await framesAt(path, made.places.map(({ time }) => time), film.own('cache', 'frames'), 640, signal);
        const out = shown('track');
        await onBench('sheet', { cells: frames.map((src, i) => ({ src, label: `${made.places[i].time.toFixed(2)} s`, box: made.places[i].box })), columns: 4, width: 1500, out });
        const lost = made.lost.length ? ` It wasn't to be seen at ${made.lost.map(([a, b]) => `${a}–${b} s`).join(', ')}: what sticks to it is hidden there.` : '';
        return {
          text: `Followed "${name}" from ${round(made.from)} to ${round(made.to)} s of the video. Check in the picture that the frame stays on it; if it slips off, give a snugger box, a better moment, or a shorter stretch.${lost} In a scene: <video id="clip" …> and kit.follow(tl, '#label', '${name}', { on: '#clip', y: -120 }). For a blur over it: an element with backdrop-filter: blur(24px) and { near: 1 }.`,
          images: [out],
          say: { title: `Followed the ${name}`, detail: made.lost.length ? 'lost it for a moment' : undefined },
        };
      },
      { needs: ['file', 'name', 'at', 'box'] },
    ),

    tool(
      'talk',
      'Cuts a video or a recording of somebody who talks, by the words. The first call with only file gives you everything that is said, with numbers; what is in {braces} is an um or a start that was given up. Then call it again with what goes: it takes out ums, repeats and long pauses by itself, plus everything in drop, or puts sentences into another order, and joins the rest where it is quiet. You get a new file, the new times of all words (for captions and for everything that lands on a word) and the joins, where the picture jumps: hide those with a step closer on the cut, a cutaway, or let them be a style.',
      {
        file: { type: 'string' },
        name: { type: 'string' },
        drop: { type: 'array', items: { type: 'string' }, maxItems: 80, description: 'What goes: numbers of words like "34-51", or the words themselves' },
        order: { type: 'array', items: { type: 'string' }, maxItems: 60, description: 'Only these stretches, in this order: ["120-141", "0-33"]' },
        gap: { type: 'number', description: 'Seconds of silence left between sentences: 0.15 to 0.25 for a short, 0.3 to 0.5 for a calm film. 0.22 if not given' },
        keep_ums: { type: 'boolean' },
        language: { type: 'string', description: 'Two letters, if it is known' },
      },
      (args) => (args.drop || args.order || args.gap !== undefined || text(args.name) ? `Cutting ${basename(text(args.file))} by its words` : `Reading what is said in ${basename(text(args.file))}`),
      async (args, signal) => {
        const path = asset(args.file);
        const language = text(args.language) || 'auto';
        const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);
        if (!args.drop && !args.order && args.gap === undefined && !text(args.name)) {
          const words = await wordsOf(film, path, language, signal);
          return { text: `${plural(words.length, 'word')} in ${round(words.at(-1)?.end ?? 0)} s:\n${numbered(words).slice(0, 14_000)}`, say: { title: `Read ${plural(words.length, 'word')}` } };
        }
        const kind = assetKind(path);
        const rel = film.freeName(`${text(args.name) || `${basename(path, extname(path))}-talk`}${kind === 'audio' ? '.wav' : '.mp4'}`);
        const made = await talk(film, path, film.path(rel), { drop: list(args.drop), order: list(args.order), gap: num(args.gap), tidy: !args.keep_ums, language }, signal);
        await film.learnSound(rel, { role: 'voice', speech: spansOf(made.words), words: clocked(made.words) });
        const { fillers, repeats, pauses } = made.said;
        const out = made.joins.length ? [plural(fillers, 'um'), plural(repeats, 'repeated word'), plural(pauses, 'long pause')].join(', ') : 'nothing';
        return {
          text: `${rel}: ${round(made.was)} s became ${made.seconds} s (out by itself: ${out}).\nThe picture jumps at ${made.joins.join(', ') || 'no moment'}.\nWords now: ${wordTimes(made.words)}`,
          say: { title: `Cut ${round(made.was, 1)} s to ${round(made.seconds, 1)} s`, detail: out },
        };
      },
      { needs: ['file'] },
    ),

    tool(
      'depth',
      'Works out how far away everything in a photo is. With that kit.shot can move a camera through the still picture, put parts of it out of focus, shine lamps on it and set type behind what is near. Painted shots have it already.',
      { image: { type: 'string' } },
      (args) => `Measuring the depth of ${basename(text(args.image))}`,
      async (args) => {
        if (!hasStone('depth')) {
          throw new Error('Depth isn\'t here yet. Ask the person to get it from the Tools panel in Motion (68 MB, once).');
        }
        const path = asset(args.image);
        const rel = film.freeName(`${basename(path, extname(path))}-depth.webp`);
        await onBench('depth', { src: path, out: film.path(rel) });
        const out = shown('depth');
        await onBench('sheet', { cells: [{ src: path, label: 'photo' }, { src: film.path(rel), label: 'depth: white is near' }], columns: 2, width: 1200, out });
        return {
          text: `${rel} is ready. In a scene: <div id="view" class="kit-shot"><img src="${film.rel(path)}"><img src="${rel}"></div> and const view = kit.shot(tl, '#view', { zoom: 1.06 }); view.to(0, { slide: 2.5, zoom: 1.14, seconds: 4, ease: 'sine.inOut' }).`,
          images: [out],
          say: { title: 'Measured the depth' },
        };
      },
      { needs: ['image'] },
    ),

    tool(
      'capture',
      'Photographs a web page for the film, or films a smooth scroll through it (scroll: seconds), or uses it and films that (steps): the pointer goes there, clicks, types, and every frame is drawn, so it is as smooth as the app itself, and you hear what happened when and where. That is how a web app is shown in a film. Works with an app that runs on this computer too (http://localhost:…). selector takes one element, full the whole page. width under 700 gives the phone version. Nobody is signed in there. For product films show the real product, never a drawing of it.',
      {
        url: { type: 'string' },
        name: { type: 'string' },
        width: { type: 'integer' },
        height: { type: 'integer' },
        full: { type: 'boolean' },
        selector: { type: 'string' },
        dark: { type: 'boolean' },
        wait: { type: 'number', description: 'Extra seconds for the page to settle' },
        scroll: { type: 'number', description: 'Film a scroll that takes this many seconds' },
        steps: {
          type: 'array',
          maxItems: 24,
          description: 'Use the page and film it. Five to fifteen seconds that show one thing, from the first click to the result',
          items: {
            type: 'object',
            properties: {
              do: { type: 'string', enum: ['click', 'type', 'press', 'hover', 'drag', 'scroll', 'wait'] },
              on: { type: 'string', description: 'What it is done to: the words one reads on it, or a selector' },
              at: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'Instead of on, where there are no words (a drawing, a map): across and down in percent of what is seen' },
              to: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'drag: where to, in percent' },
              text: { type: 'string', description: 'What is typed, or for press: enter, tab, escape, down, ctrl+k …' },
              by: { type: 'number', description: 'scroll: how far, in pixels' },
              seconds: { type: 'number' },
            },
            required: ['do'],
          },
        },
        fps: { type: 'integer', description: 'With steps: 60 when you want to slow it down. 30 if not given' },
      },
      (args) => `${Array.isArray(args.steps) && args.steps.length ? 'Using and filming' : args.scroll ? 'Filming' : 'Photographing'} ${text(args.url).replace(/^https?:\/\//, '').slice(0, 60)}`,
      async (args, signal) => {
        const url = text(args.url);
        if (Array.isArray(args.steps) && args.steps.length) {
          const steps = args.steps.map((step: Record<string, unknown>): Step => ({ do: text(step.do) as Step['do'], on: text(step.on) || undefined, at: pair(step.at), to: pair(step.to), text: typeof step.text === 'string' ? step.text : undefined, by: num(step.by), seconds: num(step.seconds) }));
          const made = await walk(film, { url, name: text(args.name) || 'walk', width: num(args.width), height: num(args.height), dark: Boolean(args.dark), wait: num(args.wait), fps: num(args.fps), steps }, signal);
          const out = shown('page');
          const moments = made.done.length ? made.done.slice(0, 7).map(({ at }) => Math.min(made.seconds - 0.05, at + 0.35)) : [0.2];
          const frames = await framesAt(film.path(made.rel), [...moments, made.seconds - 0.1], film.own('cache', 'frames'), 640, signal);
          await onBench('sheet', { cells: frames.map((src, i) => ({ src, label: made.done[i] && i < moments.length ? `${made.done[i].at} s ${made.done[i].do} ${made.done[i].what}`.slice(0, 44) : 'the end' })), columns: 4, width: 1500, ratio: made.width / made.height, out });
          await film.credit(made.rel, `${made.title || url}, ${new URL(url).hostname}`, url);
          const take = { rel: made.rel, of: made.title || new URL(url).hostname, width: made.width, height: made.height, seconds: made.seconds, done: made.done, hand: [] };
          await keepTake(film, take);
          return { text: aboutTake(take), images: [out], say: { title: `Used ${made.title || new URL(url).hostname} and filmed it`, detail: `${round(made.seconds, 1)} s, ${plural(made.done.length, 'step')}` } };
        }
        const made = await capture(film, { url, name: text(args.name) || 'page', width: num(args.width), height: num(args.height), full: Boolean(args.full), selector: text(args.selector) || undefined, dark: Boolean(args.dark), wait: num(args.wait), scroll: num(args.scroll) }, signal);
        const out = shown('page');
        if (args.scroll) {
          const seconds = Number(args.scroll);
          const frames = await framesAt(film.path(made.rel), [0.05, 0.35, 0.65, 0.95].map((share) => share * seconds), film.own('cache', 'frames'), 640, signal);
          await onBench('sheet', { cells: frames.map((src) => ({ src, label: '' })), columns: 4, ratio: made.width / made.height, out });
        } else {
          await onBench('sheet', { cells: [{ src: film.path(made.rel), label: made.title }], width: 1200, ratio: Math.max(0.5, made.width / made.height), contain: true, out });
        }
        await film.credit(made.rel, `${made.title || url}, ${new URL(url).hostname}`, url);
        return { text: `${made.rel} (${made.width}×${made.height}) shows "${made.title}".`, images: [out], say: { title: `${args.scroll ? 'Filmed' : 'Photographed'} ${new URL(url).hostname}` } };
      },
      { needs: ['url'], outside: true },
    ),

    tool(
      'speak',
      `Speaks a text as narration, offline, in English, and tells you when every word starts, so pictures can land on words. Voices: ${Object.entries(VOICES).map(([name, [, about]]) => `${name} (${about})`).join('; ')}. Write for the ear: short sentences, commas for breath, a new line for a longer pause. Names it can't know can be spelled by sound: [Rout](/ɹˈWt/). Make the voice first and build the picture on its times. Where a Sound studio is ready, brief gets a voice that acts instead: say who speaks and how ("a dry, amused man in his fifties, close to the microphone"); it takes a minute or three and counts against the person's ChatGPT plan. That way it speaks other languages too, with a new voice that is kept in the person's ChatGPT account: ask them first, then set new_voice.`,
      {
        text: { type: 'string' },
        voice: { type: 'string', enum: Object.keys(VOICES) },
        speed: { type: 'number', description: '1 is normal, 1.08 to 1.15 for brisk edits' },
        name: { type: 'string' },
        brief: { type: 'string', description: 'For the Sound studio: who speaks, and how' },
        language: { type: 'string', description: 'With brief: two letters, en if not given' },
        new_voice: { type: 'boolean', description: 'With brief: the person said yes to a new voice in their account' },
        verbatim: { type: 'boolean', description: 'The person wrote these words themselves, and they stay as they are' },
      },
      (args) => `Speaking: “${text(args.text).slice(0, 60)}${text(args.text).length > 60 ? '…' : ''}”`,
      async (args, signal) => {
        const slip = args.verbatim === true ? '' : aboutScript(text(args.text));
        if (slip) {
          throw new Error(`Not spoken yet. ${slip} If the person wrote it like this word for word, say verbatim: true.`);
        }
        if (text(args.brief)) {
          const words = text(args.text);
          const language = text(args.language).slice(0, 2).toLowerCase() || 'en';
          if (language !== 'en' && !args.new_voice) {
            throw new Error('The studio\'s ready-made voices speak English. Another language needs a new voice, which is kept in the person\'s ChatGPT account. Ask them (ask), then set new_voice.');
          }
          const seconds = Math.ceil(words.split(/\s+/).length / 2.3 + 2);
          if (seconds > 110) {
            throw new Error('That is too long for one take. Make it in parts of about a minute, cut between sentences.');
          }
          const rel = film.freeName(`${text(args.name) || 'voice'}.wav`);
          const raw = film.own('cache', `take-${stamp()}.wav`);
          await inStudio({ kind: 'voice', brief: text(args.brief), words, seconds, newVoice: Boolean(args.new_voice) }, raw, signal);
          await mkdir(dirname(film.path(rel)), { recursive: true });
          const level = 'loudnorm=I=-16:TP=-1.5:LRA=9';
          const quiet = 'silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.06';
          await ffmpeg(['-i', raw, '-af', `${level},${quiet},areverse,${quiet.replace('0.06', '0.2')},areverse`, '-ar', '48000', film.path(rel)], { signal });
          if (((await probe(film.path(rel)))?.duration ?? 0) < 0.4) {
            throw new Error(`The studio sent silence. What came is in ${raw}. Try once more, or use one of the narrators.`);
          }
          await rm(raw, { force: true });
          await film.credit(rel, 'Spoken for this film by a voice from the ChatGPT plan of its maker', '');
          const heard = earsFor(language) ? alignTo(words, await transcribe(film.path(rel), cache, language, signal).catch(() => [] as Word[])) : [];
          const length = (await probe(film.path(rel)))?.duration ?? 0;
          await film.learnSound(rel, { role: 'voice', speech: heard.length ? spansOf(heard) : [[0, length]], words: heard.length ? clocked(heard) : spreadOver([{ text: words, start: 0.06, end: length - 0.2 }]) });
          return {
            text: `${rel} is ${round(length)} s long.\n${heard.length ? `Every word with its start:\n${wordTimes(heard)}` : 'Rout couldn\'t write down when each word comes: Ears for this language isn\'t here (Tools panel in Motion).'}\n\nPut it on the timeline with timeline (op add, src ${rel}, start …).`,
            say: { title: `Recorded ${round(length)} s of narration`, detail: words.slice(0, 240) },
          };
        }
        if (!hasStone('voice')) {
          throw new Error('Voices isn\'t here yet. Ask the person to get it from the Tools panel in Motion (121 MB, once).');
        }
        const voice = VOICES[text(args.voice) || 'narrator'] ?? VOICES.narrator;
        const rel = film.freeName(`${text(args.name) || 'voice'}.wav`);
        const raw = film.own('cache', `voice-${stamp()}.wav`);
        const made = await onBench<{ seconds: number; unknown: string[]; lines: Word[]; words: Word[] }>('speak', { text: text(args.text), name: voice[0], speed: Math.min(1.5, Math.max(0.6, num(args.speed) ?? 1)), out: raw });
        await mkdir(dirname(film.path(rel)), { recursive: true });
        // A little like a studio: no rumble, some presence, even level.
        await ffmpeg(['-i', raw, '-af', 'highpass=f=75,equalizer=f=220:t=q:w=1:g=-1.5,equalizer=f=3400:t=q:w=1.1:g=2.2,equalizer=f=9500:t=q:w=0.8:g=2,acompressor=threshold=-20dB:ratio=2.6:attack=8:release=120,loudnorm=I=-16:TP=-1.5:LRA=9', '-ar', '48000', film.path(rel)], { signal });
        await rm(raw, { force: true });
        // The voice knows when it says what. Nobody has to listen for it.
        const heard = alignTo(text(args.text), made.words);
        await film.learnSound(rel, { role: 'voice', speech: spansOf(heard.length ? heard : made.lines), words: heard.length ? clocked(heard) : spreadOver(made.lines) });
        const times = heard.length ? `Every word with its start:\n${wordTimes(heard)}` : `Lines:\n${made.lines.map((line) => `${line.start.toFixed(2)}–${line.end.toFixed(2)}  ${line.text}`).join('\n')}`;
        return {
          text: `${rel} is ${round(made.seconds)} s long.${made.unknown.length ? ` Not in the dictionary, said as spelled: ${made.unknown.join(', ')}. If a word matters, spell it by sound.` : ''}\n${times}\n\nPut it on the timeline with timeline (op add, src ${rel}, start …).`,
          say: { title: `Spoke ${round(made.seconds)} s of narration`, detail: text(args.text).slice(0, 240) },
        };
      },
      { needs: ['text'] },
    ),

    tool(
      'sound',
      `Makes a sound effect of exactly the length you need and tells you when it lands, so you can put that instant on the frame where the thing happens. from takes a recorded one instead, by its id from find (s4) or its file: real recordings beat made ones for things you can touch. Kinds: ${Object.entries(EFFECTS).map(([name, { about }]) => `${name} (${about})`).join('; ')}. power 0.2 to 1.2, pitch 0.5 to 2. at puts it on the timeline right away, landing at that second. For a sound none of these is (a crowd gasps, a kettle boils, a door in a church) and where a Sound studio is ready: brief instead of kind, in words, with seconds. That takes a minute or two and counts against the person's ChatGPT plan.`,
      {
        from: { type: 'string', description: 'A sound from find, or a file of the film' },
        brief: { type: 'string', description: 'What the Sound studio should record' },
        kind: { type: 'string', enum: Object.keys(EFFECTS) },
        seconds: { type: 'number' },
        power: { type: 'number' },
        pitch: { type: 'number' },
        at: { type: 'array', items: { type: 'number' }, maxItems: 24, description: 'Moments of the film it should land on' },
        take: { type: 'integer', description: 'Of a recording that has the thing on it several times, the how manieth' },
        volume: { type: 'number', description: 'On the timeline, 0.5 if not given' },
        name: { type: 'string' },
      },
      (args) => (text(args.from) ? `Placing a sound: ${finds.get(text(args.from))?.title ?? basename(text(args.from))}` : text(args.kind) ? `Making a ${text(args.kind)}` : `Recording a sound: ${text(args.brief).slice(0, 60)}`),
      async (args, signal) => {
        const kind = text(args.kind) || text(args.name) || finds.get(text(args.from))?.title || 'sound';
        let made: { seconds: number; lands?: number };
        let rel: string;
        let heard = '';
        /** When a recording is at its loudest for the first time. */
        const heardAt = async (): Promise<{ seconds: number; lands: number }> => {
          const wave = await samples(film.path(rel), 4000);
          const loudest = wave.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
          return { seconds: wave.length / 4000, lands: round(wave.findIndex((value) => Math.abs(value) >= loudest * 0.7) / 4000, 3) };
        };
        if (text(args.from)) {
          const from = finds.get(text(args.from));
          const name = text(args.name) || from?.name || '';
          rel = from ? await bringUrl(film, from.url, name.slice(0, 48), from.credit, from.page, undefined, signal) : text(args.from).replace(/^\/+/, '');
          let wave = await samples(asset(rel), 4000);
          const slate = from && ANNOUNCED.test(from.url) ? afterSlate(wave, 4000) : 0;
          if (slate) {
            const tape = film.freeName(`${basename(rel, extname(rel))}-tape.wav`);
            await ffmpeg(['-ss', String(slate), '-i', film.path(rel), film.path(tape)], { signal });
            await film.credit(tape, from?.credit ?? '', from?.page ?? '');
            await rm(film.path(rel), { force: true });
            [rel, wave] = [tape, wave.slice(Math.round(slate * 4000))];
          }
          // On a tape from a studio the same thing is heard several times. One of them is wanted, or a stretch of what goes on and on.
          const takes = takesOn(wave, 4000);
          const loudest = Math.max(...takes.map(({ loud }) => loud));
          const which = Math.min(takes.length, Math.max(1, Math.round(num(args.take) ?? takes.findIndex(({ loud }) => loud > loudest - 4) + 1)));
          const { from: begin, to: end } = takes[which - 1] ?? { from: 0, to: wave.length / 4000 };
          const long = Math.min(end - begin, num(args.seconds) ?? end - begin);
          // Every tape was recorded as loud as it was. Here they all come as loud as what Rout makes itself.
          const gain = Number.isFinite(loudest) ? Math.min(26, Math.max(-8, -12 - (takes[which - 1]?.loud ?? loudest))) : 0;
          if (takes.length > 1 || long < wave.length / 4000 - 0.2 || Math.abs(gain) > 3) {
            const credit = film.assets.find(({ path }) => path === rel);
            const part = film.freeName(`${basename(rel, extname(rel))}-${takes.length > 1 ? `take${which}` : 'part'}.wav`);
            await ffmpeg(['-ss', String(begin), '-t', String(round(long, 3)), '-i', film.path(rel), '-af', `volume=${round(gain, 1)}dB,alimiter=limit=0.89:level=false,afade=t=in:d=0.006,afade=t=out:st=${Math.max(0, round(long - 0.08, 3))}:d=0.08`, '-ar', '48000', film.path(part)], { signal });
            await film.credit(part, from?.credit ?? credit?.credit ?? '', from?.page ?? '');
            heard = takes.length > 1 ? ` The tape (${rel}) has it ${takes.length} times: ${takes.slice(0, 12).map((one, i) => `${i + 1} at ${one.from}–${one.to} s`).join(', ')}. This is ${which}; take picks another.` : '';
            rel = part;
          }
          made = await heardAt();
        } else if (text(args.kind)) {
          const effect = await makeEffect(kind, { seconds: num(args.seconds), power: num(args.power), pitch: num(args.pitch), seed: nextFind++ });
          rel = await save(effect.wav, `${text(args.name) || kind}.wav`);
          made = effect;
        } else if (text(args.brief)) {
          rel = film.freeName(`${text(args.name) || 'sound'}.wav`);
          await inStudio({ kind: 'effect', brief: text(args.brief), seconds: Math.max(1, num(args.seconds) ?? 3) }, film.path(rel), signal);
          await film.credit(rel, 'Recorded for this film with the ChatGPT plan of its maker', '');
          made = await heardAt();
        } else {
          throw new Error('Say which kind of sound, name a recorded one with from, or describe it with brief.');
        }
        const lands = made.lands ?? 0;
        await film.learnSound(rel, { role: made.seconds > 6 && /air|static/.test(kind) ? 'place' : 'effect', kind, speech: [] });
        const at = Array.isArray(args.at) ? args.at.map(Number).filter(Number.isFinite) : [];
        if (at.length) {
          await film.edit(
            at.map((time) => {
              const start = Math.max(0, time - lands);
              return { op: 'add' as const, src: rel, start: round(start, 3), duration: round(made.seconds, 3), volume: num(args.volume) ?? 0.5, ...(time < lands ? { from: round(lands - time, 3) } : {}) };
            }),
            'agent',
            `Added ${kind}`,
          );
        }
        return { text: `${rel}: ${round(made.seconds)} s, lands ${lands} s after its start.${at.length ? ` It's on the timeline, landing at ${at.map((time) => round(time)).join(', ')} s.` : ` To land at a moment, start it ${lands} s before.`}${heard}`, say: { title: `Made a ${kind}`, detail: at.length ? `lands at ${at.map((time) => `${round(time)} s`).join(', ')}` : undefined } };
      },
    ),

    tool(
      'music',
      `Writes and plays music made for this film: no licence, any length. Styles: ${Object.entries(STYLES).map(([name, { about, bpm }]) => `${name} (${bpm} bpm; ${about})`).join('; ')}. energy says how full it is over time, like [[0,0.2],[8,0.9],[20,0.5]]: a jump is heard as a drop, with a rise before it. moments are seconds where a bar should start (a reveal, the drop): the tempo is fitted to them. It answers with the bars it got: put cuts on those. Or write it yourself with score: {"bpm":100,"sections":[{"bars":4,"chords":"Dm Bb F C","parts":{"kick":"x...x...x...x...","piano":"1+3+5 - - - 8 - - -","bass":"1 . 1 . 5 . 8 ."}}]}; drums are 16 steps (x hit, X hard, o soft), notes are tones of the chord (1 3 5 7 8 9) or names (d4), "-" holds, "." rests, "|" separates bars. Every track's score is saved next to it, so you can change one part and play it again. Where a Sound studio is ready, brief has real music recorded instead, and that is what a finished film should have: say it in words, with the tempo, the mood, the instruments and what changes at which second ("118 bpm, dry rim taps and rubbery electric bass, plenty of air for a voice; stops dead at 19 s, then one warm chord"). It takes one to three minutes and counts against the person's ChatGPT plan, so order it once, when the length of the film is certain, and go on with the pictures meanwhile.`,
      {
        brief: { type: 'string', description: 'What the Sound studio should record' },
        style: { type: 'string', enum: Object.keys(STYLES) },
        seconds: { type: 'number' },
        bpm: { type: 'number' },
        energy: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } },
        moments: { type: 'array', items: { type: 'number' }, maxItems: 8 },
        variation: { type: 'integer', description: 'Another number, another tune' },
        verbatim: { type: 'boolean', description: 'The person asked for it in these words' },
        score: { type: 'object' },
        name: { type: 'string' },
      },
      (args) => (text(args.brief) ? 'Recording the music' : args.score ? 'Playing a score' : `Writing music: ${text(args.style) || 'documentary'}`),
      async (args, signal) => {
        const seconds = num(args.seconds) ?? film.timeline?.duration ?? 20;
        const worn = text(args.brief) && args.verbatim !== true ? wornMusic(text(args.brief)) : '';
        if (worn) {
          throw new Error(`Not recorded yet. “${worn}” is the music of every advert nobody has watched. What does it sound like where this film plays: which two or three instruments, which room, how fast, and what happens at the peak? If the person asked for it in that word, say verbatim: true.`);
        }
        if (text(args.brief)) {
          const rel = film.freeName(`${text(args.name) || 'music'}.wav`);
          const path = film.path(rel);
          await inStudio({ kind: 'music', brief: text(args.brief), seconds }, path, signal);
          await film.learnSound(rel, { role: 'music', speech: [] });
          await film.credit(rel, 'Recorded for this film with the ChatGPT plan of its maker', '');
          const [level, beat, info] = await Promise.all([loudness(path), beatsOf(path, cache), probe(path)]);
          const hits = beat.hits.toSorted((a, b) => b.strength - a.strength).slice(0, 16).sort((a, b) => a.time - b.time);
          return {
            text: `${rel}: ${round(info?.duration ?? seconds)} s, ${level.lufs ?? '?'} LUFS${beat.bpm ? `, ${beat.bpm} bpm. Beats at ${beat.beats.slice(0, 80).map((time) => time.toFixed(2)).join(' ')}` : ', no steady beat'}.${hits.length ? `\nStrongest hits: ${hits.map((hit) => hit.time.toFixed(2)).join(' ')}` : ''}${level.silences.length ? `\nSilent: ${level.silences.slice(0, 12).map(([start, end]) => `${start}–${end}`).join(', ')}` : ''}\nThe studio keeps the order of what you asked for, not the second. See where its turns really are and move the cuts there, or cut the track so that they fit. Listen to it (listen, with hear if you can) before you call it good; mix gives it its level and has it step back under the voice.`,
            say: { title: `Recorded ${round(info?.duration ?? seconds, 1)} s of music`, detail: `${beat.bpm ? `${beat.bpm} bpm · ` : ''}${text(args.brief).slice(0, 200)}` },
          };
        }
        const made = args.score
          ? await playScore(args.score as unknown as Score, num(args.seconds))
          : await makeTrack({ style: text(args.style) || 'documentary', seconds, bpm: num(args.bpm), energy: args.energy as Array<[number, number]> | undefined, moments: args.moments as number[] | undefined, seed: num(args.variation) ?? 1 });
        const rel = await save(made.wav, `${text(args.name) || 'music'}.wav`);
        await film.learnSound(rel, { role: 'music', speech: [] });
        const score = (args.score as Score | undefined) ?? made.score;
        const notes = rel.replace(/\.wav$/, '.score.json');
        await writeFile(film.path(notes), JSON.stringify(score, null, 1));
        const missed = (made.missed ?? []).map(({ moment, bar }) => (Math.abs(moment - bar) < 0.02 ? `${moment} s is on a bar` : `${moment} s got the bar at ${bar} s: move that cut there`));
        return {
          text: `${rel}: ${round(made.seconds)} s at ${made.bpm} bpm.${missed.length ? ` ${missed.join('; ')}.` : ''}\nBars start at ${(made.bars ?? []).slice(0, 80).map((time) => time.toFixed(2)).join(' ')}. A beat is ${round(60 / (made.bpm ?? 100), 3)} s.\nIts score is in ${notes}.\nmix gives it its level and has it step back under the voice.`,
          say: { title: `Wrote ${round(made.seconds, 1)} s of music`, detail: `${text(args.style) || 'own score'} · ${made.bpm} bpm` },
        };
      },
    ),

    tool(
      'mix',
      `The mixing desk. Without anything it gives every sound its level (voices even, music under them that steps back by itself while somebody speaks and comes up in the pauses, places far behind, no hit too hot) and measures whether every line can be understood. Do that once all sounds are on the timeline, and again at the end. sounds does things to single ones, by id, or to all "music", "voice", "effect" or "place". like, what it goes through before it's heard: ${Object.entries(THROUGH).map(([name, { about }]) => `${name} (${about})`).join('; ')}. moves, at seconds of the film: ${Object.entries(MOVES).map(([name, about]) => `${name} (${about})`).join('; ')}. This is where sound tells the story: the music goes dull when he hears the news and opens on the cut, everything is gone before the punchline, a memory speaks from a church. What you set stays on the clip, moves with it, and makes room by itself again when a voice is moved.`,
      {
        sounds: {
          type: 'array',
          maxItems: 24,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'A clip on the timeline, or music, voice, effect, place for all of them' },
              like: { type: 'string', enum: [...Object.keys(THROUGH), 'none'] },
              amount: { type: 'number', description: 'How much of it, 0 to 1. For rooms, echo, next room, deep and tiny' },
              room: { type: 'number', description: 'How far it steps back while somebody speaks, in dB. 12 for music if not given, 0 for not at all' },
              volume: { type: 'number' },
              role: { type: 'string', enum: [...ROLES], description: 'If Rout took it for something else' },
              moves: {
                type: 'array',
                maxItems: 24,
                description: 'All its moves; an empty list takes them away',
                items: { type: 'object', properties: { at: { type: 'number', description: 'Second of the film' }, do: { type: 'string', enum: Object.keys(MOVES) }, for: { type: 'number', description: 'How long, in seconds' }, by: { type: 'number', description: 'dB, for dip and swell' } }, required: ['at', 'do'] },
              },
            },
            required: ['id'],
          },
        },
        balance: { type: 'boolean', description: 'Set all levels as well, when sounds is given' },
      },
      (args) => (Array.isArray(args.sounds) && args.sounds.length ? `At the mixing desk: ${(args.sounds as Array<Record<string, unknown>>).map((one) => text(one.id)).join(', ')}` : 'Mixing the sound'),
      async (args, signal) => {
        if (!soundClips(film).length) {
          return { text: 'The film is silent: there is no sound on the timeline yet.', say: { title: 'The film is silent' } };
        }
        const wishes = (Array.isArray(args.sounds) ? args.sounds : []) as Array<Record<string, unknown>>;
        const did: string[] = [];
        for (const wish of wishes) {
          const id = text(wish.id);
          const all = await seats(film, signal);
          const chosen = all.filter(({ clip, role }) => clip.id === id || role === id);
          if (!chosen.length) {
            throw new Error(`No sound is called "${id}". There are:\n${seatsInWords(all)}`);
          }
          for (const { clip, role } of chosen) {
            const moves = Array.isArray(wish.moves) ? (wish.moves as SoundMove[]).map((move) => ({ ...move, at: round(Number(move.at) - clip.start, 3) })) : clip.mix?.moves;
            const like = text(wish.like) || clip.mix?.like;
            const plan: SoundPlan = { ...clip.mix, role: (text(wish.role) || role) as SoundPlan['role'], ...(num(wish.room) !== undefined ? { room: num(wish.room) } : {}), ...(num(wish.amount) !== undefined ? { amount: num(wish.amount) } : {}), like: like === 'none' ? undefined : like, moves };
            const stops = (moves ?? []).filter((move) => move.do === 'stop').map((move) => round(clip.start + move.at, 3));
            const old = (film.timeline?.clips ?? []).filter((other) => other.id.startsWith(`${clip.id}-stop-`)).map((other) => other.id);
            const wanted = new Set(stops.map((at) => stopName(clip.id, at)));
            const added = await Promise.all(stops.filter((at) => !old.includes(stopName(clip.id, at))).map((at) => stopped(film, clip, at)));
            await film.edit(
              [{ op: 'sound', id: clip.id, plan }, ...(num(wish.volume) !== undefined ? [{ op: 'set' as const, id: clip.id, volume: num(wish.volume) }] : []), ...old.filter((name) => !wanted.has(name)).map((name) => ({ op: 'remove' as const, id: name })), ...added],
              'agent',
              'Mixed the sound',
            );
            const now = film.timeline?.clips.find((other) => other.id === clip.id)?.mix;
            did.push(`${clip.id}: ${now ? planInWords(now, clip.start) || 'as it is' : 'as it is'}`);
          }
        }
        if (!wishes.length || args.balance === true) {
          const { edits } = await balanced(film, signal);
          if (edits.length) {
            await film.edit(edits, 'agent', 'Mixed the sound');
          }
          did.push(edits.length ? `Levels set for ${new Set(edits.map((edit) => ('id' in edit ? edit.id : ''))).size} sounds.` : 'The levels were right already.');
        }
        const all = await seats(film, signal);
        const path = (await mixdown(film, join(cache, 'mix.wav'), signal)) as string;
        const [level, lines] = await Promise.all([loudness(path), engineReady() ? clarity(film, all, signal) : Promise.resolve([])]);
        const hidden = lines.filter(({ over }) => over < HEARD);
        const out = shown('mix');
        const length = film.timeline?.duration ?? 1;
        await onBench('strip', { frames: [], from: 0, to: length, peaks: await peaks(path, cache), perSecond: PEAKS_PER_SECOND, words: [], beats: [], cuts: (film.timeline?.clips ?? []).filter((clip) => clip.kind === 'scene' && clip.start > 0).map((clip) => clip.start), out });
        return {
          text: [
            did.join('\n'),
            seatsInWords(all),
            `Together: ${level.lufs ?? '?'} LUFS, highest peak ${level.peak ?? '?'} dB. Rout brings the finished file to -14 by itself.`,
            lines.length ? (hidden.length ? `Hard to understand, because something else is about as loud: ${hidden.map(({ start, end, over }) => `${start}–${end} s (only ${over} dB above the rest)`).join(', ')}. Take down what plays there, or move it off the words.` : `Every line stands clear of the rest, by ${Math.min(...lines.map(({ over }) => over))} dB or more.`) : '',
          ].filter(Boolean).join('\n\n'),
          images: [out],
          say: { title: did.length === 1 && !wishes.length ? 'Mixed the sound' : 'Worked at the mixing desk', detail: wishes.length ? did.join(' · ').slice(0, 200) : `${all.length} sounds${hidden.length ? `, ${hidden.length} lines hard to hear` : ''}` },
        };
      },
      { looks: true },
    ),

    tool(
      'model',
      'A thing in three dimensions for a studio (kit.stage, guide 3d), built from a script (guide model) within seconds and shown to you from four sides with the names of its parts. The script is Sculta-Pipe: every name = … in it is a part that can be moved, pulled apart and given a picture. To change a model, give changes instead: a piece of its script and what it becomes. With file alone it shows you a model that is in the film already, from find 3d for example, and tells you its parts. With file and draw it makes a picture of it with nothing behind it, for a page without a studio: seen from turn and tilt, in a paint (ink, flat with your colours and lines, clay, palette, own), so that every picture in a drawn film comes from one hand. With topic alone it says more about the language: patterns, deform, curves, uv, scene, stdlib, limits.',
      {
        name: { type: 'string', description: 'One word. The model becomes assets/<name>.glb' },
        script: { type: 'string' },
        changes: { type: 'array', maxItems: 40, items: { type: 'object', properties: { find: { type: 'string' }, with: { type: 'string' } }, required: ['find', 'with'] } },
        file: { type: 'string', description: 'A .glb or .gltf in the film' },
        pieces: { type: 'integer', minimum: 2, maximum: 40, description: 'With file, for one that is in one piece: into how many it is taken at most' },
        draw: { type: 'string', description: 'With file: the name of the picture, which becomes assets/<name>.png' },
        paint: { type: 'object', description: 'With draw: {"name":"flat","colors":["#16324f","#2f6f9f","#f7c873","#fff6e0"],"lines":"#10263c","thick":3}', properties: { name: { type: 'string' }, color: { type: 'string' }, colors: { type: 'array', items: { type: 'string' } }, lines: { type: 'string' }, thick: { type: 'number' } }, required: ['name'] },
        turn: { type: 'number', description: 'With draw: 0 is from the front, 90 from the right' },
        tilt: { type: 'number' },
        topic: { type: 'string', enum: ['patterns', 'deform', 'curves', 'uv', 'scene', 'stdlib', 'limits'] },
      },
      (args) => (text(args.topic) && !args.script ? 'Looking up how shapes are made' : text(args.draw) ? `Drawing ${text(args.draw)}` : text(args.file) ? `Looking at ${basename(text(args.file))}` : `Building a model: ${text(args.name)}`),
      async (args) => {
        const out = shown('model');
        if (text(args.file) && text(args.draw)) {
          const paint = args.paint as Painted | undefined;
          const made = await portray(film, text(args.file).replace(/^\/+/, ''), text(args.draw).replace(/^assets\/|\.png$/gi, ''), { paint, turn: num(args.turn), tilt: num(args.tilt), wobble: paint && /ink|flat/.test(paint.name) ? 3 : 0 });
          await onBench('sheet', { cells: [{ src: film.path(made.rel), label: '', checker: true }], width: 760, ratio: Math.min(2.2, Math.max(0.6, made.width / made.height)), out });
          return { text: `${made.rel} is in the film: ${made.width}×${made.height}, nothing behind it.`, images: [out], say: { title: `Drew ${basename(made.rel)}` } };
        }
        if (text(args.file)) {
          const seen = await show(film, text(args.file).replace(/^\/+/, ''), out, { pieces: num(args.pieces) });
          return { text: shapedInWords(seen), images: [out], say: { title: `Looked at ${basename(seen.rel)}`, detail: plural(seen.parts.length, 'part') } };
        }
        if (text(args.topic) && !text(args.script)) {
          return { text: await languageOf(text(args.topic)), say: { title: 'Looked up how shapes are made', detail: text(args.topic) } };
        }
        const name = text(args.name).replace(/^assets\/|\.glb$/gi, '');
        if (!/^[a-z][\w-]*$/i.test(name)) {
          throw new Error('A model is called by one word, like "laptop".');
        }
        const script = text(args.script) || changed(await scriptFor(film, name), args.changes, 'its script');
        if (!script) {
          throw new Error(`There is no script for "${name}" yet. Give one; guide model shows how.`);
        }
        const made = await build(film, name, script, out);
        return { text: shapedInWords(made), images: [out], say: { title: `${text(args.script) ? 'Built' : 'Changed'} the model ${name}`, detail: plural(made.parts.length, 'part') } };
      },
    ),

    tool(
      'blender',
      'Runs a Python script in Blender, unseen, and renders what it builds, with a transparent background. For what a studio (kit.stage, model) can\'t do: cloth, smoke, hair, liquids, things that break. Write the whole scene in script (bpy is there; the scene starts empty; use {film} for the film\'s folder). frames: 1 for a still, more for footage at the film\'s rate. Read guide 3d first: it has a scene that works. Keep it under 150 frames; a frame takes about a second.',
      { script: { type: 'string' }, name: { type: 'string' }, frames: { type: 'integer', minimum: 1, maximum: 300 }, width: { type: 'integer' }, height: { type: 'integer' }, samples: { type: 'integer' } },
      (args) => `Rendering in Blender: ${text(args.name)}`,
      async (args, signal) => {
        const program = await blender();
        if (!program) {
          throw new Error('Blender isn\'t installed on this computer.');
        }
        const folder = film.own('cache', `blender-${stamp()}`);
        await mkdir(folder, { recursive: true });
        const frames = Math.min(300, Math.max(1, num(args.frames) ?? 1));
        const [width, height] = [num(args.width) ?? film.timeline?.width ?? 1920, num(args.height) ?? film.timeline?.height ?? 1080];
        const setup = [
          'import bpy, sys, traceback',
          'bpy.ops.wm.read_factory_settings(use_empty=True)',
          'scene = bpy.context.scene',
          `FILM = ${JSON.stringify(film.root.replace(/\\/g, '/'))}`,
          `FRAMES = ${frames}`,
          'scene.render.fps = 30',
          'scene.frame_start, scene.frame_end = 1, FRAMES',
          `scene.render.resolution_x, scene.render.resolution_y = ${Math.round(width)}, ${Math.round(height)}`,
          'scene.render.resolution_percentage = 100',
          'names = [item.identifier for item in scene.render.bl_rna.properties["engine"].enum_items]',
          'scene.render.engine = next((name for name in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT") if name in names), names[0])',
          'scene.render.film_transparent = True',
          'scene.render.image_settings.file_format = "PNG"',
          'scene.render.image_settings.color_mode = "RGBA"',
          `scene.render.filepath = ${JSON.stringify(`${folder.replace(/\\/g, '/')}/f_`)}`,
          'try:',
          '    code = open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8").read()',
          '    exec(compile(code, "scene.py", "exec"), {"bpy": bpy, "scene": scene, "FILM": FILM, "FRAMES": FRAMES, "__name__": "__main__"})',
          '    if scene.camera is None:',
          '        raise RuntimeError("The scene has no camera: set scene.camera")',
          `    scene.eevee.taa_render_samples = ${Math.min(256, num(args.samples) ?? 48)}`,
          '    bpy.ops.render.render(animation=True)',
          'except Exception:',
          '    traceback.print_exc()',
          '    sys.exit(7)',
        ].join('\n');
        await writeFile(join(folder, 'setup.py'), setup);
        await writeFile(join(folder, 'scene.py'), String(args.script).replaceAll('{film}', film.root.replace(/\\/g, '/')));
        try {
          await must(program, ['-b', '--factory-startup', '--python-exit-code', '7', '--python', join(folder, 'setup.py'), '--', join(folder, 'scene.py')], { timeout: 30 * 60_000, signal }).catch(async (error: Error) => {
            throw new Error(`Blender: ${error.message.replace(/^blender stopped with an error:\s*/i, '')}`);
          });
          const made = (await readdir(folder)).filter((name) => /^f_\d+\.png$/.test(name)).sort();
          if (!made.length) {
            throw new Error('Blender rendered nothing.');
          }
          let rel: string;
          await mkdir(film.path('assets'), { recursive: true });
          if (made.length === 1) {
            rel = film.freeName(`${text(args.name)}.png`);
            await copyFile(join(folder, made[0]), film.path(rel));
          } else {
            rel = film.freeName(`${text(args.name)}.webm`);
            await ffmpeg(['-framerate', '30', '-start_number', String(Number(/\d+/.exec(made[0])?.[0])), '-i', join(folder, `f_%0${/\d+/.exec(made[0])?.[0].length}d.png`), '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-crf', '18', '-b:v', '0', '-g', '15', '-row-mt', '1', film.path(rel)], { timeout: 600_000, signal });
          }
          const out = shown('blender');
          const picks = made.length === 1 ? made : [0, 0.33, 0.66, 1].map((share) => made[Math.round(share * (made.length - 1))]);
          await onBench('sheet', { cells: picks.map((name) => ({ src: join(folder, name), label: made.length > 1 ? `frame ${Number(/\d+/.exec(name)?.[0])}` : '', checker: true })), columns: Math.min(4, picks.length), width: made.length === 1 ? 1000 : 1400, ratio: width / height, out });
          return { text: `${await describeFile(film, rel)} is in the film, transparent where there is nothing.${made.length > 1 ? ` Use it as <video muted playsinline data-start data-duration>.` : ''}`, images: [out], say: { title: `Rendered ${text(args.name)} in Blender`, detail: plural(made.length, 'frame') } };
        } finally {
          await rm(folder, { recursive: true, force: true }).catch(() => undefined);
        }
      },
      { needs: ['script', 'name'] },
    ),

    tool(
      'timeline',
      'Changes what is on the film\'s timeline without touching the rest of index.html. edits is a list: {"op":"add","src":"compositions/map.html","start":4,"duration":3.5} (scenes, footage, pictures, sound: it picks a free lane; volume and from for media), {"op":"move","id":"map","start":5}, {"op":"trim","id":"map","start":5,"duration":2}, {"op":"set","id":"music","volume":0.2,"fadeOut":1.5,"rate":1,"hidden":false,"name":"Music"}, {"op":"remove","id":"map"}, {"op":"split","id":"clip","at":3.2}, {"op":"film","duration":20,"width":1080,"height":1920}. For footage and photos that lie on the timeline themselves, no scene needed: {"op":"shot","id":"clip","move":{"from":[50,50,1],"to":[62,40,1.4],"ease":"sine.inOut"}} is a camera move: the middle of what is seen in percent and how many times closer (at and for in seconds of the clip make it a punch-in on a word; the same from and to is a tighter crop); "look":{"name":"' + Object.keys(LOOKS).join('|') + '","much":0.7,"light":0,"contrast":0.1,"colour":0,"warm":0} its light and colours (-1 to 1); null takes one off. {"op":"join","id":"the later clip","how":"' + Object.keys(JOINS).join('|') + '","seconds":0.5,"dir":"left"} lets it come in over the clip it touches on the same lane, on the same beat as the cut was; how null makes it a cut again. {"op":"speed","id":"clip","points":[[0,1],[0.4,1],[0.55,0.25],[1,0.25]],"keep":true} is a ramp by hand: the speed at shares of its time; with keep it stays as long as it is, so cuts stay on their beats. A plain cut is right nine times out of ten; these are for the tenth. The person has the same controls next to the picture, and what they set stays. The film is as long as what is on it. All or nothing.',
      { edits: { type: 'array', items: { type: 'object' }, minItems: 1, maxItems: 60 } },
      (args) => `Changing the timeline (${plural(Array.isArray(args.edits) ? args.edits.length : 0, 'edit')})`,
      async (args, signal) => {
        const all = (Array.isArray(args.edits) ? args.edits : []) as Array<TimelineEdit | ({ op: 'speed'; id: string } & Speeds)>;
        const edits = all.filter((edit): edit is TimelineEdit => edit.op !== 'speed');
        if (all.some((edit) => 'id' in edit && stage.held?.(film.timeline?.clips.find(({ id }) => id === edit.id)?.src))) {
          throw new Error(`${HELD} Other shots, or other times for them: storyboard again, with all of it.`);
        }
        if (edits.length) {
          await film.edit(edits, 'agent', 'Changed the timeline');
        }
        for (const edit of all) {
          if (edit.op === 'speed') {
            await respeed(film, edit.id, { points: edit.points, keep: edit.keep !== false }, signal, 'agent');
          }
        }
        return { text: await outline(film), say: { title: `Changed the timeline`, detail: all.slice(0, 6).map((edit) => `${edit.op} ${'id' in edit && edit.id ? edit.id : 'src' in edit ? edit.src.split('/').pop() : ''}`).join(', ') } };
      },
      { needs: ['edits'] },
    ),

    tool(
      'render',
      'Writes the finished video into renders/ and shows it to the person. quality: draft (fast, to judge timing), standard, or high for the real thing. Check the film first. Only when they asked for the file or the film is done: they see the film live all the time. pieces: true hands the film to another editing program (DaVinci Resolve, Premiere): a folder with the picture cut into its scenes, voice, music and effects on tracks of their own, and a timeline that opens there.',
      { quality: { type: 'string', enum: ['draft', 'standard', 'high'] }, name: { type: 'string' }, pieces: { type: 'boolean' } },
      (args) => (args.pieces === true ? 'Getting it ready for another editor' : 'Writing the video'),
      async (args, signal) => {
        if (args.pieces === true) {
          const { rel, seconds } = await handOff(film, {}, () => undefined, signal);
          film.reveal(rel);
          return { text: `${rel} is ready, ${round(seconds)} s: the picture in its scenes, the sound on its own tracks, a timeline for DaVinci Resolve and one for Premiere, and a note how to open them. The folder is open in front of the person.`, say: { title: 'Ready for another editor', detail: rel } };
        }
        const made = await writeFilm(film, { quality: (text(args.quality) || 'high') as Quality, name: text(args.name) || undefined }, () => undefined, signal);
        stage.movie(made);
        const level = await loudness(made.path).catch(() => null);
        return { text: `${made.rel} is done: ${round(made.seconds)} s, ${(made.bytes / 1e6).toFixed(1)} MB${level?.lufs ? `, ${level.lufs} LUFS` : ''}. The person sees it in the chat.`, say: { title: 'Wrote the video', detail: made.rel } };
      },
    ),

    tool(
      'storyboard',
      'Puts your plan for the film in front of the person, shot by shot, before you build anything, and tells you what is weak about it. idea: one sentence that makes somebody say "wait, what?", not the topic. dropped: the ideas you had and did not take. thread: what runs through the whole film and changes, on screen or in the ear. Each shot: see is what is in the frame, as something one could photograph, draw or build, not "text" or "icon"; where the voice says something nobody can photograph, it is what one sees instead (craft, group showing). Words that stand in the frame go into see, in quotes. world is where the shot is and what it is made of: a studio in three dimensions (lab, table) is the first choice for whatever one could touch, lines and type the last. things are what stands in it, as you would order them. size is how near it is. words is what is spoken over it. arrives is how it comes in (slams down, camera dives into it, torn open…), different every time. pictures are the names of the pictures it needs, the same names you give to imagine, get or capture: each shows up on the board when it is there. peak marks the one shot the film is made for. A new film of more than ten seconds starts with this, after the voice or music is made, because the times come from there. Improve it until it says it is good, then order all the pictures at once.',
      {
        idea: { type: 'string' },
        dropped: { type: 'array', items: { type: 'string' }, maxItems: 8 },
        thread: { type: 'string' },
        style: { type: 'string', description: 'The style the whole film is cut in, by its name in craft (group style). "own" when it has a manner of its own' },
        drawn: { type: 'boolean', description: 'Only when the person asked for a drawn, flat or 2D film in so many words. Then lines and type may be all of it' },
        shots: {
          type: 'array',
          minItems: 2,
          maxItems: 60,
          items: {
            type: 'object',
            properties: { from: { type: 'number' }, to: { type: 'number' }, see: { type: 'string' }, world: { type: 'string', enum: Object.keys(WORLDS), description: Object.entries(WORLDS).map(([name, about]) => `${name}: ${about}`).join('. ') }, things: { type: 'array', items: { type: 'string' }, description: 'What stands in it that one could touch: "jet engine, cut open", "two balls on a track"' }, size: { type: 'string', enum: ['wide', 'medium', 'close', 'detail'] }, words: { type: 'string' }, arrives: { type: 'string' }, technique: { type: 'string', description: 'What does it, by its name in craft' }, sound: { type: 'string' }, pictures: { type: 'array', items: { type: 'string' } }, peak: { type: 'boolean' } },
            required: ['from', 'to', 'see'],
          },
        },
      },
      (args) => `Drawing the storyboard (${plural(Array.isArray(args.shots) ? args.shots.length : 0, 'shot')})`,
      async (args) => {
        const all = await techniques();
        const families = new Map(all.map((one) => [one.id, one.group]));
        const lost: string[] = [];
        const shots = (args.shots as Array<Record<string, unknown>>).map((shot): BoardShot => {
          const named = text(shot.technique).toLowerCase().trim();
          // A style is for the film, not for one shot.
          const technique = families.get(named) === 'style' ? '' : named;
          if (technique && !families.has(technique)) {
            lost.push(technique);
          }
          return {
            from: round(Number(shot.from) || 0),
            to: round(Number(shot.to) || 0),
            see: text(shot.see).slice(0, 300),
            ...(text(shot.world) in WORLDS ? { world: text(shot.world) as World } : {}),
            ...(Array.isArray(shot.things) && shot.things.length ? { things: shot.things.map((thing) => text(thing).slice(0, 60)).filter(Boolean).slice(0, 6) } : {}),
            ...(/^(wide|medium|close|detail)$/.test(text(shot.size)) ? { size: text(shot.size) as BoardShot['size'] } : {}),
            ...(text(shot.words) ? { words: text(shot.words).slice(0, 300) } : {}),
            ...(text(shot.arrives) ? { arrives: text(shot.arrives).slice(0, 120) } : {}),
            ...(families.has(technique) ? { technique } : {}),
            ...(text(shot.sound) ? { sound: text(shot.sound).slice(0, 120) } : {}),
            ...(Array.isArray(shot.pictures) && shot.pictures.length ? { pictures: shot.pictures.map((name) => text(name).replace(/\.[a-z0-9]+$/i, '')).filter(Boolean).slice(0, 6) } : {}),
            ...(shot.peak === true ? { peak: true } : {}),
          };
        });
        const [idea, thread] = [text(args.idea).slice(0, 240), text(args.thread).slice(0, 240)];
        const wanted = text(args.style).toLowerCase().replace(/^style:/, '').trim();
        const style = all.find((one) => one.style && (one.id === wanted || one.title.toLowerCase() === wanted));
        const manner = style?.style ? { ...style.style, title: style.title, techniques: style.with } : undefined;
        const model = await paceOfReference(film).catch(() => null);
        // The voice is often made before it lies on the timeline. The newest one is the one that is meant.
        const voice = film.spoken.length ? film.spoken : (film.assets.map(({ path }) => film.knownSound(path)).find(({ role, words }) => role === 'voice' && words?.length)?.words ?? []);
        const slow = Math.max(manner?.cut?.[1] ?? 0, model?.middle ?? 0) > 3.6;
        const few = slow ? '' : tooFew(shots, phrasesOf(voice));
        if (few) {
          throw new Error(few);
        }
        stage.board({ shots, ...(idea ? { idea } : {}), ...(thread ? { thread } : {}), ...(style ? { style: style.title } : {}) });
        if (style) {
          await writeFile(film.own('style'), `${style.id}\n`);
        }
        await writeFile(film.own('board.json'), JSON.stringify(shots));
        await (args.drawn === true ? writeFile(film.own('drawn'), '') : rm(film.own('drawn'), { force: true }));
        const dropped = (Array.isArray(args.dropped) ? args.dropped : []).map(text).filter(Boolean);
        const spoken = voice.length > 0 || Boolean(film.timeline?.clips.some((clip) => clip.kind === 'audio' && clip.mix?.role === 'voice'));
        const weak = objections({ shots, idea, thread, dropped, spoken, ...(args.drawn === true ? { drawn: true } : {}) }, model?.middle ?? null, families, manner);
        if (!style && wanted !== 'own' && !model && shots.length >= 5) {
          const near = (await fitting(`${wanted} ${idea} ${thread} ${stage.wish().wish}`, { count: 3, group: 'style' })).map(({ one }) => one);
          const some = (near.length ? near : all.filter((one) => one.style)).slice(0, 6);
          weak.push(`${wanted ? `There is no style called ${wanted}. ` : 'In which style is it cut (style)? Without one, every film comes out the same. '}Look at ${some.map((one) => `${one.id} (${one.feels})`).join('; ')}: craft gives you each in numbers.`);
        }
        if (lost.length) {
          const near = await Promise.all([...new Set(lost)].slice(0, 6).map(async (name) => `${name} (${all.filter((one) => alike(one.id, name)).map((one) => one.id).concat((await fitting(name.replace(/-/g, ' '), { count: 2 })).map(({ one }) => one.id)).slice(0, 2).join(' or ') || 'look with craft'}?)`));
          weak.push(`There is no technique called ${near.join(', ')}.`);
        }
        // What there is for the shots that only show a picture, or don't say how they are done.
        const ideas: string[] = [];
        for (const [i, shot] of shots.entries()) {
          if (shows(shot, families)) {
            continue;
          }
          const said = `${shot.words ?? ''} ${shot.see} ${shot.arrives ?? ''}`;
          const found = (await fitting(said, { count: 8 })).filter(({ one, fit }) => fit > 7 && (one.group === 'showing' || shows({ ...shot, technique: one.id }, families)));
          if (found.length) {
            ideas.push(`- shot ${i + 1}${shot.words ? ` (“${shot.words.slice(0, 60)}”)` : ''}: ${found.slice(0, 3).map(({ one }) => `${one.id}: ${one.title}`).join('; ')}`);
          }
        }
        // A shot that describes a technique there is, and names another one: it would be built by hand.
        const better: string[] = [];
        for (const [i, shot] of shots.entries()) {
          const near = await fitting(`${shot.see} ${shot.arrives ?? ''}`, { count: 6 });
          const [best] = near;
          const named = near.find(({ one }) => one.id === shot.technique)?.fit ?? 0;
          if (best?.one.moves && best.one.id !== shot.technique && best.fit > 28 && best.fit > named * 2) {
            better.push(`- shot ${i + 1} (“${shot.see.slice(0, 60)}”) is what ${best.one.id} does: ${best.one.title}`);
          }
        }
        const there = better.length ? `\n\nThere already, with a scene to start from:\n${better.slice(0, 6).join('\n')}` : '';
        const more = weak.length && ideas.length ? `\n\nWays to show it instead, for the shots that only have a picture (craft tells how, scene with from starts from one that moves):\n${ideas.slice(0, 12).join('\n')}` : '';
        // Whoever plans a studio has to know what it can do before the plan stands.
        const studio = shots.filter(({ world }) => isStudio(world)).length;
        const laid = await layOut(film, shots, voice);
        const handed = laid.length > 0 && Boolean(stage.hand?.(laid, weak));
        const draft = laid.length ? `\n\n${handed ? aboutHanding(laid, shots) : aboutDraft(laid, shots)}` : '';
        const begin = studio && !begun && !laid.length ? `\n\n${beginnings(shots)}\nscene with from starts from one that moves already. What is planned as lab or table and comes as a drawing is a fault.` : '';
        begun ||= studio > 0;
        const how = studio && !handed && !knows.has('3d') ? `\n\n${plural(studio, 'shot')} in the studio. This is what it can do:\n\n${await guide('3d')}` : '';
        if (how) {
          knows.add('3d');
        }
        return {
          text: (weak.length ? `The person sees it. Before you build it, make it better and call this again:\n${weak.map((one) => `- ${one}`).join('\n')}` : `The person sees it, and it stands. Order the pictures and models now, all in one go${handed ? '' : ', then go through it scene by scene, the peak first'}.${style?.style ? `\nIn every scene, for ${style.title}: type: ${style.style.type}. Colours: ${style.style.colours}. Sound: ${style.sound}` : ''}`) + draft + there + more + begin + how,
          say: { title: `Storyboard: ${plural(shots.length, 'shot')}`, detail: weak.length ? 'not good enough yet' : idea || undefined },
        };
      },
      { needs: ['shots'] },
    ),

    tool(
      'ask',
      'Puts a question with choices in front of the person: directions for the film, looks, a cut to pick. Give two to four that really differ, and show them, don\'t describe them: plays shows one of the styles or techniques from craft with its own moving preview (its name in craft): the quickest way to ask in which style a film should be cut. scene plays a scene as a moving sample (write it to compositions/, keep it off the timeline, 3 to 5 seconds), image shows a picture that is in the film. Then end your turn: the answer is their next message. Ask when the answer changes the work, not to be polite. film: true asks them to show you something on their own screen: an app you can\'t open yourself, or what is behind a sign-in. They press a button, use the window as they always do, and you get the recording with everything they clicked and said. Say in the question what to show, in one or two steps.',
      {
        question: { type: 'string' },
        film: { type: 'boolean', description: 'They answer by filming a window. Options aren\'t needed then' },
        options: { type: 'array', maxItems: 6, items: { type: 'object', properties: { label: { type: 'string' }, detail: { type: 'string' }, plays: { type: 'string', description: 'A style or technique, by its name in craft' }, scene: { type: 'string', description: 'compositions/….html' }, image: { type: 'string' } }, required: ['label'] } },
      },
      () => 'Asking you',
      async (args, signal) => {
        const options: MotionOption[] = [];
        const given = Array.isArray(args.options) ? (args.options as Array<{ label: string; detail?: string; image?: string; scene?: string; plays?: string }>) : [];
        const moving = new Set((await techniques()).filter((one) => one.moves).map((one) => one.id));
        if (given.length < 2 && !args.film) {
          throw new Error('Give two to four options, or film: true to be shown something.');
        }
        for (const [i, option] of given.entries()) {
          const path = option.image?.replace(/^\/+/, '');
          const made: MotionOption = { id: String(i + 1), label: String(option.label).slice(0, 90), ...(option.detail ? { detail: String(option.detail).slice(0, 260) } : {}), ...(path && existsSync(film.path(path)) ? { image: path } : {}), ...(option.plays && moving.has(option.plays) ? { plays: option.plays } : {}) };
          if (option.scene) {
            made.video = `.rout/chat/sample-${stamp()}.mp4`;
            await film.alone(option.scene, (page) => sample(film, page, film.path(made.video as string), signal));
          }
          options.push(made);
        }
        stage.choice(text(args.question), options, Boolean(args.film));
        return { text: 'The person sees the question now. End your turn here, without repeating it. Their answer comes as the next message.', say: { title: 'Asked you' } };
      },
      { needs: ['question'], looks: true },
    ),

    tool(
      'remember',
      'Keeps something for later. where "always": what this person likes in every film ("titles without shadows"). "film": a decision for this one. "style": how a kind of film is made, learned from a video you watched, written so another agent could make one like it: give it a name, and put in numbers (shot lengths, sizes, eases, colours, how text arrives, what the sound does). Do it when they correct you: the same correction twice is a failure.',
      { what: { type: 'string' }, where: { type: 'string', enum: ['always', 'film', 'style'] }, name: { type: 'string', description: 'For a style' } },
      (args) => (args.where === 'style' ? `Learning a style: ${text(args.name)}` : 'Remembering'),
      async (args) => {
        const what = text(args.what);
        if (args.where === 'style') {
          const name = text(args.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'style';
          await mkdir(stylesFolder(), { recursive: true });
          await writeFile(join(stylesFolder(), `${name}.md`), `# ${text(args.name)}\n\n${what}\n`);
          forget();
          return { text: `Kept as the style "${name}". guide with topic "style:${name}" gives it back, in any film.`, say: { title: `Learned a style: ${text(args.name)}`, detail: what.slice(0, 300) } };
        }
        const path = args.where === 'always' ? tasteFile() : film.own('taste.md');
        await mkdir(dirname(path), { recursive: true });
        await appendFile(path, `- ${what.replace(/\s*\n\s*/g, ' ')}\n`);
        return { text: 'Kept.', say: { title: args.where === 'always' ? 'Will remember, in every film' : 'Will remember, for this film', detail: what.slice(0, 300) } };
      },
      { needs: ['what', 'where'] },
    ),

    tool(
      'craft',
      '',
      {
        ask: { type: 'string', description: 'In English: what one should see, do or feel. "hide a cut", "he feels alone", "show growth over years", "logo at the end"' },
        name: { type: 'array', items: { type: 'string' }, maxItems: 4, description: 'One or several by name: everything about them, the scene that does it, and pictures of it' },
        group: { type: 'string', enum: Object.keys(GROUPS) },
        keep: {
          type: 'object',
          description: 'Teach Rout a technique for all films to come: a finished scene of this film that does it well, on neutral content, and what one has to know. Do this when the person shows you how something is done or says they want it again, after it works',
          properties: { scene: { type: 'string', description: 'compositions/….html' }, id: { type: 'string' }, title: { type: 'string' }, group: { type: 'string' }, also: { type: 'string', description: 'What people call it' }, feels: { type: 'string' }, use: { type: 'string' }, not: { type: 'string' }, how: { type: 'string', description: 'Its numbers' }, sound: { type: 'string' }, see: { type: 'array', items: { type: 'number' }, description: 'Five moments that show it' } },
          required: ['scene', 'id', 'title', 'group', 'use', 'how', 'see'],
        },
      },
      (args) => (args.keep ? 'Learning a technique' : text(args.ask) ? `Looking for a way: ${text(args.ask).slice(0, 80)}` : 'Looking up a technique'),
      async (args, signal) => {
        const keep = args.keep as Record<string, unknown> | undefined;
        if (keep) {
          const id = text(keep.id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const src = film.rel(film.path(text(keep.scene)));
          if (!id) {
            throw new Error('It needs a name of one or two words, like paper-fold.');
          }
          const { errors } = await film.alone(src, (page) => check(film, signal, { src, page }));
          if (errors.length) {
            throw new Error(`First mend the scene: ${errors.slice(0, 4).join(' ')}`);
          }
          const line = (name: string): string => text(keep[name]);
          const made = await learn(film, src, { id, title: line('title'), group: line('group'), also: line('also'), feels: line('feels'), use: line('use'), not: line('not'), how: line('how'), sound: line('sound'), see: Array.isArray(keep.see) ? keep.see.map(Number).filter(Number.isFinite) : [] });
          const out = shown('learned');
          const strip = await drawn([made], out, signal).catch(() => null);
          return { text: `Kept as "${id}". It is found with craft from now on, in every film.`, images: strip ? [strip] : undefined, say: { title: `Learned: ${made.title}`, detail: made.use.slice(0, 200) } };
        }
        const { text: words, draw } = await answerTo({ ask: text(args.ask), names: Array.isArray(args.name) ? args.name.map(text) : text(args.name) ? [text(args.name)] : [], group: text(args.group) || undefined });
        const strip = draw.length ? await drawn(draw, shown('craft'), signal).catch(() => null) : null;
        return { text: words, images: strip ? [strip] : undefined, say: { title: draw.length ? `Looked at ${draw.map((one) => one.title.toLowerCase()).slice(0, 3).join(', ')}` : 'Looked up the craft' } };
      },
      { looks: true },
    ),

    {
      name: 'guide',
      about: '',
      takes: { topic: { type: 'string' } },
      needs: ['topic'],
      looks: true,
      run: async ({ topic }) => {
        knows.add(text(topic).toLowerCase());
        return { text: await guide(text(topic)) };
      },
    },
  ];
}

export async function guideTopics(): Promise<Array<{ name: string; about: string }>> {
  const folder = join(motionResources(), 'guides');
  const names = (await readdir(folder).catch(() => [])).filter((name) => name.endsWith('.md')).sort();
  return Promise.all(names.map(async (name) => ({ name: name.slice(0, -3), about: (await readFile(join(folder, name), 'utf8')).split(/\r?\n/)[0].replace(/^#\s*/, '').replace(/^[^:]*:\s*/, '') })));
}

export async function styleNames(): Promise<string[]> {
  return (await readdir(stylesFolder()).catch(() => [])).filter((name) => name.endsWith('.md')).map((name) => name.slice(0, -3));
}

async function guide(topic: string): Promise<string> {
  const style = /^style:\s*(.+)$/i.exec(topic)?.[1];
  const name = (style ?? topic).toLowerCase().replace(/[^a-z0-9-]/g, '');
  const path = style ? join(stylesFolder(), `${name}.md`) : join(motionResources(), 'guides', `${name}.md`);
  const words = await readFile(path, 'utf8').catch(() => null);
  if (words === null) {
    const [topics, styles] = await Promise.all([guideTopics(), styleNames()]);
    return `There is no guide called "${topic}". Guides: ${topics.map((one) => one.name).join(', ')}.${styles.length ? ` Learned styles: ${styles.map((one) => `style:${one}`).join(', ')}.` : ''}`;
  }
  return words;
}

/** The guide tool's description names what there is, so an agent knows what it can ask for. */
export async function describeGuides(tools: Tool[]): Promise<void> {
  const [topics, styles] = await Promise.all([guideTopics(), styleNames()]);
  const craft = tools.find((one) => one.name === 'craft');
  if (craft) {
    craft.about = `What is known about editing and motion graphics, technique by technique: when it fits, when not, its numbers, its sound, and for most of them a scene that does it, which scene (from) puts straight into the film. Look here before you build a move from nothing, and whenever you don't know how to make somebody feel something. ${await everything()}.`;
  }
  const tool = tools.find((one) => one.name === 'guide');
  if (tool) {
    tool.about = `How good films are made, short and concrete. Read the one that fits before you start on something new. ${topics.map((one) => `${one.name}: ${one.about}`).join('; ')}.${styles.length ? ` Styles learned from films this person showed: ${styles.map((one) => `style:${one}`).join(', ')}.` : ''}`;
  }
}
