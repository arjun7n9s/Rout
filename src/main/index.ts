// Rout main process: window, IPC wiring and lifecycle.
import { app, BrowserWindow, ipcMain, Menu, shell } from 'electron';
import { isAbsolute, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { loadWindowBounds, registerStoreIpc, saveWindowBounds } from './store';
import { registerFolderIpc } from './folders';
import { AcpHost } from './agents';
import { registerChatIpc } from './chat';
import { registerAppsIpc } from './apps';
import { handleWebContents, prepareWebSession, registerBrowserIpc } from './browser';
import { attachDockHost, closeAllDocks, closeDocksOnQuit, registerDockIpc, releaseAllDocks } from './dock';
import { registerIconIpc } from './icons';
import { setupUpdates } from './updates';
import { prepareConsole, registerConsoleTestIpc } from './console';
import { askToQuit, registerSettingsIpc, shouldConfirmQuit } from './settings';
import { registerFileIpc, registerFileScheme } from './files';
import { registerUsageIpc } from './usage';
import { registerShelfIpc } from './shelf';
import { registerWatcherIpc } from './watcher';
import { registerMotion } from './motion';
import { BENCH_FLAG, startBench } from './motion/bench-main';

// Motion's workbench is this same program, started a second time to run models on the graphics card.
const bench = process.argv.includes(BENCH_FLAG);

// Rout.exe --profile=D:\somewhere runs next to the usual one, with settings, films list and tools of its own.
const profile = process.env.ROUT_USER_DATA || app.commandLine.getSwitchValue('profile');
if (profile) {
  app.setPath('userData', resolve(profile));
}
if (process.env.ROUT_DEBUG_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.ROUT_DEBUG_PORT);
}
// Docked apps are embedded as child windows. Chromium normally draws through DirectComposition with no GDI surface
// (WS_EX_NOREDIRECTIONBITMAP), and classic child windows can't show up on such a window, so Rout opts out.
// GPU acceleration stays on.
if (process.platform === 'win32' && process.env.ROUT_DIRECT_COMPOSITION !== '1') {
  app.commandLine.appendSwitch('disable-direct-composition');
}
// Before anything is spawned: a windowless console for agents to share, so their tools never pop up terminals.
if (!bench) {
  prepareConsole();
}
// Automated checks run the window off-screen and unfocused, so they never get in the user's way.
const testMode = process.env.ROUT_TEST === '1';
if (testMode) {
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
}

if (!bench) {
  registerFileScheme();
}

let mainWindow: BrowserWindow | null = null;
const host = new AcpHost(() => mainWindow);
let motion: ReturnType<typeof registerMotion> | null = null;

// Packaged builds take the icon from the executable; running from source, use the one in build/.
function windowIcon(): string | undefined {
  const icon = join(app.getAppPath(), 'build', 'icon.ico');
  return existsSync(icon) ? icon : undefined;
}

