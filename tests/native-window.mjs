// Windows: node scripts/native.mjs shell build, then node tests/native-window.mjs [path to rout-native].
// Off-screen processes. The only window the picker can see is the one made here.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import koffi from 'koffi';

const here = fileURLToPath(import.meta.url);
const build = resolve(dirname(here), '../.native');
const user = koffi.load('user32.dll');
user.func('bool __stdcall SetProcessDpiAwarenessContext(intptr_t)')(-4);
const visible = user.func('bool __stdcall IsWindowVisible(uintptr_t)');
const parent = user.func('uintptr_t __stdcall GetParent(uintptr_t)');
const find = user.func('uintptr_t __stdcall FindWindowExW(uintptr_t, uintptr_t, str16, str16)');
const owner = user.func('uint32_t __stdcall GetWindowThreadProcessId(uintptr_t, void *)');
const bounds = user.func('bool __stdcall GetWindowRect(uintptr_t, void *)');
const dpi = user.func('uint32_t __stdcall GetDpiForWindow(uintptr_t)');
const send = user.func('intptr_t __stdcall SendMessageW(uintptr_t, uint32_t, uintptr_t, intptr_t)');
const post = user.func('bool __stdcall PostMessageW(uintptr_t, uint32_t, uintptr_t, intptr_t)');
const setPos = user.func('bool __stdcall SetWindowPos(uintptr_t, uintptr_t, int, int, int, int, uint32_t)');

if (process.argv[2] === '--subject') {
  const create = user.func('uintptr_t __stdcall CreateWindowExW(uint32_t, str16, str16, uint32_t, int, int, int, int, uintptr_t, uintptr_t, uintptr_t, uintptr_t)');
  const show = user.func('bool __stdcall ShowWindow(uintptr_t, int)');
  const get = user.func('int __stdcall GetMessageW(void *, uintptr_t, uint32_t, uint32_t)');
  const dispatch = user.func('intptr_t __stdcall DispatchMessageW(void *)');
  const live = user.func('bool __stdcall IsWindow(uintptr_t)');
  // A matching title suffix alone mustn't be enough for automatic docking.
  const window = create(0x08000000, 'STATIC', 'Test window · Claude', 0x80cc0001, -5500, 110, 490, 340, 0, 0, 0, 0);
  assert.ok(window);
  show(window, 8);
  const msg = Buffer.alloc(64);
  while (live(window) && get(msg, 0, 0, 0) > 0) dispatch(msg);
  process.exit(0);
}

function ownedBy(hwnd, child) {
  const pid = Buffer.alloc(4);
  return child.exitCode == null && owner(hwnd, pid) && pid.readUInt32LE() === child.pid;
}

function windowOf(child, name) {
  let hwnd = 0;
  while ((hwnd = find(0, hwnd, name, null))) {
    if (ownedBy(hwnd, child) && visible(hwnd)) return hwnd;
  }
}

async function until(label, check) {
  const end = Date.now() + 8000;
  while (Date.now() < end) {
    const result = check();
    if (result) return result;
    await sleep(40);
  }
  assert.fail(label);
}

function rect(hwnd) {
  const b = Buffer.alloc(16);
  assert.ok(bounds(hwnd, b));
  return [0, 4, 8, 12].map((offset) => b.readInt32LE(offset));
}

async function close(child, hwnd) {
  if (!child || child.exitCode != null) return;
  if (hwnd && ownedBy(hwnd, child)) post(hwnd, 0x10, 0, 0);
  const deadline = setTimeout(() => child.kill(), 4000);
  await once(child, 'exit');
  clearTimeout(deadline);
}

