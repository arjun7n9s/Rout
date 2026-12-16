// The place a docked window sits. The real window is laid over this box; the box itself only shows while the
// window is launching or after it went away.
import { useEffect, useRef } from 'react';
import { AppIcon } from '../icons';
import { registerSlot, unregisterSlot } from '../docks';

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
    </div>
  );
}
