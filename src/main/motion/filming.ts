// Filming another program while the person uses it. Windows hands its pictures to FFmpeg, without the pointer in them. Where that
// was and when it was pressed is written down beside them, so a film can draw it large and smooth, and its camera knows where to
// look. Which keys are used is nobody's business: Rout only knows that something was typed.
import { BrowserWindow, desktopCapturer, nativeImage, screen, type NativeImage } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { FilmingState, Subject } from '../../shared/motion';
import { hideChildConsole } from '../console';
import * as w32 from '../win32';
import { motionResources, type Film } from './films';
import { earsFor, samples, sensible, transcribe, type Word } from './hear';
import { bytes, ffmpeg, locate, run } from './programs';
import { placesOf, readPictures, type Written } from './reader';
import { changedIn, doneIn, GRID, handOf, idleIn, keepTake, looksOf, wallOf, without, type Look, type Seen, type Take } from './takes';

const FPS = 60;
/** The small frames that tell where something happens: so many a second. */
const LOOKS = 10;
const LONGEST = 10 * 60;

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
/** A test films a window of its own, and has no hand to move the pointer with. */
const script = (): { hand: Array<[number, number, number, boolean]>; keys: number[]; looks?: Look[]; only: string; subjects?: Subject[] } | null => (process.env.ROUT_TEST_FILMING ? JSON.parse(readFileSync(process.env.ROUT_TEST_FILMING, 'utf8')) : null);

const called = (exe: string): string => {
  const name = basename(exe, '.exe');
  return name ? name[0].toUpperCase() + name.slice(1) : '';
};
const handleOf = (id: string): number => Number(id.split(':')[1]) || 0;

/** Everything that can be filmed: the open windows, Rout's own too, and the screens. */
export async function subjects(): Promise<Subject[]> {
  const test = script();
  if (test?.subjects) {
    return test.subjects;
  }
  const size = test ? { width: 0, height: 0 } : { width: 480, height: 300 };
  const sources = await desktopCapturer.getSources({ types: test ? ['window'] : ['window', 'screen'], thumbnailSize: size, fetchWindowIcons: !test });
  return sources
    .filter(({ name }) => !test || name === test.only)
    .map(({ id, name, thumbnail, appIcon, display_id: display }) => {
      const whole = id.startsWith('screen:');
      return {
        id: whole ? `screen:${display}` : id,
        name: whole ? (sources.filter((one) => one.id.startsWith('screen:')).length > 1 ? name : 'The whole screen') : name,
        app: whole ? '' : called(w32.processOf(handleOf(id)).exe),
        picture: thumbnail.isEmpty() ? '' : `data:image/jpeg;base64,${thumbnail.toJPEG(78).toString('base64')}`,
        icon: appIcon && !appIcon.isEmpty() ? appIcon.toDataURL() : '',
        whole,
      };
    });
}

let able: Promise<boolean> | null = null;
/** Whether the FFmpeg here can film a window. One from before 2026 can't. */
function canFilm(program: string): Promise<boolean> {
  able ??= run(program, ['-hide_banner', '-h', 'filter=gfxcapture'], { timeout: 15_000 }).then(({ stdout }) => stdout.includes('hwnd'));
  return able;
}

interface Frame {
  source: string;
  /** What is seen, in pixels of the screens. Null when it's wherever the window is. */
  rect: w32.WinRect | null;
}

/**
 * What to point the camera at. A window that lies on one screen is filmed off that screen: its menus and dialogs are windows
 * of their own, and belong in the picture. One that doesn't is filmed by itself.
 */
