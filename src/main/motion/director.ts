// The conversation that makes a film. The person talks; the agent they picked works on the film with Rout's tools; Rout
// carries what they point at, keeps a way back before every turn, and looks the work over before calling it done.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path';
import type { ContentBlock, NewSessionResponse, RequestPermissionRequest, RequestPermissionResponse, SessionConfigOption, SessionNotification } from '@agentclientprotocol/sdk';
import type { BoardShot, DirectorInfo, MotionEvent, MotionItem, MotionOption } from '../../shared/motion';
import type { AgentId } from '../../shared/types';
import { describeError, explain, isAuthError, LAUNCH } from '../agents';
import { onBench } from './bench';
import type { Plan } from './board';
import { backInHand, Crew, FEWEST, type Row, type Task } from './crew';
import { clarity, HEARD, seats } from './desk';
import { check, engineReady, look, shrink, type Checked, type Exported } from './engine';
import { assetKind, motionResources, type Film, stamp } from './films';
import { link, type Link } from './link';
import { ToolServer } from './mcp';
import { stones } from './stones';
import type { Take } from './takes';
import { backAt } from '../later';
import { aboutReading, aboutTemplate, ownWords, readStills } from './reader';
import { opinionInWords, secondOpinion } from './second';
import { remarksInWords, strangersView, understood } from './stranger';
import { judge, paceOfFilm, paceOfReference } from './study';
import { hints, styleOf } from './craft';
import { describeGuides, filmTools, outline, tasteOf, whatTheySee, type StepEnd } from './tools';
import { aboutMood, aboutMurk } from './values';
import { tellingInWords, tellingOf } from './telling';
import { standIns } from './draft';
import { aboutHeadlines, aboutKickers, habitsOf, inTheMiddle } from './habits';
import { planOf, sharesIn, strays } from './worlds';

interface Kept {
  agent: AgentId;
  sessions: Partial<Record<AgentId, string>>;
  choices: Partial<Record<AgentId, Record<string, string>>>;
  /** Which version of Rout's brief each agent was told. */
  briefs?: Partial<Record<AgentId, string>>;
  trusted: boolean;
  items: MotionItem[];
  /** The shots of the plan that are made one by one, and how far they are. */
  crew?: Task[];
}

interface Message {
  text: string;
  files: string[];
  /** Rout's own words, not the person's: what the turn is about, for the list of versions. */
  about?: string;
  /** The plan was used up in between, and it goes on where it stopped. */
  goesOn?: boolean;
}

const OWN_TOOL = /\bmotion\b|mcp__motion/i;
/** What agents do for themselves and nobody needs to read about. */
const HOUSEKEEPING = /guardian review|update_plan|todo|compact/i;
const ROUNDS = 2;
/** A plan that is good again within this time is worth waiting for: most count in stretches of five hours. */
const SOON = 6 * 3_600_000;

export class Director {
  private kept: Kept = { agent: 'codex', sessions: {}, choices: {}, trusted: false, items: [] };
  private info: DirectorInfo = { agent: 'codex', state: 'off', detail: '', options: [], queued: 0 };
  private line: Link | null = null;
  private opening: Promise<Link> | null = null;
  private session: string | null = null;
  private fresh = false;
  private replaying = false;
  private server: ToolServer | null = null;
  private readonly waiting: Message[] = [];
  private readonly asked = new Map<string, (optionId: string | null) => void>();
  private readonly calls = new Map<string, string>();
  private live: { agent?: string; thought?: string } = {};
  private saving: NodeJS.Timeout | null = null;
  private stopped = false;
  /** While somebody else watches the film, or reads its plan. */
  private watching: AbortController | null = null;
  /** While the shots are made. */
  private crew: Crew | null = null;
  /** What Rout still has to say about a plan that came in this turn. */
  private planned: string[] | null = null;
  private busy: Promise<void> | null = null;
  /** Until a used-up plan is good again. */
  private later: NodeJS.Timeout | null = null;

  constructor(private readonly film: Film, private readonly emit: (event: MotionEvent) => void, private readonly preferred: () => AgentId) {}

  async load(): Promise<void> {
    const saved = await this.film.readOwn<Kept>('director.json');
    this.kept = saved?.items ? { ...this.kept, ...saved } : { ...this.kept, agent: this.preferred() };
    // Whatever was going on when Rout closed isn't any more.
    for (const item of this.kept.items) {
      if ('live' in item) {
        delete item.live;
      }
      if (item.type === 'step' && item.state === 'running') {
        item.state = 'failed';
        item.detail = 'Rout was closed';
      }
      if (item.type === 'permission' && !item.picked) {
        item.picked = 'closed';
      }
      if (item.type === 'board') {
        item.shots = item.shots.map((shot) => (shot.state === 'making' ? { ...shot, state: undefined } : shot));
      }
    }
    this.info.agent = this.kept.agent;
  }

  get items(): MotionItem[] {
    return this.kept.items;
  }

  get agent(): AgentId {
    return this.kept.agent;
  }

  get now(): DirectorInfo {
    return { ...this.info, queued: this.waiting.length };
  }

  tell(): void {
    this.emit({ type: 'director', film: this.film.id, info: { ...this.info, queued: this.waiting.length } });
  }

  private status(state: DirectorInfo['state'], detail = this.info.detail): void {
    this.info = { ...this.info, state, detail };
    this.tell();
  }

  private save(): void {
    this.saving ??= setTimeout(() => {
      this.saving = null;
      void this.film.writeOwn('director.json', { ...this.kept, items: this.kept.items.slice(-600) }).catch((error) => console.error('Could not save the chat', error));
    }, 500);
  }

  async flush(): Promise<void> {
    if (this.saving) {
      clearTimeout(this.saving);
      this.saving = null;
      await this.film.writeOwn('director.json', { ...this.kept, items: this.kept.items.slice(-600) }).catch(() => undefined);
    }
  }

  // ---- the chat ------------------------------------------------------------------------------------------------------

  private add<T extends MotionItem['type']>(item: Omit<Extract<MotionItem, { type: T }>, 'id' | 'at'> & { type: T }): Extract<MotionItem, { type: T }> {
    this.endLive();
    const made = { id: randomUUID().slice(0, 13), at: Date.now(), ...item } as unknown as Extract<MotionItem, { type: T }>;
    this.kept.items.push(made);
    this.change(made);
    return made;
  }

  private change(item: MotionItem): void {
    this.emit({ type: 'item', film: this.film.id, item: { ...item } });
    this.save();
  }

  private endLive(): void {
    for (const id of [this.live.agent, this.live.thought]) {
      const item = id && this.kept.items.find((one) => one.id === id);
      if (item && (item.type === 'agent' || item.type === 'thought')) {
        delete item.live;
        item.text = item.text.trim();
        this.change(item);
      }
    }
    this.live = {};
  }

