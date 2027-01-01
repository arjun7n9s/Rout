// Motion (src/main/motion): a film made in conversation and by hand. A stand-in plays the agent, so no account is touched,
// and nothing is downloaded. Where Motion's tools are on this computer (an installed Rout's, or the folder in
// ROUT_MOTION_TOOLS) the film is drawn, checked and written too.
// Usage: node tests/motion-test.mjs [packaged]   packaged takes the build from `npm run dist`
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { appRoot, checkDir, launchApp, sleep } from './electron-cdp.mjs';

const results = [];
function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

mkdirSync(checkDir, { recursive: true });
const work = mkdtempSync(path.join(checkDir, 'motion-'));
mkdirSync(path.join(work, 'profile', 'motion'), { recursive: true });
writeFileSync(path.join(work, 'profile', 'motion', 'settings.json'), JSON.stringify({ agent: 'kiro' }));
const installed = path.join(process.env.APPDATA ?? '', 'Rout', 'motion', 'tools');
process.env.ROUT_TEST_AGENT = path.join(appRoot, 'tests', 'fixtures', 'test-agent.mjs');
process.env.ROUT_FILMS = path.join(work, 'films');
process.env.ROUT_MOTION_TOOLS ||= existsSync(installed) ? installed : path.join(work, 'tools');

const scene = (id, words, ground) => `<template>
<style>
  #root { position: absolute; inset: 0; overflow: hidden; background: ${ground}; }
  #${id}-title { position: absolute; left: 160px; top: 380px; margin: 0; font: 400 200px/1 var(--display); }
</style>
<div id="root" data-composition-id="${id}" data-width="1920" data-height="1080" data-duration="3">
  <h1 id="${id}-title">${words}</h1>
</div>
<script>
(() => {
  const kit = window.kit(document);
  const tl = gsap.timeline({ paused: true });
  kit.enter(tl, '#${id}-title', 0.1, 'rise');
  window.__timelines['${id}'] = tl;
})();
</script>
</template>
`;

const executable = process.argv.includes('packaged') ? path.join(appRoot, 'dist', 'win-unpacked', 'Rout.exe') : null;
const launch = () => launchApp({ port: 9391, profile: path.join(path.basename(work), 'profile'), fresh: false, executable });
let app = await launch();
const press = async (key, code, keyCode, modifiers = 0) => {
  await app.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: keyCode, modifiers, ...(key === 'Enter' ? { text: '\r' } : {}) });
  await app.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, modifiers });
};
const CTRL = 2;
const enter = () => press('Enter', 'Enter', 13);
const mouse = (type, x, y, more = {}) => app.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more });
const boxOf = (selector) => app.waitFor(`(() => { const box = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return box && box.width ? { x: box.x, y: box.y, width: box.width, height: box.height } : null; })()`, 8000);
const click = async (selector) => {
  const box = await boxOf(selector);
  await mouse('mousePressed', box.x + box.width / 2, box.y + box.height / 2);
  await mouse('mouseReleased', box.x + box.width / 2, box.y + box.height / 2);
};

