// What goes onto the shelf and what comes off it. Anything can be dropped on: files (they stay where they are, the
// shelf keeps a reference), images dragged off web pages or out of apps (the shelf saves them), links and text.
// Dragging an item off is taking it: once it lands somewhere it leaves the shelf (Undo puts it back). Holding Alt as
// the drag starts takes a copy and leaves the item where it is.
import type { DragEvent } from 'react';
import type { ShelfItem } from '@shared/types';
import { layoutNow } from './docks';
import { panelBox, placeOf, tuckPanel, viewport, zoneBox } from './slideover';
import { useStore } from './store';

/** Marks drags that come off the shelf, so dropping one back on is a no-op rather than a duplicate. */
export const SHELF_TYPE = 'application/x-rout-shelf';

function newId(): string {
  return crypto.randomUUID();
}

export function textItem(text: string): ShelfItem {
  const firstLine = text.split('\n').find((line) => line.trim())?.trim() ?? '';
  return { id: newId(), kind: 'text', name: firstLine.slice(0, 80) || 'Text', text, addedAt: Date.now() };
}

export function linkItem(url: string, title?: string | null): ShelfItem {
  const name = title?.trim() || url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  return { id: newId(), kind: 'link', name: name.slice(0, 120), url, addedAt: Date.now() };
}

function firstUrl(uriList: string): string | null {
  return uriList
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith('#') && /^(https?|data):/i.test(line)) ?? null;
}

