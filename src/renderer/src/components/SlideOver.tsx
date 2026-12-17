// What Slide Over panels (the compact sidebar and the shelf) have around them: their dot (where they float, and under
// the pointer while one is dragged), the glow on an edge it would tuck into, grips and resize handles, and the zones
// that keep the window's drag strip off them.
import { useLayoutEffect, type DragEvent } from 'react';
import { Ic, type IconName } from '../icons';
import { anyNeedsYou, useStore, type Store } from '../store';
import { beginMove, beginResize, DOT, dotCenter, growth, positionGhost, useDragActive, useViewport, zoneBox, type PanelKey } from '../slideover';

const out = (key: PanelKey, state: Store) => (key === 'sidebar' ? state.sidebarPeek : state.shelfPeek);
const dragging = (key: PanelKey, state: Store) => (key === 'sidebar' ? state.slideDragging : state.shelfDragging);

/**
 * Windows hands the top strip of Rout's window to window dragging, and the page never sees the pointer there. Where a
 * panel is (or its sliver, or its dot), that strip has to belong to the page, so it can be hovered and dragged by its
 * own top bar. Electron settles overlapping drag and no-drag areas in document order, so these stay the last thing in
 * the app, and they're positioned with left/top because transforms don't update those areas.
 */
export function SlideZones() {
  const compact = useStore((s) => s.ui.compact);
  const sidebarOut = useStore((s) => s.sidebarPeek);
  const sidebarPlace = useStore((s) => s.ui.slideOver);
  const shelfOn = useStore((s) => s.ui.settings.shelf !== false);
  const shelfOut = useStore((s) => s.shelfPeek);
  const shelfPlace = useStore((s) => s.ui.shelf.place);
  // The shelf's landing strip is wider while something is being dragged.
  useDragActive();
  const view = useViewport();
  const zones = [
    compact ? zoneBox('sidebar', sidebarPlace, view, sidebarOut) : null,
    shelfOn ? zoneBox('shelf', shelfPlace, view, shelfOut) : null,
  ];
  return (
    <>
      {zones.map((zone, index) =>
        zone ? <div key={index} className="slide-zone" style={{ left: zone.left, top: zone.top, width: zone.width, height: zone.height }} /> : null,
      )}
    </>
  );
}

function dotIcon(key: PanelKey, mode: string): IconName {
  if (key === 'shelf') {
    return 'shelf';
  }
  return mode === 'agents' ? 'botLg' : mode === 'ide' ? 'codeLg' : 'globeLg';
}

/** A floating panel's dot, and the dot that follows the pointer while a panel is dragged somewhere new. */
export function SlideDot({ panel, onDrop }: { panel: PanelKey; onDrop?: (event: DragEvent<HTMLElement>) => void }) {
  const active = useStore((s) => (panel === 'sidebar' ? s.ui.compact : s.ui.settings.shelf !== false));
  const isOut = useStore((s) => out(panel, s));
  const place = useStore((s) => (panel === 'sidebar' ? s.ui.slideOver : s.ui.shelf.place));
  const moving = useStore((s) => dragging(panel, s));
  const mode = useStore((s) => s.ui.mode);
  const needsYou = useStore((s) => panel === 'sidebar' && anyNeedsYou(s));
  const count = useStore((s) => (panel === 'shelf' ? s.ui.shelf.items.length : 0));
  const view = useViewport();

  useLayoutEffect(() => {
    const dot = document.querySelector<HTMLElement>(`.slide-dot[data-panel="${panel}"]`);
    if (!dot) {
      return;
    }
    if (moving) {
      positionGhost(panel);
    } else if (dot.style.transform) {
      // Back from a drag: settle where it was dropped without sliding there from the ghost's position.
      dot.style.transition = 'none';
      dot.style.transform = '';
      void dot.offsetWidth;
      dot.style.transition = '';
    }
  }, [moving, panel]);

  if (!active || (place.dock !== 'float' && !moving)) {
    return null;
  }
  const center = dotCenter(place, view);
  const shown = moving || !isOut;
  const label = panel === 'shelf' ? 'Show the shelf' : 'Show the sidebar';
  return (
    <>
      <button
        className={`slide-dot ${shown ? 'shown' : ''} ${moving ? 'dragging' : ''}`}
        data-panel={panel}
        style={moving ? { left: 0, top: 0 } : { left: center.x - DOT / 2, top: center.y - DOT / 2 }}
        aria-label={label}
        title={`${panel === 'shelf' ? 'Shelf' : 'Sidebar'} · drag it anywhere, or onto an edge`}
        onPointerDown={(event) => beginMove(panel, event, 'dot')}
        onDragOver={onDrop ? (event) => event.preventDefault() : undefined}
        onDrop={onDrop}
      >
        <Ic name={dotIcon(panel, mode)} />
        {needsYou ? <span className="mode-dot" /> : null}
        {count ? <span className="dot-count">{count > 99 ? '99+' : count}</span> : null}
      </button>
      {moving ? <div className="slide-preview" data-panel={panel} /> : null}
    </>
  );
}

/** The grip at the top of a panel: drag to move it, double-click to put it back. */
export function SlideGrip({ panel, onReset }: { panel: PanelKey; onReset: () => void }) {
  return (
    <div
      className="slide-grip"
      title={`Drag to move the ${panel === 'shelf' ? 'shelf' : 'sidebar'} · double-click to put it back`}
      onPointerDown={(event) => beginMove(panel, event, 'panel')}
      onDoubleClick={onReset}
    />
  );
}

/** The sides of a panel that resize it: the ones away from where it's anchored. */
export function SlideHandles({ panel }: { panel: PanelKey }) {
  const place = useStore((s) => (panel === 'sidebar' ? s.ui.slideOver : s.ui.shelf.place));
  const view = useViewport();
  const grows = growth(place, view);
  const x = grows.right ? 1 : -1;
  const y = grows.down ? 1 : -1;
  const side = grows.right ? 'right' : 'left';
  const cap = grows.down ? 'bottom' : 'top';
  return (
    <>
      <div className={`slide-resize side ${side}`} onPointerDown={(event) => beginResize(panel, event, x, 0)} />
      <div className={`slide-resize cap ${cap}`} onPointerDown={(event) => beginResize(panel, event, 0, y)} />
      <div className={`slide-resize corner ${cap} ${side}`} onPointerDown={(event) => beginResize(panel, event, x, y)} />
    </>
  );
}
