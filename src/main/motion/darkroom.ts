// The darkroom: draws a scene's painted shots and studios on the graphics card, frame by frame, and writes each one down as
// a small film.
// The engine that draws finished films has no way to the graphics card on Windows, and one frame of a shot takes it seconds.
// This runs in the workbench's process, in a window that sees the film's folder and nothing else.
import { BrowserWindow, net, session, type Session } from 'electron';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DARKROOM_SCHEME = {
  scheme: 'rout-take',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
};

export interface Order {
  /** The film's folder, the scene in it (compositions/desk.html), and where the takes go. */
  root: string;
  scene: string;
  out: string;
  ffmpeg: string;
  width: number;
  height: number;
  fps: number;
  /** Pixels for each pixel of the film: 2 for a film twice as large. */
  size: number;
  /** The styles of the fonts the scene names, and the folder their files are in. */
  fonts: { css: string; pack: string };
}

export interface Take {
  /** Which of the scene's shots it is, counted from 0. */
  shot: number;
  /** What stands in front of the type in it, see-through everywhere else. */
  front: boolean;
  /** A studio without a back is see-through too. */
  clear: boolean;
  path: string;
}

/** Where the labels of a studio stick, frame by frame: from left, from top, how far away, to be seen or not. */
export interface Pins {
  shot: number;
  spots: number[][][];
}

const AT_ONCE = 6;
/** So many pictures are taken of a studio for each frame. */
const PICTURES = 40;
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const POLICY = "default-src rout-take: data: blob: 'unsafe-inline'; script-src rout-take: 'unsafe-inline' 'unsafe-eval' blob: data:; worker-src blob:; connect-src rout-take: data: blob:; frame-src 'none'; form-action 'none'";

type Layer = Omit<Take, 'path'>;

