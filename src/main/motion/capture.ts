// Taking pictures of web pages for a film: a still, one element, the whole page, or a smooth scroll as footage (walk.ts films
// one while it's used). The page
// opens in a hidden window with nobody signed in, so nothing of the person's shows up in a film by accident.
import { BrowserWindow, session, type NativeImage } from 'electron';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { hideChildConsole } from '../console';
import { FROM_JPEG } from './colour';
import type { Film } from './films';
import { locate } from './programs';

export interface Shot {
  url: string;
  width?: number;
  height?: number;
  /** The whole page, however long. */
  full?: boolean;
  /** Just this element. */
  selector?: string;
  dark?: boolean;
  /** Seconds to give the page after it loaded. */
  wait?: number;
  /** Film a scroll from top to bottom that takes this long. */
  scroll?: number;
  name: string;
}

const TIDY = `(() => {
  for (const node of document.querySelectorAll('body *')) {
    const style = getComputedStyle(node);
    if ((style.position === 'fixed' || style.position === 'sticky') && /cookie|consent|gdpr|privacy|newsletter/i.test(node.id + ' ' + node.className + ' ' + (node.innerText || '').slice(0, 200))) {
      node.style.setProperty('display', 'none', 'important');
    }
  }
  const page = document.documentElement;
  if (getComputedStyle(document.body).overflow === 'hidden') document.body.style.overflow = 'auto';
  page.style.scrollBehavior = 'auto';
  const quiet = document.createElement('style');
  quiet.textContent = '::-webkit-scrollbar{display:none!important}';
  document.head.append(quiet);
  return { title: document.title, height: Math.max(page.scrollHeight, document.body.scrollHeight) };
})()`;

export interface Opened {
  contents: Electron.WebContents;
  send: (method: string, params?: object) => Promise<Record<string, unknown>>;
  width: number;
  height: number;
  /** Pixels of the picture for each pixel of the page. */
  scale: number;
  title: string;
  /** How long the whole page is. */
  long: number;
  /** What is seen of the page now, just as it paints it. A screenshot leaves out what is drawn on a canvas. */
  paint: (mark?: [number, number, number]) => Promise<NativeImage>;
  close: () => void;
}

/** So many pixels of the page lie below what is filmed. Whoever films it writes there which frame it is. */
export const STRIP = 2;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Opens a page where nobody sees it, sized and settled. `before` runs in it before anything of its own. */
export async function open(shot: Shot, signal?: AbortSignal, before = ''): Promise<Opened> {
  if (!/^https?:\/\//i.test(shot.url)) {
    throw new Error('Give the full address of a page, starting with https://.');
  }
  const width = Math.min(2560, Math.max(320, Math.round(shot.width ?? 1440)));
  const height = Math.min(2560, Math.max(320, Math.round(shot.height ?? 900)));
  // What is used gets zoomed into later, so it's filmed as sharp as it goes.
  const scale = width <= 1000 || before ? 2 : 1.5;
  const own = session.fromPartition(`rout-capture-${randomUUID()}`);
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  own.on('will-download', (event) => event.preventDefault());
  const window = new BrowserWindow({ show: false, frame: false, width, height: height + STRIP, useContentSize: true, webPreferences: { offscreen: { deviceScaleFactor: scale }, session: own, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  const page = window.webContents;
  page.setAudioMuted(true);
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  let onPaint: ((image: NativeImage) => void) | null = null;
  // A page can cover the mark. Then it isn't waited for any longer.
  let unseen = 0;
  page.on('paint', (_event, _dirty, image) => onPaint?.(image));
  const paint = (mark?: [number, number, number]): Promise<NativeImage> =>
    new Promise((resolve, reject) => {
      const late = setTimeout(() => {
        onPaint = null;
        reject(new Error('The page stopped painting.'));
      }, 6000);
      let tries = 0;
      onPaint = (image) => {
        if (mark) {
          const [blue, green, red] = image.crop({ x: Math.round(8 * scale), y: Math.round((height + STRIP / 2) * scale), width: 1, height: 1 }).toBitmap();
          const wrong = [red, green, blue].some((value, i) => Math.abs(value - mark[i]) > 7);
          if (wrong && tries++ < (unseen > 1 ? 1 : 60)) {
            setTimeout(() => page.invalidate(), 4);
            return;
          }
          unseen = wrong ? unseen + 1 : 0;
        }
        clearTimeout(late);
        onPaint = null;
        // The window is a little larger than the page.
        resolve(image.crop({ x: 0, y: 0, width: Math.round(width * scale), height: Math.round(height * scale) }));
      };
      page.invalidate();
    });
  const close = (): void => {
    if (page.debugger.isAttached()) {
      page.debugger.detach();
    }
    window.destroy();
    void own.clearStorageData().catch(() => undefined);
  };
  try {
    // The tools that size the page only answer once there is one.
    await window.loadURL('about:blank');
    page.debugger.attach('1.3');
    const send = (method: string, params: object = {}): Promise<Record<string, unknown>> => page.debugger.sendCommand(method, params) as Promise<Record<string, unknown>>;
    await send('Emulation.setDeviceMetricsOverride', { width, height: height + (before ? STRIP : 0), deviceScaleFactor: scale, mobile: width < 700 });
    if (shot.dark) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    }
    if (before) {
      await send('Page.enable');
      await send('Page.addScriptToEvaluateOnNewDocument', { source: before });
    }
    await Promise.race([
      window.loadURL(shot.url, { userAgent: page.getUserAgent().replace(/\s(Rout|rout|Electron)\/\S+/g, '') }),
      pause(30_000).then(() => {
        throw new Error('The page took longer than 30 seconds.');
      }),
    ]).catch((error: Error & { code?: string }) => {
      // A page that redirects itself aborts its first load; what it shows is still good.
      if (error.code !== 'ERR_ABORTED') {
        throw error;
      }
    });
    await pause(900 + Math.min(15, Math.max(0, shot.wait ?? 0)) * 1000);
    const about = (await page.executeJavaScript(TIDY)) as { title: string; height: number };
    await pause(250);
    if (signal?.aborted) {
      throw new Error('Stopped.');
    }
    return { contents: page, send, width, height, scale, title: about.title, long: about.height, paint, close };
  } catch (error) {
    close();
    throw error;
  }
}

export async function capture(film: Film, shot: Shot, signal?: AbortSignal): Promise<{ rel: string; title: string; width: number; height: number }> {
  const { contents: page, send, width, height, scale, title, long, paint, close } = await open(shot, signal);
  try {
    await mkdir(film.path('assets'), { recursive: true });
    if (shot.scroll) {
      const rel = film.freeName(`${shot.name}.mp4`);
      const reach = Math.max(0, Math.min(long, 14_000) - height);
      await scrolled(page, send, film.path(rel), Math.min(20, shot.scroll), reach, signal);
      return { rel, title, width: Math.round(width * scale), height: Math.round(height * scale) };
    }
    let clip: { x: number; y: number; width: number; height: number; scale: number } | undefined;
    if (shot.selector) {
      const box = (await page.executeJavaScript(
        `(() => { const node = document.querySelector(${JSON.stringify(shot.selector)}); if (!node) return null; node.scrollIntoView({ block: 'center' }); const box = node.getBoundingClientRect(); return { x: box.x + scrollX, y: box.y + scrollY, width: box.width, height: box.height }; })()`,
      )) as { x: number; y: number; width: number; height: number } | null;
      if (!box || box.width < 2 || box.height < 2) {
        throw new Error(`Nothing on the page matches ${shot.selector}.`);
      }
      await pause(500);
      clip = { ...box, scale: 1 };
    } else if (shot.full) {
      clip = { x: 0, y: 0, width, height: Math.min(long, 12_000), scale: 1 };
    }
    const taken = clip ? Buffer.from(String((await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip })).data), 'base64') : (await paint()).toPNG();
    const rel = film.freeName(`${shot.name}.png`);
    await mkdir(dirname(film.path(rel)), { recursive: true });
    await writeFile(film.path(rel), taken);
    return { rel, title, width: Math.round((clip?.width ?? width) * scale), height: Math.round((clip?.height ?? height) * scale) };
  } finally {
    close();
  }
}

