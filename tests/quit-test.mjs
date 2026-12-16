// What happens to docked apps when Rout quits, per Settings › Docked apps: kept as their own windows (and docked
// again on the next start), or closed with Rout. Uses a real, graceful quit.
// Usage: node tests/quit-test.mjs
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import koffi from 'koffi';
import { appRoot, launchApp, sleep } from './electron-cdp.mjs';

const user32 = koffi.load('user32.dll');
const FindWindowW = user32.func('intptr_t __stdcall FindWindowW(str16 cls, str16 title)');
const GetParent = user32.func('intptr_t __stdcall GetParent(intptr_t hwnd)');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const title = `Rout quit test ${Date.now() % 100000}`;
const electronExe = path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
const subject = spawn(electronExe, [path.join(appRoot, 'tests', 'fixtures', 'embed-subject'), `--title=${title}`], { stdio: 'ignore' });
let subjectExited = false;
subject.once('exit', () => {
  subjectExited = true;
});
const S = '__rout.getState()';

async function quitGracefully(app) {
  await app.evaluate('window.rout.win.close()').catch(() => undefined);
  return Promise.race([app.exited.then(() => true), sleep(12000).then(() => false)]);
}

try {
  // 1. Keep them open: the window survives Rout as a normal window.
  let app = await launchApp({ port: 9391, profile: 'quit' });
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  await app.waitFor(`${S}.dockAvailable === true`, 10000);
  const target = await app.waitFor(`window.rout.dock.windows().then((list) => list.find((w) => w.title === ${JSON.stringify(title)}) || null)`, 20000, 400);
  await app.evaluate(`${S}.setSetting({ docksOnQuit: 'keep', redock: true })`);
  await app.evaluate(`${S}.dockWindow(${target.hwnd}, ${JSON.stringify(title)})`);
  await app.waitFor(`window.rout.dock.debug().then((list) => list.length === 1 && list[0].embedded)`, 6000, 200);
  await sleep(800);
  check('keep: Rout quits on its own', await quitGracefully(app));
  const kept = Number(FindWindowW(null, title));
  check('keep: the app is still open', kept === target.hwnd && !subjectExited);
  check('keep: as a normal window again', kept && Number(GetParent(kept)) === 0);

  // 2. Next start: it's docked again; then "close them" closes it with Rout.
  app = await launchApp({ port: 9392, profile: 'quit', fresh: false });
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  const redocked = await app.waitFor(`window.rout.dock.debug().then((list) => list.length === 1 && list[0].embedded ? true : null)`, 10000, 300).catch(() => false);
  check('docked again when Rout starts', redocked);
  await app.evaluate(`${S}.setSetting({ docksOnQuit: 'close' })`);
  await sleep(500);
  check('close: Rout quits on its own', await quitGracefully(app));
  await sleep(1500);
  check('close: the app closed with Rout', !Number(FindWindowW(null, title)) && subjectExited);
} catch (error) {
  check('quit run', false, String(error?.stack ?? error));
} finally {
  spawnSync('taskkill', ['/PID', String(subject.pid), '/T', '/F'], { stdio: 'ignore' });
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
}
