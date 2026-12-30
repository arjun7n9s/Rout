// Windows: node scripts/native.mjs shell build, then node tests/native-window.mjs [path to rout-native].
// Add --bench before the optional program to measure native document memory and resize CPU time.
// Off-screen processes. The only window the picker can see is the one made here.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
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

const bench = process.argv[2] === '--bench';
const exe = resolve(process.argv[bench ? 3 : 2] || join(build, 'shell/rout-native.exe'));
assert.ok(existsSync(exe), `Build the native window first: ${exe}`);
if (bench) {
  await benchmark(exe);
  process.exit(0);
}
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

  // Ask the actual companion process while the native window is still running.
  const recallPin = (folder) => askHub(folder, 'recall', { scope: 'pins', query: 'river crossing' });
  function askHub(folder, name, args) {
    const messages = [
      { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
      { method: 'notifications/initialized' },
      { id: 2, method: 'tools/call', params: { name, arguments: args } },
    ];
    const input = messages.map((m) => JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n').join('');
    const reply = spawnSync(join(dirname(exe), 'rout-hub.exe'), ['--folder', folder, '--agent', 'Reader'], {
      input, encoding: 'utf8', windowsHide: true, timeout: 5000,
    });
    assert.equal(reply.status, 0, reply.stderr);
    const answer = reply.stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line)).find((m) => m.id === 2);
    assert.ok(answer?.result && !answer.result.isError, reply.stdout);
    return answer.result.content[0].text;
  }

  // A fresh Browser session, with a full-browser tab selected in the saved workspace.
  // The explicit native launch must not boot that tab, even for an instant.
  const requests = [];
  const web = join(work, 'native-profile');
  // First open a cheap Latin page, then grow the glyph cache with many distinct characters.
  const chapter = '<title>Chapter</title><h1>Αλφάβητο · 漢字 · नमस्ते</h1>'
    + Array.from({ length: 150 }, (_, i) => {
      const word = Array.from({ length: 8 }, (_, j) => String.fromCharCode(0x4e00 + 8 * i + j)).join('');
      return `<span style="font-size:${20 + i % 12}px">${word}</span>`;
    }).join(' ');
  const page = `<!doctype html><title>Field guide</title>
    <style>.skip {display:none}</style><p class="skip">Not on the page</p>
    <script>fetch('/script')</script><p><a href="./chapter?a=1&amp;b=2">Read the next chapter</a></p>
    <p><a href="#end">Jump to the end</a></p><p><a href="/late">Read the slow page</a></p>
    <p>River <span class="skip">secret</span>crossing <b>seven</b>.</p>
    ${'<p>Other text</p>'.repeat(35)}<p id="end">Done</p><img src="/image">`;
  const server = createServer((req, res) => {
    requests.push([req.url, req.headers.cookie]);
    if (req.url === '/') {
      res.writeHead(302, { Location: '/guide/index', 'Set-Cookie': 'demo=yes; Path=/' }).end();
    } else if (req.url === '/guide/index') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': 'gzip' }).end(gzipSync(page));
    } else if (req.url === '/guide/chapter?a=1&b=2') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'No-Store' }).end(chapter);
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
      version: 1, mode: 'browser', compact: true, folders, folderList: ['one', 'two'], active: 'one',
      browser: { tabs: [tab], active: tab.id, nextId: 2 },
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
    const [x, y, end, floor] = rect(main);
    for (const w of [820, 900, 1280]) {
      assert.ok(ownedBy(main, app));
      assert.ok(post(main, 0x20a, (-1200 & 65535) * 65536, point(x + 400 * scale, y + 350 * scale)));
      await sleep(140);
      assert.ok(setPos(main, 0, 0, 0, Math.round(w * scale), floor - y, 0x16));
      await sleep(220);
    }
    assert.ok(ownedBy(main, app));
    assert.ok(setPos(main, 0, 0, 0, end - x, floor - y, 0x16));
    await sleep(250);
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
    await sleep(900);
    await at('/guide/index', 'Field guide');

    const pins = join(folders[0].path, '.rout', 'memory', 'pins.json');
    await drag(314, 266, 160, 0); // includes a hidden span, a style change and punctuation

    // Resize twice after the decoded wallpaper has expired. A link must still
    // respond at its original position without fetching the page again.
    assert.ok(ownedBy(main, app));
    assert.ok(setPos(main, 0, 0, 0, Math.round(875 * scale), Math.round(702 * scale), 0x16));
    await sleep(950);
    assert.ok(ownedBy(main, app));
    assert.ok(setPos(main, 0, 0, 0, end - x, floor - y, 0x16));
    await sleep(350);
    await drag(1288, 28); // pin beside the shelf
    await sleep(330);
    assert.ok(!existsSync(pins), 'reviewing a quote wrote to the project');
    await drag(942, 388); // confirm the preview
    const readPins = () => JSON.parse(readFileSync(pins, 'utf8')).pins;
    await until('no saved quote', () => existsSync(pins) && readPins().length === 1);
    const [pin] = readPins();
    assert.equal(pin.quote, 'River crossing seven.');
    assert.equal(pin.source, `${base}/guide/index`);
    assert.ok(!existsSync(join(folders[1].path, '.rout', 'memory', 'pins.json')));
    const recalled = recallPin(folders[0].path);
    assert.ok(recalled.includes(pin.quote) && recalled.includes(pin.source));
    assert.ok(recallPin(folders[1].path).includes('No matches'));
    await drag(1002, 368); // removing a pin takes a second click
    assert.equal(readPins().length, 1);
    await drag(928, 368);
    await until('pin still present', () => readPins().length === 0);
    assert.ok(recallPin(folders[0].path).includes('No matches'));
    // Try the example, then create a review while another process reads it.
    const reviews = join(folders[0].path, '.rout', 'memory', 'reviews.json');
    const review = () => JSON.parse(askHub(folders[0].path, 'review', { id: 1 }));
    async function fill(x, y, value) {
      await drag(x, y);
      for (const ch of value) {
        assert.ok(ownedBy(main, app));
        assert.ok(post(main, 0x102, ch.charCodeAt(0), 0));
        await sleep(14);
      }
      await sleep(110);
    }
    await drag(951, 220); // Second look
    await drag(1098, 465); // reverse the parked choice
    assert.ok(!existsSync(reviews), 'an example wrote to the project');
    await drag(1074, 166); // New review
    const answers = ['Ship catalog', 'Press', 'Press free?', 'PDF', 'PDF checked?'];
    for (const [i, value] of answers.entries()) await fill(390, 326 + i * 73.5, value);
    await drag(1088, 744); // create with no known answers
    await until('review not saved', () => existsSync(reviews));
    assert.equal(review().plan.title, answers[0]);
    await drag(424, 363); // Press free: yes
    assert.deepEqual(review().recorded, [], 'unsaved experiment was shared');
    await fill(516, 745, 'Press booked');
    await drag(1085, 745);
    await until('first revision not saved', () => review().review.revision === 1);
    const first = review();
    assert.deepEqual(first.recorded, ['primary_ok']);
    await drag(1101, 467); // reverse the parked choice, not the goal
    await drag(1085, 745); // no source yet
    assert.deepEqual(review(), first, 'recorded an experiment without a source');
    await fill(516, 745, 'Replacement approved');
    await drag(1085, 745);
    await until('replacement not saved', () => review().review.revision === 2);
    const after = review();
    assert.equal(after.latest.source, 'Replacement approved');
    assert.deepEqual(after.impact.map((a) => [a.id, a.after, a.rerouted]), [
      ['primary', 'revisit', false], ['backup', 'reopen', false], ['goal', 'keep', true],
    ]);
    assert.deepEqual(JSON.parse(askHub(folders[1].path, 'review', {})), []);
    await drag(314, 166); // back to pins
    console.log('Native decision preview, sourced changes and an independent agent read passed');
    await drag(1024, 220); // close memory
    await sleep(270);
    console.log('Native selection, preview, scoped agent recall and unpin passed');
    await drag(360, 189);
    await at('/guide/index#end', 'Field guide');
    await close(app, main);
    assert.equal(app.exitCode, 0);
    assert.equal(existsSync(web), false, 'created a WebView profile');
    const expected = ['/', '/guide/index', '/guide/chapter?a=1&b=2', '/guide/chapter?a=1&b=2', '/late', '/guide/index'];
    assert.deepEqual(requests, expected.map((path) => [path, undefined]));
    console.log('Native HTML, redirects, links, multilingual reflow, history, anchors, stale responses and reload passed');
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  await close(app, main);
  await close(subject, target);
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}