/** The scene alone on a page, with the film's own head: its scripts, fonts and colours. */
function page(index: string, order: Order): string {
  const head = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(index)?.[1] ?? '';
  const start = async (scene: string): Promise<{ seconds: number; layers: Layer[]; pinned: number[] }> => {
    interface Stage { box: Element; ready: Promise<void>; settle(): Promise<number[][]> }
    const film = window as unknown as { __timelines: Record<string, { time(at: number): void; duration(): number }>; __kitStages?: Stage[]; take: unknown };
    film.__timelines = {};
    const answer = await fetch(`/${scene}`);
    const source = new DOMParser().parseFromString(await answer.text(), 'text/html');
    const content = source.querySelector('template')?.content ?? source.body;
    const scripts = [...content.querySelectorAll('script')];
    scripts.forEach((script) => script.remove());
    document.querySelector('#stage')?.append(document.importNode(content, true));
    const root = document.querySelector<HTMLElement>('#stage [data-composition-id]');
    if (root) {
      Object.assign(root.style, { width: `${root.dataset.width}px`, height: `${root.dataset.height}px` });
    }
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
    for (const old of scripts) {
      const script = document.createElement('script');
      [...old.attributes].forEach(({ name, value }) => script.setAttribute(name, value));
      script.textContent = old.textContent;
      const ready = old.src || old.type === 'module' ? new Promise((done) => (script.onload = script.onerror = done)) : null;
      document.querySelector('#stage')?.append(script);
      await ready;
    }
    await new Promise((done) => setTimeout(done, 30));
    const timeline = film.__timelines[root?.dataset.compositionId ?? ''];
    if (!root || !timeline) {
      throw new Error('This scene has no timeline.');
    }
    const boxes = [...document.querySelectorAll('.kit-shot')];
    const layers = boxes.flatMap((box, shot) => [...box.querySelectorAll<HTMLCanvasElement>(':scope > canvas')].map((canvas, i) => ({ shot, front: i > 0, clear: canvas.dataset.clear !== undefined, canvas })));
    // A studio needs its models and pictures first.
    const stages = film.__kitStages ?? [];
    await Promise.all(stages.map((one) => one.ready));
    // Frames are packed by workers. On the page itself Chromium waits for a quiet moment to do it, and a window that is never
    // shown has none.
    const packer = `const page = new OffscreenCanvas(1, 1); const pen = page.getContext('bitmaprenderer');
      onmessage = async ({ data: { frame, front } }) => {
        page.width = frame.width; page.height = frame.height; pen.transferFromImageBitmap(frame);
        const packed = await (await page.convertToBlob(front ? { type: 'image/webp', quality: 0.94 } : { type: 'image/jpeg', quality: 0.96 })).arrayBuffer();
        postMessage(packed, [packed]);
      };`;
    const workers = Array.from({ length: 6 }, () => ({ worker: new Worker(URL.createObjectURL(new Blob([packer], { type: 'text/javascript' }))), last: Promise.resolve() as Promise<unknown> }));
    let turn = 0;
    const packed = (canvas: HTMLCanvasElement, front: boolean): Promise<Uint8Array> => {
      const one = workers[turn++ % workers.length];
      const copy = new OffscreenCanvas(canvas.width, canvas.height);
      copy.getContext('2d', { alpha: front })?.drawImage(canvas, 0, 0);
      const frame = copy.transferToImageBitmap();
      const done = one.last.then(
        () =>
          new Promise<Uint8Array>((resolve, reject) => {
            one.worker.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => resolve(new Uint8Array(data));
            one.worker.onerror = () => reject(new Error('A frame could not be packed.'));
            one.worker.postMessage({ frame, front }, [frame]);
          }),
      );
      one.last = done.catch(() => undefined);
      return done;
    };
    film.take = async (from: number, to: number, fps: number): Promise<{ pictures: Uint8Array[]; spots: number[][][][] }> => {
      const pictures: Array<Promise<Uint8Array>> = [];
      const spots: number[][][][] = [];
      for (let n = from; n < to; n++) {
        timeline.time(n / fps + 0.0002);
        // The kit paints as soon as the timeline has settled.
        await null;
        spots.push(await Promise.all(stages.map((one) => one.settle())));
        pictures.push(...layers.map(({ canvas, front, clear }) => packed(canvas, front || clear)));
      }
      return { pictures: await Promise.all(pictures), spots };
    };
    return { seconds: Number(root.dataset.duration) || timeline.duration(), layers: layers.map(({ shot, front, clear }) => ({ shot, front, clear })), pinned: stages.map(({ box }) => boxes.indexOf(box)) };
  };
  return `<!doctype html><html><head><meta charset="utf-8"><script>window.__kitPictures = ${PICTURES};</script><style>${order.fonts.css}</style>${head}<style>html,body{margin:0;background:#000}#stage{position:relative;width:${order.width}px;height:${order.height}px;overflow:hidden}</style></head>
<body><div id="stage"></div><script>window.ready = (${start.toString()})(${JSON.stringify(order.scene)});</script></body></html>`;
}

function sealed(order: Order): Session {
  const own = session.fromPartition(`darkroom-${Date.now().toString(36)}`);
  own.webRequest.onBeforeRequest((details, answer) => answer({ cancel: !/^(rout-take|data|blob|devtools):/i.test(details.url) }));
  const root = resolve(order.root);
  own.protocol.handle(DARKROOM_SCHEME.scheme, async (request) => {
    const rel = decodeURIComponent(new URL(request.url).pathname.slice(1));
    const headers = new Headers({ 'Content-Security-Policy': POLICY });
    if (rel === '__take.html') {
      const index = await (await net.fetch(pathToFileURL(join(root, 'index.html')).toString())).text();
      headers.set('Content-Type', TYPES['.html']);
      return new Response(page(index, order), { headers });
    }
    const font = /^__rout\/fonts\/([a-z0-9-]+\/[a-z0-9]+\.woff2)$/.exec(rel)?.[1];
    const path = font && order.fonts.pack ? join(order.fonts.pack, font) : resolve(root, rel);
    if (!font && !path.toLowerCase().startsWith(root.toLowerCase() + sep)) {
      return new Response('No', { status: 403 });
    }
    // A film on a screen is read in pieces, wherever it is wound to.
    const range = request.headers.get('range');
    const file = await net.fetch(pathToFileURL(path).toString(), range ? { headers: { range } } : undefined).catch(() => null);
    if (!file) {
      return new Response('Not found', { status: 404 });
    }
    for (const name of ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges']) {
      const value = (name === 'Content-Type' && TYPES[extname(path).toLowerCase()]) || file.headers.get(name);
      if (value) {
        headers.set(name, value);
      }
    }
    return new Response(file.body, { status: file.status, headers });
  });
  return own;
}

