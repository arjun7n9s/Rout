// The shots of a storyboard, handed out one by one. Whoever plans a film and builds it in the same breath saves on every shot,
// and it shows. So each one is made in a conversation of its own: it knows the plan, gets the draft, and has nothing else to
// do. The shots in which a place or a thing is seen for the first time come first; the others take it over from there.
import { nativeImage } from 'electron';
import { mkdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { ContentBlock, NewSessionResponse, SessionConfigOption, SessionNotification } from '@agentclientprotocol/sdk';
import type { BoardShot } from '../../shared/motion';
import { backAt } from '../later';
import { describeError, isAuthError } from '../agents';
import { onBench } from './bench';
import { inFull, styleOf, techniques } from './craft';
import { standIns } from './draft';
import { check, look, shrink, type Still } from './engine';
import { motionResources, type Film } from './films';
import { headlineOf } from './habits';
import type { Link } from './link';
import { ToolServer, type Tool } from './mcp';
import { readStills, type ReadStill } from './reader';
import { heardDuring } from './said';
import { isStudio, planOf } from './worlds';

/** One shot, and how far it is. */
export interface Task {
  /** Its number in the storyboard. */
  shot: number;
  /** The scene it is, by its name. */
  name: string;
  from: number;
  to: number;
  technique?: string;
  state: 'open' | 'made' | 'left';
  /** What whoever made it says about it: what one sees, what lands when, what the others have to know. */
  says?: string;
}

/** With fewer shots than this the one who plans them makes them too. Three long ones in somebody's room are a whole film. */
export const FEWEST = 3;
const AT_ONCE = 3;
const LONGEST = 16 * 60_000;
/** What somebody needs who makes one shot. Everything else belongs to the whole film. */
const TOOLS = new Set(['look', 'scene', 'craft', 'guide', 'find', 'get', 'cutout', 'footage', 'depth', 'capture', 'model', 'blender']);

const clock = (value: number): string => String(Math.round(value * 100) / 100);
const fileOf = ({ name }: Pick<Task, 'name'>): string => `compositions/${name}.html`;

// ---- who goes first ----------------------------------------------------------------------------------------------------

const LOOSE = new Set('big small large little huge tiny long short high low thin thick round flat open closed cut half whole real drawn painted dark bright light black white red green blue yellow orange gold golden silver warm cold glass metal wooden wood plastic paper solid old new two three four five many single first last with from into over under that this its their same other and the one top side front back inside'.split(' '));
/** Places that look the same whenever the film is in them. A street and a harbour are both outside, and have nothing in common. */
const KEPT = new Set(['room', 'lab', 'table', 'paper', 'burst']);

/** What stands in a shot, as words one finds again. */
const marksOf = ({ things = [] }: BoardShot): Set<string> => new Set(things.flatMap((thing) => thing.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((word) => !LOOSE.has(word)).map((word) => word.replace(/s$/, '')));

/** For every shot the ones it takes something over from: where its things, and its place, are seen for the first time. */
export function takenFrom(plan: BoardShot[], shots: number[]): Map<number, number[]> {
  const first = new Map<string, number>();
  return new Map(
    shots.map((number): [number, number[]] => {
      const shot = plan[number - 1];
      const marks = [...marksOf(shot), ...(shot.world && KEPT.has(shot.world) ? [`in the ${shot.world}`] : [])];
      const shared = new Map<number, number>();
      for (const mark of marks) {
        const other = first.get(mark);
        if (other === undefined) {
          first.set(mark, number);
        } else {
          // A thing that comes back counts for more than a place.
          shared.set(other, (shared.get(other) ?? 0) + (mark.startsWith('in the ') ? 1 : 2));
        }
      }
      return [number, [...shared].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 3).map(([other]) => other)];
    }),
  );
}

/** The next shot somebody can begin: what it takes over is there, and the one most others wait for comes first. */
export function nextOf(tasks: Task[], takes: Map<number, number[]>, busy: Set<number>, peaks: Set<number> = new Set()): Task | undefined {
  const open = tasks.filter(({ state }) => state === 'open');
  const there = (number: number): boolean => !open.some(({ shot }) => shot === number);
  const waiting = ({ shot }: Task): number => open.filter((other) => takes.get(other.shot)?.includes(shot)).length;
  return open
    .filter(({ shot }) => !busy.has(shot) && (takes.get(shot) ?? []).every(there))
    .sort((a, b) => waiting(b) - waiting(a) || Number(peaks.has(b.shot)) - Number(peaks.has(a.shot)) || a.shot - b.shot)[0];
}

// ---- what they are told ------------------------------------------------------------------------------------------------

export interface About {
  wish: string;
  idea?: string;
  thread?: string;
  taste?: string;
}

const guide = (name: string): Promise<string> => readFile(join(motionResources(), 'guides', `${name}.md`), 'utf8').then((words) => words.trim());

/** What everybody hears who makes a shot of this film. */
export async function briefing(film: Film, { wish, idea, thread, taste }: About): Promise<string> {
  const [words, style, plan, format, motion] = await Promise.all([readFile(join(motionResources(), 'crew.md'), 'utf8'), styleOf(film), planOf(film), guide('format'), guide('motion')]);
  const { width = 1920, height = 1080, duration = 0 } = film.timeline ?? {};
  const studio = plan.some(({ world }) => isStudio(world)) ? `\n\n# The studio\n${await guide('3d')}` : '';
  return `${words.trim()}

# This film
“${film.name}”, ${clock(duration)} s, ${width}×${height}, in ${film.root}. It was ordered with these words: “${wish.slice(-1200)}”
${[idea && `The idea: ${idea}`, thread && `What runs through all of it: ${thread}`, style && `It is cut in this manner, from the first frame to the last:\n${inFull(style)}`, taste].filter(Boolean).join('\n')}

# How a scene is written
${format}

${motion}${studio}`;
}

const inShort = (words: string, most: number): string => (words.length > most ? `${words.slice(0, most).trimEnd()}…` : words);

/** The storyboard as somebody reads it who makes one shot of it. */
export function planFor(task: Task, tasks: Task[], plan: BoardShot[]): string {
  return plan
    .map((shot, i) => {
      const own = i + 1 === task.shot;
      const name = tasks.find((one) => one.shot === i + 1)?.name;
      const about = [shot.world, shot.size].filter(Boolean).join(', ');
      return `${own ? '→' : '-'} ${i + 1}${name ? ` ${name}` : ''}, ${clock(shot.from)}–${clock(shot.to)} s${about ? ` (${about})` : ''}: ${own ? 'yours' : inShort(shot.see, 170)}${shot.words ? ` “${inShort(shot.words, 90)}”` : ''}`;
    })
    .join('\n');
}

interface Order {
  words: string;
  sheet: string;
}

// ---- next to each other ------------------------------------------------------------------------------------------------

/** How much of a frame is another one a moment later, 0 to 1. Both as small pictures, four bytes a place. */
export function stirred(a: Uint8Array, b: Uint8Array): number {
  let moved = 0;
  for (let i = 0; i + 3 < Math.min(a.length, b.length); i += 4) {
    moved += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30 ? 1 : 0;
  }
  return moved / Math.max(1, Math.min(a.length, b.length) / 4);
}

export interface Seen {
  /** How much changes from one look to the next. */
  stir: number;
  /** Words one can read in it, in the middle of its looks. */
  words: number;
  /** A line beside the thing, in how many of the looks, and which. */
  headed: number;
  headline: string;
}

/** What makes a shot poorer than the draft it came from, as far as it can be counted. quoted: the plan wants words in it. */
export function poorer(draft: Seen, own: Seen, quoted: boolean): string[] {
  const percent = (share: number): string => `${Math.round(share * 100)}%`;
  return [
    own.stir < draft.stir * 0.6 && own.stir < 0.16 ? `From one picture to the next ${percent(draft.stir)} of the frame changes in the draft, and ${percent(own.stir)} in yours. It stands still where the draft moves: bring its camera back, and let something happen on every phrase.` : '',
    own.headed > 2 && !quoted ? `“${inShort(own.headline, 40)}” stands beside the thing, and the voice says it too. That is a slide. Take it out, or put it on the thing (studio.label, its screen, a sign), and give the room to the thing.` : '',
    !quoted && own.words > Math.max(8, draft.words * 2) ? `There are ${own.words} words to read in it, and ${draft.words} in the draft. Nobody reads and listens at once.` : '',
  ].filter(Boolean);
}

const middle = (values: number[]): number => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const LOOKS = [0.03, 0.22, 0.41, 0.6, 0.79, 0.97];
const momentsOf = ({ from, to }: Task): number[] => LOOKS.map((share) => Math.min(to - from - 0.04, share * (to - from)));

function seenIn(stills: Still[], read: ReadStill[]): Seen {
  const small = stills.map(({ path }) => nativeImage.createFromPath(path).resize({ width: 64, height: 36 }).toBitmap());
  const heads = read.map((still) => headlineOf(still)).filter(Boolean);
  return { stir: middle(small.slice(1).map((next, i) => stirred(small[i], next))), words: middle(read.map(({ lines }) => lines.reduce((sum, { words }) => sum + words, 0))), headed: heads.length, headline: heads[0] ?? '' };
}

// ---- the work ----------------------------------------------------------------------------------------------------------

/** What the person sees of one shot while it is made. */
export interface Row {
  now: (doing: string, images?: string[]) => void;
  /** What the shot looks like by now. */
  face: (path: string) => void;
  end: (end: { title?: string; detail?: string; images?: string[]; failed?: boolean }) => Promise<void>;
}

export interface Ways {
  about: About;
  /** The tools for one of them, with a line in the chat for what they do. */
  tools: (row: Row) => Promise<Tool[]>;
  row: (task: Task, count: number) => Row;
  /** What the person chose for the agent: its model, how hard it thinks. */
  options: Array<{ id: string; value: string }>;
  /** Something is different now: kept, so that it goes on after Rout was closed. */
  changed: () => void;
  /** A shot is there. */
  there: (task: Task) => void;
}

interface Pictures {
  paths: string[];
  seen: Seen;
}

export class Crew {
  private readonly words = new Map<string, string>();
  /** What the shots look like that are done, by the names of their scenes. */
  private readonly pictures = new Map<string, Pictures>();
  private stopped = false;
  private brief = '';
  private plan: BoardShot[] = [];

  constructor(private readonly film: Film, private readonly line: Link, private readonly ways: Ways) {}

  /** What one of theirs says. True when it was one of theirs. */
  hear({ sessionId, update }: SessionNotification): boolean {
    const before = this.words.get(sessionId);
    if (before === undefined) {
      return false;
    }
    if (update.sessionUpdate === 'agent_message_chunk') {
      this.words.set(sessionId, before + ((update.content as { text?: string }).text ?? ''));
    } else if (update.sessionUpdate === 'tool_call') {
      // Only what comes after the last thing it did is for the others.
      this.words.set(sessionId, '');
    }
    return true;
  }

  stop(): void {
    this.stopped = true;
    for (const session of this.words.keys()) {
      void this.line.agent.notify('session/cancel', { sessionId: session }).catch(() => undefined);
    }
  }

  /** Makes every open shot. Throws only what stops all of them: the plan is used up, somebody is signed out. */
  async run(tasks: Task[]): Promise<void> {
    this.plan = await planOf(this.film);
    this.brief = await briefing(this.film, this.ways.about);
    const takes = takenFrom(this.plan, tasks.map(({ shot }) => shot));
    const peaks = new Set(this.plan.flatMap(({ peak }, i) => (peak ? [i + 1] : [])));
    const busy = new Map<number, Promise<void>>();
    const tries = new Map<number, number>();
    let broken: unknown;
    for (;;) {
      const next = this.stopped || broken ? undefined : busy.size < AT_ONCE ? nextOf(tasks, takes, new Set(busy.keys()), peaks) : undefined;
      if (next) {
        busy.set(
          next.shot,
          this.make(next, tasks, takes.get(next.shot) ?? [])
            .catch((error: unknown) => {
              if (this.stopped || backAt(describeError(error)) || isAuthError(error)) {
                broken ??= error;
                return;
              }
              console.error(`Shot ${next.shot} went wrong`, error);
              tries.set(next.shot, (tries.get(next.shot) ?? 0) + 1);
              next.state = (tries.get(next.shot) ?? 0) > 1 ? 'left' : 'open';
              this.ways.changed();
            })
            .finally(() => busy.delete(next.shot)),
        );
        continue;
      }
      if (!busy.size) {
        break;
      }
      await Promise.race(busy.values());
    }
    if (broken && !this.stopped) {
      throw broken;
    }
  }

  private async make(task: Task, tasks: Task[], takes: number[]): Promise<void> {
    const row = this.ways.row(task, this.plan.length);
    const server = new ToolServer(ownTools(await this.ways.tools(row), task.name), 'Tools for the shot you make.');
    let session = '';
    const late = setTimeout(() => session && void this.line.agent.notify('session/cancel', { sessionId: session }).catch(() => undefined), LONGEST);
    try {
      const before = await readFile(this.film.path(fileOf(task)), 'utf8');
      const draft = await this.take(task, 'draft');
      const order = await this.orderFor(task, tasks, takes, before, draft);
      session = await this.open(server);
      let ended = await this.ask(session, order.words, [order.sheet]);
      for (let round = 0; round < 2 && !ended; round++) {
        const seen = await this.take(task, 'own');
        row.now('Holding it next to its draft', [seen.sheet]);
        row.face(seen.paths[3]);
        const notes = await this.weigh(task, before, draft.seen, seen.seen);
        // Everybody sees both next to each other once. After that only what is wrong is worth another word.
        if (round && !notes.length) {
          break;
        }
        ended = await this.ask(session, againstDraft(notes, round), round ? [] : [await this.beside(task, draft, seen)]);
      }
      if (this.stopped) {
        return;
      }
      const last = await this.take(task, 'own');
      this.pictures.set(task.name, last);
      row.face(last.paths[3]);
      Object.assign(task, { state: 'made', says: inShort((this.words.get(session) ?? '').trim(), 700) });
      await row.end({ title: `Made shot ${task.shot}: ${task.name}`, detail: task.says?.split('\n')[0], images: [last.sheet] });
      this.ways.there(task);
      this.ways.changed();
    } catch (error) {
      await row.end({ failed: true, title: `Shot ${task.shot} isn't done`, detail: this.stopped ? 'Stopped' : describeError(error).slice(0, 200) });
      throw error;
    } finally {
      clearTimeout(late);
      this.close(session);
      server.close();
    }
  }

  private async open(server: ToolServer): Promise<string> {
    const { agent, init } = this.line;
    const own = (init.agentCapabilities as { sessionCapabilities?: { systemPrompt?: unknown } } | undefined)?.sessionCapabilities?.systemPrompt;
    const answer: NewSessionResponse = await agent.request('session/new', { cwd: this.film.root, mcpServers: [server.describe()], ...(own ? { systemPrompt: { mode: 'append' as const, content: [{ type: 'text' as const, text: this.brief }] } } : {}) });
    this.words.set(answer.sessionId, '');
    if (!own) {
      this.first.add(answer.sessionId);
    }
    const now = new Map((answer.configOptions ?? []).map((option: SessionConfigOption) => [option.id, option.currentValue]));
    for (const { id, value } of this.ways.options) {
      if (now.has(id) && now.get(id) !== value) {
        await agent.request('session/set_config_option', { sessionId: answer.sessionId, configId: id, value }).catch(() => undefined);
      }
    }
    return answer.sessionId;
  }
  /** Sessions that still have to hear what everybody hears. */
  private readonly first = new Set<string>();

  /** True when it was ended from outside: then what is there counts. */
  private async ask(session: string, words: string, pictures: string[]): Promise<boolean> {
    const blocks: ContentBlock[] = this.first.delete(session) ? [{ type: 'text', text: `<rout>\n${this.brief}\n</rout>` }] : [];
    for (const path of pictures) {
      blocks.push({ type: 'image', data: (await readFile(path)).toString('base64'), mimeType: 'image/jpeg' });
    }
    blocks.push({ type: 'text', text: words });
    this.words.set(session, '');
    const { stopReason } = await this.line.agent.request('session/prompt', { sessionId: session, prompt: blocks });
    return this.stopped || stopReason === 'cancelled';
  }

  /** What was said in there is in the scene now. Nobody wants fourteen more chats in their list. */
  private close(session: string): void {
    if (!session) {
      return;
    }
    this.words.delete(session);
    const can = (this.line.init.agentCapabilities as { sessionCapabilities?: { close?: unknown; delete?: unknown } } | undefined)?.sessionCapabilities;
    void (async () => {
      const line = this.line.agent as unknown as { request: (method: string, params: object) => Promise<unknown> };
      if (can?.close) {
        await line.request('session/close', { sessionId: session });
      }
      if (can?.delete) {
        await line.request('session/delete', { sessionId: session });
      }
    })().catch(() => undefined);
  }

  /** Six looks at a shot as it is now, small and kept. */
  private async take(task: Task, as: 'draft' | 'own'): Promise<Pictures & { sheet: string }> {
    const folder = this.film.own('cache', 'crew');
    await mkdir(folder, { recursive: true });
    const { stills } = await this.film.alone(fileOf(task), (page) => look(this.film, { page, at: momentsOf(task) }));
    const seen = seenIn(stills, await readStills(stills));
    const paths = stills.map((_, i) => join(folder, `${task.name}-${as}-${i}.jpg`));
    await Promise.all(stills.map(({ path }, i) => shrink(path, paths[i], 720)));
    const sheet = join(folder, `${task.name}-${as}.jpg`);
    await onBench('sheet', { cells: paths.map((src, i) => ({ src, label: `${clock(stills[i].time)} s` })), columns: 3, width: 1440, ratio: this.ratio, out: sheet });
    return { paths, seen, sheet };
  }

  private get ratio(): number {
    return (this.film.timeline?.width ?? 16) / (this.film.timeline?.height ?? 9);
  }

  private async beside(task: Task, draft: Pictures, own: Pictures): Promise<string> {
    const out = this.film.own('cache', 'crew', `${task.name}-both.jpg`);
    const row = ({ paths }: Pictures, label: string) => paths.map((src, i) => ({ src, label: `${label} ${clock(momentsOf(task)[i])} s` }));
    await onBench('sheet', { cells: [...row(draft, 'draft'), ...row(own, 'yours')], columns: 6, width: 2040, ratio: this.ratio, out });
    return out;
  }

  private async weigh(task: Task, before: string, draft: Seen, own: Seen): Promise<string[]> {
    const src = fileOf(task);
    const html = await readFile(this.film.path(src), 'utf8').catch(() => '');
    if (html === before) {
      return ['Nothing in it has been changed: it still shows the example.'];
    }
    const [{ errors }, left] = await Promise.all([this.film.alone(src, (page) => check(this.film, undefined, { src, page })), standIns(this.film, this.plan)]);
    return [...errors.slice(0, 6), ...left.filter((line) => line.startsWith(`${src} `)), ...poorer(draft, own, /[“"«][^”"»]{2,}[”"»]/.test(this.plan[task.shot - 1].see))];
  }

  private async orderFor(task: Task, tasks: Task[], takes: number[], html: string, draft: Pictures): Promise<Order> {
    const { film, plan } = this;
    const shot = plan[task.shot - 1];
    const seconds = task.to - task.from;
    const one = (await techniques()).find(({ id }) => id === task.technique);
    // What lies next to it on the timeline, whether it was made in this round or long ago.
    const scenes = (film.timeline?.clips ?? []).filter(({ kind, src, hidden }) => kind === 'scene' && src && !hidden);
    const edge = async (src: string | undefined, at: 'first' | 'last'): Promise<string | undefined> => {
      const known = src && this.pictures.get(basename(src, '.html'))?.paths.at(at === 'last' ? -1 : 0);
      if (!src || known) {
        return known;
      }
      const made = await film.alone(src, (page, length) => look(film, { page, at: [at === 'last' ? Math.max(0, length - 0.06) : 0.04] })).catch(() => null);
      const path = film.own('cache', 'crew', `${task.name}-${at === 'last' ? 'before' : 'after'}.jpg`);
      return made ? shrink(made.stills[0].path, path, 720).then(() => path) : undefined;
    };
    const before = await edge(scenes.find(({ start, duration }) => start < task.from - 0.1 && Math.abs(start + duration - task.from) < 0.4)?.src, 'last');
    const after = await edge(scenes.find(({ start }) => start > task.from + 0.1 && Math.abs(start - task.to) < 0.4)?.src, 'first');
    const given = takes.flatMap((number) => tasks.filter((other) => other.shot === number && other.state === 'made'));
    const cells = [
      ...(before ? [{ src: before, label: `shot ${task.shot - 1} ends` }] : []),
      ...draft.paths.map((src, i) => ({ src, label: `draft ${clock(momentsOf(task)[i])} s` })),
      ...(after ? [{ src: after, label: `shot ${task.shot + 1} begins` }] : []),
      ...given.flatMap((other) => (this.pictures.get(other.name)?.paths ?? []).filter((_, i) => i === 2 || i === 4).map((src) => ({ src, label: `shot ${other.shot}, done` }))),
    ];
    const sheet = film.own('cache', 'crew', `${task.name}-order.jpg`);
    await onBench('sheet', { cells, columns: 4, width: 1800, ratio: this.ratio, out: sheet });
    const code = await Promise.all(given.slice(0, 2).map(async (other) => `## Shot ${other.shot}, ${other.name}, is done\nWhat is in it and in yours too (${[...marksOf(plan[other.shot - 1])].filter((mark) => marksOf(shot).has(mark)).join(', ') || `the place: ${shot.world}`}) looks the same in both. Take it over line by line: the same thing in the same size and paint, the same light, the same ground.\n\`\`\`html\n${inShort((await readFile(film.path(fileOf(other)), 'utf8')).trim(), 14_000)}\n\`\`\``));
    const said = heardDuring(film.spoken, task.from, seconds);
    return { sheet, words: orderInWords({ task, count: plan.length, shot, said, plan: planFor(task, tasks, plan), technique: one ? inFull(one) : '', html, code, neighbours: [Boolean(before), Boolean(after)] }) };
  }
}

/** A shot, ordered: what it has to do, what is said over it, what it begins with. */
export function orderInWords({ task, count, shot, said, plan, technique, html, code, neighbours: [before, after] }: { task: Task; count: number; shot: BoardShot; said: Array<[string, number, number]>; plan: string; technique: string; html: string; code: string[]; neighbours: [boolean, boolean] }): string {
  const facts = [
    `What the plan wants to see: ${shot.see}`,
    shot.things?.length ? `What stands in it: ${shot.things.join(', ')}` : '',
    shot.arrives ? `How it comes in: ${shot.arrives}` : '',
    shot.size ? `How near: ${shot.size}` : '',
    shot.sound ? `What one hears: ${shot.sound}` : '',
    shot.pictures?.length ? `Its pictures in assets/: ${shot.pictures.join(', ')}` : '',
    said.length ? `What is said over it, with the second each word comes: ${said.map(([word, start]) => `${word} ${clock(Math.max(0, start))}`).join(' · ')}` : 'Nobody speaks in it.',
  ];
  return `Make shot ${task.shot} of ${count}: the scene ${task.name}, ${clock(task.from)} to ${clock(task.to)} s of the film, ${clock(task.to - task.from)} s long.${shot.peak ? ' It is the peak, the one they will tell a friend about: it gets twice the work, and it may be twice as loud as all the others.' : ''}

${facts.filter(Boolean).join('\n')}

The whole plan:
${plan}

The sheet shows ${[before ? 'how the shot before ends' : '', 'the draft at six moments', after ? 'how the next one begins' : '', code.length ? 'shots that are done' : ''].filter(Boolean).join(', ')}.
${technique ? `\nWhat the draft does:\n${technique}\n` : ''}${code.length ? `\n${code.join('\n\n')}\n` : ''}
## The draft, compositions/${task.name}.html
\`\`\`html
${html.trim()}
\`\`\``;
}

/** Both next to each other, and what was counted. */
export function againstDraft(notes: string[], round: number): string {
  const found = notes.map((line) => `- ${line}`).join('\n');
  return round
    ? `Still to be mended:\n${found}\n\nThen your three lines again.`
    : `Here are both, at the same moments: above, the draft you began with; below, yours.${found ? `\n\nWhat was found in yours:\n${found}` : ''}\n\nWhere is yours poorer than the draft? Less depth, less light, a smaller thing, fewer things that happen, a camera that stands? And where would somebody who doesn't care about the subject look away? Say it to yourself in one sentence, mend it, and look once more. If there is really nothing left that would make it better, change nothing. Then your three lines again, for the shot as it is now.`;
}

/** The film comes back to the one who planned it: what was made, and what is left to do with all of it. */
export function backInHand(tasks: Task[], more = ''): string {
  const line = ({ shot, name, from, to, state, says }: Task): string => `- ${shot} ${name}, ${clock(from)}–${clock(to)} s: ${state === 'made' ? (says ?? '').replace(/\s*\n\s*/g, ' / ') || 'done' : 'still the draft, nobody got it done: make it yourself (scene with changes)'}`;
  return `<rout>
The shots are made, each by somebody who did nothing else. What they say: what one sees, what lands when (in seconds of the scene), what you have to know.
${tasks.map(line).join('\n')}

Now you put the film together. You haven't seen it yet: look at all of it first. Then
1. What doesn't belong together? The same thing that looks different in two shots, another light in the same place, a step from one shot to the next that nobody understands. Mend the weaker of the two (scene with changes). It is good work, so leave what holds, and don't build a shot anew because you had imagined it another way.
2. The joins. Most are plain cuts. Two or three places where the world changes want a door (guide blend).
3. The sound: what lands when, as they say it, on the film's clock (where the shot begins plus their second): sound, with at. Then mix.
4. telling, pace, check, and mend what they find. Then tell the person in two or three sentences what it is.${more}
</rout>`;
}

/** Their tools: the ones for a shot, and only for this one. */
function ownTools(tools: Tool[], name: string): Tool[] {
  return tools
    .filter((tool) => TOOLS.has(tool.name))
    .map((tool) =>
      tool.name !== 'scene'
        ? tool
        : {
            ...tool,
            run: ({ start: _start, duration: _duration, says: _says, ...args }, signal) => {
              if (basename(String(args.name ?? ''), '.html') !== name) {
                throw new Error(`Your shot is the scene "${name}". The others are being made by others.`);
              }
              return tool.run({ ...args, anew: true }, signal);
            },
          },
    );
}
