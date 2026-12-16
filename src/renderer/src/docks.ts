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

/** Things that slide over the work area: the chat drawer and the compact sidebar. */
function covers(): DOMRect[] {
  const state = useStore.getState();
  const list: DOMRect[] = [];
  const drawer = document.querySelector('.drawer.open');
  if (state.ui.chat.open && drawer) {
    list.push(drawer.getBoundingClientRect());
  }
  const sidebar = document.getElementById('sidebar');
  if (state.ui.compact && sidebar && (sidebar.matches(':hover') || sidebar.matches(':focus-within'))) {
    list.push(sidebar.getBoundingClientRect());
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
            right = Math.min(right, cover.left - 8);
          } else if (cover.right < right - 80) {
            left = Math.max(left, cover.right + 8);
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
    state.browserMounted !== previous.browserMounted
  ) {
    scheduleDockLayout();
  }
});
window.addEventListener('resize', scheduleDockLayout);
document.addEventListener('transitionend', scheduleDockLayout, true);