const exe = resolve(process.argv[2] || join(build, 'shell/rout-native.exe'));
const work = mkdtempSync(join(build, 'window-test-'));
const saved = join(work, 'state.json');
const folders = ['one', 'two'].map((id) => ({ id, name: id, path: join(work, id) }));
const point = (x, y) => (Math.round(x) & 65535) | (Math.round(y) << 16);
let subject, app, target, main;
try {
  for (const folder of folders) mkdirSync(folder.path);
  writeFileSync(saved, JSON.stringify({
    version: 1, mode: 'agents', folderList: ['one', 'two'], active: 'one', folders,
    expandedFolders: { one: true }, open: { one: ['claude-code', 'grok-build'], two: ['claude-code'] },
    sizes: { unrelated: 0.75 },
    shelf: { items: [{ id: 'demo', kind: 'text', name: 'Note', text: 'Draft note', addedAt: 1 }] },
  }));
  subject = spawn(process.execPath, [here, '--subject'], { windowsHide: true });
  target = await until('no test window', () => windowOf(subject, 'Static'));
  const initial = rect(target);
  app = spawn(exe, [
    '--quiet', '--test-window', String(target), '--size', '1456x912', '--state', saved,
    '--rout-data', work, '--data', join(work, 'web'), '--agent', join(work, 'no-agent.exe'),
  ], { cwd: dirname(exe) });
  main = await until('no native window', () => {
    assert.equal(app.exitCode, null, 'native app stopped during startup');
    return windowOf(app, 'BloodUiWindowClass');
  });
  const scale = dpi(main) / 96;
  const [l, t, r, b] = rect(main);
  assert.ok(r < 0 && initial[2] < 0);
  const edge = Math.round(6 * scale);
  const left = l + edge;
  const right = r - edge;
  const top = t + edge;
  const bottom = b - edge;
  const edges = [
    [left, t + 100], [right, t + 100], [l + 100, top], [left, top],
    [right, top], [l + 100, bottom], [left, bottom], [right, bottom],
  ];
  assert.deepEqual(edges.map(([x, y]) => send(main, 0x84, 0, point(x, y))), [10, 11, 12, 13, 14, 15, 16, 17]);

  async function mouse(msg, x, y, held) {
    assert.ok(ownedBy(main, app));
    assert.ok(post(main, msg, Number(held), point(x * scale, y * scale)));
    await sleep(55);
  }
  async function drag(x, y, dx = 0, dy = 0) {
    await mouse(0x200, x, y, false);
    await mouse(0x201, x, y, true);
    if (dx || dy) {
      await mouse(0x200, x + dx / 2, y + dy / 2, true);
      await mouse(0x200, x + dx, y + dy, true);
    }
    await mouse(0x202, x + dx, y + dy, false);
    await sleep(120);
  }

  await sleep(650);
  await drag(690, 79); // Desktop on the first pane
  assert.equal(parent(target), 0, 'title alone claimed a window');
  await drag(1140, 116); // choose the test window
  const slot = await until('not docked', () => parent(target) && visible(target) && parent(target));
  assert.equal(parent(slot), main);
  const before = rect(target);
  // Sample the actual child region. A drawer mustn't reserve its whole rectangle on the first frame.
  const gdi = koffi.load('gdi32.dll');
  const region = gdi.func('uintptr_t __stdcall CreateRectRgn(int, int, int, int)');
  const inside = gdi.func('bool __stdcall PtInRegion(uintptr_t, int, int)');
  const dispose = gdi.func('bool __stdcall DeleteObject(uintptr_t)');
  const getRegion = user.func('int __stdcall GetWindowRgn(uintptr_t, uintptr_t)');
  function underDrawer(x, y) {
    const mask = region(0, 0, 0, 0);
    try {
      const [sx, sy] = rect(slot);
      return getRegion(slot, mask) && !inside(mask, l + Math.round(x * scale) - sx, t + Math.round(y * scale) - sy);
    } finally {
      dispose(mask);
    }
  }
  await drag(824, 79); // the docked window fills the workspace
  await until('not enlarged', () => rect(target)[2] > r - 25 * scale);
  await mouse(0x200, 1444, 355, false);
  await until('shelf not visible', () => underDrawer(1165, 454));
  await sleep(290);
  assert.ok(!underDrawer(1150, 226), 'square shelf corner');
  await drag(1422, 251); // close while the pointer is still inside
  await until('shelf stayed open under pointer', () => !underDrawer(1400, 265));
  await mouse(0x200, 1444, 355, false);
  await sleep(380);
  assert.ok(!underDrawer(1300, 325), 'shelf immediately reopened');
  await mouse(0x200, 700, 360, false);
  await mouse(0x200, 1444, 355, false);
  await sleep(490);
  await drag(1213, 250, -532, -62);
  const savedShelf = () => JSON.parse(readFileSync(saved, 'utf8')).shelf;
  await until('position not saved', () => savedShelf().place?.dock === 'float');
  assert.ok(underDrawer(671, 205) && !underDrawer(1375, 400));
  await drag(890, 189);
  await until('no resting dot', () => underDrawer(893, 185) && !underDrawer(671, 205));
  await mouse(0x200, 595, 180, false);
  await mouse(0x200, 893, 185, false);
  await until('floating shelf did not open', () => underDrawer(671, 205));
  await drag(770, 189); // Reset
  await until('reset did not return to the right edge', () => savedShelf().place?.dock === 'right');
  await drag(1422, 251);
  await drag(1397, 79); // restore the pair
  await until('did not restore', () => rect(target)[2] === before[2]);
  await drag(605, 79); // Terminal parks the slot
  await until('desktop still showing', () => !visible(target));
  assert.equal(parent(target), slot);
  // One accepted drop normally takes the item. Alt and a rejected drop both leave it there.
  await mouse(0x200, 1444, 355, false);
  await sleep(480);
  post(main, 0x104, 18, 0); // Alt down in this test window only
  await drag(1234, 305, -740, 296);
  post(main, 0x105, 18, 0);
  await sleep(520);
  assert.equal(savedShelf().items.length, 1);
  await mouse(0x200, 1444, 355, false);
  await sleep(480);
  await drag(1234, 305, -1100, 10);
  await sleep(510);
  assert.equal(savedShelf().items.length, 1);
  await mouse(0x200, 1444, 355, false);
  await sleep(480);
  await drag(1234, 305, -740, 295);
  await until('draft did not take the item', () => savedShelf().items.length === 0);
  await drag(690, 79);
  await until('desktop not restored', () => visible(target));
  assert.equal(parent(target), slot);
  await drag(114, 370); // other folder, same agent
  await until('desktop leaked into the other folder', () => !visible(target));
  await drag(114, 265);
  await until('did not return to the first folder', () => visible(target));

  await drag(120, 879); // IDE: the same desktop slot, not another app launch
  await until('IDE slot missing', () => Math.abs(rect(target)[2] - rect(target)[0] - 378 * scale) < 3);
  assert.equal(parent(target), slot);
  await drag(362, 80); // other IDE tab
  await until('desktop covered a different IDE tab', () => !visible(target));
  await drag(332, 80);
  await until('desktop missing after IDE tab switch', () => visible(target));
  await drag(692, 300, 80);
  await until('IDE divider did not move', () => Math.abs(rect(target)[2] - rect(target)[0] - 458 * scale) < 3);
  await drag(82, 879); // back to Agents
  await until('original pane did not return', () => rect(target)[2] === before[2]);
  await drag(878, 300, 96);
  await until('child did not follow divider', () => Math.abs(rect(target)[2] - before[2] - 96 * scale) <= 2);
  assert.deepEqual(rect(target), rect(slot));
  assert.ok(setPos(main, 0, 0, 0, Math.round(1320 * scale), Math.round(826 * scale), 0x16));
  await until('child did not follow frame', () => rect(target)[3] < before[3] - 40 * scale);
  assert.deepEqual(rect(target), rect(slot));
  await close(app, main);
  assert.equal(app.exitCode, 0);
  assert.equal(parent(target), 0);
  assert.deepEqual(rect(target), initial);
  const { sizes, ide } = JSON.parse(readFileSync(saved, 'utf8'));
  assert.ok(Math.abs(ide.dockWidth - 460) < 2);
  assert.equal(ide.dockAgent.one, 'claude-code');
  assert.equal(sizes.unrelated, 0.75);
  assert.ok(sizes['a:one:claude-code'] > 1.1 && sizes['a:one:grok-build'] < 0.9);
  console.log('Native frame, dividers, shelf, IDE tabs, mode switch, folder isolation and release passed');

  // A fresh Browser session, with a full-browser tab selected in the saved workspace.
  // The explicit native launch must not boot that tab, even for an instant.
  const requests = [];
  const web = join(work, 'native-profile');
  const page = `<!doctype html><title>Field guide</title>
    <style>.skip {display:none}</style><p class="skip">Not on the page</p>
    <script>fetch('/script')</script><p><a href="./chapter?a=1&amp;b=2">Read the next chapter</a></p>
    <p><a href="#end">Jump to the end</a></p><p><a href="/late">Read the slow page</a></p>
    ${'<p>Other text</p>'.repeat(35)}<p id="end">Done</p><img src="/image">`;
  const server = createServer((req, res) => {
    requests.push([req.url, req.headers.cookie]);
    if (req.url === '/') {
      res.writeHead(302, { Location: '/guide/index', 'Set-Cookie': 'demo=yes; Path=/' }).end();
    } else if (req.url === '/guide/index') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': 'gzip' }).end(gzipSync(page));
    } else if (req.url === '/guide/chapter?a=1&b=2') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'No-Store' }).end('<title>Chapter</title><p>Read on.</p>');
    } else if (req.url === '/late') {
      setTimeout(() => res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Too late</title>'), 900);
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const tab = { id: 't1', url: `${base}/inactive`, title: 'Not requested' };
    writeFileSync(saved, JSON.stringify({
      version: 1, mode: 'browser', compact: true, browser: { tabs: [tab], active: tab.id, nextId: 2 },
    }));
    app = spawn(exe, [
      '--quiet', '--test-window', String(target), '--size', '1456x912', '--state', saved,
      '--rout-data', work, '--data', web, '--native', `${base}/`,
    ], { cwd: dirname(exe) });
    main = await until('no browser window', () => windowOf(app, 'BloodUiWindowClass'));
    assert.equal(dpi(main) / 96, scale);
    const current = () => {
      const { browser } = JSON.parse(readFileSync(saved, 'utf8'));
      return browser.tabs.find((item) => item.id === browser.active);
    };
    const at = (path, title) => until(`not at ${path}`, () => {
      assert.equal(app.exitCode, null);
      const active = current();
      return active?.native && active.url === base + path && active.title === title;
    });
    await at('/guide/index', 'Field guide');
    await drag(360, 150); // hit the words of the first link
    await at('/guide/chapter?a=1&b=2', 'Chapter');
    await drag(34, 80);
    await at('/guide/index', 'Field guide');
    await drag(67, 80);
    await at('/guide/chapter?a=1&b=2', 'Chapter');
    await drag(34, 80);
    await at('/guide/index', 'Field guide');
    await drag(360, 189);
    await at('/guide/index#end', 'Field guide');
    await drag(34, 80);
    await at('/guide/index', 'Field guide');
    await drag(360, 227);
    await until('no slow request', () => requests.some(([url]) => url === '/late'));
    await drag(34, 80);
    await sleep(1250);
    await at('/guide/index', 'Field guide');
    await drag(100, 80); // reload must make a fresh request
    await until('no reload', () => requests.length >= 6);
    await sleep(600);
    await at('/guide/index', 'Field guide');
    await close(app, main);
    assert.equal(app.exitCode, 0);
    assert.equal(existsSync(web), false, 'created a WebView profile');
    const expected = ['/', '/guide/index', '/guide/chapter?a=1&b=2', '/guide/chapter?a=1&b=2', '/late', '/guide/index'];
    assert.deepEqual(requests, expected.map((path) => [path, undefined]));
    console.log('Native HTML, redirect, relative link, history, anchor, stale response and reload passed');
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  await close(app, main);
  await close(subject, target);
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}
