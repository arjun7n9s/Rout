// A window for Rout to film, off the screen. It does by itself what a hand would do to it, once the file it's given appears.
const { app, BrowserWindow } = require('electron');
const { existsSync } = require('node:fs');
const { join } = require('node:path');

app.setPath('userData', join(process.argv.at(-1), 'shown'));
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.whenReady().then(async () => {
  const window = new BrowserWindow({ x: -5000, y: 100, width: 1000, height: 660, show: false, skipTaskbar: true, focusable: false, autoHideMenuBar: true, webPreferences: { backgroundThrottling: false } });
  await window.loadURL(`data:text/html,${encodeURIComponent(`<!doctype html><title>Pier</title><style>
    body { margin: 0; background: #f4f0e8; font: 600 22px "Segoe UI"; color: #1b1a17; overflow: hidden; }
    button { position: absolute; left: 60px; top: 70px; padding: 16px 28px; border: 0; border-radius: 12px; background: #d8431f; color: #fff; font: inherit; }
    #panel { position: absolute; left: 560px; top: 90px; width: 380px; height: 430px; border-radius: 18px; background: #fff; box-shadow: 0 20px 60px rgba(0, 0, 0, .18); visibility: hidden; }
    #name { position: absolute; left: 34px; top: 60px; width: 300px; height: 44px; border-bottom: 3px solid #d8431f; font-size: 30px; }
  </style><button>New project</button><div id="panel"><div id="name"></div></div>`)}`);
  window.showInactive();
  const wait = setInterval(() => {
    if (!existsSync(join(process.argv.at(-1), 'go'))) {
      return;
    }
    clearInterval(wait);
    void window.webContents.executeJavaScript(`
      setTimeout(() => (document.getElementById('panel').style.visibility = 'visible'), 1000);
      [...'Harbour'].forEach((letter, i) => setTimeout(() => (document.getElementById('name').textContent += letter), 2200 + i * 130));
    `);
  }, 10);
});
