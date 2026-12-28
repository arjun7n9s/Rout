// Browser mode: Rout's own tabs (<webview>, one shared session with Shields) and real Chrome, Brave or Edge
// windows docked in as tabs, with your own profiles, extensions and DRM.
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { WebviewTag } from 'electron';
import { SEARCH_ENGINES, hostOf } from '../catalog';
import { Brand, Favicon, Ic } from '../icons';
import { BROWSER_NAMES, useStore, type BrowserApp, type BrowserEngine, type BrowserTab } from '../store';
import { webviews } from '../webviews';
import { DockSlot } from './DockSlot';

export const WEB_PARTITION = 'persist:rout';
// React's types say boolean, but React only writes string values for this attribute.
const POPUPS = 'true' as unknown as boolean;
const ENGINES: BrowserEngine[] = ['rout', 'chrome', 'brave', 'edge'];
const ENGINE_NAMES: Record<BrowserEngine, string> = { rout: 'Rout', ...BROWSER_NAMES };

/** Wires a <webview> to the store: title, address, favicon, loading state and history buttons. */
export function useWebviewEvents(id: string, ref: RefObject<HTMLElement | null>, onTab = true) {
  useEffect(() => {
    const view = ref.current as unknown as WebviewTag | null;
    if (!view) {
      return;
    }
    webviews.set(id, view);
    const store = () => useStore.getState();
    const history = () => {
      try {
        store().setTabState(id, { canBack: view.canGoBack(), canForward: view.canGoForward() });
      } catch {
        // not attached yet
      }
    };
    const onTitle = (event: Event) => {
      if (onTab) {
        store().updateTab(id, { title: (event as Event & { title: string }).title });
      }
    };
    const onNavigate = (event: Event) => {
      const detail = event as Event & { url: string; isMainFrame?: boolean };
      if (detail.isMainFrame === false) {
        return;
      }
      if (onTab) {
        const before = store().ui.browser.tabs.find((tab) => tab.id === id)?.url;
        if (event.type === 'did-navigate' || before?.split('#')[0] !== detail.url.split('#')[0]) {
          store().setTabState(id, { widevine: false, hintDismissed: false });
        }
        store().updateTab(id, { url: detail.url });
      }
      history();
    };
    const onHint = (event: Event) => {
      if (!onTab) return;
      const { message } = event as Event & { message: string };
      // Untrusted advisory, never a URL or an instruction to launch anything.
      if (message === 'rout:widevine-unavailable' || message === 'rout:widevine-clear') {
        store().setTabState(id, { widevine: message === 'rout:widevine-unavailable' });
      }
    };
    const onFavicon = (event: Event) => {
      const favicons = (event as Event & { favicons: string[] }).favicons;
      if (onTab && favicons?.length) {
        store().updateTab(id, { favicon: favicons[0] });
      }
    };
    const onStart = () => store().setTabState(id, { loading: true });
    const onStop = () => {
      store().setTabState(id, { loading: false });
      history();
    };
    const onReady = () => {
      try {
        store().setTabState(id, { webContentsId: view.getWebContentsId() });
      } catch {
        // ignore
      }
      history();
    };
    const onEnterFullscreen = () => view.classList.add('wv-fullscreen');
    const onLeaveFullscreen = () => view.classList.remove('wv-fullscreen');
    const pairs: Array<[string, (event: Event) => void]> = [
      ['page-title-updated', onTitle],
      ['did-navigate', onNavigate],
      ['did-navigate-in-page', onNavigate],
      ['console-message', onHint],
      ['page-favicon-updated', onFavicon],
      ['did-start-loading', onStart],
      ['did-stop-loading', onStop],
      ['dom-ready', onReady],
      ['enter-html-full-screen', onEnterFullscreen],
      ['leave-html-full-screen', onLeaveFullscreen],
    ];
    for (const [name, handler] of pairs) {
      view.addEventListener(name, handler);
    }
    return () => {
      for (const [name, handler] of pairs) {
        view.removeEventListener(name, handler);
      }
      if (webviews.get(id) === view) {
        webviews.delete(id);
      }
    };
  }, [id, onTab, ref]);
}

