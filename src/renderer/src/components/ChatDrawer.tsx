// The chat drawer: Rout Chat (your AIML API key, any model) plus the real ChatGPT and Gemini web apps.
import { useLayoutEffect, useRef, useState } from 'react';
import { CHAT_SITES, MODEL_FAMILIES } from '../catalog';
import { Ic, StopGlyph } from '../icons';
import { Markdown } from '../markdown';
import { useStore } from '../store';
import { useWebviewEvents, WEB_PARTITION } from './BrowserArea';

// React's types say boolean, but React only writes string values for this attribute.
const POPUPS = 'true' as unknown as boolean;

function ChatWeb({ site, visible }: { site: 'chatgpt' | 'gemini'; visible: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [src] = useState(CHAT_SITES[site].url);
  useWebviewEvents(`chat:${site}`, ref, false);
  return (
    <div className={`web-frame ${visible ? '' : 'wv-hidden-frame'}`}>
      <div className="bar">
        <Ic name="lock" />
        {CHAT_SITES[site].url.replace(/^https:\/\//, '').replace(/\/$/, '')}
        <span className="grow" />
        <button className="link" onClick={() => useStore.getState().newTab(CHAT_SITES[site].url)} title="Open in a full browser tab">
          Open as tab
        </button>
      </div>
      <div className="wv-host">
        <webview ref={ref} src={src} partition={WEB_PARTITION} allowpopups={POPUPS} />
      </div>
    </div>
  );
}

function KeySetup() {
  const [key, setKey] = useState('');
  const saveAimlKey = useStore((s) => s.saveAimlKey);
  return (
    <div className="setup-card">
      <b>Add your AIML API key</b> to chat with GPT, Gemini, Claude, Grok, DeepSeek, Llama and more from one box. It's stored encrypted with
      Windows.
      <div className="field-row">
        <input type="password" placeholder="aiml key…" value={key} onChange={(event) => setKey(event.target.value)} />
        <button className="btn small primary" disabled={!key.trim()} onClick={() => void saveAimlKey(key)}>
          Save
        </button>
      </div>
    </div>
  );
}

function RoutChat() {
  const chat = useStore((s) => s.ui.chat);
  const hasKey = useStore((s) => s.hasAimlKey);
  const models = useStore((s) => s.aimlModels);
  const modelError = useStore((s) => s.aimlError);
  const requestId = useStore((s) => s.aimlRequest);
  const store = useStore.getState();
  const [text, setText] = useState('');
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastLength = chat.messages[chat.messages.length - 1]?.text.length ?? 0;

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (body) {
      body.scrollTop = body.scrollHeight;
    }
  }, [chat.messages.length, lastLength]);

  useLayoutEffect(() => {
    const element = inputRef.current;
    if (element) {
      element.style.height = '0px';
      element.style.height = `${Math.min(140, element.scrollHeight)}px`;
      element.style.overflowY = element.scrollHeight > 140 ? 'auto' : 'hidden';
    }
  }, [text]);

  const send = () => {
    if (!text.trim() || requestId) {
      return;
    }
    store.sendAiml(text);
    setText('');
  };

  return (
    <>
      <div className="models">
        {MODEL_FAMILIES.map((family) => (
          <button key={family.name} className={`model ${chat.family === family.name ? 'on' : ''}`} onClick={() => store.setFamily(family.name)}>
            {family.name}
          </button>
        ))}
        {models.length ? (
          <select className="model-select" value={chat.model} onChange={(event) => store.setModel(event.target.value)} title="Exact model">
            {!models.includes(chat.model) && chat.model ? <option value={chat.model}>{chat.model}</option> : null}
            {models.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </select>
        ) : (
          <span className="models-note">via AIML API</span>
        )}
      </div>
      <div className="drawer-body" ref={bodyRef}>
        {!hasKey ? <KeySetup /> : null}
        {modelError ? <div className="msg-system error-text">Couldn't list models: {modelError}</div> : null}
        {hasKey && !chat.messages.length ? (
          <div className="empty-chat">
            Ask anything. <b>{chat.model || chat.family}</b> answers through your AIML key. Switch model any time; the conversation carries over.
          </div>
        ) : null}
        {chat.messages.map((message, index) =>
          message.role === 'user' ? (
            <div key={index} className="msg-user">
              {message.text}
            </div>
          ) : message.role === 'error' ? (
            <div key={index} className="card error">
              <p>{message.text}</p>
            </div>
          ) : (
            <div key={index} className="msg-agent">
              <Markdown text={message.text} />
              {requestId && index === chat.messages.length - 1 ? <span className="type-caret" /> : null}
            </div>
          ),
        )}
      </div>
      <div className="pane-foot">
        <div className="composer">
          <span className="caret">›</span>
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            placeholder={hasKey ? `Ask ${chat.model || chat.family}…` : 'Add your AIML key above first'}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
          />
          {requestId ? (
            <button className="stop-btn" title="Stop" onClick={store.cancelAiml}>
              <StopGlyph />
            </button>
          ) : (
            <button className="mic send" title="Send" disabled={!text.trim()} onClick={send}>
              <Ic name="forward" size={15} />
            </button>
          )}
        </div>
      </div>
    </>
  );
}

export function ChatDrawer() {
  const chat = useStore((s) => s.ui.chat);
  const mounted = useStore((s) => s.chatWebMounted);
  const store = useStore.getState();
  const tabs: Array<[typeof chat.tab, string]> = [
    ['aiml', 'Rout Chat'],
    ['chatgpt', 'ChatGPT'],
    ['gemini', 'Gemini'],
  ];
  return (
    <aside className={`drawer glass ${chat.open ? 'open' : ''}`}>
      <div className="drawer-head">
        {tabs.map(([id, label]) => (
          <button key={id} className={`ttab ${chat.tab === id ? 'on' : ''}`} onClick={() => store.toggleDrawer(id)}>
            {label}
          </button>
        ))}
        {chat.tab === 'aiml' && chat.messages.length ? (
          <button className="ttab" title="Start a new conversation" onClick={store.clearAiml}>
            New
          </button>
        ) : null}
        <button className="icon-btn" title="Close (Ctrl+J)" onClick={() => store.toggleDrawer()}>
          <Ic name="close" />
        </button>
      </div>
      {chat.tab === 'aiml' ? <RoutChat /> : null}
      {mounted.chatgpt ? <ChatWeb site="chatgpt" visible={chat.tab === 'chatgpt'} /> : null}
      {mounted.gemini ? <ChatWeb site="gemini" visible={chat.tab === 'gemini'} /> : null}
    </aside>
  );
}
