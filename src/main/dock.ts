// Docked windows: real app windows (browsers, desktop AI apps, any window) embedded into Rout's own window.
//
// A docked window becomes a child of Rout's window. It leaves the taskbar and Alt+Tab, moves and clips with Rout,
// and clicking into it keeps Rout the active window. When it is popped out, undocked, or Rout quits, the window gets
// its original styles back and is a normal window again. (If Rout itself crashed, Windows would close embedded
// windows along with it, so normal quits always hand them back first.)
import { BrowserWindow, ipcMain, screen } from 'electron';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as w32 from './win32';
import { findBrowser, type BrowserId } from './browser';

export interface DockRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DockInfo {
  id: string;
  hwnd: number;
  exe: string;
  title: string;
  appKey: string;
}

interface Dock extends DockInfo {
  /** Where the UI wants it, in CSS pixels of Rout's window; null while its tab isn't showing. */
  target: DockRect | null;
  /** Where Rout last put it, in client pixels of Rout's window. */
  placed: w32.WinRect | null;
  parked: boolean;
  original: w32.EmbedState;
  originalRect: w32.WinRect | null;
}

type DockEvent = { type: 'closed' | 'popped'; id: string } | { type: 'title'; id: string; title: string };

const BROWSERS = new Set<string>(['chrome', 'brave', 'edge']);

// How to recognise each known app's window once it is running.
const MATCHERS: Record<string, (info: w32.WindowInfo) => boolean> = {
  chrome: (info) => /\\chrome\.exe$/i.test(info.exe),
  brave: (info) => /\\brave\.exe$/i.test(info.exe),
  edge: (info) => /\\msedge\.exe$/i.test(info.exe),
  chatgpt: (info) => /\\WindowsApps\\OpenAI\./i.test(info.exe) || /\\(ChatGPT|Codex)\.exe$/i.test(info.exe),
  claude: (info) => /\\WindowsApps\\Claude_/i.test(info.exe) || /\\claude\.exe$/i.test(info.exe),
  gemini: (info) => /gemini/i.test(info.exe),
  'grok-bot': (info) => /grok/i.test(info.exe),
  cursor: (info) => /\\cursor\.exe$/i.test(info.exe),
  kiro: (info) => /\\kiro\.exe$/i.test(info.exe),
  antigravity: (info) => /antigravity/i.test(info.exe),
  bob: (info) => /\\(ibm[ -]?)?bob[^\\]*\.exe$/i.test(info.exe),
  vector: (info) => /\\vector\.exe$/i.test(info.exe),
};

const docks = new Map<string, Dock>();
// The UI's latest layout, kept so a window attached later (launch, restart) goes straight to its slot.
let lastLayout = new Map<string, DockRect | null>();
let routHwnd = 0;
let mainWindow: BrowserWindow | null = null;
let applyQueued = false;
let pollTimer: NodeJS.Timeout | null = null;
let pollTick = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function emit(event: DockEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('dock:event', event);
  }
}

function info(dock: Dock): DockInfo {
  return { id: dock.id, hwnd: dock.hwnd, exe: dock.exe, title: dock.title, appKey: dock.appKey };
}

function sane(rect: w32.WinRect): boolean {
  return rect.left > -10000 && rect.top > -10000 && rect.right - rect.left > 100 && rect.bottom - rect.top > 80;
}

function near(a: w32.WinRect, b: w32.WinRect, tolerance: number): boolean {
  return (
    Math.abs(a.left - b.left) <= tolerance &&
    Math.abs(a.top - b.top) <= tolerance &&
    Math.abs(a.right - b.right) <= tolerance &&
    Math.abs(a.bottom - b.bottom) <= tolerance
  );
}

function scheduleApply(): void {
  if (applyQueued) {
    return;
  }
  applyQueued = true;
  setImmediate(() => {
    applyQueued = false;
    try {
      apply();
    } catch (error) {
      console.error('Dock layout failed', error);
    }
  });
}

