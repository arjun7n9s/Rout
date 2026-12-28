// Docked windows: real app windows (browsers, desktop AI apps, any window) embedded into Rout's own window.
//
// A docked window becomes a child of Rout's window. It leaves the taskbar and Alt+Tab, moves and clips with Rout,
// and clicking into it keeps Rout the active window. When it is popped out, undocked, or Rout quits, the window gets
// its original styles back and is a normal window again. (If Rout itself crashed, Windows would close embedded
// windows along with it, so normal quits always hand them back first.)
//
// Rout's own things that float over a docked window (the compact sidebar, the chat drawer, menus) are cut out of it
// with a window region: the window keeps its place and size, and what floats shows and takes clicks through the hole.
import { BrowserWindow, ipcMain, screen } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { DockCut, DockLayoutItem } from '../shared/types';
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
  /** The app's process: new windows from it, opened while you work in this one, are brought in too. */
  pid: number;
  /** Where the UI wants it, in CSS pixels of Rout's window; null while its tab isn't showing. */
  target: DockRect | null;
  /** What floats over it, to cut out of it: CSS pixels of Rout's window, like target. */
  cuts: DockCut[];
  /** Where Rout last put it, in client pixels of Rout's window. */
  placed: w32.WinRect | null;
  parked: boolean;
  holes: Holes;
  /** Its app's UI thread: tells when the window is being dragged by its own title bar or border. */
  thread: number;
  chrome: Chrome;
  original: w32.EmbedState;
  originalRect: w32.WinRect | null;
}

/**
 * A docked window's region: the part of it that shows (its slot; all of it when clip is null) minus the holes cut for
 * things floating over it. What it has, what it should have, and whether a change is on its way.
 */
interface Holes {
  /** Window pixels, as a key; 'none' for a whole window. */
  applied: string;
  /** How Windows described the region that went with them, to notice an app replacing it. */
  signature: string;
  /** The holes for things floating over it come first; the cut-out caption buttons, if any, after them. */
  wanted: w32.Cutout[];
  covers: number;
  wantedClip: w32.WinRect | null;
  wantedKey: string;
  busy: boolean;
  /** How many times its app replaced the region and the holes were cut again (diagnostics). */
  recut: number;
}

type Edge = 'left' | 'top' | 'right' | 'bottom';

/**
 * What a docked app draws around its content: resize borders inside its window (frameless apps have them) and its own
 * minimize / maximize / close buttons. Window pixels, measured from the window's edges.
 */
interface Chrome {
  insets: Record<Edge, number>;
  caption: { width: number; height: number; color: [number, number, number] | null } | null;
  /** The display scale it was measured at (null: not yet), and when to try again after an app that didn't answer. */
  scale: number | null;
  probing: boolean;
  retryAt: number;
  /** What the UI was last told about the caption area, to tell it only about changes. */
  sent: string;
}

type DockEvent =
  | { type: 'closed' | 'popped' | 'pressed'; id: string }
  | { type: 'title'; id: string; title: string }
  | { type: 'chrome'; id: string; caption: { width: number; height: number; color: string | null } | null }
  | { type: 'adopted'; id: string; parent: string; appKey: string; hwnd: number; exe: string; title: string };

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

// Editor-style apps take a folder on their command line and open it in a window of its own.
const FOLDER_APPS: Record<string, string[]> = {
  kiro: ['Kiro\\Kiro.exe'],
  cursor: ['cursor\\Cursor.exe'],
  antigravity: ['Antigravity IDE\\Antigravity IDE.exe', 'Antigravity\\Antigravity.exe'],
  bob: ['IBM Bob\\IBM Bob.exe'],
};

const docks = new Map<string, Dock>();
// The UI's latest layout, kept so a window attached later (launch, restart) goes straight to its slot.
let lastLayout = new Map<string, DockLayoutItem>();
let routHwnd = 0;
let mainWindow: BrowserWindow | null = null;
let applyQueued = false;
let pollTimer: NodeJS.Timeout | null = null;
let pollTick = 0;

// Keyboard focus. Embedded windows share one input queue with Rout, so the last window that took focus gets every
// key, and clicking a docked app doesn't move focus by itself (Windows only does that when it activates a top-level
// window). Rout watches for clicks and moves focus to whatever you clicked, and takes it back from a docked app that
// grabs it on its own.
let routThread = 0;
/** The docked window you're working in; null means Rout itself. */
let focusTarget: string | null = null;
/** A docked window to focus as soon as it is on screen. */
let pendingFocus: string | null = null;
let inputTimer: NodeJS.Timeout | null = null;
let buttonWasDown = false;
let pressPendingSince = 0;
let lastPressAt = 0;
let wasForeground = false;

// Apps open more windows (Cursor's agent window, a browser's new window). One that opens right after you worked in a
// docked window of the same app is docked next to it instead of landing on the desktop.
const seenWindows = new Set<number>();
let lastPressIn: { pid: number; at: number } | null = null;
let routFrontAt = 0;
/** Tests: Rout counts as in front until then (a test click stands in for someone working in Rout). */
let testFrontUntil = 0;
let testPictureDelay = 0;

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
  if (focusTarget === dock.id) {
    focusTarget = null;
  }
  if (pendingFocus === dock.id) {
    pendingFocus = null;
  }
  if (reason) {
    emit({ type: reason, id: dock.id });
  }
  if (!docks.size) {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (inputTimer) {
      clearInterval(inputTimer);
      inputTimer = null;
    }
  }
}