export function frameFor(hwnd: number, seen: w32.WinRect, monitor: { handle: number; rect: w32.WinRect }): Frame {
  const { rect } = monitor;
  // A maximized window reaches a few pixels over the edge of its screen.
  const over = Math.max(rect.left - seen.left, rect.top - seen.top, seen.right - rect.right, seen.bottom - rect.bottom);
  if (over > 12 || !monitor.handle) {
    return { source: `hwnd=${hwnd}`, rect: null };
  }
  const part = { left: Math.max(seen.left, rect.left), top: Math.max(seen.top, rect.top), right: Math.min(seen.right, rect.right), bottom: Math.min(seen.bottom, rect.bottom) };
  return {
    source: `hmonitor=${monitor.handle}:crop_left=${part.left - rect.left}:crop_top=${part.top - rect.top}:crop_right=${rect.right - part.right}:crop_bottom=${rect.bottom - part.bottom}`,
    rect: part,
  };
}

/** The little thing that stays on top while Rout films: counts down, says how long it's been, and stops. It isn't filmed. */
class Pill {
  private window: BrowserWindow | null = null;

  constructor(private readonly onStop: () => void) {}

  async open(over: w32.WinRect): Promise<void> {
    const area = screen.screenToDipRect(null, { x: over.left, y: over.top, width: over.right - over.left, height: over.bottom - over.top });
    const [width, height] = [296, 64];
    const room = area.y - screen.getDisplayMatching(area).workArea.y;
    const window = new BrowserWindow({
      width,
      height,
      x: Math.round(area.x + (area.width - width) / 2),
      // Above the window when there is room, or else over its upper edge.
      y: Math.round(room > height + 8 ? area.y - height - 4 : area.y + 14),
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      // The window that is filmed keeps the keyboard.
      focusable: false,
      hasShadow: false,
      webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false },
    });
    this.window = window;
    window.setAlwaysOnTop(true, 'screen-saver');
    window.setContentProtection(true);
    window.webContents.on('will-navigate', (event, url) => {
      event.preventDefault();
      if (url.startsWith('rout:stop')) {
        this.onStop();
      }
    });
    await window.loadFile(join(motionResources(), 'bench', 'pill.html'));
    if (!window.isDestroyed()) {
      window.showInactive();
    }
  }

  tell(state: FilmingState): void {
    if (this.window && !this.window.isDestroyed()) {
      void this.window.webContents.executeJavaScript(`tell(${JSON.stringify(state)})`).catch(() => undefined);
    }
  }

  /** Whether a place on the screens is on it: a click there isn't one for the film. */
  covers({ x, y }: { x: number; y: number }): boolean {
    if (!this.window || this.window.isDestroyed()) {
      return false;
    }
    const at = screen.dipToScreenRect(null, this.window.getBounds());
    return x >= at.x && y >= at.y && x < at.x + at.width && y < at.y + at.height;
  }

  /** Shows itself for a moment, so that the screen has changed. */
  stir(): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.setContentProtection(false);
      this.window.setOpacity(this.window.getOpacity() > 0.99 ? 0.98 : 1);
    }
  }

  close(): void {
    this.window?.destroy();
    this.window = null;
  }
}

interface Voice {
  /** When it began, on this program's clock. */
  at: number;
  data: Uint8Array;
}

/** What was said, a line for each sentence or breath, with the time it began. */
export function sentences(words: Word[]): Array<{ at: number; text: string }> {
  const lines: Array<{ at: number; text: string }> = [];
  words.forEach(({ text, start }, i) => {
    const before = words[i - 1];
    if (!before || start - before.end > 0.7 || /[.!?…]$/.test(before.text)) {
      lines.push({ at: Math.round(start * 100) / 100, text });
    } else {
      (lines.at(-1) as { text: string }).text += ` ${text}`;
    }
  });
  return lines;
}

/** One recording, from the choice of a window to the finished file. */
export class Filming {
  private child: ChildProcess | null = null;
  private pill: Pill | null = null;
  private watch: NodeJS.Timeout | null = null;
  private clock: NodeJS.Timeout | null = null;
  private readonly seen: Seen[] = [];
  private readonly keys: number[] = [];
  private readonly looks: Look[] = [];
  /** When its first frame was taken, on this computer's clock: the earliest that any frame says it was. */
  private zero = Infinity;
  private frames = 0;
  private words = '';
  private closed: Promise<void> = Promise.resolve();
  private stop: () => void = () => undefined;
  private readonly stopped = new Promise<void>((resolve) => {
    this.stop = resolve;
  });
  private given = false;
  private hear: (voice: Voice | null) => void = () => undefined;
  private readonly voice = new Promise<Voice | null>((resolve) => {
    this.hear = resolve;
  });

