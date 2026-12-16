// Browser mode: real Chromium tabs (<webview>) on one shared session, Shields, and hand-off to Chrome/Brave/Edge.
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { WebviewTag } from 'electron';
import { hostOf, isDrmSite } from '../catalog';
import { Favicon, Ic } from '../icons';
import { useStore, type BrowserTab } from '../store';
import { webviews } from '../webviews';

export const WEB_PARTITION = 'persist:rout';
// React's types say boolean, but React only writes string values for this attribute.
const POPUPS = 'true' as unknown as boolean;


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
        store().updateTab(id, { url: detail.url });
      }
      history();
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
  }, [id]);
}

function WebTab({ tab, visible }: { tab: BrowserTab; visible: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [initialSrc] = useState(tab.url);
  useWebviewEvents(tab.id, ref);
  return <webview ref={ref} src={initialSrc} partition={WEB_PARTITION} allowpopups={POPUPS} className={visible ? '' : 'wv-hidden'} />;
}

export function BrowserArea({ hidden }: { hidden: boolean }) {
  const browser = useStore((s) => s.ui.browser);
  const mountedTabs = useStore((s) => s.mountedTabs);
  const tabState = useStore((s) => s.tabState);
  const available = useStore((s) => s.browsersAvailable);
  const store = useStore.getState();
  const active = browser.tabs.find((tab) => tab.id === browser.active) ?? null;
  const state = active ? tabState[active.id] : undefined;
  const drm = active ? isDrmSite(active.url) : false;
  const prettyUrl = active ? active.url.replace(/^https:\/\//, '').replace(/\/$/, '') : '';

  const editUrl = () => {
    if (!active) {
      return;
    }
    store.setOmni(active.url, true);
    const input = document.getElementById('omni') as HTMLInputElement | null;
    input?.focus();
    input?.select();
  };

  return (
    <div className={`page glass ${hidden ? 'mode-hidden' : ''}`}>
      <div className="page-bar">
        {active ? (
          state?.loading ? (
            <span className="st working" />
          ) : (
            <Favicon url={active.url} icon={active.favicon} />
          )
        ) : null}
        <button className="page-url" onClick={editUrl} title="Edit the address (Ctrl+L)">
          <Ic name="lock" />
          <span>{prettyUrl || 'New tab'}</span>
        </button>
        <button
          className={`badge-pill ${browser.shields ? 'shield' : ''}`}
          title={browser.shields ? "Shields: Brave-style ad and tracker blocking (Ghostery engine). Click to turn off." : 'Shields are off. Click to turn on.'}
          onClick={() => void store.toggleShields()}
        >
          <Ic name="shield" />
          {browser.shields ? `Shields${state?.blocked ? ` · ${state.blocked}` : ''}` : 'Shields off'}
        </button>
        {drm ? (
          <span className="badge-pill theater" title="Protected video (DRM)">
            <Ic name="film" />
            DRM
          </span>
        ) : null}
        {(['edge', 'chrome', 'brave'] as const)
          .filter((id) => available[id])
          .map((id) => (
            <button key={id} className="open-in" title={`Open this page in ${id[0].toUpperCase()}${id.slice(1)}`} onClick={() => store.openIn(id)}>
              {id[0].toUpperCase()}
              {id.slice(1)} <Ic name="arrowOut" size={12} />
            </button>
          ))}
      </div>
      {drm && active ? (
        <div className="drm-note">
          <Ic name="film" />
          <span>
            <b>{hostOf(active.url)}</b> streams protected (DRM) video. Rout's built-in engine can't play it yet. For the best picture open it in{' '}
            <b>Edge</b> (hardware PlayReady, up to 4K on a 4K HDCP screen) or Chrome.
          </span>
          {available.edge ? (
            <button className="btn small primary" onClick={() => store.openIn('edge')}>
              Open in Edge
            </button>
          ) : null}
          {available.chrome ? (
            <button className="btn small" onClick={() => store.openIn('chrome')}>
              Chrome
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="wv-host">
        {browser.tabs
          .filter((tab) => mountedTabs[tab.id])
          .map((tab) => (
            <WebTab key={tab.id} tab={tab} visible={tab.id === browser.active} />
          ))}
        {!browser.tabs.length ? (
          <div className="site">
            <h2>No tabs</h2>
            <p>
              <button className="btn primary" onClick={() => store.newTab()}>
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
