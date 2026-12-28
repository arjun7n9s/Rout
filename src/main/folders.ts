// Folders: the native picker, the per-folder .rout\ memory, chat transcripts, the shared brief and file browsing.
import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { existsSync, mkdirSync, promises as fs, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import type { Chat, FileContent, FileEntry, FolderData } from '../shared/types';
import { findInIndex } from './watcher';

export const IGNORED = new Set(['node_modules', '.git', '.next', 'dist', 'out', 'build', '.venv', 'venv', '__pycache__', '.turbo', '.cache']);
const MAX_READ_BYTES = 512 * 1024;

export function folderIdFor(path: string): string {
  return 'f-' + createHash('sha1').update(path.toLowerCase()).digest('hex').slice(0, 12);
}

// Folders you've added (opened this session): the only places the IDE's file viewers may read from.
const knownFolders = new Set<string>();

export function isKnownFolder(root: string): boolean {
  return knownFolders.has(resolve(root).toLowerCase());
}

export function insideFolder(root: string, rel: string): string {
  const full = resolve(root, rel || '.');
  const rootNorm = resolve(root).toLowerCase();
  const fullNorm = full.toLowerCase();
  if (fullNorm !== rootNorm && !fullNorm.startsWith(rootNorm.endsWith(sep) ? rootNorm : rootNorm + sep)) {
    throw new Error('That path is outside the folder');
  }
  return full;
}

async function writeAtomic(target: string, content: string): Promise<void> {
  const temp = `${target}.tmp`;
  await fs.writeFile(temp, content, 'utf8');
  await fs.rename(temp, target);
}

const MEMORY_FILES: Array<[string, string]> = [
  ['brief.md', '# Brief\n\nWhat this folder is, in a few lines. Every agent opened here can read this.\n'],
  ['decisions.md', '# Decisions\n\nDecisions any agent or you made in this folder.\n'],
  ['tasks.md', '# Tasks\n\n- [ ] \n'],
  ['log.md', '# Activity log\n\nRout adds one line here after every agent turn.\n\n'],
];

async function ensureRoutFolder(root: string): Promise<void> {
  const memory = join(root, '.rout', 'memory');
  await fs.mkdir(memory, { recursive: true });
  for (const [name, content] of MEMORY_FILES) {
    const target = join(memory, name);
    if (!existsSync(target)) {
      await fs.writeFile(target, content, 'utf8');
    }
  }
  // Keep .rout out of git without touching the user's .gitignore.
  const gitDir = join(root, '.git');
  if (existsSync(gitDir) && (await fs.stat(gitDir)).isDirectory()) {
    const infoDir = join(gitDir, 'info');
    const excludeFile = join(infoDir, 'exclude');
    await fs.mkdir(infoDir, { recursive: true });
    const current = existsSync(excludeFile) ? await fs.readFile(excludeFile, 'utf8') : '';
    if (!current.split(/\r?\n/).some((line) => line.trim() === '.rout/')) {
      const prefix = current && !current.endsWith('\n') ? '\n' : '';
      await fs.appendFile(excludeFile, `${prefix}.rout/\n`, 'utf8');
    }
  }
}

/** What's known about a folder's chats.json: the chats Rout read or wrote itself, and the file as it was after that. */
interface ChatFile {
  mine: Set<string>;
  stamp: string;
  /** Chats someone else added or went on with (the native window writes this file too). They have to survive. */
  others: Map<string, Chat>;
}
const chatFiles = new Map<string, ChatFile>();

const chatsPath = (root: string): string => join(root, '.rout', 'chats.json');

function stampOf(file: string): string {
  const stat = statSync(file, { throwIfNoEntry: false });
  return stat ? `${stat.mtimeMs}:${stat.size}` : '';
}

/** The chats to write: Rout's own, and whatever others put in the file since it last looked. */
function withOthers(root: string, chats: Chat[]): Chat[] {
  const file = chatFiles.get(root) ?? { mine: new Set<string>(), stamp: '', others: new Map<string, Chat>() };
  chatFiles.set(root, file);
  if (stampOf(chatsPath(root)) !== file.stamp) {
    const own = new Map(chats.map((chat) => [chat.id, chat]));
    try {
      const saved = JSON.parse(readFileSync(chatsPath(root), 'utf8')) as Chat[];
      for (const chat of Array.isArray(saved) ? saved : []) {
        // One that Rout knows and doesn't have any more was deleted here.
        if (own.has(chat.id) ? chat.updated > own.get(chat.id)!.updated : !file.mine.has(chat.id)) {
          file.others.set(chat.id, chat);
        }
      }
    } catch {
      // no file yet, or not one of ours
    }
  }
  const all = chats.map((chat) => {
    const other = file.others.get(chat.id);
    if (other && other.updated > chat.updated) {
      return other;
    }
    file.others.delete(chat.id);
    return chat;
  });
  for (const chat of chats) {
    file.mine.add(chat.id);
  }
  return [...all, ...[...file.others.values()].filter((other) => !chats.some((chat) => chat.id === other.id))];
}

export async function openFolder(path: string): Promise<FolderData> {
  const stat = await fs.stat(path);
  if (!stat.isDirectory()) {
    throw new Error('Not a folder');
  }
  knownFolders.add(resolve(path).toLowerCase());
  await ensureRoutFolder(path);
  let chats: Chat[] = [];
  try {
    const parsed = JSON.parse(await fs.readFile(join(path, '.rout', 'chats.json'), 'utf8'));
    if (Array.isArray(parsed)) {
      chats = parsed as Chat[];
      chatFiles.set(path, { mine: new Set(chats.map((chat) => chat.id)), stamp: stampOf(chatsPath(path)), others: new Map() });
    }
  } catch {
    chats = [];
  }
  // A turn that was running when Rout closed cannot still be running.
  for (const chat of chats) {
    if (chat.status === 'working') {
      chat.status = 'idle';
    }
  }
  return {
    folder: { id: folderIdFor(path), name: basename(path) || path, path },
    chats,
    hasBrief: existsSync(join(path, 'AGENTS.md')),
    git: existsSync(join(path, '.git')),
  };
}

function briefTemplate(name: string): string {
  return [
    `# ${name}`,
    '',
    'Shared brief: every agent opened in this folder reads this file.',
    '',
    '## Project',
    '- What this folder is, in two lines.',
    '',
    '## How to work here',
    '- Read `.rout/memory/brief.md` and `.rout/memory/decisions.md` before big changes.',
    '- `.rout/memory/log.md` lists what the other agents did here, newest last.',
    '- Write decisions you make into `.rout/memory/decisions.md`.',
    '- Run the tests before you say you are done.',
    '',
  ].join('\n');
}

async function setupBrief(root: string, name: string): Promise<string[]> {
  const created: string[] = [];
  const agentsFile = join(root, 'AGENTS.md');
  if (!existsSync(agentsFile)) {
    await fs.writeFile(agentsFile, briefTemplate(name), 'utf8');
    created.push('AGENTS.md');
  }
  const claudeFile = join(root, 'CLAUDE.md');
  if (!existsSync(claudeFile)) {
    await fs.writeFile(claudeFile, '@AGENTS.md\n', 'utf8');
    created.push('CLAUDE.md');
  } else {
    const current = await fs.readFile(claudeFile, 'utf8');
    if (!current.includes('@AGENTS.md')) {
      await fs.appendFile(claudeFile, `${current.endsWith('\n') ? '' : '\n'}\n@AGENTS.md\n`, 'utf8');
      created.push('CLAUDE.md (import added)');
    }
  }
  return created;
}

async function listDir(root: string, rel: string): Promise<FileEntry[]> {
  const dir = insideFolder(root, rel);
  const entries = await fs.readdir(dir, { withFileTypes: true });
  return entries
    .filter((entry) => !(entry.isDirectory() && IGNORED.has(entry.name)))
    .map((entry) => ({
      name: entry.name,
      rel: rel ? `${rel}/${entry.name}` : entry.name,
      dir: entry.isDirectory(),
    }))
    .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) : a.dir ? -1 : 1));
}

