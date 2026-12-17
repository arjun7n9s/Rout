import { useEffect, type CSSProperties } from 'react';
import { useStore } from '../store';
import { WALLPAPERS } from '../catalog';
import { Sprite } from '../icons';
import wordmark from '../assets/rout-wordmark.png';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { Workspace } from './Workspace';
import { ChatDrawer } from './ChatDrawer';
import { Overlays, Toast } from './Overlays';
import { SlideDot, SlideZones } from './SlideOver';
import { Shelf } from './Shelf';

function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const state = useStore.getState();
      const ctrl = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (event.key === 'Escape') {
        if (state.overlay || state.omniOpen) {
          state.closeOverlay();
          state.setOmni(state.omni, false);
          (document.activeElement as HTMLElement | null)?.blur?.();
        }
        return;
      }
      if (event.altKey && !ctrl && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        event.preventDefault();
        if (event.key === 'ArrowLeft') {
          state.navBack();
        } else {
          state.navForward();
        }
        return;
      }
      if (event.key === 'F5') {
        event.preventDefault();
        state.reload();
        return;
      }
      if (!ctrl || event.altKey) {
        return;
      }
      const focusSearch = () => {
        const input = document.getElementById('omni') as HTMLInputElement | null;
        input?.focus();
        input?.select();
      };
      if (key === 'k' || (key === 'l' && state.ui.mode === 'browser')) {
        event.preventDefault();
        focusSearch();
      } else if (key === '1' || key === '2' || key === '3') {
        event.preventDefault();
        state.setMode(key === '1' ? 'agents' : key === '2' ? 'ide' : 'browser');
      } else if (key === 'o') {
        event.preventDefault();
        void state.addFolder();
      } else if (key === 'n' && !event.shiftKey) {
        event.preventDefault();
        const anchor = document.getElementById('new-btn');
        const folderId = state.ui.active ?? state.ui.folderList[0];
        if (!folderId) {
          state.showToast('Add a folder first (Ctrl+O), then open agents in it');
          return;
        }
        const rect = anchor?.getBoundingClientRect();
        state.openOverlay({
          kind: 'picker',
          folderId,
          anchor: rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : { left: 300, top: 160, right: 300, bottom: 160 },
        });
      } else if (key === 't') {
        event.preventDefault();
        state.newTab();
        setTimeout(focusSearch, 50);
      } else if (key === 'w') {
        if (state.ui.mode === 'browser' && state.ui.browser.active) {
          event.preventDefault();
          state.closeTab(state.ui.browser.active);
        } else if (state.ui.mode === 'ide' && state.ui.ide.activeFile) {
          event.preventDefault();
          state.closeFile(state.ui.ide.activeFile);
        }
      } else if (key === 'u' && event.shiftKey) {
        event.preventDefault();
        if (state.overlay?.kind === 'usage') {
          state.closeOverlay();
        } else {
          state.openOverlay({ kind: 'usage' });
        }
      } else if (key === 'j') {
        event.preventDefault();
        state.toggleDrawer();
      } else if (key === 'b') {
        event.preventDefault();
        if (event.shiftKey) {
          state.toggleTools();
        } else {
          state.toggleCompact();
        }
      } else if (key === 'r') {
        event.preventDefault();
        state.reload();
      } else if (key === ',') {
        event.preventDefault();
        if (state.overlay?.kind === 'settings') {
          state.closeOverlay();
        } else {
          state.openOverlay({ kind: 'settings' });
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}

/** A file dropped where nothing takes it would make Chromium open it in place of Rout: such drops do nothing. */
function useDropGuard() {
  useEffect(() => {
    const hasFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes('Files'));
    const onOver = (event: DragEvent) => {
      if (!event.defaultPrevented && hasFiles(event)) {
        event.preventDefault();
        event.dataTransfer!.dropEffect = 'none';
      }
    };
    const onDrop = (event: DragEvent) => {
      if (!event.defaultPrevented && hasFiles(event)) {
        event.preventDefault();
      }
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
}

function useBridges() {
  useEffect(() => {
    const state = useStore.getState();
    void state.init();
    const offAgent = window.rout.agents.onEvent((event) => useStore.getState().handleAgentEvent(event));
    const offAiml = window.rout.aiml.onEvent((event) => useStore.getState().handleAimlEvent(event));
    const offMax = window.rout.win.onMaximized((value) => useStore.getState().setMaximized(value));
    const offOpen = window.rout.browser.onOpenUrl((url) => useStore.getState().newTab(url));
    const offDock = window.rout.dock.onEvent((event) => useStore.getState().handleDockEvent(event));
    const offUpdate = window.rout.updates.onState((update) => useStore.getState().setUpdate(update));
    const offBlocked = window.rout.browser.onBlocked(({ webContentsId, count }) => {
      const current = useStore.getState();
      for (const [tabId, tabState] of Object.entries(current.tabState)) {
        if (tabState.webContentsId === webContentsId) {
          current.setTabState(tabId, { blocked: count });
        }
      }
    });
    const onUnload = () => useStore.getState().flushAll();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      offAgent();
      offAiml();
      offMax();
      offOpen();
      offDock();
      offUpdate();
      offBlocked();
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);
}

export function App() {
  useBridges();
  useGlobalShortcuts();
  useDropGuard();
  const ready = useStore((s) => s.ready);
  const theme = useStore((s) => s.ui.theme);
  const compact = useStore((s) => s.ui.compact);
  const peek = useStore((s) => s.sidebarPeek);
  const slideDragging = useStore((s) => s.slideDragging);
  const customWallpaper = useStore((s) => s.customWallpaper);

  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--tint', theme.tint);
    root.setProperty('--glass', String(theme.glass));
    root.setProperty('--blur', `${theme.blur}px`);
    root.setProperty('--edge', theme.edge);
    root.setProperty('--accent', theme.accent);
    root.setProperty('--text', theme.text);
    root.setProperty('--dim', String(theme.dim));
  }, [theme]);

  const wallpaper =
    theme.wallpaper === 'custom' && customWallpaper ? `url("${customWallpaper}")` : (WALLPAPERS[theme.wallpaper] ?? WALLPAPERS.katana).css;
  const wallpaperStyle: CSSProperties = { backgroundImage: wallpaper };

  return (
    <>
      <Sprite />
      <div className="wallpaper" style={wallpaperStyle} />
      {ready ? (
        <div
          className={`app ${compact ? 'compact' : ''} ${compact && peek ? 'peek' : ''} ${compact && slideDragging ? 'slide-dragging' : ''}`}
          onDragEnd={() => useStore.getState().setDrag(null)}
        >
          <Sidebar />
          <main className="main">
            <Topbar />
            <Workspace />
          </main>
          <ChatDrawer />
          <Overlays />
          <Toast />
          <Shelf />
          <div className="veil-layer" id="veil-layer" />
          <SlideDot panel="sidebar" />
          {/* Last on purpose: see SlideZones. */}
          <SlideZones />
        </div>
      ) : (
        <div className="boot">
          <img className="boot-mark" src={wordmark} alt="Rout" />
        </div>
      )}
    </>
  );
}
