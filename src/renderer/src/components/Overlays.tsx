// Popovers (agent picker, menus, look), modals (settings, new file) and the toast.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { BookmarkProfile, DockableWindow, ProjectContext } from '@shared/types';
import { ACCENTS, AGENTS, PRESET_NAMES, PRESETS, WALLPAPERS } from '../catalog';
import { Brand, Ic } from '../icons';
import wordmark from '../assets/rout-wordmark.png';
import { SettingsPanel } from './Settings';
import { UsagePanel } from './Usage';
import { ago, anchorRect, currentChat, folderById, isHidden, listedFolders, recentTurns, useStore, type Rect } from '../store';
import { useMotion } from '../motion/store';

type Placement = 'right' | 'above' | 'below';

function Popover({ anchor, placement, className, children }: { anchor: Rect; placement: Placement; className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    let left: number;
    let top: number;
    if (placement === 'below') {
      left = anchor.right - width;
      top = anchor.bottom + 8;
    } else if (placement === 'above') {
      left = anchor.left;
      top = anchor.top - height - 8;
    } else {
      left = anchor.right + 12;
      top = anchor.top - 4;
    }
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    top = Math.max(8, Math.min(top, window.innerHeight - height - 8));
    setPosition({ left, top });
  }, [anchor, placement]);
  return (
    <div
      ref={ref}
      className={`popover glass-strong ${className}`}
      style={position ? { left: position.left, top: position.top } : { left: -9999, top: -9999 }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
}

function Picker({ folderId, anchor }: { folderId: string; anchor: Rect }) {
  const ui = useStore((s) => s.ui);
  const chats = useStore((s) => s.chats);
  const availability = useStore((s) => s.availability);
  const store = useStore.getState();
  const folder = folderById({ ui }, folderId);
  if (!folder) {
    return null;
  }
  const opened = ui.open[folder.id] ?? [];
  return (
    <Popover anchor={anchor} placement="right" className="picker">
      <div className="pop-title">New agent in</div>
      <div className="pop-folders">
        {listedFolders({ ui }).map((item) => (
          <button key={item.id} className={`fchip ${item.id === folderId ? 'on' : ''}`} onClick={() => store.openOverlay({ kind: 'picker', folderId: item.id, anchor })}>
            <Ic name="folder" />
            {item.name}
          </button>
        ))}
      </div>
      {AGENTS.filter((agent) => ui.plugins.agents[agent.id] !== false).map((agent) => {
        const chat = currentChat({ ui, chats }, folder.id, agent.id);
        const isOpen = opened.includes(agent.id);
        const hasPrevious = Boolean(chat && chat.messages.length);
        const info = availability?.[agent.id];
        const missing = info?.available === false;
        const hint = missing
          ? `not installed · ${info?.detail ?? ''}`
          : isOpen
            ? isHidden({ ui }, folder.id, agent.id)
              ? 'open here · pane hidden, click to show'
              : 'open in this folder'
            : hasPrevious && chat
              ? `resumes “${chat.title}” · ${ago(chat.updated)}`
              : `${agent.product} · starts in ${folder.name}`;
        const cls = missing ? 'is-missing' : isOpen ? 'is-open' : hasPrevious ? 'has-prev' : '';
        return (
          <button key={agent.id} className={`pop-item ${cls}`} onClick={() => store.openAgent(folder.id, agent.id)}>
            <Brand name={agent.icon} className="" />
            <span>
              <b>{agent.name}</b>
              <small>{hint}</small>
            </span>
          </button>
        );
      })}
      <div className="pop-foot">Desktop apps sit in the tray, top right.</div>
    </Popover>
  );
}

function CreateMenu({ anchor }: { anchor: Rect }) {
  const mode = useStore((s) => s.ui.mode);
  const ui = useStore((s) => s.ui);
  const store = useStore.getState();
  const newAgent = () => {
    const folderId = ui.active ?? ui.folderList[0];
    if (!folderId) {
      store.closeOverlay();
      store.showToast('Add a folder first');
      void store.addFolder();
      return;
    }
    store.openOverlay({ kind: 'picker', folderId, anchor: anchorRect(document.getElementById('new-btn')) });
  };
  const items: Record<string, ReactNode> = {
    agents: (
      <button key="agents" className="menu-item" onClick={newAgent}>
        <Ic name="bot" />
        New agent<kbd>Ctrl N</kbd>
      </button>
    ),
    folder: (
      <button
        key="folder"
        className="menu-item"
        onClick={() => {
          store.closeOverlay();
          void store.addFolder();
        }}
      >
        <Ic name="folder" />
        New folder<kbd>Ctrl O</kbd>
      </button>
    ),
    browser: (
      <button
        key="browser"
        className="menu-item"
        onClick={() => {
          store.closeOverlay();
          store.newTab();
        }}
      >
        <Ic name="globe" />
        New tab<kbd>Ctrl T</kbd>
      </button>
    ),
    ide: (
      <button
        key="ide"
        className="menu-item"
        onClick={() => {
          const folderId = ui.active ?? ui.folderList[0];
          if (!folderId) {
            store.closeOverlay();
            store.showToast('Add a folder first');
            return;
          }
          store.openOverlay({ kind: 'new-file', folderId });
        }}
      >
        <Ic name="code" />
        New file
      </button>
    ),
    film: (
      <button
        key="film"
        className="menu-item"
        onClick={() => {
          store.closeOverlay();
          store.setMode('motion');
          useMotion.getState().leave();
        }}
      >
        <Ic name="motion" size={18} />
        New film
      </button>
    ),
    dock: (
      <button key="dock" className="menu-item" onClick={() => store.openOverlay({ kind: 'dock-picker' })}>
        <Ic name="dock" />
        Dock a window
      </button>
    ),
  };
  const base =
    mode === 'motion'
      ? ['film', 'folder', 'agents', 'browser']
      : mode === 'browser'
        ? ['browser', 'folder', 'agents', 'ide']
        : mode === 'ide'
          ? ['ide', 'folder', 'agents', 'browser']
          : ['agents', 'folder', 'browser', 'film'];
  const order = useStore.getState().dockAvailable ? [...base, 'dock'] : base;
  return (
    <Popover anchor={anchor} placement="above" className="menu">
      {order.map((key, index) => (
        <div key={key}>
          {index === 2 ? <div className="menu-sep" /> : null}
          {items[key]}
        </div>
      ))}
    </Popover>
  );
}

function AppMenu({ anchor }: { anchor: Rect }) {
  const store = useStore.getState();
  const hasKey = useStore((s) => s.hasAimlKey);
  const apps = useStore((s) => s.apps);
  const compact = useStore((s) => s.ui.compact);
  return (
    <Popover anchor={anchor} placement="right" className="menu">
      <div className="menu-usage">
        <img className="menu-mark" src={wordmark} alt="Rout" />
        0.1 · {hasKey ? 'AIML key added' : 'no AIML key yet'}
        <br />
        {apps.length} desktop apps found
      </div>
      <button className="menu-item" onClick={() => store.openTools('library')}>
        <Ic name="library" />
        Library
      </button>
      <button className="menu-item" onClick={() => store.openTools('plugins')}>
        <Ic name="puzzle" />
        Plugins
      </button>
      <button className="menu-item" onClick={() => store.openOverlay({ kind: 'usage' })}>
        <Ic name="gauge" />
        Usage & accounts
      </button>
      <button className="menu-item" onClick={() => store.openOverlay({ kind: 'settings' })}>
        <Ic name="gear" />
        Settings
      </button>
      <button className="menu-item" onClick={() => store.openOverlay({ kind: 'theme', anchor: anchorRect(document.getElementById('theme-btn')) })}>
        <Ic name="palette" />
        Customize the look
      </button>
      <div className="menu-sep" />
      <button
        className="menu-item"
        onClick={() => {
          store.closeOverlay();
          void store.addFolder();
        }}
      >
        <Ic name="folder" />
        Add folder<kbd>Ctrl O</kbd>
      </button>
      <button
        className="menu-item"
        onClick={() => store.openOverlay({ kind: 'bookmarks' })}
      >
        <Ic name="bookmark" />
        Import Chrome & Brave bookmarks
      </button>
      <button
        className="menu-item"
        onClick={() => {
          store.closeOverlay();
          store.toggleCompact();
        }}
      >
        <Ic name="sidebar" />
        Compact sidebar<kbd>Ctrl B</kbd>
      </button>
      {compact ? (
        <button
          className="menu-item"
          onClick={() => {
            store.closeOverlay();
            store.resetSlideOver();
          }}
        >
          <Ic name="reload" />
          Put the sidebar back
        </button>
      ) : null}
    </Popover>
  );
}

async function downscale(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 2560 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function ThemePanel({ anchor }: { anchor: Rect }) {
  const theme = useStore((s) => s.ui.theme);
  const custom = useStore((s) => s.customWallpaper);
  const store = useStore.getState();
  return (
    <Popover anchor={anchor} placement="below" className="theme-panel">
      <div className="theme-title">
        <b>Appearance</b>
        <span className="muted">{PRESET_NAMES[theme.preset] ?? 'Custom'}</span>
      </div>
      <h4>Presets</h4>
      <div className="presets">
        {Object.entries(PRESETS).map(([id, preset]) => (
          <button key={id} className={`preset ${theme.preset === id ? 'on' : ''}`} style={{ backgroundImage: WALLPAPERS[preset.wallpaper].css }} onClick={() => store.setPreset(id)}>
            <span className="preset-glass" style={{ background: `rgba(${preset.tint}, ${preset.glass})` }} />
            <span className="preset-name">{PRESET_NAMES[id]}</span>
          </button>
        ))}
      </div>
      <h4>Wallpaper</h4>
      <div className="walls">
        {Object.entries(WALLPAPERS).map(([id, wall]) => (
          <button key={id} className={`wall ${theme.wallpaper === id ? 'on' : ''}`} title={wall.name} style={{ backgroundImage: wall.css }} onClick={() => store.updateTheme({ wallpaper: id })} />
        ))}
        {custom ? (
          <button
            className={`wall ${theme.wallpaper === 'custom' ? 'on' : ''}`}
            title="Your image"
            style={{ backgroundImage: `url("${custom}")` }}
            onClick={() => store.updateTheme({ wallpaper: 'custom' })}
          />
        ) : null}
        <label className="wall add" title="Use your own image">
          <Ic name="image" />
          <input
            type="file"
            accept="image/*"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                downscale(file)
                  .then((dataUrl) => store.setCustomWallpaper(dataUrl))
                  .catch(() => store.showToast("Couldn't read that image"));
              }
              event.target.value = '';
            }}
          />
        </label>
      </div>
      <h4>Accent</h4>
      <div className="swatches">
        {ACCENTS.map((color) => (
          <button
            key={color}
            className={`swatch ${theme.accent.toLowerCase() === color ? 'on' : ''}`}
            style={{ background: color }}
            title={color}
            onClick={() => store.updateTheme({ accent: color })}
          />
        ))}
        <label className="swatch custom" title="Any colour">
          <input type="color" value={theme.accent} onChange={(event) => store.updateTheme({ accent: event.target.value })} />
        </label>
      </div>
      <h4>Glass</h4>
      <div className="slider-row">
        <span>Opacity</span>
        <input type="range" min={0.2} max={0.95} step={0.01} value={theme.glass} onChange={(event) => store.updateTheme({ glass: Number(event.target.value) })} />
        <span className="val">{Math.round(theme.glass * 100)}%</span>
      </div>
      <div className="slider-row">
        <span>Blur</span>
        <input type="range" min={0} max={48} step={1} value={theme.blur} onChange={(event) => store.updateTheme({ blur: Number(event.target.value) })} />
        <span className="val">{theme.blur}px</span>
      </div>
      <div className="slider-row">
        <span>Dim</span>
        <input type="range" min={0} max={0.7} step={0.01} value={theme.dim} onChange={(event) => store.updateTheme({ dim: Number(event.target.value) })} />
        <span className="val">{Math.round(theme.dim * 100)}%</span>
      </div>
    </Popover>
  );
}

