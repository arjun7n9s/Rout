// A window filmed while somebody uses it. The window is the test's own, off the screen, and the hand is only written down:
// nobody's pointer moves, and no other window is looked at. Needs FFmpeg 8.1.
// Usage: node tests/motion-filming-test.mjs [packaged]
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { appRoot, checkDir, launchApp, sleep } from './electron-cdp.mjs';

const results = [];
function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

if (!/hwnd/.test(spawnSync('ffmpeg', ['-hide_banner', '-h', 'filter=gfxcapture'], { encoding: 'utf8', windowsHide: true }).stdout ?? '')) {
  console.log('SKIP  this FFmpeg can\'t film a window');
  process.exit(0);
}

mkdirSync(checkDir, { recursive: true });
const work = mkdtempSync(path.join(checkDir, 'filming-'));
const installed = path.join(process.env.APPDATA ?? '', 'Rout', 'motion', 'tools');
process.env.ROUT_TEST_AGENT = path.join(appRoot, 'tests', 'fixtures', 'test-agent.mjs');
process.env.ROUT_FILMS = path.join(work, 'films');
process.env.ROUT_MOTION_TOOLS ||= existsSync(installed) ? installed : path.join(work, 'tools');
process.env.ROUT_TEST_FILMING = path.join(work, 'filming.json');
// The hand goes to the button in half a second, presses it, and stays there.
const hand = Array.from({ length: 40 }, (_, i) => [i * 0.02, 70 - 57 * Math.min(1, i / 32) ** 2, 80 - 65 * Math.min(1, i / 32), false]).concat([[0.98, 13, 15, true], [1.08, 13, 15, false]]);
writeFileSync(process.env.ROUT_TEST_FILMING, JSON.stringify({ only: 'Pier', hand, keys: Array.from({ length: 7 }, (_, i) => 2.2 + i * 0.13) }));

