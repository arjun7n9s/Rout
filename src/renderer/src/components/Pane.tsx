// One agent pane: header, the chat (messages, tool calls, plans, cards), status line and composer.
import { memo, useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import type { AgentId, Chat, ChatMessage } from '@shared/types';
import { AGENT, AGENT_DESKTOP, APPS } from '../catalog';
import { Brand, Ic, StopGlyph } from '../icons';
import { Markdown } from '../markdown';
import { agoLong, findChat, folderById, sk, useStore, type AppDock, type Pane, type PermissionRequest } from '../store';
import { readDropItem } from '../drag';
import { DockSlot } from './DockSlot';

const EMPTY_PERMISSIONS: PermissionRequest[] = [];
const NO_WINDOWS: AppDock[] = [];

/** "main.ts - AutonomousNDT - Cursor" → "main.ts": enough to tell an app's windows apart. */
function shortWindowTitle(title: string, index: number): string {
  return title.split(/\s+[-—|]\s+/)[0]?.trim() || `Window ${index + 1}`;
}
const drafts = new Map<string, string>();

const INSTALL_HINTS: Partial<Record<AgentId, string>> = {
  'claude-code': 'Install Node.js; Rout runs Claude Code through its ACP adapter with npx. Sign in once with `claude`.',
  codex: 'Install Node.js; Rout runs Codex through its ACP adapter with npx. Sign in once with `codex login`.',
  antigravity: 'Install the Antigravity CLI (`agy`) and sign in once.',
  'grok-build': 'Install the Grok Build CLI (`grok`) and sign in once.',
  kiro: 'Install the Kiro CLI (`kiro-cli`) and run `kiro-cli login`.',
  hermes: 'Install Hermes Agent (`hermes`) and run it once to set it up.',
  bob: 'Install Node.js; Rout runs IBM Bob with npx.',
  gemini: 'Gemini CLI runs with an API key here: set GEMINI_API_KEY and check again.',
};

function ThoughtView({ message }: { message: ChatMessage }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`msg-thought ${open ? 'open' : ''}`}>
      <button onClick={() => setOpen(!open)}>{open ? 'Thinking ▾' : 'Thinking ▸'}</button>
      {open || message.streaming ? <div>{message.text}</div> : null}
    </div>
  );
}

const MessageView = memo(function MessageView({ message, folderId }: { message: ChatMessage; folderId: string }) {
  switch (message.role) {
    case 'user':
      return <div className="msg-user">{message.text}</div>;
    case 'agent':
      return (
        <div className="msg-agent">
          <Markdown text={message.text} folderId={folderId} />
          {message.streaming ? <span className="type-caret" /> : null}
        </div>
      );
    case 'thought':
      return <ThoughtView message={message} />;
    case 'tool': {
      const status = message.toolStatus === 'completed' ? 'done' : message.toolStatus === 'failed' ? 'needs' : 'working';
      return (
        <div className={`msg-tool ${message.toolStatus === 'failed' ? 'failed' : ''}`} title={message.text}>
          <span className={`st ${status}`} />
          <span className="kind">{message.toolKind && message.toolKind !== 'other' ? message.toolKind : 'tool'}</span>
          <span className="title">{message.text}</span>
        </div>
      );
    }
    case 'plan':
      return (
        <div className="msg-plan">
          {(message.entries ?? []).map((entry, index) => (
            <div key={index} className={entry.status}>
              <span>{entry.status === 'completed' ? '✓' : entry.status === 'in_progress' ? '•' : '○'}</span>
              <span>{entry.content}</span>
            </div>
          ))}
        </div>
      );
    case 'system':
      return <div className="msg-system">{message.text}</div>;
    case 'error':
      return <div className="msg-system error-text">{message.text}</div>;
    default:
      return null;
  }
});

