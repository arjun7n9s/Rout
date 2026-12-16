// IDE mode: the folder's agents docked on the left, the editor on the right.
import { useEffect, type MouseEvent as ReactMouseEvent } from 'react';
import type { FolderRecord } from '@shared/types';
import { AGENT } from '../catalog';
import { Brand, FileIcon, Ic } from '../icons';
import { currentChat, fileKey, folderById, sortedOpen, splitFileKey, useStore } from '../store';
import { PaneView } from './Pane';
import { startGutterDrag } from './Workspace';
import CodeEditor, { disposeClosedModels } from './Editor';

function Dock({ folder }: { folder: FolderRecord | null }) {
  const ui = useStore((s) => s.ui);
  const chats = useStore((s) => s.chats);
  const store = useStore.getState();
  if (!folder) {
    return <div className="dock-empty">Select a folder to dock its agents here.</div>;
  }
  const opened = sortedOpen({ ui }, folder.id);
  if (!opened.length) {
    return (
      <>
        <div className="dock-head">
          <b>Agents</b>
          <span className="muted">· {folder.name}</span>
        </div>
        <div className="dock-empty">
          No agents in {folder.name} yet.
          <br />
          <button
            className="btn small"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              store.openOverlay({ kind: 'picker', folderId: folder.id, anchor: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } });
            }}
          >
            <Ic name="plus" size={14} />
            New agent
          </button>
        </div>
      </>
    );
  }
  let agentId = ui.ide.dockAgent[folder.id];
  if (!agentId || !opened.includes(agentId)) {
    agentId = opened[0];
  }
  const chat = currentChat({ ui, chats }, folder.id, agentId);
  const pane = { key: `d:${folder.id}:${agentId}`, folderId: folder.id, agentId, chatId: chat?.id ?? null, pinned: false };
  return (
    <>
      <div className="dock-head">
        <b>Agents</b>
        <span className="muted">· {folder.name}</span>
        <div className="dock-tabs">
          {opened.map((id) => (
            <button key={id} className={`dock-tab ${id === agentId ? 'on' : ''}`} title={AGENT[id].name} onClick={() => store.focusAgent(folder.id, id)}>
              <Brand name={AGENT[id].icon} className="" />
            </button>
          ))}
        </div>
      </div>
      <PaneView key={pane.key} pane={pane} docked />
    </>
  );
}

function DockGutter() {
  const onMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    const start = useStore.getState().ui.ide.dockWidth;
    startGutterDrag(event, 'x', (delta) => useStore.getState().setDockWidth(start + delta));
  };
  return <div className="gutter-v" onMouseDown={onMouseDown} />;
}

function joinPath(root: string, rel: string): string {
  return `${root.replace(/[\\/]+$/, '')}\\${rel.replace(/\//g, '\\')}`;
}

export default function IdeArea() {
  const ui = useStore((s) => s.ui);
  const files = useStore((s) => s.files);
  const dirtyFiles = useStore((s) => s.dirtyFiles);
  const store = useStore.getState();
  const openFiles = ui.ide.openFiles;
  const activeKey = ui.ide.activeFile;
  const active = activeKey ? splitFileKey(activeKey) : null;
  const dockFolder = folderById({ ui }, active?.folderId ?? ui.active);
  const activeFolder = active ? folderById({ ui }, active.folderId) : null;
  const state = activeKey ? files[activeKey] : undefined;

  useEffect(() => {
    disposeClosedModels(new Set(openFiles.map((file) => fileKey(file.folderId, file.path))));
  }, [openFiles]);

  let body;
  if (!active || !activeKey || !activeFolder) {
    body = (
      <div className="editor-empty">
        <div className="big">
          <Ic name="code" />
        </div>
        <h2>No file open</h2>
        <p>Pick a file in the sidebar, or press Ctrl+K and type its name. Your agents stay docked on the left.</p>
      </div>
    );
  } else if (!state || (state.loading && !state.content)) {
    body = <div className="editor-empty">Opening {active.path}…</div>;
  } else if (state.error) {
    body = (
      <div className="editor-empty">
        <h2>Couldn't open it</h2>
        <p>{state.error}</p>
      </div>
    );
  } else if (state.content?.binary) {
    body = (
      <div className="editor-empty">
        <h2>Binary file</h2>
        <p>{active.path} isn't text.</p>
        <button className="btn small" onClick={() => window.rout.folders.reveal(activeFolder.path, active.path)}>
          <Ic name="explorer" size={14} />
          Show in Explorer
        </button>
      </div>
    );
  } else if (state.content) {
    body = (
      <>
        {state.content.truncated ? <div className="file-meta">Large file: showing the first 512 KB, read-only.</div> : null}
        <CodeEditor
          fileKey={activeKey}
          fullPath={joinPath(activeFolder.path, active.path)}
          text={state.content.text}
          version={state.version}
          readOnly={state.content.truncated}
          dirty={Boolean(dirtyFiles[activeKey])}
          accent={ui.theme.accent}
          onDirty={store.markDirty}
          onSave={store.saveFile}
        />
      </>
    );
  }

  return (
    <div className="ide-wrap">
      <div className="dock glass" style={{ flex: `0 0 ${ui.ide.dockWidth}px` }}>
        <Dock folder={dockFolder} />
      </div>
      <DockGutter />
      <div className="editor-wrap glass">
        {openFiles.length ? (
          <div className="etabs">
            {openFiles.map((file) => {
              const key = fileKey(file.folderId, file.path);
              return (
                <div key={key} className={`etab ${key === activeKey ? 'on' : ''}`} title={file.path} onClick={() => store.setActiveFile(key)}>
                  <FileIcon path={file.path} />
                  <span>{file.path.split('/').pop()}</span>
                  {dirtyFiles[key] ? <span className="dirty-dot" title="Unsaved · Ctrl+S" /> : null}
                  <button
                    className="row-btn"
                    title="Close (Ctrl+W)"
                    onClick={(event) => {
                      event.stopPropagation();
                      store.closeFile(key);
                    }}
                  >
                    <Ic name="close" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}
        {active && activeFolder ? (
          <div className="ecrumb">
            <Ic name="folderSm" />
            {activeFolder.name} / {active.path.split('/').join(' / ')}
            <span className="grow" />
            {activeKey && dirtyFiles[activeKey] ? <span className="muted">unsaved · Ctrl+S</span> : null}
          </div>
        ) : null}
        {body}
      </div>
    </div>
  );
}
