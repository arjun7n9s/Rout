// A plain Electron window used as something to dock in tests: bright magenta, created off-screen, no focus.
const path = require('node:path');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

app.setPath('userData', path.join(os.tmpdir(), 'rout-embed-subject'));
const title = process.argv.find((arg) => arg.startsWith('--title='))?.slice(8) || 'Rout embed subject';

app.whenReady().then(() => {
  const win = new BrowserWindow({ x: -2600, y: 140, width: 700, height: 500, title, backgroundColor: '#c828a0', show: false });
  win.loadURL('data:text/html,<body style="margin:0;background:%23c828a0;color:white;font:40px sans-serif;display:grid;place-items:center;height:100vh">embedded</body>');
  win.on('page-title-updated', (event) => event.preventDefault());
  win.once('ready-to-show', () => win.showInactive());
});
