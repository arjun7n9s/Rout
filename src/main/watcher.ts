// Live folders: tells the page what changed in the folders you've added, and answers "find a file" from an index that
// keeps itself up to date. The work happens on a thread of its own (files-worker.ts).
import { app, ipcMain, type BrowserWindow } from 'electron';
import { join, resolve } from 'node:path';
import type { Worker } from 'node:worker_threads';
import type { FilesStatus } from '../shared/types';
import createFilesWorker from './files-worker?nodeWorker';
import type { FilesReply, FilesRequest } from './files-worker';
import { IGNORED, isKnownFolder } from './folders';

/** Chats are saved all the time while agents work; nothing in Rout needs to hear about it. */
const QUIET = ['/.rout/chats.json*'];
const FIND_TIMEOUT = 3000;

let worker: Worker | null = null;
let nextFind = 1;
const finds = new Map<number, (paths: string[] | null) => void>();
const status: FilesStatus = { engine: 'off', folders: {} };

function dllPath(): string {
  const folder = app.isPackaged ? join(process.resourcesPath, 'native') : join(app.getAppPath(), 'native', 'out');
  return join(folder, 'rout_files.dll');
}

function tell(request: FilesRequest): void {
  worker?.postMessage(request);
}

/** The best matches for a file name typed any which way, or null when there's no index to ask. */
export function findInIndex(root: string, query: string, limit: number): Promise<string[] | null> {
  if (!worker || status.engine !== 'blood') {
    return Promise.resolve(null);
  }
  const id = nextFind++;
  return new Promise((done) => {
    const timer = setTimeout(() => finds.get(id)?.(null), FIND_TIMEOUT);
    finds.set(id, (paths) => {
      clearTimeout(timer);
      finds.delete(id);
      done(paths);
    });
    tell({ type: 'find', id, root: resolve(root), query, limit });
  });
}

export function registerWatcherIpc(getWindow: () => BrowserWindow | null): void {
  const thread = createFilesWorker({ workerData: { dll: process.env.ROUT_NO_NATIVE === '1' ? '' : dllPath(), ignore: [...IGNORED, ...QUIET] } });
  worker = thread;
  thread.unref();
  thread.on('message', (reply: FilesReply) => {
    switch (reply.type) {
      case 'ready':
        status.engine = reply.engine;
        break;
      case 'indexed':
        status.folders[reply.root] = { files: reply.files, ms: reply.ms };
        break;
      case 'found':
        finds.get(reply.id)?.(reply.paths);
        break;
      case 'changes':
        getWindow()?.webContents.send('folders:changed', { root: reply.root, changes: reply.changes, lost: reply.lost });
        break;
    }
  });
  // Without it folders still work, they just don't update on their own.
  thread.on('error', (error) => {
    console.error('Watching folders stopped', error);
    worker = null;
    status.engine = 'off';
    finds.forEach((done) => done(null));
  });
  // The page says which folders are listed; only ones you've added count.
  ipcMain.handle('folders:watch', (_event, paths: string[]) => {
    const roots = (Array.isArray(paths) ? paths.map(String) : []).filter(isKnownFolder).map((path) => resolve(path));
    for (const root of Object.keys(status.folders)) {
      if (!roots.includes(root)) {
        delete status.folders[root];
      }
    }
    tell({ type: 'watch', roots });
    return true;
  });
  ipcMain.handle('folders:watch-status', () => status);
}
