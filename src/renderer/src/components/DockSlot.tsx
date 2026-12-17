// The place a docked window sits. The real window is laid over this box; the box itself only shows while the
// window is launching or after it went away.
import { useEffect, useRef } from 'react';
import { AppIcon, Ic } from '../icons';
import { registerSlot, unregisterSlot } from '../docks';
import { useStore } from '../store';

/** Dark glyphs on a light title bar, light ones on a dark one. */
function glyphColor(background: string | null): string | undefined {
  const rgb = background?.match(/\d+/g)?.map(Number);
  if (!rgb || rgb.length < 3) {
    return undefined;
  }
  const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return luminance > 150 ? '#1b1b1b' : '#f3f3f3';
}

interface DockSlotProps {
  dockId: string;
  state: 'pending' | 'live' | 'detached';
  name: string;
  icon: string;
  /** The app's id, for its real icon. */
  app?: string;
  onRelaunch?: () => void;
  onRemove?: () => void;
}

export function DockSlot({ dockId, state, name, icon, app, onRelaunch, onRemove }: DockSlotProps) {
  const ref = useRef<HTMLDivElement>(null);
  const caption = useStore((s) => (state === 'live' ? s.dockChrome[dockId] : undefined));

  useEffect(() => {
    const element = ref.current;
    if (!element || !dockId || state !== 'live') {
      return;
    }
    registerSlot(dockId, element);
    return () => unregisterSlot(dockId, element);
  }, [dockId, state]);

  return (
    <div className="dock-slot" ref={ref}>
      <div className="dock-slot-msg">
        <AppIcon icon={icon} app={app} className="dock-slot-icon" />
        {state === 'pending' ? (
          <>
            <b>Opening {name}…</b>
            <span>It will show up right here.</span>
          </>
        ) : state === 'detached' ? (
          <>
            <b>{name} isn't open anymore</b>
            <span>The window was closed while Rout was away.</span>
            <div className="row-actions">
              {onRelaunch ? (
                <button className="btn small primary" onClick={onRelaunch}>
                  Open again
                </button>
              ) : null}
              {onRemove ? (
                <button className="btn small" onClick={onRemove}>
                  Remove
                </button>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <b>{name}</b>
            <span>Docked here.</span>
          </>
        )}
      </div>
      {caption ? (
        // The app's own minimize / maximize / close buttons are cut out here; inside Rout only closing makes sense.
        <div className="dock-caption" style={{ width: caption.width, height: caption.height, background: caption.color ?? undefined, color: glyphColor(caption.color) }}>
          <button title={`Close ${name}`} onClick={() => useStore.getState().releaseDock(dockId, 'close')}>
            <Ic name="close" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