function NewFile({ folderId }: { folderId: string }) {
  const folder = useStore((s) => folderById(s, folderId));
  const store = useStore.getState();
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  if (!folder) {
    return null;
  }
  const create = () => {
    if (name.trim()) {
      void store.createFile(folderId, name.trim());
    }
  };
  return (
    <div className="modal-back" onMouseDown={() => store.closeOverlay()}>
      <div className="modal glass-strong" role="dialog" aria-label="New file" onMouseDown={(event) => event.stopPropagation()}>
        <h3>New file in {folder.name}</h3>
        <p>A path inside the folder, like notes/idea.md. Folders are created as needed.</p>
        <input
          ref={inputRef}
          type="text"
          placeholder="src/new-file.ts"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              create();
            }
          }}
        />
        <div className="modal-actions" style={{ marginTop: 14 }}>
          <button className="btn" onClick={() => store.closeOverlay()}>
            Cancel
          </button>
          <button className="btn primary" disabled={!name.trim()} onClick={create}>
            Create
          </button>
        </div>
      </div>
    </div>
  );
}


function DockPicker() {
  const store = useStore.getState();
  const [windows, setWindows] = useState<DockableWindow[] | null>(null);
  const load = () => {
    setWindows(null);
    window.rout.dock
      .windows()
      .then((list: DockableWindow[]) => setWindows(list))
      .catch(() => setWindows([]));
  };
  useEffect(load, []);
  return (
    <div className="modal-back" onMouseDown={() => store.closeOverlay()}>
      <div className="modal dock-picker glass-strong" role="dialog" aria-label="Dock a window" onMouseDown={(event) => event.stopPropagation()}>
        <h3>Dock a window</h3>
        <p>Pick any open window. It moves inside Rout, follows it around, and goes back to normal when you pop it out or close Rout.</p>
        <div className="window-list">
          {windows === null ? <div className="muted">Looking…</div> : null}
          {windows && !windows.length ? <div className="muted">No other windows are open.</div> : null}
          {(windows ?? []).map((item) => (
            <button key={item.hwnd} className="window-row" onClick={() => void store.dockWindow(item.hwnd, item.title)}>
              <Ic name="window" />
              <span className="window-title">{item.title}</span>
              <small>{item.exe}</small>
            </button>
          ))}
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={load}>
            <Ic name="reload" size={14} />
            Refresh
          </button>
          <button className="btn" onClick={() => store.closeOverlay()}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

/** Pick which Chrome / Brave profiles to take bookmarks from: each with its picture, name, account and count. */
function BookmarkImport() {
  const store = useStore.getState();
  const imported = useStore((s) => s.ui.browser.bookmarks);
  const [profiles, setProfiles] = useState<BookmarkProfile[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(imported.map((group) => group.id)));
  useEffect(() => {
    window.rout.browser
      .bookmarkProfiles()
      .then((list: BookmarkProfile[]) => {
        setProfiles(list);
        const withBookmarks = list.filter((profile) => profile.count > 0);
        if (!imported.length && withBookmarks.length === 1) {
          setPicked(new Set([withBookmarks[0].id]));
        }
      })
      .catch(() => setProfiles([]));
  }, []);
  const toggle = (id: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  const browsers = [...new Set((profiles ?? []).map((profile) => profile.browserName))];
  const chosen = (profiles ?? []).filter((profile) => picked.has(profile.id) && profile.count > 0);
  const total = chosen.reduce((sum, profile) => sum + profile.count, 0);
  const removing = imported.length > 0 && !chosen.length;
  return (
    <div className="modal-back" onMouseDown={() => store.closeOverlay()}>
      <div className="modal bookmark-import glass-strong" role="dialog" aria-label="Import bookmarks" onMouseDown={(event) => event.stopPropagation()}>
        <h3>Import bookmarks</h3>
        <p>Pick the profiles to bring bookmarks from. Import again any time to pick differently.</p>
        <div className="profile-list">
          {profiles === null ? <div className="muted">Looking for Chrome and Brave profiles…</div> : null}
          {profiles && !profiles.length ? <div className="muted">No Chrome or Brave profiles on this PC.</div> : null}
          {browsers.map((browserName) => (
            <section key={browserName}>
              <h4>{browserName}</h4>
              <div className="profile-group">
                {(profiles ?? [])
                  .filter((profile) => profile.browserName === browserName)
                  // Profiles with bookmarks first, in the browser's own order.
                  .sort((a, b) => Number(b.count > 0) - Number(a.count > 0))
                  .map((profile) => {
                    const empty = profile.count === 0;
                    const on = picked.has(profile.id) && !empty;
                    return (
                      <button
                        key={profile.id}
                        className={`profile-row ${on ? 'on' : ''} ${empty ? 'no-marks' : ''}`}
                        role="checkbox"
                        aria-checked={on}
                        disabled={empty}
                        onClick={() => toggle(profile.id)}
                      >
                        <span className="check">
                          <Ic name="check" size={13} />
                        </span>
                        {profile.avatar ? (
                          <img className="avatar" src={profile.avatar} alt="" />
                        ) : (
                          <span className="avatar initial" style={{ background: profile.color ?? undefined }}>
                            {profile.name.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <span className="who">
                          <b>{profile.name}</b>
                          {profile.email ? <small>{profile.email}</small> : null}
                        </span>
                        <span className="count">{empty ? 'no bookmarks' : `${profile.count} bookmarks`}</span>
                      </button>
                    );
                  })}
              </div>
            </section>
          ))}
        </div>
        <div className="modal-actions">
          <span className="muted small grow">{chosen.length ? `${total} bookmarks from ${chosen.length} ${chosen.length === 1 ? 'profile' : 'profiles'}` : ''}</span>
          <button className="btn" onClick={() => store.closeOverlay()}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!profiles || (!chosen.length && !removing)}
            onClick={() => {
              store.closeOverlay();
              void store.importBookmarks(chosen.map((profile) => profile.id));
            }}
          >
            {removing ? 'Remove bookmarks' : 'Import'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ContextPreview({ folderId, chat, query }: { folderId: string; chat: string; query: string }) {
  const folder = useStore((s) => folderById(s, folderId));
  const automatic = useStore((s) => s.ui.settings.shareContext && s.ui.settings.projectBriefs.includes(folder?.path ?? ''));
  const [question, setQuestion] = useState(query);
  const [submitted, setSubmitted] = useState({ text: query });
  const [result, setResult] = useState<ProjectContext | null>();
  const [copied, setCopied] = useState(false);
  const store = useStore.getState();
  useEffect(() => {
    if (!folder || !submitted.text.trim()) {
      return;
    }
    let active = true;
    const recent = recentTurns(useStore.getState(), folderId, chat);
    setResult(undefined);
    setCopied(false);
    window.rout.agents.context(folder.path, { query: submitted.text, chat, recent })
      .then((reply) => {
        if (active) {
          setResult(reply);
        }
      })
      .catch(() => {
        if (active) {
          setResult(null);
        }
      });
    return () => {
      active = false;
    };
  }, [folder, folderId, chat, submitted]);
  if (!folder) {
    return null;
  }
  const rows = result?.brief.rows ?? [];
  const copy = async () => {
    if (result?.prompt) {
      try {
        await navigator.clipboard.writeText(result.prompt);
        setCopied(true);
      } catch {
        store.showToast('Could not copy the project context.');
      }
    }
  };
  const summary = !submitted.text.trim() ? 'Preview stays local. Nothing is sent or saved.'
    : result === undefined ? 'Looking through this project…'
      : result === null ? 'The local context helper is unavailable.'
        : result.brief.ambiguous ? 'More than one possibility · clarify before acting'
          : rows.length ? `${rows.length} ${rows.length === 1 ? 'excerpt' : 'excerpts'} · newest first` : 'No matching excerpts';
  return (
    <div className="modal-back" onMouseDown={store.closeOverlay}>
      <section className="modal glass-strong context-preview" role="dialog" aria-label="Project context" onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <h3>Project context</h3>
          <span title={folder.path}>{folder.name}</span>
          <button aria-label="Close" onClick={store.closeOverlay}><Ic name="close" /></button>
        </header>
        <form onSubmit={(event) => { event.preventDefault(); setSubmitted({ text: question }); }}>
          <input
            type="text"
            autoFocus
            aria-label="Context question"
            placeholder="What are you about to ask?"
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value);
              setSubmitted({ text: '' });
              setResult(undefined);
              setCopied(false);
            }}
          />
          <button className="btn" disabled={!question.trim()}>{result ? 'Refresh' : 'Preview'}</button>
        </form>
        <div role="status">{summary}{result?.brief.partial ? ' · Partial context' : ''}</div>
        <div className="context-list">
          {rows.map((row, i) => {
            const agent = AGENTS.find((a) => a.id === row.source);
            const live = row.kind.startsWith('In progress');
            return (
              <article key={i} className={live ? 'live' : ''}>
                <header title={[row.chat, row.message].filter(Boolean).join(' · ')}>
                  {agent ? <Brand name={agent.icon} /> : null}
                  <b>{live ? 'In progress' : row.kind === 'User' ? 'You' : row.kind}</b>
                  <span>{agent?.name ?? row.source}</span>
                  <small>{row.via === 'Same symbol' ? 'Linked by code' : row.via}</small>
                  {row.at > 0 ? <small>{ago(row.at)}</small> : null}
                </header>
                <p>{row.text}</p>
              </article>
            );
          })}
        </div>
        <div className="modal-actions">
          <span>{automatic ? 'Auto refreshes on send in Rout chats.' : 'Automatic context is off for this folder.'} Desktop apps use a copy.</span>
          <button className="btn primary" disabled={!rows.length} onClick={copy}><Ic name="copy" size={14} />{copied ? 'Copied' : 'Copy context'}</button>
        </div>
      </section>
    </div>
  );
}

export function Overlays() {
  const overlay = useStore((s) => s.overlay);
  const closeOverlay = useStore((s) => s.closeOverlay);
  if (!overlay) {
    return null;
  }
  if (overlay.kind === 'context') {
    return <ContextPreview key={`${overlay.folderId}/${overlay.chat}`} {...overlay} />;
  }
  if (overlay.kind === 'settings') {
    return <SettingsPanel section={overlay.section} />;
  }
  if (overlay.kind === 'new-file') {
    return <NewFile folderId={overlay.folderId} />;
  }
  if (overlay.kind === 'dock-picker') {
    return <DockPicker />;
  }
  if (overlay.kind === 'bookmarks') {
    return <BookmarkImport />;
  }
  if (overlay.kind === 'usage') {
    return <UsagePanel />;
  }
  return (
    <>
      <div className="overlay-back" onMouseDown={closeOverlay} />
      {overlay.kind === 'picker' ? <Picker folderId={overlay.folderId} anchor={overlay.anchor} /> : null}
      {overlay.kind === 'create' ? <CreateMenu anchor={overlay.anchor} /> : null}
      {overlay.kind === 'menu' ? <AppMenu anchor={overlay.anchor} /> : null}
      {overlay.kind === 'theme' ? <ThemePanel anchor={overlay.anchor} /> : null}
    </>
  );
}

export function Toast() {
  const toast = useStore((s) => s.toast);
  const [shown, setShown] = useState<{ text: string; id: number; action?: string } | null>(null);
  useEffect(() => {
    if (toast) {
      setShown(toast);
    }
  }, [toast]);
  return (
    <div className={`toast glass-strong ${toast ? 'show' : ''} ${shown?.action ? 'with-action' : ''}`}>
      <span>{shown?.text}</span>
      {shown?.action ? (
        <button className="toast-action" onClick={() => useStore.getState().runToastAction()}>
          {shown.action}
        </button>
      ) : null}
    </div>
  );
}
