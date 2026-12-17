// Keeps docked windows lined up with their slots: measures every slot and tells the main process where each
// window should sit. A window whose slot is hidden or scrolled away is parked out of view, and so is one behind a
// dialog (a native window can't be dimmed with the rest of the page).
//
// Docked windows sit above the page, so whatever of Rout's floats over the work area (the compact sidebar, the chat
// drawer, menus, toasts) is cut out of the windows under it. The window stays where it is, at its size, and the
// floating thing shows and takes clicks through the hole.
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

// Width of the strip at the left edge that slides the compact sidebar out (.edge-zone in styles.css).
const EDGE_ZONE = 12;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  radius: number;
}

/**
 * An element's box once its slide is done: its transform taken out along one axis. The sidebar and the drawer slide
 * sideways, the toast rises (and is always shifted left by half its width, which stays).
 */
function settledBox(element: Element, axis: 'x' | 'y'): Box {
  const box = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const radius = parseFloat(style.borderTopLeftRadius) || 0;
  const transform = style.transform;
  const matrix = transform && transform !== 'none' ? new DOMMatrixReadOnly(transform) : null;
  const dx = matrix && axis === 'x' ? matrix.m41 : 0;
  const dy = matrix && axis === 'y' ? matrix.m42 : 0;
  return { left: box.left - dx, right: box.right - dx, top: box.top - dy, bottom: box.bottom - dy, radius };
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

/** What floats over the work area right now. A panel that slides in is cut where it ends up, from the start. */
function covers(): Box[] {
  const state = useStore.getState();
  const list: Box[] = [];
  const drawer = document.querySelector('.drawer');
  if (state.ui.chat.open && drawer) {
    list.push(settledBox(drawer, 'x'));
  }
  if (state.ui.compact) {
    // The strip that opens the sidebar stays Rout's, or a docked window would swallow the hover.
    list.push({ left: 0, right: EDGE_ZONE, top: 0, bottom: window.innerHeight, radius: 0 });
    const sidebar = document.getElementById('sidebar');
    if (sidebar && state.sidebarPeek) {
      list.push(settledBox(sidebar, 'x'));
    }
  }
  for (const element of document.querySelectorAll('.popover, .toast.show')) {
    watchCover(element);
    list.push(settledBox(element, 'y'));
  }
  return list;
}

/**
 * Over a docked window the sidebar and the drawer appear at once and leave a moment after their hole closes
 * (styles.css): the hole is cut where they end up, so anything sliding would show the page through it on the way.
 */
function markPanelsOverDocks(boxes: DOMRect[]): void {
  const state = useStore.getState();
  const sidebar = state.ui.compact ? document.getElementById('sidebar') : null;
  const drawer = document.querySelector('.drawer');
  const sidebarArea = sidebar ? settledBox(sidebar, 'x') : null;
  const drawerArea = drawer ? settledBox(drawer, 'x') : null;
  const root = document.documentElement.classList;
  root.toggle('docks-under-sidebar', Boolean(sidebarArea && boxes.some((box) => overlaps(box, sidebarArea))));
  root.toggle('docks-under-drawer', Boolean(drawerArea && boxes.some((box) => overlaps(box, drawerArea))));
}

function send(): void {
  const state = useStore.getState();
  // A dialog dims everything behind it; menus (the agent picker, the look panel) float like the sidebar.
  const dialog = Boolean(state.overlay && DIALOG_KINDS.has(state.overlay.kind));
  forgetGoneCovers();
  const floating = dialog ? [] : covers();
  const items: DockLayoutItem[] = [];
  const visible: DOMRect[] = [];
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
    visible.push(box);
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
  markPanelsOverDocks(visible);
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
