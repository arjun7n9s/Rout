// A thread of its own that watches your folders and knows the names of the files in them, so big folders never hold up
// Rout. rout_files.dll (native/files, written in Blood) does the work; without it Windows' own notifications through
// Node do the watching, and searching falls back to reading the folders (findFiles in folders.ts).
import { existsSync, watch as nodeWatch, type FSWatcher } from 'node:fs';
import { dirname, join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import koffi from 'koffi';
import type { FileChange } from '../shared/types';

/** What the worker is told and what it answers (see watcher.ts). */
export type FilesRequest = { type: 'watch'; roots: string[] } | { type: 'find'; id: number; root: string; query: string; limit: number };
export type FilesReply =
  | { type: 'ready'; engine: 'blood' | 'node' }
  | { type: 'changes'; root: string; changes: FileChange[]; lost: boolean }
  | { type: 'indexed'; root: string; files: number; ms: number }
  | { type: 'found'; id: number; paths: string[] | null };

const { dll, ignore } = workerData as { dll: string; ignore: string[] };
const port = parentPort!;
const send = (reply: FilesReply) => port.postMessage(reply);

/** Changes closer together than this come as one. */
const COALESCE = 60;
const LOOK_EVERY = 80;
const IGNORE = Buffer.from(ignore.join('\n'), 'utf8');

type Native = ReturnType<typeof loadNative>;
function loadNative() {
  if (process.platform !== 'win32' || !existsSync(dll)) {
    return null;
  }
  try {
    // Microsoft's C runtime isn't part of Windows, so it ships next to the DLL; once loaded, the DLL finds it.
    const runtime = join(dirname(dll), 'vcruntime140.dll');
    if (existsSync(runtime)) {
      koffi.load(runtime);
    }
    const lib = koffi.load(dll);
    return {
      watchOpen: lib.func('uint64_t rout_watch_open(const uint8_t *root, size_t root_len, uint32_t coalesce_ms, const uint8_t *ignore, size_t ignore_len)'),
      watchNext: lib.func('int64_t rout_watch_next(uint64_t handle, uint32_t timeout_ms, _Out_ uint8_t *out, size_t out_len)'),
      watchClose: lib.func('bool rout_watch_close(uint64_t handle)'),
      indexOpen: lib.func('uint64_t rout_index_open(const uint8_t *root, size_t root_len, const uint8_t *ignore, size_t ignore_len)'),
      indexChange: lib.func('int64_t rout_index_change(uint64_t handle, const uint8_t *batch, size_t batch_len)'),
      indexSearch: lib.func('int64_t rout_index_search(uint64_t handle, const uint8_t *query, size_t query_len, uint32_t limit, _Out_ uint8_t *out, size_t out_len)'),
      indexClose: lib.func('bool rout_index_close(uint64_t handle)'),
    };
  } catch (error) {
    console.error('rout_files.dll could not be loaded', error);
    return null;
  }
}

const native: Native = loadNative();
const out = Buffer.alloc(256 * 1024);

interface Watched {
  root: string;
  close: () => void;
  /** Looks for changes now (the native watcher is asked, Node's calls back). */
  look?: () => void;
  find?: (query: string, limit: number) => string[];
}

const watched = new Map<string, Watched>();

const KINDS: Record<string, FileChange['kind']> = { '+': 'made', '~': 'written', '-': 'gone' };

function watchNative(lib: NonNullable<Native>, root: string): Watched | null {
  const name = Buffer.from(root, 'utf8');
  const watch = lib.watchOpen(name, name.length, COALESCE, IGNORE, IGNORE.length);
  if (!Number(watch)) {
    return null;
  }
  // The watch comes first, so nothing that happens while the folder is read is missed.
  const started = performance.now();
  const index = lib.indexOpen(name, name.length, IGNORE, IGNORE.length);
  if (Number(index)) {
    send({ type: 'indexed', root, files: Number(lib.indexChange(index, Buffer.alloc(1), 0)), ms: Math.round(performance.now() - started) });
  }
  return {
    root,
    look: () => {
      for (;;) {
        const length = Number(lib.watchNext(watch, 0, out, out.length));
        if (length <= 0) {
          return;
        }
        const batch = out.subarray(0, length);
        if (Number(index)) {
          lib.indexChange(index, batch, length);
        }
        const lines = batch.toString('utf8').split('\n').filter(Boolean);
        const changes = lines.filter((line) => KINDS[line[0]]).map((line) => ({ kind: KINDS[line[0]], rel: line.slice(1) }));
        send({ type: 'changes', root, changes, lost: lines.includes('!') });
      }
    },
    find: Number(index)
      ? (query, limit) => {
          const text = Buffer.from(query, 'utf8');
          const length = Number(lib.indexSearch(index, text, text.length, limit, out, out.length));
          return length > 0 ? out.toString('utf8', 0, length).split('\n').filter(Boolean) : [];
        }
      : undefined,
    close: () => {
      lib.watchClose(watch);
      if (Number(index)) {
        lib.indexClose(index);
      }
    },
  };
}

/** Whether something in a path is one of the ignored names (Node watches everything). */
function ignored(rel: string): boolean {
  return ignore.some((rule) => (rule.includes('/') ? rel.startsWith(rule.replace(/^\/|\*$/g, '')) : rel.split('/').includes(rule)));
}

function watchNode(root: string): Watched | null {
  let watcher: FSWatcher;
  let pending = new Map<string, FileChange>();
  let timer: NodeJS.Timeout | null = null;
  try {
    watcher = nodeWatch(root, { recursive: true }, (event, name) => {
      if (!name) {
        send({ type: 'changes', root, changes: [], lost: true });
        return;
      }
      const rel = name.toString().replace(/\\/g, '/');
      if (ignored(rel)) {
        return;
      }
      const kind = event === 'change' ? 'written' : existsSync(join(root, rel)) ? 'made' : 'gone';
      // Making a file is a "made" and then a "written": it's still new.
      pending.set(rel, { kind: kind === 'written' && pending.get(rel)?.kind === 'made' ? 'made' : kind, rel });
      timer ??= setTimeout(() => {
        timer = null;
        const changes = [...pending.values()];
        pending = new Map();
        send({ type: 'changes', root, changes, lost: false });
      }, COALESCE);
    });
  } catch {
    return null;
  }
  watcher.on('error', () => undefined);
  return { root, close: () => watcher.close() };
}

function setRoots(roots: string[]): void {
  const wanted = new Set(roots);
  for (const [root, entry] of watched) {
    if (!wanted.has(root)) {
      entry.close();
      watched.delete(root);
    }
  }
  for (const root of wanted) {
    if (!watched.has(root)) {
      const entry = (native && watchNative(native, root)) ?? watchNode(root);
      if (entry) {
        watched.set(root, entry);
      }
    }
  }
}

port.on('message', (request: FilesRequest) => {
  if (request.type === 'watch') {
    setRoots(request.roots);
  } else {
    const entry = watched.get(request.root);
    entry?.look?.();
    send({ type: 'found', id: request.id, paths: entry?.find ? entry.find(request.query, request.limit) : null });
  }
});

setInterval(() => watched.forEach((entry) => entry.look?.()), LOOK_EVERY);
send({ type: 'ready', engine: native ? 'blood' : 'node' });
