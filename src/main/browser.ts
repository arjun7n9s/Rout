// The built-in browser: one shared web session (browser tabs, ChatGPT and Gemini), Shields ad-blocking,
// popups, bookmark import from Chrome and Brave, and "open this tab in Chrome / Brave / Edge".
import { app, BrowserWindow, ipcMain, nativeImage, session, type Session, type WebContents } from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, promises as fs, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ElectronBlocker } from '@ghostery/adblocker-electron';
import type { BookmarkProfile } from '../shared/types';

export const WEB_PARTITION = 'persist:rout';

export type BrowserId = 'chrome' | 'brave' | 'edge';

const localAppData = process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local');
const programFiles = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], localAppData].filter(Boolean) as string[];

const EXECUTABLES: Record<BrowserId, string[]> = {
  chrome: programFiles.map((root) => join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')),
  brave: programFiles.map((root) => join(root, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')),
  edge: programFiles.map((root) => join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
};

const PROFILE_ROOTS: Array<{ id: 'chrome' | 'brave'; name: string; root: string }> = [
  { id: 'chrome', name: 'Chrome', root: join(localAppData, 'Google', 'Chrome', 'User Data') },
  { id: 'brave', name: 'Brave', root: join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data') },
];

// Sign-in popups must stay real popups: the page that opened them waits for an answer.
const AUTH_HOSTS = [
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
  'login.live.com',
  'auth.openai.com',
  'auth0.openai.com',
  'github.com',
  'x.com',
  'api.x.com',
];

interface BookmarkNode {
  type?: string;
  name?: string;
  url?: string;
  children?: BookmarkNode[];
}

export interface ImportedGroup {
  id: string;
  name: string;
  items: Array<{ title: string; url: string; folder: string }>;
}

interface ProfileInfo {
  name?: string;
  gaia_name?: string;
  user_name?: string;
  profile_highlight_color?: number;
  default_avatar_fill_color?: number;
}

export function findBrowser(browser: BrowserId): string | null {
  return EXECUTABLES[browser].find((candidate) => existsSync(candidate)) ?? null;
}

function flatten(node: BookmarkNode | undefined, folder: string, out: ImportedGroup['items']): void {
  if (!node || out.length >= 3000) {
    return;
  }
  if (node.type === 'url' && node.url && /^https?:/i.test(node.url)) {
    out.push({ title: node.name || node.url, url: node.url, folder });
    return;
  }
  for (const child of node.children ?? []) {
    flatten(child, node.type === 'folder' && node.name ? (folder ? `${folder} / ${node.name}` : node.name) : folder, out);
  }
}

/** A browser's profiles as it lists them in Local State: folder name → name, account, colours. */
function profileInfo(root: string): { order: string[]; info: Record<string, ProfileInfo> } {
  try {
    const state = JSON.parse(readFileSync(join(root, 'Local State'), 'utf8')) as { profile?: { info_cache?: Record<string, ProfileInfo>; profiles_order?: string[] } };
    return { order: state.profile?.profiles_order ?? [], info: state.profile?.info_cache ?? {} };
  } catch {
    return { order: [], info: {} };
  }
}

function profileDirs(root: string): string[] {
  const { order } = profileInfo(root);
  let dirs: string[] = [];
  try {
    dirs = readdirSync(root).filter((name) => name === 'Default' || /^Profile \d+$/.test(name));
  } catch {
    dirs = [];
  }
  // In the order the browser shows them; any it doesn't list go last.
  return dirs.sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999) || a.localeCompare(b, undefined, { numeric: true }));
}

/**
 * A profile's bookmarks. Chrome keeps the ones saved to your Google account in AccountBookmarks, apart from the
 * local ones in Bookmarks, so both are read (and a bookmark that's in both counts once).
 */
async function readProfileBookmarks(dir: string): Promise<ImportedGroup['items']> {
  const items: ImportedGroup['items'] = [];
  for (const fileName of ['Bookmarks', 'AccountBookmarks']) {
    const file = join(dir, fileName);
    if (!existsSync(file)) {
      continue;
    }
    try {
      const parsed = JSON.parse(await fs.readFile(file, 'utf8')) as { roots?: Record<string, BookmarkNode> };
      for (const [rootName, root] of Object.entries(parsed.roots ?? {})) {
        const label = rootName === 'bookmark_bar' ? '' : rootName === 'other' ? 'Other' : rootName === 'synced' ? 'Mobile' : '';
        flatten(root, label, items);
      }
    } catch (error) {
      console.error('Could not read bookmarks', file, error);
    }
  }
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.url) && Boolean(seen.add(item.url)));
}

/** A profile picture as a small data URL: the Google account picture, else the avatar Chrome badges the profile with. */
function profileAvatar(dir: string): string | null {
  for (const fileName of ['Google Profile Picture.png', 'Google Profile.ico']) {
    const file = join(dir, fileName);
    if (!existsSync(file)) {
      continue;
    }
    const image = nativeImage.createFromPath(file);
    if (!image.isEmpty()) {
      return image.resize({ width: 64, height: 64, quality: 'best' }).toDataURL();
    }
  }
  return null;
}

/** Chrome stores colours as signed ARGB integers. */
function cssColor(value: number | undefined): string | null {
  if (typeof value !== 'number') {
    return null;
  }
  const rgb = value >>> 0;
  return `rgb(${(rgb >> 16) & 0xff}, ${(rgb >> 8) & 0xff}, ${rgb & 0xff})`;
}

/** Every Chrome and Brave profile on this PC, with its picture, name and how many bookmarks it has. */
async function bookmarkProfiles(): Promise<BookmarkProfile[]> {
  const profiles: BookmarkProfile[] = [];
  for (const source of PROFILE_ROOTS) {
    if (!existsSync(source.root)) {
      continue;
    }
    const { info } = profileInfo(source.root);
    for (const dirName of profileDirs(source.root)) {
      const dir = join(source.root, dirName);
      const details = info[dirName] ?? {};
      profiles.push({
        id: `${source.id}:${dirName}`,
        browser: source.id,
        browserName: source.name,
        name: details.name || details.gaia_name || dirName,
        email: details.user_name ?? '',
        avatar: profileAvatar(dir),
        color: cssColor(details.profile_highlight_color ?? details.default_avatar_fill_color),
        count: (await readProfileBookmarks(dir)).length,
      });
    }
  }
  return profiles;
}

/** The bookmarks of the profiles you picked (ids from bookmarkProfiles), one group per profile. */
async function importBookmarks(ids: string[]): Promise<ImportedGroup[]> {
  const groups: ImportedGroup[] = [];
  for (const source of PROFILE_ROOTS) {
    const { info } = profileInfo(source.root);
    for (const dirName of profileDirs(source.root)) {
      const id = `${source.id}:${dirName}`;
      if (!ids.includes(id)) {
        continue;
      }
      const items = await readProfileBookmarks(join(source.root, dirName));
      if (items.length) {
        const details = info[dirName] ?? {};
        groups.push({ id, name: `${source.name} · ${details.name || details.gaia_name || dirName}`, items });
      }
    }
  }
  return groups;
}

let blocker: ElectronBlocker | null = null;
let shieldsOn = false;
const blockedCounts = new Map<number, number>();
const pendingCounts = new Set<number>();
let countTimer: NodeJS.Timeout | null = null;

async function enableShields(ses: Session, getWindow: () => BrowserWindow | null): Promise<void> {
  if (!blocker) {
    const cache = join(app.getPath('userData'), 'shields-engine.bin');
    blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
      path: cache,
      read: async (path: string) => new Uint8Array(await fs.readFile(path)),
      write: async (path: string, data: Uint8Array) => fs.writeFile(path, data),
    });
    blocker.on('request-blocked', (request: { tabId?: number }) => {
      const id = request.tabId;
      if (typeof id !== 'number' || id < 0) {
        return;
      }
      blockedCounts.set(id, (blockedCounts.get(id) ?? 0) + 1);
      pendingCounts.add(id);
      if (!countTimer) {
        countTimer = setTimeout(() => {
          countTimer = null;
          const win = getWindow();
          if (!win || win.isDestroyed()) {
            pendingCounts.clear();
            return;
          }
          for (const pending of pendingCounts) {
            win.webContents.send('browser:blocked', { webContentsId: pending, count: blockedCounts.get(pending) ?? 0 });
          }
          pendingCounts.clear();
        }, 600);
      }
    });
  }
  blocker.enableBlockingInSession(ses);
  shieldsOn = true;
}

