// The shelf: a place to drop files, images, links and text from anywhere (Explorer, web pages, docked apps, agents'
// replies) and drag them out again into whatever needs them. Files you drop stay where they are; the shelf keeps a
// reference. What has no file of its own (an image dragged off a web page, a pasted screenshot) is saved in the
// shelf's own folder, and goes with its item. Removed items wait in a trash folder for a day, so Undo works.
import { app, BrowserWindow, clipboard, ClipboardItem, ipcMain, nativeImage, screen, session, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import type { ShelfItem } from '../shared/types';
import { WEB_PARTITION } from './browser';
import * as w32 from './win32';

const MAX_DOWNLOAD = 100 * 1024 * 1024;
const TRASH_DAYS = 1;

function shelfFolder(): string {
  return join(app.getPath('userData'), 'shelf');
}

function trashFolder(): string {
  return join(shelfFolder(), '.trash');
}

/** Something to call a file that keeps Windows happy. */
function safeName(name: string, fallback = 'item'): string {
  const cleaned = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return cleaned && !/^\.+$/.test(cleaned) ? cleaned : fallback;
}

/** A path in `folder` for `name` that nothing is using yet: "name.png", "name (2).png"... */
async function freePath(folder: string, name: string): Promise<string> {
  await fs.mkdir(folder, { recursive: true });
  const extension = extname(name);
  const stem = name.slice(0, name.length - extension.length) || 'item';
  for (let index = 1; index < 1000; index++) {
    const candidate = join(folder, index === 1 ? name : `${stem} (${index})${extension}`);
    if (!existsSync(candidate)) {
      return candidate;
    }
  }
  return join(folder, `${stem}-${randomUUID().slice(0, 8)}${extension}`);
}

const EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
};

function withExtension(name: string, mime: string | null): string {
  if (extname(name) || !mime) {
    return name;
  }
  return name + (EXTENSIONS[mime.split(';')[0].trim()] ?? '');
}

async function fileItem(path: string, owned = false): Promise<ShelfItem | null> {
  try {
    const stat = await fs.stat(path);
    return {
      id: randomUUID(),
      kind: stat.isDirectory() ? 'folder' : 'file',
      name: basename(path) || path,
      path,
      owned: owned || undefined,
      size: stat.isDirectory() ? undefined : stat.size,
      addedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

async function saveData(name: string, mime: string | null, data: Uint8Array): Promise<ShelfItem | null> {
  const path = await freePath(shelfFolder(), safeName(withExtension(name, mime)));
  await fs.writeFile(path, data);
  return fileItem(path, true);
}

/** Saves what a link points at (an image dragged off a page) with the browser's own cookies, so signed-in pages work. */
async function saveUrl(url: string, name?: string): Promise<ShelfItem | null> {
  if (url.startsWith('data:')) {
    const match = url.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
    if (!match) {
      return null;
    }
    const data = match[2] ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3]));
    return saveData(name || 'image', match[1] ?? null, data);
  }
  if (!/^https?:\/\//i.test(url)) {
    return null;
  }
  const response = await session.fromPartition(WEB_PARTITION).fetch(url);
  if (!response.ok) {
    return null;
  }
  const length = Number(response.headers.get('content-length') ?? 0);
  if (length > MAX_DOWNLOAD) {
    return null;
  }
  const data = new Uint8Array(await response.arrayBuffer());
  if (data.byteLength > MAX_DOWNLOAD) {
    return null;
  }
  const fromUrl = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
  return saveData(name || fromUrl || 'download', response.headers.get('content-type'), data);
}

/** A picture of a file (Windows' own thumbnail: images, videos, PDFs, documents), or its icon. */
async function thumbnail(path: string, size: number): Promise<string | null> {
  try {
    const image = await nativeImage.createThumbnailFromPath(path, { width: size, height: size });
    if (!image.isEmpty()) {
      return image.toDataURL();
    }
  } catch {
    // Not something Windows has a thumbnail for.
  }
  try {
    const icon = await app.getFileIcon(path, { size: 'large' });
    return icon.isEmpty() ? null : icon.toDataURL();
  } catch {
    return null;
  }
}

/** Moves a file the shelf owns into its trash, where Undo can find it; returns where it went. */
async function trash(path: string): Promise<string | null> {
  if (!path.toLowerCase().startsWith(shelfFolder().toLowerCase()) || !existsSync(path)) {
    return null;
  }
  const target = await freePath(trashFolder(), basename(path));
  await fs.rename(path, target);
  return target;
}

async function untrash(trashed: string, original: string): Promise<boolean> {
  if (!trashed.toLowerCase().startsWith(trashFolder().toLowerCase()) || !existsSync(trashed)) {
    return false;
  }
  await fs.mkdir(dirname(original), { recursive: true });
  await fs.rename(trashed, existsSync(original) ? await freePath(dirname(original), basename(original)) : original);
  return true;
}

