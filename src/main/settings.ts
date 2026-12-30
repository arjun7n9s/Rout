// The settings the main process acts on. The UI owns Settings and sends them at startup and on every change.
import { app, dialog, ipcMain, session, shell, type BrowserWindow } from 'electron';
import type { Settings } from '../shared/types';
import { configureDocks } from './dock';
import { configureHub } from './hub';
import { configureUpdates } from './updates';

let confirmQuit = true;
/** Agents working or waiting for you, as the UI last reported. */
let busy = 0;

export function registerSettingsIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('settings:apply', (_event, settings: Partial<Settings>) => {
    configureDocks({ docksOnQuit: settings.docksOnQuit === 'close' ? 'close' : 'keep', adoptWindows: settings.adoptWindows !== false });
    configureUpdates({ auto: settings.autoUpdate !== false });
    configureHub({
      share: settings.shareContext !== false, shelf: settings.shelf !== false,
      web: settings.webReader === true, projectBriefs: settings.projectBriefs,
    });
    confirmQuit = settings.confirmQuit !== false;
    const win = getWindow();
    if (win && !win.isDestroyed() && typeof settings.zoom === 'number') {
      win.webContents.setZoomFactor(Math.min(1.5, Math.max(0.8, settings.zoom)));
    }
    return true;
  });
  ipcMain.on('app:busy', (_event, count: number) => {
    busy = Number(count) || 0;
  });
  // Start with Windows: only an installed copy can register itself.
  ipcMain.handle('settings:login-item', (_event, enable?: boolean) => {
    if (!app.isPackaged || process.platform !== 'win32') {
      return { supported: false, enabled: false };
    }
    if (typeof enable === 'boolean') {
      app.setLoginItemSettings({ openAtLogin: enable });
    }
    return { supported: true, enabled: app.getLoginItemSettings().openAtLogin };
  });
  ipcMain.handle('settings:open-data', () => shell.openPath(app.getPath('userData')));
  // Cookies, sign-ins, cache and site data of Rout's own tabs (and the ChatGPT and Gemini drawer, which share them).
  ipcMain.handle('browser:clear-data', async () => {
    const web = session.fromPartition('persist:rout');
    await web.clearStorageData();
    await web.clearCache();
    return true;
  });
}

/** Closing should wait for a "quit anyway?" answer: an agent is still working and Settings say to ask. */
export function shouldConfirmQuit(): boolean {
  return confirmQuit && busy > 0;
}

export async function askToQuit(win: BrowserWindow): Promise<boolean> {
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    title: 'Rout',
    message: busy === 1 ? 'An agent is still working.' : `${busy} agents are still working.`,
    detail: 'Quitting stops them. Their chats are kept, and you can pick them up next time.',
    buttons: ['Quit anyway', 'Keep working'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return response === 0;
}
