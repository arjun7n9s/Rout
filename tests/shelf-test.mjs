// The shelf, driven with real drag events: it rests on the right edge in every mode, springs out when something is
// dragged over it, keeps files (where they are), links and text, gives them up when they're dragged off (a copy with
// Alt held), puts them back on Undo, and still has them after a restart. A file dropped where nothing takes it
// doesn't replace Rout's page.
// Usage: node tests/shelf-test.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchApp, sleep } from './electron-cdp.mjs';

const S = '__rout.getState()';
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const dir = path.join(os.tmpdir(), `rout-shelf-test-${process.pid}`);
mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'notes for the shelf.txt');
writeFileSync(file, 'kept on the shelf');

let app = await launchApp({ port: 9383, profile: 'shelf' });
const drag = (type, x, y, data, modifiers = 0) => app.send('Input.dispatchDragEvent', { type, x, y, data, modifiers });
async function dropAt(x, y, data) {
  await drag('dragEnter', x, y, data);
  await drag('dragOver', x, y, data);
  await drag('drop', x, y, data);
}
const mouse = (type, x, y, extra = {}) => app.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
const items = () => app.evaluate(`JSON.stringify(${S}.ui.shelf.items.map((item) => ({ id: item.id, kind: item.kind, name: item.name, path: item.path, url: item.url })))`).then(JSON.parse);
const box = (selector) =>
  app.evaluate(
    `(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r ? { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) } : null; })()`,
  );
// Off-screen test windows draw lazily: wait for the shelf to really be out before dropping on it.
const shelfOut = () => app.waitFor(`${S}.shelfPeek && document.getElementById('shelf').getBoundingClientRect().right < innerWidth - 4 ? true : null`, 3000, 50);

