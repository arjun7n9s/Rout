// Slide Over panels: the compact sidebar and the shelf. Each rests on the left or right edge as a frosted sliver, or
// anywhere in the window as a dot, and comes out while the pointer is on it. Its top bar (or grip, sliver or dot) moves
// it: dropped near an edge it tucks in there, anywhere else it stays as a dot. Its far side and bottom resize it, and
// Reset puts it back where it started. Everything here is in CSS pixels.
//
// Whether a panel is out is decided from where the pointer is, not from which element is under it: the gap between
// the panel and the window's edge counts as the panel, and so does a little room around it. Drags count too, so
// dragging something over a sliver or dot brings its panel out to drop onto.
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { dropVeil, liftVeil, repaintDocks, scheduleDockLayout } from './docks';
import { DIALOG_KINDS, useStore, type SlideOverPlace, type Store } from './store';

export const EDGE_GAP = 8;
/** On the right edge a panel stays below the top bar, clear of the window's own buttons. */
const RIGHT_TOP = 56;
export const SLIVER = 6;
export const DOT = 46;
export const PANEL_RADIUS = 18;
/** How much of a stashed shelf shows while something is being dragged, so it's easy to drop onto. */
export const LANDING = 30;
/** How close to an edge a drop tucks the panel into it. */
const SNAP = 72;
/** How far past a panel the pointer may stray before it goes back. */
const SLOP = 12;
/** How long the pointer rests on a sliver or dot before its panel comes out, so passing over doesn't open it. */
const DWELL = 110;
/** How long a panel waits after the pointer leaves before it goes back. */
const LINGER = 240;
/** How far a press has to move to be a drag rather than a click. */
const DRAG_START = 5;
/** How long the slide back takes, a little rounded up (see the CSS). */
const CLOSE_TIME = 420;

export type PanelKey = 'sidebar' | 'shelf';
export const PANELS: PanelKey[] = ['sidebar', 'shelf'];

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

interface PanelSpec {
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  /** Its height until someone resizes it, for a window this tall. */
  defaultHeight: (view: View) => number;
  minHeight: number;
  /** Whether it's there at all. */
  active: (state: Store) => boolean;
  place: (state: Store) => SlideOverPlace;
  setPlace: (state: Store, place: Partial<SlideOverPlace>) => void;
  out: (state: Store) => boolean;
  setOut: (state: Store, out: boolean) => void;
  setDragging: (state: Store, dragging: boolean) => void;
}

const SPECS: Record<PanelKey, PanelSpec> = {
  sidebar: {
    defaultWidth: 292,
    minWidth: 240,
    maxWidth: 560,
    defaultHeight: (view) => Math.round(view.height * 0.75) - EDGE_GAP,
    minHeight: 280,
    active: (state) => state.ui.compact,
    place: (state) => state.ui.slideOver,
    setPlace: (state, place) => state.setSlideOver(place),
    out: (state) => state.sidebarPeek,
    setOut: (state, out) => state.setSidebarPeek(out),
    setDragging: (state, dragging) => state.setSlideDragging(dragging),
  },
  shelf: {
    defaultWidth: 252,
    minWidth: 200,
    maxWidth: 480,
    defaultHeight: (view) => Math.round(view.height * 0.5),
    minHeight: 220,
    active: (state) => state.ui.settings.shelf !== false,
    place: (state) => state.ui.shelf.place,
    setPlace: (state, place) => state.setShelfPlace(place),
    out: (state) => state.shelfPeek,
    setOut: (state, out) => state.setShelfPeek(out),
    setDragging: (state, dragging) => state.setShelfDragging(dragging),
  },
};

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