async function readText(root: string, rel: string): Promise<FileContent> {
  const target = insideFolder(root, rel);
  const stat = await fs.stat(target);
  const handle = await fs.open(target, 'r');
  try {
    const length = Math.min(stat.size, MAX_READ_BYTES);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, 0);
    const binary = buffer.subarray(0, Math.min(length, 8000)).includes(0);
    return { text: binary ? '' : buffer.toString('utf8'), binary, truncated: stat.size > MAX_READ_BYTES, size: stat.size };
  } finally {
    await handle.close();
  }
}

async function findFiles(root: string, query: string, limit = 40): Promise<string[]> {
  const indexed = await findInIndex(root, query, limit);
  if (indexed) {
    return indexed;
  }
  // No index: look through the folder itself, as far as that stays quick.
  const needle = query.toLowerCase();
  const found: string[] = [];
  const queue: string[] = [''];
  let visited = 0;
  while (queue.length && found.length < limit && visited < 6000) {
    const rel = queue.shift() as string;
    let entries: FileEntry[] = [];
    try {
      entries = await listDir(root, rel);
    } catch {
      continue;
    }
    for (const entry of entries) {
      visited += 1;
      if (entry.dir) {
        queue.push(entry.rel);
      } else if (entry.rel.toLowerCase().includes(needle)) {
        found.push(entry.rel);
        if (found.length >= limit) {
          break;
        }
      }
    }
  }
  return found;
}

