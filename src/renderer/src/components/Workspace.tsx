// The work area: agent panes (rows of resizable panes), the IDE, the browser, and the tools region.
import { lazy, Suspense, useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { Ic } from '../icons';
import { folderById, paneList, useStore, type Pane } from '../store';
import { readDropItem } from '../drag';
import { PaneView } from './Pane';
import wordmark from '../assets/rout-wordmark.png';
import { BrowserArea } from './BrowserArea';
import { Tools } from './Tools';

const IdeArea = lazy(() => import('./IdeArea'));
const MotionArea = lazy(() => import('./motion/MotionArea'));

/** Drag a gutter: calls onMove with the pointer delta from where the drag started. */
export function startGutterDrag(event: ReactMouseEvent, axis: 'x' | 'y', onMove: (delta: number) => void) {
  event.preventDefault();
  const start = axis === 'x' ? event.clientX : event.clientY;
  document.body.classList.add(axis === 'x' ? 'resizing-x' : 'resizing-y');
  const move = (moveEvent: MouseEvent) => onMove((axis === 'x' ? moveEvent.clientX : moveEvent.clientY) - start);
  const up = () => {
    document.body.classList.remove('resizing-x', 'resizing-y');
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

function chunk<T>(list: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < list.length; i += size) {
    rows.push(list.slice(i, i + size));
  }
  return rows;
}

function PaneGutter({ left, right }: { left: Pane; right: Pane }) {
  const onMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    const gutter = event.currentTarget;
    const leftEl = gutter.previousElementSibling as HTMLElement | null;
    const rightEl = gutter.nextElementSibling as HTMLElement | null;
    if (!leftEl || !rightEl) {
      return;
    }
    const sizes = useStore.getState().ui.sizes;
    const leftFlex = sizes[left.key] ?? 1;
    const rightFlex = sizes[right.key] ?? 1;
    const leftWidth = leftEl.getBoundingClientRect().width;
    const rightWidth = rightEl.getBoundingClientRect().width;
    const total = leftWidth + rightWidth;
    const totalFlex = leftFlex + rightFlex;
    startGutterDrag(event, 'x', (delta) => {
      const nextLeft = Math.max(260, Math.min(total - 260, leftWidth + delta));
      const leftShare = (nextLeft / total) * totalFlex;
      useStore.getState().setSizes({ [left.key]: leftShare, [right.key]: totalFlex - leftShare });
    });
  };
  return <div className="gutter-v" onMouseDown={onMouseDown} />;
}

function RowGutter({ view, upper }: { view: string; upper: number }) {
  const onMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    const gutter = event.currentTarget;
    const upperEl = gutter.previousElementSibling as HTMLElement | null;
    const lowerEl = gutter.nextElementSibling as HTMLElement | null;
    if (!upperEl || !lowerEl) {
      return;
    }
    const sizes = useStore.getState().ui.rowSizes;
    const upperKey = `${view}:${upper}`;
    const lowerKey = `${view}:${upper + 1}`;
    const upperFlex = sizes[upperKey] ?? 1;
    const lowerFlex = sizes[lowerKey] ?? 1;
    const upperHeight = upperEl.getBoundingClientRect().height;
    const total = upperHeight + lowerEl.getBoundingClientRect().height;
    const totalFlex = upperFlex + lowerFlex;
    startGutterDrag(event, 'y', (delta) => {
      const next = Math.max(180, Math.min(total - 180, upperHeight + delta));
      const share = (next / total) * totalFlex;
      useStore.getState().setRowSizes({ [upperKey]: share, [lowerKey]: totalFlex - share });
    });
  };
  return <div className="gutter-h" onMouseDown={onMouseDown} />;
}

