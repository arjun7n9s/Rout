// Live folders: the IDE's tree, open files and "find a file" keep up with what other programs do in a folder.
// Usage: node tests/files-test.mjs [node]   ("node" checks the fallback, without rout_files.dll)
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { checkDir, launchApp, sleep } from './electron-cdp.mjs';

const fallback = process.argv.includes('node');
if (fallback) {
  process.env.ROUT_NO_NATIVE = '1';
}
const results = [];
function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const folder = path.join(checkDir, 'files-folder');
rmSync(folder, { recursive: true, force: true });
mkdirSync(path.join(folder, 'src', 'deep'), { recursive: true });
writeFileSync(path.join(folder, 'notes.txt'), 'first');
writeFileSync(path.join(folder, 'src', 'main.ts'), 'export {};\n');
// More files than looking through the folder itself would get to, and one after them all.
mkdirSync(path.join(folder, 'bulk'));
for (let index = 0; index < 7000; index++) {
  writeFileSync(path.join(folder, 'bulk', `item${index}.dat`), '');
}
writeFileSync(path.join(folder, 'src', 'deep', 'needle-in-haystack.ts'), '');

const app = await launchApp({ port: 9375, profile: 'files' });
const S = '__rout.getState()';
const quoted = JSON.stringify(folder);
try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  await app.evaluate(`${S}.addFolderPath(${quoted})`);
  const id = await app.waitFor(`${S}.ui.folderList[0] || null`, 8000);
  const status = await app.waitFor(`window.rout.folders.watchStatus().then((s) => s.engine !== 'off' && (s.engine === 'node' || Object.keys(s.folders).length) ? s : null)`, 8000);
  check(`the folder is watched by ${fallback ? 'Node' : 'Blood'}`, status.engine === (fallback ? 'node' : 'blood'), JSON.stringify(status));
  await app.evaluate(`${S}.setMode('ide')`);
  await app.evaluate(`${S}.openFile('${id}', 'notes.txt')`);
  const names = () => app.evaluate(`(${S}.tree['${id}:'] || []).map?.((entry) => entry.name)`);
  await app.waitFor(`Array.isArray(${S}.tree['${id}:'])`, 5000);
  await app.waitFor(`${S}.files['${id}:notes.txt']?.content?.text === 'first'`, 5000);
  await sleep(500);

  const seen = async (expression) => {
    const started = Date.now();
    const ok = await app.waitFor(expression, 4000, 30).catch(() => false);
    return { ok: Boolean(ok), detail: `${Date.now() - started} ms` };
  };
  writeFileSync(path.join(folder, 'fresh.md'), '# hi');
  let result = await seen(`${S}.tree['${id}:'].some((entry) => entry.name === 'fresh.md')`);
  check('a file another program makes shows up in the tree', result.ok, result.detail);
  writeFileSync(path.join(folder, 'notes.txt'), 'second');
  result = await seen(`${S}.files['${id}:notes.txt'].content.text === 'second'`);
  check('an open file follows what is written to it', result.ok, result.detail);
  renameSync(path.join(folder, 'fresh.md'), path.join(folder, 'renamed.md'));
  result = await seen(`${S}.tree['${id}:'].some((entry) => entry.name === 'renamed.md') && !${S}.tree['${id}:'].some((entry) => entry.name === 'fresh.md')`);
  check('a rename shows', result.ok, `${result.detail} ${JSON.stringify(await names())}`);
  await app.evaluate(`${S}.markDirty('${id}:notes.txt', true)`);
  writeFileSync(path.join(folder, 'notes.txt'), 'third');
  await sleep(900);
  check('a file with unsaved changes is left alone', (await app.evaluate(`${S}.files['${id}:notes.txt'].content.text`)) === 'second');

  const find = (query) => app.evaluate(`(async () => { const t = performance.now(); const paths = await window.rout.folders.find(${quoted}, ${JSON.stringify(query)}); return { paths, ms: Math.round((performance.now() - t) * 10) / 10 }; })()`);
  if (fallback) {
    const hit = await find('renamed');
    check('finding a file still works without the index', hit.paths[0] === 'renamed.md', `${hit.ms} ms`);
  } else {
    const deep = await find('needlehay');
    check('a file is found by a few of its letters, past thousands of others', deep.paths[0] === 'src/deep/needle-in-haystack.ts', `${deep.ms} ms ${deep.paths[0]}`);
    writeFileSync(path.join(folder, 'src', 'just-made.ts'), '');
    const now = await app.waitFor(`window.rout.folders.find(${quoted}, 'justmade').then((paths) => paths[0] === 'src/just-made.ts')`, 3000, 50).catch(() => false);
    check('a file made a moment ago is found', now);
    rmSync(path.join(folder, 'bulk'), { recursive: true, force: true });
    const gone = await app.waitFor(`window.rout.folders.find(${quoted}, 'item42').then((paths) => paths.length === 0)`, 6000, 100).catch(() => false);
    check('deleted ones are not', gone);
  }
  check('no renderer errors', app.consoleLines.filter((line) => line.startsWith('[e')).length === 0, app.consoleLines.filter((line) => line.startsWith('[e')).slice(0, 2).join(' | '));
} catch (error) {
  check('run', false, String(error?.stack ?? error));
} finally {
  await app.close();
  console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
  process.exitCode = results.every(Boolean) ? 0 : 1;
}