  /** talk: whoever shows it talks along, and what they say comes with heard(). */
  constructor(
    private readonly film: Film,
    private readonly tell: (state: FilmingState) => void,
    private readonly talk = false,
  ) {}

  /** What was said meanwhile, as the window recorded it. at: when it began, in milliseconds since 1970. */
  heard(at: number, data: Uint8Array): void {
    this.hear(data.length ? { at: at - performance.timeOrigin, data } : null);
  }

  end(): void {
    this.stop();
  }

  giveUp(): void {
    this.given = true;
    this.stop();
  }

  private say(state: FilmingState): void {
    this.tell(state);
    this.pill?.tell(state);
  }

  /** Films until somebody stops it. Null when it was given up before it began. */
  async take(subject: Subject, count = process.env.ROUT_TEST ? 1 : 3): Promise<Take | null> {
    const program = await locate('ffmpeg');
    if (!program || !(await canFilm(program))) {
      throw new Error(program ? 'Filming a window needs FFmpeg 8.1 or newer. "winget upgrade Gyan.FFmpeg" gets it.' : 'FFmpeg is missing. Tools says how to get it.');
    }
    const raw = this.film.own('cache', `filming-${Date.now().toString(36)}.flv`);
    await mkdir(dirname(raw), { recursive: true });
    const name = subject.app || (subject.whole ? 'Screen' : subject.name);
    try {
      const frame = await this.aim(subject);
      const spot = frame.rect ?? w32.seenRect(handleOf(subject.id));
      if (!process.env.ROUT_TEST) {
        this.pill = new Pill(() => this.stop());
        await this.pill.open(spot);
      }
      for (let left = count; left > 0 && !this.given; left--) {
        this.say({ state: 'soon', name, left });
        // It takes a moment until the first picture comes.
        if (left === 1) {
          this.roll(program, frame, raw);
        }
        await Promise.race([pause(1000), this.stopped]);
      }
      if (this.given) {
        return null;
      }
      if (!this.child) {
        this.roll(program, frame, raw);
      }
      // Nothing moves in it maybe, and then Windows has no picture to give.
      const stir = (): void => (subject.whole ? this.pill?.stir() : w32.stirWindow(handleOf(subject.id)));
      for (let waited = 0; !this.frames && waited < 6000 && this.child?.exitCode === null; waited += 50) {
        if (waited % 300 === 150) {
          stir();
        }
        await pause(50);
      }
      if (!this.frames) {
        throw new Error(`Windows doesn't let this one be filmed. ${this.words.split(/\r?\n/).filter((line) => /error|fail/i.test(line)).at(-1) ?? ''}`.trim());
      }
      const from = performance.now();
      this.look(handleOf(subject.id), frame.rect);
      const told = (): void => {
        const seconds = (performance.now() - from) / 1000;
        this.say({ state: 'on', name, seconds: Math.floor(seconds), clicks: this.seen.filter(([, , , down], i) => down && !this.seen[i - 1]?.[3]).length });
        if (seconds > LONGEST) {
          this.stop();
        }
      };
      told();
      this.clock = setInterval(told, 500);
      await Promise.race([this.stopped, this.closed]);
      const to = performance.now();
      this.rest();
      this.say({ state: 'after', name });
      this.child?.stdin?.write('q');
      // FFmpeg waits for another picture before it stops.
      let open = true;
      void this.closed.then(() => (open = false));
      for (let waited = 0; open && waited < (frame.rect ? 6000 : 900); waited += 100) {
        if (waited % 300 === 100) {
          stir();
        }
        await Promise.race([this.closed, pause(100)]);
      }
      this.child?.kill();
      if (this.given) {
        return null;
      }
      const voice = this.talk ? await Promise.race([this.voice, pause(6000).then(() => null)]) : null;
      const seconds = (at: number): number => Math.max(0, (at - this.zero) / 1000);
      return await this.develop(raw, name, seconds(from), seconds(to), voice && { file: voice.data, late: (voice.at - from) / 1000 });
    } finally {
      this.rest();
      this.child?.kill();
      this.pill?.close();
      await rm(raw, { force: true }).catch(() => undefined);
    }
  }