function AgentsArea() {
  const ui = useStore((s) => s.ui);
  const chats = useStore((s) => s.chats);
  const dragging = useStore((s) => Boolean(s.drag));
  const store = useStore.getState();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    setWidth(element.clientWidth);
    const observer = new ResizeObserver((entries) => setWidth(entries[0].contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const view = ui.active;
  const list = paneList({ ui, chats }, view);
  const onRegionDrop = (event: DragEvent) => {
    const item = readDropItem(event);
    store.setDrag(null);
    if (item) {
      event.preventDefault();
      store.dropOnPanes(item, list.length);
    }
  };

  let content;
  if (!ui.folderList.length) {
    content = (
      <div className="empty glass welcome">
        <img className="welcome-mark" src={wordmark} alt="Rout" />
        <h2>Add your first folder</h2>
        <p>Add it once. Every agent you open in it starts right there, with its previous chats.</p>
        <button className="btn primary" onClick={() => void store.addFolder()}>
          <Ic name="plus" />
          New folder
        </button>
      </div>
    );
  } else if (!view) {
    content = (
      <div className="empty glass">
        <h2>Pick a folder</h2>
        <p>Select a folder in the sidebar to see its agents.</p>
      </div>
    );
  } else if (!list.length) {
    const folder = folderById({ ui }, view);
    const anyOpen = (ui.open[view] ?? []).length > 0;
    content = (
      <div className="empty glass">
        <div className="big">
          <Ic name="sparkles" />
        </div>
        <h2>{folder?.name}</h2>
        <p>{anyOpen ? 'All panes are hidden. Click an agent in the sidebar to show it.' : 'No agents open in this folder yet.'}</p>
        <button
          className="btn primary"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            store.openOverlay({ kind: 'picker', folderId: view, anchor: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } });
          }}
        >
          <Ic name="plus" />
          New agent
        </button>
      </div>
    );
  } else {
    const maximized = ui.maxKey ? list.find((pane) => pane.key === ui.maxKey) : null;
    const visible = maximized ? [maximized] : list;
    const columns = Math.max(1, Math.min(3, Math.floor(width / 360)));
    const rows = chunk(visible, columns);
    content = rows.map((row, rowIndex) => (
      <RowFragment key={rowIndex} rowIndex={rowIndex} view={view}>
        <div className="row" style={{ flex: `${ui.rowSizes[`${view}:${rowIndex}`] ?? 1} 1 0` }}>
          {row.map((pane, paneIndex) => (
            <PaneSlot key={pane.key} pane={pane} previous={paneIndex ? row[paneIndex - 1] : null} index={list.indexOf(pane)} />
          ))}
        </div>
      </RowFragment>
    ));
  }

  return (
    <div
      ref={ref}
      className={`region-agents ${dragging ? 'drop-any' : ''}`}
      id="agents-region"
      onDragOver={(event) => {
        if (useStore.getState().drag) {
          event.preventDefault();
        }
      }}
      onDrop={onRegionDrop}
    >
      {content}
    </div>
  );
}

function RowFragment({ rowIndex, view, children }: { rowIndex: number; view: string; children: ReactNode }) {
  return (
    <>
      {rowIndex ? <RowGutter view={view} upper={rowIndex - 1} /> : null}
      {children}
    </>
  );
}

function PaneSlot({ pane, previous, index }: { pane: Pane; previous: Pane | null; index: number }) {
  return (
    <>
      {previous ? <PaneGutter left={previous} right={pane} /> : null}
      <PaneView pane={pane} index={index} />
    </>
  );
}

function ToolsGutter() {
  const onMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    const workspace = document.getElementById('workspace');
    if (!workspace) {
      return;
    }
    const rect = workspace.getBoundingClientRect();
    const startPercent = useStore.getState().ui.toolsWidth;
    startGutterDrag(event, 'x', (delta) => {
      useStore.getState().setToolsWidth(startPercent - (delta / rect.width) * 100);
    });
  };
  return <div className="gutter-v" onMouseDown={onMouseDown} />;
}

export function Workspace() {
  const mode = useStore((s) => s.ui.mode);
  const toolsOpen = useStore((s) => s.ui.tools.open);
  const toolsWidth = useStore((s) => (s.ui.tools.wide ? 72 : s.ui.toolsWidth));
  const browserMounted = useStore((s) => s.browserMounted);
  return (
    <div className="workspace" id="workspace">
      {mode === 'agents' ? <AgentsArea /> : null}
      {mode === 'ide' ? (
        <Suspense fallback={<div className="ide-wrap" />}>
          <IdeArea />
        </Suspense>
      ) : null}
      {browserMounted ? <BrowserArea hidden={mode !== 'browser'} /> : null}
      {mode === 'motion' ? (
        <Suspense fallback={<div className="m-area" />}>
          <MotionArea />
        </Suspense>
      ) : null}
      {toolsOpen ? (
        <>
          <ToolsGutter />
          <div className="region-tools glass" style={{ flex: `0 0 ${toolsWidth}%` }}>
            <Tools />
          </div>
        </>
      ) : null}
    </div>
  );
}
