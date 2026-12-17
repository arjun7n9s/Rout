// The compact sidebar's extras: its dot (where it floats, and under the pointer while it's dragged), the glow on an
// edge it would tuck into, its grip and resize handles, and the zone that keeps the window's drag strip off it.
import { useLayoutEffect } from 'react';
import { Ic } from '../icons';
import { anyNeedsYou, useStore } from '../store';
import { beginMove, beginResize, DOT, dotCenter, growth, positionGhost, useViewport, zoneBox } from '../slideover';

/**
 * Windows hands the top strip of Rout's window to window dragging, and the page never sees the pointer there. Where
 * the compact sidebar is (or its sliver, or its dot), that strip has to belong to the page, so it can be hovered and
 * dragged by its own top bar. Electron settles overlapping drag and no-drag areas in document order, so this stays
 * the last thing in the app, and it's positioned with left/top because transforms don't update those areas.
 */
export function SlideZone() {
  const compact = useStore((s) => s.ui.compact);
  const peek = useStore((s) => s.sidebarPeek);
  const place = useStore((s) => s.ui.slideOver);
  const view = useViewport();
  if (!compact) {
    return null;
  }
  const zone = zoneBox(place, view, peek);
  return <div className="slide-zone" style={{ left: zone.left, top: zone.top, width: zone.width, height: zone.height }} />;
}

/** The floating dot, and the dot that follows the pointer while the sidebar is dragged somewhere new. */
export function SlideDot() {
  const compact = useStore((s) => s.ui.compact);
  const peek = useStore((s) => s.sidebarPeek);
  const place = useStore((s) => s.ui.slideOver);
  const dragging = useStore((s) => s.slideDragging);
  const mode = useStore((s) => s.ui.mode);
  const needsYou = useStore((s) => anyNeedsYou(s));
  const view = useViewport();

  useLayoutEffect(() => {
    const dot = document.querySelector<HTMLElement>('.slide-dot');
    if (!dot) {
      return;
    }
    if (dragging) {
      positionGhost();
    } else if (dot.style.transform) {
      // Back from a drag: settle where it was dropped without sliding there from the ghost's position.
      dot.style.transition = 'none';
      dot.style.transform = '';
      void dot.offsetWidth;
      dot.style.transition = '';
    }
  }, [dragging]);

  if (!compact || (place.dock !== 'float' && !dragging)) {
    return null;
  }
  const center = dotCenter(place, view);
  const shown = dragging || !peek;
  return (
    <>
      <button
        className={`slide-dot ${shown ? 'shown' : ''} ${dragging ? 'dragging' : ''}`}
        style={dragging ? { left: 0, top: 0 } : { left: center.x - DOT / 2, top: center.y - DOT / 2 }}
        aria-label="Show the sidebar"
        title="Sidebar · drag it anywhere, or onto an edge"
        onPointerDown={(event) => beginMove(event, 'dot')}
      >
        <Ic name={mode === 'agents' ? 'botLg' : mode === 'ide' ? 'codeLg' : 'globeLg'} />
        {needsYou ? <span className="mode-dot" /> : null}
      </button>
      {dragging ? <div className="slide-preview" /> : null}
    </>
  );
}

/** The grip at the top of the compact sidebar: drag to move it, double-click to put it back. */
export function SlideGrip() {
  const store = useStore.getState();
  return (
    <div
      className="slide-grip"
      title="Drag to move the sidebar · double-click to put it back"
      onPointerDown={(event) => beginMove(event, 'panel')}
      onDoubleClick={() => store.resetSlideOver()}
    />
  );
}

/** The sides of the compact sidebar that resize it: the ones away from where it's anchored. */
export function SlideHandles() {
  const place = useStore((s) => s.ui.slideOver);
  const view = useViewport();
  const grows = growth(place, view);
  const x = grows.right ? 1 : -1;
  const y = grows.down ? 1 : -1;
  const side = grows.right ? 'right' : 'left';
  const cap = grows.down ? 'bottom' : 'top';
  return (
    <>
      <div className={`slide-resize side ${side}`} onPointerDown={(event) => beginResize(event, x, 0)} />
      <div className={`slide-resize cap ${cap}`} onPointerDown={(event) => beginResize(event, 0, y)} />
      <div className={`slide-resize corner ${cap} ${side}`} onPointerDown={(event) => beginResize(event, x, y)} />
    </>
  );
}
