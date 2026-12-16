// Embeds a test window (a small Electron app, created off-screen) into the built app and checks it really lives
// inside Rout's window: a child window on its slot, out of the window list, parked when hidden, given back on pop-out.
// Usage: node tests/dock-test.mjs [chrome|edge|brave]   (also embeds a real browser window for a few seconds)
// To see the result with your own eyes, run tests/dock-visual.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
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