// Use the same isolated startup as the smoke test, but without the test app or the picker.
// Report observations, not timing assertions: the GPU, DPI and Windows font set all matter.
async function benchmark(program) {
  assert.equal(process.arch, 'x64');
  const kernel = koffi.load('kernel32.dll');
  const open = kernel.func('uintptr_t __stdcall OpenProcess(uint32_t, bool, uint32_t)');
  const release = kernel.func('bool __stdcall CloseHandle(uintptr_t)');
  const memory = kernel.func('bool __stdcall K32GetProcessMemoryInfo(uintptr_t, void *, uint32_t)');
  const times = kernel.func('bool __stdcall GetProcessTimes(uintptr_t, void *, void *, void *, void *)');
  function cpu(handle) {
    const t = Buffer.alloc(32);
    assert.ok(times(handle, t, t.subarray(8), t.subarray(16), t.subarray(24)));
    return Number(t.readBigUInt64LE(16) + t.readBigUInt64LE(24)) / 10000;
  }
  const notes = '<!doctype html><meta charset=utf-8><title>Fieldwork</title><link rel=icon href="data:,">'
    + '<style>body{color:#1f3344;background:#fafafa} h2{font-size:21px}</style><main><h1>Fieldwork</h1>'
    + Array.from({ length: 170 }, (_, i) => `<h2 id="s${i}">Note ${i}</h2>`
      + '<p>Independent observations from the edge of the valley. Each <strong>source</strong> '
      + 'and <a href="#s0">reference</a> points back to the survey.</p>').join('') + '</main>';
  const log = '<!doctype html><meta charset=utf-8><title>Measurements</title>'
    + '<style>p{font-size:16px}body{color:#1f3344}p .k{color:#84624a}</style><h1>Watershed notebook</h1>'
    + Array.from({ length: 2600 }, (_, i) => {
      const id = String(i).padStart(4, '0');
      return `<p id="s${i}"><strong>Day-${id}</strong> Sample ${i * 1337 + 1648} `
        + `<span class="k">${i * 137 + 143}.04</span> m/s. Record observations in `
        + `<a href="#s0">Station_${id}</a>.</p>`;
    }).join('');
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(req.url === '/log' ? log : notes);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  async function sample(url, title, size, measure) {
    const work = mkdtempSync(join(build, 'cost-'));
    const saved = join(work, 'layout.json');
    const web = join(work, 'web');
    let app, main, handle;
    try {
      writeFileSync(saved, JSON.stringify({ version: 1, mode: 'agents', compact: true }));
      app = spawn(program, [
        '--quiet', '--test-window', '1', '--state', saved, '--rout-data', work, '--data', web,
        '--size', size, '--native', `http://127.0.0.1:${server.address().port}/${url}`,
      ], { cwd: dirname(program) });
      main = await until('no test window', () => windowOf(app, 'BloodUiWindowClass'));
      assert.ok(rect(main)[2] < 0, 'not off screen');
      await until('document did not load', () => {
        assert.equal(app.exitCode, null);
        const { browser } = JSON.parse(readFileSync(saved, 'utf8'));
        return browser?.tabs.some((tab) => tab.id === browser.active && tab.native && tab.title === title);
      });
      await sleep(1100);
      assert.ok(ownedBy(main, app));
      handle = open(0x410, false, app.pid); // query the process we started
      assert.ok(handle);
      const result = await measure(handle, main, dpi(main) / 96);
      assert.ok(ownedBy(main, app));
      assert.ok(!existsSync(web), 'unexpected WebView profile');
      return result;
    } finally {
      if (handle) release(handle);
      await close(app, main);
      rmSync(work, { recursive: true, force: true, maxRetries: 3 });
    }
  }
  try {
    const privateMiB = await sample('notes', 'Fieldwork', '1280x820', (handle) => {
      const counters = Buffer.alloc(80); // PROCESS_MEMORY_COUNTERS_EX on Win64
      counters.writeUInt32LE(counters.length);
      assert.ok(memory(handle, counters, counters.length));
      return Number(counters.readBigUInt64LE(72)) / 1048576;
    });
    const widths = [830, 902, 808, 792, 840, 912, 852, 820, 900, 800, 780, 890];
    const resizeCpuMs = await sample('log#s1850', 'Measurements', '880x750', async (handle, main, scale) => {
      const start = cpu(handle);
      for (const width of widths) {
        const w = Math.round(width * scale);
        assert.ok(setPos(main, 0, 0, 0, w, Math.round(750 * scale), 0x16));
        await sleep(300);
        const [l, , r] = rect(main);
        assert.equal(r - l, w);
      }
      await sleep(300);
      return cpu(handle) - start;
    });
    console.log(JSON.stringify({ privateMiB, resizeCpuMs, resizes: widths.length }));
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