export function panelSize(key: PanelKey, place: SlideOverPlace, view: View): { width: number; height: number } {
  const spec = SPECS[key];
  const width = clamp(place.width ?? spec.defaultWidth, spec.minWidth, Math.min(spec.maxWidth, view.width - 2 * EDGE_GAP));
  const most = view.height - 2 * EDGE_GAP;
  const height = clamp(place.height ?? spec.defaultHeight(view), Math.min(spec.minHeight, most), most);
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

/** Where a panel is when it's out. */
export function panelBox(key: PanelKey, place: SlideOverPlace, view: View): Box {
  const { width, height } = panelSize(key, place, view);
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

/** Where the pointer keeps a panel out (when it's out) or brings it out (its sliver or dot, when it isn't). */
export function zoneBox(key: PanelKey, place: SlideOverPlace, view: View, open: boolean, landing = key === 'shelf' && dragActive): Box {
  const panel = panelBox(key, place, view);
  if (open) {
    const left = place.dock === 'left' ? 0 : Math.max(0, panel.left - SLOP);
    const right = place.dock === 'right' ? view.width : Math.min(view.width, panel.left + panel.width + SLOP);
    const top = Math.max(0, panel.top - SLOP);
    const bottom = Math.min(view.height, panel.top + panel.height + SLOP);
    return { left, top, width: right - left, height: bottom - top };
  }
  if (place.dock === 'float') {
    const dot = dotCenter(place, view);
    const reach = DOT / 2 + (landing ? 14 : 4);
    return { left: dot.x - reach, top: dot.y - reach, width: reach * 2, height: reach * 2 };
  }
  // From the window's edge to just past the sliver, all along the panel.
  const reach = EDGE_GAP + (landing ? LANDING : SLIVER) + 6;
  return { left: place.dock === 'left' ? 0 : view.width - reach, top: panel.top, width: reach, height: panel.height };
}

/** A panel's position as CSS variables (read by the .slide-panel rules). */
export function panelStyle(key: PanelKey, place: SlideOverPlace, view: View): Record<string, string> {
  const box = panelBox(key, place, view);
  const dot = dotCenter(place, view);
  const away = (shown: number) => (place.dock === 'left' ? -(box.width - shown) : place.dock === 'right' ? box.width - shown : 0);
  return {
    '--so-left': `${box.left}px`,
    '--so-top': `${box.top}px`,
    '--so-width': `${box.width}px`,
    '--so-height': `${box.height}px`,
    '--so-shift': `${away(SLIVER)}px`,
    '--so-landing': `${away(LANDING)}px`,
    '--so-origin': `${dot.x - box.left}px ${dot.y - box.top}px`,
  };
}

function panelElement(key: PanelKey): HTMLElement | null {
  return document.getElementById(key);
}

function applyPanelStyle(key: PanelKey, place: SlideOverPlace): void {
  const element = panelElement(key);
  if (element) {
    for (const [name, value] of Object.entries(panelStyle(key, place, viewport()))) {
      element.style.setProperty(name, value);
    }
  }
}

// ------------------------------------------------------------------ out and back

interface Runtime {
  /** A resize in progress is ahead of the store until it ends. */
  livePlace: SlideOverPlace | null;
  openTimer: ReturnType<typeof setTimeout> | null;
  closeTimer: ReturnType<typeof setTimeout> | null;
  /** After a drop the panel doesn't spring out under the pointer; it waits for the pointer to leave first. */
  armed: boolean;
  opening: boolean;
}

const runtime: Record<PanelKey, Runtime> = {
  sidebar: { livePlace: null, openTimer: null, closeTimer: null, armed: true, opening: false },
  shelf: { livePlace: null, openTimer: null, closeTimer: null, armed: true, opening: false },
};

export function placeOf(key: PanelKey, state = useStore.getState()): SlideOverPlace {
  return runtime[key].livePlace ?? SPECS[key].place(state);
}

export function isPanelActive(key: PanelKey, state = useStore.getState()): boolean {
  return SPECS[key].active(state);
}

export function isPanelOut(key: PanelKey, state = useStore.getState()): boolean {
  return SPECS[key].out(state);
}

let pointer: { x: number; y: number } | null = null;
/** Something is being dragged over Rout (a file from Explorer, an image off a page, an item off the shelf). */
let dragActive = false;
/** Panels that something is being dragged over right now: they stay out, so it can be dropped. */
const dragHolds = new Set<PanelKey>();

function clearOpen(key: PanelKey): void {
  const state = runtime[key];
  if (state.openTimer) {
    clearTimeout(state.openTimer);
    state.openTimer = null;
  }
}

function clearClose(key: PanelKey): void {
  const state = runtime[key];
  if (state.closeTimer) {
    clearTimeout(state.closeTimer);
    state.closeTimer = null;
  }
}

function pointerIn(box: Box): boolean {
  return (
    pointer !== null && pointer.x >= box.left && pointer.x < box.left + box.width && pointer.y >= box.top && pointer.y < box.top + box.height
  );
}

/** Whether the pointer is on a panel, its sliver or its dot (with the room around it that counts). */
export function pointerOnPanel(key: PanelKey): boolean {
  const state = useStore.getState();
  return isPanelActive(key, state) && pointerIn(zoneBox(key, placeOf(key, state), viewport(), isPanelOut(key, state)));
}

function keepOut(key: PanelKey): boolean {
  const state = useStore.getState();
  if (pointerOnPanel(key) || gesture?.key === key || dragHolds.has(key)) {
    return true;
  }
  // A menu opened from a panel keeps it out until the menu closes.
  if (state.overlay && !DIALOG_KINDS.has(state.overlay.kind)) {
    return true;
  }
  // So does typing in it, unless the keyboard went to a docked app.
  const element = panelElement(key);
  const active = document.activeElement;
  return document.hasFocus() && Boolean(element?.contains(active)) && Boolean(active?.matches('input, textarea'));
}

function decidePanel(key: PanelKey): void {
  const state = useStore.getState();
  const panel = runtime[key];
  if (!isPanelActive(key, state) || gesture) {
    clearOpen(key);
    clearClose(key);
    document.documentElement.classList.remove(`${key}-near`);
    return;
  }
  const inside = pointerOnPanel(key);
  if (!inside) {
    panel.armed = true;
  }
  const out = isPanelOut(key, state);
  document.documentElement.classList.toggle(`${key}-near`, inside && !out);
  if (out) {
    clearOpen(key);
    if (inside) {
      clearClose(key);
    } else if (!panel.closeTimer) {
      panel.closeTimer = setTimeout(() => {
        panel.closeTimer = null;
        if (!keepOut(key)) {
          closePanel(key);
        }
      }, LINGER);
    }
    return;
  }
  clearClose(key);
  if (inside && panel.armed) {
    if (!panel.openTimer && !panel.opening) {
      panel.openTimer = setTimeout(() => {
        panel.openTimer = null;
        if (pointerOnPanel(key)) {
          void openPanel(key);
        }
      }, DWELL);
    }
  } else {
    clearOpen(key);
  }
}

/** Looks at where the pointer is and brings panels out or sends them back, after the usual pause. */
export function decide(): void {
  for (const key of PANELS) {
    decidePanel(key);
  }
}

/** Brings a panel out. Over a docked app it first lays a picture of the app under where the panel goes. */
export async function openPanel(key: PanelKey): Promise<void> {
  const state = useStore.getState();
  const panel = runtime[key];
  if (!isPanelActive(key, state) || isPanelOut(key, state) || panel.opening || gesture) {
    return;
  }
  clearOpen(key);
  clearClose(key);
  panel.opening = true;
  try {
    await liftVeil(key, panelBox(key, placeOf(key, state), viewport()), PANEL_RADIUS);
  } finally {
    panel.opening = false;
  }
  const now = useStore.getState();
  if (!isPanelActive(key, now) || gesture) {
    dropVeil(key);
    return;
  }
  SPECS[key].setOut(now, true);
  decide();
}

export function closePanel(key: PanelKey): void {
  clearOpen(key);
  clearClose(key);
  SPECS[key].setOut(useStore.getState(), false);
}

/** Sends a panel back at once, no slide (for when something is lifted off it and carried away). */
export function tuckPanel(key: PanelKey): void {
  const element = panelElement(key);
  element?.classList.add('instant');
  dropVeil(key);
  closePanel(key);
  requestAnimationFrame(() => requestAnimationFrame(() => element?.classList.remove('instant')));
}

function track(event: PointerEvent | MouseEvent | DragEvent): void {
  pointer = { x: event.clientX, y: event.clientY };
  decide();
}

function leftPage(): void {
  pointer = null;
  decide();
}

document.addEventListener('pointermove', track, { capture: true, passive: true });
document.addEventListener('pointerdown', track, { capture: true, passive: true });
// Leaving the page, for a docked app or another window, is leaving the panels too.
document.documentElement.addEventListener('pointerleave', leftPage);
document.addEventListener('mouseout', (event) => {
  if (!event.relatedTarget) {
    leftPage();
  }
});

// Drags: pointer events stop while something is dragged, drag events carry on.
const dragListeners = new Set<() => void>();

/** Re-renders when something starts or stops being dragged over Rout. */
export function useDragActive(): boolean {
  return useSyncExternalStore(
    (listener) => {
      dragListeners.add(listener);
      return () => dragListeners.delete(listener);
    },
    () => dragActive,
  );
}

function setDragActive(active: boolean): void {
  if (dragActive !== active) {
    dragActive = active;
    document.documentElement.classList.toggle('drag-active', active);
    dragListeners.forEach((listener) => listener());
    scheduleDockLayout();
  }
  if (!active) {
    dragHolds.clear();
  }
}

document.addEventListener(
  'dragenter',
  (event) => {
    setDragActive(true);
    track(event);
  },
  true,
);
document.addEventListener('dragover', track, true);
document.addEventListener(
  'dragleave',
  (event) => {
    if (!event.relatedTarget) {
      setDragActive(false);
      leftPage();
    }
  },
  true,
);
document.addEventListener('drop', () => setDragActive(false), true);
document.addEventListener('dragend', () => setDragActive(false), true);

/** While something is dragged over a panel it stays out (until the drag leaves it, or ends). */
export function holdForDrag(key: PanelKey, holding: boolean): void {
  if (holding) {
    dragHolds.add(key);
    if (!isPanelOut(key)) {
      void openPanel(key);
    }
  } else {
    dragHolds.delete(key);
  }
}

window.addEventListener('resize', () => {
  // Panels move with the window; their holes follow them rather than pictures taken before.
  for (const key of PANELS) {
    dropVeil(key);
  }
  decide();
});

useStore.subscribe((state, previous) => {
  for (const key of PANELS) {
    const spec = SPECS[key];
    if (spec.place(previous) !== spec.place(state)) {
      // Put back or resized: a picture of where it was is no use, and nor is one on its way.
      dropVeil(key);
    }
    if (spec.out(previous) && !spec.out(state)) {
      // The app's picture stays under the panel until it has slid back.
      dropVeil(key, gesture ? 0 : CLOSE_TIME);
    }
    if (spec.active(previous) && !spec.active(state)) {
      dropVeil(key);
      clearOpen(key);
      clearClose(key);
    }
  }
  if (previous.overlay && !state.overlay) {
    decide();
  }
});

// ------------------------------------------------------------------ moving and resizing

interface MoveGesture {
  kind: 'move';
  key: PanelKey;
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
  key: PanelKey;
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

/** A press on a panel's top bar, grip, sliver or dot: a click brings it out, a drag moves it. */
export function beginMove(key: PanelKey, event: ReactPointerEvent<Element>, source: MoveGesture['source']): void {
  if (event.button !== 0 || gesture || !isPanelActive(key)) {
    return;
  }
  event.preventDefault();
  clearOpen(key);
  clearClose(key);
  const target = capture(event);
  gesture = {
    kind: 'move',
    key,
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

/** A press on one of a panel's far sides or corner. */
export function beginResize(key: PanelKey, event: ReactPointerEvent<Element>, edgeX: -1 | 0 | 1, edgeY: -1 | 0 | 1): void {
  const state = useStore.getState();
  if (event.button !== 0 || gesture || !isPanelActive(key, state)) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  clearOpen(key);
  clearClose(key);
  const place = placeOf(key, state);
  const target = capture(event);
  gesture = {
    kind: 'size',
    key,
    id: event.pointerId,
    target,
    startX: event.clientX,
    startY: event.clientY,
    edgeX,
    edgeY,
    start: place,
    startBox: panelBox(key, place, viewport()),
  };
  // The panel's hole follows it exactly while it changes size.
  dropVeil(key);
  listen(target, true);
}

/** Where the dot under the pointer is drawn while a panel is dragged. */
let ghostAt: { x: number; y: number } | null = null;

export function positionGhost(key: PanelKey): void {
  const ghost = document.querySelector<HTMLElement>(`.slide-dot[data-panel="${key}"]`);
  const preview = document.querySelector<HTMLElement>(`.slide-preview[data-panel="${key}"]`);
  const drag = gesture?.kind === 'move' && gesture.key === key && gesture.dragging ? gesture : null;
  if (ghost && ghostAt && drag) {
    ghost.style.transform = `translate(${ghostAt.x - DOT / 2}px, ${ghostAt.y - DOT / 2}px)`;
  }
  if (preview) {
    if (drag?.snap) {
      const view = viewport();
      const box = panelBox(key, { ...placeOf(key), dock: drag.snap, top: drag.y - 24 }, view);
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
  const key = gesture.key;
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
      dropVeil(key);
      SPECS[key].setOut(state, false);
      SPECS[key].setDragging(state, true);
    }
    const view = viewport();
    gesture.snap = gesture.x < SNAP ? 'left' : gesture.x > view.width - SNAP ? 'right' : null;
    ghostAt = { x: clamp(gesture.x, DOT / 2, view.width - DOT / 2), y: clamp(gesture.y, DOT / 2, view.height - DOT / 2) };
    positionGhost(key);
  } else {
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    const size = panelSize(
      key,
      {
        ...gesture.start,
        width: gesture.edgeX ? gesture.startBox.width + dx * gesture.edgeX : gesture.startBox.width,
        height: gesture.edgeY ? gesture.startBox.height + dy * gesture.edgeY : gesture.startBox.height,
      },
      viewport(),
    );
    runtime[key].livePlace = { ...gesture.start, width: Math.round(size.width), height: Math.round(size.height) };
    applyPanelStyle(key, runtime[key].livePlace!);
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
  const key = ended.key;
  const spec = SPECS[key];
  const state = useStore.getState();
  if (ended.kind === 'size') {
    const place = runtime[key].livePlace;
    runtime[key].livePlace = null;
    if (place) {
      spec.setPlace(state, { width: place.width, height: place.height });
    }
    decide();
    return;
  }
  if (!ended.dragging) {
    // A press without a drag: the sliver and the dot bring the panel out; the top bar does nothing.
    if (ended.source !== 'panel') {
      void openPanel(key);
    }
    return;
  }
  const view = viewport();
  if (ended.snap) {
    const top = clamp(Math.round(ended.y - 24), EDGE_GAP, view.height);
    spec.setPlace(state, { dock: ended.snap, top: top - EDGE_GAP < 12 ? null : top });
  } else {
    const dot = dotCenter({ ...placeOf(key, state), x: ended.x, y: ended.y }, view);
    spec.setPlace(state, { dock: 'float', x: Math.round(dot.x), y: Math.round(dot.y) });
  }
  ghostAt = null;
  spec.setDragging(state, false);
  runtime[key].armed = false;
  repaintDocks(500);
  scheduleDockLayout();
  decide();
}

export function isDraggingPanel(): boolean {
  return gesture?.kind === 'move' && gesture.dragging;
}
