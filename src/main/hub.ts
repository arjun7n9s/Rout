// The hub: a small MCP server (rout-hub.exe, native/hub) that Rout hands to every agent it starts. Through it the
// agents in a folder share its memory (.rout/memory), read each other's chats and see what's on the shelf. It works on
// Rout's own files, so there is nothing to keep in sync, and without the program agents simply don't get it. A second
// one, rout-web.exe (native/web), reads web pages for them.
import { app } from 'electron';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ShelfItem } from '../shared/types';

/** One MCP server, the way ACP describes it in session/new and session/load. */
export interface McpServer {
  name: string;
  command: string;
  args: string[];
  env: Array<{ name: string; value: string }>;
}

let sharing = true;
let shelfOn = true;
let webReader = false;
let lastShelf = '';

function program(name: string): string {
  const folder = app.isPackaged ? join(process.resourcesPath, 'native') : join(app.getAppPath(), 'native', 'out');
  return join(folder, name);
}

function shelfFile(): string {
  return join(app.getPath('userData'), 'hub', 'shelf.json');
}

export function configureHub(options: { share: boolean; shelf: boolean; web: boolean }): void {
  sharing = options.share;
  shelfOn = options.shelf;
  webReader = options.web;
  if (!sharing || !shelfOn) {
    lastShelf = '';
    rmSync(shelfFile(), { force: true });
  }
}

/** Keeps the hub's copy of the shelf: only what an agent needs to find things. */
export function shareShelf(items: ShelfItem[] | undefined): void {
  if (!sharing || !shelfOn || !Array.isArray(items)) {
    return;
  }
  const text = JSON.stringify(items.map(({ kind, name, path, url, text: words }) => ({ kind, name, path, url, text: words })));
  if (text === lastShelf) {
    return;
  }
  lastShelf = text;
  try {
    mkdirSync(dirname(shelfFile()), { recursive: true });
    writeFileSync(`${shelfFile()}.tmp`, text);
    renameSync(`${shelfFile()}.tmp`, shelfFile());
  } catch (error) {
    console.error('Could not share the shelf', error);
  }
}

/** The MCP servers for an agent's session in a folder. */
export function hubServers(agent: string, folder: string): McpServer[] {
  const servers: McpServer[] = [];
  if (sharing && existsSync(program('rout-hub.exe'))) {
    const shelf = shelfOn ? ['--shelf', shelfFile()] : [];
    servers.push({ name: 'rout', command: program('rout-hub.exe'), args: ['--folder', folder, '--agent', agent, ...shelf], env: [] });
  }
  // Reads web pages for agents (native/web). It gets nothing of yours: not the folder, not even its name.
  if (webReader && existsSync(program('rout-web.exe'))) {
    servers.push({ name: 'rout-web', command: program('rout-web.exe'), args: [], env: [] });
  }
  return servers;
}
