// App-level storage in %APPDATA%\Rout: UI state, window bounds, secrets (encrypted) and the custom wallpaper.
import { app, BrowserWindow, ipcMain, safeStorage } from 'electron';
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { ShelfItem } from '../shared/types';
import { shareShelf } from './hub';

function filePath(name: string): string {
  return join(app.getPath('userData'), name);
}

function readJson<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(filePath(name), 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(name: string, data: unknown): void {
  mkdirSync(app.getPath('userData'), { recursive: true });
  const target = filePath(name);
  const temp = `${target}.tmp`;
  writeFileSync(temp, JSON.stringify(data));
  renameSync(temp, target);
}

export function getSecret(name: string): string | null {
  const stored = readJson<Record<string, string>>('secrets.json', {})[name];
  if (!stored) {
    return null;
  }
  try {
    if (stored.startsWith('enc:')) {
      return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
    }
    if (stored.startsWith('raw:')) {
      return stored.slice(4);
    }
  } catch (error) {
    console.error('Could not read secret', name, error);
  }
  return null;
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

export function loadWindowBounds(): WindowBounds | null {
  return readJson<WindowBounds | null>('window.json', null);
}

export function saveWindowBounds(win: BrowserWindow | null): void {
  if (!win || win.isDestroyed()) {
    return;
  }
  try {
    writeJson('window.json', { ...win.getNormalBounds(), maximized: win.isMaximized() });
  } catch (error) {
    console.error('Could not save window bounds', error);
  }
}

export function registerStoreIpc(): void {
  ipcMain.handle('state:load', () => {
    const state = readJson<{ shelf?: { items?: ShelfItem[] } } | null>('state.json', null);
    shareShelf(state?.shelf?.items);
    return state;
  });

  ipcMain.on('state:save', (_event, state: unknown) => {
    try {
      writeJson('state.json', state);
      shareShelf((state as { shelf?: { items?: ShelfItem[] } } | null)?.shelf?.items);
    } catch (error) {
      console.error('Could not save state', error);
    }
  });

  ipcMain.handle('secrets:set', (_event, name: string, value: string) => {
    const secrets = readJson<Record<string, string>>('secrets.json', {});
    if (!value) {
      delete secrets[name];
    } else if (safeStorage.isEncryptionAvailable()) {
      secrets[name] = `enc:${safeStorage.encryptString(value).toString('base64')}`;
    } else {
      secrets[name] = `raw:${value}`;
    }
    writeJson('secrets.json', secrets);
    return true;
  });

  ipcMain.handle('secrets:has', (_event, name: string) => Boolean(getSecret(name)));

  ipcMain.handle('wallpaper:set', (_event, dataUrl: string | null) => {
    const target = filePath('wallpaper.txt');
    if (!dataUrl) {
      if (existsSync(target)) {
        unlinkSync(target);
      }
      return true;
    }
    mkdirSync(app.getPath('userData'), { recursive: true });
    writeFileSync(target, dataUrl);
    return true;
  });

  ipcMain.handle('wallpaper:get', () => {
    try {
      return readFileSync(filePath('wallpaper.txt'), 'utf8');
    } catch {
      return null;
    }
  });
}
