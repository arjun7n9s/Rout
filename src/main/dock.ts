// Docked windows: real app windows (browsers, desktop AI apps, any window) kept inside slots in Rout's layout.
//
// Rout never re-parents or restyles another app's window, and never becomes its owner: an owner's crash would
// take the docked window down with it. Instead, like tiling window managers do, Rout positions the window over
// its slot, keeps it stacked just above Rout, hides it while its slot is off screen, and gives it back when Rout
// quits. A small journal lets the next start recover any window Rout had hidden if it ever crashed.
import { app, BrowserWindow, ipcMain, screen } from 'electron';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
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
  target: DockRect | null;
  hidden: boolean;
  placed: w32.WinRect | null;
  insets: w32.WinRect;
  original: w32.WinRect | null;
  /** When Rout last asked Windows to show it (showing is asynchronous). */
  shownAt: number;
  /** Known apps are hidden; unknown windows are only parked off-screen (hiding can close some, like dialogs). */
  hideMode: 'hide' | 'park';
}

function putAway(dock: Dock): void {
  if (dock.hideMode === 'hide') {
    w32.hideWindow(dock.hwnd);
  } else {
    w32.parkWindow(dock.hwnd);
  }
  dock.hidden = true;
  dock.placed = null;
}

function bringBack(dock: Dock): void {
  if (dock.hideMode === 'hide') {
    w32.showWindow(dock.hwnd);
  }
  dock.hidden = false;
  dock.placed = null;
  dock.shownAt = Date.now();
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

function journalPath(): string {
  return join(app.getPath('userData'), 'docked-windows.json');
}

function saveJournal(): void {
  try {
    mkdirSync(app.getPath('userData'), { recursive: true });
    writeFileSync(journalPath(), JSON.stringify([...docks.values()].map((dock) => ({ hwnd: dock.hwnd, exe: dock.exe }))));
  } catch (error) {
    console.error('Could not write the dock journal', error);
  }
}

function readJournal(): Array<{ hwnd: number; exe: string }> {
  try {
    const parsed = JSON.parse(readFileSync(journalPath(), 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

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
  saveJournal();
  if (reason) {
    emit({ type: reason, id: dock.id });
  }
  if (!docks.size && pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

/** Places every docked window over its slot (or hides it), then keeps visible ones above Rout. */
function apply(): void {
  const win = mainWindow;
  if (!win || win.isDestroyed() || !docks.size) {
    return;
  }
  const hiddenHost = win.isMinimized() || !win.isVisible();
  const content = win.getContentBounds();
  const zoom = win.webContents.getZoomFactor();
  const routInFront = w32.foregroundWindow() === routHwnd;
  for (const dock of [...docks.values()]) {
    if (!w32.isWindow(dock.hwnd)) {
      drop(dock, 'closed');
      continue;
    }
    if (hiddenHost || !dock.target) {
      if (!dock.hidden) {
        putAway(dock);
      }
      continue;
    }
    const physical = screen.dipToScreenRect(win, {
      x: Math.round(content.x + dock.target.x * zoom),
      y: Math.round(content.y + dock.target.y * zoom),
      width: Math.max(1, Math.round(dock.target.width * zoom)),
      height: Math.max(1, Math.round(dock.target.height * zoom)),
    });
    const slot = { left: physical.x, top: physical.y, right: physical.x + physical.width, bottom: physical.y + physical.height };
    if (dock.hidden) {
      bringBack(dock);
    }
    const wanted = {
      left: slot.left - dock.insets.left,
      top: slot.top - dock.insets.top,
      right: slot.right + dock.insets.right,
      bottom: slot.bottom + dock.insets.bottom,
    };
    if (!dock.placed || !near(dock.placed, wanted, 0)) {
      dock.placed = w32.placeWindow(dock.hwnd, slot, dock.insets);
    }
    if (routInFront && !w32.isAbove(dock.hwnd, routHwnd)) {
      w32.raiseWindow(dock.hwnd);
    }
  }
}

/** Notices windows that closed, retitled, got maximized/minimized, or were dragged out by the user. */
function poll(): void {
  pollTick += 1;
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
    if (dock.hidden || !dock.placed) {
      continue;
    }
    if (!w32.isVisible(dock.hwnd)) {
      // The app hid its own window (closed to the tray, for example). Showing is asynchronous, so allow a moment.
      if (Date.now() - dock.shownAt > 2500) {
        drop(dock, 'closed');
      }
      continue;
    }
    if (w32.isMinimized(dock.hwnd) || w32.isMaximized(dock.hwnd)) {
      w32.restoreWindow(dock.hwnd);
      dock.placed = null;
      scheduleApply();
      continue;
    }
    const now = w32.windowRect(dock.hwnd);
    if (!near(now, dock.placed, 3)) {
      if (w32.mouseButtonDown() && w32.foregroundWindow() === dock.hwnd) {
        // Dragged out by its own title bar: let it go.
        drop(dock, 'popped');
        continue;
      }
      dock.insets = w32.frameInsets(dock.hwnd);
      dock.placed = null;
      scheduleApply();
    } else if (pollTick % 10 === 0) {
      const insets = w32.frameInsets(dock.hwnd);
      if (!near(insets, dock.insets, 0)) {
        dock.insets = insets;
        dock.placed = null;
        scheduleApply();
      }
    }
  }
  if (docks.size && w32.foregroundWindow() === routHwnd) {
    for (const dock of docks.values()) {
      if (!dock.hidden && dock.placed && !w32.isAbove(dock.hwnd, routHwnd)) {
        w32.raiseWindow(dock.hwnd);
      }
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
    }, 200);
  }
}

function attach(window: w32.WindowInfo, appKey: string, id: string = randomUUID()): Dock {
  const existing = [...docks.values()].find((dock) => dock.hwnd === window.hwnd);
  if (existing) {
    return existing;
  }
  const before = w32.windowRect(window.hwnd);
  if (w32.isMinimized(window.hwnd) || w32.isMaximized(window.hwnd)) {
    w32.restoreWindow(window.hwnd);
  }
  const dock: Dock = {
    id,
    hwnd: window.hwnd,
    exe: window.exe,
    title: window.title,
    appKey,
    target: null,
    hidden: false,
    placed: null,
    insets: w32.frameInsets(window.hwnd),
    original: sane(before) ? before : null,
    shownAt: 0,
    hideMode: appKey === 'window' ? 'park' : 'hide',
  };
  // Kept out of sight until the UI says where its slot is.
  putAway(dock);
  docks.set(id, dock);
  dock.target = lastLayout.get(id) ?? null;
  saveJournal();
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
  const taken = () => new Set([...docks.values()].map((dock) => dock.hwnd));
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
    const exclude = taken();
    const candidates = w32.listWindows(process.pid).filter((window) => !exclude.has(window.hwnd) && matches(window));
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
    if (dock.hidden && dock.hideMode === 'hide') {
      w32.showWindow(dock.hwnd);
    }
    w32.closeWindow(dock.hwnd);
    return;
  }
  if (mode === 'minimize') {
    if (dock.original) {
      w32.moveWindow(dock.hwnd, dock.original);
    }
    w32.minimizeWindow(dock.hwnd);
    return;
  }
  // Pop out: a normal window again, roughly where Rout is.
  const win = mainWindow;
  let rect = dock.original;
  if (win && !win.isDestroyed()) {
    const bounds = screen.dipToScreenRect(win, win.getBounds());
    const width = Math.round(bounds.width * 0.7);
    const height = Math.round(bounds.height * 0.75);
    const left = bounds.x + Math.round((bounds.width - width) / 2);
    const top = bounds.y + Math.round((bounds.height - height) / 2);
    rect = { left, top, right: left + width, bottom: top + height };
  }
  if (rect) {
    w32.moveWindow(dock.hwnd, rect);
  }
  w32.showWindow(dock.hwnd);
  w32.focusWindow(dock.hwnd);
}

/** Gives every docked window back (minimized, at its old place) — called when Rout's window closes. */
export function releaseAllDocks(): void {
  for (const dock of [...docks.values()]) {
    try {
      release(dock, 'minimize');
    } catch (error) {
      console.error('Could not release a docked window', error);
    }
  }
}

/** Hooks the dock to Rout's window: it follows every move, resize, minimize and stacking change. */
export function attachDockHost(win: BrowserWindow): void {
  mainWindow = win;
  if (!w32.dockingAvailable()) {
    return;
  }
  const handle = win.getNativeWindowHandle();
  routHwnd = Number(handle.length >= 8 ? handle.readBigUInt64LE(0) : BigInt(handle.readUInt32LE(0)));
  const events = ['move', 'resize', 'minimize', 'restore', 'maximize', 'unmaximize', 'show', 'hide', 'focus', 'enter-full-screen', 'leave-full-screen'] as const;
  for (const name of events) {
    win.on(name as 'move', scheduleApply);
  }
  // WM_WINDOWPOSCHANGED: Rout was moved or brought to the front.
  win.hookWindowMessage(0x0047, () => scheduleApply());
}

export function registerDockIpc(): void {
  ipcMain.handle('dock:available', () => w32.dockingAvailable());
  // Read-only snapshot for diagnostics and tests: where each window should be and where it really is.
  ipcMain.handle('dock:host', () => {
    const win = mainWindow;
    if (!win || win.isDestroyed() || !w32.dockingAvailable()) {
      return null;
    }
    const content = screen.dipToScreenRect(win, win.getContentBounds());
    return { computed: { x: content.x, y: content.y }, client: w32.clientOrigin(routHwnd) };
  });
  ipcMain.handle('dock:debug', () =>
    [...docks.values()].map((dock) => ({
      id: dock.id,
      hwnd: dock.hwnd,
      hidden: dock.hidden,
      target: dock.target,
      placed: dock.placed,
      insets: dock.insets,
      actual: w32.isWindow(dock.hwnd) ? w32.windowRect(dock.hwnd) : null,
      visible: w32.isWindow(dock.hwnd) ? w32.isVisible(dock.hwnd) : false,
      above: w32.isWindow(dock.hwnd) ? w32.isAbove(dock.hwnd, routHwnd) : false,
    })),
  );
  ipcMain.handle('dock:windows', () => {
    if (!w32.dockingAvailable()) {
      return [];
    }
    const taken = new Set([...docks.values()].map((dock) => dock.hwnd));
    return w32
      .listWindows(process.pid)
      .filter((window) => !taken.has(window.hwnd))
      .map((window) => ({ hwnd: window.hwnd, title: window.title, exe: window.exe.split('\\').pop() ?? '', className: window.className }));
  });
  ipcMain.handle('dock:launch', async (_event, request: { appKey: string; url?: string; appId?: string }) => {
    if (!w32.dockingAvailable()) {
      return { ok: false, reason: 'Docking needs Windows' };
    }
    return launch(request);
  });
  ipcMain.handle('dock:attach', (_event, hwnd: number, appKey: string) => {
    if (!w32.dockingAvailable() || !w32.isWindow(hwnd)) {
      return null;
    }
    const owner = w32.processOf(hwnd);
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
    if (dock && !dock.hidden) {
      w32.focusWindow(dock.hwnd);
    }
    return true;
  });
  // After a restart: take back windows that are still open, and recover any the journal says were hidden.
  ipcMain.handle('dock:reattach', (_event, records: Array<{ id: string; hwnd: number; exe: string; appKey: string }>) => {
    const results: Record<string, boolean> = {};
    if (!w32.dockingAvailable()) {
      return results;
    }
    const reattached = new Set<number>();
    for (const record of records) {
      let ok = false;
      try {
        if (record.hwnd && w32.isWindow(record.hwnd)) {
          const owner = w32.processOf(record.hwnd);
          if (owner.exe && owner.exe.toLowerCase() === String(record.exe).toLowerCase()) {
            attach({ hwnd: record.hwnd, title: w32.titleOf(record.hwnd), className: '', pid: owner.pid, exe: owner.exe }, record.appKey, record.id);
            reattached.add(record.hwnd);
            ok = true;
          }
        }
      } catch {
        ok = false;
      }
      results[record.id] = ok;
    }
    for (const entry of readJournal()) {
      try {
        if (reattached.has(entry.hwnd) || !w32.isWindow(entry.hwnd) || w32.processOf(entry.hwnd).exe.toLowerCase() !== String(entry.exe).toLowerCase()) {
          continue;
        }
        const rect = w32.windowRect(entry.hwnd);
        if (rect.left < -10000 || rect.top < -10000) {
          const area = screen.getPrimaryDisplay().workArea;
          const physical = screen.dipToScreenRect(null, { x: area.x + 80, y: area.y + 60, width: Math.round(area.width * 0.6), height: Math.round(area.height * 0.7) });
          w32.moveWindow(entry.hwnd, { left: physical.x, top: physical.y, right: physical.x + physical.width, bottom: physical.y + physical.height });
        }
        if (!w32.isVisible(entry.hwnd) || rect.left < -10000) {
          w32.minimizeWindow(entry.hwnd);
        }
      } catch {
        // the window is gone
      }
    }
    saveJournal();
    return results;
  });
}