export function registerFolderIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('folders:pick', async () => {
    const win = getWindow();
    const options: Electron.OpenDialogOptions = { title: 'Add a folder to Rout', properties: ['openDirectory', 'createDirectory'] };
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
  });
  ipcMain.handle('folders:open', (_event, path: string) => openFolder(path));
  ipcMain.handle('folders:save-chats', async (_event, path: string, chats: Chat[]) => {
    await fs.mkdir(join(path, '.rout'), { recursive: true });
    await writeAtomic(chatsPath(path), JSON.stringify(withOthers(path, chats), null, 1));
    chatFiles.get(path)!.stamp = stampOf(chatsPath(path));
    return true;
  });
  ipcMain.handle('folders:append-log', async (_event, path: string, line: string) => {
    await fs.mkdir(join(path, '.rout', 'memory'), { recursive: true });
    await fs.appendFile(join(path, '.rout', 'memory', 'log.md'), `${line.replace(/\r?\n/g, ' ')}\n`, 'utf8');
    return true;
  });
  ipcMain.handle('folders:setup-brief', (_event, path: string, name: string) => setupBrief(path, name));
  ipcMain.handle('folders:list', (_event, path: string, rel: string) => listDir(path, rel));
  ipcMain.handle('folders:read', (_event, path: string, rel: string) => readText(path, rel));
  ipcMain.handle('folders:find', (_event, path: string, query: string) => findFiles(path, query));
  ipcMain.handle('folders:reveal', (_event, path: string, rel?: string) => {
    if (rel) {
      shell.showItemInFolder(insideFolder(path, rel));
      return true;
    }
    return shell.openPath(path);
  });
  ipcMain.handle('folders:exists', (_event, path: string) => existsSync(path));
  ipcMain.handle('folders:write', async (_event, path: string, rel: string, text: string) => {
    const target = insideFolder(path, rel);
    await writeAtomic(target, text);
    return true;
  });
  ipcMain.handle('folders:create-file', async (_event, path: string, rel: string) => {
    const clean = rel.replace(/\\/g, '/').replace(/^\/+/, '').trim();
    if (!clean) {
      throw new Error('Give the file a name');
    }
    const target = insideFolder(path, clean);
    if (existsSync(target)) {
      return clean;
    }
    await fs.mkdir(resolve(target, '..'), { recursive: true });
    await fs.writeFile(target, '', 'utf8');
    return clean;
  });
  // Used while the window closes, so the last chat changes are on disk before Rout quits.
  ipcMain.on('folders:save-chats-sync', (event, path: string, chats: Chat[]) => {
    try {
      mkdirSync(join(path, '.rout'), { recursive: true });
      const target = chatsPath(path);
      writeFileSync(`${target}.tmp`, JSON.stringify(withOthers(path, chats), null, 1), 'utf8');
      renameSync(`${target}.tmp`, target);
      chatFiles.get(path)!.stamp = stampOf(target);
      event.returnValue = true;
    } catch (error) {
      console.error('Could not save chats', error);
      event.returnValue = false;
    }
  });
  ipcMain.handle('folders:relative', (_event, root: string, full: string) => relative(root, full));
}