interface Writer {
  add(picture: Uint8Array): Promise<void>;
  end(): Promise<void>;
}

/** Packs pictures into a film as they come. Seen again only by the engine, so it keeps nearly everything. */
function writer(order: Order, path: string, clear: boolean): Writer {
  const input = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(order.fps), '-c:v', clear ? 'webp' : 'mjpeg', '-i', 'pipe:0'];
  const output = clear
    ? ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '12', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-auto-alt-ref', '0', '-g', '15']
    : ['-vf', 'scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '9', '-pix_fmt', 'yuv420p', '-g', '15', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'];
  const child = spawn(order.ffmpeg, [...input, ...output, path], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let said = '';
  let broken: Error | null = null;
  child.stderr.on('data', (data: Buffer) => (said = (said + data.toString('utf8')).slice(-400)));
  child.stdin.on('error', (error) => (broken ??= error));
  child.on('error', (error) => (broken ??= error));
  const closed = once(child, 'close') as Promise<[number]>;
  return {
    async add(picture) {
      if (broken) {
        throw new Error(said.trim() || (broken as Error).message);
      }
      if (!child.stdin.write(picture)) {
        await Promise.race([once(child.stdin, 'drain'), closed]);
      }
    },
    async end() {
      child.stdin.end();
      const [code] = await closed;
      if (code !== 0) {
        throw new Error(said.trim() || `FFmpeg stopped (${code}).`);
      }
    },
  };
}

export async function develop(order: Order): Promise<{ seconds: number; takes: Take[]; pins: Pins[] }> {
  const window = new BrowserWindow({ show: false, width: 640, height: 360, webPreferences: { session: sealed(order), sandbox: true, contextIsolation: true, backgroundThrottling: false, zoomFactor: 1 } });
  const web = window.webContents;
  let last = '';
  web.on('console-message', (event) => {
    if (event.level === 'error') {
      last = event.message;
    }
  });
  web.on('will-navigate', (event) => event.preventDefault());
  web.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    // The page is as large as the film, whatever the screen: a frame height is a frame height.
    const view = { width: order.width, height: order.height };
    const emulate = () => web.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: view, viewPosition: { x: 0, y: 0 }, viewSize: view, deviceScaleFactor: order.size, scale: 1 });
    web.once('did-start-navigation', emulate);
    await window.loadURL(`${DARKROOM_SCHEME.scheme}://film/__take.html`);
    const { seconds, layers, pinned } = (await web.executeJavaScript('window.ready').catch((error: Error) => {
      throw new Error(last || error.message);
    })) as { seconds: number; layers: Layer[]; pinned: number[] };
    if (!layers.length) {
      throw new Error(last || 'There is no painted shot in this scene.');
    }
    await mkdir(order.out, { recursive: true });
    const takes = layers.map((layer) => ({ ...layer, path: join(order.out, `${layer.shot}${layer.front ? '-front.webm' : layer.clear ? '.webm' : '.mp4'}`) }));
    const writers = takes.map(({ path, front, clear }) => writer(order, path, front || clear));
    const pins = pinned.map((shot): Pins => ({ shot, spots: [] }));
    const frames = Math.max(1, Math.round(seconds * order.fps));
    for (let n = 0; n < frames; n += AT_ONCE) {
      const { pictures, spots } = (await web.executeJavaScript(`take(${n}, ${Math.min(frames, n + AT_ONCE)}, ${order.fps})`)) as { pictures: Uint8Array[]; spots: number[][][][] };
      spots.forEach((frame) => frame.forEach((one, i) => pins[i].spots.push(one)));
      for (const [i, picture] of pictures.entries()) {
        await writers[i % writers.length].add(picture);
      }
    }
    await Promise.all(writers.map((one) => one.end()));
    return { seconds, takes, pins: pins.filter(({ spots }) => spots[0]?.length) };
  } finally {
    window.destroy();
  }
}
