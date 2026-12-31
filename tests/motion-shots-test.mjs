// What can be set on a clip: where its camera goes, its light and colours, how it comes in, and which one lies on top.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-shots-test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyEdit, readTimeline } from '../src/main/motion/markup.ts';
import { paced } from '../src/main/motion/retime.ts';
import { between, filterOf, gradeOf, inside, LOOKS, setInWords, tidyShot } from '../src/shared/shot.ts';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}
const near = (one, two, by = 0.01) => assert.ok(Math.abs(one - two) <= by, `${one} isn't ${two}`);

const page = `<!doctype html>
<html><head><script src="assets/vendor/kit.js"></script></head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="9" data-width="1920" data-height="1080">
  <video id="sea" class="clip" src="assets/sea.mp4" data-start="0" data-duration="3" data-track-index="0" data-media-start="1" data-has-audio="true" data-volume="1"></video>
  <video id="town" class="clip" src="assets/town.mp4" data-start="3" data-duration="3" data-track-index="0" data-media-start="1" muted></video>
  <video id="road" class="clip" src="assets/road.mp4" data-start="6" data-duration="3" data-track-index="0" muted></video>
  <img id="logo" class="clip" src="assets/logo.png" data-start="0" data-duration="9" data-track-index="1">
  <audio id="song" src="assets/song.mp3" data-start="0" data-duration="9" data-track-index="9"></audio>
</div>
<script>window.__timelines = { main: gsap.timeline({ paused: true }) };</script>
</body></html>`;
const lengths = { 'assets/sea.mp4': 5, 'assets/town.mp4': 4, 'assets/road.mp4': 3, 'assets/song.mp3': 60 };
const lengthOf = (src) => lengths[src] ?? null;
const edit = (html, change) => applyEdit(html, change, lengthOf);
const clip = (html, id) => readTimeline(html, lengthOf).clips.find((one) => one.id === id);
const order = (html) => [...html.matchAll(/<(?:video|img)[^>]* id="([\w-]+)"|<(?:video|img) id="([\w-]+)"/g)].map((found) => found[1] ?? found[2]);