try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  await press('4', 'Digit4', 52, CTRL);
  await app.waitFor("document.activeElement?.id === 'm-new'", 10000);
  check('Ctrl+4 opens Motion, ready to be typed in', true);

  // The first message makes the film. The stand-in answers with the tools it was handed.
  await app.send('Input.insertText', { text: 'tools' });
  await enter();
  const id = await app.waitFor("document.querySelector('.m-studio') && window.rout.motion.films().then((films) => films[0]?.id || null)", 20000);
  const film = (await app.evaluate('window.rout.motion.films()'))[0];
  const now = () => app.evaluate(`window.rout.motion.open('${id}')`);
  const answered = (after) =>
    // When Rout sends something back after a turn, the stand-in only says "Noted." What it said before that counts.
    app.waitFor(`window.rout.motion.open('${id}').then(({ items, director }) => { const said = items.slice(${after}).filter((item) => item.type === 'agent').map(({ text }) => text); return (director.state === 'idle' && (said.findLast((text) => text !== 'Noted.') ?? said.at(-1))) || null; })`, 90000, 100);
  const tools = await answered(0);
  const wanted = ['film', 'guide', 'craft', 'storyboard', 'scene', 'look', 'check', 'pace', 'listen', 'watch', 'find', 'get', 'imagine', 'cutout', 'depth', 'rushes', 'footage', 'track', 'talk', 'capture', 'speak', 'sound', 'music', 'mix', 'stranger', 'blender', 'timeline', 'render', 'ask', 'remember'];
  check('the agent gets the tools to make it with', wanted.every((tool) => tools.split(' ').includes(tool)), tools);
  check('the film is a folder of its own', existsSync(path.join(film.path, 'index.html')) && film.path.startsWith(process.env.ROUT_FILMS), film.path);

  /** Says something in the chat like a person does, and gives back what the stand-in answers. */
  const say = async (words) => {
    const { items } = await now();
    await app.evaluate("document.getElementById('m-say').focus()");
    await app.send('Input.insertText', { text: words });
    await enter();
    return answered(items.length);
  };
  const use = (tool, args = {}) => say(`${tool} ${JSON.stringify(args)}`);
  const page = () => readFileSync(path.join(film.path, 'index.html'), 'utf8');
  const clip = async (name) => (await now()).film.timeline.clips.find((one) => one.id === name);

  await use('write', { path: 'compositions/sea.html', text: scene('sea', 'The sea', '#06324a') });
  await use('write', { path: 'compositions/moon.html', text: scene('moon', 'The moon', '#2a2438') });
  await use('music', { mood: 'cinematic', seconds: 6, name: 'score' });
  const outline = await use('timeline', {
    edits: [
      { op: 'add', src: 'compositions/sea.html', start: 0, duration: 3 },
      { op: 'add', src: 'compositions/moon.html', start: 3, duration: 3 },
      { op: 'add', src: 'assets/score.wav', start: 0, volume: 0.4 },
    ],
  });
  check('it writes scenes, a score and a timeline', /sea/.test(outline) && /moon/.test(outline) && /score/.test(outline), outline.split('\n')[0]);
  check('they show up in the window', await app.waitFor("document.querySelectorAll('.m-clip').length === 3", 8000));

  const known = await use('craft', { ask: 'jump to another place, breathless' });
  check('it can look up how something is done', /whip-pan/.test(known), known.split('\n')[0].slice(0, 90));
  const plan = await use('storyboard', { shots: [{ from: 0, to: 3, see: 'Waves from above, then a sudden jump to the moon', technique: 'whip-pam' }] });
  check('the storyboard knows which techniques there are', /whip-pam/.test(plan) && /whip-pan/.test(plan), plan.slice(0, 120));

  // By hand: drag the second scene along, then think better of it.
  const box = await boxOf('.m-clip.scene:nth-of-type(2), .m-row-body .m-clip.scene + .m-clip.scene');
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await mouse('mousePressed', from.x, from.y);
  for (let step = 1; step <= 6; step++) {
    await mouse('mouseMoved', from.x + (box.width / 3) * (step / 6), from.y);
  }
  await mouse('mouseReleased', from.x + box.width / 3, from.y);
  await sleep(900);
  const moved = await clip('moon');
  check('a clip can be dragged', moved.start > 3.6 && moved.start < 4.4, `moon now starts at ${moved.start}`);
  const told = await say('inspect: and now?');
  const heard = /By hand[^"\\]*/.exec(told)?.[0] ?? '';
  check('the agent hears about what was done by hand', /moon/i.test(heard) && /moved/.test(heard), heard);
  await app.evaluate('document.activeElement?.blur()');
  await press('z', 'KeyZ', 90, CTRL);
  await sleep(700);
  check('Ctrl+Z takes it back', (await clip('moon')).start === 3, `moon starts at ${(await clip('moon')).start}`);

  // The panel for one clip.
  const choose = async (words) => {
    const at = await boxOf(words);
    await mouse('mousePressed', at.x + at.width / 2, at.y + at.height / 2);
    await mouse('mouseReleased', at.x + at.width / 2, at.y + at.height / 2);
  };
  await choose('.m-row-body .m-clip.scene + .m-clip.scene');
  await app.waitFor("document.querySelector('.m-clip-tools .tool-btn[title^=\"Camera\"]') !== null", 4000);
  await choose('.m-clip-tools .tool-btn[title^="Camera"]');
  await app.waitFor("document.querySelector('.m-cam img') !== null", 20000);
  await app.evaluate("[...document.querySelectorAll('.m-ways button')].find((one) => one.textContent === 'Closer').click()");
  await sleep(900);
  const closer = (await clip('moon')).shot?.move;
  check('a clip gets a closer view with a click', closer?.from[2] === 1.5 && closer.to[2] === 1.5, JSON.stringify(closer));
  await app.evaluate("[...document.querySelectorAll('.m-tabs button')].find((one) => one.title === 'Director').click()");
  await use('timeline', { edits: [{ op: 'shot', id: 'moon', look: { name: 'noir' } }] });
  const both = (await clip('moon')).shot;
  check('the agent sets the same things, and leaves that one alone', both?.look?.name === 'noir' && both.move?.to[2] === 1.5, JSON.stringify(both?.look));
  await use('timeline', { edits: [{ op: 'shot', id: 'moon', move: null, look: null }] });

  // A plan that runs out in the middle of the work: Rout says until when, and goes on by itself.
  await say('limit');
  const later = await app.evaluate("document.querySelector('.m-later')?.textContent ?? ''");
  const until = (await now()).items.findLast((item) => item.type === 'agent').text;
  const went = await app.waitFor(`window.rout.motion.open('${id}').then(({ items }) => { const at = items.findLastIndex((item) => item.type === 'note' && /Going on/.test(item.text)); return at > 0 && items.slice(at).find((item) => item.type === 'agent')?.text; })`, 15000);
  check('a used-up plan is waited for', /used up until/.test(until) && /Goes on by itself at \d/.test(later) && /Noted/.test(went), `${until} ${later.replace(/Don't$/, '')}`);

  // A question with choices is answered by clicking one.
  const asked = (await now()).items.length;
  await use('ask', { question: 'Which way?', options: [{ label: 'Deeper' }, { label: 'Higher', detail: 'Up to the moon' }] });
  await click('.m-options button:nth-child(2)');
  const picked = await app.waitFor(`window.rout.motion.open('${id}').then(({ items }) => items.slice(${asked}).find((item) => item.type === 'choice')?.picked || null)`, 8000);
  check('a choice is picked with a click', picked === '2');
  // The pick is a message too. Its turn has to be over before the next one.
  await app.waitFor(`window.rout.motion.open('${id}').then(({ items, director }) => director.state === 'idle' && items.slice(${asked}).filter((item) => item.type === 'agent').length > 1)`, 20000);

  const before = page();
  await use('timeline', { edits: [{ op: 'remove', id: 'sea' }] });
  check('the agent changes the film', !page().includes('compositions/sea.html'));
  await app.evaluate("[...document.querySelectorAll('.m-you-foot button')].at(-1).click()");
  await sleep(800);
  check('a message can be taken back, with everything it did', page() === before);

  const engine = await app.evaluate("window.rout.motion.stones().then((stones) => stones.filter((one) => one.needed).every((one) => one.state === 'ready'))");
  if (engine) {
    const length = await app.waitFor("document.querySelector('.m-frame.on .stage-player:not(.waiting)')?.duration || null", 12000);
    check('the preview plays the film itself', Math.abs(length - 6) < 0.1, `${length} s`);
    await click('.m-play');
    await sleep(1500);
    await click('.m-play');
    const reached = await app.evaluate("document.querySelector('.stage-player').currentTime");
    check('it runs and stops with the play button', reached > 0.8 && reached < 3, `at ${reached.toFixed(2)} s`);
    const seen = await use('look', { at: [1, 4] });
    const step = (await now()).items.findLast((item) => item.type === 'step' && item.tool === 'look');
    check('the agent sees frames of it, and so does the person', step?.images?.length > 0 && existsSync(path.join(film.path, step.images[0])), seen.slice(0, 90));
    const murk = `<template><style>#root { position: absolute; inset: 0; background: radial-gradient(circle, #2c3b49 24%, #121921 25%) 0 0 / 64px 64px; }</style><div id="root" data-composition-id="fog" data-width="1920" data-height="1080" data-duration="2"></div><script>window.__timelines['fog'] = gsap.timeline({ paused: true });</script></template>`;
    await use('write', { path: 'compositions/fog.html', text: murk });
    const [dim, plain] = [await use('look', { scene: 'fog', at: [1] }), await use('look', { scene: 'sea', at: [1] })];
    check('it says when a frame is murky, and only then', /Murky/.test(dim) && !/Murky/.test(plain), dim.slice(0, 120));
    // Frames are drawn in any order. What is in a hidden shot doesn't shine through it because the film was wound back.
    const wound = `<template><style>#root { position: absolute; inset: 0; background: #000; } #late, #flag { position: absolute; inset: 0; } #flag { background: #fff; }</style><div id="root" data-composition-id="wound" data-width="1920" data-height="1080" data-duration="3"><section id="late" style="visibility:hidden"><div id="flag"></div></section></div><script>(() => { const tl = gsap.timeline({ paused: true }); tl.set('#late', { visibility: 'visible' }, 1); tl.set('#flag', { visibility: 'hidden' }, 2); window.__timelines['wound'] = tl; })();</script></template>`;
    await use('scene', { name: 'wound', html: wound, at: [0.5, 1.5] });
    const lightOf = async () => ((await now()).items.findLast((item) => item.type === 'step' && item.images?.length === 2)?.images ?? []).map((name) => spawnSync('ffmpeg', ['-v', 'error', '-i', path.join(film.path, name), '-vf', 'scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { windowsHide: true }).stdout?.[0]);
    const light = await lightOf();
    check('what is hidden stays hidden in whatever order frames are drawn', light[0] < 12 && light[1] > 230, `light ${light.join(' and ')}`);
    const wiped = `<template><style>#root { position: absolute; inset: 0; background: #000; } #flag { position: absolute; inset: 0; background: #fff; }</style><div id="root" data-composition-id="wiped" data-width="1920" data-height="1080" data-duration="2"><div id="flag"></div></div><script>(() => { const tl = gsap.timeline({ paused: true }); tl.fromTo('#flag', { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)', duration: 2, ease: 'none' }, 0); window.__timelines['wiped'] = tl; })();</script></template>`;
    await use('scene', { name: 'wiped', html: wiped, at: [0.5, 1.5] });
    const wipe = await lightOf();
    const overlap = wiped.replaceAll('wiped', 'overlap').replace(/tl\.fromTo\([^;]+;/, "tl.to('#flag', { x: 400, duration: 1, ease: 'none' }, 0); tl.to('#flag', { x: 900, duration: 1, ease: 'none' }, 0.5);");
    const slipped = await use('scene', { name: 'overlap', html: overlap, at: [0.5, 1.5] });
    check('a scene that depends on the order of its frames is a fault', /in any order, and here the order shows: #flag is \d+ px away/.test(slipped), slipped.split('\n').find((line) => /any order/.test(line))?.slice(0, 130) ?? slipped.slice(0, 160));
    check('a wipe to plain zeros wipes instead of jumping', Math.abs(wipe[0] - 64) < 25 && Math.abs(wipe[1] - 191) < 25, `light ${wipe.join(' and ')}`);
    const eyes = await use('look', { at: [1], eyes: true });
    const here = !/aren't here yet/.test(eyes);
    await click('.m-side-right [title^="Where people look"]');
    const ring = here && (await app.waitFor("document.querySelector('.m-eyes .first.on em')?.textContent", 60000));
    check('it knows where people look first, and shows it', !here || (/- 1 s: .+ \d+%/.test(eyes) && /^\d+%$/.test(ring)), here ? `${eyes.split('\n').at(-1).slice(0, 90)}, ring ${ring}` : 'the eyes are not here');
    await click('.m-side-right [title^="Where people look"]');
    const faults = await use('check');
    check('it can be checked for faults', /no (errors|faults)|nothing|fine|0 /i.test(faults), faults.slice(0, 120));
    await use('render', { quality: 'standard', name: 'cut' });
    const movie = (await now()).items.findLast((item) => item.type === 'movie');
    const file = movie && path.join(film.path, movie.file);
    check('the video is written', file && existsSync(file) && statSync(file).size > 20_000 && Math.abs(movie.seconds - 6) < 0.2, movie ? `${movie.file}, ${movie.seconds} s` : 'no video');
    const begun = await use('scene', { name: 'landing', from: 'slam', start: 6 });
    check('a scene can start from a technique', /landing\.html is written and plays from 6 to/.test(begun) && !/Errors/.test(begun), begun.split('\n').slice(0, 2).join(' ').slice(0, 140));
    await app.evaluate("[...document.querySelectorAll('.m-you-foot button')].at(-1).click()");
    await app.waitFor("document.querySelectorAll('.m-clip').length === 3", 8000);

    // One thing out of a screenshot: found by its words, lifted out, and the cut that ends it.
    const lifted = await use('scene', { name: 'lifted', from: 'lifted-out' });
    check('a part comes out of a screen', /lifted\.html is written/.test(lifted) && !/Errors/.test(lifted), lifted.split('\n').slice(1, 3).join(' ').slice(0, 140));
    const read = await use('look', { file: 'assets/example-app-wide.webp', words: 'revenue' });
    const [across, down] = (/“Revenue” \[([\d.]+), ([\d.]+)/.exec(read) ?? []).slice(1).map(Number);
    check('it says where words are on a picture', /no reader/.test(read) || (Math.abs(across - 39) < 1.5 && Math.abs(down - 18) < 1.5), read.split('\n').at(-1).slice(0, 120));
    const blade = await use('scene', { name: 'blade', from: 'slash', at: [1.5, 1.7] });
    check('a blade cuts a picture in two', /blade\.html is written/.test(blade) && !/Errors/.test(blade), blade.split('\n').slice(1, 3).join(' ').slice(0, 140));

    // A web app that is used and filmed. The bar on its page is a clock one can see: it has to move on evenly.
    const server = createServer((request, answer) => {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname === '/make') {
        setTimeout(() => answer.setHeader('content-type', 'application/json').end(JSON.stringify({ name: url.searchParams.get('name') })), 300);
      } else {
        answer.setHeader('content-type', 'text/html; charset=utf-8').end(readFileSync(path.join(appRoot, 'tests', 'fixtures', 'app-page.html')));
      }
    });
    await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
    const used = await use('capture', { url: `http://127.0.0.1:${server.address().port}/`, name: 'used', width: 960, height: 600, steps: [{ do: 'click', on: 'New project' }, { do: 'type', on: 'Name', text: 'Pier' }, { do: 'press', text: 'enter' }] });
    server.close();
    check('it uses a web app and films it', /click “New project” \[/.test(used) && /type “Pier”/.test(used) && /shows \[/.test(used) && existsSync(path.join(film.path, 'assets', 'used.mp4')), used.split('\n').slice(1, 6).join(' · ').slice(0, 200));
    // A player only winds a video when it's told that it gets parts of it. Otherwise every clip shows its beginning.
    const stands = await app.evaluate(`new Promise((done) => { const video = document.createElement('video'); video.muted = true; video.src = 'rout-film://${id}/assets/used.mp4'; video.onloadeddata = () => { video.onseeked = () => done(video.currentTime); video.currentTime = 1.5; }; video.onerror = () => done(-1); setTimeout(() => done(-2), 8000); })`);
    check('a video can be wound in the preview', Math.abs(stands - 1.5) < 0.05, `at ${stands} s`);
    const row = spawnSync('ffmpeg', ['-v', 'error', '-i', path.join(film.path, 'assets', 'used.mp4'), '-vf', 'crop=1920:2:0:682', '-frames:v', '30', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true, maxBuffer: 1e8 }).stdout;
    const ends = Array.from({ length: Math.floor((row?.length ?? 0) / (1920 * 2 * 3)) }, (_, n) => {
      const at = n * 1920 * 2 * 3;
      return Array.from({ length: 1920 }, (_one, x) => row[at + x * 3 + 2] - row[at + x * 3] > 90).filter(Boolean).length;
    });
    const moves = ends.slice(1).map((end, i) => end - ends[i]);
    check('every frame is the same moment later', moves.length > 25 && Math.max(...moves) - Math.min(...moves) <= 3 && Math.min(...moves) > 1, `${Math.min(...moves)} to ${Math.max(...moves)} px from frame to frame`);
    const steps = /'#take', (\[\[.*\]\])\)/.exec(used)?.[1];
    const tour = await use('scene', { name: 'tour', html: `<template><style>#root { position: absolute; inset: 0; background: #dfe6f5; } #tour-world { position: absolute; inset: 0; } #tour-take { position: absolute; left: 240px; top: 90px; width: 1440px; height: 900px; }</style><div id="root" data-composition-id="tour" data-width="1920" data-height="1080" data-duration="4"><div id="tour-world"><video id="tour-take" src="assets/used.mp4" muted playsinline data-start="0" data-duration="4" data-track-index="1"></video></div></div><script>(() => { const kit = window.kit(document); const tl = gsap.timeline({ paused: true }); const cam = kit.camera(tl, '#tour-world'); kit.tour(tl, cam, '#tour-take', ${steps}); window.__timelines['tour'] = tl; })();</script></template>`, at: [0.1, 1.4] });
    check('a camera follows what was done', /tour\.html is written/.test(tour) && !/Errors/.test(tour), tour.split('\n').slice(1, 3).join(' ').slice(0, 140));
    const two = (await now()).items.findLast((item) => item.type === 'step' && item.images?.length === 2)?.images.map((name) => readFileSync(path.join(film.path, name)));
    check('two moments of a scene are two pictures', Boolean(two) && !two[0].equals(two[1]));

    // The studio: a model from a script, filmed, with a label on one of its parts.
    const lamp = `foot = cyl(0.5, 0.08, segs=48, z0=0) | bevel(top_rim, 0.02, segs=2) | mat("iron", color=(0.1,0.1,0.11), metallic=0.8, roughness=0.4)
stem = cyl(0.03, 1.2, z0=0.08) | mat("iron", color=(0.1,0.1,0.11), metallic=0.8, roughness=0.4)
shade = revolve([(0.2,1.5),(0.55,1.0),(0.53,1.0),(0.18,1.5)], segs=48) | mat("linen", color=(0.9,0.85,0.75), roughness=0.9)`;
    const model = await use('model', { name: 'lamp', script: lamp });
    check('it builds a model from a script and knows its parts', existsSync(path.join(film.path, 'assets', 'lamp.glb')) && ['foot', 'stem', 'shade'].every((part) => model.includes(`${part} (`)), model.split('\n')[0].slice(0, 120));
    const wrong = await use('model', { name: 'lamp', changes: [{ find: 'revolve(', with: 'spin(' }] });
    check('a script that is wrong is explained', /line 3/.test(wrong), wrong.slice(0, 120));
    const studio = `<template><style>#root { position: absolute; inset: 0; } #lit-name { color: #fff; font: 600 40px Inter; }</style><div id="root" data-composition-id="lit" data-width="1920" data-height="1080" data-duration="1"><div id="lit-studio" class="kit-shot kit-stage"></div><div id="lit-name">Shade</div></div>
<script>(() => { const kit = window.kit(document); const tl = gsap.timeline({ paused: true }); const studio = kit.stage(tl, '#lit-studio', { look: 'lamp', turn: -20 }); const lamp = studio.model('assets/lamp.glb', { size: 1.4 }); lamp.to(0, { ry: 40, seconds: 1 }); studio.see(0, lamp, { fill: 0.7 }); studio.pin('#lit-name', lamp.part('PART'), { x: 0.6 }); window.__timelines['lit'] = tl; })();</script></template>`;
    const drawn = await use('scene', { name: 'lit', html: studio.replace('PART', 'shade'), at: [0.2, 0.8] });
    const takes = path.join(film.path, '.rout', 'takes');
    const take = existsSync(takes) && readdirSync(takes).find((name) => name.startsWith('lit.'));
    check('a studio is drawn, with a label that sticks to a part', /Nothing is broken/.test(drawn) && take && /class="kit-pins"[^>]+data-spots="\[\[\[0\.\d/.test(readFileSync(path.join(takes, take, 'scene.html'), 'utf8')), drawn.slice(0, 110));
    const lost = await use('scene', { name: 'lit', html: studio.replace('PART', 'bulb') });
    check('a part that is not there is named', /no part called bulb\. It has foot, shade, stem/.test(lost), lost.slice(0, 150));

    // What one draws lies on a thing and goes on living there: a page turns white on its card.
    const living = `<template><style>#root { position: absolute; inset: 0; background: #000; } #living-page { width: 800px; height: 450px; background: #000; }</style><div id="root" data-composition-id="living" data-width="1920" data-height="1080" data-duration="1"><div id="living-studio" class="kit-shot kit-stage"></div><div id="living-page"></div></div>
<script>(() => { const kit = window.kit(document); const tl = gsap.timeline({ paused: true }); const studio = kit.stage(tl, '#living-studio', { look: 'dark', floor: 'none', back: '#000000', far: 3, y: 1 }); studio.card('#living-page', { size: 1.4, y: 0.6 }); tl.set('#living-page', { backgroundColor: '#fff' }, 0.5); window.__timelines['living'] = tl; })();</script></template>`;
    const alive = await use('scene', { name: 'living', html: living, at: [0.2, 0.8] });
    const [dark, white] = await lightOf();
    check('a page lies on a thing and goes on living there', /Nothing is broken/.test(alive) && white - dark > 50, `light ${dark} and ${white}`);

    // A plan is a film that moves at once, and nobody can forget that it's only a draft.
    const draft = await use('storyboard', { shots: [{ from: 6, to: 8, see: 'Coins pile up', world: 'table', things: ['coins'], technique: 'growing' }, { from: 8, to: 10, see: 'A phone shows the way home', world: 'lab', things: ['phone'], technique: 'on-its-screen' }] });
    check('a storyboard is a film that moves already', /coins, 6 to 8 s: growing/.test(draft) && (await clip('phone'))?.duration === 2, draft.split('\n').find((line) => line.startsWith('- 1 coins')));
    const marked = await use('check');
    check('a draft is not a film', /coins\.html is still a draft/.test(marked) && /phone\.html is still a draft/.test(marked), marked.split('\n')[1]?.slice(0, 120));
    const own = await use('scene', { name: 'phone', changes: [{ find: 'You are there in', with: 'Home in' }], at: [1.9] });
    const touched = readFileSync(path.join(film.path, 'compositions', 'phone.html'), 'utf8');
    check('whoever works on it takes the mark off', /phone\.html is written and plays from 8 to 10/.test(own) && !touched.includes('kit-draft') && touched.includes('Home in'), own.slice(0, 110));
    await use('timeline', { edits: [{ op: 'remove', id: 'coins' }, { op: 'remove', id: 'phone' }] });
    await app.waitFor("document.querySelectorAll('.m-clip').length === 3", 8000);

    // Three shots and more are made one by one, each in a conversation of its own, and then the film comes back.
    const wishes = [['Two clocks run apart', 'clocks', 'out-of-step'], ['A signal runs to the phone', 'signal', 'how-far'], ['Balls of glass meet', 'balls', 'where-they-meet'], ['The same clock again', 'clock', 'out-of-step'], ['Coins pile up', 'coins', 'growing']];
    const before = (await now()).items.length;
    const five = { shots: wishes.map(([see, thing, technique], i) => ({ from: 6 + i, to: 7 + i, see, world: 'lab', things: [thing], technique })) };
    await app.evaluate("document.getElementById('m-say').focus()");
    await app.send('Input.insertText', { text: `storyboard ${JSON.stringify(five)}` });
    await enter();
    const shots = await app.waitFor(`window.rout.motion.open('${id}').then(({ items }) => { const made = items.slice(${before}).filter((item) => item.type === 'step' && item.tool === 'shot'); return made.length >= 5 && made.every(({ state }) => state !== 'running') && made; })`, 420000, 500);
    await app.evaluate(`window.rout.motion.stop('${id}')`);
    await app.waitFor(`window.rout.motion.open('${id}').then(({ director }) => director.state === 'idle')`, 30000);
    const names = shots.map(({ title }) => title.split(': ')[1]);
    const pages = names.map((name) => readFileSync(path.join(film.path, 'compositions', `${name}.html`), 'utf8'));
    check('every shot of a plan is made by itself', shots.length === 5 && shots.every(({ state, images }) => state === 'done' && images?.length === 1) && pages.every((html) => html.includes('made by itself') && !html.includes('kit-draft')), shots.map(({ title, detail }) => `${title}: ${detail}`).join(' | ').slice(0, 160));
    check('what the others wait for is made first', names[0] === 'clocks' && names.indexOf('clock') > 2, names.join(', '));
    await use('timeline', { edits: names.map((name) => ({ op: 'remove', id: name })) });
    await app.waitFor("document.querySelectorAll('.m-clip').length === 3", 8000);
  } else {
    console.log("SKIP  drawing, checking and writing: Motion's tools aren't here (set ROUT_MOTION_TOOLS)");
  }

  // The same techniques for people: looked for in their words, seen playing, put into the film with a click.
  await click('.m-tabs [aria-controls=moves], .m-tabs button:nth-child(3)');
  await app.waitFor("document.querySelectorAll('.m-move').length > 50", 8000);
  await app.evaluate("document.querySelector('.m-moves .m-find input').focus()");
  await app.send('Input.insertText', { text: 'compare before and after' });
  const top = await app.waitFor("document.querySelectorAll('.m-move').length < 20 && document.querySelector('.m-move b')?.textContent", 8000);
  check('Moves finds a technique in plain words', /before|after/i.test(top), top);
  await click('.m-move');
  const plays = await app.waitFor("document.querySelector('.m-move-stage iframe.here') !== null", 8000);
  await click('.m-move-do button:nth-child(2)');
  check('it plays, and goes into the film with a click', plays && (await app.waitFor("document.querySelectorAll('.m-clip').length === 4", 8000)));
  await app.evaluate('document.activeElement?.blur()');
  await press('z', 'KeyZ', 90, CTRL);
  await app.waitFor("document.querySelectorAll('.m-clip').length === 3", 8000);

  // Away and back again: the chat and the film are still there.
  const last = (await now()).items.length;
  await app.evaluate("window.dispatchEvent(new CustomEvent('rout:films'))");
  await app.waitFor("document.querySelector('.m-home .m-card') !== null", 8000);
  await click('.m-home .m-card');
  await app.waitFor("document.querySelectorAll('.m-clip').length === 3", 10000);
  check('the film and its chat are kept', (await now()).items.length === last);

  const errors = app.consoleLines.filter((line) => line.startsWith('[e'));
  check('no errors in the window', errors.length === 0, errors.slice(0, 2).join(' | '));

  // Rout is closed and opened again, and the next message comes before the agent is awake.
  await sleep(900);
  await app.close();
  app = await launch();
  await app.waitFor("document.getElementById('m-say') !== null", 20000);
  const early = await say('inspect: are you awake?');
  check('the film is there after a restart, and an early message waits for the agent', early.includes('are you awake'), early.slice(0, 60));
} catch (error) {
  check('run', false, String(error?.stack ?? error));
  await app.shot('motion-failed.png').catch(() => undefined);
} finally {
  await app.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
  console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
  process.exitCode = results.every(Boolean) ? 0 : 1;
}
