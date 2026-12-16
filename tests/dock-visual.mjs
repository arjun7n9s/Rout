// The eyes-on check for docking: embeds a window into Rout, puts Rout on screen for about two seconds, and saves a
// screenshot of exactly Rout's rectangle to shots/. It does nothing if a fullscreen window is in front.
// Usage: node tests/dock-visual.mjs [electron|forms|chrome]
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import koffi from 'koffi';
import { appRoot, launchApp, shotsDir, sleep } from './electron-cdp.mjs';

const kind = process.argv[2] ?? 'electron';
const user32 = koffi.load('user32.dll');
const SetWindowPos = user32.func('bool __stdcall SetWindowPos(intptr_t hwnd, intptr_t after, int x, int y, int cx, int cy, uint32_t flags)');
const FindWindowW = user32.func('intptr_t __stdcall FindWindowW(str16 cls, str16 title)');
const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()');
koffi.struct('VisualRect', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
const GetWindowRect = user32.func('bool __stdcall GetWindowRect(intptr_t hwnd, _Out_ VisualRect *rect)');
const GetSystemMetrics = user32.func('int __stdcall GetSystemMetrics(int index)');

const title = `Rout visual subject ${Date.now() % 100000}`;
const electronExe = path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
let subject = null;
if (kind === 'electron') {
  subject = spawn(electronExe, [path.join(appRoot, 'tests', 'fixtures', 'embed-subject'), `--title=${title}`], { stdio: 'ignore' });
} else if (kind === 'forms') {
  subject = spawn(
    'powershell.exe',
    ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = '${title}'; $f.StartPosition = 'Manual'; $f.Location = New-Object Drawing.Point(-2600, 120); $f.Size = New-Object Drawing.Size(700, 500); $f.BackColor = [Drawing.Color]::FromArgb(40, 120, 220); [System.Windows.Forms.Application]::Run($f)`],
    { stdio: 'ignore' },
  );
}

const app = await launchApp({ port: 9349, profile: 'dock-visual' });
const S = '__rout.getState()';
try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  await app.waitFor(`${S}.dockAvailable === true`, 10000);
  if (kind === 'chrome') {
    await app.evaluate(`${S}.setMode('browser')`);
    await app.evaluate(`${S}.openInBrowser('chrome', 'https://example.com/')`);
    await app.waitFor(`(() => { const t = ${S}.ui.browser.tabs.find((x) => x.dock); return t && t.dock.state === 'live'; })()`, 25000, 300);
    await sleep(2500);
  } else {
    const target = await app.waitFor(`window.rout.dock.windows().then((list) => list.find((w) => w.title === ${JSON.stringify(title)}) || null)`, 20000, 400);
    await app.evaluate(`${S}.dockWindow(${target.hwnd}, ${JSON.stringify(title)})`);
    await sleep(1500);
  }
  const front = {};
  GetWindowRect(Number(GetForegroundWindow()), front);
  if (front.left <= 0 && front.top <= 0 && front.right >= GetSystemMetrics(0) && front.bottom >= GetSystemMetrics(1)) {
    console.log('Skipped: a fullscreen window is in front.');
  } else {
    const rout = Number(FindWindowW('Chrome_WidgetWin_1', 'Rout'));
    // Top-left of the screen, topmost, without focus. This process isn't DPI aware, so sizes are in scaled units.
    SetWindowPos(rout, -1, 0, 0, 1152, 720, 0x0010 | 0x0040);
    await sleep(1400);
    const scale = await app.evaluate('window.devicePixelRatio');
    const width = Math.round(1152 * scale);
    const height = Math.round(720 * scale);
    const out = path.join(shotsDir, `dock-visual-${kind}.png`);
    spawnSync(
      'powershell.exe',
      ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Drawing; Add-Type 'using System.Runtime.InteropServices; public class Dpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'; [Dpi]::SetProcessDPIAware() | Out-Null; $b = New-Object Drawing.Bitmap ${width},${height}; $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(0,0,0,0,$b.Size); $b.Save('${out}')`],
      { stdio: 'ignore' },
    );
    SetWindowPos(rout, -2, -3200, 20, 1440, 900, 0x0010);
    console.log(`Saved ${out}`);
  }
  if (kind === 'chrome') {
    const tab = await app.evaluate(`${S}.ui.browser.tabs.find((x) => x.dock)`);
    if (tab) {
      await app.evaluate(`${S}.closeTab(${JSON.stringify(tab.id)})`);
      await sleep(1500);
    }
  }
} catch (error) {
  console.log('Failed:', error.message);
} finally {
  await app.close();
  if (subject?.pid) {
    spawnSync('taskkill', ['/PID', String(subject.pid), '/T', '/F'], { stdio: 'ignore' });
  }
}