function drop(dock: Dock, reason: 'closed' | 'popped' | null): void {
  docks.delete(dock.id);
  if (reason) {
    emit({ type: reason, id: dock.id });
  }
  if (!docks.size && pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

/** Rout's window rect in screen pixels, centred and scaled, for windows that are handed back. */
function handBackRect(scale = 0.7): w32.WinRect | null {
  const win = mainWindow;
  if (!win || win.isDestroyed()) {
    return null;
  }
  const bounds = screen.dipToScreenRect(win, win.getBounds());
  const width = Math.round(bounds.width * scale);
  const height = Math.round(bounds.height * scale);
  const left = bounds.x + Math.round((bounds.width - width) / 2);
  const top = bounds.y + Math.round((bounds.height - height) / 2);
  return { left, top, right: left + width, bottom: top + height };
}

/** Puts every docked window over its slot inside Rout's window, or parks it out of view. */
function apply(): void {
  const win = mainWindow;
  if (!win || win.isDestroyed() || !docks.size) {
    return;
  }
  const content = win.getContentBounds();
  const zoom = win.webContents.getZoomFactor();
  const origin = w32.clientOrigin(routHwnd);
  let refocusRout = false;
  for (const dock of [...docks.values()]) {
    if (!w32.isWindow(dock.hwnd)) {
      drop(dock, 'closed');
      continue;
    }
    if (!dock.target) {
      if (!dock.parked) {
        w32.parkChild(dock.hwnd);
        dock.parked = true;
        dock.placed = null;
        // Keystrokes should never go to a window nobody can see.
        refocusRout = true;
      }
      continue;
    }
    const physical = screen.dipToScreenRect(win, {
      x: Math.round(content.x + dock.target.x * zoom),
      y: Math.round(content.y + dock.target.y * zoom),
      width: Math.max(1, Math.round(dock.target.width * zoom)),
      height: Math.max(1, Math.round(dock.target.height * zoom)),
    });
    const rect = {
      left: physical.x - origin.x,
      top: physical.y - origin.y,
      right: physical.x - origin.x + physical.width,
      bottom: physical.y - origin.y + physical.height,
    };
    if (!dock.placed || !near(dock.placed, rect, 0)) {
      w32.placeChild(dock.hwnd, rect);
      dock.placed = rect;
      dock.parked = false;
    }
  }
  if (refocusRout && win.isFocused()) {
    win.webContents.focus();
  }
}

/** Notices windows that closed, retitled, maximized or minimized themselves, or were taken back by their app. */
function poll(): void {
  pollTick += 1;
  const origin = routHwnd ? w32.clientOrigin(routHwnd) : { x: 0, y: 0 };
  for (const dock of [...docks.values()]) {
    if (!w32.isWindow(dock.hwnd)) {
      drop(dock, 'closed');
      continue;
    }
    if (pollTick % 3 === 0) {
      const title = w32.titleOf(dock.hwnd);
      if (title && title !== dock.title) {
        dock.title = title;
        emit({ type: 'title', id: dock.id, title });
      }
    }
    if (w32.parentOf(dock.hwnd) !== routHwnd) {
      // The app pulled its window back out (or rebuilt it): it is not ours any more.
      drop(dock, 'popped');
      continue;
    }
    if (dock.parked || !dock.placed) {
      continue;
    }
    if (w32.isMinimized(dock.hwnd) || w32.isMaximized(dock.hwnd)) {
      // Its own minimize/maximize buttons: keep it in its slot.
      w32.restoreWindow(dock.hwnd);
      dock.placed = null;
      scheduleApply();
      continue;
    }
    const screenRect = w32.windowRect(dock.hwnd);
    const now = { left: screenRect.left - origin.x, top: screenRect.top - origin.y, right: screenRect.right - origin.x, bottom: screenRect.bottom - origin.y };
    if (!near(now, dock.placed, 2)) {
      // Dragged by its own title area, or it resized itself: back into the slot.
      dock.placed = null;
      scheduleApply();
    }
  }
}

function ensurePolling(): void {
  if (!pollTimer && docks.size) {
    pollTimer = setInterval(() => {
      try {
        poll();
      } catch (error) {
        console.error('Dock poll failed', error);
      }
    }, 250);
  }
}

function attach(window: w32.WindowInfo, appKey: string, id: string = randomUUID()): Dock {
  const existing = [...docks.values()].find((dock) => dock.hwnd === window.hwnd);
  if (existing) {
    return existing;
  }
  if (!routHwnd) {
    throw new Error('Rout has no window to dock into');
  }
  if (w32.isMinimized(window.hwnd) || w32.isMaximized(window.hwnd)) {
    w32.restoreWindow(window.hwnd);
  }
  const before = w32.windowRect(window.hwnd);
  const original = w32.embedWindow(window.hwnd, routHwnd);
  const dock: Dock = {
    id,
    hwnd: window.hwnd,
    exe: window.exe,
    title: window.title,
    appKey,
    target: lastLayout.get(id) ?? null,
    placed: null,
    parked: true,
    original,
    originalRect: sane(before) ? before : null,
  };
  docks.set(id, dock);
  ensurePolling();
  scheduleApply();
  return dock;
}

function matcherFor(appKey: string, appId?: string): (window: w32.WindowInfo) => boolean {
  const known = MATCHERS[appKey];
  const packaged = appId?.match(/^([^_!\\]+)_([a-z0-9]{13})!/i);
  if (packaged) {
    const name = packaged[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`\\\\WindowsApps\\\\${name}_[^\\\\]*__${packaged[2]}\\\\`, 'i');
    return (window) => pattern.test(window.exe) || Boolean(known?.(window));
  }
  return known ?? (() => false);
}

async function launch(request: { appKey: string; url?: string; appId?: string }): Promise<{ ok: boolean; dock?: DockInfo; reason?: string }> {
  const isBrowser = BROWSERS.has(request.appKey);
  const matches = matcherFor(request.appKey, request.appId);
  const before = new Set(w32.listWindows(process.pid).map((window) => window.hwnd));
  if (isBrowser) {
    const executable = findBrowser(request.appKey as BrowserId);
    if (!executable) {
      return { ok: false, reason: `${request.appKey} isn't installed` };
    }
    const url = request.url && /^https?:\/\//i.test(request.url) ? request.url : 'about:blank';
    spawn(executable, ['--new-window', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (request.appId && !/["&|<>^]/.test(request.appId)) {
    spawn('explorer.exe', [`shell:AppsFolder\\${request.appId}`], { detached: true, stdio: 'ignore' }).unref();
  } else {
    return { ok: false, reason: 'Nothing to launch' };
  }
  const started = Date.now();
  while (Date.now() - started < 20000) {
    await sleep(200);
    // Docked windows are children now, so EnumWindows (top-level only) never offers them again.
    const candidates = w32.listWindows(process.pid).filter((window) => matches(window));
    const fresh = candidates.find((window) => !before.has(window.hwnd));
    if (fresh) {
      return { ok: true, dock: info(attach(fresh, request.appKey)) };
    }
    // Apps that were already open just come to the front instead of opening a new window.
    if (!isBrowser && Date.now() - started > 3500 && candidates.length) {
      return { ok: true, dock: info(attach(candidates[0], request.appKey)) };
    }
  }
  return { ok: false, reason: "Its window didn't show up. Try \"Dock a window\" and pick it." };
}

function release(dock: Dock, mode: 'close' | 'popout' | 'minimize'): void {
  drop(dock, null);
  if (!w32.isWindow(dock.hwnd)) {
    return;
  }
  if (mode === 'close') {
    w32.closeWindow(dock.hwnd);
    // If it asks something first (unsaved work), don't leave it stuck inside Rout.
    setTimeout(() => {
      if (w32.isWindow(dock.hwnd) && w32.parentOf(dock.hwnd) === routHwnd) {
        const rect = dock.originalRect ?? handBackRect();
        if (rect) {
          w32.unembedWindow(dock.hwnd, dock.original, rect);
          w32.focusWindow(dock.hwnd);
        }
      }
    }, 2500);
    return;
  }
  const rect = mode === 'popout' ? handBackRect() ?? dock.originalRect : dock.originalRect ?? handBackRect();
  if (!rect) {
    return;
  }
  w32.unembedWindow(dock.hwnd, dock.original, rect);
  if (mode === 'minimize') {
    w32.minimizeWindow(dock.hwnd);
  } else {
    w32.focusWindow(dock.hwnd);
  }
}

/** Hands every docked window back (minimized, at its old place). Runs before Rout's window goes away. */
export function releaseAllDocks(): void {
  for (const dock of [...docks.values()]) {
    try {
      release(dock, 'minimize');
    } catch (error) {
      console.error('Could not release a docked window', error);
    }
  }
}

/** Connects the dock to Rout's window. Embedded windows move with it on their own; only DPI changes need work. */
export function attachDockHost(win: BrowserWindow): void {
  mainWindow = win;
  if (!w32.dockingAvailable()) {
    return;
  }
  const handle = win.getNativeWindowHandle();
  routHwnd = Number(handle.length >= 8 ? handle.readBigUInt64LE(0) : BigInt(handle.readUInt32LE(0)));
  w32.clipChildren(routHwnd);
  for (const name of ['resize', 'move', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen'] as const) {
    win.on(name as 'resize', scheduleApply);
  }
  win.on('session-end', releaseAllDocks);
}

export function registerDockIpc(): void {
  ipcMain.handle('dock:available', () => w32.dockingAvailable());
  // Read-only snapshot for diagnostics and tests.
  ipcMain.handle('dock:debug', () =>
    [...docks.values()].map((dock) => ({
      id: dock.id,
      hwnd: dock.hwnd,
      parked: dock.parked,
      target: dock.target,
      placed: dock.placed,
      embedded: w32.isWindow(dock.hwnd) && w32.parentOf(dock.hwnd) === routHwnd,
      actual: w32.isWindow(dock.hwnd) ? w32.windowRect(dock.hwnd) : null,
      origin: routHwnd ? w32.clientOrigin(routHwnd) : null,
    })),
  );
  ipcMain.handle('dock:windows', () => {
    if (!w32.dockingAvailable()) {
      return [];
    }
    return w32
      .listWindows(process.pid)
      .map((window) => ({ hwnd: window.hwnd, title: window.title, exe: window.exe.split('\\').pop() ?? '', className: window.className }));
  });
  ipcMain.handle('dock:launch', async (_event, request: { appKey: string; url?: string; appId?: string }) => {
    if (!w32.dockingAvailable()) {
      return { ok: false, reason: 'Docking needs Windows' };
    }
    try {
      return await launch(request);
    } catch (error) {
      return { ok: false, reason: String((error as Error)?.message ?? error) };
    }
  });
  ipcMain.handle('dock:attach', (_event, hwnd: number, appKey: string) => {
    if (!w32.dockingAvailable() || !w32.isWindow(hwnd)) {
      return null;
    }
    const owner = w32.processOf(hwnd);
    if (owner.pid === process.pid) {
      return null;
    }
    return info(attach({ hwnd, title: w32.titleOf(hwnd), className: '', pid: owner.pid, exe: owner.exe }, appKey || 'window'));
  });
  ipcMain.on('dock:layout', (_event, items: Array<{ id: string; rect: DockRect | null }>) => {
    const wanted = new Map(items.map((item) => [item.id, item.rect]));
    lastLayout = wanted;
    for (const dock of docks.values()) {
      dock.target = wanted.get(dock.id) ?? null;
    }
    scheduleApply();
  });
  ipcMain.handle('dock:release', (_event, id: string, mode: 'close' | 'popout' | 'minimize') => {
    const dock = docks.get(id);
    if (dock) {
      release(dock, mode);
    }
    return true;
  });
  ipcMain.handle('dock:focus', (_event, id: string) => {
    const dock = docks.get(id);
    if (dock && !dock.parked) {
      w32.focusChild(routHwnd, dock.hwnd);
    }
    return true;
  });
  // After a restart: embed again the windows that are still open (Rout handed them back when it quit).
  ipcMain.handle('dock:reattach', (_event, records: Array<{ id: string; hwnd: number; exe: string; appKey: string }>) => {
    const results: Record<string, boolean> = {};
    if (!w32.dockingAvailable()) {
      return results;
    }
    for (const record of records) {
      let ok = false;
      try {
        if (record.hwnd && w32.isWindow(record.hwnd) && w32.parentOf(record.hwnd) === 0) {
          const owner = w32.processOf(record.hwnd);
          if (owner.exe && owner.exe.toLowerCase() === String(record.exe).toLowerCase()) {
            attach({ hwnd: record.hwnd, title: w32.titleOf(record.hwnd), className: '', pid: owner.pid, exe: owner.exe }, record.appKey, record.id);
            ok = true;
          }
        }
      } catch {
        ok = false;
      }
      results[record.id] = ok;
    }
    return results;
  });
}
