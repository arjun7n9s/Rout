// Agents are console programs, and so are the tools they run (git, npm, shells). Started from a GUI app that has no
// console, each of those gets a console window of its own, which pops up over whatever you're doing. So Rout gives
// itself a console that has no window and starts agents attached to it: they, and everything they start, share it.
import { ipcMain } from 'electron';
import { spawn } from 'node:child_process';
import * as w32 from './win32';

let shared = false;

export function prepareConsole(): void {
  if (process.platform === 'win32') {
    shared = w32.allocWindowlessConsole();
  }
}

/** Start child processes with no console at all? Only where Windows can't give Rout a windowless one to share. */
export function hideChildConsole(): boolean {
  return !shared;
}


/** Test hook: runs a script with node exactly the way agents are started, and reports how it went. */
export function registerConsoleTestIpc(): void {
  if (process.env.ROUT_TEST !== '1') {
    return;
  }
  ipcMain.handle('console:test-spawn', (_event, script: string) => {
    return new Promise((resolve) => {
      const child = spawn('node', [script], { windowsHide: hideChildConsole(), stdio: ['pipe', 'pipe', 'pipe'] });
      let output = '';
      child.stdout.on('data', (data: Buffer) => {
        output += data.toString('utf8');
      });
      child.on('error', (error) => resolve({ shared, code: -1, output: String(error) }));
      child.on('exit', (code) => resolve({ shared, code, output }));
    });
  });
}
