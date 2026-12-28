// Checks a packaged build (run `npm run dist` first): it starts, renders, loads its native module (docking) and the
// real app icons, and shows no renderer errors. Usage: node tests/packaged.mjs
import { existsSync } from 'node:fs';
import path from 'node:path';
import { appRoot, launchApp } from './electron-cdp.mjs';

const executable = path.join(appRoot, 'dist', 'win-unpacked', 'Rout.exe');
if (!existsSync(executable)) {
  console.log('No packaged build found. Run `npm run dist` first.');
  process.exit(1);
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const app = await launchApp({ port: 9361, profile: 'packaged', executable });
const S = '__rout.getState()';
try {
  await app.waitFor("document.querySelector('.app') !== null", 30000);
  check('packaged app renders', true);
  const docking = await app.waitFor(`${S}.dockAvailable === true`, 10000).catch(() => false);
  check('native docking module loads', docking);
  const icons = await app.waitFor(`Object.keys(${S}.realIcons).length ? Object.keys(${S}.realIcons) : null`, 30000, 500).catch(() => null);
  check('real app icons load', Boolean(icons), icons ? icons.join(' ') : 'none');
  const update = await app.evaluate('window.rout.updates.state()');
  check('updater answers (off in test runs)', update?.status === 'off', JSON.stringify(update));
  const version = update?.version;
  check('reports its version', /^\d+\.\d+\.\d+/.test(version ?? ''), version);
  const files = await app.waitFor("window.rout.folders.watchStatus().then((status) => (status.engine !== 'off' ? status : null))", 8000).catch(() => null);
  check('folders are watched by rout_files.dll', files?.engine === 'blood', files?.engine ?? 'not at all');
  await app.shot('packaged.png');
  const errors = app.consoleLines.filter((line) => /^\[(error|exception)\]/.test(line));
  check('no renderer errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (error) {
  check('packaged run', false, String(error?.stack ?? error));
} finally {
  await app.close();
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log(app.logs.join('').split(/\r?\n/).slice(-20).join('\n'));
  }
}
