// Keeps docked windows lined up with their slots: measures every slot and tells the main process where each
// window should sit. A window whose slot is hidden, covered by a popover or scrolled away gets hidden.
import { useStore } from './store';

const slots = new Map<string, HTMLElement>();
let queued = false;
let lastSent = '';
let timer: ReturnType<typeof setInterval> | null = null;

const observer = new ResizeObserver(() => scheduleDockLayout());

export function registerSlot(id: string, element: HTMLElement): void {
  slots.set(id, element);
  observer.observe(element);
  if (!timer) {
    // Catches CSS transitions (the chat drawer sliding in) that fire no resize.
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

interface Cover {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Space to leave between the cover and a docked window. */
  gap: number;
}

/** Where an element ends up once its slide-in transform is done: its box without the transform. */
function settledRect(element: Element): Omit<Cover, 'gap'> {
  const box = element.getBoundingClientRect();
  const transform = getComputedStyle(element).transform;
  if (!transform || transform === 'none') {
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  }
  const matrix = new DOMMatrixReadOnly(transform);
  return { left: box.left - matrix.m41, right: box.right - matrix.m41, top: box.top - matrix.m42, bottom: box.bottom - matrix.m42 };
}

/**
 * Things that slide over the work area: the chat drawer and the compact sidebar. Docked windows are native windows
 * above the page, so they move out of the way of where these end up, right away rather than following the animation.
 */
function covers(): Cover[] {
  const state = useStore.getState();
  const list: Cover[] = [];
  const drawer = document.querySelector('.drawer');
  if (state.ui.chat.open && drawer) {
    list.push({ ...settledRect(drawer), gap: 8 });
  }
  if (state.ui.compact) {
    // The strip that opens the sidebar stays uncovered, or a docked window would swallow the hover.
    list.push({ left: 0, right: EDGE_ZONE, top: 0, bottom: window.innerHeight, gap: 0 });
    const sidebar = document.getElementById('sidebar');
    if (sidebar && state.sidebarPeek) {
      list.push({ ...settledRect(sidebar), gap: 8 });
    }
  }
  return list;
}

function send(): void {
  const state = useStore.getState();
  const blocked = Boolean(state.overlay) || state.omniOpen;
  const covering = blocked ? [] : covers();
  const items: Array<{ id: string; rect: { x: number; y: number; width: number; height: number } | null }> = [];
  for (const [id, element] of slots) {
    let rect: { x: number; y: number; width: number; height: number } | null = null;
    if (!blocked && shown(element)) {
      const box = element.getBoundingClientRect();
      let left = box.left;
      let right = box.right;
      for (const cover of covering) {
        if (cover.left < right && cover.right > left && cover.top < box.bottom && cover.bottom > box.top) {
          if (cover.left > left + 80) {
            right = Math.min(right, cover.left - cover.gap);
          } else if (cover.right < right - 80) {
            left = Math.max(left, cover.right + cover.gap);
          } else {
            right = left;
          }
        }
      }
      if (right - left > 80 && box.height > 80) {
        rect = { x: Math.round(left), y: Math.round(box.top), width: Math.round(right - left), height: Math.round(box.height) };
      }
    }
    items.push({ id, rect });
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
    state.omniOpen !== previous.omniOpen ||
    state.sidebarPeek !== previous.sidebarPeek ||
    state.browserMounted !== previous.browserMounted
  ) {
    scheduleDockLayout();
  }
});
window.addEventListener('resize', scheduleDockLayout);
document.addEventListener('transitionend', scheduleDockLayout, true);
