// Embeds a test window (a small Electron app, created off-screen) into the built app and checks it really lives
// inside Rout's window: a child window on its slot, out of the window list, parked when hidden, given back on pop-out.
// Usage: node tests/dock-test.mjs [frameless|overlay] [chrome|edge|brave]   (a browser name also embeds a real browser window for a few seconds)
// To see the result with your own eyes, run tests/dock-visual.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import koffi from 'koffi';
import { appRoot, launchApp, sleep } from './electron-cdp.mjs';

// Stands in for an app that replaces its own window region (some do whenever they're resized or restyled).
const SetWindowRgn = koffi.load('user32.dll').func('int __stdcall SetWindowRgn(intptr_t hwnd, intptr_t region, bool redraw)');

const realBrowser = ['chrome', 'edge', 'brave'].find((name) => process.argv.includes(name)) ?? null;
// With "frameless" the test window draws its own title bar, like most Electron apps (they redo their window region
// when resized).
const frameless = process.argv.includes('frameless');
// With "overlay" it has Electron's own caption buttons over the page instead of a title bar.
const overlay = process.argv.includes('overlay');
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const title = `Rout dock test ${Date.now() % 100000}`;
const electronExe = path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
const statePath = path.join(os.tmpdir(), `rout-dock-test-${process.pid}.json`);
rmSync(statePath, { force: true });
const subject = spawn(
  electronExe,
  [
    path.join(appRoot, 'tests', 'fixtures', 'embed-subject'),
    `--title=${title}`,
    `--state=${statePath}`,
    ...(frameless ? ['--frameless'] : []),
    ...(overlay ? ['--overlay'] : []),
  ],
  { stdio: 'ignore' },
);
const subjectState = () => {
  try {
    return JSON.parse(readFileSync(statePath, 'utf8'));
  } catch {
    return {};
  }
};
async function waitForSubject(test, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (test(subjectState())) {
      return true;
    }
    await sleep(150);
  }
  return false;
}

