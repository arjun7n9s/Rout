// Settings: everything you can change about Rout, by category. Opens from the gear at the bottom of the sidebar
// (or Ctrl+,). Each switch here does something real; the main process gets the parts it acts on (see store.setSetting).
import { useEffect, useState, type ReactNode } from 'react';
import type { SearchEngine, UpdateState } from '@shared/types';
import { AGENTS, APPS, PRESET_NAMES, PRESETS, SEARCH_ENGINES } from '../catalog';
import { Brand, Ic, type IconName } from '../icons';
import wordmark from '../assets/rout-wordmark.png';
import { anchorRect, DEFAULT_SHELF_PLACE, DEFAULT_SLIDE_OVER, useStore } from '../store';

const SECTIONS: Array<{ id: string; name: string; icon: IconName }> = [
  { id: 'general', name: 'General', icon: 'gear' },
  { id: 'appearance', name: 'Appearance', icon: 'palette' },
  { id: 'docked', name: 'Docked apps', icon: 'dock' },
  { id: 'agents', name: 'Agents', icon: 'bot' },
  { id: 'browser', name: 'Browser', icon: 'globe' },
  { id: 'chat', name: 'Chat', icon: 'chat' },
  { id: 'apps', name: 'Desktop apps', icon: 'window' },
  { id: 'shortcuts', name: 'Shortcuts', icon: 'key' },
  { id: 'about', name: 'About & updates', icon: 'help' },
];

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl K', 'Search chats, files and the web'],
  ['Ctrl 1 · 2 · 3', 'Agents, IDE, Browser'],
  ['Ctrl N', 'New agent in the current folder'],
  ['Ctrl O', 'Add a folder'],
  ['Ctrl T', 'New browser tab'],
  ['Ctrl L', 'Edit the address (in the browser)'],
  ['Ctrl W', 'Close the tab or file'],
  ['Ctrl S', 'Save the file (in the IDE)'],
  ['Ctrl J', 'Chat drawer'],
  ['Ctrl B', 'Compact sidebar'],
  ['Ctrl Shift B', 'Side panel: library, plugins, docked apps'],
  ['Ctrl Shift U', 'Usage & accounts'],
  ['Ctrl R · F5', 'Reload the page'],
  ['Alt ← · Alt →', 'Back, forward'],
  ['Ctrl ,', 'Settings'],
  ['Esc', 'Close menus and dialogs'],
  ['F12', 'Developer tools'],
];

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="set-group">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

function Row({ title, detail, children }: { title: string; detail?: ReactNode; children?: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-text">
        <b>{title}</b>
        {detail ? <small>{detail}</small> : null}
      </div>
      {children}
    </div>
  );
}

function Toggle({ on, onChange, disabled = false, label }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      className={`switch ${on ? 'on' : ''} ${disabled ? 'locked' : ''}`}
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
    />
  );
}

function Choice<T extends string | number>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button key={String(option.value)} role="radio" aria-checked={option.value === value} className={option.value === value ? 'on' : ''} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

function General() {
  const settings = useStore((s) => s.ui.settings);
  const store = useStore.getState();
  const [login, setLogin] = useState<{ supported: boolean; enabled: boolean } | null>(null);
  useEffect(() => {
    window.rout.settings
      .loginItem()
      .then(setLogin)
      .catch(() => setLogin({ supported: false, enabled: false }));
  }, []);
  return (
    <>
      <Group title="Startup">
        <Row
          title="Start Rout when you sign in to Windows"
          detail={login && !login.supported ? 'Available in the installed app' : 'Your folders, agents and chats are there when you sit down'}
        >
          <Toggle
            label="Start with Windows"
            on={Boolean(login?.enabled)}
            disabled={!login?.supported}
            onChange={(on) => {
              window.rout.settings
                .loginItem(on)
                .then(setLogin)
                .catch(() => undefined);
            }}
          />
        </Row>
      </Group>
      <Group title="While agents work">
        <Row title="Notify me when an agent finishes or needs me" detail="A Windows notification, only while Rout isn't the window in front">
          <Toggle label="Notifications" on={settings.notify} onChange={(notify) => store.setSetting({ notify })} />
        </Row>
        <Row title="Ask before quitting while an agent is working" detail="Quitting stops them. Their chats are kept.">
          <Toggle label="Ask before quitting" on={settings.confirmQuit} onChange={(confirmQuit) => store.setSetting({ confirmQuit })} />
        </Row>
      </Group>
    </>
  );
}

