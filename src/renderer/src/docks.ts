// Keeps docked windows lined up with their slots: measures every slot and tells the main process where each
// window should sit. A window whose slot is hidden or scrolled away is parked out of view, and so is one behind a
// dialog (a native window can't be dimmed with the rest of the page).
//
// Docked windows sit above the page, so whatever of Rout's floats over the work area (the compact sidebar, the chat
// drawer, menus, toasts) is cut out of the windows under it, where it is right now, frame by frame while it moves.
// The window stays where it is, at its size, and the floating thing shows and takes clicks through the hole.
//
// The part of Rout's window under a docked app is never drawn while the app covers it, so whatever a hole uncovers
// is blank until the page draws it again. Two things keep that from showing: while something moves over docked apps
// the page under them is redrawn every frame, and before a panel slides out over one, a picture of the app is laid
// under it (a veil) and the hole is cut once, at the panel's final size, so the panel glides over the app's picture
// (frosted, like over the rest of Rout) instead of chasing a hole that's a frame ahead of it.
import type { DockCut, DockLayoutItem } from '@shared/types';
import { DIALOG_KINDS, useStore } from './store';

const slots = new Map<string, HTMLElement>();
let queued = false;
let lastSent = '';
let timer: ReturnType<typeof setInterval> | null = null;

const observer = new ResizeObserver(() => scheduleDockLayout());
/** Floating things whose size is watched too (a menu that grows needs a bigger hole). */
const watchedCovers = new Set<Element>();

export function registerSlot(id: string, element: HTMLElement): void {
  slots.set(id, element);
  observer.observe(element);
  warmPictures();
  if (!timer) {
    // Catches what moves without resizing anything.
    timer = setInterval(scheduleDockLayout, 400);
  }
  scheduleDockLayout();
}

export function unregisterSlot(id: string, element: HTMLElement): void {
  if (slots.get(id) === element) {
    slots.delete(id);
    observer.unobserve(element);
  }
  if (!slots.size && timer) {
    clearInterval(timer);
    timer = null;
  }
  scheduleDockLayout();
}

/** Sends where everything is right now, without waiting for the next frame. */
export function layoutNow(): void {
  send();
}

export function scheduleDockLayout(): void {
  if (queued) {
    return;
  }
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    send();
  });
}

function shown(element: HTMLElement): boolean {
  if (!element.isConnected || element.closest('.mode-hidden, .wv-hidden, .wv-hidden-frame')) {
    return false;
  }
  const style = getComputedStyle(element);
  return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  radius: number;
}

/** Where an element is right now, mid-slide included, with its corner radius. */
function boxOf(element: Element): Box {
  const box = element.getBoundingClientRect();
  const corner = getComputedStyle(element).borderTopLeftRadius;
  const radius = corner.endsWith('%') ? (Math.min(box.width, box.height) * parseFloat(corner)) / 100 : parseFloat(corner) || 0;
  return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, radius: Math.min(radius, Math.min(box.width, box.height) / 2) };
}

function overlaps(a: Box | DOMRect, b: Box | DOMRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function watchCover(element: Element): void {
  if (!watchedCovers.has(element)) {
    watchedCovers.add(element);
    observer.observe(element);
  }
}

function forgetGoneCovers(): void {
  for (const element of watchedCovers) {
    if (!element.isConnected) {
      watchedCovers.delete(element);
      observer.unobserve(element);
    }
  }
}

/**
 * What floats over the work area right now, where it is this frame: the chat drawer (off to the side when closed),
 * the stashed or open compact sidebar, menus and toasts.
 */
function covers(): Box[] {
  const state = useStore.getState();
  const list: Box[] = [];
  const drawer = document.querySelector('.drawer');
  if (drawer) {
    list.push(boxOf(drawer));
  }
  // Slide Over panels (the compact sidebar, the shelf): a veiled one is cut out at its full size, a moving one where
  // it is this frame. Folded into its dot, a panel takes no room; the dot does.
  for (const panel of document.querySelectorAll<HTMLElement>('.slide-panel')) {
    const veil = veils.get(panel.dataset.panel ?? '');
    if (veil) {
      list.push(veil.box);
    } else if (!panel.classList.contains('tucked')) {
      list.push(boxOf(panel));
    }
  }
  for (const element of document.querySelectorAll('.slide-dot.shown, .slide-preview.shown')) {
    list.push(boxOf(element));
  }
  for (const element of document.querySelectorAll('.popover, .toast.show')) {
    watchCover(element);
    list.push(boxOf(element));
  }
  return list;
}

// ---------------------------------------------------------------- redrawing what holes uncover

let repaintUntil = 0;
let repaintTimer: ReturnType<typeof setTimeout> | null = null;

/** Has the page under docked apps redrawn every frame for a while, so a hole never shows it undrawn. */
export function repaintDocks(ms = 600): void {
  repaintUntil = Math.max(repaintUntil, performance.now() + ms);
  document.documentElement.classList.add('repainting');
  if (repaintTimer) {
    clearTimeout(repaintTimer);
  }
  const stop = () => {
    const left = repaintUntil - performance.now();
    if (left > 0) {
      repaintTimer = setTimeout(stop, left);
    } else {
      repaintTimer = null;
      document.documentElement.classList.remove('repainting');
    }
  };
  repaintTimer = setTimeout(stop, ms);
}

// ---------------------------------------------------------------- veils

// A picture is only good for the apps it was taken of, where the panel was going. If either changes, the veil goes and
// the panel's hole follows it live instead. native/slideover is a model of these rules, checked in every order.
interface Veil {
  box: Box;
  /** The docked apps under it when its picture was taken. */
  under: string;
  canvases: HTMLCanvasElement[];
}

/** Pictures on their way: called off when what they're of changes before they arrive. */
interface Lift {
  box: Box;
  under: string;
  cancelled: boolean;
}

const veils = new Map<string, Veil>();
const lifts = new Map<string, Lift>();
const veilDrops = new Map<string, ReturnType<typeof setTimeout>>();
let warmed = false;

/** The first picture of a window costs Windows a moment to set up: take one early, off the critical path. */
function warmPictures(): void {
  if (warmed) {
    return;
  }
  warmed = true;
  setTimeout(() => {
    const dpr = window.devicePixelRatio;
    void window.rout.dock.picture([{ x: 0, y: 0, width: Math.round(300 * dpr), height: Math.round(600 * dpr) }]).catch(() => null);
  }, 1200);
}

function sameBox(a: Box, b: Box): boolean {
  return Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.right - b.right) < 1 && Math.abs(a.bottom - b.bottom) < 1;
}