async function emptyOldTrash(): Promise<void> {
  const cutoff = Date.now() - TRASH_DAYS * 24 * 3600 * 1000;
  const folder = trashFolder();
  const names = await fs.readdir(folder).catch(() => [] as string[]);
  for (const name of names) {
    const path = join(folder, name);
    const stat = await fs.stat(path).catch(() => null);
    if (stat && stat.mtimeMs < cutoff) {
      await fs.rm(path, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

async function paste(): Promise<ShelfItem[]> {
  const files = w32.clipboardFiles();
  if (files.length) {
    return (await Promise.all(files.map((path) => fileItem(path)))).filter((item): item is ShelfItem => Boolean(item));
  }
  for (const entry of await clipboard.read()) {
    if (entry.types.includes('image/png')) {
      const image = (await entry.getType('image/png')) as Blob;
      const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '.');
      const item = await saveData(`Pasted image ${stamp}.png`, 'image/png', new Uint8Array(await image.arrayBuffer()));
      return item ? [item] : [];
    }
  }
  const text = (await clipboard.readText()).trim();
  if (!text) {
    return [];
  }
  return [textItem(text)];
}

export function textItem(text: string): ShelfItem {
  const url = /^https?:\/\/\S+$/i.test(text) ? text : undefined;
  return {
    id: randomUUID(),
    kind: url ? 'link' : 'text',
    name: url ? url.replace(/^https?:\/\/(www\.)?/i, '') : text.split('\n').find((line) => line.trim())?.trim().slice(0, 80) || 'Text',
    url,
    text: url ? undefined : text,
    addedAt: Date.now(),
  };
}

function inside(zone: { x: number; y: number; width: number; height: number } | undefined, x: number, y: number): boolean {
  return Boolean(zone) && x >= zone!.x && x < zone!.x + zone!.width && y >= zone!.y && y < zone!.y + zone!.height;
}

export function registerShelfIpc(): void {
  void emptyOldTrash();
  ipcMain.handle('shelf:add-paths', async (_event, paths: string[]) =>
    (await Promise.all((paths ?? []).slice(0, 200).map((path) => fileItem(String(path))))).filter((item) => item),
  );
  ipcMain.handle('shelf:add-data', (_event, request: { name: string; mime: string | null; data: Uint8Array }) =>
    saveData(String(request.name || 'item'), request.mime, request.data).catch(() => null),
  );
  ipcMain.handle('shelf:add-url', (_event, request: { url: string; name?: string }) => saveUrl(String(request.url), request.name).catch(() => null));
  ipcMain.handle('shelf:paste', () => paste().catch(() => []));
  // Files the shelf saved whose items are gone (taken into a prompt, say) go after a week.
  ipcMain.handle('shelf:sweep', async (_event, keep: string[]) => {
    const kept = new Set((keep ?? []).map((path) => String(path).toLowerCase()));
    const folder = shelfFolder();
    const cutoff = Date.now() - 7 * 24 * 3600 * 1000;
    for (const name of await fs.readdir(folder).catch(() => [] as string[])) {
      const path = join(folder, name);
      if (name === '.trash' || kept.has(path.toLowerCase())) {
        continue;
      }
      const stat = await fs.stat(path).catch(() => null);
      if (stat && stat.mtimeMs < cutoff) {
        await fs.rm(path, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  });
  ipcMain.handle('shelf:thumbnail', (_event, path: string, size: number) => thumbnail(String(path), Math.min(Math.max(Number(size) || 160, 32), 512)));
  ipcMain.handle('shelf:open', (_event, path: string) => shell.openPath(String(path)));
  ipcMain.handle('shelf:reveal', (_event, path: string) => shell.showItemInFolder(String(path)));
  ipcMain.handle('shelf:exists', (_event, paths: string[]) => (paths ?? []).map((path) => existsSync(String(path))));
  ipcMain.handle('shelf:trash', (_event, path: string) => trash(String(path)).catch(() => null));
  ipcMain.handle('shelf:untrash', (_event, trashed: string, original: string) => untrash(String(trashed), String(original)).catch(() => false));
  ipcMain.handle('shelf:copy', async (_event, item: ShelfItem) => {
    if (item.kind === 'file' && item.path && /\.(png|jpe?g|gif|bmp|webp)$/i.test(item.path)) {
      const image = nativeImage.createFromPath(item.path);
      if (!image.isEmpty()) {
        await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' }) })]);
        return 'image';
      }
    }
    await clipboard.writeText(item.url ?? item.text ?? item.path ?? item.name);
    return 'text';
  });
  // Drags files out as real files, so Explorer, docked apps and upload boxes all take them. Windows runs the drag
  // until the drop; afterwards, a drop that wasn't cancelled (Esc) and didn't end back on the shelf counts as taken.
  ipcMain.handle('shelf:drag', (event, request: { paths: string[]; icon?: string; zone?: { x: number; y: number; width: number; height: number } }) => {
    const paths = (request.paths ?? []).map(String).filter((path) => existsSync(path));
    if (!paths.length) {
      return { dropped: false };
    }
    let icon = request.icon ? nativeImage.createFromDataURL(request.icon) : nativeImage.createEmpty();
    if (!icon.isEmpty()) {
      icon = icon.resize({ width: 64 });
    } else {
      icon = nativeImage.createFromPath(process.execPath).resize({ width: 32 });
    }
    w32.escapePressed();
    event.sender.startDrag({ file: paths[0], files: paths, icon });
    const cancelled = w32.escapePressed();
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) {
      return { dropped: !cancelled };
    }
    const cursor = screen.getCursorScreenPoint();
    const content = win.getContentBounds();
    const zoom = event.sender.getZoomFactor();
    const onShelf = inside(request.zone, (cursor.x - content.x) / zoom, (cursor.y - content.y) / zoom);
    return { dropped: !cancelled && !onShelf };
  });
}