const app = await launchApp({ port: 9343, profile: 'dock-userdata' });
const S = '__rout.getState()';
const debug = () => app.evaluate('window.rout.dock.debug()');
const slotRect = (selector) =>
  app.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; })()`);
try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  await app.waitFor(`${S}.dockAvailable === true`, 10000);
  check('docking available', true);
  const target = await app.waitFor(`window.rout.dock.windows().then((list) => list.find((w) => w.title === ${JSON.stringify(title)}) || null)`, 20000, 400);
  check('test window listed as a normal window', Boolean(target), target ? `${target.exe} hwnd ${target.hwnd}` : '');

  await app.evaluate(`${S}.dockWindow(${target.hwnd}, ${JSON.stringify(title)})`);
  await app.waitFor("document.querySelector('.docked-app .dock-slot') !== null", 5000);
  let info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].embedded && list[0].placed && !list[0].parked ? list[0] : null)`, 6000, 200);
  check('embedded as a child of the Rout window', info.embedded);
  const stillTopLevel = await app.evaluate(`window.rout.dock.windows().then((list) => list.some((w) => w.hwnd === ${target.hwnd}))`);
  check('gone from the window list (no taskbar or Alt+Tab entry)', !stillTopLevel);
  // Rout asks the window about its edges once it's in place; positions below count from the slot it shows in.
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].probed ? list[0] : null)`, 6000, 150);
  await sleep(400);
  info = (await debug())[0];
  const slot = await slotRect('.docked-app .dock-slot');
  const scale = await app.evaluate('window.devicePixelRatio');
  check(
    'sits exactly on its slot',
    Math.abs(info.placed.left + info.insets.left - slot.x * scale) <= 2 && Math.abs(info.placed.top + info.insets.top - slot.y * scale) <= 2,
    `slot ${JSON.stringify(slot)} placed ${JSON.stringify(info.placed)} insets ${JSON.stringify(info.insets)} at ${scale}x`,
  );
  const actual = { left: info.actual.left - info.origin.x, top: info.actual.top - info.origin.y };
  check('Windows agrees about where it is', Math.abs(actual.left - info.placed.left) <= 2 && Math.abs(actual.top - info.placed.top) <= 2, JSON.stringify(actual));
  const hitPoint = (cssX, cssY) => ({ x: Math.round(info.origin.x + cssX * scale), y: Math.round(info.origin.y + cssY * scale) });
  if (frameless || overlay) {
    // The resize border such an app draws inside its window sits just outside the slot, where nothing shows of it.
    const edgeInside = await app.evaluate(`window.rout.dock.testHit(${JSON.stringify(hitPoint(slot.x + 2, slot.y + slot.height / 2))})`);
    const edgeOutside = await app.evaluate(`window.rout.dock.testHit(${JSON.stringify(hitPoint(slot.x - 2, slot.y + slot.height / 2))})`);
    check(
      "the app's own resize borders are kept out of reach",
      info.insets.left > 0 && info.insets.right > 0 && info.clip && edgeInside === info.id && edgeOutside === 'rout',
      JSON.stringify({ insets: info.insets, clip: info.clip, edgeInside, edgeOutside }),
    );
  }
  if (overlay) {
    const corner = await app.evaluate(`window.rout.dock.testHit(${JSON.stringify(hitPoint(slot.x + slot.width - 12, slot.y + 10))})`);
    const ownClose = await app.waitFor("document.querySelector('.docked-app .dock-caption button') !== null", 3000).catch(() => false);
    check(
      "its own caption buttons are cut out, with Rout's close button in their place",
      info.caption && info.caption.width > 40 && corner === 'rout' && ownClose,
      JSON.stringify({ caption: info.caption, corner, ownClose }),
    );
  }
  const dockId = await app.evaluate(`${S}.ui.appDocks[0].id`);
  // Once you've been away from the keyboard a while, Windows lets the docked window take the foreground, and the test
  // harness hands it straight back to whatever you had open: then it had the keyboard, just not for long.
  const focusedNow = info.focused === true || (await debug())[0]?.focused === true;
  check('a window you dock gets the keyboard', focusedNow || app.handedBack() > 0, focusedNow ? '' : `it was handed back ${app.handedBack()} times`);

  // Keyboard focus follows clicks: into the docked app, and back to Rout.
  const inDock = { x: Math.round(info.origin.x + (info.placed.left + info.placed.right) / 2), y: Math.round(info.origin.y + info.placed.top + 60) };
  const focusedAfterClick = await app.evaluate(`window.rout.dock.testPress(${JSON.stringify(inDock)})`);
  check('a click on the docked app gives it keyboard focus', focusedAfterClick === dockId, String(focusedAfterClick));
  await app.evaluate("window.rout.dock.testType('example.com/rout')");
  check('typed keys land in the docked app', await waitForSubject((state) => state.value === 'example.com/rout'), JSON.stringify(subjectState()));
  const tabs = await slotRect('.tools-tabs');
  const inRout = { x: Math.round(info.origin.x + (tabs.x + 40) * scale), y: Math.round(info.origin.y + (tabs.y + tabs.height / 2) * scale) };
  const focusedAfterRout = await app.evaluate(`window.rout.dock.testPress(${JSON.stringify(inRout)})`);
  check('a click on Rout takes keyboard focus back', focusedAfterRout === 'rout', String(focusedAfterRout));
  await app.evaluate("window.rout.dock.testType('x')");
  await sleep(600);
  check('keys stop going to the docked app', subjectState().value === 'example.com/rout', JSON.stringify(subjectState()));

  await app.evaluate(`${S}.openTools('library')`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].parked && list[0].actual.left - list[0].origin.x < -10000 ? list[0] : null)`, 4000, 150).catch(() => null);
  check('parked out of view when its tab is not shown', Boolean(info));
  await app.evaluate(`${S}.openTools('app:' + ${JSON.stringify(dockId)})`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && !list[0].parked ? list[0] : null)`, 4000, 150).catch(() => null);
  check('back when its tab comes back', Boolean(info));
  await app.evaluate(`${S}.openOverlay({ kind: 'settings' })`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].parked ? list[0] : null)`, 4000, 150).catch(() => null);
  check('steps aside while a dialog is open', Boolean(info));
  await app.evaluate(`${S}.closeOverlay()`);
  info = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && !list[0].parked ? list[0] : null)`, 4000, 150).catch(() => null);
  check('comes back after the dialog', Boolean(info));
  await app.evaluate(`${S}.toggleToolsWide()`);
  await sleep(700);
  const wide = (await debug())[0];
  check('follows the slot when it resizes', wide.placed && info?.placed && wide.placed.right - wide.placed.left > info.placed.right - info.placed.left + 100);
  await app.evaluate(`${S}.toggleToolsWide()`);

  await app.evaluate(`${S}.releaseDock(${JSON.stringify(dockId)}, 'popout')`);
  await sleep(700);
  const listedAgain = await app.evaluate(`window.rout.dock.windows().then((list) => list.some((w) => w.hwnd === ${target.hwnd}))`);
  check('pop out makes it a normal window again', listedAgain && (await debug()).length === 0);

  // Desktop mode: the same kind of window docked into an agent pane instead of a tools tab.
  const folder = path.join(os.tmpdir(), `rout-dock-folder-${process.pid}`);
  mkdirSync(folder, { recursive: true });
  await app.evaluate(`${S}.addFolderPath(${JSON.stringify(folder)})`);
  const folderId = await app.waitFor(`${S}.ui.folderList[0] || null`, 8000);
  await app.evaluate(`${S}.openAgent(${JSON.stringify(folderId)}, 'kiro')`);
  await app.waitFor("document.querySelector('.region-agents .pane') !== null", 5000);
  const hasSwitch = await app.evaluate("document.querySelector('.region-agents .pane .mode-switch') !== null");
  check('agent pane has the Terminal / Desktop switch', hasSwitch);
  await app.evaluate(`${S}.dockWindow(${target.hwnd}, ${JSON.stringify(title)})`);
  const paneKey = `${folderId}|kiro`;
  const paneDockId = await app.waitFor(`${S}.ui.appDocks[0]?.state === 'live' ? ${S}.ui.appDocks[0].id : null`, 6000);
  await app.evaluate(`__rout.setState((s) => { s.ui.appDocks[0].pane = ${JSON.stringify(paneKey)}; s.ui.paneMode[${JSON.stringify(paneKey)}] = 'desktop'; s.ui.tools.tab = 'library'; })`);
  await app.waitFor("document.querySelector('.region-agents .pane .pane-desktop .dock-slot') !== null", 4000);
  check(
    'desktop mode puts the window in the pane, not a tools tab',
    await app.evaluate("document.querySelectorAll('.tools-tabs .ttab').length === 2 && document.querySelector('.region-agents .pane textarea[data-composer]').offsetParent === null"),
  );
  await sleep(600);
  const paneSlot = await slotRect('.region-agents .pane .pane-desktop');
  const inPane = (await debug()).find((item) => item.id === paneDockId);
  check(
    'window sits on the pane',
    inPane && !inPane.parked && Math.abs(inPane.placed.left + inPane.insets.left - paneSlot.x * scale) <= 2 && Math.abs(inPane.placed.top + inPane.insets.top - paneSlot.y * scale) <= 2,
    JSON.stringify({ paneSlot, placed: inPane?.placed }),
  );

  // Things that float over a docked window are cut out of it: the window keeps its place and size, and clicks in the
  // hole go to Rout. A menu first, then the compact sidebar.
  const paneDock = async () => (await debug()).find((item) => item.id === paneDockId);
  const dockWhen = (condition) =>
    app
      .waitFor(`window.rout.dock.debug().then((list) => { const d = list.find((x) => x.id === ${JSON.stringify(paneDockId)}); return d && d.placed && d.holesApplied && (${condition})(d) ? d : null; })`, 5000, 150)
      .catch(() => null);
  const hitAt = (dock, cssX, cssY) =>
    app.evaluate(`window.rout.dock.testHit(${JSON.stringify({ x: Math.round(dock.origin.x + cssX * scale), y: Math.round(dock.origin.y + cssY * scale) })})`);
  const samePlace = (a, b) => Boolean(a && b) && ['left', 'top', 'right', 'bottom'].every((side) => Math.abs(a[side] - b[side]) <= 1);
  const midY = (dock) => (dock.placed.top + dock.placed.bottom) / 2 / scale;

  // A toast from a step before (folder added, say) would be cut out too: let it go first.
  await app.evaluate('__rout.setState((s) => { s.toast = null; })');
  await dockWhen('(d) => d.holes.length === 0');
  const beforeMenu = await paneDock();
  await app.evaluate(`${S}.openOverlay({ kind: 'menu', anchor: { left: ${paneSlot.x + 40}, top: ${paneSlot.y + 120}, right: ${paneSlot.x + 40}, bottom: ${paneSlot.y + 120} } })`);
  const menuBox = await app.waitFor("(() => { const r = document.querySelector('.popover')?.getBoundingClientRect(); return r && r.left > 0 ? { x: r.left, y: r.top, width: r.width, height: r.height } : null; })()", 3000);
  const underMenu = await dockWhen('(d) => d.holes.length === 1');
  check(
    'a menu over a docked window is cut out of it, and the window stays put',
    underMenu &&
      samePlace(underMenu.placed, beforeMenu.placed) &&
      (await hitAt(underMenu, menuBox.x + menuBox.width / 2, menuBox.y + menuBox.height / 2)) === 'rout' &&
      (await hitAt(underMenu, menuBox.x + menuBox.width + 60, menuBox.y + menuBox.height / 2)) === paneDockId,
    JSON.stringify({ holes: underMenu?.holes, region: underMenu?.region }),
  );
  const outsideMenu = { x: Math.round(underMenu.origin.x + (menuBox.x + menuBox.width + 60) * scale), y: Math.round(underMenu.origin.y + (menuBox.y + 20) * scale) };
  await app.evaluate(`window.rout.dock.testPress(${JSON.stringify(outsideMenu)})`);
  const menuClosed = await app.waitFor(`${S}.overlay === null`, 3000).catch(() => false);
  const wholeAgain = await dockWhen('(d) => d.holes.length === 0');
  check(
    'a click into the app closes the menu, and the window is whole again',
    menuClosed && wholeAgain && (await hitAt(wholeAgain, menuBox.x + menuBox.width / 2, menuBox.y + menuBox.height / 2)) === paneDockId,
    JSON.stringify({ region: wholeAgain?.region ?? (await paneDock())?.region }),
  );

  await app.evaluate(`${S}.toggleCompact()`);
  // Stashed, a sliver of the sidebar stays at the left edge (top to three quarters down), over the docked window too.
  const compactDock = await dockWhen(`(d) => d.placed.left < ${40 * scale} && d.holes.length === 1 && d.holes[0].right < ${24 * scale}`);
  check(
    'compact mode keeps a sliver of the sidebar in view at the left edge',
    compactDock && (await hitAt(compactDock, 10.5, midY(compactDock))) === 'rout' && (await hitAt(compactDock, 60, midY(compactDock))) === paneDockId,
    JSON.stringify({ placed: compactDock?.placed, holes: compactDock?.holes }),
  );
  await app.evaluate(`${S}.setSidebarPeek(true)`);
  await sleep(800); // the slide out, which the hole follows
  const peeking = await dockWhen(`(d) => d.holes.length === 1 && d.holes[0].right > ${200 * scale}`);
  const sidebarRight = await app.evaluate(
    "(() => { const s = document.getElementById('sidebar'); const t = getComputedStyle(s).transform; const m = new DOMMatrixReadOnly(t === 'none' ? undefined : t); return Math.round(s.getBoundingClientRect().right - m.m41); })()",
  );
  check('the docked window stays put while the sidebar is out', peeking && samePlace(peeking.placed, compactDock?.placed), JSON.stringify(peeking?.placed));
  check(
    'the sidebar takes the clicks over the window, the rest is still the app',
    peeking && (await hitAt(peeking, sidebarRight - 60, midY(peeking))) === 'rout' && (await hitAt(peeking, sidebarRight + 40, midY(peeking))) === paneDockId,
    `sidebar ends at ${sidebarRight}`,
  );
  await app.evaluate(`${S}.toggleDrawer()`);
  // Some apps reset their window's region whenever they're resized (frameless Electron apps do): the holes come back.
  // Closing the side panel widens the pane, which also brings it under the drawer.
  await app.evaluate(`${S}.closeTools()`);
  const wider = await app
    .waitFor(`window.rout.dock.debug().then((list) => { const d = list.find((x) => x.id === ${JSON.stringify(paneDockId)}); return d && d.placed && d.placed.right > ${(peeking?.placed.right ?? 0) + 100} ? d : null; })`, 5000, 150)
    .catch(() => null);
  const holeBack = wider
    ? await app
        .waitFor(`window.rout.dock.testHit(${JSON.stringify({ x: Math.round(wider.origin.x + (sidebarRight - 60) * scale), y: Math.round(wider.origin.y + midY(wider) * scale) })}).then((hit) => (hit === 'rout' ? true : null))`, 3000, 100)
        .catch(() => false)
    : false;
  await sleep(600);
  const afterResize = await paneDock();
  check(
    'the hole survives the window being resized under it',
    Boolean(wider) && holeBack && afterResize?.holesApplied && (await hitAt(afterResize, sidebarRight - 60, midY(afterResize))) === 'rout',
    JSON.stringify({ region: afterResize?.region, holes: afterResize?.holes?.length, recut: afterResize?.recut }),
  );
  SetWindowRgn(afterResize.hwnd, 0, true);
  const recut = await app
    .waitFor(`window.rout.dock.debug().then((list) => { const d = list.find((x) => x.id === ${JSON.stringify(paneDockId)}); return d && d.recut > ${afterResize?.recut ?? 0} && d.holesApplied ? d : null; })`, 3000, 100)
    .catch(() => null);
  check(
    'holes come back when the app resets its window region',
    recut && (await hitAt(recut, sidebarRight - 60, midY(recut))) === 'rout',
    JSON.stringify({ recut: recut?.recut ?? (await paneDock())?.recut, region: (await paneDock())?.region }),
  );
  const drawerBox = await app.evaluate("(() => { const r = document.querySelector('.drawer').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })()");
  // (With the pane reaching the right edge now, the shelf's sliver is cut out of it too.)
  const underDrawer = await dockWhen('(d) => d.holes.length >= 2');
  check(
    'the chat drawer is cut out too',
    underDrawer &&
      (await hitAt(underDrawer, drawerBox.x + drawerBox.width / 2, drawerBox.y + drawerBox.height / 2)) === 'rout' &&
      (await hitAt(underDrawer, drawerBox.x - 40, drawerBox.y + drawerBox.height / 2)) === paneDockId,
    JSON.stringify({ drawer: drawerBox, holes: (await paneDock())?.holes?.length }),
  );
  await app.evaluate(`${S}.toggleDrawer()`);
  const shelfSliver = await app.evaluate("(() => { const r = document.getElementById('shelf').getBoundingClientRect(); return { x: Math.round(innerWidth - 11), y: Math.round(r.top + r.height / 2) }; })()");
  // Once the drawer has slid away: the open sidebar's hole and the shelf's.
  const underShelf = await dockWhen(`(d) => d.placed.right > ${(shelfSliver.x - 20) * scale} && d.holes.length === 2`);
  check(
    "the shelf's sliver on the right edge is cut out of a docked window under it",
    underShelf && (await hitAt(underShelf, shelfSliver.x, shelfSliver.y)) === 'rout' && (await hitAt(underShelf, shelfSliver.x - 40, shelfSliver.y)) === paneDockId,
    JSON.stringify({ sliver: shelfSliver, holes: underShelf?.holes }),
  );
  await app.evaluate(`${S}.toggleDrawer()`);
  await app.evaluate(`${S}.openTools('library')`);
  await app.evaluate(`${S}.toggleDrawer()`);
  await app.evaluate(`${S}.setSidebarPeek(false)`);
  await sleep(600);
  const slidAway = await dockWhen(`(d) => d.holes.length === 1 && d.holes[0].right < ${24 * scale}`);
  check(
    'when the sidebar slides away the window is whole there again',
    slidAway && (await hitAt(slidAway, sidebarRight - 60, midY(slidAway))) === paneDockId && samePlace(slidAway.placed, compactDock?.placed),
    JSON.stringify({ placed: slidAway?.placed, holes: slidAway?.holes }),
  );
  // Brought out by the pointer over a docked app, it doesn't chase its hole while it slides: a picture of the app goes
  // under where it's headed and the hole is cut once, at its full size. Both go once it has slid back.
  const pointerAt = (x, y) => app.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  await pointerAt(4, midY(slidAway));
  await app.waitFor(`${S}.sidebarPeek === true`, 3000, 10);
  const pictures = await app.evaluate("document.querySelectorAll('#veil-layer canvas').length");
  const atFullSize = await app
    .waitFor(`window.rout.dock.testHit(${JSON.stringify({ x: Math.round(slidAway.origin.x + (sidebarRight - 30) * scale), y: Math.round(slidAway.origin.y + midY(slidAway) * scale) })}).then((hit) => (hit === 'rout' ? true : null))`, 300, 20)
    .catch(() => false);
  check('over a docked app it slides out over a picture of the app, through one full-size hole', pictures > 0 && atFullSize, JSON.stringify({ pictures, atFullSize }));
  await pointerAt(sidebarRight + 200, midY(slidAway));
  await app.waitFor(`${S}.sidebarPeek === false`, 3000, 20);
  const settled = await app
    .waitFor(`window.rout.dock.debug().then((list) => { const d = list.find((x) => x.id === ${JSON.stringify(paneDockId)}); return d && d.holes.length === 1 && d.holes[0].right < ${24 * scale} && document.querySelectorAll('#veil-layer canvas').length === 0 ? d : null; })`, 3000, 50)
    .catch(() => null);
  check('once it is back, the picture goes and the app is whole again', settled && (await hitAt(settled, sidebarRight - 60, midY(settled))) === paneDockId);
  await app.evaluate(`${S}.toggleCompact()`);
  await dockWhen(`(d) => d.placed.left > ${100 * scale} && d.holes.length === 0`);
  await sleep(300);

  // A window the docked app opens while you work in it comes into the same pane, with a switcher.
  const inPaneDock = await paneDock();
  const paneClick = { x: Math.round(inPaneDock.origin.x + (inPaneDock.placed.left + inPaneDock.placed.right) / 2), y: Math.round(inPaneDock.origin.y + inPaneDock.placed.top + 60) };
  await app.evaluate(`window.rout.dock.testPress(${JSON.stringify(paneClick)})`);
  await app.evaluate("window.rout.dock.testType('open-window')");
  const adopted = await app
    .waitFor(`(() => { const list = ${S}.ui.appDocks.filter((d) => d.pane === ${JSON.stringify(paneKey)}); return list.length === 2 ? list[1] : null; })()`, 10000, 200)
    .catch(() => null);
  check('a window the app opens itself comes into the same pane', Boolean(adopted), adopted ? adopted.title : 'stayed outside');
  if (adopted) {
    const shown = await app
      .waitFor(`window.rout.dock.debug().then((list) => { const d = list.find((x) => x.id === ${JSON.stringify(adopted.id)}); return d && d.embedded && !d.parked ? d : null; })`, 5000, 200)
      .catch(() => null);
    check('it is docked and showing', Boolean(shown));
    const switcher = await app.evaluate("document.querySelectorAll('.region-agents .pane .win-switch button').length");
    check('the pane has a switcher between its windows', switcher === 2, `buttons=${switcher}`);
    await app.evaluate(`${S}.releaseDock(${JSON.stringify(adopted.id)}, 'close')`);
    await app.waitFor(`${S}.ui.appDocks.length === 1`, 4000).catch(() => undefined);
    await sleep(500);
  }
  await app.evaluate(`${S}.setPaneMode(${JSON.stringify(folderId)}, 'kiro', 'terminal')`);
  const parkedInTerminal = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && list[0].parked ? true : null)`, 4000, 150).catch(() => false);
  const composer = await app.evaluate("document.querySelector('.region-agents .pane textarea[data-composer]')?.offsetParent != null");
  check('terminal mode brings the chat back and tucks the window away', parkedInTerminal && composer);
  await app.evaluate(`${S}.setPaneMode(${JSON.stringify(folderId)}, 'kiro', 'desktop')`);
  const backInPane = await app.waitFor(`window.rout.dock.debug().then((list) => list[0] && !list[0].parked ? true : null)`, 4000, 150).catch(() => false);
  check('desktop mode again shows the same window (no relaunch)', backInPane && (await app.evaluate(`${S}.ui.appDocks.length`)) === 1);

  // Browser engines: a tab shown by a docked window switches to Rout's own engine on the page it was showing.
  await app.evaluate(
    `__rout.setState((s) => { const d = s.ui.appDocks[0]; s.ui.appDocks = []; s.ui.paneMode[${JSON.stringify(paneKey)}] = 'terminal'; s.ui.browser.tabs.push({ id: 'tdock', url: 'https://example.com/', title: 'Docked', dock: { id: d.id, hwnd: d.hwnd, exe: d.exe, state: 'live', browser: 'chrome' } }); s.ui.browser.active = 'tdock'; s.browserMounted = true; s.ui.mode = 'browser'; })`,
  );
  await app.waitFor("document.querySelector('.page .engine-switch .eng.on') !== null", 4000);
  const engineLabel = await app.evaluate("document.querySelector('.page .engine-switch .eng.on').textContent");
  check('engine switch shows the docked browser', engineLabel === 'Chrome', engineLabel);
  const address = await app.evaluate(`window.rout.dock.browserUrl(${JSON.stringify(paneDockId)})`);
  check('reads the address the docked window shows', address === 'https://example.com/rout', String(address));
  await app.evaluate(`${S}.switchEngine('tdock', 'rout')`);
  const switched = await app.waitFor(`(() => { const t = ${S}.ui.browser.tabs.find((x) => x.id === 'tdock'); return t && !t.dock ? t : null; })()`, 12000, 200).catch(() => null);
  check('switching to Rout keeps the page', switched?.url === 'https://example.com/rout', JSON.stringify(switched));
  const closedAfterSwitch = await app.waitFor(`window.rout.dock.debug().then((list) => list.length === 0 ? true : null)`, 5000, 200).catch(() => false);
  check('the window it left is closed', closedAfterSwitch);
  const webviewShown = await app.waitFor("document.querySelector('.page webview:not(.wv-hidden)') !== null", 4000).catch(() => false);
  check('the tab shows in a Rout webview', webviewShown);
  await app.evaluate(`${S}.closeAgent(${JSON.stringify(folderId)}, 'kiro')`);
  check('closing the agent forgets its pane mode', (await app.evaluate(`${S}.ui.paneMode[${JSON.stringify(paneKey)}] ?? null`)) === null);
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch {
    // an agent process may still be letting go of it
  }

  if (realBrowser) {
    await app.evaluate(`${S}.setMode('browser')`);
    await app.evaluate(`${S}.openInBrowser(${JSON.stringify(realBrowser)}, 'https://example.com/')`);
    const tab = await app.waitFor(`(() => { const t = ${S}.ui.browser.tabs.find((x) => x.dock); return t && t.dock.state === 'live' ? t : null; })()`, 25000, 300).catch(() => null);
    check(`real ${realBrowser} window embedded as a tab`, Boolean(tab), tab ? tab.title : 'no window');
    if (tab) {
      const docked = await app.waitFor(`window.rout.dock.debug().then((list) => list.find((x) => x.embedded && !x.parked) || null)`, 8000, 200).catch(() => null);
      check(`${realBrowser} is a child of Rout, on the browser area`, Boolean(docked));
      await sleep(1500);
      const title = await app.evaluate(`${S}.ui.browser.tabs.find((x) => x.dock)?.title`);
      check('tab title follows the window', /example/i.test(title ?? ''), title);
      await app.evaluate(`${S}.closeTab(${JSON.stringify(tab.id)})`);
      await sleep(1500);
      check(`closing the tab closes that ${realBrowser} window`, (await debug()).length === 0);
    }
  }
  const errors = app.consoleLines.filter((line) => /^\[(error|exception)\]/.test(line));
  check('no renderer errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (error) {
  check('dock run', false, String(error?.stack ?? error));
} finally {
  await app.close();
  spawnSync('taskkill', ['/PID', String(subject.pid), '/T', '/F'], { stdio: 'ignore' });
  rmSync(statePath, { force: true });
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log(app.logs.join('').split(/\r?\n/).slice(-20).join('\n'));
  }
}
