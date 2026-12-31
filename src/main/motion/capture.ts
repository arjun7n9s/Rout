// Taking pictures of web pages for a film: a still, one element, the whole page, or a smooth scroll as footage. The page
// opens in a hidden window with nobody signed in, so nothing of the person's shows up in a film by accident.
import { BrowserWindow, session } from 'electron';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { hideChildConsole } from '../console';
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

export async function capture(film: Film, shot: Shot, signal?: AbortSignal): Promise<{ rel: string; title: string; width: number; height: number }> {
  if (!/^https?:\/\//i.test(shot.url)) {
    throw new Error('Give the full address of a page, starting with https://.');
  }
  const width = Math.min(2560, Math.max(320, Math.round(shot.width ?? 1440)));
  const height = Math.min(2560, Math.max(320, Math.round(shot.height ?? 900)));
  const own = session.fromPartition(`rout-capture-${randomUUID()}`);
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  own.on('will-download', (event) => event.preventDefault());
  const window = new BrowserWindow({ show: false, width, height, useContentSize: true, webPreferences: { offscreen: true, session: own, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  const page = window.webContents;
  page.setAudioMuted(true);
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    // The tools that size the page only answer once there is one.
    await window.loadURL('about:blank');
    page.debugger.attach('1.3');
    const send = (method: string, params: object = {}): Promise<Record<string, unknown>> => page.debugger.sendCommand(method, params) as Promise<Record<string, unknown>>;
    const scale = width <= 1000 ? 2 : 1.5;
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: width < 700 });
    if (shot.dark) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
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
    await mkdir(film.path('assets'), { recursive: true });
    if (shot.scroll) {
      const rel = film.freeName(`${shot.name}.mp4`);
      const reach = Math.max(0, Math.min(about.height, 14_000) - height);
      await scrolled(page, send, film.path(rel), Math.min(20, shot.scroll), reach, signal);
      return { rel, title: about.title, width: Math.round(width * scale), height: Math.round(height * scale) };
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
      clip = { x: 0, y: 0, width, height: Math.min(about.height, 12_000), scale: 1 };
    }
    const taken = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: Boolean(clip), ...(clip ? { clip } : {}) });
    const rel = film.freeName(`${shot.name}.png`);
    await mkdir(dirname(film.path(rel)), { recursive: true });
    await writeFile(film.path(rel), Buffer.from(String(taken.data), 'base64'));
    return { rel, title: about.title, width: Math.round((clip?.width ?? width) * scale), height: Math.round((clip?.height ?? height) * scale) };
  } finally {
    if (page.debugger.isAttached()) {
      page.debugger.detach();
    }
    window.destroy();
    void own.clearStorageData().catch(() => undefined);
  }
}

/** Films the page going by, a frame at a time, so it's smooth however slow the page is. */
async function scrolled(page: Electron.WebContents, send: (method: string, params?: object) => Promise<Record<string, unknown>>, out: string, seconds: number, reach: number, signal?: AbortSignal): Promise<void> {
  const program = await locate('ffmpeg');
  if (!program) {
    throw new Error('FFmpeg is missing.');
  }
  // Once down and back first, so pictures that load on sight are there.
  await page.executeJavaScript(`(async () => { for (let y = 0; y <= ${reach}; y += innerHeight / 2) { scrollTo(0, y); await new Promise((next) => setTimeout(next, 60)); } scrollTo(0, 0); await new Promise((next) => setTimeout(next, 350)); })()`);
  const child = spawn(program, ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', '30', '-i', '-', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-crf', '17', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-g', '15', '-movflags', '+faststart', out], {
    windowsHide: hideChildConsole(),
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  let words = '';
  child.stderr.on('data', (data: Buffer) => {
    words = (words + data.toString('utf8')).slice(-400);
  });
  child.stdin.on('error', () => undefined);
  const ended = new Promise<number | null>((resolve) => child.once('close', resolve));
  const frames = Math.max(2, Math.round(seconds * 30));
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) {
      child.kill();
      throw new Error('Stopped.');
    }
    const t = i / (frames - 1);
    const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    await page.executeJavaScript(`new Promise((done) => { scrollTo(0, ${Math.round(eased * reach)}); requestAnimationFrame(() => requestAnimationFrame(done)); })`);
    const taken = await send('Page.captureScreenshot', { format: 'jpeg', quality: 93 });
    child.stdin.write(Buffer.from(String(taken.data), 'base64'));
  }
  child.stdin.end();
  if ((await ended) !== 0) {
    throw new Error(`The scroll couldn't be filmed. ${words}`);
  }
}