function Catchup({ chat, onDismiss }: { chat: Chat; onDismiss: () => void }) {
  const lastUser = [...chat.messages].reverse().find((message) => message.role === 'user');
  const lastMessage = chat.messages[chat.messages.length - 1];
  const unfinished = lastMessage?.role === 'user';
  const where =
    chat.status === 'error' ? 'Stopped with an error' : unfinished ? "It didn't finish before Rout closed" : chat.sub || 'Finished';
  const move =
    chat.status === 'error' ? 'Retry below' : unfinished ? 'Send it again' : 'Reply to carry on · it picks up this chat';
  return (
    <div className="catchup">
      <div className="catchup-head">
        <Brand name="rout" className="" />
        <b>Rout</b>
        <span className="muted">· Catch-up · {agoLong(chat.updated)}</span>
        <span className="grow" />
        <button className="link" onClick={onDismiss}>
          Compact
        </button>
      </div>
      <div className="catchup-row">
        <span>You asked</span>
        <p>{lastUser ? (lastUser.text.length > 220 ? `${lastUser.text.slice(0, 219)}…` : lastUser.text) : '—'}</p>
      </div>
      <div className="catchup-row">
        <span>Where it is</span>
        <p>{where}</p>
      </div>
      <div className="catchup-row">
        <span>Your move</span>
        <p>
          <b>{move}</b>
        </p>
      </div>
    </div>
  );
}

function Composer({ pane, chat, agentName, working }: { pane: Pane; chat: Chat | null; agentName: string; working: boolean }) {
  const [text, setText] = useState(drafts.get(pane.key) ?? '');
  const ref = useRef<HTMLTextAreaElement>(null);
  const store = useStore.getState();

  useLayoutEffect(() => {
    const element = ref.current;
    if (element) {
      element.style.height = '0px';
      element.style.height = `${Math.min(160, element.scrollHeight)}px`;
      element.style.overflowY = element.scrollHeight > 160 ? 'auto' : 'hidden';
    }
  }, [text]);

  const send = () => {
    const value = text.trim();
    if (!value) {
      return;
    }
    let chatId = chat?.id ?? null;
    if (!chatId) {
      store.newChat(pane.folderId, pane.agentId);
      const state = useStore.getState();
      chatId = state.ui.current[sk(pane.folderId, pane.agentId)] ?? null;
    }
    if (!chatId) {
      return;
    }
    if (findChat(useStore.getState(), pane.folderId, chatId)?.status === 'working') {
      store.showToast(`${agentName} is still working · stop it or wait`);
      return;
    }
    store.sendPrompt(pane.folderId, pane.agentId, chatId, value);
    setText('');
    drafts.delete(pane.key);
  };

  return (
    <div className="composer">
      <span className="caret">›</span>
      <textarea
        ref={ref}
        rows={1}
        data-composer={pane.key}
        value={text}
        placeholder={`Write to ${agentName}…`}
        title="Enter sends · Shift+Enter adds a line"
        onChange={(event) => {
          setText(event.target.value);
          drafts.set(pane.key, event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            send();
          }
        }}
      />
      {working && chat ? (
        <button className="stop-btn" title="Stop" onClick={() => store.cancelTurn(pane.folderId, pane.agentId, chat.id)}>
          <StopGlyph />
        </button>
      ) : (
        <button className="mic send" title="Send (Enter)" disabled={!text.trim()} onClick={send}>
          <Ic name="forward" size={15} />
        </button>
      )}
    </div>
  );
}

/** Terminal: Rout's chat with the agent's CLI. Desktop: the agent's own desktop app, docked right in the pane. */
function ModeSwitch({ pane, desktop }: { pane: Pane; desktop: boolean }) {
  const appKey = AGENT_DESKTOP[pane.agentId];
  const installed = useStore((s) => (appKey ? s.apps.some((app) => app.id === appKey) : false));
  const store = useStore.getState();
  if (!appKey || pane.pinned) {
    return null;
  }
  const appName = APPS.find((app) => app.id === appKey)?.name ?? 'Its desktop app';
  return (
    <div className="mode-switch" role="radiogroup" aria-label="Terminal or desktop">
      <button
        role="radio"
        aria-checked={!desktop}
        className={desktop ? '' : 'on'}
        title="Terminal · chat with the CLI agent here"
        onClick={() => void store.setPaneMode(pane.folderId, pane.agentId, 'terminal')}
      >
        <Ic name="terminal" size={13} />
        <span>Terminal</span>
      </button>
      <button
        role="radio"
        aria-checked={desktop}
        className={desktop ? 'on' : ''}
        disabled={!installed}
        title={installed ? `Desktop · ${appName} docked right here` : `${appName} isn't installed on this PC`}
        onClick={() => void store.setPaneMode(pane.folderId, pane.agentId, 'desktop')}
      >
        <Ic name="window" size={13} />
        <span>Desktop</span>
      </button>
    </div>
  );
}

