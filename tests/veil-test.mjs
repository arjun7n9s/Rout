// The picture and the hole under a Slide Over panel, when something changes while it's out or on its way: the
// recipes native/slideover (a model of the same thing) found. Two test windows, magenta and green, are docked in two
// agents of one folder.
// Usage: node tests/veil-test.mjs
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appRoot, launchApp, sleep } from './electron-cdp.mjs';

const results = [];
function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const electronExe = path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
const stamp = Date.now() % 100000;
const subjects = [
  { title: `Rout veil magenta ${stamp}`, color: '#c828a0', agent: 'kiro' },
  { title: `Rout veil green ${stamp}`, color: '#28a03c', agent: 'bob' },
];
for (const subject of subjects) {
  subject.process = spawn(
    electronExe,
    [path.join(appRoot, 'tests', 'fixtures', 'embed-subject'), `--title=${subject.title}`, `--color=${subject.color}`, '--frameless'],
    { stdio: 'ignore' },
  );
}

const app = await launchApp({ port: 9371, profile: 'veil' });
const S = '__rout.getState()';
const move = (x, y) => app.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
const rest = () => move(4, 200);
const away = () => move(900, 500);

/** The panel, the hole under it (CSS pixels) and the color in the middle of the picture there, if any. */
const look = async () => {
  const scale = await app.evaluate('window.devicePixelRatio');
  const page = await app.evaluate(`(() => {
    const panel = document.getElementById('sidebar').getBoundingClientRect();
    const canvas = document.querySelector('#veil-layer canvas');
    const pixel = canvas ? [...canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data].slice(0, 3) : null;
    return { out: ${S}.sidebarPeek, right: Math.round(panel.right), bottom: Math.round(panel.bottom), pixel };
  })()`);
  const docks = await app.evaluate('window.rout.dock.debug()');
  const shown = docks.find((dock) => !dock.parked);
  // Holes are measured from the docked window's own corner.
  const holes = (shown?.holes ?? []).map((hole) => ({
    right: Math.round((hole.right + shown.placed.left) / scale),
    bottom: Math.round((hole.bottom + shown.placed.top) / scale),
  }));
  return { ...page, holes };
};
const holeFits = (now) => now.holes.some((hole) => Math.abs(hole.right - now.right) <= 3 && Math.abs(hole.bottom - now.bottom) <= 3);
const settle = async () => {
  await away();
  await app.waitFor(`${S}.sidebarPeek === false`, 4000, 30);
  await sleep(900);
};

try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  await app.waitFor(`${S}.dockAvailable === true`, 10000);
  const folder = path.join(os.tmpdir(), `rout-veil-folder-${process.pid}`);
  mkdirSync(folder, { recursive: true });
  await app.evaluate(`${S}.addFolderPath(${JSON.stringify(folder)})`);
  const folderId = await app.waitFor(`${S}.ui.folderList[0] || null`, 8000);
  for (const [index, subject] of subjects.entries()) {
    const target = await app.waitFor(`window.rout.dock.windows().then((list) => list.find((w) => w.title === ${JSON.stringify(subject.title)}) || null)`, 20000, 400);
    await app.evaluate(`${S}.openAgent(${JSON.stringify(folderId)}, '${subject.agent}')`);
    await app.evaluate(`${S}.dockWindow(${target.hwnd}, ${JSON.stringify(subject.title)})`);
    await app.waitFor(`${S}.ui.appDocks[${index}]?.state === 'live'`, 8000);
    const pane = JSON.stringify(`${folderId}|${subject.agent}`);
    await app.evaluate(`__rout.setState((s) => { s.ui.appDocks[${index}].pane = ${pane}; s.ui.paneMode[${pane}] = 'desktop'; s.ui.tools.open = false; })`);
  }
  // The IDE shows one agent at a time, on the left, where the sidebar comes out.
  await app.evaluate(`${S}.focusAgent(${JSON.stringify(folderId)}, 'kiro')`);
  await app.evaluate(`${S}.setMode('ide')`);
  await app.evaluate(`${S}.focusAgent(${JSON.stringify(folderId)}, 'kiro')`);
  await app.evaluate(`${S}.toggleCompact()`);
  await away();
  await sleep(3500);

  await rest();
  await app.waitFor(`${S}.sidebarPeek === true`, 5000, 10);
  await sleep(700);
  let now = await look();
  check('out over the magenta app, its picture is under the panel', now.pixel?.[0] > 150 && now.pixel?.[1] < 90 && holeFits(now), JSON.stringify(now));

  await app.evaluate(`${S}.focusAgent(${JSON.stringify(folderId)}, 'bob')`);
  await sleep(900);
  now = await look();
  check('switching to the green app with the panel out leaves no picture of the magenta one', now.out && !(now.pixel?.[0] > 150) && holeFits(now), JSON.stringify(now));
  await settle();
  now = await look();
  check('home again, the green app is whole but for the sliver', now.holes.length === 1 && now.holes[0].right < 24, JSON.stringify(now));

  await app.evaluate(`${S}.setSlideOver({ width: 420, height: 400 })`);
  await sleep(500);
  await rest();
  await app.waitFor(`${S}.sidebarPeek === true`, 5000, 10);
  await sleep(700);
  await app.evaluate(`${S}.resetSlideOver()`);
  await sleep(900);
  now = await look();
  check('put back to its first size while out, the hole goes with it', now.out && holeFits(now), JSON.stringify(now));
  await settle();

  // The window changes size while the picture is on its way.
  await app.evaluate('window.rout.dock.testSlowPictures(700)');
  const view = await app.evaluate('({ width: innerWidth, height: innerHeight })');
  await rest();
  await sleep(400);
  await app.send('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height - 160, deviceScaleFactor: 0, mobile: false });
  await app.waitFor(`${S}.sidebarPeek === true`, 5000, 10);
  await sleep(900);
  now = await look();
  check('resized while the picture was on its way, the hole is where the panel is', now.out && holeFits(now), JSON.stringify(now));
  check('no renderer errors', app.consoleLines.filter((line) => line.startsWith('[exception]') || line.startsWith('[error]')).length === 0, app.consoleLines.filter((line) => line.startsWith('[e')).slice(0, 2).join(' | '));
} catch (error) {
  check('run', false, String(error?.stack ?? error));
} finally {
  await app.close();
  for (const subject of subjects) {
    spawnSync('taskkill', ['/PID', String(subject.process.pid), '/T', '/F'], { stdio: 'ignore' });
  }
  console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
  process.exitCode = results.every(Boolean) ? 0 : 1;
}
