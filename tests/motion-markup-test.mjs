// Reading and editing a film's timeline in its HTML. Usage: node tests/motion-markup-test.mjs
import assert from 'node:assert/strict';
import { applyEdit, parse, readTimeline, setText, wordsIn } from '../src/main/motion/markup.ts';

const page = `<!doctype html>
<html><head><style>.a > b { color: red }</style></head>
<body>
<!-- <div id="ghost" data-start="0"></div> -->
<div id="root" data-composition-id="main" data-start="0" data-duration="10" data-width="1920" data-height="1080">
  <div id="intro" data-composition-id="intro" data-composition-src="compositions/intro.html" data-start="0" data-duration="4" data-track-index="0"></div>
  <div id="map" data-composition-id="map" data-composition-src="compositions/map.html"
       data-start="intro + 0.5" data-duration="5.5" data-track-index="0"></div>
  <video id="clip-a" class="clip" src='assets/a.mp4' data-start="1" data-duration="3" data-track-index="2" muted playsinline></video>
  <div class="clip" id="title" data-start="0" data-duration="2" data-track-index="1"><h1>Say &amp; do</h1><i data-start="1">x</i></div>
  <audio id="song" src="assets/song.mp3" data-start="0" data-track-index="9" data-volume="0.4"></audio>
</div>
<script>if (1 < 2) { gsap.to('#title', { x: 1 }); }</script>
</body></html>`;
const lengthOf = (src) => (src.endsWith('song.mp3') ? 10 : null);
const film = (html) => readTimeline(html, lengthOf);
const clip = (html, id) => film(html).clips.find((item) => item.id === id);

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}

check('reads clips, lanes and lengths', () => {
  const { clips, width, height, duration } = film(page);
  assert.deepEqual([width, height, duration], [1920, 1080, 10]);
  assert.deepEqual(clips.map((item) => `${item.id}:${item.kind}:${item.start}:${item.duration}:${item.lane}`), [
    'intro:scene:0:4:0', 'map:scene:4.5:5.5:0', 'clip-a:video:1:3:2', 'title:graphic:0:2:1', 'song:audio:0:10:9',
  ]);
  assert.equal(clip(page, 'song').volume, 0.4);
  assert.equal(clip(page, 'clip-a').volume, 0);
  assert.deepEqual(clips.map((item) => item.movable), [true, true, true, false, true]);
});
check('a move changes one attribute and nothing else', () => {
  const next = applyEdit(page, { op: 'move', id: 'clip-a', start: 2.25 }, lengthOf);
  assert.equal(next, page.replace(`src='assets/a.mp4' data-start="1"`, `src='assets/a.mp4' data-start="2.25"`));
});
check('what starts after a clip follows it', () => {
  assert.equal(clip(applyEdit(page, { op: 'trim', id: 'intro', duration: 3 }, lengthOf), 'map').start, 3.5);
});
check('trimming the start keeps the picture where it was', () => {
  const next = applyEdit(page, { op: 'trim', id: 'clip-a', start: 1.5 }, lengthOf);
  const { start, duration, from } = clip(next, 'clip-a');
  assert.deepEqual([start, duration, from], [1.5, 2.5, 0.5]);
  assert.throws(() => applyEdit(page, { op: 'trim', id: 'clip-a', start: 0.5 }, lengthOf), /nothing before/);
});
check('splits footage, not scenes', () => {
  const next = applyEdit(page, { op: 'split', id: 'clip-a', at: 2 }, lengthOf);
  const [a, b] = [clip(next, 'clip-a'), clip(next, 'clip-a-2')];
  assert.deepEqual([a.duration, b.start, b.duration, b.from], [1, 2, 2, 1]);
  assert.throws(() => applyEdit(page, { op: 'split', id: 'intro', at: 2 }, lengthOf), /one animation/);
});
check('the film grows and shrinks with what is in it', () => {
  assert.equal(film(applyEdit(page, { op: 'move', id: 'map', start: 6 }, lengthOf)).duration, 11.5);
  const short = applyEdit(applyEdit(page, { op: 'remove', id: 'song' }, lengthOf), { op: 'remove', id: 'map' }, lengthOf);
  assert.equal(film(short).duration, 4);
  assert.equal(short.includes('id="map"'), false);
});
check('adds media on a free lane with a name of its own', () => {
  let next = applyEdit(page, { op: 'add', src: 'assets/Song.mp3', start: 2, duration: 3 }, lengthOf);
  assert.deepEqual([clip(next, 'song-2').lane, clip(next, 'song-2').kind], [10, 'audio']);
  next = applyEdit(next, { op: 'add', src: 'assets/moon photo.png', start: 1 }, lengthOf);
  assert.deepEqual([clip(next, 'moon-photo').duration, clip(next, 'moon-photo').lane], [3, 3]);
  next = applyEdit(next, { op: 'add', src: 'compositions/end.html', start: 10, duration: 2 }, lengthOf);
  assert.deepEqual([clip(next, 'end').kind, clip(next, 'end').lane, film(next).duration], ['scene', 0, 12]);
  assert.throws(() => applyEdit(next, { op: 'add', src: 'compositions/end.html', start: 0 }, lengthOf), /already/);
});
check('sets volume, speed, name and fades', () => {
  const next = applyEdit(page, { op: 'set', id: 'clip-a', volume: 0.5, rate: 2, name: 'A "big" one', fadeIn: 0.2 }, lengthOf);
  const item = clip(next, 'clip-a');
  assert.deepEqual([item.volume, item.rate, item.duration, item.name], [0.5, 2, 1.5, 'A "big" one']);
  assert.equal(/clip-a[^>]*\bmuted\b/.test(next), false);
  assert.equal(clip(applyEdit(next, { op: 'set', id: 'clip-a', hidden: true }), 'clip-a').hidden, true);
});
check('refuses to move what the script animates', () => {
  assert.throws(() => applyEdit(page, { op: 'move', id: 'title', start: 1 }, lengthOf), /own script/);
});
check('finds words and changes text', () => {
  assert.equal(wordsIn(page), 'Say & do x');
  assert.match(setText('<h1 id="a">Old</h1>', 'a', 'New & <b>'), /New &amp; &lt;b>/);
  assert.equal(setText('<h1 id="a">Old <b>x</b></h1>', 'a', 'New'), null);
});
check('survives broken markup', () => {
  for (const html of ['', '<', '<div', '<div a=', '<div a="x', '</p>', '<p><b></p>', '<script>', '<!-- x']) {
    parse(html);
    readTimeline(html);
  }
});
console.log(`${passed} passed`);
