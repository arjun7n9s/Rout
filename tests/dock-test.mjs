// Embeds a test window (a small Electron app, created off-screen) into the built app and checks it really lives
// inside Rout's window: a child window on its slot, out of the window list, parked when hidden, given back on pop-out.
// Usage: node tests/dock-test.mjs [chrome|edge|brave]   (also embeds a real browser window for a few seconds)
// To see the result with your own eyes, run tests/dock-visual.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appRoot, launchApp, sleep } from './electron-cdp.mjs';

const realBrowser = ['chrome', 'edge', 'brave'].find((name) => process.argv.includes(name)) ?? null;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const title = `Rout dock test ${Date.now() % 100000}`;
const electronExe = path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
const statePath = path.join(os.tmpdir(), `rout-dock-test-${process.pid}.json`);
rmSync(statePath, { force: true });
const subject = spawn(electronExe, [path.join(appRoot, 'tests', 'fixtures', 'embed-subject'), `--title=${title}`, `--state=${statePath}`], { stdio: 'ignore' });
const subjectState = () => {
  try {
    return JSON.parse(readFileSync(statePath, 'utf8'));
  } catch {
    return {};
  }
};
async function waitForSubject(test, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (test(subjectState())) {
      return true;
    }
    await sleep(150);
  }
  return false;
}

