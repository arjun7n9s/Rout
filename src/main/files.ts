// Files for the IDE's viewers (images, PDFs, video, 3D models...): served to Rout's own page over rout-file://, only
// from folders you've added, with range requests so video can seek. The browser tabs live in another session and
// can't reach it.
import { app, ipcMain, net, protocol, shell } from 'electron';
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { insideFolder, isKnownFolder } from './folders';
import { FILM_SCHEME } from './motion/serve';

const SCHEME = 'rout-file';

/** Must run before the app is ready, and only once: Rout's files, and the films of Motion (motion/serve.ts). */
export function registerFileScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }, FILM_SCHEME]);
}

/** rout-file://folder/<folder path>/<path inside it>, both URL-encoded. */
function resolveFileUrl(url: string): string | null {
  const parsed = new URL(url);
  if (parsed.hostname !== 'folder') {
    return null;
  }
  const [encodedRoot, ...rest] = parsed.pathname.replace(/^\/+/, '').split('/');
  const root = decodeURIComponent(encodedRoot ?? '');
  const rel = rest.map((part) => decodeURIComponent(part)).join('/');
  if (!root || !isKnownFolder(root)) {
    return null;
  }
  try {
    return insideFolder(root, rel);
  } catch {
    return null;
  }
}

// The viewers fetch() files (3D models, fonts, the hex view) from Rout's own page, which is another origin.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Range',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range',
};

// A previewed web page runs its own scripts. It may use files from your folders, but it can't send anything anywhere.
const PAGE_POLICY =
  "default-src 'self' data: blob: 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; connect-src 'none'; form-action 'none'; frame-src 'none'";

/** "name.ext" in `folder` if that's free, else "name (2).ext" and so on. */
async function freeName(folder: string, name: string): Promise<string> {
  const extension = extname(name);
  const stem = name.slice(0, name.length - extension.length);
  for (let index = 1; index < 1000; index++) {
    const candidate = join(folder, index === 1 ? name : `${stem} (${index})${extension}`);
    if (!existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Too many files called ${name}`);
}

export function registerFileIpc(): void {
  protocol.handle(SCHEME, async (request) => {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }
    const path = resolveFileUrl(request.url);
    if (!path) {
      return new Response('Not found', { status: 404, headers: CORS });
    }
    const range = request.headers.get('range');
    const file = await net.fetch(pathToFileURL(path).toString(), range ? { headers: { range } } : undefined);
    const headers = new Headers(file.headers);
    for (const [name, value] of Object.entries(CORS)) {
      headers.set(name, value);
    }
    if (/^text\/html/i.test(headers.get('content-type') ?? '') || /\.html?$/i.test(path)) {
      headers.set('Content-Security-Policy', PAGE_POLICY);
    }
    return new Response(file.body, { status: file.status, statusText: file.statusText, headers });
  });
  // Files dropped onto a folder in the IDE (from Explorer, or the shelf): moved or copied in, never over anything.
  ipcMain.handle('files:place', async (_event, request: { root: string; rel: string; paths: string[]; mode: 'move' | 'copy' }) => {
    if (!isKnownFolder(request.root)) {
      return { placed: [], error: 'Not one of your folders' };
    }
    const target = insideFolder(request.root, request.rel);
    const placed: string[] = [];
    for (const source of (request.paths ?? []).map(String)) {
      const name = basename(source);
      if (!name || resolve(dirname(source)).toLowerCase() === target.toLowerCase()) {
        continue;
      }
      const destination = await freeName(target, name);
      try {
        if (request.mode === 'move') {
          await fs.rename(source, destination).catch(async (error: NodeJS.ErrnoException) => {
            if (error.code !== 'EXDEV') {
              throw error;
            }
            // Another drive: copy, then remove the original.
            await fs.cp(source, destination, { recursive: true, errorOnExist: true, force: false });
            await fs.rm(source, { recursive: true, force: true });
          });
        } else {
          await fs.cp(source, destination, { recursive: true, errorOnExist: true, force: false });
        }
        placed.push(relative(request.root, destination).split(sep).join('/'));
      } catch (error) {
        return { placed, error: error instanceof Error ? error.message : String(error) };
      }
    }
    return { placed };
  });
  ipcMain.handle('files:open-default', async (_event, root: string, rel: string) => {
    if (!isKnownFolder(root)) {
      return 'Not one of your folders';
    }
    return shell.openPath(insideFolder(root, rel));
  });
  // The 3D viewer's CAD reader (a WebAssembly file shipped with the page): fetch() can't read file:// URLs.
  ipcMain.handle('files:read-asset', async (_event, url: string) => {
    const rendererDir = resolve(join(__dirname, '../renderer')).toLowerCase();
    const path = resolve(fileURLToPath(url));
    if (!path.toLowerCase().startsWith(rendererDir + sep) || !app.isReady()) {
      throw new Error('Not an asset of Rout');
    }
    return fs.readFile(path);
  });
}
