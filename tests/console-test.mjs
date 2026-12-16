// Checks that agents can't pop up terminal windows: Rout starts a stand-in agent exactly the way it starts real ones,
// and the stand-in runs cmd and PowerShell with default options, like agents run their tools. Nothing may open a
// console window, and the stand-in must be attached to Rout's windowless console.
// Usage: node tests/console-test.mjs   (needs Windows 11 24H2 or later for the windowless console)
import path from 'node:path';
import koffi from 'koffi';
import { appRoot, launchApp } from './electron-cdp.mjs';

const user32 = koffi.load('user32.dll');
const EnumProc = koffi.proto('bool __stdcall ConsoleTestEnumProc(intptr_t hwnd, intptr_t lParam)');
const EnumWindows = user32.func('bool __stdcall EnumWindows(ConsoleTestEnumProc *callback, intptr_t lParam)');
const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(intptr_t hwnd)');
const GetClassNameW = user32.func('int __stdcall GetClassNameW(intptr_t hwnd, void *buffer, int max)');
const CONSOLE_CLASSES = new Set(['ConsoleWindowClass', 'CASCADIA_HOSTING_WINDOW_CLASS', 'PseudoConsoleWindow']);

function consoleWindows() {
  const found = new Set();
  EnumWindows((raw) => {
    const hwnd = Number(raw);
    if (IsWindowVisible(hwnd)) {
      const buffer = Buffer.alloc(512);
      const length = GetClassNameW(hwnd, buffer, 255);
      if (CONSOLE_CLASSES.has(buffer.toString('utf16le', 0, length * 2))) {
        found.add(hwnd);
      }
    }
    return true;
  }, 0);
  return found;
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const app = await launchApp({ port: 9371, profile: 'console' });
try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  const before = consoleWindows();
  const popped = new Set();
  const watcher = setInterval(() => {
    for (const hwnd of consoleWindows()) {
      if (!before.has(hwnd)) {
        popped.add(hwnd);
      }
    }
  }, 40);
  const script = path.join(appRoot, 'tests', 'fixtures', 'console-child.js');
  const outcome = await app.evaluate(`window.rout.testSpawn(${JSON.stringify(script)})`);
  clearInterval(watcher);
  const report = JSON.parse(outcome.output || '{}');
  check('Rout has a windowless console to share', outcome.shared === true);
  check('agents start attached to it', report.consoleCP > 0, `console code page ${report.consoleCP}`);
  check('the tools an agent runs work', outcome.code === 0 && report.codes?.every((code) => code === 0), JSON.stringify(report.codes));
  check('no console window popped up', popped.size === 0, popped.size ? `${popped.size} window(s)` : '');
} catch (error) {
  check('console run', false, String(error?.stack ?? error));
} finally {
  await app.close();
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
}