/** What a drag from a web page or app carries, as far as the shelf cares. */
function readHtml(html: string): { image: string | null; title: string | null; alt: string | null } {
  if (!html) {
    return { image: null, title: null, alt: null };
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const image = doc.querySelector('img');
  const anchor = doc.querySelector('a');
  return {
    image: image?.getAttribute('src') ?? null,
    title: anchor?.textContent?.trim() || null,
    alt: image?.getAttribute('alt')?.trim() || null,
  };
}

/** True when a drag carries something the shelf can keep (not one of its own items, not an agent off the sidebar). */
export function shelfCanTake(transfer: DataTransfer): boolean {
  const types = Array.from(transfer.types);
  if (types.includes(SHELF_TYPE) || types.includes('text/rout-item') || outgoing) {
    return false;
  }
  return types.includes('Files') || types.includes('text/uri-list') || types.includes('text/plain') || types.includes('text/html');
}

/**
 * The items a drop brings. The drop's data is only readable while its event runs, so everything is read first and
 * the saving happens after.
 */
export async function itemsFromDrop(transfer: DataTransfer): Promise<ShelfItem[]> {
  const files = Array.from(transfer.files);
  const paths = files.map((file) => window.rout.shelf.pathFor(file));
  const uriList = transfer.getData('text/uri-list');
  const html = transfer.getData('text/html');
  const plain = transfer.getData('text/plain');

  const items: ShelfItem[] = [];
  const onDisk = paths.filter(Boolean);
  if (onDisk.length) {
    items.push(...(await window.rout.shelf.addPaths(onDisk)));
  }
  for (let index = 0; index < files.length; index++) {
    if (!paths[index]) {
      // A file with no place on disk: an image dragged off a page, say. The shelf keeps its own copy.
      const file = files[index];
      const saved = await window.rout.shelf.addData(file.name || 'item', file.type || null, new Uint8Array(await file.arrayBuffer()));
      if (saved) {
        items.push(saved);
      }
    }
  }
  if (files.length) {
    return items;
  }
  const page = readHtml(html);
  const url = firstUrl(uriList) ?? (/^https?:\/\/\S+$/i.test(plain.trim()) ? plain.trim() : null);
  if (page.image && (!url || url === page.image || /\.(png|jpe?g|gif|webp|avif|svg|bmp)(\?|#|$)/i.test(url) || url.startsWith('data:'))) {
    const saved = await window.rout.shelf.addUrl(page.image, page.alt ?? undefined).catch(() => null);
    if (saved) {
      return [saved];
    }
  }
  if (url && !url.startsWith('data:')) {
    return [linkItem(url, page.title)];
  }
  return plain.trim() ? [textItem(plain)] : [];
}

/** Puts what a drop brings on the shelf, newest first. */
export async function dropOnShelf(transfer: DataTransfer): Promise<void> {
  if (outgoing) {
    // One of its own items, dropped back on: nothing to do, and it stays.
    outgoing.backHome = true;
    return;
  }
  const items = await itemsFromDrop(transfer);
  if (items.length) {
    useStore.getState().addShelfItems(items);
  } else {
    useStore.getState().showToast("The shelf can't keep that");
  }
}

export async function pasteOnShelf(): Promise<void> {
  const items = await window.rout.shelf.paste();
  if (items.length) {
    useStore.getState().addShelfItems(items);
  } else {
    useStore.getState().showToast('Nothing on the clipboard to keep');
  }
}

// ------------------------------------------------------------------ taking things off

interface Outgoing {
  id: string;
  /** Alt was down as the drag started: a copy goes, the item stays. */
  copy: boolean;
  /** A Rout target (a folder in the IDE, the composer) used it, and owns the file now. */
  handled: boolean;
  /** It was dropped back on the shelf. */
  backHome: boolean;
}

let outgoing: Outgoing | null = null;

/** The shelf item being dragged right now, if any: drop targets in Rout use it to move rather than copy. */
export function shelfDrag(): Outgoing | null {
  return outgoing;
}

/** A Rout drop target that used the item (moved it into a folder, put its path in a prompt) says so. */
export function markShelfDragHandled(): void {
  if (outgoing) {
    outgoing.handled = true;
  }
}

const thumbnails = new Map<string, string | null>();
const pendingThumbnails = new Map<string, Promise<string | null>>();

export function cachedThumbnail(path: string): string | null | undefined {
  return thumbnails.get(path);
}

export function loadThumbnail(path: string): Promise<string | null> {
  const known = thumbnails.get(path);
  if (known !== undefined) {
    return Promise.resolve(known);
  }
  let pending = pendingThumbnails.get(path);
  if (!pending) {
    pending = window.rout.shelf
      .thumbnail(path, 192)
      .catch(() => null)
      .then((url) => {
        thumbnails.set(path, url);
        pendingThumbnails.delete(path);
        return url;
      });
    pendingThumbnails.set(path, pending);
  }
  return pending;
}

/** An item starts being dragged off the shelf. */
export function startShelfDrag(event: DragEvent<HTMLElement>, item: ShelfItem): void {
  const copy = event.altKey;
  outgoing = { id: item.id, copy, handled: false, backHome: false };
  if ((item.kind === 'file' || item.kind === 'folder') && item.path) {
    // Real files go out as real files, so every app takes them, Explorer included. Windows runs that drag itself,
    // so the shelf gets out of the way first: anything it covered is a drop target again.
    event.preventDefault();
    const view = viewport();
    const place = placeOf('shelf');
    const zone = zoneBox('shelf', place, view, false, true);
    tuckPanel('shelf');
    layoutNow();
    void window.rout.shelf
      .drag([item.path], thumbnails.get(item.path) ?? undefined, { x: zone.left, y: zone.top, width: zone.width, height: zone.height })
      .then((result) => finishShelfDrag(result.dropped))
      .catch(() => finishShelfDrag(false));
    return;
  }
  const text = item.url ?? item.text ?? '';
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData('text/plain', text);
  if (item.url) {
    event.dataTransfer.setData('text/uri-list', item.url);
  }
  event.dataTransfer.setData(SHELF_TYPE, item.id);
  // Lifted off the shelf, it shrinks out of the way so what's behind it can take the drop.
  requestAnimationFrame(() => tuckPanel('shelf'));
}

/** A text or link drag off the shelf ended (file drags end in startShelfDrag). */
export function endShelfDrag(event: DragEvent<HTMLElement>): void {
  if (outgoing) {
    finishShelfDrag(event.dataTransfer.dropEffect !== 'none');
  }
}

function finishShelfDrag(dropped: boolean): void {
  const done = outgoing;
  outgoing = null;
  if (!done || !dropped || done.copy || done.backHome) {
    return;
  }
  const state = useStore.getState();
  const index = state.ui.shelf.items.findIndex((item) => item.id === done.id);
  const item = state.ui.shelf.items[index];
  if (!item) {
    return;
  }
  state.removeShelfItem(item.id);
  if (done.handled) {
    // A folder in the IDE took it (or its path went into a prompt): it lives there now.
    return;
  }
  void (async () => {
    // A file the shelf saved itself was copied out by whatever took it: the shelf's own copy waits in its trash.
    const trashed = item.owned && item.path ? await window.rout.shelf.trash(item.path).catch(() => null) : null;
    useStore.getState().showToast(`${item.name} left the shelf`, {
      label: 'Undo',
      run: () => {
        void (async () => {
          if (trashed && item.path) {
            await window.rout.shelf.untrash(trashed, item.path).catch(() => false);
          }
          useStore.getState().addShelfItems([item], index);
        })();
      },
    });
  })();
}

/** Where the shelf is when it's out, for drop targets and tests. */
export function shelfBox() {
  return panelBox('shelf', placeOf('shelf'), viewport());
}