check('a camera move and a look are kept on the clip, and the page plays them once', () => {
  let next = edit(page, { op: 'shot', id: 'sea', move: { from: [50, 50, 1], to: [40, 60, 1.3] } });
  next = edit(next, { op: 'shot', id: 'sea', look: { name: 'warm', much: 0.5 } });
  const { shot } = clip(next, 'sea');
  assert.deepEqual([shot.move.to, shot.look], [[40, 60, 1.3], { name: 'warm', much: 0.5 }]);
  assert.equal(shot.grade.r.length, 25);
  assert.equal(next.split('kit.shots()').length, 2);
  assert.equal(clip(next, 'sea').movable, true);
  next = edit(edit(next, { op: 'shot', id: 'sea', look: null }), { op: 'shot', id: 'sea', move: null });
  assert.equal(clip(next, 'sea').shot, undefined);
  assert.equal(next.includes('data-shot'), false);
});
check('the camera never sees beyond the picture', () => {
  assert.deepEqual(inside([10, 95, 2]), [25, 75, 2]);
  assert.deepEqual(inside([0, 0, 0.5]), [50, 50, 1]);
  for (const k of [0, 0.3, 0.7, 1]) {
    const [x, y, zoom] = between([50, 50, 1], [80, 20, 2.5], k);
    assert.ok(x + 50 / zoom <= 100.001 && y - 50 / zoom >= -0.001, `${x} ${y} ${zoom}`);
  }
});
check('it goes straight towards one point while it gets closer', () => {
  // The point that stays where it is on the screen is the same all the way.
  const fixed = (k) => {
    const [[a, , p], [b, , q]] = [between([50, 50, 1], [70, 50, 2], k), between([50, 50, 1], [70, 50, 2], k + 0.05)];
    return (a * p - b * q) / (p - q);
  };
  near(fixed(0.1), fixed(0.8), 0.05);
});
check('a cut in the middle of a move is not seen', () => {
  const next = edit(edit(page, { op: 'shot', id: 'sea', move: { from: [50, 50, 1], to: [50, 50, 1.6], ease: 'none' } }), { op: 'split', id: 'sea', at: 1.2 });
  const [a, b] = [clip(next, 'sea').shot.move, clip(next, 'sea-2').shot.move];
  assert.deepEqual([a.at, a.for, b.at, b.for], [0, 3, -1.2, 3]);
});
check('one clip goes into the next where the cut was', () => {
  const next = edit(page, { op: 'join', id: 'town', how: 'dissolve', seconds: 0.8 });
  const [a, b] = [clip(next, 'sea'), clip(next, 'town')];
  near(a.start + a.duration - b.start, 0.8);
  near((a.start + a.duration + b.start) / 2, 3);
  near(b.start + b.duration, 6);
  near(b.from, 0.6);
  assert.equal(b.shot.join.how, 'dissolve');
  near(a.fadeOut, 0.8);
  const back = edit(next, { op: 'join', id: 'town', how: null });
  const [c, d] = [clip(back, 'sea'), clip(back, 'town')];
  near(c.duration, 3);
  assert.deepEqual([d.start, d.duration, d.from, d.shot], [3, 3, 1, undefined]);
});
check('what one file lacks the other gives', () => {
  // The road has nothing before its first picture, the town only goes on for as long as it is.
  const long = page.replace('data-media-start="1" muted', 'data-media-start="0.4" muted');
  const next = edit(long, { op: 'join', id: 'road', how: 'whip', dir: 'up' });
  const [a, b] = [clip(next, 'town'), clip(next, 'road')];
  near(b.start, 6);
  near(a.start + a.duration, 6.4);
  assert.deepEqual(b.shot.join, { how: 'whip', dir: 'up' });
  assert.throws(() => edit(page, { op: 'join', id: 'road', how: 'whip' }), /anything left beyond the cut/);
  assert.throws(() => edit(page, { op: 'join', id: 'sea', how: 'whip' }), /Nothing ends where/);
});
check('a higher lane lies on top in the picture too', () => {
  assert.deepEqual(order(page), ['sea', 'town', 'road', 'logo']);
  const up = edit(page, { op: 'move', id: 'sea', lane: 2 });
  assert.deepEqual(order(up), ['town', 'road', 'logo', 'sea']);
  assert.deepEqual(order(edit(up, { op: 'move', id: 'sea', lane: 0 })), ['town', 'road', 'sea', 'logo']);
  const more = edit(page, { op: 'add', src: 'assets/rain.mp4', start: 0, duration: 2, lane: 0 });
  assert.ok(order(more).indexOf('rain') < order(more).indexOf('logo'), order(more).join(' '));
});
check('another file takes the place of a clip', () => {
  const next = edit(page, { op: 'swap', id: 'town', src: 'assets/cut/town-slow.mp4', from: 0.5, duration: 4 });
  const { src, from, duration, start } = clip(next, 'town');
  assert.deepEqual([src, from, duration, start], ['assets/cut/town-slow.mp4', 0.5, 4, 3]);
});
check('looks change what they should and leave black black', () => {
  assert.equal(gradeOf({}), null);
  assert.equal(gradeOf({ name: 'warm', much: 0 }), null);
  for (const [name, look] of Object.entries(LOOKS)) {
    const { r, g, b, mix } = gradeOf({ name });
    // In a scale of colours one channel may fall while it gets lighter as a whole. A negative does it the other way round.
    const light = r.map((value, i) => 0.2126 * value + 0.7152 * g[i] + 0.0722 * b[i]);
    for (const curve of name === 'heat' ? [light] : [r, g, b]) {
      const way = name === 'negative' ? [...curve].reverse() : curve;
      way.slice(1).forEach((value, i) => assert.ok(value >= way[i] - 0.004, `${name} turns round`));
      assert.ok(way[0] < 0.12, `${name} has no black`);
    }
    // White stays the white of the look: the mix alone adds no light.
    [0, 1, 2].forEach((row) => near(mix[row * 3] + mix[row * 3 + 1] + mix[row * 3 + 2], 1, 0.001));
    assert.ok(look.name && look.about);
  }
  const warm = gradeOf({ warm: 0.8 });
  assert.ok(warm.r[12] > 0.5 && warm.b[12] < 0.47);
  assert.match(filterOf(warm), /feColorMatrix.*feFuncB/);
});
check('a clip and a scene get the same colours from a look of one scale', () => {
  const kit = readFileSync('resources/motion/starter/assets/vendor/kit.js', 'utf8');
  for (const name of ['ember', 'gold', 'red', 'blue', 'heat', 'negative']) {
    const [, given] = new RegExp(`^    ${name}: \\[(.+)\\],$`, 'm').exec(kit);
    const stops = [...given.matchAll(/\[([\d.]+), '#(\w{6})'\]/g)].map(([, at, tone]) => [Number(at), ...[0, 2, 4].map((i) => parseInt(tone.slice(i, i + 2), 16) / 255)]);
    stops.forEach(([at, ...tone], i) => ['r', 'g', 'b'].forEach((part, c) => {
      const [where, value] = LOOKS[name][part][i];
      near(where, at, 0.001);
      near(value, tone[c], 0.002);
    }));
  }
});
check('what is set can be read', () => {
  const words = setInWords({ move: { from: [50, 50, 1], to: [40, 45, 1.3], at: 2, for: 0.16 }, look: { name: 'warm', much: 0.5, light: 0.1 }, join: { how: 'whip', dir: 'up' } });
  assert.equal(words, 'camera: the whole picture to 1.3× on 40,45 in 0.16 s from 2 s on; look: warm 0.5, light 0.1; comes in with whip up');
});
check('nothing gets into the page that is not meant to be there', () => {
  assert.equal(tidyShot({ move: { from: ['x', 1, 2], to: null }, join: { how: 'explode' }, look: { name: '"><script>' } }), null);
  assert.deepEqual(tidyShot({ move: { from: [50, 50, 99], to: [50, 50, 1], ease: 'steps(3)' } }).move, { from: [50, 50, 8], to: [50, 50, 1] });
});
const seen = { from: 4, to: 6, seconds: 2, whole: 20 };
check('at another speed a clip stays as long as it is, and shows more or less', () => {
  const slow = paced({ points: [[0, 0.5], [1, 0.5]], keep: true }, seen);
  assert.deepEqual([slow.from, slow.to, slow.seconds], [4, 5, 2]);
  const ramp = paced({ points: [[0, 1], [0.3, 1], [0.5, 4], [1, 4]], keep: true }, seen);
  near(ramp.seconds, 2);
  assert.ok(ramp.to - ramp.from > 4 && ramp.to - ramp.from < 6, `${ramp.to - ramp.from}`);
  near(ramp.speed[0][1], 1);
  near(ramp.speed.at(-1)[1], 4);
  ramp.speed.slice(1).forEach(([at], i) => assert.ok(at > ramp.speed[i][0]));
});
check('or it shows the same in more or less time', () => {
  const half = paced({ points: [[0, 0.5], [1, 0.5]], keep: false }, seen);
  assert.deepEqual([half.from, half.to, half.seconds], [4, 6, 4]);
});
check('it takes what was filmed before when there is not enough after, and gets shorter when there is not enough at all', () => {
  const late = paced({ points: [[0, 4], [1, 4]], keep: true }, { ...seen, from: 15, to: 17 });
  assert.deepEqual([late.from, late.to, late.seconds], [12, 20, 2]);
  const short = paced({ points: [[0, 4], [1, 4]], keep: true }, { ...seen, whole: 6 });
  assert.deepEqual([short.from, short.to, short.seconds], [0, 6, 1.5]);
});
console.log(`${passed} passed`);