function disableShields(ses: Session): void {
  if (blocker && shieldsOn) {
    blocker.disableBlockingInSession(ses);
  }
  shieldsOn = false;
}

function cleanUserAgent(agent: string): string {
  // Some sites (Google sign-in among them) refuse "embedded" browsers; present as the Chrome Rout is built on.
  return agent.replace(/\s+Electron\/\S+/i, '').replace(/\s+rout\/\S+/i, '');
}

/**
 * The system's preferred languages for Accept-Language, expanded the way Chrome does it: en-IN, en-US -> en-IN,en-US,en.
 * Chromium adds the q-values. Rout only ships the English locale, which would otherwise make every site assume en-US.
 */
function acceptLanguages(): string {
  const languages = app.getPreferredSystemLanguages();
  const tags: string[] = [];
  languages.forEach((language, index) => {
    const base = language.split('-')[0];
    if (!tags.includes(language)) {
      tags.push(language);
    }
    if (base !== languages[index + 1]?.split('-')[0] && !tags.includes(base)) {
      tags.push(base);
    }
  });
  return (tags.length > 0 ? tags : ['en-US', 'en']).slice(0, 10).join(',');
}

export async function prepareWebSession(getWindow: () => BrowserWindow | null, shields: boolean): Promise<Session> {
  const ses = session.fromPartition(WEB_PARTITION);
  // A plain content script in the web session, including embedded players. No Node or IPC in website frames.
  const hints = join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources'), 'media-hint');
  await ses.extensions.loadExtension(hints).catch((error) => console.warn('Playback hints unavailable', error));
  ses.setUserAgent(cleanUserAgent(ses.getUserAgent()), acceptLanguages());
  const allowed = new Set(['media', 'notifications', 'fullscreen', 'clipboard-sanitized-write', 'clipboard-read', 'pointerLock']);
  ses.setPermissionRequestHandler((_contents, permission, callback) => callback(allowed.has(permission)));
  if (shields) {
    enableShields(ses, getWindow).catch((error) => console.error('Shields could not start', error));
  }
  return ses;
}