/** The parts of a box (CSS pixels) that docked apps cover right now. */
function dockedPartsUnder(box: Box): Box[] {
  const parts: Box[] = [];
  for (const element of slots.values()) {
    if (!shown(element)) {
      continue;
    }
    const slot = element.getBoundingClientRect();
    const part = {
      left: Math.max(box.left, slot.left),
      top: Math.max(box.top, slot.top),
      right: Math.min(box.right, slot.right),
      bottom: Math.min(box.bottom, slot.bottom),
      radius: 0,
    };
    if (part.right - part.left >= 1 && part.bottom - part.top >= 1) {
      parts.push(part);
    }
  }
  return parts;
}

/** Which docked apps are under a box, and where. */
function appsUnder(box: Box): string {
  const apps: string[] = [];
  for (const [id, element] of slots) {
    if (shown(element)) {
      const slot = element.getBoundingClientRect();
      if (overlaps(slot, box)) {
        apps.push([id, slot.left, slot.top, slot.right, slot.bottom].map((part) => (typeof part === 'number' ? Math.round(part) : part)).join(' '));
      }
    }
  }
  return apps.sort().join('|');
}

/** Drops the veils whose apps have changed, moved or gone, and calls off pictures of them still on their way. */
function dropStaleVeils(): void {
  for (const [key, veil] of veils) {
    if (appsUnder(veil.box) !== veil.under) {
      dropVeil(key);
    }
  }
  for (const lift of lifts.values()) {
    if (appsUnder(lift.box) !== lift.under) {
      lift.cancelled = true;
    }
  }
}

function frames(count: number): Promise<void> {
  return new Promise((resolve) => {
    const step = (left: number) => (left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1)));
    step(count);
  });
}

/**
 * Lays a picture of the docked apps under `box` beneath them and cuts them once to the whole box, before something
 * slides out there. Resolves when it's safe to start moving; without docked apps under the box there's nothing to do.
 */
export async function liftVeil(key: string, box: { left: number; top: number; width: number; height: number }, radius: number): Promise<void> {
  const area: Box = { left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height, radius };
  const pending = veilDrops.get(key);
  if (pending) {
    clearTimeout(pending);
    veilDrops.delete(key);
  }
  const existing = veils.get(key);
  if (existing && sameBox(existing.box, area)) {
    return;
  }
  if (existing) {
    dropVeil(key);
  }
  const parts = dockedPartsUnder(area);
  const layer = document.getElementById('veil-layer');
  if (!parts.length || !layer || (state().overlay && DIALOG_KINDS.has(state().overlay!.kind))) {
    return;
  }
  const dpr = window.devicePixelRatio;
  const device = parts.map((part) => {
    const x = Math.floor(part.left * dpr);
    const y = Math.floor(part.top * dpr);
    return { x, y, width: Math.ceil(part.right * dpr) - x, height: Math.ceil(part.bottom * dpr) - y };
  });
  const lift: Lift = { box: area, under: appsUnder(area), cancelled: false };
  lifts.set(key, lift);
  // Usually ~30 ms; the very first one can take Windows most of a second.
  const pictures = await Promise.race([
    window.rout.dock.picture(device).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
  ]);
  if (lifts.get(key) === lift) {
    lifts.delete(key);
  }
  if (!pictures || lift.cancelled || appsUnder(area) !== lift.under) {
    return;
  }
  const canvases: HTMLCanvasElement[] = [];
  pictures.forEach((picture, index) => {
    if (!picture) {
      return;
    }
    const rect = device[index];
    const canvas = document.createElement('canvas');
    canvas.width = picture.width;
    canvas.height = picture.height;
    canvas.style.left = `${rect.x / dpr}px`;
    canvas.style.top = `${rect.y / dpr}px`;
    canvas.style.width = `${picture.width / dpr}px`;
    canvas.style.height = `${picture.height / dpr}px`;
    const pixels = new Uint8ClampedArray(picture.data.buffer as ArrayBuffer, picture.data.byteOffset, picture.data.byteLength);
    canvas.getContext('2d')?.putImageData(new ImageData(pixels, picture.width, picture.height), 0, 0);
    layer.appendChild(canvas);
    canvases.push(canvas);
  });
  if (!canvases.length) {
    return;
  }
  veils.set(key, { box: area, under: lift.under, canvases });
  repaintDocks(700);
  scheduleDockLayout();
  // The hole goes in with the next layout; give the page a couple of frames to draw what it uncovers.
  await frames(3);
}

