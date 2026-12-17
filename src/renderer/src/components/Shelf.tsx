// The shelf: drop files, images, links and text on it from anywhere, and drag them out again wherever they're needed.
// It docks like the compact sidebar (a sliver on an edge, or a dot), a little smaller, in every mode.
import { useEffect, useState, type DragEvent } from 'react';
import type { ShelfItem } from '@shared/types';
import { Favicon, Ic } from '../icons';
import { useStore } from '../store';
import { beginMove, holdForDrag, panelStyle, placeOf, useViewport } from '../slideover';
import { cachedThumbnail, dropOnShelf, endShelfDrag, loadThumbnail, pasteOnShelf, shelfCanTake, SHELF_TYPE, startShelfDrag } from '../shelf';
import { SlideDot, SlideGrip, SlideHandles } from './SlideOver';

function sizeLabel(bytes?: number): string {
  if (bytes === undefined) {
    return '';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

function kindLabel(item: ShelfItem): string {
  if (item.kind === 'folder') {
    return 'Folder';
  }
  if (item.kind === 'link') {
    try {
      return new URL(item.url ?? '').hostname.replace(/^www\./, '');
    } catch {
      return 'Link';
    }
  }
  if (item.kind === 'text') {
    return `${(item.text ?? '').length.toLocaleString()} characters`;
  }
  const extension = item.name.includes('.') ? item.name.split('.').pop()!.toUpperCase() : 'File';
  return [extension, sizeLabel(item.size)].filter(Boolean).join(' · ');
}

function useThumbnail(path?: string): string | null {
  const [url, setUrl] = useState<string | null>(() => (path ? (cachedThumbnail(path) ?? null) : null));
  useEffect(() => {
    let alive = true;
    if (path) {
      void loadThumbnail(path).then((value) => {
        if (alive) {
          setUrl(value);
        }
      });
    }
    return () => {
      alive = false;
    };
  }, [path]);
  return url;
}

function Preview({ item }: { item: ShelfItem }) {
  const thumbnail = useThumbnail(item.kind === 'file' || item.kind === 'folder' ? item.path : undefined);
  if (item.kind === 'link') {
    return (
      <div className="shelf-preview link">
        <Favicon url={item.url ?? ''} />
      </div>
    );
  }
  if (item.kind === 'text') {
    return <div className="shelf-preview text">{(item.text ?? '').slice(0, 220)}</div>;
  }
  // Photos and videos fill the card; Windows' pictures of other files are icons, shown whole.
  const photo = /\.(png|jpe?g|gif|webp|avif|bmp|heic|mp4|mov|mkv|webm|avi)$/i.test(item.path ?? '');
  return (
    <div className={`shelf-preview file ${photo ? 'photo' : ''}`}>
      {thumbnail ? <img src={thumbnail} alt="" draggable={false} /> : <Ic name={item.kind === 'folder' ? 'folder' : 'file'} />}
    </div>
  );
}

function Tile({ item }: { item: ShelfItem }) {
  const store = useStore.getState();
  const open = () => {
    if (item.kind === 'link' && item.url) {
      store.newTab(item.url);
      store.setMode('browser');
    } else if (item.path) {
      void window.rout.shelf.open(item.path);
    } else {
      void window.rout.shelf.copy(item).then(() => store.showToast('Copied'));
    }
  };
  return (
    <div
      className={`shelf-tile ${item.kind}`}
      draggable
      title={`${item.path ?? item.url ?? item.name}\nDrag it out to use it; hold Alt as you start to keep a copy here`}
      onDragStart={(event) => startShelfDrag(event, item)}
      onDragEnd={endShelfDrag}
      onDoubleClick={open}
    >
      <Preview item={item} />
      <div className="shelf-name">{item.name}</div>
      <div className="shelf-meta">{kindLabel(item)}</div>
      <div className="shelf-actions">
        <button
          title={item.kind === 'text' ? 'Copy the text' : item.kind === 'link' ? 'Copy the link' : 'Copy'}
          onClick={(event) => {
            event.stopPropagation();
            void window.rout.shelf.copy(item).then((kind) => store.showToast(kind === 'image' ? 'Image copied' : 'Copied'));
          }}
        >
          <Ic name="copy" />
        </button>
        {item.path ? (
          <button
            title="Show in Explorer"
            onClick={(event) => {
              event.stopPropagation();
              void window.rout.shelf.reveal(item.path!);
            }}
          >
            <Ic name="explorer" />
          </button>
        ) : null}
        <button
          title="Take it off the shelf"
          onClick={(event) => {
            event.stopPropagation();
            store.removeShelfItem(item.id);
            if (item.owned && item.path) {
              void window.rout.shelf.trash(item.path);
            }
          }}
        >
          <Ic name="close" />
        </button>
      </div>
    </div>
  );
}

/** Drag-and-drop handlers for anything that takes drops for the shelf (the panel, its sliver, its dot). */
function useShelfDrop() {
  const [over, setOver] = useState(false);
  const accepts = (event: DragEvent<HTMLElement>) => shelfCanTake(event.dataTransfer) || Array.from(event.dataTransfer.types).includes(SHELF_TYPE);
  return {
    over,
    handlers: {
      onDragEnter: (event: DragEvent<HTMLElement>) => {
        if (accepts(event)) {
          event.preventDefault();
          setOver(true);
          holdForDrag('shelf', true);
        }
      },
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (accepts(event)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOver(false);
          holdForDrag('shelf', false);
        }
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(false);
        holdForDrag('shelf', false);
        void dropOnShelf(event.dataTransfer);
      },
    },
  };
}

export function Shelf() {
  const on = useStore((s) => s.ui.settings.shelf !== false);
  const items = useStore((s) => s.ui.shelf.items);
  const out = useStore((s) => s.shelfPeek);
  const dragging = useStore((s) => s.shelfDragging);
  // Re-render on moves and resizes.
  useStore((s) => s.ui.shelf.place);
  const place = placeOf('shelf');
  const view = useViewport();
  const { over, handlers } = useShelfDrop();
  const store = useStore.getState();
  useEffect(() => {
    // Once a session: the files the shelf saved itself that no item points at any more can go.
    const keep = useStore
      .getState()
      .ui.shelf.items.filter((item) => item.owned && item.path)
      .map((item) => item.path!);
    void window.rout.shelf.sweep(keep);
  }, []);
  if (!on) {
    return null;
  }
  const tucked = (place.dock === 'float' && !out) || dragging;
  return (
    <>
      <aside
        id="shelf"
        data-panel="shelf"
        data-dock={place.dock}
        className={`shelf slide-panel ${out ? 'out' : ''} ${dragging ? 'dragging' : ''} ${tucked ? 'tucked' : ''} ${over ? 'drop-over' : ''}`}
        style={panelStyle('shelf', place, view)}
        tabIndex={-1}
        onPointerDown={(event) => {
          // Stashed on an edge, the sliver is a handle: click it to bring the shelf out, drag it to move it.
          if (!out && place.dock !== 'float') {
            beginMove('shelf', event, 'sliver');
          }
        }}
        onPaste={(event) => {
          event.preventDefault();
          void pasteOnShelf();
        }}
        {...handlers}
      >
        <SlideGrip panel="shelf" onReset={() => store.resetShelfPlace()} />
        <div className="shelf-head" onPointerDown={(event) => !(event.target as Element).closest('button') && beginMove('shelf', event, 'panel')}>
          <Ic name="shelf" />
          <span className="shelf-title">Shelf</span>
          {items.length ? <span className="shelf-count">{items.length}</span> : null}
          <span className="grow" />
          <button className="icon-btn" title="Paste from the clipboard" onClick={() => void pasteOnShelf()}>
            <Ic name="paste" />
          </button>
          {items.length ? (
            <button
              className="icon-btn"
              title="Clear the shelf"
              onClick={() => {
                const cleared = useStore.getState().ui.shelf.items;
                store.clearShelf();
                store.showToast(`Cleared ${cleared.length} item${cleared.length === 1 ? '' : 's'}`, {
                  label: 'Undo',
                  run: () => useStore.getState().addShelfItems(cleared),
                });
              }}
            >
              <Ic name="trash" />
            </button>
          ) : null}
        </div>
        <div className="shelf-body">
          {items.length ? (
            <div className="shelf-grid">
              {items.map((item) => (
                <Tile key={item.id} item={item} />
              ))}
            </div>
          ) : (
            <div className="shelf-empty">
              <span className="shelf-empty-ic">
                <Ic name="shelf" />
              </span>
              <b>Drop anything here</b>
              <span>Files, images, links and text, from Explorer, web pages, apps or agents.</span>
              <span>
                Drag it out wherever you need it. Hold <kbd>Alt</kbd> as you start dragging to leave a copy here.
              </span>
            </div>
          )}
        </div>
        {over ? <div className="shelf-drop-hint">Drop to keep it here</div> : null}
        <SlideHandles panel="shelf" />
      </aside>
      <SlideDot panel="shelf" onDrop={handlers.onDrop} />
    </>
  );
}