function createWindow(): void {
  const bounds = loadWindowBounds();
  mainWindow = new BrowserWindow({
    width: bounds?.width ?? 1440,
    height: bounds?.height ?? 900,
    x: testMode ? -3200 : bounds?.x,
    y: testMode ? 20 : bounds?.y,
    minWidth: 1080,
    minHeight: 680,
    frame: false,
    show: false,
    title: 'Rout',
    icon: windowIcon(),
    backgroundColor: '#040807',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      spellcheck: true,
      // Chromium's own PDF viewer, for PDFs opened in the IDE.
      plugins: true,
      // A film's own page on a screen in its studio (src/stage/pages.ts). Only here: the browser's tabs are windows of their own.
      enableBlinkFeatures: 'CanvasDrawElement',
      backgroundThrottling: !testMode,
    },
  });
  if (bounds?.maximized && !testMode) {
    mainWindow.maximize();
  }
  mainWindow.once('ready-to-show', () => (testMode ? mainWindow?.showInactive() : mainWindow?.show()));
  mainWindow.on('maximize', () => mainWindow?.webContents.send('win:maximized', true));
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('win:maximized', false));
  let quitConfirmed = false;
  let closingDocks = false;
  mainWindow.on('close', (event) => {
    if (!quitConfirmed && shouldConfirmQuit() && mainWindow) {
      // An agent is still working: ask first (Settings › General).
      event.preventDefault();
      const win = mainWindow;
      void askToQuit(win).then((quit) => {
        if (quit) {
          quitConfirmed = true;
          win.close();
        }
      });
      return;
    }
    if (!closingDocks && closeDocksOnQuit()) {
      // Settings say docked apps close with Rout: ask them to close, then finish closing.
      event.preventDefault();
      closingDocks = true;
      void closeAllDocks().finally(() => mainWindow?.close());
      return;
    }
    // Otherwise docked windows go back to being normal windows before Rout's window goes away.
    releaseAllDocks();
    if (!testMode) {
      saveWindowBounds(mainWindow);
    }
  });
  attachDockHost(mainWindow);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // No default menu: its Ctrl+R would reload the whole UI. F12 / Ctrl+Shift+I still open DevTools.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const devtools = input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'));
    if (devtools) {
      event.preventDefault();
      mainWindow?.webContents.toggleDevTools();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  // A file dropped where nothing takes it would otherwise replace Rout's page with the file.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow?.webContents.getURL()) {
      event.preventDefault();
    }
  });

  // Embedded web apps (ChatGPT, Gemini, browser tabs) never get Node or a preload.
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete (webPreferences as { preload?: string }).preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    if (params.src && !/^(https?:|about:blank)/.test(params.src)) {
      event.preventDefault();
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

if (bench) {
  startBench();
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('app.rout.desktop');
    Menu.setApplicationMenu(null);
    registerStoreIpc();
    registerBrowserIpc(() => mainWindow);
    registerDockIpc();
    await prepareWebSession(() => mainWindow, process.env.ROUT_NO_SHIELDS !== '1');
    app.on('web-contents-created', (_event, contents) => handleWebContents(contents, () => mainWindow));
    registerFolderIpc(() => mainWindow);
    registerWatcherIpc(() => mainWindow);
    host.registerIpc();
    registerChatIpc(() => mainWindow);
    registerAppsIpc();
    registerIconIpc();
    setupUpdates(() => mainWindow, releaseAllDocks);
    registerConsoleTestIpc();
    registerSettingsIpc(() => mainWindow);
    registerFileIpc();
    registerUsageIpc();
    registerShelfIpc();
    motion = registerMotion(() => mainWindow);

    ipcMain.on('win:minimize', () => mainWindow?.minimize());
    ipcMain.on('win:toggle-maximize', () => {
      if (!mainWindow) {
        return;
      }
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      } else {
        mainWindow.maximize();
      }
    });
    ipcMain.on('win:close', () => mainWindow?.close());
    ipcMain.handle('win:is-maximized', () => Boolean(mainWindow?.isMaximized()));
    ipcMain.handle('win:is-focused', () => Boolean(mainWindow?.isFocused()));
    ipcMain.on('win:focus', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) {
          mainWindow.restore();
        }
        mainWindow.focus();
      }
    });
    ipcMain.handle('shell:open-external', (_event, url: string) => {
      if (/^(https?:\/\/|mailto:)/i.test(url)) {
        return shell.openExternal(url);
      }
      return false;
    });
    // Links in agent replies to files outside any open folder: shown in Explorer, never run.
    ipcMain.handle('shell:show-item', (_event, target: string) => {
      if (typeof target !== 'string' || !isAbsolute(target) || !existsSync(target)) {
        return false;
      }
      shell.showItemInFolder(target);
      return true;
    });

    createWindow();
  });

  app.on('window-all-closed', () => {
    host.disposeAll();
    app.quit();
  });

  app.on('before-quit', () => {
    releaseAllDocks();
    host.disposeAll();
    void motion?.close();
  });
}