function WebTab({ tab, visible }: { tab: BrowserTab; visible: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [initialSrc] = useState(tab.url);
  useWebviewEvents(tab.id, ref);
  return <webview ref={ref} src={initialSrc} partition={WEB_PARTITION} allowpopups={POPUPS} className={visible ? '' : 'wv-hidden'} />;
}

/**
 * Which browser shows this tab: Rout's own engine, or a real Chrome, Brave or Edge window docked right here with your
 * own profile, extensions and DRM. Switching carries the page over and closes the window it leaves.
 */
function EngineSwitch({ tab }: { tab: BrowserTab | null }) {
  const available = useStore((s) => s.browsersAvailable);
  const dockAvailable = useStore((s) => s.dockAvailable);
  const store = useStore.getState();
  const engines = ENGINES.filter((id) => id === 'rout' || available[id as BrowserApp]);
  if (engines.length < 2) {
    return null;
  }
  const current: BrowserEngine = tab?.dock?.browser ?? 'rout';
  const busy = tab?.dock?.state === 'pending';
  const describe = (id: BrowserEngine) => {
    if (id === 'rout') {
      return "Rout's own tab · Shields on, shared sign-ins";
    }
    const name = ENGINE_NAMES[id];
    return dockAvailable ? `Switch this tab to ${name} · docked right here, your own profile and extensions` : `Open this page in ${name}`;
  };
  return (
    <div className="engine-switch" role="radiogroup" aria-label="Browser for this tab">
      {engines.map((id) => (
        <button
          key={id}
          role="radio"
          aria-checked={id === current}
          className={`eng ${id === current ? 'on' : ''}`}
          title={id === current ? `${ENGINE_NAMES[id]} · showing this tab` : describe(id)}
          disabled={busy}
          onClick={() => void store.switchEngine(tab?.id ?? null, id)}
        >
          <Brand name={id} app={id === 'rout' ? undefined : id} className="" />
          {id === current ? <span>{ENGINE_NAMES[id]}</span> : null}
        </button>
      ))}
    </div>
  );
}

function PlaybackHint({ tab }: { tab: BrowserTab }) {
  const available = useStore((s) => s.browsersAvailable);
  const docked = useStore((s) => s.dockAvailable);
  const choices = (['chrome', 'brave'] as const).filter((id) => available[id]);
  return (
    <div className="drm-note" role="status">
      <Ic name="film" />
      <div className="drm-text">
        <span><b>{hostOf(tab.url)}</b> requested Widevine playback that this tab doesn’t support.</span>
        <small>Chrome supports Widevine. In Brave, you may need to enable it.</small>
      </div>
      {choices.map((id) => (
        <button key={id} className="btn small drm-choice"
          title={`${id === 'chrome' ? 'Widevine is built in' : 'Widevine once you enable it, ads stay blocked'} · ${docked ? 'opens this page docked right here' : 'opens this page in its own window'}`}
          onClick={() => void useStore.getState().switchEngine(tab.id, id)}>
          <Brand name={id} app={id} className="btn-brand" />
          Try {BROWSER_NAMES[id]}
        </button>
      ))}
      <button className="drm-close" title="Not now" aria-label="Dismiss playback suggestion"
        onClick={() => useStore.getState().setTabState(tab.id, { hintDismissed: true })}>
        <Ic name="close" size={13} />
      </button>
    </div>
  );
}

export function BrowserArea({ hidden }: { hidden: boolean }) {
  const browser = useStore((s) => s.ui.browser);
  const mountedTabs = useStore((s) => s.mountedTabs);
  const tabState = useStore((s) => s.tabState);
  const engineName = useStore((s) => SEARCH_ENGINES[s.ui.settings.searchEngine]?.name ?? 'Google');
  const store = useStore.getState();
  const active = browser.tabs.find((tab) => tab.id === browser.active) ?? null;
  const state = active ? tabState[active.id] : undefined;
  const dock = active?.dock;
  const prettyUrl = active ? active.url.replace(/^https:\/\//, '').replace(/\/$/, '') : '';

  const editUrl = () => {
    store.setOmni(active && !dock ? active.url : '', true);
    const input = document.getElementById('omni') as HTMLInputElement | null;
    input?.focus();
    input?.select();
  };
  const newTab = () => {
    store.newTab();
    setTimeout(() => document.getElementById('omni')?.focus(), 50);
  };

  return (
    <div className={`page glass ${hidden ? 'mode-hidden' : ''}`}>
      <div className="page-bar">
        <div className="nav-group">
          <button title="Back (Alt+←)" disabled={Boolean(dock) || !state?.canBack} onClick={store.navBack}>
            <Ic name="back" size={16} />
          </button>
          <button title="Forward (Alt+→)" disabled={Boolean(dock) || !state?.canForward} onClick={store.navForward}>
            <Ic name="forward" size={16} />
          </button>
          <button title="Reload (Ctrl+R)" disabled={Boolean(dock) || !active} onClick={store.reload}>
            <Ic name="reload" size={16} />
          </button>
          <button className="newtab" title="New tab (Ctrl+T)" onClick={newTab}>
            <Ic name="plus" size={16} />
          </button>
        </div>
        {dock ? (
          <div className="page-url docked">
            <Brand name={dock.browser} app={dock.browser} className="" />
            <span className="docked-name">{BROWSER_NAMES[dock.browser]}</span>
            <span className="docked-title">{dock.state === 'pending' ? 'opening…' : active?.title}</span>
          </div>
        ) : (
          <button className="page-url" onClick={editUrl} title="Edit the address (Ctrl+L)">
            {active ? state?.loading ? <span className="st working" /> : <Favicon url={active.url} icon={active.favicon} /> : null}
            <span className="url-text">{prettyUrl || `Search ${engineName} or type a URL`}</span>
            <span
              className={`shield-chip ${browser.shields ? 'on' : ''}`}
              role="button"
              title={browser.shields ? 'Shields: ads and trackers blocked. Click to turn off.' : 'Shields are off. Click to turn on.'}
              onClick={(event) => {
                event.stopPropagation();
                void store.toggleShields();
              }}
            >
              <Ic name="shield" />
              {browser.shields ? (state?.blocked ? state.blocked : '') : 'off'}
            </span>
          </button>
        )}
        <EngineSwitch tab={active} />
        {dock?.state === 'live' ? (
          <div className="dock-actions">
            <button className="chip-btn icon" title="Pop out · give the window back as a normal window" onClick={() => store.releaseDock(dock.id, 'popout')}>
              <Ic name="arrowOut" size={13} />
            </button>
          </div>
        ) : null}
      </div>
      {active && !dock && state?.widevine && !state.hintDismissed ? <PlaybackHint tab={active} /> : null}
      <div className="wv-host">
        {browser.tabs
          .filter((tab) => !tab.dock && mountedTabs[tab.id])
          .map((tab) => (
            <WebTab key={tab.id} tab={tab} visible={tab.id === browser.active} />
          ))}
        {dock && active ? (
          <DockSlot
            key={active.id}
            dockId={dock.id}
            state={dock.state}
            name={BROWSER_NAMES[dock.browser]}
            icon={dock.browser}
            app={dock.browser}
            onRelaunch={() => {
              const url = active.url;
              store.closeTab(active.id);
              void store.openInBrowser(dock.browser, url);
            }}
            onRemove={() => store.closeTab(active.id)}
          />
        ) : null}
        {!browser.tabs.length ? (
          <div className="site">
            <h2>No tabs</h2>
            <p>
              <button className="btn primary" onClick={newTab}>
                <Ic name="plus" />
                New tab
              </button>
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
