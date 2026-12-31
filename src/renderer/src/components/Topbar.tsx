// Breadcrumbs, the live "running now" pill, the look button, the desktop-app tray and window controls.
import { AGENT, MODE, MODE_ICON } from '../catalog';
import { Brand, Ic, StopGlyph } from '../icons';
import { allWorking, anchorRect, folderById, paneList, splitFileKey, useStore } from '../store';
import { useMotion } from '../motion/store';
import { FilmName } from './motion/FilmName';

export function Topbar() {
  const ui = useStore((s) => s.ui);
  const chats = useStore((s) => s.chats);
  const apps = useStore((s) => s.apps);
  const overlay = useStore((s) => s.overlay);
  const maximized = useStore((s) => s.maximized);
  const appDocks = useStore((s) => s.ui.appDocks);
  const dockAvailable = useStore((s) => s.dockAvailable);
  const update = useStore((s) => s.update);
  const toolsOpen = useStore((s) => s.ui.tools.open);
  const film = useMotion((s) => s.film);
  const store = useStore.getState();
  const mode = MODE[ui.mode];

  const crumbs: Array<{ text: string; bold?: boolean }> = [];
  if (ui.mode === 'agents') {
    const folder = folderById({ ui }, ui.active);
    if (folder) {
      const panes = paneList({ ui, chats }, ui.active).length;
      crumbs.push({ text: folder.name, bold: true }, { text: `${panes} ${panes === 1 ? 'pane' : 'panes'}` });
    }
  } else if (ui.mode === 'ide') {
    const active = ui.ide.activeFile ? splitFileKey(ui.ide.activeFile) : null;
    const folder = folderById({ ui }, active?.folderId ?? ui.active);
    if (folder) {
      crumbs.push({ text: folder.name, bold: true });
    }
    if (active) {
      crumbs.push({ text: active.path });
    }
  } else if (ui.mode === 'browser') {
    const tab = ui.browser.tabs.find((item) => item.id === ui.browser.active);
    if (tab) {
      crumbs.push({ text: tab.title || tab.url, bold: true });
    }
  }

  const running = allWorking({ ui, chats });
  const first = running[0];
  const visibleApps = apps.filter((app) => ui.plugins.apps[app.id] !== false);
  // Apps docked in the side panel (not in an agent pane): a dot on its button says they're in there.
  const panelApps = appDocks.filter((dock) => !dock.pane).length;

  return (
    <header className="topbar" id="topbar">
      <div className="crumbs">
        <Ic name={MODE_ICON[ui.mode]} />
        {ui.mode === 'motion' && film ? (
          <button className="crumb-home" title="All films" onClick={() => useMotion.getState().leave()}>
            {mode.name}
          </button>
        ) : (
          <span>{mode.name}</span>
        )}
        {ui.mode === 'motion' && film ? <FilmName film={film} /> : null}
        {crumbs.map((crumb, index) => (
          <span key={index} className="crumb">
            <span>›</span>
            {crumb.bold ? <b>{crumb.text}</b> : <span>{crumb.text}</span>}
          </span>
        ))}
      </div>
      {first ? (
        <div className="live-pill glass" title={running.length > 1 ? `${running.length} agents running or waiting` : 'Running now'}>
          <span className={`st ${first.chat.status === 'needs' ? 'needs' : 'working'}`} />
          <button
            className="pill-text"
            onClick={() => {
              store.setMode('agents');
              store.openChat(first.folderId, first.agentId, first.chat.id);
            }}
          >
            {AGENT[first.agentId].name} · {first.chat.status === 'needs' ? 'needs you' : first.chat.title}
          </button>
          {running.length > 1 ? <span className="pill-more">+{running.length - 1}</span> : null}
          <button className="stop" title="Stop" onClick={() => store.cancelTurn(first.folderId, first.agentId, first.chat.id)}>
            <StopGlyph />
          </button>
        </div>
      ) : (
        <span className="grow" />
      )}
      <div className="top-actions">
        {update?.status === 'ready' ? (
          <button
            className="top-btn glass update-btn"
            title={`Rout ${update.next ?? ''} is downloaded · restart to install it`}
            onClick={() => void window.rout.updates.install()}
          >
            <Ic name="download" size={15} />
            Restart to update
          </button>
        ) : null}
        {/* One capsule: usage and look, the desktop-app tray, and the side panel. */}
        <div className="toolbar glass">
          <button
            className={`tool-btn ${overlay?.kind === 'usage' ? 'on' : ''}`}
            id="usage-btn"
            title="Usage & accounts (Ctrl+Shift+U)"
            onClick={() => (overlay?.kind === 'usage' ? store.closeOverlay() : store.openOverlay({ kind: 'usage' }))}
          >
            <Ic name="gauge" />
          </button>
          <button
            className={`tool-btn ${overlay?.kind === 'theme' ? 'on' : ''}`}
            id="theme-btn"
            title="Customize the look"
            onClick={(event) => (overlay?.kind === 'theme' ? store.closeOverlay() : store.openOverlay({ kind: 'theme', anchor: anchorRect(event.currentTarget) }))}
          >
            <Ic name="palette" />
          </button>
          {visibleApps.length || dockAvailable ? (
            <>
              <span className="tool-sep" />
              <div className="tray" title="Desktop apps">
                {visibleApps.map((app) => (
                  <button
                    key={app.id}
                    className={`tray-btn ${appDocks.some((dock) => dock.appKey === app.id) ? 'on' : ''}`}
                    title={dockAvailable ? `${app.name} · opens docked inside Rout` : `Open ${app.name}`}
                    onClick={() => void store.openApp(app.id)}
                  >
                    <Brand name={app.icon} app={app.id} className="" />
                  </button>
                ))}
                {dockAvailable ? (
                  <button className="tray-btn tray-add" title="Dock any open window into Rout" onClick={() => store.openOverlay({ kind: 'dock-picker' })}>
                    <Ic name="dock" size={17} />
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
          <span className="tool-sep" />
          <button
            className={`tool-btn panel-btn ${toolsOpen ? 'on' : ''} ${!toolsOpen && panelApps ? 'has-apps' : ''}`}
            id="tools-btn"
            title={
              toolsOpen
                ? 'Hide the side panel (Ctrl+Shift+B)'
                : `Side panel: library, plugins${panelApps ? ` and ${panelApps === 1 ? 'a docked app' : `${panelApps} docked apps`}` : ''} (Ctrl+Shift+B)`
            }
            aria-pressed={toolsOpen}
            onClick={store.toggleTools}
          >
            <Ic name="panelRight" />
          </button>
        </div>
        <div className="win">
          <button title="Minimize" onClick={() => window.rout.win.minimize()}>
            <Ic name="minus" />
          </button>
          <button title={maximized ? 'Restore' : 'Maximize'} onClick={() => window.rout.win.toggleMaximize()}>
            <Ic name={maximized ? 'restore' : 'max'} />
          </button>
          <button className="close" title="Close" onClick={() => window.rout.win.close()}>
            <Ic name="close" />
          </button>
        </div>
      </div>
    </header>
  );
}

