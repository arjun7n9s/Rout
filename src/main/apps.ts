// Desktop apps for the tray: found through Windows' Start apps list and launched by their app ID.
import { ipcMain } from 'electron';
import { execFile, spawn } from 'node:child_process';
import type { StartApp } from '../shared/types';

let cache: StartApp[] | null = null;

function listStartApps(): Promise<StartApp[]> {
  if (cache) {
    return Promise.resolve(cache);
  }
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress'],
      { windowsHide: true, timeout: 20000, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => {
        try {
          const parsed = JSON.parse(stdout) as StartApp | StartApp[];
          cache = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          cache = [];
        }
        if (error) {
          console.error('Get-StartApps failed', error);
        }
        resolve(cache);
      },
    );
  });
}

export function registerAppsIpc(): void {
  ipcMain.handle('apps:list', () => listStartApps());
  ipcMain.handle('apps:launch', (_event, appId: string) => {
    if (!appId || /["&|<>^]/.test(appId)) {
      return false;
    }
    spawn('explorer.exe', [`shell:AppsFolder\\${appId}`], { detached: true, stdio: 'ignore' }).unref();
    return true;
  });
}