/** A window that's handed back comes to the front. Test runs leave the foreground alone: they run while people work. */
function bringToFront(hwnd: number): void {
  if (process.env.ROUT_TEST !== '1') {
    w32.focusWindow(hwnd);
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

/** The docked window that contains `hwnd` (the window itself or one of its children), if any. */
function dockOfWindow(hwnd: number): Dock | null {
  let current = hwnd;
  for (let steps = 0; current && steps < 64; steps++) {
    if (current === routHwnd) {
      return null;
    }
    for (const dock of docks.values()) {
      if (dock.hwnd === current) {
        return dock;
      }
    }
    current = w32.containerOf(current);
  }
  return null;
}

/** Where keyboard focus is now: a docked window, Rout's own UI, or somewhere else (a popup, another app). */
function focusedPlace(): Dock | 'rout' | null {
  if (!routThread) {
    return null;
  }
  const hwnd = w32.focusIn(routThread);
  if (!hwnd) {
    return null;
  }
  const dock = dockOfWindow(hwnd);
  if (dock) {
    return dock;
  }
  return w32.rootOf(hwnd) === routHwnd ? 'rout' : null;
}

function routInFront(): boolean {
  return Boolean(routHwnd) && w32.foregroundWindow() === routHwnd;
}

/** Makes a docked window the one you type into, and tells the one before it that it lost focus. */
function activate(dock: Dock): void {
  const holder = focusedPlace();
  for (const other of new Set([focusTarget ? docks.get(focusTarget) : undefined, holder && holder !== 'rout' ? holder : undefined])) {
    if (other && other.id !== dock.id && w32.isWindow(other.hwnd)) {
      w32.deactivateChild(other.hwnd, dock.hwnd);
    }
  }
  focusTarget = dock.id;
  pendingFocus = null;
  w32.activateChild(dock.hwnd, routHwnd);
}

/** Gives keyboard focus back to Rout's own UI. */
function focusRout(): void {
  const previous = focusTarget ? docks.get(focusTarget) : undefined;
  focusTarget = null;
  pendingFocus = null;
  const holder = focusedPlace();
  for (const other of new Set([previous, holder && holder !== 'rout' ? holder : undefined])) {
    if (other && w32.isWindow(other.hwnd)) {
      w32.deactivateChild(other.hwnd, routHwnd);
    }
  }
  if (holder && holder !== 'rout' && !w32.isHung(holder.hwnd)) {
    w32.setFocus(routHwnd);
  }
  if (routInFront()) {
    mainWindow?.webContents.focus();
  }
}

/** A click landed at `point` (screen pixels): focus follows it. */
function handlePress(point: { x: number; y: number }): void {
  const hit = w32.windowAt(point);
  if (!hit) {
    return;
  }
  const dock = dockOfWindow(hit);
  if (dock) {
    lastPressIn = { pid: dock.pid, at: Date.now() };
    if (!dock.parked && (focusTarget !== dock.id || focusedPlace() !== dock)) {
      activate(dock);
    }
    emit({ type: 'pressed', id: dock.id });
    return;
  }
  if (w32.rootOf(hit) !== routHwnd) {
    // A docked app's own popup or dialog, or something else entirely: not ours to move.
    return;
  }
  const holder = focusedPlace();
  if (focusTarget !== null || (holder && holder !== 'rout')) {
    focusRout();
  }
}

/** Keeps focus where you put it when a docked app grabs it on its own (some do whenever their content changes). */
function guardFocus(): void {
  const holder = focusedPlace();
  if (!holder) {
    return;
  }
  if (holder === 'rout') {
    return;
  }
  if (holder.id === focusTarget) {
    return;
  }
  const wanted = focusTarget ? docks.get(focusTarget) : undefined;
  if (wanted && !wanted.parked && w32.isWindow(wanted.hwnd)) {
    activate(wanted);
  } else {
    focusRout();
  }
}

/** Runs every 30 ms while anything is docked: cheap reads of the mouse buttons and the focused window. */
function watchInput(): void {
  for (const dock of docks.values()) {
    // Dragged by its own title bar or border, it would move or resize itself inside Rout and fight its slot.
    const moving = dock.parked ? 0 : w32.movingIn(dock.thread);
    if (moving && dockOfWindow(moving) === dock) {
      w32.cancelMoveSize(moving);
      dock.placed = null;
      scheduleApply();
    }
  }
  const buttons = w32.mouseButtons();
  if ((buttons.down && !buttonWasDown) || (buttons.clicked && !buttons.down && !buttonWasDown)) {
    pressPendingSince = Date.now();
  }
  buttonWasDown = buttons.down;
  const inFront = routInFront();
  const cameToFront = inFront && !wasForeground;
  wasForeground = inFront;
  if (!inFront) {
    return;
  }
  routFrontAt = Date.now();
  // The click that brought Rout forward can be seen a tick before Rout is in front, so presses wait briefly.
  if (pressPendingSince && Date.now() - pressPendingSince < 400) {
    pressPendingSince = 0;
    lastPressAt = Date.now();
    handlePress(w32.cursorPos());
    return;
  }
  pressPendingSince = 0;
  if (cameToFront) {
    // Back from another app (Alt+Tab, a closed dialog): Windows focuses Rout's frame, so return to the docked app.
    const wanted = focusTarget ? docks.get(focusTarget) : undefined;
    if (wanted && !wanted.parked && w32.isWindow(wanted.hwnd)) {
      activate(wanted);
    }
    return;
  }
  if (!buttons.down && Date.now() - lastPressAt > 350) {
    guardFocus();
  }
}

const NO_HOLES = 'none';

function noHoles(): Holes {
  return { applied: NO_HOLES, signature: 'none', wanted: [], covers: 0, wantedClip: null, wantedKey: NO_HOLES, busy: false, recut: 0 };
}

/** Brings a window's holes up to date. One region change at a time per window, and the latest wanted one wins. */
function syncHoles(dock: Dock): void {
  const holes = dock.holes;
  if (holes.busy || holes.wantedKey === holes.applied || !w32.isWindow(dock.hwnd)) {
    return;
  }
  if (w32.isHung(dock.hwnd)) {
    // Setting a region waits on the app: try again once it answers (the poll comes back here).
    return;
  }
  const key = holes.wantedKey;
  holes.busy = true;
  w32.setCutouts(dock.hwnd, holes.wantedClip, holes.wanted, (signature) => {
    holes.busy = false;
    if (signature !== null) {
      holes.applied = key;
      holes.signature = signature;
      syncHoles(dock);
    }
  });
}

function wantHoles(dock: Dock, wanted: w32.Cutout[], clip: w32.WinRect | null = null): void {
  dock.holes.wanted = wanted;
  dock.holes.wantedClip = clip;
  dock.holes.wantedKey = wanted.length || clip ? JSON.stringify([clip, wanted]) : NO_HOLES;
  syncHoles(dock);
}

/** Some apps reset their window's region when they're resized or restyled: cut the holes again if one did. */
function checkHoles(dock: Dock): void {
  const holes = dock.holes;
  if (!holes.busy && holes.applied !== NO_HOLES && w32.isWindow(dock.hwnd) && w32.regionSignature(dock.hwnd) !== holes.signature) {
    holes.applied = 'lost';
    holes.recut += 1;
  }
  syncHoles(dock);
}

/** Takes the holes out right away, before a window is handed back: it must leave whole. */
function clearHolesNow(dock: Dock): void {
  const holes = dock.holes;
  holes.wanted = [];
  holes.wantedClip = null;
  holes.wantedKey = NO_HOLES;
  if ((holes.applied !== NO_HOLES || holes.busy) && w32.isWindow(dock.hwnd) && !w32.isHung(dock.hwnd)) {
    w32.clearCutouts(dock.hwnd);
    // A change still on its way finds this one wanted afterwards and clears again.
    holes.applied = NO_HOLES;
  }
}

/**
 * The holes a placed window needs: each cut in its own window pixels (`frame` is where the window is, on screen).
 * Corners stay where the cover's corners are.
 */
function holesFor(dock: Dock, win: BrowserWindow, frame: Electron.Rectangle, content: Electron.Rectangle, zoom: number, scale: number): w32.Cutout[] {
  if (!dock.target || !dock.cuts.length) {
    return [];
  }
  const physical = frame;
  const holes: w32.Cutout[] = [];
  for (const cut of dock.cuts) {
    const area = screen.dipToScreenRect(win, {
      x: Math.round(content.x + cut.x * zoom),
      y: Math.round(content.y + cut.y * zoom),
      width: Math.max(1, Math.round(cut.width * zoom)),
      height: Math.max(1, Math.round(cut.height * zoom)),
    });
    const hole = {
      left: area.x - physical.x,
      top: area.y - physical.y,
      right: area.x + area.width - physical.x,
      bottom: area.y + area.height - physical.y,
      radius: Math.round(cut.radius * zoom * scale),
    };
    if (hole.right > 0 && hole.bottom > 0 && hole.left < physical.width && hole.top < physical.height) {
      holes.push(hole);
    }
  }
  return holes;
}

// What windows answer to WM_NCHITTEST: borders that resize from each edge, and the caption buttons.
const HT_SIZING: Record<Edge, number[]> = { left: [10, 13, 16], top: [12, 13, 14], right: [11, 14, 17], bottom: [15, 16, 17] };
const HT_BUTTONS = new Set([8, 9, 20, 21]);

function noChrome(): Chrome {
  return { insets: { left: 0, top: 0, right: 0, bottom: 0 }, caption: null, scale: null, probing: false, retryAt: 0, sent: '' };
}

function hitAt(dock: Dock, point: { x: number; y: number }): Promise<number | null> {
  return new Promise((resolve) => w32.hitTest(dock.hwnd, point, resolve));
}

/** How deep the resize border the app answers for at one edge reaches into its window (0: none). Null: no answer. */
async function borderDepth(dock: Dock, edge: Edge): Promise<number | null> {
  let depth = 0;
  for (let inside = 0; inside < 16; inside++) {
    const r = w32.windowRect(dock.hwnd);
    const midX = Math.round((r.left + r.right) / 2);
    const midY = Math.round((r.top + r.bottom) / 2);
    const point =
      edge === 'left'
        ? { x: r.left + inside, y: midY }
        : edge === 'right'
          ? { x: r.right - 1 - inside, y: midY }
          : edge === 'top'
            ? { x: midX, y: r.top + inside }
            : { x: midX, y: r.bottom - 1 - inside };
    const code = await hitAt(dock, point);
    if (code === null) {
      return null;
    }
    if (!HT_SIZING[edge].includes(code)) {
      break;
    }
    depth = inside + 1;
  }
  return depth;
}

/** The app's own minimize / maximize / close buttons in its top-right corner, if it reports any. Null: no answer. */
async function captionButtons(dock: Dock, insets: Record<Edge, number>): Promise<{ width: number; height: number } | null | 'none'> {
  const r = w32.windowRect(dock.hwnd);
  const y = r.top + insets.top + 6;
  let leftmost = 0;
  let misses = 0;
  for (let x = r.right - 1 - insets.right - 2; x > r.left + 40 && r.right - x < 480; x -= 4) {
    const code = await hitAt(dock, { x, y });
    if (code === null) {
      return null;
    }
    if (HT_BUTTONS.has(code)) {
      leftmost = x;
      misses = 0;
    } else if (leftmost) {
      misses += 1;
      if (misses >= 3) {
        break;
      }
    } else if (r.right - x > 90) {
      // Nothing like a close button near the corner.
      return 'none';
    }
  }
  if (!leftmost) {
    return 'none';
  }
  const column = r.right - 1 - insets.right - 10;
  let bottom = 0;
  for (let down = 0; down < 140; down += 2) {
    const code = await hitAt(dock, { x: column, y: r.top + down });
    if (code === null) {
      return null;
    }
    if (HT_BUTTONS.has(code) || (down < insets.top + 2 && HT_SIZING.top.includes(code))) {
      bottom = down + 2;
    } else if (bottom) {
      break;
    }
  }
  return bottom ? { width: r.right - leftmost + 3, height: bottom } : 'none';
}

/** The app's title bar colour just left of its caption buttons, read off the screen while Rout is in front. */
function captionColor(dock: Dock, caption: { width: number; height: number }): [number, number, number] | null {
  if (!routInFront()) {
    return null;
  }
  const r = w32.windowRect(dock.hwnd);
  const x = r.right - caption.width - 4;
  const samples = [
    w32.screenColor({ x, y: r.top + 3 }),
    w32.screenColor({ x, y: r.top + Math.max(4, caption.height - 4) }),
    w32.screenColor({ x: x - 24, y: r.top + 3 }),
  ].filter((sample): sample is [number, number, number] => Boolean(sample));
  if (!samples.length) {
    return null;
  }
  // Two that agree beat one odd one out (a letter of a menu, say).
  const same = (a: number[], b: number[]) => a.every((value, index) => Math.abs(value - b[index]) <= 6);
  return samples.find((sample) => samples.filter((other) => same(sample, other)).length >= 2) ?? samples[0];
}

/**
 * Asks a docked window what it has at its edges. Resize borders drawn inside the window then sit just outside the
 * slot, hidden by the clip, so dragging near its edge never starts the app's own resize; its caption buttons are cut
 * out and Rout's close button goes in their place. Runs again when the display scale changes.
 */
async function probeChrome(dock: Dock, scale: number): Promise<void> {
  const chrome = dock.chrome;
  chrome.probing = true;
  try {
    // Let it finish laying out at the size it was just given.
    await sleep(250);
    if (docks.get(dock.id) !== dock || dock.parked || w32.isHung(dock.hwnd)) {
      chrome.retryAt = Date.now() + 3000;
      return;
    }
    const insets = { left: 0, top: 0, right: 0, bottom: 0 };
    for (const edge of ['left', 'top', 'right', 'bottom'] as const) {
      const depth = await borderDepth(dock, edge);
      if (depth === null) {
        chrome.retryAt = Date.now() + 5000;
        return;
      }
      insets[edge] = depth;
    }
    const buttons = await captionButtons(dock, insets);
    if (buttons === null) {
      chrome.retryAt = Date.now() + 5000;
      return;
    }
    chrome.insets = insets;
    chrome.caption = buttons === 'none' ? null : { ...buttons, color: captionColor(dock, buttons) };
    chrome.scale = scale;
    scheduleApply();
  } finally {
    chrome.probing = false;
  }
}

/** Tells the UI where Rout's own close button goes on a docked window (the caption buttons' place), in CSS pixels. */
function tellCaption(dock: Dock, cssScale: number): void {
  const caption = dock.chrome.caption;
  const visible = caption
    ? {
        width: Math.round((caption.width - dock.chrome.insets.right) / cssScale),
        height: Math.round((caption.height - dock.chrome.insets.top) / cssScale),
        color: caption.color ? `rgb(${caption.color.join(', ')})` : null,
      }
    : null;
  const key = JSON.stringify(visible);
  if (key !== dock.chrome.sent) {
    dock.chrome.sent = key;
    emit({ type: 'chrome', id: dock.id, caption: visible && visible.width > 8 && visible.height > 8 ? visible : null });
  }
}

/** Puts every docked window over its slot inside Rout's window, or parks it out of view. */
function apply(): void {
  const win = mainWindow;
  if (!win || win.isDestroyed() || !docks.size) {
    return;
  }
  const content = win.getContentBounds();
  const zoom = win.webContents.getZoomFactor();
  const scale = screen.getDisplayMatching(win.getBounds()).scaleFactor;
  const origin = w32.clientOrigin(routHwnd);
  let refocusRout = false;
  const newlyPlaced: Dock[] = [];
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
        if (focusTarget === dock.id || focusedPlace() === dock) {
          refocusRout = true;
        }
      }
      continue;
    }
    const physical = screen.dipToScreenRect(win, {
      x: Math.round(content.x + dock.target.x * zoom),
      y: Math.round(content.y + dock.target.y * zoom),
      width: Math.max(1, Math.round(dock.target.width * zoom)),
      height: Math.max(1, Math.round(dock.target.height * zoom)),
    });
    // Resize borders drawn inside the app's window reach just past the slot, where the clip hides them.
    const insets = dock.chrome.insets;
    const frame = {
      x: physical.x - insets.left,
      y: physical.y - insets.top,
      width: physical.width + insets.left + insets.right,
      height: physical.height + insets.top + insets.bottom,
    };
    const rect = {
      left: frame.x - origin.x,
      top: frame.y - origin.y,
      right: frame.x - origin.x + frame.width,
      bottom: frame.y - origin.y + frame.height,
    };
    const resized = !dock.placed || dock.placed.right - dock.placed.left !== frame.width || dock.placed.bottom - dock.placed.top !== frame.height;
    if (!dock.placed || !near(dock.placed, rect, 0)) {
      w32.placeChild(dock.hwnd, rect);
      dock.placed = rect;
      if (dock.parked) {
        newlyPlaced.push(dock);
      }
      dock.parked = false;
    }
    const trimmed = insets.left || insets.top || insets.right || insets.bottom;
    const clip = trimmed ? { left: insets.left, top: insets.top, right: insets.left + physical.width, bottom: insets.top + physical.height } : null;
    const holes = holesFor(dock, win, frame, content, zoom, scale);
    dock.holes.covers = holes.length;
    const caption = dock.chrome.caption;
    if (caption) {
      // Its own minimize / maximize / close buttons: Rout's close button shows there instead.
      holes.push({ left: frame.width - caption.width, top: -64, right: frame.width + 64, bottom: caption.height, radius: 0 });
    }
    wantHoles(dock, holes, clip);
    if (resized && dock.holes.wantedKey !== NO_HOLES) {
      // Apps that redo their region on resize do it once they get to the resize.
      setTimeout(() => {
        if (docks.get(dock.id) === dock) {
          checkHoles(dock);
        }
      }, 150);
    }
    tellCaption(dock, (zoom * scale) || 1);
    if (dock.chrome.scale !== scale && !dock.chrome.probing && Date.now() >= dock.chrome.retryAt) {
      void probeChrome(dock, scale);
    }
  }  const focusNext = newlyPlaced.find((dock) => dock.id === pendingFocus);
  if (focusNext) {
    activate(focusNext);
  } else if (refocusRout) {
    focusRout();
  }
}

