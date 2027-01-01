// The workbench process: started by Rout with --rout-bench, never seen. It asks Windows for the faster graphics card,
// which the rest of Rout has no need of, and a model that runs out of memory takes only this process with it.
import { app, BrowserWindow, net as web, protocol } from 'electron';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import net from 'node:net';
import { dirname, extname, isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { DARKROOM_SCHEME, develop, rehearse, type Order } from './darkroom';

export const BENCH_FLAG = '--rout-bench';
/** Without a graphics card a model may keep the page busy for a minute. Longer than this, and it never comes back. */
const FROZEN_AFTER = Number(process.env.ROUT_BENCH_FROZEN) || 150_000;
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json' };

/** Scenes are drawn two at a time. Each has a room of its own in the card's memory, and an agent may ask for ten at once. */
const drawing = { now: 0, line: [] as Array<() => void> };
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  while (drawing.now >= 2) {
    await new Promise<void>((go) => drawing.line.push(go));
  }
  drawing.now++;
  try {
    return await work();
  } finally {
    drawing.now--;
    drawing.line.shift()?.();
  }
}

export function startBench(): void {
  const pipe = process.env.ROUT_BENCH_PIPE;
  const pages = process.env.ROUT_BENCH_PAGES;
  if (!pipe || !pages) {
    app.exit(2);
    return;
  }
  app.setPath('userData', process.env.ROUT_BENCH_DATA || join(app.getPath('temp'), 'rout-bench'));
  app.commandLine.appendSwitch('force_high_performance_gpu');
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  // Memory several threads share: only Rout's own code runs here, and the narrator is many times faster with it.
  app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');
  // Draws a piece of a page into a canvas: what lies on a screen in a studio (src/stage/pages.ts).
  app.commandLine.appendSwitch('enable-blink-features', 'CanvasDrawElement');
  protocol.registerSchemesAsPrivileged([{ scheme: 'bench', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }, DARKROOM_SCHEME]);
  app.on('window-all-closed', () => app.exit(0));

  void app.whenReady().then(async () => {
    protocol.handle('bench', async (request) => {
      const url = new URL(request.url);
      const name = decodeURIComponent(url.pathname.slice(1));
      const path = url.hostname === 'file' ? name : join(pages, name || 'index.html');
      if (!isAbsolute(path)) {
        return new Response('No', { status: 400 });
      }
      if (request.method === 'PUT' && url.hostname === 'file' && request.body) {
        await mkdir(dirname(path), { recursive: true });
        await finished(Readable.fromWeb(request.body as Parameters<typeof Readable.fromWeb>[0]).pipe(createWriteStream(path)));
        return new Response('ok');
      }
      const answer = await web.fetch(pathToFileURL(path).toString());
      const headers = new Headers(answer.headers);
      headers.set('Access-Control-Allow-Origin', '*');
      const type = TYPES[extname(path).toLowerCase()];
      if (type) {
        headers.set('Content-Type', type);
      }
      return new Response(answer.body, { status: answer.status, headers });
    });

    const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false, webSecurity: false } });
    window.webContents.on('render-process-gone', () => app.exit(3));
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await window.loadURL('bench://pages/index.html');
    await window.webContents.executeJavaScript("new Promise((done) => { const wait = () => (window.bench ? done(true) : setTimeout(wait, 10)); wait(); })");

    let heard = Date.now();
    let asking = false;
    // A new workbench does what was waiting here (bench.ts), so nobody gets an answer from this one.
    let stuck = false;
    const giveUp = (): void => {
      stuck = true;
      app.exit(4);
    };
    setInterval(() => {
      if (!asking) {
        asking = true;
        void window.webContents.executeJavaScript('1').then(() => {
          asking = false;
          heard = Date.now();
        }, () => undefined);
      }
      if (Date.now() - heard > FROZEN_AFTER) {
        giveUp();
      }
    }, 4000);

    const socket = net.connect(pipe);
    socket.on('close', () => app.exit(stuck ? 4 : 0));
    socket.on('error', () => app.exit(stuck ? 4 : 0));
    const say = (message: unknown) => stuck || socket.write(`${JSON.stringify(message)}\n`);
    createInterface({ input: socket }).on('line', (line) => {
      const { id, name, args } = JSON.parse(line) as { id: number; name: string; args: unknown };
      // A scene's scripts are an agent's: they run in a sealed window, not on the workbench's own page.
      const sealed = name === 'develop' ? develop : name === 'rehearse' ? rehearse : null;
      const work = sealed ? inTurn(() => sealed(args as Order) as Promise<unknown>).then((result) => ({ result })) : (window.webContents.executeJavaScript(`window.bench(${JSON.stringify(name)}, ${JSON.stringify(args)})`) as Promise<{ result?: unknown; error?: string }>);
      work.then((answer) => ((answer as { error?: string }).error === 'stuck' ? giveUp() : say({ id, ...answer }))).catch((error: Error) => say({ id, error: error.message }));
    });
    socket.on('connect', () => say({ ready: true }));
  });
}
