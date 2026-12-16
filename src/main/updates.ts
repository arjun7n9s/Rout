// Updates for installed copies: Rout checks GitHub Releases now and then, downloads a newer version in the background
// and installs it when you restart (or the next time Rout quits). Runs from source and test runs never update.
import { app, ipcMain, type BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateState } from '../shared/types';

const CHECK_EVERY = 4 * 3600 * 1000;

let state: UpdateState = { status: 'off', version: app.getVersion() };
/** Checks on its own every few hours (Settings › About). Checking by hand always works. */
let autoChecks = true;

export function configureUpdates(settings: { auto: boolean }): void {
  autoChecks = settings.auto;
}
let checking: Promise<unknown> | null = null;

export function setupUpdates(getWindow: () => BrowserWindow | null, beforeInstall: () => void): void {
  const enabled = app.isPackaged && process.env.ROUT_TEST !== '1';
  const publish = (patch: Partial<UpdateState>) => {
    state = { ...state, ...patch };
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('update:state', state);
    }
  };
  const check = async () => {
    if (!enabled || state.status === 'ready') {
      return state;
    }
    if (!checking) {
      publish({ status: 'checking', error: undefined });
      checking = autoUpdater
        .checkForUpdates()
        .catch((error: unknown) => publish({ status: 'error', error: String((error as Error)?.message ?? error) }))
        .finally(() => {
          checking = null;
        });
    }
    await checking;
    return state;
  };

  ipcMain.handle('update:state', () => state);
  ipcMain.handle('update:check', () => check());
  ipcMain.handle('update:install', () => {
    if (state.status === 'ready') {
      beforeInstall();
      // Silent install, then Rout starts again on the new version.
      setImmediate(() => autoUpdater.quitAndInstall(true, true));
    }
  });

  if (!enabled) {
    return;
  }
  state = { status: 'idle', version: app.getVersion() };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (info) => publish({ status: 'downloading', next: info.version }));
  autoUpdater.on('update-not-available', () => publish({ status: 'idle', next: undefined }));
  autoUpdater.on('update-downloaded', (info) => publish({ status: 'ready', next: info.version }));
  autoUpdater.on('error', (error) => {
    console.error('Update check failed', error);
    publish({ status: 'error', error: String(error?.message ?? error) });
  });
  setTimeout(() => autoChecks && void check(), 15000);
  setInterval(() => autoChecks && void check(), CHECK_EVERY);
}
