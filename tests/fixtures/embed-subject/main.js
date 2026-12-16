// A plain Electron window used as something to dock in tests: bright magenta, created off-screen, no focus.
// With --state=<file> it also reports what's typed into its text box, so tests can see where keys end up.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

app.setPath('userData', path.join(os.tmpdir(), 'rout-embed-subject'));
const title = process.argv.find((arg) => arg.startsWith('--title='))?.slice(8) || 'Rout embed subject';
const statePath = process.argv.find((arg) => arg.startsWith('--state='))?.slice(8);

const page = `<body style="margin:0;background:#c828a0;color:white;font:40px sans-serif;display:grid;place-items:center;height:100vh">
<div style="text-align:center">embedded<br><input id="box" style="margin-top:24px;font:20px sans-serif;width:220px"></div>
<script>
const box = document.getElementById('box');
box.focus();
document.addEventListener('mousedown', (event) => { if (event.target !== box) { event.preventDefault(); box.focus(); } });
</script></body>`;

app.whenReady().then(() => {
  const win = new BrowserWindow({ x: -2600, y: 140, width: 700, height: 500, title, backgroundColor: '#c828a0', show: false });
  win.loadURL(`data:text/html,${encodeURIComponent(page)}`);
  win.on('page-title-updated', (event) => event.preventDefault());
  win.once('ready-to-show', () => win.showInactive());
  if (statePath) {
    setInterval(() => {
      win.webContents
        .executeJavaScript('({ value: document.getElementById("box").value, hasFocus: document.hasFocus() })')
        .then((state) => fs.writeFileSync(statePath, JSON.stringify({ ...state, focused: win.isFocused() })))
        .catch(() => undefined);
    }, 150);
  }
});