function Appearance() {
  const settings = useStore((s) => s.ui.settings);
  const theme = useStore((s) => s.ui.theme);
  const compact = useStore((s) => s.ui.compact);
  const slideOver = useStore((s) => s.ui.slideOver);
  const moved = JSON.stringify(slideOver) !== JSON.stringify(DEFAULT_SLIDE_OVER);
  const shelfPlace = useStore((s) => s.ui.shelf.place);
  const shelfMoved = JSON.stringify(shelfPlace) !== JSON.stringify(DEFAULT_SHELF_PLACE);
  const store = useStore.getState();
  return (
    <>
      <Group title="Theme">
        <div className="preset-chips">
          {Object.keys(PRESETS).map((id) => (
            <button key={id} className={`preset-chip ${theme.preset === id ? 'on' : ''}`} onClick={() => store.setPreset(id)}>
              <span className="dot" style={{ background: PRESETS[id].accent }} />
              {PRESET_NAMES[id]}
            </button>
          ))}
        </div>
        <Row title="Wallpaper, accent, glass and blur" detail="Fine-tune a theme, or use a wallpaper of your own">
          <button
            className="btn small"
            onClick={() => store.openOverlay({ kind: 'theme', anchor: anchorRect(document.getElementById('theme-btn')) })}
          >
            <Ic name="palette" size={14} />
            Customize
          </button>
        </Row>
      </Group>
      <Group title="Layout">
        <Row title="Interface size">
          <Choice
            label="Interface size"
            value={settings.zoom}
            options={[
              { value: 0.9, label: '90%' },
              { value: 1, label: '100%' },
              { value: 1.1, label: '110%' },
              { value: 1.25, label: '125%' },
            ]}
            onChange={(zoom) => store.setSetting({ zoom })}
          />
        </Row>
        <Row title="Compact sidebar" detail="The sidebar tucks away and slides out when the pointer rests on it (Ctrl+B)">
          <Toggle label="Compact sidebar" on={compact} onChange={() => store.toggleCompact()} />
        </Row>
        <Row
          title="Compact sidebar position and size"
          detail="Drag it by its top bar: onto the left or right edge to tuck it in there, anywhere else to keep it as a dot. Its far side and bottom resize it."
        >
          <button className="btn small" disabled={!moved} onClick={() => store.resetSlideOver()}>
            <Ic name="reload" size={14} />
            Reset
          </button>
        </Row>
        <Row title="Shelf" detail="A place on the right edge to drop files, images, links and text from anywhere, and drag them out again">
          <Toggle label="Shelf" on={settings.shelf !== false} onChange={() => store.setSetting({ shelf: settings.shelf === false })} />
        </Row>
        <Row title="Shelf position and size" detail="It docks like the compact sidebar: drag it by its grip onto either edge, or anywhere to keep it as a dot.">
          <button className="btn small" disabled={!shelfMoved} onClick={() => store.resetShelfPlace()}>
            <Ic name="reload" size={14} />
            Reset
          </button>
        </Row>
      </Group>
    </>
  );
}

function DockedApps() {
  const settings = useStore((s) => s.ui.settings);
  const store = useStore.getState();
  return (
    <>
      <Group title="When Rout closes">
        <Row
          title="Docked apps"
          detail={
            settings.docksOnQuit === 'close'
              ? 'They close with Rout. One that asks about unsaved work is handed back first, so you can answer it.'
              : 'They stay open as their own windows, minimized to the taskbar.'
          }
        >
          <Choice
            label="Docked apps when Rout closes"
            value={settings.docksOnQuit}
            options={[
              { value: 'keep', label: 'Keep them open' },
              { value: 'close', label: 'Close them' },
            ]}
            onChange={(docksOnQuit) => store.setSetting({ docksOnQuit })}
          />
        </Row>
        <Row title="Dock them again when Rout starts" detail="Windows still open from last time go back to their tabs and panes">
          <Toggle label="Dock again on start" on={settings.redock} onChange={(redock) => store.setSetting({ redock })} />
        </Row>
      </Group>
      <Group title="While you work">
        <Row
          title="Bring in new windows a docked app opens"
          detail="Cursor's agent window, a browser's new window: they open next to the window they came from instead of on the desktop"
        >
          <Toggle label="Bring in new windows" on={settings.adoptWindows} onChange={(adoptWindows) => store.setSetting({ adoptWindows })} />
        </Row>
        <Row title="Dock a window that's already open" detail="Any app window on your desktop can live in Rout">
          <button className="btn small" onClick={() => store.openOverlay({ kind: 'dock-picker' })}>
            <Ic name="dock" size={14} />
            Choose a window
          </button>
        </Row>
      </Group>
    </>
  );
}