/** Windows already on screen when something was docked aren't new: they're never pulled in. */
function rememberOpenWindows(): void {
  for (const hwnd of w32.topLevelWindows()) {
    if (w32.isVisible(hwnd)) {
      seenWindows.add(hwnd);
    }
  }
}

/** Docks a new window that a docked app just opened, next to the window you were working in. */
function adoptNewWindows(): void {
  if (!adoptWindows) {
    return;
  }
  const byPid = new Map<number, Dock>();
  for (const dock of docks.values()) {
    if (!byPid.has(dock.pid) || dock.id === focusTarget) {
      byPid.set(dock.pid, dock);
    }
  }
  const now = Date.now();
  // You were in Rout a moment ago (the new window usually takes the foreground as it opens).
  const fromRout = now - routFrontAt < 3000 || now < testFrontUntil;
  for (const hwnd of w32.topLevelWindows()) {
    if (seenWindows.has(hwnd)) {
      continue;
    }
    const pid = w32.pidOf(hwnd);
    const parent = byPid.get(pid);
    if (!parent) {
      seenWindows.add(hwnd);
      continue;
    }
    if (!w32.isVisible(hwnd)) {
      // Apps often create a window hidden and show it a moment later.
      continue;
    }
    seenWindows.add(hwnd);
    const workingInIt = (focusTarget !== null && docks.get(focusTarget)?.pid === pid) || (lastPressIn?.pid === pid && now - lastPressIn.at < 8000);
    if (!fromRout || !workingInIt || !w32.isAppWindow(hwnd, 320, 240)) {
      continue;
    }
    const owner = w32.processOf(hwnd);
    const dock = attach({ hwnd, title: w32.titleOf(hwnd), className: '', pid: owner.pid, exe: owner.exe }, parent.appKey, randomUUID(), true);
    emit({ type: 'adopted', id: dock.id, parent: parent.id, appKey: dock.appKey, hwnd: dock.hwnd, exe: dock.exe, title: dock.title });
  }
  if (seenWindows.size > 4000) {
    for (const hwnd of seenWindows) {
      if (!w32.isWindow(hwnd)) {
        seenWindows.delete(hwnd);
      }
    }
  }
}

