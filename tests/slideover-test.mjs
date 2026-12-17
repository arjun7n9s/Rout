// The compact sidebar, driven with real input events: it comes out when the pointer rests on its sliver (the window's
// drag strip at the top included), stays out anywhere on it and in the gap to the edge, can be dragged into the middle
// (where it becomes a dot) or onto the right edge, resized by its far side, and put back.
// Usage: node tests/slideover-test.mjs
import { launchApp, sleep } from './electron-cdp.mjs';

const S = '__rout.getState()';
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const app = await launchApp({ port: 9381, profile: 'slideover' });
const move = (x, y, buttons = 0) => app.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: buttons ? 'left' : 'none', buttons });
const press = (x, y) => app.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
const release = (x, y) => app.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
async function drag(from, to, steps = 12) {
  await move(from.x, from.y);
  await press(from.x, from.y);
  for (let i = 1; i <= steps; i++) {
    await move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps, 1);
    await sleep(16);
  }
  await release(to.x, to.y);
}
// What Windows makes of a point: 1 is the page, 2 the window's drag strip.
const nc = (x, y) => app.evaluate(`window.rout.dock.testNcHit({ x: ${x}, y: ${y} })`);
const out = () => app.evaluate(`${S}.sidebarPeek`);
const place = () => app.evaluate(`JSON.stringify(${S}.ui.slideOver)`).then(JSON.parse);
const box = (selector) =>
  app.evaluate(
    `(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r ? { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) } : null; })()`,
  );

try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  const view = await app.evaluate('({ width: innerWidth, height: innerHeight })');
  await app.evaluate(`${S}.toggleCompact()`);
  await move(700, 400);
  await sleep(700);

  check("the top of the sliver belongs to the page, not the window's drag strip", (await nc(11, 24)) === 1);
  check('the rest of the top bar still drags the window', (await nc(view.width / 2, 24)) === 2);
  await move(11, 24);
  await sleep(450);
  check('resting on the top of the sliver brings it out', await out());
  await move(150, 26);
  await sleep(600);
  check('its own top bar keeps it out', (await out()) && (await nc(150, 26)) === 1);
  await move(2, 300);
  await sleep(600);
  check('so does the gap between it and the window edge', await out());
  await move(700, 400);
  await sleep(700);
  check('leaving it sends it back', !(await out()));
  await move(3, 400);
  await sleep(450);
  check('the very edge of the window brings it out too', await out());
  await sleep(500);

  // Dragged by its grip into the middle, it becomes a dot there.
  await drag({ x: 154, y: 13 }, { x: 900, y: 500 });
  await sleep(500);
  let now = await place();
  const dot = await box('.slide-dot.shown');
  check(
    'dropped in the middle, it floats as a dot where it was dropped',
    now.dock === 'float' && dot && Math.abs((dot.left + dot.right) / 2 - 900) <= 2 && Math.abs((dot.top + dot.bottom) / 2 - 500) <= 2,
    JSON.stringify({ now, dot }),
  );
  check("it doesn't spring open under the pointer right after the drop", !(await out()));
  await move(1200, 700);
  await sleep(300);
  await move(900, 500);
  await sleep(450);
  const panel = await box('#sidebar');
  check('resting on the dot brings it out around the dot', (await out()) && panel.left <= 900 && panel.right >= 900 && panel.top <= 500 && panel.bottom >= 500, JSON.stringify(panel));
  check('where the dot is, the page gets the pointer', (await nc(900, 500)) === 1);
  await move(1400, 900);
  await sleep(700);
  check('it folds back into the dot', !(await out()));

  // Dragged onto the right edge, it tucks in there, below the top bar.
  await drag({ x: 900, y: 500 }, { x: view.width - 8, y: 30 });
  await sleep(500);
  now = await place();
  const sliver = await box('#sidebar');
  check('dropped on the right edge, it tucks in there, clear of the window buttons', now.dock === 'right' && sliver.left >= view.width - 16 && sliver.top >= 56, JSON.stringify({ now, sliver }));

  // Out on the right, its left side resizes it.
  await move(700, 400);
  await sleep(300);
  await move(view.width - 3, 300);
  await sleep(900);
  const before = await box('#sidebar');
  const handle = await box('.slide-resize.side.left');
  const handleY = (handle.top + handle.bottom) / 2;
  await drag({ x: handle.left + 5, y: handleY }, { x: handle.left + 5 - 100, y: handleY }, 8);
  await sleep(300);
  const after = await box('#sidebar');
  now = await place();
  check(
    'its far side resizes it',
    Math.abs(after.right - after.left - (before.right - before.left) - 100) <= 3 && now.width === after.right - after.left,
    JSON.stringify({ before, after, width: now.width }),
  );
  check("it stays out while it's resized", await out());

  await app.evaluate(`${S}.resetSlideOver()`);
  await move(700, 400);
  await sleep(800);
  now = await place();
  const home = await box('#sidebar');
  check(
    'Reset puts it back on the left edge at its first size',
    now.dock === 'left' && now.width === null && home.right <= 16 && home.bottom - home.top === Math.round(view.height * 0.75) - 8,
    JSON.stringify({ now, home }),
  );
  const errors = app.consoleLines.filter((line) => /^\[(error|exception)\]/.test(line));
  check('no renderer errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (error) {
  check('slide over run', false, String(error?.stack ?? error));
} finally {
  await app.close();
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exitCode = failed.length ? 1 : 0;
}
