// Popovers (agent picker, menus, look), modals (settings, new file) and the toast.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { DockableWindow, UpdateState } from '@shared/types';
import { ACCENTS, AGENTS, PRESET_NAMES, PRESETS, WALLPAPERS } from '../catalog';
import { Brand, Ic } from '../icons';
import wordmark from '../assets/rout-wordmark.png';
import { ago, anchorRect, currentChat, folderById, isHidden, listedFolders, useStore, type Rect } from '../store';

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
    dock: (
      <button key="dock" className="menu-item" onClick={() => store.openOverlay({ kind: 'dock-picker' })}>
        <Ic name="dock" />
        Dock a window
      </button>
    ),
  };
  const base = mode === 'browser' ? ['browser', 'folder', 'agents', 'ide'] : mode === 'ide' ? ['ide', 'folder', 'agents', 'browser'] : ['agents', 'folder', 'browser', 'ide'];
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
        onClick={() => {
          store.closeOverlay();
          void store.importBookmarks();
        }}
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

/** Where updating stands, with the one thing you can do about it. */
function UpdateRow({ update }: { update: UpdateState | null }) {
  const store = useStore.getState();
  const check = () => {
    window.rout.updates
      .check()
      .then((state) => store.setUpdate(state))
      .catch(() => undefined);
  };
  let label = '';
  let tone = '';
  let detail = '';
  let action: ReactNode = null;
  switch (update?.status ?? 'off') {
    case 'off':
      detail = 'Installed copies update themselves from GitHub Releases';
      break;
    case 'idle':
      label = 'up to date';
      tone = 'ok';
      detail = 'Checks every few hours and installs when you restart';
      action = (
        <button className="btn small" onClick={check}>
          Check now
        </button>
      );
      break;
    case 'checking':
      label = 'checking…';
      break;
    case 'downloading':
      label = `downloading ${update?.next ?? ''}`;
      detail = 'It installs when you restart Rout';
      break;
    case 'ready':
      label = `${update?.next ?? 'update'} ready`;
      tone = 'ok';
      detail = 'Restart to install it, or it installs the next time Rout quits';
      action = (
        <button className="btn small primary" onClick={() => void window.rout.updates.install()}>
          Restart to update
        </button>
      );
      break;
    case 'error':
      label = "couldn't check";
      tone = 'no';
      detail = update?.error ?? '';
      action = (
        <button className="btn small" onClick={check}>
          Try again
        </button>
      );
      break;
  }
  return (
    <div className="avail">
      <Ic name="download" />
      <b>Updates</b>
      {label ? <span className={tone}>{label}</span> : null}
      <small title={detail}>{detail}</small>
      {action}
    </div>
  );
}

function Settings() {
  const hasKey = useStore((s) => s.hasAimlKey);
  const models = useStore((s) => s.aimlModels);
  const availability = useStore((s) => s.availability);
  const apps = useStore((s) => s.apps);
  const shields = useStore((s) => s.ui.browser.shields);
  const update = useStore((s) => s.update);
  const store = useStore.getState();
  const [key, setKey] = useState('');
  useEffect(() => {
    void store.refreshAvailability();
  }, []);
  return (
    <div className="modal-back" onMouseDown={() => store.closeOverlay()}>
      <div className="modal settings glass-strong" role="dialog" aria-label="Settings" onMouseDown={(event) => event.stopPropagation()}>
        <h3>Settings</h3>
        <p>Everything stays on this PC. Keys are encrypted with your Windows account.</p>
        <h4>Rout {update?.version ?? ''}</h4>
        <UpdateRow update={update} />
        <h4>Rout Chat · AIML API key</h4>
        <div className="field">
          <input type="password" placeholder={hasKey ? '•••••••• saved · paste a new key to replace it' : 'Paste your AIML API key'} value={key} onChange={(event) => setKey(event.target.value)} />
          <button
            className="btn small primary"
            disabled={!key.trim()}
            onClick={() => {
              void store.saveAimlKey(key);
              setKey('');
            }}
          >
            Save
          </button>
          {hasKey ? (
            <button className="btn small warn" onClick={() => void store.saveAimlKey('')}>
              Remove
            </button>
          ) : null}
        </div>
        <div className="modal-note">{hasKey ? `${models.length} models available on your key.` : 'Rout Chat uses the AIML API (OpenAI-compatible). Get a key at aimlapi.com.'}</div>
        <h4>Agents</h4>
        {AGENTS.map((agent) => {
          const info = availability?.[agent.id];
          return (
            <div key={agent.id} className="avail">
              <Brand name={agent.icon} className="agent-icon" />
              <b>{agent.name}</b>
              <span className={info?.available ? 'ok' : 'no'}>{info ? (info.available ? 'ready' : 'missing') : '…'}</span>
              <small title={info?.detail}>{info?.detail ?? 'checking…'}</small>
              {info?.available && agent.id !== 'gemini' && agent.id !== 'bob' ? (
                <button className="btn small" title="Opens a terminal with the agent's own sign-in" onClick={() => store.loginTerminal(agent.id)}>
                  Sign in
                </button>
              ) : null}
            </div>
          );
        })}
        <h4>Browser</h4>
        <div className="avail">
          <Ic name="shield" />
          <b>Shields</b>
          <span className={shields ? 'ok' : 'no'}>{shields ? 'on' : 'off'}</span>
          <small>Blocks ads and trackers in Rout's browser, ChatGPT and Gemini tabs</small>
          <button className="btn small" onClick={() => void store.toggleShields()}>
            {shields ? 'Turn off' : 'Turn on'}
          </button>
        </div>
        <div className="avail">
          <Ic name="bookmark" />
          <b>Bookmarks</b>
          <small>Copies bookmarks from Chrome and Brave (all profiles)</small>
          <button className="btn small" onClick={() => void store.importBookmarks()}>
            Import
          </button>
        </div>
        <h4>Desktop apps found</h4>
        <div className="chips">
          {apps.length ? (
            apps.map((app) => (
              <span key={app.id} className="file-chip">
                <Brand name={app.icon} app={app.id} className="" />
                {app.name}
              </span>
            ))
          ) : (
            <span className="muted">None of the known apps were found in the Start menu.</span>
          )}
        </div>
        <div className="modal-actions">
          <button className="btn primary" onClick={() => store.closeOverlay()}>
            Done
          </button>
        </div>
      </div>
    </div>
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

export function Overlays() {
  const overlay = useStore((s) => s.overlay);
  const closeOverlay = useStore((s) => s.closeOverlay);
  if (!overlay) {
    return null;
  }
  if (overlay.kind === 'settings') {
    return <Settings />;
  }
  if (overlay.kind === 'new-file') {
    return <NewFile folderId={overlay.folderId} />;
  }
  if (overlay.kind === 'dock-picker') {
    return <DockPicker />;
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
  const [shown, setShown] = useState<{ text: string; id: number } | null>(null);
  useEffect(() => {
    if (toast) {
      setShown(toast);
    }
  }, [toast]);
  return <div className={`toast glass-strong ${toast ? 'show' : ''}`}>{shown?.text}</div>;
}