/** Notices windows that closed, retitled, maximized or minimized themselves, or were taken back by their app. */
function poll(): void {
  pollTick += 1;
  if (pollTick % 2 === 0) {
    adoptNewWindows();
  }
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
      clearHolesNow(dock);
      drop(dock, 'popped');
      continue;
    }
    if (dock.parked || !dock.placed) {
      continue;
    }
    checkHoles(dock);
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
  if (!inputTimer && docks.size) {
    // Reading the buttons once also clears their "clicked since last time" bits, so an old click isn't replayed.
    buttonWasDown = w32.mouseButtons().down;
    wasForeground = routInFront();
    inputTimer = setInterval(() => {
      try {
        watchInput();
      } catch (error) {
        console.error('Dock focus watch failed', error);
      }
    }, 30);
  }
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

function attach(window: w32.WindowInfo, appKey: string, id: string = randomUUID(), takeFocus = false): Dock {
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
  rememberOpenWindows();
  const dock: Dock = {
    id,
    hwnd: window.hwnd,
    pid: window.pid || w32.pidOf(window.hwnd),
    exe: window.exe,
    title: window.title,
    appKey,
    target: lastLayout.get(id)?.rect ?? null,
    cuts: lastLayout.get(id)?.cuts ?? [],
    placed: null,
    parked: true,
    holes: noHoles(),
    thread: w32.threadOf(window.hwnd),
    chrome: noChrome(),
    original,
    originalRect: sane(before) ? before : null,
  };
  docks.set(id, dock);
  if (takeFocus) {
    // Something you just opened is what you'll type into next.
    pendingFocus = id;
  }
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

/** Environment for apps Rout starts: nothing of Rout's own (Electron, dev-server or editor-terminal variables). */
function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^(ELECTRON_|ROUT_|VSCODE_|NODE_OPTIONS$|CHROME_CRASHPAD)/i.test(key)) {
      env[key] = value;
    }
  }
  return env;
}

