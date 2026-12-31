// The Zen-style sidebar: top row, search, essentials, the mode's list and the mode switcher.
import { useEffect, useState, type DragEvent, type MouseEvent } from 'react';
import type { AgentId, Chat, FileEntry, FolderRecord } from '@shared/types';
import { AGENT, ESSENTIALS, MODE, MODE_ICON, MODES, SEARCH_ENGINES } from '../catalog';
import { Brand, Favicon, FileIcon, Ic } from '../icons';
import {
  ago,
  anchorRect,
  anyNeedsYou,
  chatsOf,
  currentChat,
  fileKey,
  folderStatus,
  isHidden,
  listedFolders,
  sk,
  sortedOpen,
  useStore,
  type Store,
} from '../store';
import { OmniResults, runOmni } from './Omni';
import { SlideGrip, SlideHandles } from './SlideOver';
import { beginMove, decide, openPanel, panelStyle, placeOf, useViewport } from '../slideover';
import { markShelfDragHandled, shelfDrag } from '../shelf';
import { useMotion } from '../motion/store';

function startDrag(event: DragEvent, folderId: string, agentId: AgentId, chatId?: string) {
  event.dataTransfer.setData('text/rout-item', JSON.stringify({ folderId, agentId, chatId }));
  event.dataTransfer.effectAllowed = 'copyMove';
  useStore.getState().setDrag({ folderId, agentId, chatId });
}

function ChatRow({ folderId, agentId, chat, isCurrent }: { folderId: string; agentId: AgentId; chat: Chat; isCurrent: boolean }) {
  const openChat = useStore((s) => s.openChat);
  return (
    <div
      className={`chat-row ${isCurrent ? 'current' : ''}`}
      draggable
      onDragStart={(event) => startDrag(event, folderId, agentId, chat.id)}
      onClick={() => openChat(folderId, agentId, chat.id)}
      title={`${chat.title}${chat.sub ? ` · ${chat.sub}` : ''}`}
    >
      <span className={`st ${chat.status === 'error' ? 'needs' : chat.status}`} />
      <span className="chat-title">{chat.title}</span>
      <span className="chat-time">{ago(chat.updated)}</span>
      <span className="chat-sub">{chat.sub}</span>
    </div>
  );
}

function AgentGroup({ folder, agentId }: { folder: FolderRecord; agentId: AgentId }) {
  const ui = useStore((s) => s.ui);
  const chats = useStore((s) => s.chats);
  const availability = useStore((s) => s.availability);
  const { focusAgent, toggleAgentGroup, closeAgent, newChat } = useStore.getState();
  const agent = AGENT[agentId];
  const view = { ui, chats };
  const list = chatsOf(view, folder.id, agentId).sort((a, b) => b.updated - a.updated);
  const current = currentChat(view, folder.id, agentId);
  const expanded = Boolean(ui.expanded[sk(folder.id, agentId)]);
  const hidden = isHidden(view, folder.id, agentId);
  const onScreen = folder.id === ui.active && !hidden;
  const working = list.some((chat) => chat.status === 'working');
  const needs = list.some((chat) => chat.status === 'needs');
  const missing = availability?.[agentId]?.available === false;
  return (
    <div className={`agent-group ${expanded ? 'expanded' : ''}`}>
      <div
        className={`agent-row ${hidden ? 'pane-hidden' : ''} ${onScreen ? 'on-screen' : ''}`}
        draggable
        onDragStart={(event) => startDrag(event, folder.id, agentId)}
        onClick={() => focusAgent(folder.id, agentId)}
        title={`${agent.product} in ${folder.name}${hidden ? ' · pane hidden, click to show' : ''} · drag onto the work area to open it beside other panes`}
      >
        <button
          className="tchev"
          title="Chats"
          onClick={(event) => {
            event.stopPropagation();
            toggleAgentGroup(folder.id, agentId);
          }}
        >
          <Ic name="chevronDown" />
        </button>
        <Brand name={agent.icon} />
        <span className="agent-name">{agent.name}</span>
        {needs ? <span className="needs-label">needs you</span> : working ? <span className="st working mini" title="Working" /> : null}
        {missing ? <span className="needs-label" title={availability?.[agentId]?.detail}>not installed</span> : null}
        <span className="count">{list.length}</span>
        <button
          className="row-btn hover"
          title="Close in this folder (chats are kept)"
          onClick={(event) => {
            event.stopPropagation();
            closeAgent(folder.id, agentId);
          }}
        >
          <Ic name="close" />
        </button>
      </div>
      <div className="chat-list">
        {list.map((chat) => (
          <ChatRow key={chat.id} folderId={folder.id} agentId={agentId} chat={chat} isCurrent={chat.id === current?.id} />
        ))}
        <button className="chat-new" onClick={() => newChat(folder.id, agentId)}>
          <Ic name="plus" />
          New chat
        </button>
      </div>
    </div>
  );
}

