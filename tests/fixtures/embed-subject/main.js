// A plain Electron window used as something to dock in tests: bright magenta, created off-screen, no focus.
// --frameless gives it no system title bar, like most Electron apps.
// With --state=<file> it also reports what's typed into its text box, so tests can see where keys end up, and typing
// "open-window" makes it open a second window, the way an app opens another window of its own.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

app.setPath('userData', path.join(os.tmpdir(), 'rout-embed-subject'));
const title = process.argv.find((arg) => arg.startsWith('--title='))?.slice(8) || 'Rout embed subject';
const statePath = process.argv.find((arg) => arg.startsWith('--state='))?.slice(8);
const frameless = process.argv.includes('--frameless');
// --overlay: no title bar, with Electron's own minimize / maximize / close buttons over the page (like many apps).
const overlay = process.argv.includes('--overlay');
// --color=#rrggbb: another background, to tell two of them apart.
const color = process.argv.find((arg) => arg.startsWith('--color='))?.slice(8) || '#c828a0';

const page = `<body style="margin:0;background:${color};color:white;font:40px sans-serif;display:grid;place-items:center;height:100vh">
<div style="text-align:center">embedded<br><input id="box" style="margin-top:24px;font:20px sans-serif;width:220px"></div>
<script>
const box = document.getElementById('box');
box.focus();
document.addEventListener('mousedown', (event) => { if (event.target !== box) { event.preventDefault(); box.focus(); } });
</script></body>`;

app.whenReady().then(() => {
  const win = new BrowserWindow({
    x: -2600,
    y: 140,
    width: 700,
    height: 500,
    title,
    backgroundColor: color,
    show: false,
    frame: !frameless,
    ...(overlay ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#2b2b2b', symbolColor: '#ffffff', height: 36 } } : {}),
  });
  win.loadURL(`data:text/html,${encodeURIComponent(page)}`);
  win.on('page-title-updated', (event) => event.preventDefault());
  win.once('ready-to-show', () => win.showInactive());
  let second = null;
  if (statePath) {
    setInterval(() => {
      win.webContents
        .executeJavaScript('({ value: document.getElementById("box").value, hasFocus: document.hasFocus() })')
        .then((state) => {
          if (state.value.endsWith('open-window') && !second) {
            second = new BrowserWindow({ x: -2600, y: 160, width: 600, height: 420, title: `${title} (second)`, backgroundColor: '#2878c8', show: false });
            second.loadURL('data:text/html,<body style="margin:0;background:%232878c8"></body>');
            second.on('page-title-updated', (event) => event.preventDefault());
            second.once('ready-to-show', () => second.showInactive());
            second.on('closed', () => {
              second = null;
            });
            win.webContents.executeJavaScript("box.value = box.value.replace(/open-window$/, '')").catch(() => undefined);
            state.value = state.value.replace(/open-window$/, '');
          }
          fs.writeFileSync(statePath, JSON.stringify({ ...state, focused: win.isFocused() }));
        })
        .catch(() => undefined);
    }, 150);
  }
});
