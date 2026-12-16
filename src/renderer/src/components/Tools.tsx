// The tools region: Library (the folder's shared context) and Plugins (agents, desktop apps, look).
import { useEffect } from 'react';
import { AGENT, AGENTS, APPS } from '../catalog';
import { AppIcon, Brand, Ic } from '../icons';
import { DockSlot } from './DockSlot';
import { ago, folderById, useStore } from '../store';

function Library() {
  const ui = useStore((s) => s.ui);
  const chats = useStore((s) => s.chats);
  const meta = useStore((s) => (ui.active ? s.folderMeta[ui.active] : undefined));
  const memory = useStore((s) => (ui.active ? s.memory[ui.active] : undefined));
  const store = useStore.getState();
  const folder = folderById({ ui }, ui.active);

  useEffect(() => {
    if (folder) {
      void store.loadMemory(folder.id);
    }
  }, [folder?.id]);

  if (!folder) {
    return <div className="tools-empty">Select a folder to see its library.</div>;
  }
  const list = (chats[folder.id] ?? []).filter((chat) => chat.messages.length).sort((a, b) => b.updated - a.updated);
  const perAgent = new Map<string, number>();
  for (const chat of chats[folder.id] ?? []) {
    perAgent.set(chat.agentId, (perAgent.get(chat.agentId) ?? 0) + 1);
  }
  const openMemory = (name: string) => store.openFile(folder.id, `.rout/memory/${name}`);

  return (
    <div className="lib">
      <div className="lib-head">
        <h3>Library</h3>
        <span className="muted">{folder.name} · shared by every agent here</span>
      </div>
      <div className="lib-card">
        <h4>Shared brief</h4>
        {meta?.hasBrief ? (
          <div className="file-line">
            <Ic name="file" />
            <button className="link mono" onClick={() => store.openFile(folder.id, 'AGENTS.md')}>
              AGENTS.md
            </button>
            <span className="muted">read by Codex, Grok Build, Kiro and Antigravity · Claude reads it through CLAUDE.md</span>
          </div>
        ) : (
          <>
            <p className="muted small">
              One file every agent reads when it starts here: what the project is and how to work in it. Rout creates <code>AGENTS.md</code> and a{' '}
              <code>CLAUDE.md</code> that imports it (an existing CLAUDE.md only gets one import line).
            </p>
            <button className="btn small primary" onClick={() => void store.setupBrief(folder.id)}>
              <Ic name="sparkles" size={14} />
              Set up the shared brief
            </button>
          </>
        )}
      </div>
      <div className="lib-card">
        <h4>Memory · .rout/memory</h4>
        <div className="mem-grid">
          <button onClick={() => openMemory('decisions.md')}>
            <b>{memory?.decisions ?? '–'}</b>decisions
          </button>
          <button onClick={() => openMemory('tasks.md')}>
            <b>{memory?.tasks ?? '–'}</b>open tasks
          </button>
          <button onClick={() => openMemory('log.md')}>
            <b>{memory?.log ?? '–'}</b>log entries
          </button>
        </div>
      </div>
      <div className="lib-card">
        <h4>Recent activity</h4>
        {list.length ? (
          list.slice(0, 8).map((chat) => (
            <button key={chat.id} className="log-line" onClick={() => store.openChat(folder.id, chat.agentId, chat.id)}>
              <span className="t">{ago(chat.updated)}</span>
              <Brand name={AGENT[chat.agentId].icon} className="" />
              <span>
                <b>{AGENT[chat.agentId].name}</b> · {chat.title}
                {chat.sub ? <span className="muted"> · {chat.sub}</span> : null}
              </span>
            </button>
          ))
        ) : (
          <div className="muted">Nothing yet. Agent activity in this folder shows up here.</div>
        )}
      </div>
      <div className="lib-card">
        <h4>Chats</h4>
        <div className="chips">
          {[...perAgent.entries()].map(([agentId, count]) => (
            <span key={agentId} className="file-chip">
              <Brand name={AGENT[agentId as keyof typeof AGENT].icon} className="" />
              {AGENT[agentId as keyof typeof AGENT].name} · {count}
            </span>
          ))}
          {!perAgent.size ? <span className="muted">No chats yet</span> : null}
        </div>
      </div>
      <div className="lib-card">
        <h4>Folder</h4>
        <div className="file-line">
          <span className="mono">{folder.path}</span>
          <button className="btn small" onClick={() => store.revealFolder(folder.id)}>
            <Ic name="explorer" size={14} />
            Open in Explorer
          </button>
        </div>
      </div>
    </div>
  );
}