function Agents() {
  const availability = useStore((s) => s.availability);
  const plugins = useStore((s) => s.ui.plugins.agents);
  const shareContext = useStore((s) => s.ui.settings.shareContext !== false);
  const folder = useStore((s) => s.ui.folders.find((f) => f.id === s.ui.active));
  const approved = useStore((s) => s.ui.settings.projectBriefs);
  const webReader = useStore((s) => s.ui.settings.webReader === true);
  const store = useStore.getState();
  return (
    <>
      <Group title="Working together">
        <Row
          title="Share context between agents"
          detail="Agents in a folder can read its brief, decisions and tasks, look up each other's chats there, leave notes, and see what's on your shelf. Counts for chats you start from now on."
        >
          <Toggle label="Share context between agents" on={shareContext} onChange={(on) => store.setSetting({ shareContext: on })} />
        </Row>
        {shareContext && folder ? (
          <Row
            title={`Project continuity · ${folder.name}`}
            detail="Send relevant excerpts from this folder’s chats and memory to the selected agent’s provider with each prompt. Review them with Context in the composer."
          >
            <Toggle
              label="Project continuity"
              on={approved.includes(folder.path)}
              onChange={(on) => store.setSetting({ projectBriefs: on ? [...approved, folder.path] : approved.filter((p) => p !== folder.path) })}
            />
          </Row>
        ) : null}
        <Row
          title="Fast web reader (experimental)"
          detail="Agents can read up to a dozen public web pages at once, as plain text, in a second or two and without a browser. It never sees your sign-ins or files. Its encryption is new and hasn't been audited. Counts for chats you start from now on."
        >
          <Toggle label="Fast web reader" on={webReader} onChange={(on) => store.setSetting({ webReader: on })} />
        </Row>
      </Group>
      <Group title="Agents">
        {AGENTS.map((agent) => {
          const info = availability?.[agent.id];
          return (
            <div key={agent.id} className="set-row set-item">
              <Brand name={agent.icon} className="set-icon" />
              <div className="set-text">
                <b>
                  {agent.name}
                  <span className={`state ${info ? (info.available ? 'ok' : 'no') : ''}`}>{info ? (info.available ? 'ready' : 'not installed') : 'checking…'}</span>
                </b>
                <small title={info?.detail}>{info?.detail ?? agent.product}</small>
              </div>
              {info?.available && agent.id !== 'gemini' && agent.id !== 'bob' ? (
                <button className="btn small" title="Opens a terminal with the agent's own sign-in" onClick={() => store.loginTerminal(agent.id)}>
                  Sign in
                </button>
              ) : null}
              <Toggle
                label={`Show ${agent.name} in the agent picker`}
                on={plugins[agent.id] !== false}
                onChange={() => store.togglePlugin('agents', agent.id)}
              />
            </div>
          );
        })}
        <div className="set-actions">
          <span className="muted small">The switch shows or hides an agent in the New agent picker.</span>
          <button className="btn small" onClick={() => void store.refreshAvailability()}>
            <Ic name="reload" size={14} />
            Check again
          </button>
        </div>
      </Group>
    </>
  );
}

