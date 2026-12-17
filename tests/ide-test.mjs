// The IDE's folder tree with two folders: only the open file's folder stays open, the other folds away, opening it by
// hand lasts until the compact sidebar hides, and opening a file from the other folder swaps them. Files dragged onto
// a folder (from Explorer, say) are copied in.
// Usage: node tests/ide-test.mjs
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchApp, sleep } from './electron-cdp.mjs';

const S = '__rout.getState()';
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const base = path.join(os.tmpdir(), `rout-ide-test-${process.pid}`);
const folderX = path.join(base, 'Alpha');
const folderY = path.join(base, 'Beta');
mkdirSync(path.join(folderX, 'src'), { recursive: true });
mkdirSync(folderY, { recursive: true });
writeFileSync(path.join(folderX, 'src', 'main.ts'), 'export const alpha = 1;\n');
writeFileSync(path.join(folderY, 'readme.md'), '# Beta\n');
const outside = path.join(base, 'dropped.txt');
writeFileSync(outside, 'dragged in from Explorer');

const app = await launchApp({ port: 9385, profile: 'ide' });
const expanded = (id, rel = '') => app.evaluate(`Boolean(${S}.ui.ide.expanded[${JSON.stringify(`${id}:${rel}`)}])`);

try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  await app.evaluate(`${S}.addFolderPath(${JSON.stringify(folderX)})`);
  await app.evaluate(`${S}.addFolderPath(${JSON.stringify(folderY)})`);
  const [x, y] = await app.waitFor(`${S}.ui.folderList.length === 2 ? ${S}.ui.folderList : null`, 8000);
  await app.evaluate(`${S}.setMode('ide')`);
  await app.evaluate(`${S}.toggleDir(${JSON.stringify(y)}, '')`);
  await app.evaluate(`${S}.openFile(${JSON.stringify(x)}, 'src/main.ts')`);
  await sleep(500);
  check(
    "with a file of one folder open, that folder is open down to the file and the other folds away",
    (await expanded(x)) && (await expanded(x, 'src')) && !(await expanded(y)),
    JSON.stringify({ x: await expanded(x), src: await expanded(x, 'src'), y: await expanded(y) }),
  );

  await app.evaluate(`${S}.toggleCompact()`);
  await app.evaluate(`${S}.setSidebarPeek(true)`);
  await app.evaluate(`${S}.toggleDir(${JSON.stringify(y)}, '')`);
  check('the other folder can still be opened by hand', await expanded(y));
  await app.evaluate(`${S}.setSidebarPeek(false)`);
  await sleep(200);
  check('when the compact sidebar hides, it folds away again', !(await expanded(y)) && (await expanded(x)));
  await app.evaluate(`${S}.toggleCompact()`);

  await app.evaluate(`${S}.openFile(${JSON.stringify(y)}, 'readme.md')`);
  await sleep(400);
  check('opening a file of the other folder swaps them', (await expanded(y)) && !(await expanded(x)));

  // A file dragged onto a folder from outside Rout is copied into it.
  await app.waitFor("document.querySelectorAll('.region-ide .folder-row, .sidebar .folder-row').length >= 2 ? true : null", 5000, 100);
  const row = await app.evaluate(
    `(() => { const rows = [...document.querySelectorAll('.sidebar .folder-row')]; const r = rows.find((el) => el.textContent.includes('Beta')).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`,
  );
  const data = { items: [], files: [outside], dragOperationsMask: 1 };
  await app.send('Input.dispatchDragEvent', { type: 'dragEnter', x: row.x, y: row.y, data });
  await app.send('Input.dispatchDragEvent', { type: 'dragOver', x: row.x, y: row.y, data });
  await app.send('Input.dispatchDragEvent', { type: 'drop', x: row.x, y: row.y, data });
  const copied = await app.waitFor(`${S}.toast?.text?.startsWith('Copied') ? true : null`, 4000, 100).catch(() => false);
  check('a file dragged onto a folder is copied into it', copied && existsSync(path.join(folderY, 'dropped.txt')) && existsSync(outside));

  const errors = app.consoleLines.filter((line) => /^\[(error|exception)\]/.test(line));
  check('no renderer errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (error) {
  check('ide run', false, String(error?.stack ?? error));
} finally {
  await app.close();
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exitCode = failed.length ? 1 : 0;
}