  private stream(kind: 'agent' | 'thought', words: string): void {
    const id = this.live[kind];
    const item = id ? this.kept.items.find((one) => one.id === id) : undefined;
    if (item && item.type === kind) {
      item.text += words;
      this.emit({ type: 'delta', film: this.film.id, id: item.id, text: words });
      this.save();
      return;
    }
    if (!words.trim()) {
      return;
    }
    const made = this.add<'agent' | 'thought'>({ type: kind, text: words.trimStart(), live: true });
    this.live = { [kind]: made.id };
  }

  note(text: string, tone: 'info' | 'good' | 'bad' = 'info'): void {
    this.add<'note'>({ type: 'note', text, tone });
  }

  /** Pictures a step shows, kept with the chat however often the looks folder is tidied. */
  private async keepPictures(paths: string[] | undefined): Promise<string[]> {
    const kept: string[] = [];
    for (const path of (paths ?? []).slice(0, 6)) {
      const name = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${extname(path) || '.jpg'}`;
      try {
        await mkdir(this.film.own('chat'), { recursive: true });
        await copyFile(path, this.film.own('chat', name));
        await shrink(path, this.film.own('chat', name.replace(/(\.\w+)$/, '.s$1')), 260).catch(() => undefined);
        kept.push(`.rout/chat/${name}`);
      } catch {
        // It's only a picture.
      }
    }
    return kept;
  }

  private startStep(tool: string, title: string): (end: StepEnd) => Promise<void> {
    const item = this.add<'step'>({ type: 'step', tool, title, state: 'running' });
    return async (end) => {
      const images = await this.keepPictures(end.images);
      Object.assign(item, { state: end.failed ? 'failed' : 'done', title: end.title ?? item.title, ...(end.detail ? { detail: end.detail } : {}), ...(images.length ? { images } : {}) });
      this.change(item);
    };
  }

  // ---- the agent -----------------------------------------------------------------------------------------------------

  private open(): Promise<Link> {
    // The line is there a while before its session is: whoever comes in between waits for both.
    if (this.line && !this.opening) {
      return Promise.resolve(this.line);
    }
    this.opening ??= (async () => {
      const { agent } = this.kept;
      this.status('starting', `Starting ${LAUNCH[agent].label}…`);
      try {
        const made = await link(agent, this.film.root, {
          update: (update) => this.onUpdate(update),
          permission: (request, signal) => this.onPermission(request, signal),
          gone: (why) => {
            this.line = null;
            this.session = null;
            this.status('off', why);
          },
        });
        this.line = made;
        await this.openSession(made);
        this.info.signIn = false;
        this.status('idle', this.nameOf(made));
        return made;
      } catch (error) {
        this.line?.close();
        this.line = null;
        throw error;
      } finally {
        this.opening = null;
      }
    })();
    return this.opening;
  }

  private nameOf({ init }: Link): string {
    const about = init.agentInfo;
    return about ? `${about.title || about.name} ${about.version}` : LAUNCH[this.kept.agent].label;
  }

  private async openSession(made: Link): Promise<void> {
    const { agent } = this.kept;
    const tools = filmTools(this.film, {
      step: (tool, title) => this.startStep(tool, title),
      choice: (question, options, film) => this.offer(question, options, film),
      board: (plan) => this.showBoard(plan),
      movie: (movie) => this.showMovie(movie),
      wish: () => this.wish(),
      seek: (time) => this.emit({ type: 'seek', film: this.film.id, time }),
      hand: (laid, weak) => {
        this.kept.crew = laid.length < FEWEST ? undefined : laid.map(({ shot, name, from, to, technique }): Task => ({ shot, name, from, to, ...(technique ? { technique } : {}), state: 'open' }));
        this.planned = this.kept.crew ? weak : null;
        this.save();
        return Boolean(this.kept.crew);
      },
      held: (src, start, seconds = 0) => this.toMake.some(({ name, from, to }) => src === `compositions/${name}.html` || (start !== undefined && Math.min(to, start + seconds) - Math.max(from, start) > (to - from) / 2)),
    });
    await describeGuides(tools);
    this.server?.close();
    this.server = new ToolServer(tools, 'Tools for the film in this folder: see it, hear it, check it, find and make material for it. Start with film.');
    const mcpServers = [this.server.describe()];
    const capable = made.init.agentCapabilities as { loadSession?: boolean; sessionCapabilities?: { systemPrompt?: unknown; resume?: unknown } } | undefined;
    const brief = await this.brief();
    const systemPrompt = capable?.sessionCapabilities?.systemPrompt ? { mode: 'append' as const, content: [{ type: 'text' as const, text: brief }] } : undefined;
    const before = this.kept.sessions[agent];
    let options: SessionConfigOption[] | null | undefined;
    this.session = null;
    if (before && (capable?.sessionCapabilities?.resume || capable?.loadSession)) {
      this.replaying = true;
      try {
        const again = { sessionId: before, cwd: this.film.root, mcpServers, ...(systemPrompt ? { systemPrompt } : {}) };
        const answer = (await (capable.sessionCapabilities?.resume ? made.agent.request('session/resume', again) : made.agent.request('session/load', again))) as { configOptions?: SessionConfigOption[] | null };
        this.session = before;
        this.fresh = false;
        options = answer.configOptions;
      } catch (error) {
        if (isAuthError(error)) {
          throw error;
        }
      } finally {
        this.replaying = false;
      }
    }
    if (!this.session) {
      const answer: NewSessionResponse = await made.agent.request('session/new', { cwd: this.film.root, mcpServers, ...(systemPrompt ? { systemPrompt } : {}) });
      this.session = answer.sessionId;
      this.fresh = true;
      options = answer.configOptions;
      this.kept.sessions[agent] = answer.sessionId;
      this.save();
    }
    // An agent that knows this film from before a new version of Rout has to hear how things are done now.
    const guides = join(motionResources(), 'guides');
    const known = [join(motionResources(), 'starter', 'assets', 'vendor', 'kit.js'), ...(await readdir(guides)).sort().map((name) => join(guides, name))];
    const told = createHash('sha1').update([brief.split('## Here and now')[0], ...(await Promise.all(known.map((path) => readFile(path, 'utf8'))))].join('\n')).digest('hex').slice(0, 12);
    this.behind = !this.fresh && this.kept.briefs?.[agent] !== told;
    this.briefed = Boolean(systemPrompt) || (!this.fresh && !this.behind);
    this.kept.briefs = { ...this.kept.briefs, [agent]: told };
    this.showOptions(options);
    // A film is worth a harder think than a chat. The person can always choose otherwise.
    const effort = this.info.options.find((option) => option.kind === 'thought_level');
    if (effort && !this.kept.choices[agent]?.[effort.id] && /^(low|medium|minimal|default|auto)$/i.test(effort.value) && effort.choices.some((choice) => choice.value === 'high')) {
      await this.choose(effort.id, 'high').catch(() => undefined);
    }
    // What the person chose for this agent last time.
    for (const [id, value] of Object.entries(this.kept.choices[agent] ?? {})) {
      if (this.info.options.some((option) => option.id === id && option.value !== value && option.choices.some((choice) => choice.value === value))) {
        await this.choose(id, value).catch(() => undefined);
      }
    }
  }
  private briefed = false;
  private behind = false;

  private showOptions(options: SessionConfigOption[] | null | undefined): void {
    this.info.options = (options ?? []).flatMap((option) => {
      if (option.type !== 'select' || !/model|thought_level|speed/.test(option.category ?? '')) {
        return [];
      }
      const flat = (option.options as Array<{ value?: string; name: string; description?: string | null; options?: Array<{ value: string; name: string; description?: string | null }> }>).flatMap((one) => one.options ?? [one as { value: string; name: string; description?: string | null }]);
      return [{ id: option.id, name: option.name, kind: option.category ?? '', value: option.currentValue, choices: flat.map((one) => ({ value: one.value, name: one.name, ...(one.description ? { detail: one.description } : {}) })) }];
    });
  }

  /** The person picks a model, or how hard it should think. */
  async choose(id: string, value: string): Promise<void> {
    const { agent } = this.kept;
    this.kept.choices[agent] = { ...this.kept.choices[agent], [id]: value };
    this.save();
    if (this.line && this.session) {
      const answer = await this.line.agent.request('session/set_config_option', { sessionId: this.session, configId: id, value });
      this.showOptions(answer.configOptions);
      this.tell();
    }
  }

  async setAgent(agent: AgentId): Promise<void> {
    if (agent === this.kept.agent) {
      return;
    }
    await this.stop();
    this.line?.close();
    this.line = null;
    this.session = null;
    this.kept.agent = agent;
    this.info = { agent, state: 'off', detail: '', options: [], queued: 0 };
    this.save();
    this.tell();
  }

  /** Starts the agent before the first message, so it's there when it's needed. */
  async warm(): Promise<void> {
    if (!this.line && !this.opening && !this.busy) {
      await this.open().catch((error: unknown) => this.explainFailure(error, false));
    }
  }

  private async brief(): Promise<string> {
    const words = await readFile(join(motionResources(), 'brief.md'), 'utf8');
    const [taste, here] = await Promise.all([tasteOf(this.film), stones()]);
    const ready = here.filter((stone) => stone.state === 'ready').map((stone) => stone.name);
    const missing = here.filter((stone) => stone.state !== 'ready' && !stone.id.startsWith('paint')).map((stone) => stone.name);
    const painting = here.some((stone) => stone.id.startsWith('paint') && stone.state === 'ready');
    return `${words.trim()}

## Here and now
The film's folder: ${this.film.root}
Ready on this computer: ${ready.join(', ')}.${missing.length ? ` Not here: ${missing.join(', ')} (the person can get them in the Tools panel; work around them, and say so only if it matters).` : ''}${painting ? '' : ' No agent here can make pictures: find photos instead.'}
${taste ? `\n## What the person wants, learned before\n${taste}` : ''}`;
  }

  // ---- turns ---------------------------------------------------------------------------------------------------------

  /** Shots of the plan nobody has made yet. */
  private get toMake(): Task[] {
    return (this.kept.crew ?? []).filter(({ state }) => state === 'open');
  }

  /** What the last plan says about itself. */
  private plan(): { idea?: string; thread?: string } {
    const board = this.kept.items.findLast((item) => item.type === 'board');
    return board?.type === 'board' ? { ...(board.idea ? { idea: board.idea } : {}), ...(board.thread ? { thread: board.thread } : {}) } : {};
  }

  /** A message from the person. While the agent works it waits its turn, or goes in at once with `now`. */
  async send(text: string, files: string[], now = false): Promise<void> {
    const placed = await this.film.bringIn(files);
    const message: Message = { text: text.trim(), files: placed };
    if (!message.text && !placed.length) {
      return;
    }
    this.forget();
    const working = Boolean(this.busy);
    const restore = working ? undefined : await this.film.remember('you', `Before “${message.text.slice(0, 50)}”`);
    const target = this.film.view.target;
    this.add<'you'>({ type: 'you', text: message.text, ...(placed.length ? { files: placed } : {}), ...(target ? { view: `${target.label} · ${this.film.view.time.toFixed(1)} s` } : {}), ...(restore ? { restore } : {}) });
    if (working) {
      if (now && (await this.steer(message))) {
        return;
      }
      this.waiting.push(message);
      this.tell();
      return;
    }
    this.begin(message);
  }

  private begin(message: Message): void {
    this.busy = this.work(message).finally(() => {
      this.busy = null;
      const next = this.waiting.splice(0);
      if (next.length && !this.stopped) {
        // What they said meanwhile is one message now.
        this.busy = this.work({ text: next.map((one) => one.text).join('\n\n'), files: next.flatMap((one) => one.files) }).finally(() => (this.busy = null));
      }
      this.tell();
    });
  }

  /** The plan ran out in the middle of the work. When there is room again, it goes on where it stopped. */
  private goOnAt(at: number): void {
    this.forget();
    this.info.resumes = at;
    this.later = setTimeout(() => {
      this.forget();
      if (!this.busy) {
        this.note('There is room in the plan again. Going on.');
        this.begin({ text: `<rout>\nThe person's plan was used up in the middle of your turn, and it is good again. See with film how far it got, and finish what you were asked for: “${this.wish().wish.slice(-1200)}” Don't start over, and don't talk about the break.\n</rout>`, files: [], about: 'Went on by itself', goesOn: true });
      }
    }, process.env.ROUT_TEST ? 3000 : Math.max(30_000, at - Date.now() + 40_000));
  }

  private forget(): void {
    if (this.later) {
      clearTimeout(this.later);
      this.later = null;
      delete this.info.resumes;
      this.tell();
    }
  }

  /** Into the running turn, where the agent can take it. */
  private async steer(message: Message): Promise<boolean> {
    const able = (this.line?.init as { _meta?: { steering?: { supported?: boolean } } } | undefined)?._meta?.steering?.supported;
    if (!able || !this.line || !this.session) {
      return false;
    }
    try {
      const answer = (await (this.line.agent as unknown as { request: (method: string, params: object) => Promise<{ outcome?: string }> }).request('_session/steering', {
        sessionId: this.session,
        prompt: await this.blocks(message, false),
        _meta: { steering: { idleBehavior: 'promptRequired' } },
      })) ?? {};
      return answer.outcome === 'injected' || answer.outcome === 'startedNewTurn';
    } catch {
      return false;
    }
  }

  /** The message with everything that makes it understandable. */
  private async blocks(message: Message, opening: boolean): Promise<ContentBlock[]> {
    const { film } = this;
    const blocks: ContentBlock[] = [];
    const about: string[] = [];
    if (opening && this.behind) {
      about.push('Rout is newer than when you last worked on this film: its tools, its guides and the kit. Read guide format again before you touch a scene. It has things you would otherwise build by hand: parts of a screenshot found by their words, lifted out of it or let out in three dimensions (look with words, kit.lift, cuts on a card), a web app used and filmed (capture with steps), pieces cut out of pictures (footage with part), techniques with their scenes and ways to show what nobody can photograph (craft), a mixing desk that sets levels and makes the music step back under a voice (mix, never your own filters), a stranger who watches the film (stranger), a studio in three dimensions with real light for products, devices, panes and logos (guide 3d, model), painted shots with poses and lights, a camera held by real hands, a shutter for fast moves.');
      this.behind = false;
    }
    if (opening && !this.briefed) {
      about.push(await this.brief());
      this.briefed = true;
    }
    if (opening && this.fresh) {
      about.push(await outline(film));
      const talk = this.recap();
      if (talk) {
        about.push(`This film was talked about before, perhaps with another agent. The end of it:\n${talk}`);
      }
      this.fresh = false;
    }
    const target = film.view.target;
    const see = whatTheySee(film);
    if (see) {
      about.push(see);
    }
    const known = await hints(message.text).catch(() => '');
    if (known) {
      about.push(known);
    }
    const pictures: string[] = [];
    const canSee = Boolean((this.line?.init.agentCapabilities as { promptCapabilities?: { image?: boolean } } | undefined)?.promptCapabilities?.image);
    if (target && canSee && engineReady()) {
      const out = film.own('looks', 'shown', `picked-${stamp()}.jpg`);
      try {
        const made = await look(film, { at: [Math.min(film.view.time, Math.max(0, (film.timeline?.duration ?? 0) - 0.02))] });
        await onBench('mark', { src: made.stills[0].path, box: target.box, label: 'this', out });
        pictures.push(out);
      } catch {
        // The words say it too.
      }
    }
    for (const rel of message.files) {
      about.push(`They gave you ${rel}. It's in the film's folder now.`);
      if (canSee && assetKind(rel) === 'image' && !/\.svg$/i.test(rel) && pictures.length < 6) {
        const out = film.own('looks', 'shown', `given-${stamp()}.jpg`);
        await shrink(film.path(rel), out, 1280).then(() => pictures.push(out)).catch(() => undefined);
      }
    }
    if (about.length) {
      blocks.push({ type: 'text', text: `<rout>\n${about.join('\n\n')}\n</rout>` });
    }
    for (const path of pictures) {
      blocks.push({ type: 'image', data: (await readFile(path)).toString('base64'), mimeType: 'image/jpeg' });
    }
    blocks.push({ type: 'text', text: message.text || 'Have a look at what I gave you.' });
    return blocks;
  }

  /** What was said before, for an agent that wasn't there. */
  private recap(): string {
    const said = this.kept.items.slice(0, -1).filter((item) => item.type === 'you' || item.type === 'agent' || item.type === 'choice');
    return said
      .slice(-14)
      .map((item) => (item.type === 'you' ? `Person: ${item.text.slice(0, 700)}` : item.type === 'agent' ? `Agent: ${item.text.slice(0, 700)}` : item.type === 'choice' ? `Asked: ${item.question} → ${item.options.find((option) => option.id === item.picked)?.label ?? 'no answer'}` : ''))
      .join('\n');
  }

  private async work(message: Message): Promise<void> {
    const { film } = this;
    this.stopped = false;
    const startVersion = film.version;
    let before = await this.scenesNow();
    let [judged, held, mended] = [0, false, 0];
    this.planned = null;
    try {
      const made = await this.open();
      film.agentWorking = true;
      this.status('working', this.nameOf(made));
      // Shots that were being made go on first. Whoever planned them has nothing to do until they are there.
      let blocks = message.goesOn && this.toMake.length ? null : await this.blocks(message, true);
      for (;;) {
        if (blocks) {
          const answer = await made.agent.request('session/prompt', { sessionId: this.session as string, prompt: blocks });
          this.endLive();
          if (answer.stopReason === 'refusal') {
            this.note('The agent declined this.', 'bad');
          }
          if (this.stopped || answer.stopReason === 'cancelled' || film.version === startVersion || this.kept.items.at(-1)?.type === 'choice') {
            break;
          }
        }
        if (this.toMake.length) {
          blocks = this.planned ? await this.readAgain(this.planned) : null;
          this.planned = null;
          blocks ??= await this.handOut(made);
          if (!blocks) {
            break;
          }
          before = new Map();
          continue;
        }
        // Nobody marks their own homework: Rout checks the film itself.
        const faults = await this.inspect();
        if (!faults?.errors.length) {
          // Once, and for a new film once more when they would have gone on: people get to see the second cut, not the first.
          const seen = !judged || (judged === 1 && !held && !before.size) ? await this.watchItself(before) : { notes: [], stays: true };
          held = seen.stays;
          judged++;
          const slow = judged > 1 && held ? [] : seen.notes;
          if (!slow.length) {
            break;
          }
          this.note(`Rout sent ${slow.length} note${slow.length === 1 ? '' : 's'} back to make it better`);
          const style = await styleOf(film);
          const manner = style?.style ? ` It is cut in the style ${style.title}, and what you change stays in it to the last frame: ${style.style.pictures}; ${style.style.pace}. Answer a remark with a stronger picture of that kind. If all it takes is an explanation or a diagram, leave it.` : '';
          blocks = [{ type: 'text', text: `<rout>\n${judged > 1 ? 'It was measured again, and somebody else watched the new cut for the first time.' : "The film works. Then it was measured, with a stopwatch and a light meter, and watched by somebody who had never seen it and doesn't know your plan."} This is below the bar:\n${slow.map((line) => `- ${line}`).join('\n')}\n\nMake these places as good as the best second of the film. Where a remark says that something is only named, the idea of the shot is the problem, not its timing: throw the shot away and show it happening, with a technique that does it (craft). Don't explain a weak picture with more words, and don't stretch or slow what is there to hide it. But whoever has the sound off still has to know what this is: the few big words that say it stay. You know the wish better than the stranger: what misses the point you leave, and what the person asked for in so many words stays, however the stranger finds it. Make it work instead of taking it out.${manner} Look at what you changed, run pace once more, then tell the person in one or two sentences what got better. Don't repeat your earlier summary.\n</rout>` }];
          continue;
        }
        if (mended++ >= ROUNDS) {
          this.note(`Rout still finds ${faults.errors.length} fault${faults.errors.length === 1 ? '' : 's'}:\n${faults.errors.slice(0, 4).join('\n')}`, 'bad');
          break;
        }
        this.note(`Rout checked the film and sent ${faults.errors.length} fault${faults.errors.length === 1 ? '' : 's'} back`);
        blocks = [{ type: 'text', text: `<rout>\nRout checked the film after your turn and found:\n${faults.errors.slice(0, 12).map((line) => `- ${line}`).join('\n')}\n\nLook at those places and fix them. If one is meant that way, mark it with the data-layout-allow-… attribute it needs. Then say in one short line what was wrong. Don't repeat your earlier summary.\n</rout>` }];
      }
    } catch (error) {
      this.explainFailure(error, true);
    } finally {
      this.endLive();
      film.agentWorking = false;
      const first = message.about ?? message.text.split('\n')[0].slice(0, 60);
      await film.remember('agent', first || 'The agent\'s turn').catch(() => undefined);
      film.byHand.length = 0;
      if (this.line) {
        this.status('idle');
      }
      if (film.version !== startVersion) {
        void this.poster();
      }
    }
  }

  /** Somebody else reads the plan before it is built, and it is made better once. Null when it stands as it is. */
  private async readAgain(weak: string[]): Promise<ContentBlock[] | null> {
    this.watching = new AbortController();
    const done = this.startStep('stranger', 'Somebody else reads the plan');
    let said: string[] = [];
    try {
      const opinion = await secondOpinion(this.film, { ...this.wish(), ...this.plan() }, this.watching.signal);
      said = opinionInWords(opinion);
      await done({ title: opinion.holds ? 'Somebody else read the plan, and would stay' : 'Somebody else read the plan, and has better ideas', detail: said.join('\n') });
    } catch (error) {
      await done({ failed: true, title: 'Nobody else could read the plan', detail: this.stopped ? 'Stopped' : error instanceof Error ? error.message.slice(0, 300) : undefined });
    } finally {
      this.watching = null;
    }
    if (this.stopped || !(said.length || weak.length)) {
      return null;
    }
    const list = (lines: string[]): string => lines.map((line) => `- ${line}`).join('\n');
    return [{ type: 'text', text: `<rout>\nBefore the shots are handed out, the plan was read again.${said.length ? `\n\nSomebody who directs films and doesn't know you says:\n${list(said)}` : ''}${weak.length ? `\n\nRout still finds:\n${list(weak)}` : ''}\n\nYou know the wish better than they do. Take what makes the film stronger, leave what doesn't, and where a remark is right but its idea isn't, have a better one. Then storyboard once more, with all the shots, get what the new ones need, and end your turn with one short sentence. After that they are made.\n</rout>` }];
  }

  /** Every shot of the plan is made by itself. Then the film goes back to the one who planned it, with what there is to know. */
  private async handOut(made: Link): Promise<ContentBlock[] | null> {
    const { film } = this;
    const tasks = this.kept.crew ?? [];
    const count = (): void => {
      this.status('working', `${tasks.filter(({ state }) => state !== 'open').length} of ${tasks.length} shots are made`);
      this.save();
    };
    this.note('The plan stands. Every shot is made by itself now, three at a time.');
    count();
    this.crew = new Crew(film, made, {
      about: { ...this.wish(), ...this.plan(), taste: await tasteOf(film) },
      options: this.info.options.map(({ id, value }) => ({ id, value })),
      row: (task, all) => this.shotRow(task, `Making shot ${task.shot} of ${all}`),
      tools: async (row) => {
        const tools = filmTools(film, {
          step: (_tool, title) => {
            row.now(title);
            return async (end) => row.now(end.title ?? title, end.images);
          },
          choice: () => undefined,
          board: () => undefined,
          movie: () => undefined,
          seek: () => undefined,
          wish: () => this.wish(),
        });
        await describeGuides(tools);
        return tools;
      },
      changed: count,
      there: ({ from, to }) => this.emit({ type: 'seek', film: film.id, time: from + (to - from) * 0.4 }),
    });
    try {
      await this.crew.run(tasks);
    } finally {
      this.crew = null;
      this.status('working', this.nameOf(made));
    }
    if (this.stopped) {
      return null;
    }
    const next = this.waiting.splice(0);
    this.tell();
    return [{ type: 'text', text: backInHand(tasks, next.length ? '\nAnd the person said something meanwhile. It comes first:' : '') }, ...(next.length ? await this.blocks({ text: next.map((one) => one.text).join('\n\n'), files: next.flatMap((one) => one.files) }, false) : [])];
  }

  /** One line in the chat for a shot that is being made: what happens to it just now, and its newest picture. */
  private shotRow({ shot }: Task, title: string): Row {
    const item = this.add<'step'>({ type: 'step', tool: 'shot', title, state: 'running' });
    const board = this.kept.items.findLast((one) => one.type === 'board');
    /** Its card on the storyboard shows how far it is. */
    const card = (change: Partial<BoardShot>): void => {
      if (board?.type === 'board' && board.shots[shot - 1]) {
        board.shots = board.shots.map((one, i) => (i === shot - 1 ? { ...one, ...change } : one));
        this.change(board);
      }
    };
    card({ state: 'making' });
    let last = Promise.resolve();
    const show = (change: Partial<Extract<MotionItem, { type: 'step' }>>, pictures: string[] = []): Promise<void> => {
      // One after the other: the newest picture is the one that stays.
      last = last.then(async () => {
        const before = item.images ?? [];
        const images = await this.keepPictures(pictures.slice(0, 1));
        Object.assign(item, change, images.length ? { images } : {});
        this.change(item);
        if (images.length) {
          await Promise.all(before.flatMap((rel) => [rel, rel.replace(/(\.\w+)$/, '.s$1')]).map((rel) => rm(this.film.path(rel), { force: true }).catch(() => undefined)));
        }
      });
      return last;
    };
    return {
      now: (detail, pictures) => void show({ detail }, pictures),
      face: (path) => void this.keepPictures([path]).then(([face]) => face && card({ face })),
      end: ({ title: words = title, detail, images, failed }) => {
        card({ state: failed ? undefined : 'made' });
        return show({ state: failed ? 'failed' : 'done', title: words, detail: detail ?? '' }, images);
      },
    };
  }

  private async inspect(): Promise<Checked | null> {
    // Only sound so far: there is no picture to look over.
    if (!engineReady() || !this.film.timeline?.clips.some((clip) => clip.kind !== 'audio')) {
      return null;
    }
    const [found, off, standing] = await Promise.all([check(this.film).catch((error: Error): Checked => ({ errors: [`The film engine couldn't open the film: ${error.message}`], warnings: [] })), strays(this.film), planOf(this.film).then((plan) => standIns(this.film, plan))]);
    return { ...found, errors: [...standing, ...off, ...found.errors] };
  }

  /** Every scene of the film, line by line: after a turn that shows how much of it is new. */
  private async scenesNow(): Promise<Map<string, Set<string>>> {
    const { film } = this;
    const scenes = (film.timeline?.clips ?? []).filter((clip) => clip.kind !== 'audio');
    return new Map(await Promise.all(scenes.map(async (clip): Promise<[string, Set<string>]> => [clip.id, new Set(clip.kind === 'scene' && clip.src ? (await readFile(film.path(clip.src), 'utf8').catch(() => '')).split(/\r?\n/).map((line) => line.trim()) : [])])));
  }

  /** After a film was made or made over, not after a word was changed: does it hold up when somebody watches it? */
  private async watchItself(before: Map<string, Set<string>>): Promise<{ notes: string[]; stays: boolean }> {
    const { film } = this;
    const length = film.timeline?.duration ?? 0;
    const after = await this.scenesNow();
    const fresh = (film.timeline?.clips ?? []).filter((clip) => {
      const [old, now] = [before.get(clip.id), after.get(clip.id)];
      return now && (!old || [...now].filter((line) => !old.has(line)).length > now.size * 0.3);
    });
    if (length < 8 || fresh.reduce((sum, clip) => sum + clip.duration, 0) < length / 2) {
      return { notes: [], stays: true };
    }
    const notes: string[] = [];
    try {
      const [own, model, style] = await Promise.all([paceOfFilm(film), paceOfReference(film).catch(() => null), styleOf(film)]);
      const { stills } = await look(film, { range: [0, length], count: 16 });
      const said = await Promise.all((film.timeline?.clips ?? []).map((clip) => (clip.kind === 'scene' && clip.src ? readFile(film.path(clip.src), 'utf8').then(ownWords, () => []) : [])));
      const read = await readStills(stills);
      notes.push((await sharesIn(film, style?.style?.drawn || undefined)).note, ...judge(own, model, style).notes, aboutMurk(stills, true), length >= 12 ? aboutMood(stills) : '', aboutReading(read, said.flat()), aboutTemplate(read, film.timeline?.width ?? 1920, film.timeline?.height ?? 1080));
      // Somebody speaks: then the eye gets something for every phrase.
      const along = await tellingOf(film).catch(() => null);
      notes.push(...(along ? tellingInWords(along).notes : []), ...habitsOf(film, own), film.spoken.length ? aboutHeadlines(read) : '', aboutKickers(read, film.timeline?.width ?? 1920), inTheMiddle(read, film.timeline?.width ?? 1920, film.timeline?.height ?? 1080));
      const everybody = await seats(film);
      const hidden = (await clarity(film, everybody)).filter(({ over }) => over < HEARD);
      notes.push(hidden.length ? `The voice is hard to follow at ${hidden.slice(0, 5).map(({ start, end }) => `${start}–${end} s`).join(', ')}: something else is about as loud. mix sets that right.` : '');
    } catch (error) {
      console.error('Could not measure the film', error);
    }
    let stays = true;
    if (length >= 12 && !this.stopped) {
      const view = await this.showStranger().catch(() => null);
      stays = view?.stays ?? true;
      notes.push(...(view?.notes ?? []));
    }
    return { notes: notes.filter(Boolean), stays };
  }

  /** What the person asked for lately, in their words, and who works on it. */
  private wish(): { agent: AgentId; wish: string } {
    return { agent: this.kept.agent, wish: this.kept.items.flatMap((item) => (item.type === 'you' ? [item.text] : [])).slice(-3).join(' … ') };
  }

  /** Has the film watched by somebody who never saw it, and shows the person what they said. Costs a little of the plan. */
  private async showStranger(): Promise<{ notes: string[]; stays: boolean }> {
    const { film } = this;
    this.watching = new AbortController();
    const done = this.startStep('stranger', 'Somebody who has never seen it watches the film');
    try {
      const view = await strangersView(film, { ...this.wish(), folder: film.own('cache') }, this.watching.signal);
      const words = [understood(view), ...remarksInWords(view)].filter(Boolean);
      await done({ title: view.stays ? 'A stranger watched it to the end' : 'A stranger would have gone on', detail: [view.why, ...words].filter(Boolean).join('\n'), images: view.sheets });
      return { notes: [view.stays ? '' : `They would not have stayed: ${view.why}`, ...words].filter(Boolean), stays: view.stays };
    } catch (error) {
      await done({ failed: true, title: 'Nobody else could watch it', detail: this.stopped ? 'Stopped' : error instanceof Error ? error.message.slice(0, 300) : undefined });
      throw error;
    } finally {
      this.watching = null;
    }
  }

  /** The picture that stands for the film in lists. */
  private async poster(): Promise<void> {
    const { film } = this;
    const length = film.timeline?.duration ?? 0;
    if (!engineReady() || !length || !film.timeline?.clips.length) {
      return;
    }
    try {
      const { stills } = await look(film, { at: [length * 0.36] });
      await shrink(stills[0].path, film.own('poster.jpg'), 560);
      film.tell();
    } catch {
      // The list shows its name.
    }
  }

  private explainFailure(error: unknown, inChat: boolean): void {
    const { agent } = this.kept;
    if (this.stopped) {
      return;
    }
    if (isAuthError(error)) {
      console.error(`${LAUNCH[agent].label} wants a sign-in:`, describeError(error), JSON.stringify(error).slice(0, 400));
      this.info.signIn = true;
      this.status('off', `${LAUNCH[agent].label} is signed out`);
      if (inChat) {
        this.note(`${LAUNCH[agent].label} is signed out. Sign in, then send that again. Or pick another agent.`, 'bad');
      }
      return;
    }
    const { message, hint } = explain(agent, describeError(error), this.line?.lastWords() ?? (error as { log?: string }).log ?? '');
    this.info.signIn = hint === 'login';
    const back = inChat ? backAt(message) : null;
    if (back) {
      const [soon, name] = [back - Date.now() < SOON, LAUNCH[agent].label];
      const when = new Date(back).toLocaleString([], { ...(soon ? {} : { weekday: 'long', day: 'numeric', month: 'long' }), hour: '2-digit', minute: '2-digit' });
      // The agent has said it in its own words already, with everything one could buy.
      const last = this.kept.items.at(-1);
      if (last?.type === 'agent' && backAt(last.text)) {
        last.text = `${name} is used up until ${when}.`;
        this.change(last);
      }
      if (soon) {
        this.goOnAt(back);
      }
      this.status(this.line ? 'idle' : 'off', `Used up until ${when}`);
      this.note(soon ? 'Everything up to here is in the film. Rout goes on by itself then, as long as it is open.' : 'Everything up to here is in the film. Another agent can go on with it: pick one below.');
      return;
    }
    this.status(this.line ? 'idle' : 'off', message.split('\n')[0].slice(0, 200));
    if (inChat) {
      this.note(message.slice(0, 700), 'bad');
    }
  }

  async stop(): Promise<void> {
    this.forget();
    if (!this.busy) {
      return;
    }
    this.stopped = true;
    this.waiting.length = 0;
    this.watching?.abort();
    this.crew?.stop();
    this.server?.stopJobs();
    this.asked.forEach((answer) => answer(null));
    if (this.line && this.session) {
      await this.line.agent.notify('session/cancel', { sessionId: this.session }).catch(() => undefined);
    }
    for (const item of this.kept.items) {
      if (item.type === 'step' && item.state === 'running') {
        item.state = 'failed';
        item.detail = 'Stopped';
        this.change(item);
      }
    }
    // An agent that doesn't stop when it's told to is ended.
    const done = this.busy;
    const inTime = await Promise.race([done.then(() => true), new Promise<false>((resolve) => setTimeout(() => resolve(false), 8000))]);
    if (!inTime) {
      this.line?.close();
      this.line = null;
      this.session = null;
      this.status('off', 'Stopped');
    }
  }

  // ---- what the agent sends ------------------------------------------------------------------------------------------

  private onUpdate(said: SessionNotification): void {
    const { sessionId, update } = said;
    if (this.crew?.hear(said) || this.replaying || (this.session && sessionId !== this.session)) {
      return;
    }
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
      case 'agent_thought_chunk': {
        const content = update.content as { type: string; text?: string };
        // What its program says about its own connection is nothing the film's editor says to anybody.
        if (/^\s*Warning: .*(stream|transport|retry|reconnect|disconnected)/i.test(content.text ?? '')) {
          console.warn(content.text);
          return;
        }
        if (content.type === 'text' && content.text) {
          this.stream(update.sessionUpdate === 'agent_message_chunk' ? 'agent' : 'thought', content.text);
        }
        return;
      }
      case 'plan': {
        const entries = update.entries.map((entry) => ({ text: entry.content, state: entry.status }));
        const last = this.kept.items.findLast((item) => item.type === 'plan' || item.type === 'you');
        if (last?.type === 'plan') {
          last.entries = entries;
          this.change(last);
        } else if (entries.length) {
          this.add<'plan'>({ type: 'plan', entries });
        }
        return;
      }
      case 'config_option_update':
        this.showOptions(update.configOptions);
        this.tell();
        return;
      case 'tool_call':
      case 'tool_call_update':
        this.onCall(update as unknown as Call);
        return;
      default:
    }
  }

  /** Something the agent does by itself. Rout's own tools show themselves. */
  private onCall(call: Call): void {
    const raw = call.rawInput as { server?: string; command?: unknown } | undefined;
    const known = this.calls.get(call.toolCallId);
    if (known === 'own') {
      return;
    }
    if (!known) {
      if (raw?.server === 'motion' || OWN_TOOL.test(`${call.title ?? ''} ${call.name ?? ''}`)) {
        this.calls.set(call.toolCallId, 'own');
        return;
      }
      if (HOUSEKEEPING.test(call.title ?? '')) {
        this.calls.set(call.toolCallId, 'own');
        return;
      }
      const { tool, title, detail } = this.name(call);
      const item = this.add<'step'>({ type: 'step', tool, title, ...(detail ? { detail } : {}), state: call.status === 'completed' ? 'done' : call.status === 'failed' ? 'failed' : 'running' });
      this.calls.set(call.toolCallId, item.id);
      this.pictures(call, item);
      return;
    }
    const item = this.kept.items.find((one) => one.id === known);
    if (item?.type !== 'step') {
      return;
    }
    const before = JSON.stringify(item);
    if (call.title || call.locations?.length) {
      const { tool, title, detail } = this.name({ ...call, kind: call.kind ?? undefined, title: call.title ?? item.title });
      if (call.title) {
        Object.assign(item, { tool, title, ...(detail ? { detail } : {}) });
      }
    }
    if (call.status === 'completed' || call.status === 'failed') {
      item.state = call.status === 'completed' ? 'done' : 'failed';
    }
    if (JSON.stringify(item) !== before) {
      this.change(item);
    }
    this.pictures(call, item);
  }

  private name(call: Call): { tool: string; title: string; detail?: string } {
    const { film } = this;
    const title = (call.title ?? '').trim();
    const paths = [...new Set((call.locations ?? []).map((place) => place.path))];
    const names = paths.map((path) => {
      const rel = isAbsolute(path) ? relative(film.root, path) : path;
      return rel.startsWith('..') ? basename(path) : rel.split('\\').join('/').replace(/^compositions\//, '');
    });
    const list = names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');
    if (/image.?gen|generat\w* image|imagine/i.test(title)) {
      return { tool: 'imagine', title: 'Making a picture' };
    }
    switch (call.kind) {
      case 'read':
        return { tool: 'read', title: list ? `Read ${list}` : title.slice(0, 80) || 'Read a file' };
      case 'edit':
      case 'move':
      case 'delete':
        return { tool: 'edit', title: list ? `${call.kind === 'delete' ? 'Removed' : 'Wrote'} ${list}` : title.slice(0, 80) || 'Changed files' };
      case 'search':
        return { tool: 'read', title: title.slice(0, 80) || 'Searched the files' };
      case 'fetch':
        return { tool: 'web', title: title.slice(0, 100) || 'Read a page' };
      case 'think':
        return { tool: 'think', title: title.slice(0, 80) || 'Thought about it' };
      case 'execute': {
        // Many agents write and read files by command. What it's about says more than that it was one.
        const about = [...new Set([...title.matchAll(/([\w.-]+\.(?:html|css|js|json|png|webp|jpe?g|wav|mp3|mp4|webm))\b/gi)].map((match) => match[1]))].slice(0, 3).join(', ');
        const writes = /Set-Content|Out-File|WriteAllText|apply_patch|\.write|>\s*\S+\.(html|css|js|json)|\.save\(/i.test(title);
        const reads = /^\s*(Get-Content|cat|type|rg|Select-String|Get-ChildItem|ls|dir|sed -n|head|tail)\b/i.test(title);
        if (about && (writes || reads)) {
          return { tool: writes ? 'edit' : 'read', title: `${writes ? 'Worked on' : 'Read'} ${about}`, detail: title.slice(0, 500) };
        }
        return { tool: reads ? 'read' : 'run', title: reads ? 'Looked through the files' : 'Ran a command', detail: title.slice(0, 500) };
      }
      default:
        return { tool: 'other', title: title.slice(0, 100) || 'Worked on it' };
    }
  }

  /** A picture the agent made with its own tool belongs in the chat. */
  private pictures(call: Call, item: Extract<MotionItem, { type: 'step' }>): void {
    if (item.images?.length || item.tool !== 'imagine') {
      return;
    }
    const block = (call.content ?? []).map((one) => one.content ?? one).find((one) => one.type === 'image' && one.data);
    if (block?.data) {
      const path = this.film.own('looks', 'shown', `own-${stamp()}.png`);
      void mkdir(dirname(path), { recursive: true })
        .then(() => writeFile(path, Buffer.from(block.data as string, 'base64')))
        .then(() => this.keepPictures([path]))
        .then((images) => {
          Object.assign(item, { images, title: 'Made a picture' });
          this.change(item);
        })
        .catch(() => undefined);
    }
  }

  /** Inside the film's folder an agent may do its work. Anything else is the person's to allow. */
  private allowed(request: RequestPermissionRequest): boolean {
    const call = request.toolCall as unknown as Call;
    const raw = call.rawInput as { server?: string } | undefined;
    if (raw?.server === 'motion' || OWN_TOOL.test(`${call.title ?? ''} ${call.name ?? ''}`)) {
      return true;
    }
    const inside = (call.locations ?? []).every((place) => {
      const rel = relative(this.film.root, place.path);
      return !rel.startsWith('..') && !isAbsolute(rel);
    });
    switch (call.kind) {
      case 'read':
      case 'search':
      case 'think':
        return inside;
      case 'edit':
      case 'move':
      case 'delete':
        return inside && Boolean(call.locations?.length);
      default:
        return this.kept.trusted;
    }
  }

  private onPermission(request: RequestPermissionRequest, signal: AbortSignal): Promise<RequestPermissionResponse> {
    const pick = (...kinds: string[]) => kinds.map((kind) => request.options.find((option) => option.kind === kind)).find(Boolean);
    const say = (optionId: string | undefined): RequestPermissionResponse => (optionId ? { outcome: { outcome: 'selected', optionId } } : { outcome: { outcome: 'cancelled' } });
    if (this.allowed(request)) {
      return Promise.resolve(say(pick('allow_once', 'allow_always')?.optionId));
    }
    const call = request.toolCall as unknown as Call;
    const { title, detail } = this.name(call);
    const once = pick('allow_once', 'allow_always');
    const no = pick('reject_once', 'reject_always');
    const item = this.add<'permission'>({
      type: 'permission',
      title: call.kind === 'execute' ? 'It wants to run a command' : `It wants to: ${title}`,
      detail: (detail ?? call.title ?? '').slice(0, 900),
      options: [
        { id: 'yes', name: 'Allow', kind: 'allow' },
        { id: 'always', name: 'Allow commands in this film', kind: 'always' },
        { id: 'no', name: 'No', kind: 'reject' },
      ],
    });
    return new Promise((resolve) => {
      const answer = (picked: string | null) => {
        if (!this.asked.delete(item.id)) {
          return;
        }
        item.picked = picked ?? 'closed';
        if (picked === 'always') {
          this.kept.trusted = true;
        }
        this.change(item);
        resolve(say(picked === 'yes' || picked === 'always' ? once?.optionId : no?.optionId));
      };
      this.asked.set(item.id, answer);
      signal.addEventListener('abort', () => answer(null), { once: true });
    });
  }

  /** The person answered a question or a permission. */
  async pick(itemId: string, optionId: string): Promise<void> {
    const permission = this.asked.get(itemId);
    if (permission) {
      permission(optionId);
      return;
    }
    const item = this.kept.items.find((one) => one.id === itemId);
    if (item?.type === 'choice' && !item.picked) {
      const option = item.options.find((one) => one.id === optionId);
      if (option) {
        item.picked = optionId;
        this.change(item);
        await this.send(option.label, []);
      }
    }
  }

  private offer(question: string, options: MotionOption[], film = false): void {
    void (async () => {
      const shown = await Promise.all(options.map(async (option) => (option.image ? { ...option, image: (await this.keepPictures([this.film.path(option.image)]))[0] ?? option.image } : option)));
      this.add<'choice'>({ type: 'choice', question, options: shown, ...(film ? { film } : {}) });
    })();
  }

  /** One board to a turn: a better one takes the place of the last. */
  private showBoard(plan: Plan): void {
    const last = this.kept.items.findLast((item) => item.type === 'board' || item.type === 'you');
    if (last?.type === 'board') {
      Object.assign(last, { idea: undefined, thread: undefined }, plan);
      this.change(last);
    } else {
      this.add<'board'>({ type: 'board', ...plan });
    }
  }

  private showMovie(made: Exported): void {
    this.add<'movie'>({ type: 'movie', file: made.rel, path: made.path, seconds: Math.round(made.seconds * 10) / 10, bytes: made.bytes });
  }

  movie(made: Exported): void {
    this.showMovie(made);
  }

  /** A window was filmed for this film. */
  took({ rel, of, seconds, done, voice, said }: Take): void {
    this.add<'take'>({ type: 'take', file: rel, of, seconds, clicks: done.filter((one) => one.do === 'click').length, ...(voice ? { said: said?.length ?? 0 } : {}) });
  }

  /** A recording has its scene now. */
  follows(rel: string): void {
    const item = this.kept.items.findLast((one) => one.type === 'take' && one.file === rel);
    if (item?.type === 'take') {
      item.followed = true;
      this.change(item);
    }
  }

  /** Back to how the film was before one of the person's messages. */
  async restore(itemId: string): Promise<boolean> {
    const item = this.kept.items.find((one) => one.id === itemId);
    if (item?.type !== 'you' || !item.restore || this.busy) {
      return false;
    }
    const back = await this.film.restore(item.restore, `went back to before “${item.text.slice(0, 50)}”`);
    if (back) {
      this.kept.crew = undefined;
      this.note(`The film is as it was before “${item.text.split('\n')[0].slice(0, 60)}”. Undo brings the later one back.`);
    }
    return back;
  }

  async clear(): Promise<void> {
    await this.stop();
    this.line?.close();
    this.line = null;
    this.session = null;
    this.kept.sessions = {};
    this.kept.items = [];
    this.kept.crew = undefined;
    this.calls.clear();
    this.status('off', '');
    this.emit({ type: 'items', film: this.film.id, items: [] });
    this.save();
  }

  async close(): Promise<void> {
    this.forget();
    this.stopped = true;
    this.server?.close();
    this.line?.close();
    this.line = null;
    await this.flush();
  }
}

/** What agents tell about a tool of theirs. Loose, because each fills in other parts of it. */
interface Call {
  toolCallId: string;
  title?: string | null;
  name?: string | null;
  kind?: string | null;
  status?: string | null;
  rawInput?: unknown;
  locations?: Array<{ path: string }> | null;
  content?: Array<{ type?: string; data?: string; content?: { type?: string; data?: string } }> | null;
}

export const chatPicture = (film: Film, rel: string): string | null => (existsSync(film.path(rel)) ? film.path(rel) : null);