/** Popups from web pages: sign-in windows stay popups, everything else opens as a Rout tab. */
export function handleWebContents(contents: WebContents, getWindow: () => BrowserWindow | null): void {
  if (contents.getType() !== 'webview') {
    return;
  }
  contents.setWindowOpenHandler(({ url }) => {
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      return { action: 'deny' };
    }
    if (AUTH_HOSTS.some((authHost) => host === authHost || host.endsWith(`.${authHost}`))) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true, backgroundColor: '#ffffff' },
      };
    }
    if (/^https?:/i.test(url)) {
      const win = getWindow();
      win?.webContents.send('browser:open-url', url);
    }
    return { action: 'deny' };
  });
}

export function registerBrowserIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('browser:bookmark-profiles', () => bookmarkProfiles());
  ipcMain.handle('browser:bookmarks', (_event, ids: unknown) => importBookmarks(Array.isArray(ids) ? ids.map(String) : []));
  ipcMain.handle('browser:available', () => ({
    chrome: Boolean(findBrowser('chrome')),
    brave: Boolean(findBrowser('brave')),
    edge: Boolean(findBrowser('edge')),
  }));
  ipcMain.handle('browser:open-in', (_event, browser: BrowserId, url: string) => {
    if (!/^https?:\/\//i.test(url)) {
      return false;
    }
    const executable = findBrowser(browser);
    if (!executable) {
      return false;
    }
    spawn(executable, [url], { detached: true, stdio: 'ignore' }).unref();
    return true;
  });
  ipcMain.handle('browser:shields', () => shieldsOn);
  ipcMain.handle('browser:set-shields', async (_event, enabled: boolean) => {
    const ses = session.fromPartition(WEB_PARTITION);
    if (enabled) {
      await enableShields(ses, getWindow);
    } else {
      disableShields(ses);
    }
    return shieldsOn;
  });
}