/** Where an editor-style app's exe lives: from a window of it that's open, else its usual install folders. */
function folderAppExe(appKey: string): string | null {
  const known = FOLDER_APPS[appKey];
  if (!known) {
    return null;
  }
  for (const dock of docks.values()) {
    if (dock.appKey === appKey && dock.exe && existsSync(dock.exe)) {
      return dock.exe;
    }
  }
  const matches = MATCHERS[appKey];
  const running = matches ? w32.listWindows(process.pid).find((window) => window.exe && matches(window)) : undefined;
  if (running) {
    return running.exe;
  }
  const roots = [join(process.env.LOCALAPPDATA ?? '', 'Programs'), process.env.ProgramFiles ?? '', process.env['ProgramFiles(x86)'] ?? ''];
  for (const root of roots.filter(Boolean)) {
    for (const relative of known) {
      const candidate = join(root, relative);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

interface LaunchRequest {
  appKey: string;
  url?: string;
  appId?: string;
  /** Open this folder (editor-style apps get their own window for it). */
  folder?: string;
}

async function launch(request: LaunchRequest): Promise<{ ok: boolean; dock?: DockInfo; reason?: string }> {
  const isBrowser = BROWSERS.has(request.appKey);
  const matches = matcherFor(request.appKey, request.appId);
  const before = new Set(w32.listWindows(process.pid).map((window) => window.hwnd));
  const folderExe = request.folder ? folderAppExe(request.appKey) : null;
  const folderName = request.folder ? basename(request.folder).toLowerCase() : '';
  if (isBrowser) {
    const executable = findBrowser(request.appKey as BrowserId);
    if (!executable) {
      return { ok: false, reason: `${request.appKey} isn't installed` };
    }
    const url = request.url && /^https?:\/\//i.test(request.url) ? request.url : 'about:blank';
    spawn(executable, ['--new-window', url], { detached: true, stdio: 'ignore', env: cleanEnv() }).unref();
  } else if (folderExe && request.folder) {
    spawn(folderExe, [request.folder], { detached: true, stdio: 'ignore', env: cleanEnv() }).unref();
  } else if (request.appId && !/["&|<>^]/.test(request.appId)) {
    spawn('explorer.exe', [`shell:AppsFolder\\${request.appId}`], { detached: true, stdio: 'ignore', env: cleanEnv() }).unref();
  } else {
    return { ok: false, reason: 'Nothing to launch' };
  }
  const started = Date.now();
  while (Date.now() - started < 25000) {
    await sleep(200);
    // Docked windows are children now, so EnumWindows (top-level only) never offers them again.
    const candidates = w32.listWindows(process.pid).filter((window) => matches(window));
    const elapsed = Date.now() - started;
    const freshOnes = candidates.filter((window) => !before.has(window.hwnd));
    const titled = (window: w32.WindowInfo) => Boolean(folderName) && window.title.toLowerCase().includes(folderName);
    // An editor can open more than one window (a welcome or agent window too): prefer the one showing the folder,
    // which may take a few seconds to put the folder's name in its title.
    const fresh = folderExe ? (freshOnes.find(titled) ?? (elapsed > 6000 ? freshOnes[0] : undefined)) : freshOnes[0];
    if (fresh) {
      return { ok: true, dock: info(attach(fresh, request.appKey, undefined, true)) };
    }
    if (folderExe) {
      // The folder was already open in a window of its own: the app just brings that one forward.
      const showing = candidates.find(titled);
      if (showing && elapsed > 2500) {
        return { ok: true, dock: info(attach(showing, request.appKey, undefined, true)) };
      }
      continue;
    }
    // Apps that were already open just come to the front instead of opening a new window.
    if (!isBrowser && elapsed > 3500 && candidates.length) {
      return { ok: true, dock: info(attach(candidates[0], request.appKey, undefined, true)) };
    }
  }
  return { ok: false, reason: "Its window didn't show up. Try \"Dock a window\" and pick it." };
}

/** The address a docked Chromium browser shows, read through UI Automation (its address bar is the first edit box). */
function browserUrl(hwnd: number): Promise<string | null> {
  const script = [
    'Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes',
    `$root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]${Math.trunc(hwnd)})`,
    '$isEdit = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)',
    // The first query switches the browser's accessibility on; its tree can take a moment to appear.
    '$edit = $null',
    'for ($try = 0; $try -lt 4 -and -not $edit; $try++) { $edit = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $isEdit); if (-not $edit) { Start-Sleep -Milliseconds 250 } }',
    '$pattern = $null',
    'if ($edit -and $edit.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) { [Console]::Out.Write($pattern.Current.Value) }',
  ].join('; ');
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 8000 }, (error, stdout) => {
      const value = String(stdout ?? '').trim();
      if (error || !value || /\s/.test(value)) {
        resolve(null);
        return;
      }
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
        resolve(/^https?:/i.test(value) ? value : null);
        return;
      }
      // Address bars hide the scheme: put it back.
      if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(value)) {
        resolve(`http://${value}`);
      } else if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/i.test(value)) {
        resolve(`https://${value}`);
      } else {
        resolve(null);
      }
    });
  });
}

