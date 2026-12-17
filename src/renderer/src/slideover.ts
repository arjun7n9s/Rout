// The compact sidebar, Slide Over style. It rests on the left or right edge as a frosted sliver, or anywhere in the
// window as a dot, and comes out while the pointer is on it. Its top bar (or the sliver, or the dot) moves it: dropped
// near an edge it tucks in there, anywhere else it stays as a dot. Its far side and bottom resize it, and Reset puts it
// back where it started. Everything here is in CSS pixels.
//
// Whether it's out is decided from where the pointer is, not from which element is under it: the gap between the
// panel and the window's edge counts as the panel, and so does a little room around it.
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useEffect, useState } from 'react';
import { dropVeil, liftVeil, repaintDocks, scheduleDockLayout } from './docks';
import { DIALOG_KINDS, useStore, type SlideOverPlace } from './store';

export const EDGE_GAP = 8;
/** On the right edge it stays below the top bar, clear of the window's own buttons. */
const RIGHT_TOP = 56;
export const SLIVER = 6;
export const DOT = 46;
export const PANEL_RADIUS = 18;
const DEFAULT_WIDTH = 292;
const MIN_WIDTH = 240;
const MAX_WIDTH = 560;
const MIN_HEIGHT = 280;
/** How close to an edge a drop tucks the panel into it. */
const SNAP = 72;
/** How far past the panel the pointer may stray before it goes back. */
const SLOP = 12;
/** How long the pointer rests on the sliver or dot before the panel comes out, so passing over doesn't open it. */
const DWELL = 110;
/** How long the panel waits after the pointer leaves before it goes back. */
const LINGER = 240;
/** How far a press has to move to be a drag rather than a click. */
const DRAG_START = 5;
/** How long the slide back takes, a little rounded up (see the CSS). */
const CLOSE_TIME = 420;

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface View {
  width: number;
  height: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

export function viewport(): View {
  return { width: window.innerWidth, height: window.innerHeight };
}

export function useViewport(): View {
  const [view, setView] = useState(viewport);
  useEffect(() => {
    const onResize = () => setView(viewport());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return view;
}

export function panelSize(place: SlideOverPlace, view: View): { width: number; height: number } {
  const width = clamp(place.width ?? DEFAULT_WIDTH, MIN_WIDTH, Math.min(MAX_WIDTH, view.width - 2 * EDGE_GAP));
  const most = view.height - 2 * EDGE_GAP;
  const height = clamp(place.height ?? Math.round(view.height * 0.75) - EDGE_GAP, Math.min(MIN_HEIGHT, most), most);
  return { width, height };
}

export function dotCenter(place: SlideOverPlace, view: View): { x: number; y: number } {
  return {
    x: clamp(place.x, EDGE_GAP + DOT / 2, view.width - EDGE_GAP - DOT / 2),
    y: clamp(place.y, EDGE_GAP + DOT / 2, view.height - EDGE_GAP - DOT / 2),
  };
}

/** Which way a floating panel opens from its dot: toward the roomier side, so it's the far sides that resize it. */
export function growth(place: SlideOverPlace, view: View): { right: boolean; down: boolean } {
  if (place.dock !== 'float') {
    return { right: place.dock === 'left', down: true };
  }
  const dot = dotCenter(place, view);
  return { right: dot.x <= view.width / 2, down: dot.y <= view.height / 2 };
}

/** Where the panel is when it's out. */
export function panelBox(place: SlideOverPlace, view: View): Box {
  const { width, height } = panelSize(place, view);
  if (place.dock === 'float') {
    // The dot sits in the panel's corner, so the pointer that brought it out is on it.
    const dot = dotCenter(place, view);
    const grows = growth(place, view);
    const left = grows.right ? dot.x - DOT / 2 : dot.x + DOT / 2 - width;
    const top = grows.down ? dot.y - DOT / 2 : dot.y + DOT / 2 - height;
    return {
      left: clamp(left, EDGE_GAP, view.width - EDGE_GAP - width),
      top: clamp(top, EDGE_GAP, view.height - EDGE_GAP - height),
      width,
      height,
    };
  }
  const highest = place.dock === 'right' ? RIGHT_TOP : EDGE_GAP;
  return {
    left: place.dock === 'left' ? EDGE_GAP : view.width - EDGE_GAP - width,
    top: clamp(place.top ?? highest, highest, view.height - EDGE_GAP - height),
    width,
    height,
  };
}

/** Where the pointer keeps the panel out (when it's out) or brings it out (the sliver or dot, when it isn't). */
export function zoneBox(place: SlideOverPlace, view: View, open: boolean): Box {
  const panel = panelBox(place, view);
  if (open) {
    const left = place.dock === 'left' ? 0 : Math.max(0, panel.left - SLOP);
    const right = place.dock === 'right' ? view.width : Math.min(view.width, panel.left + panel.width + SLOP);
    const top = Math.max(0, panel.top - SLOP);
    const bottom = Math.min(view.height, panel.top + panel.height + SLOP);
    return { left, top, width: right - left, height: bottom - top };
  }
  if (place.dock === 'float') {
    const dot = dotCenter(place, view);
    return { left: dot.x - DOT / 2 - 4, top: dot.y - DOT / 2 - 4, width: DOT + 8, height: DOT + 8 };
  }
  // From the window's edge to just past the sliver, all along the panel.
  const reach = EDGE_GAP + SLIVER + 6;
  return { left: place.dock === 'left' ? 0 : view.width - reach, top: panel.top, width: reach, height: panel.height };
}

/** The panel's position as CSS variables (read by the .app.compact .sidebar rules). */
export function panelStyle(place: SlideOverPlace, view: View): Record<string, string> {
  const box = panelBox(place, view);
  const dot = dotCenter(place, view);
  const shift = place.dock === 'left' ? -(box.width - SLIVER) : place.dock === 'right' ? box.width - SLIVER : 0;
  return {
    '--so-left': `${box.left}px`,
    '--so-top': `${box.top}px`,
    '--so-width': `${box.width}px`,
    '--so-height': `${box.height}px`,
    '--so-shift': `${shift}px`,
    '--so-origin': `${dot.x - box.left}px ${dot.y - box.top}px`,
  };
}

function applyPanelStyle(place: SlideOverPlace): void {
  const sidebar = document.getElementById('sidebar');
  if (sidebar) {
    for (const [name, value] of Object.entries(panelStyle(place, viewport()))) {
      sidebar.style.setProperty(name, value);
    }
  }
}

// ------------------------------------------------------------------ out and back

/** A resize in progress is ahead of the store until it ends. */
let livePlace: SlideOverPlace | null = null;

export function placeOf(state = useStore.getState()): SlideOverPlace {
  return livePlace ?? state.ui.slideOver;
}

let pointer: { x: number; y: number } | null = null;
let openTimer: ReturnType<typeof setTimeout> | null = null;
let closeTimer: ReturnType<typeof setTimeout> | null = null;
/** After a drop the panel doesn't spring out under the pointer; it waits for the pointer to leave first. */
let armed = true;
let opening = false;

function clearOpen(): void {
  if (openTimer) {
    clearTimeout(openTimer);
    openTimer = null;
  }
}

function clearClose(): void {
  if (closeTimer) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
}

function pointerIn(box: Box): boolean {
  return (
    pointer !== null && pointer.x >= box.left && pointer.x < box.left + box.width && pointer.y >= box.top && pointer.y < box.top + box.height
  );
}

/** Whether the pointer is on the panel, its sliver or its dot (with the room around it that counts). */
export function pointerOnPanel(): boolean {
  const state = useStore.getState();
  return state.ui.compact && pointerIn(zoneBox(placeOf(state), viewport(), state.sidebarPeek));
}

function keepOut(): boolean {
  const state = useStore.getState();
  if (pointerOnPanel() || gesture) {
    return true;
  }
  // A menu opened from the panel keeps it out until the menu closes.
  if (state.overlay && !DIALOG_KINDS.has(state.overlay.kind)) {
    return true;
  }
  // So does typing in its search, unless the keyboard went to a docked app.
  const sidebar = document.getElementById('sidebar');
  const active = document.activeElement;
  return document.hasFocus() && Boolean(sidebar?.contains(active)) && Boolean(active?.matches('input, textarea'));
}

/** Looks at where the pointer is and brings the panel out or sends it back, after the usual pause. */
export function decide(): void {
  const state = useStore.getState();
  if (!state.ui.compact || gesture) {
    clearOpen();
    clearClose();
    document.documentElement.classList.remove('slide-near');
    return;
  }
  const inside = pointerOnPanel();
  if (!inside) {
    armed = true;
  }
  document.documentElement.classList.toggle('slide-near', inside && !state.sidebarPeek);
  if (state.sidebarPeek) {
    clearOpen();
    if (inside) {
      clearClose();
    } else if (!closeTimer) {
      closeTimer = setTimeout(() => {
        closeTimer = null;
        if (!keepOut()) {
          closePanel();
        }
      }, LINGER);
    }
    return;
  }
  clearClose();
  if (inside && armed) {
    if (!openTimer && !opening) {
      openTimer = setTimeout(() => {
        openTimer = null;
        if (pointerOnPanel()) {
          void openPanel();
        }
      }, DWELL);
    }
  } else {
    clearOpen();
  }
}

/** Brings the panel out. Over a docked app it first lays a picture of the app under where the panel goes. */
export async function openPanel(): Promise<void> {
  const state = useStore.getState();
  if (!state.ui.compact || state.sidebarPeek || opening || gesture) {
    return;
  }
  clearOpen();
  clearClose();
  opening = true;
  try {
    await liftVeil('sidebar', panelBox(placeOf(state), viewport()), PANEL_RADIUS);
  } finally {
    opening = false;
  }
  const now = useStore.getState();
  if (!now.ui.compact || gesture) {
    dropVeil('sidebar');
    return;
  }
  now.setSidebarPeek(true);
  decide();
}

export function closePanel(): void {
  clearOpen();
  clearClose();
  useStore.getState().setSidebarPeek(false);
}

function track(event: PointerEvent | MouseEvent): void {
  pointer = { x: event.clientX, y: event.clientY };
  decide();
}

document.addEventListener('pointermove', track, { capture: true, passive: true });
document.addEventListener('pointerdown', track, { capture: true, passive: true });
// Leaving the page, for a docked app or another window, is leaving the panel too.
document.documentElement.addEventListener('pointerleave', () => {
  pointer = null;
  decide();
});
document.addEventListener('mouseout', (event) => {
  if (!event.relatedTarget) {
    pointer = null;
    decide();
  }
});
window.addEventListener('resize', () => {
  // The panel moves with the window; its hole follows it rather than the picture taken before.
  dropVeil('sidebar');
  decide();
});

useStore.subscribe((state, previous) => {
  if (previous.sidebarPeek && !state.sidebarPeek) {
    // The app's picture stays under the panel until it has slid back.
    dropVeil('sidebar', gesture ? 0 : CLOSE_TIME);
  }
  if (previous.ui.compact && !state.ui.compact) {
    dropVeil('sidebar');
    clearOpen();
    clearClose();
  }
  if (previous.overlay && !state.overlay) {
    decide();
  }
});

// ------------------------------------------------------------------ moving and resizing

interface MoveGesture {
  kind: 'move';
  id: number;
  target: Element;
  source: 'panel' | 'sliver' | 'dot';
  startX: number;
  startY: number;
  x: number;
  y: number;
  dragging: boolean;
  snap: 'left' | 'right' | null;
}

interface SizeGesture {
  kind: 'size';
  id: number;
  target: Element;
  startX: number;
  startY: number;
  edgeX: -1 | 0 | 1;
  edgeY: -1 | 0 | 1;
  start: SlideOverPlace;
  startBox: Box;
}

let gesture: MoveGesture | SizeGesture | null = null;

function listen(target: Element, on: boolean): void {
  const method = on ? 'addEventListener' : 'removeEventListener';
  target[method]('pointermove', onGestureMove as EventListener);
  target[method]('pointerup', onGestureEnd as EventListener);
  target[method]('pointercancel', onGestureEnd as EventListener);
  target[method]('lostpointercapture', onGestureEnd as EventListener);
}

function capture(event: ReactPointerEvent<Element>): Element {
  const target = event.currentTarget;
  try {
    target.setPointerCapture(event.pointerId);
  } catch {
    // Without capture the drag still works while the pointer stays over Rout.
  }
  return target;
}

/** A press on the panel's top bar, its sliver or its dot: a click brings it out, a drag moves it. */
export function beginMove(event: ReactPointerEvent<Element>, source: MoveGesture['source']): void {
  if (event.button !== 0 || gesture || !useStore.getState().ui.compact) {
    return;
  }
  event.preventDefault();
  clearOpen();
  clearClose();
  const target = capture(event);
  gesture = {
    kind: 'move',
    id: event.pointerId,
    target,
    source,
    startX: event.clientX,
    startY: event.clientY,
    x: event.clientX,
    y: event.clientY,
    dragging: false,
    snap: null,
  };
  listen(target, true);
}

/** A press on one of the panel's far sides or corner. */
export function beginResize(event: ReactPointerEvent<Element>, edgeX: -1 | 0 | 1, edgeY: -1 | 0 | 1): void {
  const state = useStore.getState();
  if (event.button !== 0 || gesture || !state.ui.compact) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  clearOpen();
  clearClose();
  const place = placeOf(state);
  const target = capture(event);
  gesture = {
    kind: 'size',
    id: event.pointerId,
    target,
    startX: event.clientX,
    startY: event.clientY,
    edgeX,
    edgeY,
    start: place,
    startBox: panelBox(place, viewport()),
  };
  // The panel's hole follows it exactly while it changes size.
  dropVeil('sidebar');
  listen(target, true);
}

/** Where the dot under the pointer is drawn while dragging. */
let ghostAt: { x: number; y: number } | null = null;

export function positionGhost(): void {
  const ghost = document.querySelector<HTMLElement>('.slide-dot');
  const preview = document.querySelector<HTMLElement>('.slide-preview');
  const drag = gesture?.kind === 'move' && gesture.dragging ? gesture : null;
  if (ghost && ghostAt) {
    ghost.style.transform = `translate(${ghostAt.x - DOT / 2}px, ${ghostAt.y - DOT / 2}px)`;
  }
  if (preview) {
    if (drag?.snap) {
      const view = viewport();
      const box = panelBox({ ...placeOf(), dock: drag.snap, top: drag.y - 24 }, view);
      preview.style.left = `${drag.snap === 'left' ? EDGE_GAP : view.width - EDGE_GAP - SLIVER}px`;
      preview.style.top = `${box.top}px`;
      preview.style.height = `${box.height}px`;
    }
    preview.classList.toggle('shown', Boolean(drag?.snap));
  }
}

function onGestureMove(event: PointerEvent): void {
  if (!gesture || event.pointerId !== gesture.id) {
    return;
  }
  if (gesture.kind === 'move') {
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    if (!gesture.dragging) {
      if (Math.hypot(gesture.x - gesture.startX, gesture.y - gesture.startY) < DRAG_START) {
        return;
      }
      gesture.dragging = true;
      const state = useStore.getState();
      // The panel folds away and its dot follows the pointer.
      dropVeil('sidebar');
      state.setSidebarPeek(false);
      state.setSlideDragging(true);
    }
    const view = viewport();
    gesture.snap = gesture.x < SNAP ? 'left' : gesture.x > view.width - SNAP ? 'right' : null;
    ghostAt = { x: clamp(gesture.x, DOT / 2, view.width - DOT / 2), y: clamp(gesture.y, DOT / 2, view.height - DOT / 2) };
    positionGhost();
  } else {
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    const view = viewport();
    const size = panelSize(
      {
        ...gesture.start,
        width: gesture.edgeX ? gesture.startBox.width + dx * gesture.edgeX : gesture.startBox.width,
        height: gesture.edgeY ? gesture.startBox.height + dy * gesture.edgeY : gesture.startBox.height,
      },
      view,
    );
    livePlace = { ...gesture.start, width: Math.round(size.width), height: Math.round(size.height) };
    applyPanelStyle(livePlace);
  }
  repaintDocks(400);
  scheduleDockLayout();
}

function onGestureEnd(event: PointerEvent): void {
  const ended = gesture;
  if (!ended || event.pointerId !== ended.id) {
    return;
  }
  gesture = null;
  listen(ended.target, false);
  try {
    ended.target.releasePointerCapture(ended.id);
  } catch {
    // Already released.
  }
  const state = useStore.getState();
  if (ended.kind === 'size') {
    const place = livePlace;
    livePlace = null;
    if (place) {
      state.setSlideOver({ width: place.width, height: place.height });
    }
    decide();
    return;
  }
  if (!ended.dragging) {
    // A press without a drag: the sliver and the dot bring the panel out; the top bar does nothing.
    if (ended.source !== 'panel') {
      void openPanel();
    }
    return;
  }
  const view = viewport();
  if (ended.snap) {
    const top = clamp(Math.round(ended.y - 24), EDGE_GAP, view.height);
    state.setSlideOver({ dock: ended.snap, top: top - EDGE_GAP < 12 ? null : top });
  } else {
    const dot = dotCenter({ ...placeOf(state), x: ended.x, y: ended.y }, view);
    state.setSlideOver({ dock: 'float', x: Math.round(dot.x), y: Math.round(dot.y) });
  }
  ghostAt = null;
  state.setSlideDragging(false);
  armed = false;
  repaintDocks(500);
  scheduleDockLayout();
  decide();
}

export function isDraggingPanel(): boolean {
  return gesture?.kind === 'move' && gesture.dragging;
}