function Plugins() {
  const ui = useStore((s) => s.ui);
  const availability = useStore((s) => s.availability);
  const apps = useStore((s) => s.apps);
  const store = useStore.getState();
  return (
    <div className="lib">
      <div className="lib-head">
        <h3>Plugins</h3>
        <span className="muted">Agents, desktop apps and looks</span>
      </div>
      <div className="lib-card">
        <h4>Agents · ACP</h4>
        {AGENTS.map((agent) => {
          const info = availability?.[agent.id];
          return (
            <div key={agent.id} className="plug-item">
              <Brand name={agent.icon} className="plug-icon" />
              <div className="meta">
                <b>{agent.name}</b>
                <small className={info?.available === false ? 'warn-text' : ''}>
                  {agent.product} · {info ? (info.available ? info.detail : info.detail) : 'checking…'}
                </small>
              </div>
              <button
                className={`switch ${ui.plugins.agents[agent.id] !== false ? 'on' : ''}`}
                title={ui.plugins.agents[agent.id] !== false ? 'Shown in the agent picker' : 'Hidden from the agent picker'}
                onClick={() => store.togglePlugin('agents', agent.id)}
              />
            </div>
          );
        })}
        <button className="link" onClick={() => void store.refreshAvailability()}>
          Check again
        </button>
      </div>
      <div className="lib-card">
        <h4>Desktop apps · tray</h4>
        {APPS.map((meta) => {
          const found = apps.find((app) => app.id === meta.id);
          return (
            <div key={meta.id} className="plug-item">
              <Brand name={meta.icon} app={meta.id} className="plug-icon" />
              <div className="meta">
                <b>{meta.name}</b>
                <small>{found ? 'Installed · opens docked inside Rout from the tray' : 'Not found in the Start menu'}</small>
              </div>
              <button
                className={`switch ${found && ui.plugins.apps[meta.id] !== false ? 'on' : ''} ${found ? '' : 'locked'}`}
                disabled={!found}
                onClick={() => store.togglePlugin('apps', meta.id)}
              />
            </div>
          );
        })}
      </div>
      <div className="lib-card">
        <h4>Coming next</h4>
        <p className="muted small">
          A built-in <b>rout-context</b> MCP server so every agent can read and write the folder's shared memory directly, plus MCP servers you add once
          for all agents.
        </p>
      </div>
      <div className="lib-card">
        <h4>Look</h4>
        <button
          className="btn small"
          onClick={() => {
            const button = document.getElementById('theme-btn');
            const rect = button?.getBoundingClientRect();
            store.openOverlay({
              kind: 'theme',
              anchor: rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : { left: 900, top: 50, right: 900, bottom: 50 },
            });
          }}
        >
          <Ic name="palette" size={14} />
          Customize the theme
        </button>
      </div>
    </div>
  );
}

function DockedApp({ dockId }: { dockId: string }) {
  const dock = useStore((s) => s.ui.appDocks.find((item) => item.id === dockId));
  const store = useStore.getState();
  if (!dock) {
    return <div className="tools-empty">This app isn't docked anymore.</div>;
  }
  return (
    <div className="docked-app">
      <div className="docked-bar">
        <AppIcon icon={dock.icon} app={dock.appKey} />
        <b>{dock.name}</b>
        <span className="docked-title">{dock.state === 'pending' ? 'opening…' : dock.title}</span>
        {dock.state === 'live' ? (
          <>
            <button className="chip-btn" title="Give it back as a normal window" onClick={() => store.releaseDock(dock.id, 'popout')}>
              <Ic name="arrowOut" size={13} />
              Pop out
            </button>
            <button className="chip-btn" title="Undock and minimize (the app keeps running)" onClick={() => store.releaseDock(dock.id, 'minimize')}>
              <Ic name="minus" size={12} />
            </button>
          </>
        ) : null}
      </div>
      <DockSlot dockId={dock.id} state={dock.state} name={dock.name} icon={dock.icon} app={dock.appKey} onRemove={() => store.releaseDock(dock.id, 'minimize')} />
    </div>
  );
}

export function Tools() {
  const tab = useStore((s) => s.ui.tools.tab);
  const wide = useStore((s) => Boolean(s.ui.tools.wide));
  const allDocks = useStore((s) => s.ui.appDocks);
  const store = useStore.getState();
  // Desktop apps docked into an agent pane live there, not here.
  const appDocks = allDocks.filter((dock) => !dock.pane);
  const dockId = tab.startsWith('app:') ? tab.slice(4) : null;
  return (
    <>
      <div className="tools-tabs">
        <button className={`ttab ${tab === 'library' ? 'on' : ''}`} onClick={() => store.openTools('library')}>
          <Ic name="library" className="ic-sm" />
          Library
        </button>
        <button className={`ttab ${tab === 'plugins' ? 'on' : ''}`} onClick={() => store.openTools('plugins')}>
          <Ic name="puzzle" className="ic-sm" />
          Plugins
        </button>
        {appDocks.map((dock) => (
          <button
            key={dock.id}
            className={`ttab ${tab === `app:${dock.id}` ? 'on' : ''}`}
            title={dock.title}
            onClick={() => {
              store.openTools(`app:${dock.id}`);
              if (dock.state === 'live') {
                setTimeout(() => store.focusDock(dock.id), 150);
              }
            }}
          >
            <AppIcon icon={dock.icon} app={dock.appKey} className="app" />
            {dock.name}
            <span
              className="ttab-x"
              role="button"
              title="Undock (the app keeps running, minimized)"
              onClick={(event) => {
                event.stopPropagation();
                store.releaseDock(dock.id, 'minimize');
              }}
            >
              <Ic name="close" />
            </span>
          </button>
        ))}
        <span className="grow" />
        <button className="icon-btn" title={wide ? 'Narrow' : 'Widen'} onClick={store.toggleToolsWide}>
          <Ic name={wide ? 'collapse' : 'expand'} />
        </button>
        <button className="icon-btn" title="Hide" onClick={store.closeTools}>
          <Ic name="close" />
        </button>
      </div>
      <div className="tools-body">{dockId ? <DockedApp dockId={dockId} /> : tab === 'plugins' ? <Plugins /> : <Library />}</div>
    </>
  );
}
