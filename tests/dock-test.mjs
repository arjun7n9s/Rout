// Docks a throwaway window (created off-screen) into the built app and checks the real geometry:
// placed over its slot, hidden when its tab is hidden or a popover opens, given back on pop-out.
// Usage: node tests/dock-test.mjs [chrome|edge|brave]   (also docks a real browser window for a few seconds)
import { spawn } from 'node:child_process';
import { launchApp, sleep } from './electron-cdp.mjs';

const realBrowser = ['chrome', 'edge', 'brave'].find((name) => process.argv.includes(name)) ?? null;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const title = `Rout dock test ${Date.now() % 100000}`;
const form = spawn(
  'powershell.exe',
  [
    '-NoProfile',
    '-Command',
    `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = '${title}'; $f.StartPosition = 'Manual'; $f.Location = New-Object Drawing.Point(-2600, 120); $f.Size = New-Object Drawing.Size(700, 500); $f.BackColor = 'DarkSlateGray'; [System.Windows.Forms.Application]::Run($f)`,
  ],
  { stdio: 'ignore', windowsHide: false },
);

const app = await launchApp({ port: 9343, profile: 'dock-userdata' });
const S = '__rout.getState()';
try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  await app.waitFor(`${S}.dockAvailable === true`, 10000);
  check('docking available', true);
  const host = await app.evaluate('window.rout.dock.host()');
  check('content origin matches the real client area', host && Math.abs(host.computed.x - host.client.x) <= 1 && Math.abs(host.computed.y - host.client.y) <= 1, JSON.stringify(host));
  await app.evaluate('window.rout.win.toggleMaximize()');
  await sleep(700);
  const maxHost = await app.evaluate('window.rout.dock.host()');
  check('…also when maximized', maxHost && Math.abs(maxHost.computed.x - maxHost.client.x) <= 1 && Math.abs(maxHost.computed.y - maxHost.client.y) <= 1, JSON.stringify(maxHost));
  await app.evaluate('window.rout.win.toggleMaximize()');
  await sleep(500);
  const target = await app.waitFor(`window.rout.dock.windows().then((list) => list.find((w) => w.title === ${JSON.stringify(title)}) || null)`, 15000, 400);
  check('test window listed', Boolean(target), target ? `${target.exe} hwnd ${target.hwnd}` : '');

  await app.evaluate(`${S}.dockWindow(${target.hwnd}, ${JSON.stringify(title)})`);
  await app.waitFor("document.querySelector('.docked-app .dock-slot') !== null", 5000);
  const geometry = async () => app.evaluate(`window.rout.dock.debug()`);
  let info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].placed && !list[0].hidden ? list[0] : null)`, 6000, 200);
  await sleep(400);
  info = (await geometry())[0];
  const slot = await app.evaluate("(() => { const r = document.querySelector('.docked-app .dock-slot').getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; })()");
  const sameTarget = info.target && Math.abs(info.target.x - slot.x) <= 1 && Math.abs(info.target.width - slot.width) <= 1 && Math.abs(info.target.height - slot.height) <= 1;
  check('window target = its slot', sameTarget, `slot ${JSON.stringify(slot)} target ${JSON.stringify(info.target)}`);
  const sameActual = info.actual && info.placed && Math.abs(info.actual.left - info.placed.left) <= 2 && Math.abs(info.actual.right - info.placed.right) <= 2 && Math.abs(info.actual.bottom - info.placed.bottom) <= 2;
  check('window really moved there (physical px)', sameActual, `placed ${JSON.stringify(info.placed)} actual ${JSON.stringify(info.actual)} insets ${JSON.stringify(info.insets)}`);
  check('window visible while its tab shows', info.visible);

  await app.evaluate(`${S}.openTools('library')`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].hidden && list[0].actual && list[0].actual.left < -10000 ? list[0] : null)`, 4000, 150).catch(() => null);
  check('put away when its tab is not shown', Boolean(info));

  const dockId = await app.evaluate(`${S}.ui.appDocks[0].id`);
  await app.evaluate(`${S}.openTools('app:' + ${JSON.stringify(dockId)})`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && !list[0].hidden && list[0].visible ? list[0] : null)`, 4000, 150).catch(() => null);
  check('shown again when its tab comes back', Boolean(info));

  await app.evaluate(`${S}.openOverlay({ kind: 'settings' })`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].hidden ? list[0] : null)`, 4000, 150).catch(() => null);
  check('steps aside while a dialog is open', Boolean(info));
  await app.evaluate(`${S}.closeOverlay()`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && !list[0].hidden ? list[0] : null)`, 4000, 150).catch(() => null);
  check('comes back after the dialog', Boolean(info));

  await app.evaluate(`${S}.toggleToolsWide()`);
  await sleep(700);
  const wideInfo = (await geometry())[0];
  check('follows the slot when it resizes', wideInfo.target && wideInfo.target.width > (info?.target?.width ?? 0) + 100, `${info?.target?.width} -> ${wideInfo.target?.width}`);
  await app.evaluate(`${S}.toggleToolsWide()`);

  await app.evaluate(`${S}.releaseDock(${JSON.stringify(dockId)}, 'popout')`);
  await sleep(600);
  const after = await geometry();
  const listed = await app.evaluate(`window.rout.dock.windows().then((list) => list.some((w) => w.hwnd === ${target.hwnd}))`);
  check('pop out gives the window back', after.length === 0 && listed);

  if (realBrowser) {
    await app.evaluate(`${S}.setMode('browser')`);
    await app.evaluate(`${S}.openInBrowser(${JSON.stringify(realBrowser)}, 'https://example.com/')`);
    const tab = await app.waitFor(`(() => { const t = ${S}.ui.browser.tabs.find((x) => x.dock); return t && t.dock.state === 'live' ? t : null; })()`, 25000, 300).catch(() => null);
    check(`real ${realBrowser} window docked as a tab`, Boolean(tab), tab ? `${tab.title}` : 'no window');
    if (tab) {
      const docked = await app.waitFor(`window.rout.dock.debug().then((list) => { const d = list.find((x) => x.id === ${JSON.stringify(tab.dock.id)}); return d && d.placed && !d.hidden && d.visible ? d : null; })`, 8000, 200).catch(() => null);
      const slot = await app.evaluate("(() => { const r = document.querySelector('.page .dock-slot').getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; })()");
      check(`${realBrowser} sits over the browser area`, docked && docked.target && Math.abs(docked.target.width - slot.width) <= 1, docked ? `target ${JSON.stringify(docked.target)} insets ${JSON.stringify(docked.insets)}` : '');
      await sleep(1500);
      const title = await app.evaluate(`${S}.ui.browser.tabs.find((x) => x.dock)?.title`);
      check('tab title follows the window', /example/i.test(title ?? ''), title);
      await app.shot('dock-browser-tab.png');
      await app.evaluate(`${S}.closeTab(${JSON.stringify(tab.id)})`);
      await sleep(1200);
      const gone = await app.evaluate(`window.rout.dock.windows().then((list) => !list.some((w) => w.hwnd === ${tab.dock.hwnd}))`);
      check(`closing the tab closes that ${realBrowser} window`, gone);
    }
  }
  const errors = app.consoleLines.filter((line) => /^\[(error|exception)\]/.test(line));
  check('no renderer errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (error) {
  check('dock run', false, String(error?.stack ?? error));
} finally {
  await app.close();
  form.kill();
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log(app.logs.join('').split(/\r?\n/).slice(-20).join('\n'));
  }
}
