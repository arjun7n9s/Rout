// Rout's own tabs can't play Widevine video. When a page asks for Widevine while you're trying to watch something and
// nothing plays, the tab suggests trying Chrome or Brave. It never switches on its own, and it stays quiet for
// background checks, clicks away from the player, and video that plays anyway.
// The pages are served from this machine; one check visits YouTube to make sure ordinary video says nothing.
// Usage: node tests/drm-test.mjs [packaged]   (packaged: dist/win-unpacked/Rout.exe, where the hint ships as a resource)
import http from 'node:http';
import path from 'node:path';
import { appRoot, launchApp, sleep } from './electron-cdp.mjs';

const CONFIG = `[{ initDataTypes: ['cenc'], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }] }]`;
const FULL = 'position:fixed;inset:0;width:100%;height:100%';
// What a player does while the page loads: asks for every DRM system, whatever it's going to play.
const PROBE = `for (const ks of ['com.widevine.alpha', 'com.microsoft.playready.recommendation', 'org.w3.clearkey'])
  navigator.requestMediaKeySystemAccess(ks, ${CONFIG}).catch(() => {});`;
const PAGES = {
  '/plain': '<!doctype html><title>plain</title><p>Nothing protected here.</p>',
  // Asks when you press its Play button, like Netflix: Widevine, then ClearKey, which it never uses.
  '/press': `<!doctype html><title>press</title><button id=play style="${FULL};font-size:32px">Play</button><script>
    document.getElementById('play').addEventListener('click', () =>
      navigator.requestMediaKeySystemAccess('com.widevine.alpha', ${CONFIG})
        .catch(() => navigator.requestMediaKeySystemAccess('org.w3.clearkey', ${CONFIG}))
        .finally(() => { document.title = 'asked'; }));
  </script>`,
  // Probes while loading, then plays clear video: never a hint, even when you click the video.
  '/probe-clear': `<!doctype html><title>probe-clear</title><video id=v muted autoplay playsinline style="${FULL}"></video><script>
    ${PROBE}
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 36;
    const paint = canvas.getContext('2d');
    let frame = 0;
    setInterval(() => { paint.fillStyle = frame++ % 2 ? '#fff' : '#000'; paint.fillRect(0, 0, 64, 36); }, 50);
    const video = document.getElementById('v');
    video.srcObject = canvas.captureStream(20);
    video.play();
  </script>`,
  // Probes while loading; the player sits in a corner and you click somewhere else: nothing.
  '/probe-elsewhere': `<!doctype html><title>probe-elsewhere</title>
    <video style="position:fixed;left:0;top:0;width:160px;height:90px;background:#000"></video>
    <p style="margin:200px auto;width:300px">An article with a small player in the corner.</p>
    <script>${PROBE}</script>`,
  // Probes while loading, then you press the player's play control (over the video) and nothing plays: hint.
  '/probe-stuck': `<!doctype html><title>probe-stuck</title><video style="${FULL};background:#000"></video>
    <button aria-label="Play" style="${FULL};background:transparent;color:#fff;font-size:32px">▶</button>
    <script>${PROBE}</script>`,
  // Probes while loading, then the page starts a video that never plays, nobody touching anything: hint.
  '/play-stuck': `<!doctype html><title>play-stuck</title><video id=v muted style="${FULL};background:#000"></video><script>
    ${PROBE}
    setTimeout(() => {
      const video = document.getElementById('v');
      video.src = URL.createObjectURL(new MediaSource());
      video.play().catch(() => {});
    }, 500);
  </script>`,
  // A player in a frame: asks for Widevine, then encrypted media arrives and never gets keys.
  '/embedded': `<!doctype html><title>embedded</title><video id=v></video><script>
    ${PROBE}
    setTimeout(() => document.getElementById('v').dispatchEvent(
      new MediaEncryptedEvent('encrypted', { initDataType: 'cenc', initData: new Uint8Array(16).buffer })), 600);
  </script>`,
  '/framed': '<!doctype html><title>framed</title><iframe src="/embedded" width="400" height="300"></iframe>',
};