/** Takes a veil away: the docked apps show whole again (after `delay` ms, so a closing slide can finish first). */
export function dropVeil(key: string, delay = 0): void {
  const lift = lifts.get(key);
  if (lift) {
    lift.cancelled = true;
  }
  const pending = veilDrops.get(key);
  if (pending) {
    clearTimeout(pending);
    veilDrops.delete(key);
  }
  const drop = () => {
    veilDrops.delete(key);
    const veil = veils.get(key);
    if (!veil) {
      return;
    }
    veils.delete(key);
    scheduleDockLayout();
    // The windows are whole again before the pictures go, so nothing blinks.
    setTimeout(() => veil.canvases.forEach((canvas) => canvas.remove()), 120);
  };
  if (delay > 0) {
    veilDrops.set(key, setTimeout(drop, delay));
  } else {
    drop();
  }
}

export function hasVeil(key: string): boolean {
  return veils.has(key);
}

function state() {
  return useStore.getState();
}

// While something slides over docked windows, their holes follow it every frame, so it glides over them like over
// the rest of the page. Each transition keeps the loop going a little past its usual length.
const SLIDING = '.slide-panel, .drawer, .toast, .popover, .slide-dot, .slide-preview';
let followUntil = 0;
let following = false;

function followSlides(): void {
  if (following) {
    return;
  }
  following = true;
  const tick = () => {
    send();
    if (performance.now() < followUntil) {
      requestAnimationFrame(tick);
    } else {
      following = false;
    }
  };
  requestAnimationFrame(tick);
}

document.addEventListener(
  'transitionrun',
  (event) => {
    if (event.target instanceof Element && event.target.matches(SLIDING)) {
      followUntil = Math.max(followUntil, performance.now() + 750);
      followSlides();
      if (slots.size) {
        repaintDocks(800);
      }
    }
  },
  true,
);

function send(): void {
  const state = useStore.getState();
  // A dialog dims everything behind it; menus (the agent picker, the look panel) float like the sidebar.
  const dialog = Boolean(state.overlay && DIALOG_KINDS.has(state.overlay.kind));
  forgetGoneCovers();
  dropStaleVeils();
  const floating = dialog ? [] : covers();
  const items: DockLayoutItem[] = [];
  for (const [id, element] of slots) {
    const item: DockLayoutItem = { id, rect: null, cuts: [] };
    items.push(item);
    if (!shown(element)) {
      continue;
    }
    const box = element.getBoundingClientRect();
    if (box.width <= 80 || box.height <= 80) {
      continue;
    }
    if (dialog) {
      continue;
    }
    const cuts: DockCut[] = [];
    let hidden = false;
    for (const cover of floating) {
      if (!overlaps(cover, box)) {
        continue;
      }
      if (cover.left <= box.left && cover.right >= box.right && cover.top <= box.top && cover.bottom >= box.bottom) {
        // Nothing of it would show: park it instead.
        hidden = true;
        break;
      }
      cuts.push({
        x: Math.round(cover.left),
        y: Math.round(cover.top),
        width: Math.round(cover.right - cover.left),
        height: Math.round(cover.bottom - cover.top),
        radius: Math.round(cover.radius),
      });
    }
    if (!hidden) {
      item.rect = { x: Math.round(box.left), y: Math.round(box.top), width: Math.round(box.width), height: Math.round(box.height) };
      item.cuts = cuts;
    }
  }
  const key = JSON.stringify(items);
  if (key === lastSent) {
    return;
  }
  lastSent = key;
  window.rout.dock.layout(items);
}

// Anything that can move, cover or reveal a slot re-measures.
useStore.subscribe((state, previous) => {
  if (
    state.ui !== previous.ui ||
    state.overlay !== previous.overlay ||
    state.toast !== previous.toast ||
    state.sidebarPeek !== previous.sidebarPeek ||
    state.browserMounted !== previous.browserMounted
  ) {
    scheduleDockLayout();
  }
});
window.addEventListener('resize', scheduleDockLayout);
document.addEventListener('transitionend', scheduleDockLayout, true);