try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  const view = await app.evaluate('({ width: innerWidth, height: innerHeight })');

  const modes = [];
  for (const mode of ['agents', 'ide', 'browser']) {
    await app.evaluate(`${S}.setMode(${JSON.stringify(mode)})`);
    await sleep(200);
    const sliver = await box('#shelf');
    modes.push(sliver && sliver.left >= view.width - 16 && sliver.top >= 56 ? mode : `${mode}?`);
  }
  await app.evaluate(`${S}.setMode('agents')`);
  check('the shelf rests on the right edge, below the top bar, in every mode', modes.join() === 'agents,ide,browser', modes.join());

  const fileDrag = { items: [], files: [file], dragOperationsMask: 1 };
  await drag('dragEnter', view.width - 4, 300, fileDrag);
  await drag('dragOver', view.width - 4, 300, fileDrag);
  check('dragging a file over the edge brings the shelf out', await shelfOut().catch(() => false));
  const panel = await box('#shelf');
  const middle = { x: Math.round((panel.left + panel.right) / 2), y: Math.round((panel.top + panel.bottom) / 2) };
  await drag('dragOver', middle.x, middle.y, fileDrag);
  await drag('drop', middle.x, middle.y, fileDrag);
  let kept = await app.waitFor(`${S}.ui.shelf.items.length === 1 || null`, 3000, 50).then(items).catch(() => []);
  check('a dropped file is kept, where it is', kept[0]?.kind === 'file' && kept[0]?.path === file && kept[0]?.name === 'notes for the shelf.txt', JSON.stringify(kept));

  await dropAt(middle.x, middle.y, { items: [{ mimeType: 'text/uri-list', data: 'https://example.com/docs/page' }, { mimeType: 'text/plain', data: 'https://example.com/docs/page' }], dragOperationsMask: 1 });
  await dropAt(middle.x, middle.y, { items: [{ mimeType: 'text/plain', data: 'Remember this\nand this' }], dragOperationsMask: 1 });
  kept = await app.waitFor(`${S}.ui.shelf.items.length === 3 || null`, 3000, 50).then(items).catch(() => []);
  check('a link and some text are kept too, newest first', kept[0]?.kind === 'text' && kept[0]?.name === 'Remember this' && kept[1]?.kind === 'link' && kept[1]?.url === 'https://example.com/docs/page', JSON.stringify(kept));

  // A file dropped on the work area, where nothing takes it, does nothing at all.
  const before = await app.evaluate('location.href');
  await dropAt(Math.round(view.width / 2), Math.round(view.height / 2), fileDrag);
  await sleep(400);
  check("a file dropped where nothing takes it doesn't replace Rout's page", (await app.evaluate('location.href')) === before && (await app.evaluate("document.querySelector('.app') !== null")));

  // Take the text off by dragging it into a text field: it goes in, and it leaves the shelf.
  const bringOut = async () => {
    await app.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: view.width - 4, y: middle.y, button: 'none' });
    await shelfOut();
    await app.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: middle.x, y: middle.y, button: 'none' });
  };
  await bringOut();
  const omni = await box('#omni');
  const into = { x: omni.left + 20, y: Math.round((omni.top + omni.bottom) / 2) };
  async function dragOff(selector, modifiers) {
    const tile = await box(selector);
    const from = { x: Math.round((tile.left + tile.right) / 2), y: Math.round((tile.top + tile.bottom) / 2) };
    await app.send('Input.setInterceptDrags', { enabled: true });
    await mouse('mouseMoved', from.x, from.y, { button: 'none', modifiers });
    await mouse('mousePressed', from.x, from.y, { buttons: 1, modifiers });
    for (let i = 1; i <= 8; i++) {
      await mouse('mouseMoved', from.x - i * 30, from.y, { buttons: 1, modifiers });
      await sleep(16);
    }
    await sleep(200);
    const data = { items: [{ mimeType: 'text/plain', data: 'Remember this\nand this' }], dragOperationsMask: 1 };
    await dropAt(into.x, into.y, data);
    await mouse('mouseReleased', into.x, into.y, { buttons: 0, modifiers });
    await app.send('Input.setInterceptDrags', { enabled: false });
    await sleep(500);
  }
  await app.evaluate(`${S}.setOmni('', false)`);
  await dragOff('.shelf-tile.text', 0);
  kept = await items();
  const toast = await app.evaluate(`${S}.toast`);
  check(
    'dragged off, it goes in and leaves the shelf, with an Undo',
    (await app.evaluate("document.getElementById('omni').value")).startsWith('Remember this') && !kept.some((item) => item.kind === 'text') && toast?.action === 'Undo',
    JSON.stringify({ kept: kept.map((item) => item.kind), toast }),
  );
  await app.evaluate(`${S}.runToastAction()`);
  await sleep(300);
  kept = await items();
  check('Undo puts it back where it was', kept[0]?.kind === 'text', kept.map((item) => item.kind).join());

  await app.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(view.width / 2), y: middle.y, button: 'none' });
  await sleep(600);
  await bringOut();
  await app.evaluate(`${S}.setOmni('', false)`);
  await dragOff('.shelf-tile.text', 1);
  kept = await items();
  check('with Alt held as the drag starts, a copy goes and the item stays', (await app.evaluate("document.getElementById('omni').value")).startsWith('Remember this') && kept.some((item) => item.kind === 'text'), kept.map((item) => item.kind).join());

  const errors = app.consoleLines.filter((line) => /^\[(error|exception)\]/.test(line));
  check('no renderer errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  // Everything on it is still there after a restart.
  await sleep(1500);
  await app.close();
  app = await launchApp({ port: 9384, profile: 'shelf', fresh: false });
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  kept = await app.waitFor(`${S}.ui.shelf.items.length ? true : null`, 5000, 100).then(items).catch(() => []);
  check('what is on the shelf is still there after a restart', kept.length === 3 && kept.some((item) => item.path === file), JSON.stringify(kept.map((item) => item.kind)));
} catch (error) {
  check('shelf run', false, String(error?.stack ?? error));
} finally {
  await app.close();
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exitCode = failed.length ? 1 : 0;
}