const server = http.createServer((request, response) => {
  const page = PAGES[new URL(request.url, 'http://x').pathname];
  response.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
  response.end(page ?? 'not here');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
// Loopback counts as a secure context, so the pages get the real EME API.
const origin = `http://127.0.0.1:${server.address().port}`;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const S = '__rout.getState()';
const ACTIVE = `${S}.ui.browser.tabs.find((t) => t.id === ${S}.ui.browser.active)`;
const packaged = process.argv.includes('packaged');
const app = await launchApp({
  fresh: true,
  profile: 'drm-test',
  executable: packaged ? path.join(appRoot, 'dist', 'win-unpacked', 'Rout.exe') : null,
});

/** Opens a page in a new Rout tab and waits until it has loaded. */
async function open(url) {
  await app.evaluate(`${S}.navigate(${JSON.stringify(url)}, true)`);
  await app.waitFor(`(() => { const t = ${ACTIVE}; const st = t && ${S}.tabState[t.id]; return t && t.url.startsWith(${JSON.stringify(url)}) && st && st.webContentsId && !st.loading; })()`, 30000);
  return app.evaluate(`${ACTIVE}.id`);
}

/** A real click in the visible tab (the middle, unless told where): input from outside the page, as yours would be. */
async function press(where = null) {
  await app.evaluate(`(() => {
    const view = document.querySelector('.wv-host webview:not(.wv-hidden)');
    const box = view.getBoundingClientRect();
    const at = ${JSON.stringify(where)} ?? { x: Math.round(box.width / 2), y: Math.round(box.height / 2) };
    view.sendInputEvent({ type: 'mouseDown', ...at, button: 'left', clickCount: 1 });
    view.sendInputEvent({ type: 'mouseUp', ...at, button: 'left', clickCount: 1 });
  })()`);
}

const hinted = (id) => app.evaluate(`Boolean(${S}.tabState[${JSON.stringify(id)}]?.widevine)`);
const hintWithin = (id, ms) => app.waitFor(`${S}.tabState[${JSON.stringify(id)}]?.widevine === true`, ms).catch(() => false);

try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  await app.evaluate(`${S}.setMode('browser')`);
  // Same answer on every machine, whatever browsers it has.
  await app.evaluate(`__rout.setState((s) => { s.browsersAvailable = { chrome: true, brave: true, edge: true }; })`);

  let id = await open(`${origin}/plain`);
  await sleep(2500);
  check('a page without protected video says nothing', !(await hinted(id)));

  id = await open(`${origin}/press`);
  await sleep(800);
  check('nothing before you press play', !(await hinted(id)));
  await press();
  check('pressing play on a Widevine video brings the hint, though ClearKey was granted', await hintWithin(id, 7000));
  const hint = await app.waitFor(`(() => {
    const note = document.querySelector('.drm-note');
    if (!note) return null;
    return { text: note.querySelector('.drm-text').textContent, choices: [...note.querySelectorAll('.drm-choice')].map((b) => b.textContent.trim()) };
  })()`, 3000).catch(() => null);
  check(
    'it names the site and Widevine, and suggests Chrome and Brave',
    hint && hint.text.includes('127.0.0.1') && hint.text.includes('Widevine') && hint.choices.join() === 'Try Chrome,Try Brave',
    JSON.stringify(hint),
  );
  check('the tab stays where it is until you choose', !(await app.evaluate(`Boolean(${ACTIVE}.dock)`)));
  await app.shot('drm-notice.png');
  await app.evaluate("document.querySelector('.drm-close').click()");
  check('"Not now" hides it', await app.waitFor("document.querySelector('.drm-note') === null", 2000).catch(() => false));
  await app.evaluate(`${S}.navigate(${JSON.stringify(`${origin}/plain`)})`);
  await app.waitFor(`${ACTIVE}.title === 'plain' && !${S}.tabState[${JSON.stringify(id)}]?.loading`, 10000);
  check('a new page starts without it', !(await hinted(id)) && (await app.evaluate(`!${S}.tabState[${JSON.stringify(id)}]?.hintDismissed`)));

  id = await open(`${origin}/probe-clear`);
  await sleep(1500);
  await press();
  await sleep(4500);
  check('a player that probed, then plays clear video, gets no hint', !(await hinted(id)));

  id = await open(`${origin}/probe-elsewhere`);
  await sleep(1500);
  await press();
  await sleep(4500);
  check('a probe, then a click away from the player: nothing', !(await hinted(id)));

  id = await open(`${origin}/probe-stuck`);
  await sleep(1500);
  check('a probe alone shows nothing', !(await hinted(id)));
  await press();
  check("a probe, then the player's Play and nothing plays: hint", await hintWithin(id, 7000));

  id = await open(`${origin}/play-stuck`);
  check('a probe, then a video that starts and never plays: hint, no click needed', await hintWithin(id, 8000));

  id = await open(`${origin}/framed`);
  check('a player inside a frame gets the hint to the tab', await hintWithin(id, 8000));

  // Ordinary video on a real site: nothing, even after you use the page.
  try {
    id = await open('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    await sleep(8000);
    await press();
    await sleep(5000);
    check('YouTube says nothing', !(await hinted(id)));
  } catch (error) {
    console.log(`SKIP  YouTube · ${String(error.message ?? error).slice(0, 120)}`);
  }
} catch (error) {
  check('test ran', false, String(error?.stack ?? error));
} finally {
  await app.close();
  server.close();
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
