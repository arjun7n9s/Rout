// The built-in browser: one shared web session (browser tabs, ChatGPT and Gemini), Shields ad-blocking,
// popups, bookmark import from Chrome and Brave, and "open this tab in Chrome / Brave / Edge".
import { app, BrowserWindow, ipcMain, session, type Session, type WebContents } from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, promises as fs, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ElectronBlocker } from '@ghostery/adblocker-electron';

export const WEB_PARTITION = 'persist:rout';

type BrowserId = 'chrome' | 'brave' | 'edge';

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

function findExecutable(browser: BrowserId): string | null {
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

async function importBookmarks(): Promise<ImportedGroup[]> {
  const groups: ImportedGroup[] = [];
  for (const source of PROFILE_ROOTS) {
    if (!existsSync(source.root)) {
      continue;
    }
    let profiles: string[] = [];
    try {
      profiles = readdirSync(source.root).filter((name) => name === 'Default' || /^Profile \d+$/.test(name));
    } catch {
      profiles = [];
    }
    for (const profile of profiles) {
      const file = join(source.root, profile, 'Bookmarks');
      if (!existsSync(file)) {
        continue;
      }
      try {
        const parsed = JSON.parse(await fs.readFile(file, 'utf8')) as { roots?: Record<string, BookmarkNode> };
        const items: ImportedGroup['items'] = [];
        for (const [rootName, root] of Object.entries(parsed.roots ?? {})) {
          const label = rootName === 'bookmark_bar' ? '' : rootName === 'other' ? 'Other' : rootName === 'synced' ? 'Mobile' : '';
          flatten(root, label, items);
        }
        if (items.length) {
          groups.push({
            id: `${source.id}:${profile}`,
            name: profiles.length > 1 ? `${source.name} · ${profile}` : source.name,
            items,
          });
        }
      } catch (error) {
        console.error('Could not read bookmarks', file, error);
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

export function prepareWebSession(getWindow: () => BrowserWindow | null, shields: boolean): Session {
  const ses = session.fromPartition(WEB_PARTITION);
  ses.setUserAgent(cleanUserAgent(ses.getUserAgent()));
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
  ipcMain.handle('browser:bookmarks', () => importBookmarks());
  ipcMain.handle('browser:available', () => ({
    chrome: Boolean(findExecutable('chrome')),
    brave: Boolean(findExecutable('brave')),
    edge: Boolean(findExecutable('edge')),
  }));
  ipcMain.handle('browser:open-in', (_event, browser: BrowserId, url: string) => {
    if (!/^https?:\/\//i.test(url)) {
      return false;
    }
    const executable = findExecutable(browser);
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