const app = await launchApp({ port: 9343, profile: 'dock-userdata' });
const S = '__rout.getState()';
const debug = () => app.evaluate('window.rout.dock.debug()');
const slotRect = (selector) =>
  app.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; })()`);
try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  await app.waitFor(`${S}.dockAvailable === true`, 10000);
  check('docking available', true);
  const target = await app.waitFor(`window.rout.dock.windows().then((list) => list.find((w) => w.title === ${JSON.stringify(title)}) || null)`, 20000, 400);
  check('test window listed as a normal window', Boolean(target), target ? `${target.exe} hwnd ${target.hwnd}` : '');

  await app.evaluate(`${S}.dockWindow(${target.hwnd}, ${JSON.stringify(title)})`);
  await app.waitFor("document.querySelector('.docked-app .dock-slot') !== null", 5000);
  let info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].embedded && list[0].placed && !list[0].parked ? list[0] : null)`, 6000, 200);
  check('embedded as a child of the Rout window', info.embedded);
  const stillTopLevel = await app.evaluate(`window.rout.dock.windows().then((list) => list.some((w) => w.hwnd === ${target.hwnd}))`);
  check('gone from the window list (no taskbar or Alt+Tab entry)', !stillTopLevel);
  await sleep(500);
  info = (await debug())[0];
  const slot = await slotRect('.docked-app .dock-slot');
  const scale = await app.evaluate('window.devicePixelRatio');
  check('sits exactly on its slot', Math.abs(info.placed.left - slot.x * scale) <= 2 && Math.abs(info.placed.top - slot.y * scale) <= 2, `slot ${JSON.stringify(slot)} placed ${JSON.stringify(info.placed)} at ${scale}x`);
  const actual = { left: info.actual.left - info.origin.x, top: info.actual.top - info.origin.y };
  check('Windows agrees about where it is', Math.abs(actual.left - info.placed.left) <= 2 && Math.abs(actual.top - info.placed.top) <= 2, JSON.stringify(actual));
  const dockId = await app.evaluate(`${S}.ui.appDocks[0].id`);
  check('a window you dock gets the keyboard', info.focused === true || (await debug())[0]?.focused === true);

  // Keyboard focus follows clicks: into the docked app, and back to Rout.
  const inDock = { x: Math.round(info.origin.x + (info.placed.left + info.placed.right) / 2), y: Math.round(info.origin.y + info.placed.top + 60) };
  const focusedAfterClick = await app.evaluate(`window.rout.dock.testPress(${JSON.stringify(inDock)})`);
  check('a click on the docked app gives it keyboard focus', focusedAfterClick === dockId, String(focusedAfterClick));
  await app.evaluate("window.rout.dock.testType('example.com/rout')");
  check('typed keys land in the docked app', await waitForSubject((state) => state.value === 'example.com/rout'), JSON.stringify(subjectState()));
  const tabs = await slotRect('.tools-tabs');
  const inRout = { x: Math.round(info.origin.x + (tabs.x + 40) * scale), y: Math.round(info.origin.y + (tabs.y + tabs.height / 2) * scale) };
  const focusedAfterRout = await app.evaluate(`window.rout.dock.testPress(${JSON.stringify(inRout)})`);
  check('a click on Rout takes keyboard focus back', focusedAfterRout === 'rout', String(focusedAfterRout));
  await app.evaluate("window.rout.dock.testType('x')");
  await sleep(600);
  check('keys stop going to the docked app', subjectState().value === 'example.com/rout', JSON.stringify(subjectState()));

  await app.evaluate(`${S}.openTools('library')`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].parked && list[0].actual.left - list[0].origin.x < -10000 ? list[0] : null)`, 4000, 150).catch(() => null);
  check('parked out of view when its tab is not shown', Boolean(info));
  await app.evaluate(`${S}.openTools('app:' + ${JSON.stringify(dockId)})`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && !list[0].parked ? list[0] : null)`, 4000, 150).catch(() => null);
  check('back when its tab comes back', Boolean(info));
  await app.evaluate(`${S}.openOverlay({ kind: 'settings' })`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].parked ? list[0] : null)`, 4000, 150).catch(() => null);
  check('steps aside while a dialog is open', Boolean(info));
  await app.evaluate(`${S}.closeOverlay()`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && !list[0].parked ? list[0] : null)`, 4000, 150).catch(() => null);
  check('comes back after the dialog', Boolean(info));
  await app.evaluate(`${S}.toggleToolsWide()`);
  await sleep(700);
  const wide = (await debug())[0];
  check('follows the slot when it resizes', wide.placed && info?.placed && wide.placed.right - wide.placed.left > info.placed.right - info.placed.left + 100);
  await app.evaluate(`${S}.toggleToolsWide()`);

  await app.evaluate(`${S}.releaseDock(${JSON.stringify(dockId)}, 'popout')`);
  await sleep(700);
  const listedAgain = await app.evaluate(`window.rout.dock.windows().then((list) => list.some((w) => w.hwnd === ${target.hwnd}))`);
  check('pop out makes it a normal window again', listedAgain && (await debug()).length === 0);

  // Desktop mode: the same kind of window docked into an agent pane instead of a tools tab.
  const folder = path.join(os.tmpdir(), `rout-dock-folder-${process.pid}`);
  mkdirSync(folder, { recursive: true });
  await app.evaluate(`${S}.addFolderPath(${JSON.stringify(folder)})`);
  const folderId = await app.waitFor(`${S}.ui.folderList[0] || null`, 8000);
  await app.evaluate(`${S}.openAgent(${JSON.stringify(folderId)}, 'kiro')`);
  await app.waitFor("document.querySelector('.region-agents .pane') !== null", 5000);
  const hasSwitch = await app.evaluate("document.querySelector('.region-agents .pane .mode-switch') !== null");
  check('agent pane has the Terminal / Desktop switch', hasSwitch);
  await app.evaluate(`${S}.dockWindow(${target.hwnd}, ${JSON.stringify(title)})`);
  const paneKey = `${folderId}|kiro`;
  const paneDockId = await app.waitFor(`${S}.ui.appDocks[0]?.state === 'live' ? ${S}.ui.appDocks[0].id : null`, 6000);
  await app.evaluate(`__rout.setState((s) => { s.ui.appDocks[0].pane = ${JSON.stringify(paneKey)}; s.ui.paneMode[${JSON.stringify(paneKey)}] = 'desktop'; s.ui.tools.tab = 'library'; })`);
  await app.waitFor("document.querySelector('.region-agents .pane .pane-desktop .dock-slot') !== null", 4000);
  check(
    'desktop mode puts the window in the pane, not a tools tab',
    await app.evaluate("document.querySelectorAll('.tools-tabs .ttab').length === 2 && document.querySelector('.region-agents .pane textarea[data-composer]').offsetParent === null"),
  );
  await sleep(600);
  const paneSlot = await slotRect('.region-agents .pane .pane-desktop');
  const inPane = (await debug()).find((item) => item.id === paneDockId);
  check(
    'window sits on the pane',
    inPane && !inPane.parked && Math.abs(inPane.placed.left - paneSlot.x * scale) <= 2 && Math.abs(inPane.placed.top - paneSlot.y * scale) <= 2,
    JSON.stringify({ paneSlot, placed: inPane?.placed }),
  );

  // Compact sidebar: the strip at the left edge stays free, and the docked window steps aside for the sidebar.
  const paneDock = async () => (await debug()).find((item) => item.id === paneDockId);
  const placedLeft = (condition) =>
    app
      .waitFor(`window.rout.dock.debug().then((list) => { const d = list.find((x) => x.id === ${JSON.stringify(paneDockId)}); return d && d.placed && (${condition})(d.placed.left) ? d.placed.left : null; })`, 4000, 150)
      .catch(() => null);
  await app.evaluate(`${S}.toggleCompact()`);
  const edgeLeft = await placedLeft(`(left) => left >= ${12 * scale - 1}`);
  check('compact mode keeps the left edge free for the sidebar', edgeLeft !== null, JSON.stringify((await paneDock())?.placed));
  await app.evaluate(`${S}.setSidebarPeek(true)`);
  const sidebarRight = await app.evaluate(
    "(() => { const s = document.getElementById('sidebar'); const t = getComputedStyle(s).transform; const m = new DOMMatrixReadOnly(t === 'none' ? undefined : t); return Math.round(s.getBoundingClientRect().right - m.m41); })()",
  );
  const asideLeft = await placedLeft(`(left) => left >= ${(sidebarRight + 8) * scale - 2}`);
  check('the docked window steps aside while the sidebar is out', asideLeft !== null, `sidebar ends at ${sidebarRight}, window at ${((await paneDock())?.placed.left ?? 0) / scale}`);
  await app.evaluate(`${S}.setSidebarPeek(false)`);
  const backLeft = await placedLeft(`(left) => left < ${sidebarRight * scale}`);
  const peekState = await app.evaluate(
    `(() => { const s = document.getElementById('sidebar'); return { peek: ${S}.sidebarPeek, active: document.activeElement?.id || document.activeElement?.tagName, inside: s.contains(document.activeElement) }; })()`,
  );
  check('and comes back when it slides away', backLeft !== null, JSON.stringify({ placed: (await paneDock())?.placed, ...peekState }));
  await app.evaluate(`${S}.toggleCompact()`);
  await placedLeft(`(left) => left > ${100 * scale}`);
  await sleep(300);

  // A window the docked app opens while you work in it comes into the same pane, with a switcher.
  const inPaneDock = await paneDock();
  const paneClick = { x: Math.round(inPaneDock.origin.x + (inPaneDock.placed.left + inPaneDock.placed.right) / 2), y: Math.round(inPaneDock.origin.y + inPaneDock.placed.top + 60) };
  await app.evaluate(`window.rout.dock.testPress(${JSON.stringify(paneClick)})`);
  await app.evaluate("window.rout.dock.testType('open-window')");
  const adopted = await app
    .waitFor(`(() => { const list = ${S}.ui.appDocks.filter((d) => d.pane === ${JSON.stringify(paneKey)}); return list.length === 2 ? list[1] : null; })()`, 10000, 200)
    .catch(() => null);
  check('a window the app opens itself comes into the same pane', Boolean(adopted), adopted ? adopted.title : 'stayed outside');
  if (adopted) {
    const shown = await app
      .waitFor(`window.rout.dock.debug().then((list) => { const d = list.find((x) => x.id === ${JSON.stringify(adopted.id)}); return d && d.embedded && !d.parked ? d : null; })`, 5000, 200)
      .catch(() => null);
    check('it is docked and showing', Boolean(shown));
    const switcher = await app.evaluate("document.querySelectorAll('.region-agents .pane .win-switch button').length");
    check('the pane has a switcher between its windows', switcher === 2, `buttons=${switcher}`);
    await app.evaluate(`${S}.releaseDock(${JSON.stringify(adopted.id)}, 'close')`);
    await app.waitFor(`${S}.ui.appDocks.length === 1`, 4000).catch(() => undefined);
    await sleep(500);
  }
  await app.evaluate(`${S}.setPaneMode(${JSON.stringify(folderId)}, 'kiro', 'terminal')`);
  const parkedInTerminal = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].parked ? true : null)`, 4000, 150).catch(() => false);
  const composer = await app.evaluate("document.querySelector('.region-agents .pane textarea[data-composer]')?.offsetParent != null");
  check('terminal mode brings the chat back and tucks the window away', parkedInTerminal && composer);
  await app.evaluate(`${S}.setPaneMode(${JSON.stringify(folderId)}, 'kiro', 'desktop')`);
  const backInPane = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && !list[0].parked ? true : null)`, 4000, 150).catch(() => false);
  check('desktop mode again shows the same window (no relaunch)', backInPane && (await app.evaluate(`${S}.ui.appDocks.length`)) === 1);

  // Browser engines: a tab shown by a docked window switches to Rout's own engine on the page it was showing.
  await app.evaluate(
    `__rout.setState((s) => { const d = s.ui.appDocks[0]; s.ui.appDocks = []; s.ui.paneMode[${JSON.stringify(paneKey)}] = 'terminal'; s.ui.browser.tabs.push({ id: 'tdock', url: 'https://example.com/', title: 'Docked', dock: { id: d.id, hwnd: d.hwnd, exe: d.exe, state: 'live', browser: 'chrome' } }); s.ui.browser.active = 'tdock'; s.browserMounted = true; s.ui.mode = 'browser'; })`,
  );
  await app.waitFor("document.querySelector('.page .engine-switch .eng.on') !== null", 4000);
  const engineLabel = await app.evaluate("document.querySelector('.page .engine-switch .eng.on').textContent");
  check('engine switch shows the docked browser', engineLabel === 'Chrome', engineLabel);
  const address = await app.evaluate(`window.rout.dock.browserUrl(${JSON.stringify(paneDockId)})`);
  check('reads the address the docked window shows', address === 'https://example.com/rout', String(address));
  await app.evaluate(`${S}.switchEngine('tdock', 'rout')`);
  const switched = await app.waitFor(`(() => { const t = ${S}.ui.browser.tabs.find((x) => x.id === 'tdock'); return t && !t.dock ? t : null; })()`, 12000, 200).catch(() => null);
  check('switching to Rout keeps the page', switched?.url === 'https://example.com/rout', JSON.stringify(switched));
  const closedAfterSwitch = await app.waitFor(`window.rout.dock.debug().then((list) => list.length === 0 ? true : null)`, 5000, 200).catch(() => false);
  check('the window it left is closed', closedAfterSwitch);
  const webviewShown = await app.waitFor("document.querySelector('.page webview:not(.wv-hidden)') !== null", 4000).catch(() => false);
  check('the tab shows in a Rout webview', webviewShown);
  await app.evaluate(`${S}.closeAgent(${JSON.stringify(folderId)}, 'kiro')`);
  check('closing the agent forgets its pane mode', (await app.evaluate(`${S}.ui.paneMode[${JSON.stringify(paneKey)}] ?? null`)) === null);
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch {
    // an agent process may still be letting go of it
  }

  if (realBrowser) {
    await app.evaluate(`${S}.setMode('browser')`);
    await app.evaluate(`${S}.openInBrowser(${JSON.stringify(realBrowser)}, 'https://example.com/')`);
    const tab = await app.waitFor(`(() => { const t = ${S}.ui.browser.tabs.find((x) => x.dock); return t && t.dock.state === 'live' ? t : null; })()`, 25000, 300).catch(() => null);
    check(`real ${realBrowser} window embedded as a tab`, Boolean(tab), tab ? tab.title : 'no window');
    if (tab) {
      const docked = await app.waitFor(`window.rout.dock.debug().then((list) => list.find((x) => x.embedded && !x.parked) || null)`, 8000, 200).catch(() => null);
      check(`${realBrowser} is a child of Rout, on the browser area`, Boolean(docked));
      await sleep(1500);
      const title = await app.evaluate(`${S}.ui.browser.tabs.find((x) => x.dock)?.title`);
      check('tab title follows the window', /example/i.test(title ?? ''), title);
      await app.evaluate(`${S}.closeTab(${JSON.stringify(tab.id)})`);
      await sleep(1500);
      check(`closing the tab closes that ${realBrowser} window`, (await debug()).length === 0);
    }
  }
  const errors = app.consoleLines.filter((line) => /^\[(error|exception)\]/.test(line));
  check('no renderer errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (error) {
  check('dock run', false, String(error?.stack ?? error));
} finally {
  await app.close();
  spawnSync('taskkill', ['/PID', String(subject.pid), '/T', '/F'], { stdio: 'ignore' });
  rmSync(statePath, { force: true });
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log(app.logs.join('').split(/\r?\n/).slice(-20).join('\n'));
  }
}