  /** Brings what is filmed to the front and says what part of the screens that is. */
  private async aim(subject: Subject): Promise<Frame> {
    if (subject.whole) {
      const display = screen.getAllDisplays().find(({ id }) => subject.id === `screen:${id}`) ?? screen.getPrimaryDisplay();
      const place = screen.dipToScreenRect(null, display.bounds);
      const { handle, rect } = w32.screenOf({ x: Math.round(place.x + place.width / 2), y: Math.round(place.y + place.height / 2) });
      return { source: `hmonitor=${handle}`, rect };
    }
    const hwnd = handleOf(subject.id);
    if (!w32.isWindow(hwnd)) {
      throw new Error('That window has been closed.');
    }
    if (!process.env.ROUT_TEST) {
      if (w32.isMinimized(hwnd)) {
        w32.restoreWindow(hwnd);
        await pause(450);
      }
      w32.focusWindow(hwnd);
      await pause(200);
    }
    return process.env.ROUT_TEST ? { source: `hwnd=${hwnd}`, rect: null } : frameFor(hwnd, w32.seenRect(hwnd), w32.screenOf(hwnd));
  }

  private roll(program: string, { source, rect }: Frame, raw: string): void {
    // Off a screen: the one of its pictures that is nearest to each sixtieth of a second. Off a single window every picture as it
    // comes, because one that waits for the next would be lost when the window stands still at the end.
    const rate = rect ? `max_framerate=240:width=-2:height=-2:resize_mode=scale_aspect,fps=${FPS}` : `max_framerate=${FPS}:width=-2:height=-2:resize_mode=scale_aspect`;
    const chain = `gfxcapture=${source}:capture_cursor=0:${rate},hwdownload,format=bgra,showinfo=checksum=0,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]`;
    // Whatever happens to it, what is written so far can be read.
    const written = ['-fps_mode', 'passthrough', '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-crf', '12', '-g', String(FPS), '-flush_packets', '1', '-f', 'flv'];
    const child = spawn(program, ['-hide_banner', '-nostats', '-y', '-filter_complex', chain, '-map', '[v]', ...written, raw], {
      windowsHide: hideChildConsole(),
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    this.child = child;
    child.stdin?.on('error', () => undefined);
    this.closed = new Promise((resolve) => {
      child.once('error', () => resolve());
      child.once('close', () => resolve());
    });
    let line = '';
    child.stderr?.on('data', (data: Buffer) => {
      const now = performance.now();
      const lines = (line + data.toString('utf8')).split(/\r?\n/);
      line = lines.pop() ?? '';
      for (const one of lines) {
        const at = /pts_time:([\d.]+)/.exec(one)?.[1];
        if (at) {
          this.frames++;
          this.zero = Math.min(this.zero, now - Number(at) * 1000);
        } else if (!one.includes('showinfo')) {
          this.words = `${this.words}\n${one}`.slice(-1500);
        }
      }
    });
  }

  /** Looks at the pointer all the time, and at whether a key was used. */
  private look(hwnd: number, fixed: w32.WinRect | null): void {
    const test = script();
    const start = performance.now();
    let rect = fixed ?? w32.seenRect(hwnd);
    let turn = 0;
    let last = test ? 0 : w32.lastInput();
    this.looks.push(...(test?.looks ?? []).map(([at, look]): Look => [at + (start - this.zero) / 1000, look]));
    let before = { x: -1, y: -1, down: false, since: start };
    this.watch = setInterval(() => {
      const now = performance.now();
      const at = (now - this.zero) / 1000;
      if (test) {
        const gone = (now - start) / 1000;
        const one = test.hand.findLast(([t]) => t <= gone) ?? test.hand[0];
        this.seen.push([at, one[1], one[2], one[3]]);
        while (test.keys.length && test.keys[0] <= gone) {
          test.keys.shift();
          this.keys.push(at);
        }
        return;
      }
      if (!fixed && turn++ % 16 === 0 && w32.isWindow(hwnd)) {
        rect = w32.seenRect(hwnd);
      }
      const { x, y } = w32.cursorPos();
      const over = this.pill?.covers({ x, y }) ?? false;
      const down = w32.mouseButtons().down && !over;
      const input = w32.lastInput();
      if (x !== before.x || y !== before.y || down !== before.down) {
        before = { x, y, down, since: now };
      }
      // The mouse didn't do it, so a key did, or the wheel.
      if (input !== last && now - before.since > 60 && !over) {
        this.keys.push(at);
      }
      last = input;
      const percent = (value: number, low: number, high: number): number => Math.min(104, Math.max(-4, ((value - low) / Math.max(1, high - low)) * 100));
      this.seen.push([at, percent(x, rect.left, rect.right), percent(y, rect.top, rect.bottom), down]);
      const look = w32.pointerLook();
      if (look !== this.looks.at(-1)?.[1]) {
        this.looks.push([at, look]);
      }
    }, 8);
  }

  private rest(): void {
    for (const timer of [this.watch, this.clock]) {
      if (timer) {
        clearInterval(timer);
      }
    }
    this.watch = null;
    this.clock = null;
  }

  /** Makes the finished recording: from the first moment to the last, without the stretches in which nothing happens. */
  private async develop(raw: string, name: string, from: number, to: number, voice: { file: Uint8Array; late: number } | null): Promise<Take> {
    const long = Math.max(0.5, to - from);
    // A window that stands still sends no pictures. The last one holds until there is another, and until the end.
    const whole = `fps=${FPS}:start_time=0,tpad=stop_mode=clone:stop_duration=${Math.ceil(long + 2)},trim=${from.toFixed(3)}:${to.toFixed(3)},setpts=PTS-STARTPTS`;
    const program = (await locate('ffmpeg')) as string;
    const info = await run((await locate('ffprobe')) ?? 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', raw], { timeout: 20_000 });
    const [width, height] = info.stdout.trim().split(',').map(Number);
    if (!width || !height) {
      throw new Error('Nothing was filmed.');
    }
    const high = Math.max(2, Math.round((GRID * height) / width));
    const small = await bytes(program, ['-v', 'error', '-i', raw, '-vf', `${whole},fps=${LOOKS},scale=${GRID}:${high}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'bgra', '-']);
    const one = GRID * high * 4;
    const looks = Array.from({ length: Math.floor(small.length / one) }, (_, i) => new Uint8Array(small.buffer, small.byteOffset + i * one, one));
    if (!looks.length) {
      throw new Error('Nothing was filmed.');
    }

    const seen = this.seen.map(([at, x, y, down]): Seen => [at - from, x, y, down]).filter(([at]) => at >= 0 && at <= long);
    const keys = this.keys.map((at) => at - from).filter((at) => at >= 0 && at <= long);
    const busy = looks.map((frame, i) => Boolean(looks[i + 1] && changedIn(frame, looks[i + 1], GRID)));
    seen.forEach(([at, x, y, down], i) => {
      const before = seen[Math.max(0, i - 6)];
      busy[Math.min(busy.length - 1, Math.floor(at * LOOKS))] ||= down || Math.hypot(x - before[1], y - before[2]) > 0.3;
    });
    keys.forEach((at) => (busy[Math.min(busy.length - 1, Math.floor(at * LOOKS))] = true));
    const spoken = voice && (await this.spoken(voice, long));
    spoken?.loud.forEach((loud, i) => (busy[Math.min(busy.length - 1, i)] ||= loud));
    const cuts = idleIn(busy, 1 / LOOKS);
    const after = without(cuts);
    const done = doneIn(seen, keys, looks, 1 / LOOKS);
    await this.nameThem(raw, whole, done);

    const rel = this.film.freeName(`${name}.mp4`);
    await mkdir(dirname(this.film.path(rel)), { recursive: true });
    const gone = cuts.map(([a, b]) => `gte(t\\,${a})*lt(t\\,${b})`).join('+');
    const left = gone ? `,select='not(${gone})'` : '';
    await ffmpeg(['-i', raw, '-vf', `${whole}${left},setpts=N/${FPS}/TB`, '-r', String(FPS), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '15', '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', '-an', this.film.path(rel)], { timeout: 600_000 });
    const round = (value: number): number => Math.round(value * 100) / 100;
    let talk: Pick<Take, 'voice' | 'said'> = {};
    if (spoken?.loud.some(Boolean)) {
      const file = rel.replace(/\.mp4$/, '-voice.wav');
      await ffmpeg(['-i', spoken.path, '-af', `${gone ? `aselect='not(${gone})',` : ''}asetpts=N/SR/TB`, '-c:a', 'pcm_s16le', this.film.path(file)], { timeout: 120_000 });
      const words = earsFor('auto') ? sensible(await transcribe(this.film.path(file), this.film.own('cache')).catch(() => [])).words : [];
      talk = { voice: file, ...(words.length ? { said: sentences(words) } : {}) };
    }
    if (spoken) {
      await rm(spoken.path, { force: true });
    }
    const take: Take = {
      rel,
      of: name,
      width,
      height,
      seconds: round(after(long)),
      done: done.map((step) => ({ ...step, at: round(after(step.at)) })),
      hand: handOf(seen, height / width).map((point) => [round(after(point[0])), ...point.slice(1)] as Take['hand'][number]),
      looks: looksOf(this.looks.map(([at, look]): Look => [Math.max(0, at - from), look])).map(([at, look]): Look => [round(after(at)), look]),
      wall: wallOf(looks[Math.floor(looks.length / 2)]),
      ...talk,
    };
    await keepTake(this.film, take);
    return take;
  }

  /** The voice, as long as the picture and beginning with it, and in which tenths of a second somebody speaks. */
  private async spoken({ file, late }: { file: Uint8Array; late: number }, long: number): Promise<{ path: string; loud: boolean[] }> {
    const stem = this.film.own('cache', `voice-${Date.now().toString(36)}`);
    await writeFile(`${stem}.webm`, file);
    const place = late > 0 ? `adelay=${Math.round(late * 1000)}:all=1` : `atrim=start=${(-late).toFixed(3)},asetpts=PTS-STARTPTS`;
    await ffmpeg(['-i', `${stem}.webm`, '-af', `highpass=f=70,${place},apad,atrim=end=${long.toFixed(3)}`, '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', `${stem}.wav`], { timeout: 120_000 });
    await rm(`${stem}.webm`, { force: true });
    const [wave, step] = [await samples(`${stem}.wav`, 8000), 8000 / LOOKS];
    const levels = Array.from({ length: Math.ceil(wave.length / step) }, (_, i) => {
      const part = wave.subarray(i * step, (i + 1) * step);
      return Math.sqrt(part.reduce((sum, value) => sum + value * value, 0) / part.length);
    });
    const quiet = levels.toSorted((a, b) => a - b)[Math.floor(levels.length * 0.15)] ?? 0;
    const speech = levels.map((level) => level > Math.max(0.006, quiet * 3.2));
    // A breath between two words belongs to them.
    return { path: `${stem}.wav`, loud: speech.map((_, i) => speech.slice(Math.max(0, i - 3), i + 4).some(Boolean)) };
  }

  /** Reads what is written where it was clicked: "New project" says more than two numbers. */
  private async nameThem(raw: string, whole: string, done: Take['done']): Promise<void> {
    const clicks = done.filter((step) => step.do === 'click').slice(0, 24);
    if (!clicks.length) {
      return;
    }
    const room = this.film.own('cache', `clicks-${Date.now().toString(36)}`);
    await mkdir(room, { recursive: true });
    // What is around it is enough, and read twice as large.
    const [wide, high] = [36, 24];
    try {
      const looks = clicks.map(({ part: [x, y, w, h] }, i) => {
        const at = [x + w / 2, y + h / 2];
        return { path: join(room, `${i}.png`), at, left: Math.min(100 - wide, Math.max(0, at[0] - wide / 2)), top: Math.min(100 - high, Math.max(0, at[1] - high / 2)) };
      });
      for (const [i, { path, left, top }] of looks.entries()) {
        const crop = `crop=iw*${wide / 100}:ih*${high / 100}:iw*${left / 100}:ih*${top / 100},scale=iw*2:-2:flags=lanczos`;
        await ffmpeg(['-i', raw, '-vf', `${whole},trim=start=${Math.max(0, clicks[i].at - 0.06).toFixed(3)},${crop}`, '-frames:v', '1', path], { timeout: 60_000 });
      }
      const pages = await readPictures(looks.map(({ path }) => ({ path, wide: [0] })));
      clicks.forEach((step, i) => {
        const [page, { path, at, left, top }] = [pages[i], looks[i]];
        const near = page && nearest(placesOf(page, ''), [((at[0] - left) / wide) * 100, ((at[1] - top) / high) * 100], page.height / page.width, nativeImage.createFromPath(path));
        if (near) {
          const [x, y, w, h] = [left + (near.part[0] * wide) / 100, top + (near.part[1] * high) / 100, (near.part[2] * wide) / 100, (near.part[3] * high) / 100];
          step.what = near.text.slice(0, 60);
          // The words, and what they stand on.
          step.part = [x - 1.6, y - 2, w + 3.2, h + 4].map((value) => Math.round(value * 10) / 10);
        }
      });
    } finally {
      await rm(room, { recursive: true, force: true });
    }
  }
}

/** The words that belong to a place: on it, or beside it on the same button or in the same field. Places in percent. */
export function nearest(lines: Written[], [x, y]: number[], shape: number, picture: NativeImage): Written | null {
  const { width, height } = picture.getSize();
  const dots = picture.toBitmap();
  const colour = (across: number, down: number): number[] => {
    const at = (Math.min(height - 1, Math.max(0, Math.round((down / 100) * height))) * width + Math.min(width - 1, Math.max(0, Math.round((across / 100) * width)))) * 4;
    return [dots[at], dots[at + 1], dots[at + 2]];
  };
  /** Nothing but one colour between the words and the place. */
  const together = (from: number, to: number): boolean => {
    const ground = colour(x, y);
    return Array.from({ length: 24 }, (_, i) => colour(from + ((to - from) * i) / 23, y)).every((one) => one.every((value, k) => Math.abs(value - ground[k]) < 14));
  };
  const all = lines.map((line) => {
    const [left, top, wide, high] = line.part;
    const [aside, over] = [Math.max(left - x, 0, x - left - wide), Math.max(top - y, 0, y - top - high) * shape];
    return { line, aside, over, off: Math.hypot(aside, over) };
  });
  const [on] = all.filter(({ off }) => off < 7).sort((a, b) => a.off - b.off);
  if (on) {
    return on.line;
  }
  const [beside] = all
    .filter(({ line: { part: [left, , wide] }, aside, over }) => over < 4 && aside < 45 && (x > left ? together(left + wide + 1, x) : together(x, left - 1)))
    .sort((a, b) => a.aside - b.aside);
  return beside?.line ?? null;
}