function Browser() {
  const settings = useStore((s) => s.ui.settings);
  const shields = useStore((s) => s.ui.browser.shields);
  const bookmarks = useStore((s) => s.ui.browser.bookmarks);
  const store = useStore.getState();
  const [cleared, setCleared] = useState(false);
  const count = bookmarks.reduce((sum, group) => sum + group.items.length, 0);
  return (
    <>
      <Group title="Search">
        <Row title="Search engine" detail="For the address bar, new tabs and Ctrl+K">
          <Choice<SearchEngine>
            label="Search engine"
            value={settings.searchEngine}
            options={(Object.keys(SEARCH_ENGINES) as SearchEngine[]).map((id) => ({ value: id, label: SEARCH_ENGINES[id].name }))}
            onChange={(searchEngine) => store.setSetting({ searchEngine })}
          />
        </Row>
        <Row title="Open web links from agents and chats in">
          <Choice
            label="Open links in"
            value={settings.openLinksIn}
            options={[
              { value: 'rout', label: "Rout's browser" },
              { value: 'system', label: 'Your default browser' },
            ]}
            onChange={(openLinksIn) => store.setSetting({ openLinksIn })}
          />
        </Row>
      </Group>
      <Group title="Privacy">
        <Row title="Shields" detail="Blocks ads and trackers in Rout's tabs and the chat drawer">
          <Toggle label="Shields" on={shields} onChange={() => void store.toggleShields()} />
        </Row>
        <Row
          title="Clear browsing data"
          detail="Cookies, sign-ins, cache and site data of Rout's own tabs, ChatGPT and Gemini included. Docked Chrome, Brave and Edge keep their own."
        >
          <button
            className="btn small warn"
            disabled={cleared}
            onClick={() => {
              if (!window.confirm("Clear the browsing data of Rout's own tabs? You'll be signed out of sites, ChatGPT and Gemini.")) {
                return;
              }
              window.rout.settings
                .clearBrowsingData()
                .then(() => {
                  setCleared(true);
                  store.showToast('Browsing data cleared');
                })
                .catch(() => store.showToast("Couldn't clear the browsing data"));
            }}
          >
            {cleared ? 'Cleared' : 'Clear'}
          </button>
        </Row>
      </Group>
      <Group title="Bookmarks">
        <Row title="Import from Chrome and Brave" detail={count ? `${count} bookmarks imported` : 'Pick which profiles to copy bookmarks from'}>
          <button className="btn small" onClick={() => store.openOverlay({ kind: 'bookmarks' })}>
            <Ic name="bookmark" size={14} />
            {count ? 'Import again' : 'Import'}
          </button>
        </Row>
      </Group>
    </>
  );
}

function Chat() {
  const hasKey = useStore((s) => s.hasAimlKey);
  const models = useStore((s) => s.aimlModels);
  const store = useStore.getState();
  const [key, setKey] = useState('');
  return (
    <>
      <Group title="Rout Chat">
        <div className="set-text set-note">
          <b>AIML API key</b>
          <small>Rout Chat talks to any model on your AIML API key (aimlapi.com). The key is encrypted with your Windows account.</small>
        </div>
        <div className="field">
          <input
            type="password"
            placeholder={hasKey ? '•••••••• saved · paste a new key to replace it' : 'Paste your AIML API key'}
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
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
        <div className="modal-note">{hasKey ? `${models.length} models available on your key.` : 'No key yet.'}</div>
      </Group>
      <Group title="Web chats">
        <Row title="ChatGPT and Gemini" detail="They open in the chat drawer (Ctrl+J), signed in with your own accounts. Clearing browsing data signs them out." />
      </Group>
    </>
  );
}

function DesktopApps() {
  const apps = useStore((s) => s.apps);
  const plugins = useStore((s) => s.ui.plugins.apps);
  const store = useStore.getState();
  return (
    <Group title="Apps in the tray">
      {APPS.map((meta) => {
        const found = apps.find((app) => app.id === meta.id);
        return (
          <div key={meta.id} className={`set-row set-item ${found ? '' : 'dim'}`}>
            <Brand name={meta.icon} app={meta.id} className="set-icon" />
            <div className="set-text">
              <b>{meta.name}</b>
              <small>{found ? 'Installed · opens docked inside Rout' : 'Not found in the Start menu'}</small>
            </div>
            <Toggle
              label={`Show ${meta.name} in the tray`}
              on={Boolean(found) && plugins[meta.id] !== false}
              disabled={!found}
              onChange={() => store.togglePlugin('apps', meta.id)}
            />
          </div>
        );
      })}
    </Group>
  );
}

