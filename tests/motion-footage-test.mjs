// Speed ramps: when each moment of a clip is shown. And setting colours right without turning them into others.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-footage-test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { setRight } from '../src/main/motion/footage.ts';
import { onlyScene, readTimeline } from '../src/main/motion/markup.ts';
import { retimed } from '../src/main/motion/retime.ts';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}
const at = (curve, time) => {
  const next = curve.findIndex(([source]) => source >= time);
  const [[a, x], [b, y]] = [curve[Math.max(0, next - 1)], curve[next]];
  return a === b ? y : x + ((y - x) * (time - a)) / (b - a);
};
const near = (one, two, by = 0.03) => assert.ok(Math.abs(one - two) < by, `${one} isn't ${two}`);

check('one speed is one speed', () => {
  const curve = retimed([[0, 2]], 6);
  near(curve.at(-1)[1], 3);
  near(at(curve, 2), 1);
});
check('a ramp is slow where it says and fast where it says', () => {
  const curve = retimed([[0, 1], [2, 1], [2.5, 6], [4, 6], [4.5, 0.25], [6, 0.25]], 6);
  near(at(curve, 2), 2);
  near(at(curve, 4) - at(curve, 2.5), 1.5 / 6);
  near(at(curve, 6) - at(curve, 4.5), 1.5 / 0.25, 0.1);
});
check('time never runs backwards', () => {
  const curve = retimed([[0, 4], [1, 0.1], [2, 12]], 3);
  curve.slice(1).forEach(([source, shown], i) => assert.ok(source > curve[i][0] && shown > curve[i][1]));
});
check('a scene alone keeps the head of the film and nothing else of it', () => {
  const page = `<!doctype html><html><head><style>:root { --ink: red }</style><script src="assets/vendor/gsap.min.js"></script></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="12" data-width="1080" data-height="1920">
  <div id="a" data-composition-id="a" data-composition-src="compositions/a.html" data-start="0" data-duration="4"></div>
  <audio id="song" src="assets/song.mp3" data-start="0" data-duration="12"></audio>
</div>
<script>gsap.to('#a', { x: 1 });</script></body></html>`;
  const alone = onlyScene(page, 'compositions/look-b.html', 3);
  const film = readTimeline(alone);
  assert.deepEqual([film.width, film.height, film.duration], [1080, 1920, 3]);
  assert.deepEqual(film.clips.map((clip) => `${clip.id}:${clip.start}:${clip.duration}`), ['look-b:0:3']);
  assert.ok(alone.includes('--ink: red') && alone.includes('gsap.min.js') && !alone.includes("gsap.to('#a'"));
});
/** One colour, after a filter. */
const through = (filter, colour) => [
  ...spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=${colour}:s=16x16:d=0.1`, '-vf', `format=gbrp,${filter},format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-'], { windowsHide: true }).stdout.subarray(0, 3),
];
check('a picture that is nearly all blue stays blue', () => {
  const sea = setRight({ low: [0.1, 0.2, 0.3], mid: [0.2, 0.38, 0.55], high: [0.45, 0.6, 0.72], colour: 0.35, grey: null });
  const [r, g, b] = through(sea, '0x33618C');
  assert.ok(b - g > 30 && g - r > 30, `${r} ${g} ${b}`);
});
check('what is flat gets black and white, and fog may stay fog', () => {
  const flat = setRight({ low: [0.14, 0.14, 0.15], mid: [0.4, 0.4, 0.4], high: [0.74, 0.74, 0.73], colour: 0.2, grey: [0.45, 0.45, 0.45] });
  assert.ok(through(flat, '0x242426')[1] < 26 && through(flat, '0xBDBDBA')[1] > 215);
  const fog = setRight({ low: [0.55, 0.56, 0.58], mid: [0.66, 0.67, 0.69], high: [0.78, 0.79, 0.8], colour: 0.03, grey: [0.66, 0.67, 0.69] });
  assert.ok(through(fog, '0x8C8F94')[1] > 70);
});
check('a cast is taken out where something should be grey, but only half of it', () => {
  const lamp = setRight({ low: [0.03, 0.03, 0.02], mid: [0.5, 0.46, 0.4], high: [0.97, 0.94, 0.86], colour: 0.2, grey: [0.55, 0.5, 0.45] });
  const [r, , b] = through(lamp, '0x8C8073');
  assert.ok(r - b < 20 && r - b > 4, `${r} ${b}`);
});
console.log(`${passed} passed`);