function openPicker(event: MouseEvent, folderId: string) {
  event.stopPropagation();
  const target = (document.getElementById('new-btn') ?? event.currentTarget) as Element;
  useStore.getState().openOverlay({ kind: 'picker', folderId, anchor: anchorRect(target) });
}

function FolderNode({ folder }: { folder: FolderRecord }) {
  const ui = useStore((s) => s.ui);
  const chats = useStore((s) => s.chats);
  const meta = useStore((s) => s.folderMeta[folder.id]);
  const { selectFolder, toggleFolder, removeFolder } = useStore.getState();
  const opened = sortedOpen({ ui }, folder.id);
  const expanded = Boolean(ui.expandedFolders[folder.id]);
  const status = folderStatus({ ui, chats }, folder.id);
  return (
    <div className={`folder ${expanded ? 'expanded' : ''} ${folder.id === ui.active ? 'active' : ''} ${meta?.missing ? 'missing' : ''}`}>
      <div className="folder-row" onClick={() => selectFolder(folder.id)} title={meta?.missing ? `${folder.path} · not found` : folder.path}>
        <button
          className="tchev"
          title={expanded ? 'Collapse' : 'Expand'}
          onClick={(event) => {
            event.stopPropagation();
            toggleFolder(folder.id);
          }}
        >
          <Ic name="chevronDown" />
        </button>
        <span className="folder-ic">
          <Ic name={expanded ? 'folderOpen' : 'folder'} />
        </span>
        <span className="folder-name">{folder.name}</span>
        {status.needs ? <span className="dot-needs" title="An agent here needs you" /> : status.working ? <span className="st working mini" title="Working" /> : null}
        <span className="count">{meta?.missing ? 'missing' : opened.length || ''}</span>
        <button className="row-btn hover" title={`New agent in ${folder.name}`} onClick={(event) => openPicker(event, folder.id)}>
          <Ic name="plus" />
        </button>
        <button
          className="row-btn hover"
          title="Remove from the list (agents and chats are kept in the folder)"
          onClick={(event) => {
            event.stopPropagation();
            removeFolder(folder.id);
          }}
        >
          <Ic name="close" />
        </button>
      </div>
      <div className="folder-kids">
        {opened.length ? (
          opened.map((agentId) => <AgentGroup key={agentId} folder={folder} agentId={agentId} />)
        ) : (
          <div className="kid-hint">
            No agents yet ·{' '}
            <button className="link" onClick={(event) => openPicker(event, folder.id)}>
              add one
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function AgentsTree() {
  const ui = useStore((s) => s.ui);
  const folders = listedFolders({ ui });
  if (!folders.length) {
    return (
      <div className="side-hint">
        No folders yet.
        <br />
        Press <b>+</b> at the bottom (or Ctrl+O) to add one.
      </div>
    );
  }
  return (
    <>
      {folders.map((folder) => (
        <FolderNode key={folder.id} folder={folder} />
      ))}
    </>
  );
}

/**
 * Makes a folder in the IDE a drop target for files: from Explorer they're copied in; off the shelf they're moved in
 * (or copied, when the drag started with Alt held).
 */
function useFolderDrop(folderId: string, rel: string) {
  const [over, setOver] = useState(false);
  const isFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  return {
    over,
    props: {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!isFiles(event)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const fromShelf = shelfDrag();
        event.dataTransfer.dropEffect = fromShelf && !fromShelf.copy ? 'move' : 'copy';
        setOver(true);
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOver(false);
        }
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        const paths = Array.from(event.dataTransfer.files)
          .map((file) => window.rout.shelf.pathFor(file))
          .filter(Boolean);
        setOver(false);
        if (!paths.length) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const fromShelf = shelfDrag();
        const mode = fromShelf && !fromShelf.copy ? 'move' : 'copy';
        if (mode === 'move') {
          markShelfDragHandled();
        }
        const state = useStore.getState();
        const folder = state.ui.folders.find((item) => item.id === folderId);
        if (!folder) {
          return;
        }
        void window.rout.folders.place(folder.path, rel, paths, mode).then((result) => {
          const done = useStore.getState();
          const where = rel ? rel.split('/').pop() : folder.name;
          if (result.placed.length) {
            done.showToast(`${mode === 'move' ? 'Moved' : 'Copied'} ${result.placed.length === 1 ? result.placed[0].split('/').pop() : `${result.placed.length} items`} into ${where}`);
            if (!done.ui.ide.expanded[fileKey(folderId, rel)]) {
              done.toggleDir(folderId, rel);
            } else {
              void done.loadDir(folderId, rel);
            }
          } else if (result.error) {
            done.showToast(`Couldn't add that to ${where}: ${result.error}`);
          }
        });
      },
    },
  };
}

function FileNode({ folderId, entry }: { folderId: string; entry: FileEntry }) {
  const expanded = useStore((s) => Boolean(s.ui.ide.expanded[fileKey(folderId, entry.rel)]));
  const active = useStore((s) => s.ui.ide.activeFile === fileKey(folderId, entry.rel));
  const dirty = useStore((s) => Boolean(s.dirtyFiles[fileKey(folderId, entry.rel)]));
  const { toggleDir, openFile } = useStore.getState();
  const drop = useFolderDrop(folderId, entry.rel);
  if (entry.dir) {
    return (
      <div className={`dir ${expanded ? 'expanded' : ''}`}>
        <div className={`file-row ${drop.over ? 'drop-into' : ''}`} onClick={() => toggleDir(folderId, entry.rel)} title={entry.rel} {...drop.props}>
          <span className="tchev">
            <Ic name="chevronDown" />
          </span>
          <Ic name={expanded ? 'folderOpenSm' : 'folderSm'} />
          <span>{entry.name}</span>
        </div>
        <div className="file-kids">{expanded ? <DirChildren folderId={folderId} rel={entry.rel} /> : null}</div>
      </div>
    );
  }
  return (
    <div className={`file-row ${active ? 'on' : ''}`} onClick={() => openFile(folderId, entry.rel)} title={entry.rel}>
      <FileIcon path={entry.rel} />
      <span>{entry.name}</span>
      {dirty ? <span className="dirty-dot" title="Unsaved" /> : null}
    </div>
  );
}

function DirChildren({ folderId, rel }: { folderId: string; rel: string }) {
  const tree = useStore((s) => s.tree[fileKey(folderId, rel)]);
  if (!tree || tree === 'loading') {
    return <div className="kid-hint">Loading…</div>;
  }
  if (!Array.isArray(tree)) {
    return <div className="kid-hint">{tree.error}</div>;
  }
  if (!tree.length) {
    return <div className="kid-hint">Empty</div>;
  }
  return (
    <>
      {tree.map((entry) => (
        <FileNode key={entry.rel} folderId={folderId} entry={entry} />
      ))}
    </>
  );
}

function IdeTree() {
  const ui = useStore((s) => s.ui);
  const meta = useStore((s) => s.folderMeta);
  const toggleDir = useStore((s) => s.toggleDir);
  const folders = listedFolders({ ui });
  if (!folders.length) {
    return (
      <div className="side-hint">
        No folders yet.
        <br />
        Press <b>+</b> at the bottom to add one.
      </div>
    );
  }
  return (
    <>
      {folders.map((folder) => (
        <IdeRoot key={folder.id} folder={folder} expanded={Boolean(ui.ide.expanded[fileKey(folder.id, '')])} active={folder.id === ui.active} git={Boolean(meta[folder.id]?.git)} onToggle={() => toggleDir(folder.id, '')} />
      ))}
    </>
  );
}

function IdeRoot({ folder, expanded, active, git, onToggle }: { folder: FolderRecord; expanded: boolean; active: boolean; git: boolean; onToggle: () => void }) {
  const drop = useFolderDrop(folder.id, '');
  return (
    <div className={`folder ${expanded ? 'expanded' : ''} ${active ? 'active' : ''}`}>
      <div className={`folder-row ${drop.over ? 'drop-into' : ''}`} onClick={onToggle} title={folder.path} {...drop.props}>
        <button className="tchev">
          <Ic name="chevronDown" />
        </button>
        <span className="folder-ic">
          <Ic name={expanded ? 'folderOpen' : 'folder'} />
        </span>
        <span className="folder-name">{folder.name}</span>
        <span className="count">{git ? 'git' : ''}</span>
      </div>
      <div className="folder-kids">{expanded ? <DirChildren folderId={folder.id} rel="" /> : null}</div>
    </div>
  );
}

function BrowserTree() {
  const browser = useStore((s) => s.ui.browser);
  const tabState = useStore((s) => s.tabState);
  const { selectTab, closeTab, toggleBookmarkGroup, navigate, openOverlay } = useStore.getState();
  return (
    <>
      {browser.tabs.map((tab) => (
        <div key={tab.id} className={`tab-row ${tab.id === browser.active ? 'on' : ''}`} onClick={() => selectTab(tab.id)} title={tab.url}>
          {tab.dock ? <Brand name={tab.dock.browser} app={tab.dock.browser} className="fav-brand" /> : tabState[tab.id]?.loading ? <span className="st working mini" /> : <Favicon url={tab.url} icon={tab.favicon} />}
          <span className="title">{tab.title || tab.url}</span>
          <button
            className="row-btn hover"
            title="Close tab (Ctrl+W)"
            onClick={(event) => {
              event.stopPropagation();
              closeTab(tab.id);
            }}
          >
            <Ic name="close" />
          </button>
        </div>
      ))}
      <div className="section-label section-row">
        <span>Bookmarks</span>
        <button className="link" onClick={() => openOverlay({ kind: 'bookmarks' })} title="Pick Chrome and Brave profiles to take bookmarks from">
          {browser.bookmarks.length ? 'Change' : 'Import from Chrome & Brave'}
        </button>
      </div>
      {browser.bookmarks.map((group) => {
        const expanded = Boolean(browser.openGroups[group.id]);
        return (
          <div key={group.id} className={`folder ${expanded ? 'expanded' : ''}`}>
            <div className="folder-row" onClick={() => toggleBookmarkGroup(group.id)}>
              <button className="tchev">
                <Ic name="chevronDown" />
              </button>
              <span className="folder-ic">
                <Ic name={expanded ? 'folderOpen' : 'folder'} />
              </span>
              <span className="folder-name">{group.name}</span>
              <span className="count">{group.items.length}</span>
            </div>
            <div className="folder-kids">
              {expanded
                ? group.items.map((item, index) => (
                    <div
                      key={`${item.url}-${index}`}
                      className="tab-row"
                      onClick={(event) => navigate(item.url, event.ctrlKey || !browser.active)}
                      title={`${item.folder ? `${item.folder} · ` : ''}${item.url}`}
                    >
                      <Favicon url={item.url} />
                      <span className="title">{item.title}</span>
                    </div>
                  ))
                : null}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Films, newest first. The open one says what its agent is doing. */
function FilmsTree() {
  const films = useMotion((s) => s.films);
  const open = useMotion((s) => s.film?.id);
  const state = useMotion((s) => s.director?.state);
  const asks = useMotion((s) => s.items.some((item) => item.type === 'permission' && !item.picked));
  useEffect(() => useMotion.getState().start(), []);
  if (!films.length) {
    return <div className="side-hint">No films yet. Say what you want to make, and it shows up here.</div>;
  }
  return (
    <>
      {films.map((film) => (
        <div key={film.id} className={`film-row ${film.id === open ? 'on' : ''}`} title={film.path} onClick={() => void useMotion.getState().open(film.id)}>
          <span className="film-face" style={film.poster ? { backgroundImage: `url("${film.poster}")` } : undefined}>
            {film.poster ? null : <Ic name="motion" size={14} />}
          </span>
          <span className="film-text">
            <span>{film.name}</span>
            <small>{film.id === open && asks ? 'needs you' : film.id === open && state === 'working' ? 'working on it' : film.duration ? `${Math.round(film.duration * 10) / 10} s · ${ago(film.opened)}` : ago(film.opened)}</small>
          </span>
          {film.id === open && asks ? <span className="dot-needs" /> : film.id === open && state === 'working' ? <span className="st working mini" /> : null}
          <button
            className="row-btn hover"
            title="Off this list. The folder stays where it is."
            onClick={(event) => {
              event.stopPropagation();
              void useMotion.getState().forget(film.id);
            }}
          >
            <Ic name="close" />
          </button>
        </div>
      ))}
    </>
  );
}

function canGo(state: Pick<Store, 'ui' | 'nav' | 'tabState'>, delta: number): boolean {
  if (state.ui.mode === 'browser') {
    const tab = state.tabState[state.ui.browser.active ?? ''];
    return Boolean(delta < 0 ? tab?.canBack : tab?.canForward);
  }
  if (state.ui.mode === 'ide') {
    const files = state.ui.ide.openFiles;
    const index = files.findIndex((file) => fileKey(file.folderId, file.path) === state.ui.ide.activeFile);
    return index >= 0 && Boolean(files[index + delta]);
  }
  if (state.ui.mode === 'motion') {
    return delta < 0 && Boolean(useMotion.getState().film);
  }
  return Boolean(state.nav.stack[state.nav.index + delta]);
}

export function Sidebar() {
  const ui = useStore((s) => s.ui);
  const chats = useStore((s) => s.chats);
  const nav = useStore((s) => s.nav);
  const tabState = useStore((s) => s.tabState);
  const omni = useStore((s) => s.omni);
  const omniOpen = useStore((s) => s.omniOpen);
  const store = useStore.getState();
  const mode = MODE[ui.mode];
  const needsDot = ui.mode !== 'agents' && anyNeedsYou({ ui, chats });
  const filmDot = useMotion((s) => ui.mode !== 'motion' && s.items.some((item) => (item.type === 'permission' || item.type === 'choice') && !item.picked));
  useMotion((s) => s.film?.id);

  const onNew = (event: MouseEvent) => {
    if (ui.mode === 'ide') {
      const folderId = ui.active ?? ui.folderList[0];
      if (!folderId) {
        store.showToast('Add a folder first');
        return;
      }
      store.openOverlay({ kind: 'new-file', folderId });
    } else if (ui.mode === 'motion') {
      useMotion.getState().leave();
      setTimeout(() => document.getElementById('m-new')?.focus(), 60);
    } else if (ui.mode === 'browser') {
      store.newTab();
      setTimeout(() => document.getElementById('omni')?.focus(), 50);
    } else {
      const folderId = ui.active ?? ui.folderList[0];
      if (!folderId) {
        store.showToast('Add a folder first, then open agents in it');
        void store.addFolder();
        return;
      }
      store.openOverlay({ kind: 'picker', folderId, anchor: anchorRect(event.currentTarget) });
    }
  };

  const compact = ui.compact;
  const place = placeOf('sidebar');
  const view = useViewport();
  const peek = useStore((s) => s.sidebarPeek);
  const dragging = useStore((s) => s.slideDragging);
  // Floating and stashed (or on its way somewhere new), the panel is folded into its dot and takes no room.
  const tucked = compact && ((place.dock === 'float' && !peek) || dragging);

  return (
    <aside
      className={`sidebar ${compact ? 'slide-panel' : ''} ${compact && peek ? 'out' : ''} ${compact && dragging ? 'dragging' : ''} ${tucked ? 'tucked' : ''}`}
      id="sidebar"
      data-panel="sidebar"
      data-dock={compact ? place.dock : undefined}
      style={compact ? panelStyle('sidebar', place, view) : undefined}
      onPointerDown={(event) => {
        // Stashed on an edge, the sliver is a handle: click it to bring the panel out, drag it to move it.
        if (compact && !peek && place.dock !== 'float') {
          beginMove('sidebar', event, 'sliver');
        }
      }}
      onFocus={() => {
        if (compact) {
          void openPanel('sidebar');
        }
      }}
      onBlur={() => decide()}
    >
      {compact ? <SlideGrip panel="sidebar" onReset={() => store.resetSlideOver()} /> : null}
      <div
        className="side-top"
        onPointerDown={(event) => {
          if (compact && peek && !(event.target as Element).closest('button')) {
            beginMove('sidebar', event, 'panel');
          }
        }}
      >
        <button className="icon-btn" title="Menu" onClick={(event) => store.openOverlay({ kind: 'menu', anchor: anchorRect(event.currentTarget) })}>
          <Ic name="dots" />
        </button>
        <button className="icon-btn" title="Compact mode (Ctrl+B): the sidebar hides until you touch the left edge" onClick={store.toggleCompact}>
          <Ic name="sidebar" />
        </button>
        <span className="grow" />
        <button className="icon-btn" title="Back (Alt+←)" disabled={!canGo({ ui, nav, tabState }, -1)} onClick={store.navBack}>
          <Ic name="back" />
        </button>
        <button className="icon-btn" title="Forward (Alt+→)" disabled={!canGo({ ui, nav, tabState }, 1)} onClick={store.navForward}>
          <Ic name="forward" />
        </button>
        <button className="icon-btn" title="Reload (Ctrl+R)" onClick={store.reload}>
          <Ic name="reload" />
        </button>
      </div>
      <label className="search-wrap" id="search-wrap">
        <Ic name="search" />
        <input
          id="omni"
          value={omni}
          placeholder={ui.mode === 'browser' ? `Search ${SEARCH_ENGINES[ui.settings.searchEngine]?.name ?? 'Google'} or type a URL` : mode.placeholder}
          autoComplete="off"
          spellCheck={false}
          onFocus={() => store.setOmni(omni, true)}
          onBlur={() => useStore.getState().setOmni(useStore.getState().omni, false)}
          onChange={(event) => store.setOmni(event.target.value, true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              runOmni(0, event.altKey || event.ctrlKey);
            } else if (event.key === 'Escape') {
              store.setOmni('', false);
              event.currentTarget.blur();
            }
          }}
        />
        <kbd>Ctrl K</kbd>
      </label>
      {omniOpen ? <OmniResults /> : null}
      <div className="essentials">
        {ESSENTIALS.map((item) => (
          <button key={item.tab} className={`ess ${ui.chat.open && ui.chat.tab === item.tab ? 'on' : ''}`} title={`${item.title} (Ctrl+J)`} onClick={() => store.toggleDrawer(item.tab)}>
            <Brand name={item.icon} className="" />
          </button>
        ))}
      </div>
      <div className="mode-head">
        <Ic name={MODE_ICON[ui.mode]} />
        <span>{mode.name}</span>
      </div>
      <div className="mode-rule">
        {ui.mode === 'motion' ? <button onClick={() => void useMotion.getState().openFolder()}>Open a folder</button> : <button onClick={store.collapseAll}>Collapse all</button>}
      </div>
      <button className="new-row" id="new-btn" title={mode.newLabel} onClick={onNew}>
        <Ic name="plus" />
        <span>{mode.newLabel}</span>
      </button>
      <div className="tree" id="tree">
        {ui.mode === 'ide' ? <IdeTree /> : ui.mode === 'browser' ? <BrowserTree /> : ui.mode === 'motion' ? <FilmsTree /> : <AgentsTree />}
      </div>
      <div className="side-bottom">
        <button className="side-gear" id="settings-btn" title="Settings (Ctrl+,)" onClick={() => store.openOverlay({ kind: 'settings' })}>
          <Ic name="gear" />
        </button>
        <span className="side-sep" />
        <div className="modes" role="tablist" aria-label="Mode">
          {MODES.map((item, index) => (
            <button
              key={item.id}
              role="tab"
              aria-selected={item.id === ui.mode}
              className={`mode-btn ${index === 0 ? 'primary' : ''} ${item.id === ui.mode ? 'on' : ''}`}
              title={`${item.name} (Ctrl+${item.key})`}
              onClick={() => store.setMode(item.id)}
            >
              <Ic name={MODE_ICON[item.id]} />
              {(item.id === 'agents' && needsDot) || (item.id === 'motion' && filmDot) ? <span className="mode-dot" /> : null}
            </button>
          ))}
        </div>
        <span className="grow" />
        <button
          className="icon-btn"
          id="create-btn"
          title="New folder, agent, tab or file"
          onClick={(event) => store.openOverlay({ kind: 'create', anchor: anchorRect(event.currentTarget) })}
        >
          <Ic name="plus" />
        </button>
      </div>
      {compact ? <SlideHandles panel="sidebar" /> : null}
    </aside>
  );
}