function Shortcuts() {
  return (
    <Group title="Keyboard">
      <div className="shortcut-list">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={keys} className="shortcut">
            <kbd>{keys}</kbd>
            <span>{what}</span>
          </div>
        ))}
      </div>
    </Group>
  );
}

/** Where updating stands, with the one thing you can do about it. */
export function UpdateRow({ update }: { update: UpdateState | null }) {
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
      detail = 'A new version installs when you restart Rout';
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
    <div className="set-row">
      <div className="set-text">
        <b>
          Updates
          {label ? <span className={`state ${tone}`}>{label}</span> : null}
        </b>
        <small title={detail}>{detail}</small>
      </div>
      {action}
    </div>
  );
}

function About() {
  const settings = useStore((s) => s.ui.settings);
  const update = useStore((s) => s.update);
  const store = useStore.getState();
  const openPage = (url: string) => {
    store.closeOverlay();
    store.newTab(url);
  };
  return (
    <>
      <div className="about-head">
        <img src={wordmark} alt="Rout" />
        <span>Version {update?.version ?? ''} · an early preview</span>
      </div>
      <Group title="Updates">
        <UpdateRow update={update} />
        <Row title="Check for updates on its own" detail="Every few hours. Checking by hand always works.">
          <Toggle label="Check for updates automatically" on={settings.autoUpdate} onChange={(autoUpdate) => store.setSetting({ autoUpdate })} />
        </Row>
      </Group>
      <Group title="Your data">
        <Row title="Settings, layout and keys" detail="In %APPDATA%\Rout. Keys are encrypted with your Windows account.">
          <button className="btn small" onClick={() => void window.rout.settings.openDataFolder()}>
            <Ic name="explorer" size={14} />
            Open the folder
          </button>
        </Row>
        <Row title="Chats and notes" detail="In each folder's .rout folder, next to your code. Rout keeps it out of your commits." />
      </Group>
      <Group title="Project">
        <Row title="Source code, releases and issues" detail="github.com/arjun7n9s/Rout · MIT license">
          <button className="btn small" onClick={() => openPage('https://github.com/arjun7n9s/Rout')}>
            Open
          </button>
        </Row>
      </Group>
    </>
  );
}

export function SettingsPanel({ section }: { section?: string }) {
  const [current, setCurrent] = useState(SECTIONS.some((item) => item.id === section) ? section! : 'general');
  const store = useStore.getState();
  const active = SECTIONS.find((item) => item.id === current) ?? SECTIONS[0];
  let content: ReactNode;
  switch (active.id) {
    case 'appearance':
      content = <Appearance />;
      break;
    case 'docked':
      content = <DockedApps />;
      break;
    case 'agents':
      content = <Agents />;
      break;
    case 'browser':
      content = <Browser />;
      break;
    case 'chat':
      content = <Chat />;
      break;
    case 'apps':
      content = <DesktopApps />;
      break;
    case 'shortcuts':
      content = <Shortcuts />;
      break;
    case 'about':
      content = <About />;
      break;
    default:
      content = <General />;
  }
  return (
    <div className="modal-back" onMouseDown={() => store.closeOverlay()}>
      <div className="modal settings-panel glass-strong" role="dialog" aria-label="Settings" onMouseDown={(event) => event.stopPropagation()}>
        <nav className="set-nav" aria-label="Settings sections">
          <div className="set-nav-title">Settings</div>
          {SECTIONS.map((item) => (
            <button key={item.id} className={item.id === active.id ? 'on' : ''} data-section={item.id} onClick={() => setCurrent(item.id)}>
              <Ic name={item.icon} size={16} />
              {item.name}
            </button>
          ))}
        </nav>
        <div className="set-body">
          <div className="set-head">
            <h3>{active.name}</h3>
            <button className="icon-btn" title="Close (Esc)" onClick={() => store.closeOverlay()}>
              <Ic name="close" />
            </button>
          </div>
          {content}
        </div>
      </div>
    </div>
  );
}