function release(dock: Dock, mode: 'close' | 'popout' | 'minimize'): void {
  const hadFocus = focusTarget === dock.id || (w32.isWindow(dock.hwnd) && focusedPlace() === dock);
  if (hadFocus && mode !== 'popout') {
    // While it's still known as docked, so Rout can take focus back from it.
    focusRout();
  }
  drop(dock, null);
  if (!w32.isWindow(dock.hwnd)) {
    return;
  }
  clearHolesNow(dock);
  if (mode === 'close') {
    w32.closeWindow(dock.hwnd);
    // If it asks something first (unsaved work), don't leave it stuck inside Rout.
    setTimeout(() => {
      if (w32.isWindow(dock.hwnd) && w32.parentOf(dock.hwnd) === routHwnd) {
        const rect = dock.originalRect ?? handBackRect();
        if (rect) {
          w32.unembedWindow(dock.hwnd, dock.original, rect);
          bringToFront(dock.hwnd);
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
    bringToFront(dock.hwnd);
  }
}

/** What happens to docked windows when Rout closes (Settings › General). */
let quitBehavior: 'close' | 'keep' = 'keep';

/** Bring in new windows a docked app opens while you work in it (Settings › Docked apps). */
let adoptWindows = true;

export function configureDocks(settings: { docksOnQuit: 'close' | 'keep'; adoptWindows: boolean }): void {
  quitBehavior = settings.docksOnQuit;
  adoptWindows = settings.adoptWindows;
}

export function closeDocksOnQuit(): boolean {
  return quitBehavior === 'close' && docks.size > 0;
}

/**
 * Closes every docked window, the way its own close button would. One that's still open a moment later (asking
 * about unsaved work, say) is handed back as a normal window so the question can be answered.
 */
export async function closeAllDocks(): Promise<void> {
  const closing = [...docks.values()];
  for (const dock of closing) {
    drop(dock, null);
    if (w32.isWindow(dock.hwnd)) {
      w32.closeWindow(dock.hwnd);
    }
  }
  const stillDocked = () => closing.filter((dock) => w32.isWindow(dock.hwnd) && w32.parentOf(dock.hwnd) === routHwnd);
  const deadline = Date.now() + 2500;
  while (stillDocked().length && Date.now() < deadline) {
    await sleep(100);
  }
  for (const dock of stillDocked()) {
    const rect = dock.originalRect ?? handBackRect();
    if (rect) {
      clearHolesNow(dock);
      w32.unembedWindow(dock.hwnd, dock.original, rect);
      bringToFront(dock.hwnd);
    }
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
  routThread = w32.threadOf(routHwnd);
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
      focused: focusedPlace() === dock,
      focusTarget: focusTarget === dock.id,
      actual: w32.isWindow(dock.hwnd) ? w32.windowRect(dock.hwnd) : null,
      origin: routHwnd ? w32.clientOrigin(routHwnd) : null,
      cuts: dock.cuts,
      holes: dock.holes.wanted.slice(0, dock.holes.covers),
      holesApplied: dock.holes.applied === dock.holes.wantedKey,
      recut: dock.holes.recut,
      clip: dock.holes.wantedClip,
      insets: dock.chrome.insets,
      caption: dock.chrome.caption,
      probed: dock.chrome.scale !== null,
      region: w32.isWindow(dock.hwnd) ? w32.regionSignature(dock.hwnd) : null,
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
  ipcMain.handle('dock:launch', async (_event, request: LaunchRequest) => {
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
    return info(attach({ hwnd, title: w32.titleOf(hwnd), className: '', pid: owner.pid, exe: owner.exe }, appKey || 'window', undefined, true));
  });
  // Pictures of parts of Rout's window as they look right now, docked apps included (device pixels from the
  // client area's corner). Something that's about to float over a docked app lays these under it first.
  ipcMain.handle('dock:picture', (_event, rects: w32.PixelRect[]) => {
    if (!routHwnd || !w32.dockingAvailable() || !Array.isArray(rects) || rects.length === 0) {
      return null;
    }
    return new Promise((resolve) => {
      w32.picture(routHwnd, rects.slice(0, 8), (pictures) => {
        if (testPictureDelay) {
          setTimeout(() => resolve(pictures), testPictureDelay);
        } else {
          resolve(pictures);
        }
      });
    });
  });
  ipcMain.on('dock:layout', (_event, items: DockLayoutItem[]) => {
    lastLayout = new Map(items.map((item) => [item.id, { id: item.id, rect: item.rect, cuts: Array.isArray(item.cuts) ? item.cuts : [] }]));
    for (const dock of docks.values()) {
      const item = lastLayout.get(dock.id);
      dock.target = item?.rect ?? null;
      dock.cuts = item?.cuts ?? [];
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
    if (!dock) {
      return false;
    }
    if (dock.parked || !dock.placed) {
      // Its slot is about to show: focus it once it's there.
      focusTarget = id;
      pendingFocus = id;
    } else {
      activate(dock);
    }
    return true;
  });
  ipcMain.handle('dock:browser-url', async (_event, id: string) => {
    const dock = docks.get(id);
    return dock && w32.isWindow(dock.hwnd) ? browserUrl(dock.hwnd) : null;
  });
  if (process.env.ROUT_TEST === '1') {
    // Test hooks: a click at a screen point (the app gets the click, Rout's watcher sees it), and keys typed into
    // whatever has focus.
    ipcMain.handle('dock:test-press', async (_event, point: { x: number; y: number }) => {
      routFrontAt = Date.now();
      testFrontUntil = Date.now() + 10000;
      if (dockOfWindow(w32.windowAt(point))) {
        w32.postClick(point);
        await sleep(120);
      }
      handlePress(point);
      const place = focusedPlace();
      return place === 'rout' ? 'rout' : place?.id ?? null;
    });
    ipcMain.handle('dock:test-type', (_event, text: string) => {
      const hwnd = routThread ? w32.focusIn(routThread) : 0;
      if (hwnd) {
        w32.postChars(hwnd, String(text));
      }
      return hwnd;
    });
    // What Windows makes of a point in Rout's own window, given in CSS pixels: 1 is the page, 2 a drag region.
    ipcMain.handle('dock:test-nc-hit', (event, point: { x: number; y: number }) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win || !routHwnd) {
        return null;
      }
      const zoom = event.sender.getZoomFactor();
      const content = win.getContentBounds();
      const at = screen.dipToScreenPoint({ x: content.x + point.x * zoom, y: content.y + point.y * zoom });
      return new Promise((resolve) => w32.hitTest(routHwnd, { x: Math.round(at.x), y: Math.round(at.y) }, resolve));
    });
    // Pictures take this long to arrive (a slow computer, or Windows' very first one).
    ipcMain.handle('dock:test-slow-pictures', (_event, ms: number) => {
      testPictureDelay = ms;
    });
    // What a click at a screen point would land on: a docked window's id, 'rout', or null.
    ipcMain.handle('dock:test-hit', (_event, point: { x: number; y: number }) => {
      const hwnd = w32.windowAt(point);
      const dock = hwnd ? dockOfWindow(hwnd) : null;
      if (dock) {
        return dock.id;
      }
      return hwnd && w32.rootOf(hwnd) === routHwnd ? 'rout' : null;
    });
  }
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