// Somebody talks along, in the voice Windows has.
const voice = path.join(work, 'voice');
spawnSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $say = New-Object System.Speech.Synthesis.SpeechSynthesizer; $say.SetOutputToWaveFile('${voice}.wav'); $say.Speak('I make a new project, and give it a name.'); $say.Dispose()`], { windowsHide: true });
spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', `${voice}.wav`, '-c:a', 'libopus', '-b:a', '64k', `${voice}.webm`], { windowsHide: true });
const spoke = existsSync(`${voice}.webm`) ? [...readFileSync(`${voice}.webm`)] : [];

const shown = spawn(path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron.exe'), [path.join(appRoot, 'tests', 'fixtures', 'shown-window.js'), work], { stdio: 'ignore', windowsHide: true });
const app = await launchApp({ port: 9393, profile: path.join(path.basename(work), 'profile'), executable: process.argv.includes('packaged') ? path.join(appRoot, 'dist', 'win-unpacked', 'Rout.exe') : null });
try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  const made = await app.evaluate("window.rout.motion.create({ name: 'Pier', width: 1920, height: 1080 })");
  const { id, path: root } = made.film;
  let subject = null;
  for (let tries = 0; !subject && tries < 40; tries++) {
    [subject] = await app.evaluate('window.rout.motion.subjects()');
    await sleep(subject ? 0 : 250);
  }
  check('it finds the window', subject?.name === 'Pier', subject?.app);

  await app.evaluate("window.states = []; window.rout.motion.onEvent((event) => event.type === 'filming' && window.states.push(event)); 0");
  await app.evaluate(`window.filmed = window.rout.motion.filmWindow('${id}', ${JSON.stringify(subject)}, ${spoke.length > 0}).then((rel) => (window.rel = rel), (error) => (window.rel = 'failed: ' + error.message)); 0`);
  await app.waitFor("window.rel || window.states.some(({ state }) => state === 'on')", 15000, 15);
  writeFileSync(path.join(work, 'go'), '');
  // As the window does it: when it began to listen, and once it's over, what it heard.
  const began = Date.now() + 200;
  await sleep(6500);
  const states = await app.evaluate('window.states');
  await app.evaluate('window.rout.motion.stopFilming()');
  await app.evaluate(`window.rout.motion.heard(${began}, new Uint8Array(${JSON.stringify(spoke)}))`);
  const rel = await app.waitFor('window.rel', 60000);
  check('it counts down, films, and counts clicks', states[0]?.state === 'soon' && states.some(({ state, clicks }) => state === 'on' && clicks === 1), `${rel}`);

  const file = path.join(root, rel);
  const info = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file], { encoding: 'utf8', windowsHide: true }).stdout || '{}').streams?.[0] ?? {};
  check('the recording is a normal video at an even pace', info.codec_name === 'h264' && info.r_frame_rate === '60/1' && info.width > 900, `${info.width}×${info.height}, ${info.duration} s`);
  const take = JSON.parse(readFileSync(path.join(root, '.rout', 'shown', `${path.basename(rel, '.mp4')}.json`), 'utf8'));
  const told = take.done.map(({ at, do: deed, what, part }) => `${at} ${deed}${what ? ` “${what}”` : ''} [${part}]`).join(' · ');
  const [click, shows, type] = take.done;
  check('it knows what was clicked, by its name', click?.do === 'click' && Math.abs(click.at - 1) < 0.15 && /new project/i.test(click.what), told);
  check('and what came of it', shows?.do === 'shows' && Math.abs(shows.part[0] - 56) < 5 && shows.part[2] > 30, `${shows?.part}`);
  check('it knows where somebody wrote, and not what', type?.do === 'type' && type.what === '' && type.part[0] > 54 && type.part[2] < 30, `${type?.part}`);
  if (spoke.length) {
    const long = Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(root, take.voice ?? 'none')], { encoding: 'utf8', windowsHide: true }).stdout);
    check('what was said is a sound as long as the picture', Math.abs(long - take.seconds) < 0.12, `${long} s`);
    const words = (take.said ?? []).map(({ at, text }) => `${at} ${text}`).join(' · ');
    if (existsSync(path.join(process.env.ROUT_MOTION_TOOLS, 'models'))) {
      check('and written down, with its time', /project/i.test(words) && take.said[0].at < 1.2, words);
    }
  }
  check('nothing at the end is gone', take.seconds > 3.2 && take.seconds < 5.2 && Math.abs(take.seconds - Number(info.duration)) < 0.1, `${take.seconds} s`);
  check('the pointer is written down, not filmed', take.hand.length > 3 && take.hand.length < 30 && take.hand.filter((point) => point[3]).length === 1, `${take.hand.length} points`);

  // The panel opens with the press: the picture and the hand go by the same clock.
  const levels = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'crop=40:40:iw*0.75:ih*0.6,scale=1:1,format=gray', '-f', 'rawvideo', '-'], { windowsHide: true, maxBuffer: 1e8 }).stdout ?? Buffer.alloc(0);
  const opens = levels.findIndex((value, i) => i > 5 && value > levels[5] + 6) / 60;
  check('picture and pointer are in step', Math.abs(opens - click.at) < 0.13, `the panel at ${opens.toFixed(2)} s, the press at ${click.at} s`);

  await app.evaluate(`window.rout.motion.follow('${id}', '${rel}')`);
  const { film, items } = await app.evaluate(`window.rout.motion.open('${id}')`);
  const clip = film.timeline.clips.find((one) => one.src === 'compositions/pier.html' || /compositions\//.test(one.src ?? ''));
  check('its voice comes along', !take.voice || film.timeline.clips.some((one) => one.src === take.voice && one.start === clip?.start), take.voice);
  check('one click makes a scene that follows it', clip && Math.abs(clip.duration - take.seconds) < 0.05 && /mouse\.trace/.test(readFileSync(path.join(root, clip.src), 'utf8')), clip?.src);
  check('the chat shows it was filmed', items.some((item) => item.type === 'take' && item.followed && item.clicks === 1));
  const problems = app.consoleLines.filter((line) => line.startsWith('[e'));
  check('no errors in the window', problems.length === 0, problems.slice(0, 2).join(' | '));
} catch (error) {
  check('it runs to the end', false, error.message);
} finally {
  shown.kill();
  await app.close();
  await sleep(400);
  if (!process.env.ROUT_KEEP) {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