function PaneViewInner({ pane, index = 0, docked = false }: { pane: Pane; index?: number; docked?: boolean }) {
  const chat = useStore((s) => findChat(s, pane.folderId, pane.chatId));
  const folder = useStore((s) => folderById(s, pane.folderId));
  const agentStatus = useStore((s) => s.agentStatus[sk(pane.folderId, pane.agentId)]);
  const permissions = useStore((s) => (pane.chatId ? s.permissions[pane.chatId] : undefined)) ?? EMPTY_PERMISSIONS;
  const auth = useStore((s) => (pane.chatId ? s.auth[pane.chatId] : undefined));
  const error = useStore((s) => (pane.chatId ? s.errors[pane.chatId] : undefined));
  const catchup = useStore((s) => (pane.chatId ? Boolean(s.catchup[pane.chatId]) : false));
  const availability = useStore((s) => s.availability?.[pane.agentId]);
  const flashing = useStore((s) => s.flashKey === pane.key || (docked && s.flashKey === `a:${pane.folderId}:${pane.agentId}`));
  const maxKey = useStore((s) => s.ui.maxKey);
  const flex = useStore((s) => s.ui.sizes[pane.key] ?? 1);
  const dragging = useStore((s) => Boolean(s.drag));
  const appDocks = useStore((s) => s.ui.appDocks);
  const pickedWindow = useStore((s) => s.ui.paneWindow[sk(pane.folderId, pane.agentId)]);
  const windows = pane.pinned ? NO_WINDOWS : appDocks.filter((dock) => dock.pane === sk(pane.folderId, pane.agentId));
  const bound = windows.find((dock) => dock.id === pickedWindow) ?? windows[windows.length - 1];
  const wantsDesktop = useStore((s) => s.ui.paneMode[sk(pane.folderId, pane.agentId)] === 'desktop');
  const desktop = !pane.pinned && wantsDesktop && Boolean(bound);
  const store = useStore.getState();
  const bodyRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const [dropSide, setDropSide] = useState<'left' | 'right' | null>(null);
  const [showLog, setShowLog] = useState(false);
  const agent = AGENT[pane.agentId];

  const messageCount = chat?.messages.length ?? 0;
  const lastLength = chat?.messages[messageCount - 1]?.text.length ?? 0;
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (body && stickRef.current) {
      body.scrollTop = body.scrollHeight;
    }
  }, [messageCount, lastLength, permissions.length, Boolean(auth), Boolean(error), pane.chatId]);

  if (!folder) {
    return null;
  }

  const status = chat?.status ?? 'idle';
  const working = status === 'working' || status === 'needs';
  let statusText: string;
  if (status === 'working') {
    statusText = 'Working…';
  } else if (status === 'needs') {
    statusText = 'Needs you';
  } else if (status === 'error') {
    statusText = 'Stopped with an error';
  } else if (status === 'done' && chat) {
    statusText = `Finished · ${agoLong(chat.updated)}`;
  } else if (agentStatus?.status === 'starting') {
    statusText = 'Starting…';
  } else {
    statusText = 'Ready';
  }
  let route = agent.product;
  if (availability?.available === false) {
    route = 'not installed';
  } else if (agentStatus?.status === 'ready' && agentStatus.detail) {
    route = agentStatus.detail;
  } else if (agentStatus?.status === 'starting') {
    route = agentStatus.detail ?? 'Starting…';
  } else if (agentStatus?.status === 'exited') {
    route = 'stopped';
  }

  const onDragOver = (event: DragEvent<HTMLElement>) => {
    if (docked || !useStore.getState().drag) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setDropSide(event.clientX < rect.left + rect.width / 2 ? 'left' : 'right');
  };
  const onDrop = (event: DragEvent<HTMLElement>) => {
    if (docked) {
      return;
    }
    const item = readDropItem(event);
    const side = dropSide;
    setDropSide(null);
    store.setDrag(null);
    if (!item) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    store.dropOnPanes(item, index + (side === 'right' ? 1 : 0));
  };

  const maxed = maxKey === pane.key;
  const subtitle = desktop && bound ? (bound.state === 'pending' ? `${bound.name} · opening…` : bound.title) : (chat?.title ?? 'New chat');
  const desktopActions =
    desktop && bound?.state === 'live' ? (
      <button title={`Pop ${bound.name} out as a normal window`} onClick={() => store.releaseDock(bound.id, 'popout')}>
        <Ic name="arrowOut" />
      </button>
    ) : null;
  // An app that opened more windows (Cursor's agent window, say) gets a switcher in place of the title.
  const titleArea =
    desktop && windows.length > 1 ? (
      <div className="win-switch" role="tablist" aria-label={`${agent.name} windows`}>
        {windows.map((dock, windowIndex) => (
          <button
            key={dock.id}
            role="tab"
            aria-selected={dock.id === bound?.id}
            className={dock.id === bound?.id ? 'on' : ''}
            title={dock.title}
            onClick={() => store.selectPaneWindow(sk(pane.folderId, pane.agentId), dock.id)}
          >
            {shortWindowTitle(dock.title, windowIndex)}
          </button>
        ))}
      </div>
    ) : (
      <span className="pane-chat" title={subtitle}>
        {subtitle}
      </span>
    );
  const newChatButton = desktop ? null : (
    <button title="New chat" onClick={() => store.newChat(pane.folderId, pane.agentId)}>
      <Ic name="plus" size={15} />
    </button>
  );
  const head = docked ? (
    <header className="pane-head">
      <Brand name={agent.icon} className="pane-icon" />
      <span className="pane-title">{agent.name}</span>
      {titleArea}
      <ModeSwitch pane={pane} desktop={desktop} />
      <div className="pane-actions">
        {newChatButton}
        {desktopActions}
        <button
          title="Open in Agents"
          onClick={() => {
            store.setMode('agents');
            store.focusAgent(pane.folderId, pane.agentId);
          }}
        >
          <Ic name="openPanes" />
        </button>
      </div>
    </header>
  ) : (
    <header className="pane-head">
      <Brand name={agent.icon} className="pane-icon" />
      <span className="pane-title">{agent.name}</span>
      <span className={`chip ${pane.pinned ? 'pin' : ''}`} title={folder.path}>
        <Ic name={pane.pinned ? 'pin' : 'folderSm'} />
        {folder.name}
      </span>
      {titleArea}
      <ModeSwitch pane={pane} desktop={desktop} />
      <div className="pane-actions">
        {newChatButton}
        {desktopActions}
        <button title={pane.pinned ? 'Remove this extra pane' : 'Hide pane (stays in the sidebar)'} onClick={() => store.hidePane(pane.key)}>
          <Ic name="minus" />
        </button>
        <button title={maxed ? 'Restore' : 'Maximize'} onClick={() => store.toggleMax(pane.key)}>
          <Ic name={maxed ? 'restore' : 'max'} />
        </button>
        <button title={pane.pinned ? 'Remove this extra pane' : 'Close in this folder (chats are kept)'} onClick={() => store.closePane(pane.key)}>
          <Ic name="close" />
        </button>
      </div>
    </header>
  );

  return (
    <section
      className={`pane ${docked ? 'docked' : 'glass'} ${desktop ? 'desktop-mode' : ''} ${flashing ? 'flash' : ''} ${dropSide && dragging ? `drop-${dropSide}` : ''}`}
      data-key={pane.key}
      style={docked ? undefined : { flex: `${flex} 1 0` }}
      onDragOver={onDragOver}
      onDragLeave={() => setDropSide(null)}
      onDrop={onDrop}
    >
      {head}
      {desktop && bound ? (
        // Desktop mode: the agent's own app sits here. The chat stays mounted (hidden) so switching back is instant.
        <div className="pane-desktop">
          <DockSlot
            dockId={bound.id}
            state={bound.state}
            name={bound.name}
            icon={bound.icon}
            app={bound.appKey}
            onRemove={() => store.releaseDock(bound.id, 'minimize')}
          />
        </div>
      ) : null}
      <div
        className="pane-body"
        ref={bodyRef}
        onScroll={(event) => {
          const body = event.currentTarget;
          stickRef.current = body.scrollHeight - body.scrollTop - body.clientHeight < 60;
        }}
      >
        <div className="col">
          <div className="cwd" title={folder.path}>
            <Ic name="folderSm" />
            <span>{folder.path}</span>
            <span>·</span>
            <span>AGENTS.md + .rout/memory</span>
          </div>
          {availability?.available === false ? (
            <div className="setup-card">
              <b>{agent.name} isn't installed on this PC.</b>
              <br />
              {INSTALL_HINTS[pane.agentId]}
              <br />
              <span className="muted">{availability.detail}</span>
              <br />
              <button className="btn small" onClick={() => void store.refreshAvailability()}>
                <Ic name="reload" size={14} />
                Check again
              </button>
            </div>
          ) : null}
          {agentStatus?.status === 'exited' && agentStatus.detail && !error && !working ? (
            <div className="card error">
              <h5>{agent.name} couldn't start</h5>
              <p>{agentStatus.detail}</p>
              <div className="row-actions">
                {agentStatus.hint === 'update' ? (
                  <button className="btn small primary" onClick={() => store.updateTerminal(pane.agentId)}>
                    <Ic name="download" size={14} />
                    Update {agent.name}
                  </button>
                ) : null}
                {agentStatus.hint === 'login' ? (
                  <button className="btn small primary" onClick={() => store.loginTerminal(pane.agentId)}>
                    <Ic name="terminal" size={14} />
                    Sign in
                  </button>
                ) : null}
                <button className="btn small" onClick={() => store.retryStart(pane.folderId, pane.agentId)}>
                  <Ic name="reload" size={14} />
                  Retry
                </button>
              </div>
            </div>
          ) : null}
          {chat && catchup ? <Catchup chat={chat} onDismiss={() => store.dismissCatchup(chat.id)} /> : null}
          {chat && chat.messages.length ? (
            chat.messages.map((message) => <MessageView key={message.id} message={message} folderId={pane.folderId} />)
          ) : (
            <div className="empty-chat">
              New chat · {agent.name} works in <b>{folder.name}</b>. It can read AGENTS.md and the shared memory in .rout.
            </div>
          )}
          {permissions.map((request) => (
            <div key={request.requestId} className="card perm">
              <h5>{agent.name} wants to: {request.title}</h5>
              <p>Allow it?</p>
              <div className="row-actions">
                {request.options.map((option) => (
                  <button
                    key={option.optionId}
                    className={`btn small ${option.kind.startsWith('allow') ? 'primary' : 'warn'}`}
                    onClick={() => chat && store.answerPermission(chat.id, request.requestId, option.optionId)}
                  >
                    {option.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {auth && chat ? (
            <div className="card auth">
              <h5>Sign in to {agent.name}</h5>
              <p>{agent.name} needs you to sign in before it can answer. Rout will send your message again after.</p>
              <div className="row-actions">
                {auth.methods.map((method) => (
                  <button
                    key={method.id}
                    className="btn small primary"
                    title={method.description ?? undefined}
                    onClick={() => store.authenticate(pane.folderId, pane.agentId, chat.id, method.id)}
                  >
                    {method.name}
                  </button>
                ))}
                {auth.loginCommand ? (
                  <button className="btn small" title={`Runs: ${auth.loginCommand}`} onClick={() => store.loginTerminal(pane.agentId)}>
                    <Ic name="terminal" size={14} />
                    Sign in in a terminal
                  </button>
                ) : null}
                <button className="btn small" onClick={() => void store.restartAndResend(pane.folderId, pane.agentId, chat.id)}>
                  I've signed in · Retry
                </button>
              </div>
            </div>
          ) : null}
          {error && chat ? (
            <div className="card error">
              <h5>{agent.name} stopped with an error</h5>
              <p>{error.message}</p>
              <div className="row-actions">
                <button className="btn small primary" onClick={() => void store.restartAndResend(pane.folderId, pane.agentId, chat.id)}>
                  <Ic name="reload" size={14} />
                  Restart and retry
                </button>
                {error.hint === 'update' ? (
                  <button className="btn small" onClick={() => store.updateTerminal(pane.agentId)}>
                    <Ic name="download" size={14} />
                    Update {agent.name}
                  </button>
                ) : (
                  <button className="btn small" onClick={() => store.loginTerminal(pane.agentId)}>
                    <Ic name="terminal" size={14} />
                    Sign in
                  </button>
                )}
                {error.log ? (
                  <button className="btn small" onClick={() => setShowLog(!showLog)}>
                    {showLog ? 'Hide log' : 'Show log'}
                  </button>
                ) : null}
              </div>
              {showLog && error.log ? <pre>{error.log}</pre> : null}
            </div>
          ) : null}
        </div>
      </div>
      <div className="pane-foot">
        <div className="col">
          <div className="status-line">
            <span className={`st ${status === 'error' ? 'needs' : status}`} />
            <span>{statusText}</span>
            <span className="right" title={route}>
              {agent.name} › <b>{route}</b>
            </span>
          </div>
          <Composer key={pane.key} pane={pane} chat={chat} agentName={agent.name} working={working} />
        </div>
      </div>
    </section>
  );
}

export const PaneView = memo(PaneViewInner);
