// Keeps docked windows lined up with their slots: measures every slot and tells the main process where each
// window should sit. A window whose slot is hidden or scrolled away is parked out of view, and so is one behind a
// dialog (a native window can't be dimmed with the rest of the page).
//
// Docked windows sit above the page, so whatever of Rout's floats over the work area (the compact sidebar, the chat
// drawer, menus, toasts) is cut out of the windows under it, where it is right now, frame by frame while it slides.
// The window stays where it is, at its size, and the floating thing shows and takes clicks through the hole.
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
  return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, radius: parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0 };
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
  const sidebar = state.ui.compact ? document.getElementById('sidebar') : null;
  if (sidebar) {
    list.push(boxOf(sidebar));
  }
  for (const element of document.querySelectorAll('.popover, .toast.show')) {
    watchCover(element);
    list.push(boxOf(element));
  }
  return list;
}

// While something slides over docked windows, their holes follow it every frame, so it glides over them like over
// the rest of the page. Each transition keeps the loop going a little past its usual length.
const SLIDING = '.sidebar, .drawer, .toast, .popover';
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
    }
  },
  true,
);

function send(): void {
  const state = useStore.getState();
  // A dialog dims everything behind it; menus (the agent picker, the look panel) float like the sidebar.
  const dialog = Boolean(state.overlay && DIALOG_KINDS.has(state.overlay.kind));
  forgetGoneCovers();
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