export interface Reel {
  add: (picture: Buffer) => Promise<void>;
  end: () => Promise<void>;
  stop: () => void;
}

/** Pictures in, a film out. raw: they come as they are painted, four bytes for each pixel, and this large. */
export function strip(out: string, fps: number, raw?: { width: number; height: number }): Reel {
  const input = raw ? ['-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${raw.width}x${raw.height}`] : ['-f', 'image2pipe', '-c:v', 'mjpeg'];
  let words = '';
  const begun = (async () => {
    const program = await locate('ffmpeg');
    if (!program) {
      throw new Error('FFmpeg is missing.');
    }
    await mkdir(dirname(out), { recursive: true });
    const child = spawn(program, ['-v', 'error', '-y', ...input, '-r', String(fps), '-i', '-', '-vf', `pad=ceil(iw/2)*2:ceil(ih/2)*2,${raw ? 'scale=in_range=pc:out_range=tv:out_color_matrix=bt709' : FROM_JPEG}`, '-c:v', 'libx264', '-crf', '17', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-g', '15', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', out], {
      windowsHide: hideChildConsole(),
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    child.stderr.on('data', (data: Buffer) => {
      words = (words + data.toString('utf8')).slice(-400);
    });
    child.stdin.on('error', () => undefined);
    return { child, ended: new Promise<number | null>((resolve) => child.once('close', resolve)) };
  })();
  begun.catch(() => undefined);
  return {
    async add(picture) {
      const { child } = await begun;
      if (!child.stdin.write(picture)) {
        await Promise.race([new Promise((next) => child.stdin.once('drain', next)), new Promise((next) => child.once('close', next))]);
      }
    },
    async end() {
      const { child, ended } = await begun;
      child.stdin.end();
      if ((await ended) !== 0) {
        throw new Error(`It couldn't be filmed. ${words}`);
      }
    },
    stop() {
      void begun.then(({ child }) => child.kill()).catch(() => undefined);
    },
  };
}

/** Films the page going by, a frame at a time, so it's smooth however slow the page is. */
async function scrolled(page: Electron.WebContents, send: Opened['send'], out: string, seconds: number, reach: number, signal?: AbortSignal): Promise<void> {
  // Once down and back first, so pictures that load on sight are there.
  await page.executeJavaScript(`(async () => { for (let y = 0; y <= ${reach}; y += innerHeight / 2) { scrollTo(0, y); await new Promise((next) => setTimeout(next, 60)); } scrollTo(0, 0); await new Promise((next) => setTimeout(next, 350)); })()`);
  const reel = strip(out, 30);
  const frames = Math.max(2, Math.round(seconds * 30));
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) {
      reel.stop();
      throw new Error('Stopped.');
    }
    const t = i / (frames - 1);
    const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    await page.executeJavaScript(`new Promise((done) => { scrollTo(0, ${Math.round(eased * reach)}); requestAnimationFrame(() => requestAnimationFrame(done)); })`);
    const taken = await send('Page.captureScreenshot', { format: 'jpeg', quality: 93 });
    await reel.add(Buffer.from(String(taken.data), 'base64'));
  }
  await reel.end();
}
