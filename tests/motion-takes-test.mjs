// What Rout makes of somebody using a window in front of it: where the hand went, what was done, and what can go.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-takes-test.mjs
import assert from 'node:assert/strict';
import { aboutTake, doneIn, followed, handOf, idleIn, wallOf, without } from '../src/main/motion/takes.ts';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}

const [WIDE, HIGH] = [96, 60];
/** A small frame: one colour, with boxes on it in percent. Blue, green, red. */
function frame(ground, boxes = []) {
  const pixels = new Uint8Array(WIDE * HIGH * 4);
  for (let y = 0; y < HIGH; y++) {
    for (let x = 0; x < WIDE; x++) {
      const over = boxes.findLast(([left, top, wide, high]) => (x / WIDE) * 100 >= left && (x / WIDE) * 100 < left + wide && (y / HIGH) * 100 >= top && (y / HIGH) * 100 < top + high);
      pixels.set([...(over ? over[4] : ground), 255], (y * WIDE + x) * 4);
    }
  }
  return pixels;
}

// A second of moving from left to right in an arc, with a trembling hand, then half a second of rest, then a press.
const tremble = (i) => Math.sin(i * 2.3) * 0.12;
const path = Array.from({ length: 125 }, (_, i) => {
  const t = i / 62.5;
  const way = Math.min(1, t);
  const eased = way * way * (3 - 2 * way);
  return [t, 20 + 50 * eased + tremble(i), 70 - 30 * eased - 6 * Math.sin(eased * Math.PI) + tremble(i + 7), t > 1.5 && t < 1.6];
});
const hand = handOf(path, HIGH / WIDE);
check('a hand is remembered in a few points', () => assert.ok(hand.length > 4 && hand.length < 26, `${hand.length} of ${path.length}`));
check('and still where it was', () => {
  for (const [t, x, y] of path) {
    const later = hand.findIndex(([at]) => at >= t);
    const next = later < 0 ? hand.length - 1 : later;
    const [a, b] = [hand[Math.max(0, next - 1)], hand[Math.max(0, next)]];
    const share = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 0;
    assert.ok(Math.hypot(a[1] + (b[1] - a[1]) * share - x, (a[2] + (b[2] - a[2]) * share - y) * 0.625) < 0.9, `${t}`);
  }
});
check('a press is one point, at its own place and time', () => {
  const presses = hand.filter((point) => point[3]);
  assert.equal(presses.length, 1);
  assert.ok(Math.abs(presses[0][0] - 1.5) < 0.04 && Math.abs(presses[0][1] - 70) < 0.3);
});

const busy = Array.from({ length: 100 }, (_, i) => i < 10 || (i >= 50 && i < 60) || i === 72 || i >= 98);
const cuts = idleIn(busy, 0.1);
check('what nobody would miss is found', () => assert.deepEqual(cuts, [[1.7, 4.6], [8, 9.4]]));
check('and the time after it is counted anew', () => {
  const after = without(cuts);
  assert.deepEqual([0.5, 3, 5, 9.9].map((at) => Math.round(after(at) * 100) / 100), [0.5, 1.7, 2.1, 5.6]);
});

// A button on the left opens a panel on the right. Then somebody types into it, and then everything scrolls.
const light = [246, 244, 240];
const field = (letters) => [62, 30, 1 + letters * 1.4, 5, [40, 30, 30]];
const frames = Array.from({ length: 80 }, (_, i) => {
  const at = i / 10;
  const boxes = [[8, 10, 14, 8, [30, 30, 220]]];
  if (at >= 1.2) {
    boxes.push([60, 20, 32, 60, [255, 255, 255]], [60, 20, 32, 3, [200, 120, 40]]);
  }
  if (at >= 3) {
    boxes.push(field(Math.min(12, Math.round((at - 3) * 10))));
  }
  return at >= 6 && at < 7 ? frame(light, boxes.map(([x, y, w, h, colour]) => [x, y - (at - 6) * 60, w, h, colour]).concat(Array.from({ length: 9 }, (_, n) => [4, ((n * 13 - (at - 6) * 130) % 117 + 117) % 117, 88, 7, [90, 90, 90]]))) : frame(light, boxes);
});
const seen = Array.from({ length: 500 }, (_, i) => [i / 62.5, 15, 14, i / 62.5 >= 1 && i / 62.5 < 1.1]);
const keys = [3, 3.12, 3.24, 3.4, 3.6, 3.75, 3.9, 4.05, 6, 6.1, 6.25, 6.4, 6.6, 6.8];
const done = doneIn(seen, keys, frames, 0.1, WIDE);
check('a click is seen, and what came of it', () => {
  assert.equal(done[0].do, 'click');
  assert.ok(Math.abs(done[0].at - 1) < 0.03);
  assert.equal(done[1].do, 'shows');
  const [x, , w] = done[1].part;
  assert.ok(Math.abs(x - 60) < 3 && Math.abs(w - 32) < 4, `${done[1].part}`);
});
check('typing is known by where letters appear', () => {
  assert.equal(done[2].do, 'type');
  const [x, y, w, h] = done[2].part;
  assert.ok(x > 58 && x < 66 && y > 26 && y < 34 && w < 30 && h < 12, `${done[2].part}`);
});
check('and the wheel by everything going past', () => assert.equal(done[3]?.do, 'scroll', JSON.stringify(done)));
check('nothing else was done', () => assert.equal(done.length, 4));

// Another one, with a clock that ticks and a line that runs in it. A click opens a dialog that dims everything else, and
// somebody types into the dialog.
const dim = (colour) => colour.map((value) => Math.round(value * 0.58));
const alive = Array.from({ length: 70 }, (_, i) => {
  const at = i / 10;
  const open = at >= 1.2 && at < 5;
  const shade = open ? dim : (colour) => colour;
  const boxes = [
    [0, 0, 18, 100, shade([255, 255, 255])],
    [40, 5, 4, 5, shade(i % 2 ? [40, 40, 40] : [230, 230, 230])],
    [22, 40, 10 + at * 9, 2, shade([240, 90, 40])],
    [84, 6, 10, 6, shade([240, 90, 40])],
  ];
  if (open) {
    boxes.push([34, 36, 34, 28, [255, 255, 255]], [37, 46, 28, 8, [235, 235, 235]], [38, 48, Math.max(0, Math.min(14, (at - 2.6) * 12)), 4, [40, 40, 40]]);
  }
  return frame(shade(light), boxes);
});
const taps = (at) => (at >= 1 && at < 1.1) || (at >= 2 && at < 2.1) || (at >= 4.9 && at < 5);
const lively = doneIn(
  Array.from({ length: 437 }, (_, i) => [i / 62.5, i / 62.5 < 1.5 ? 89 : i / 62.5 < 4 ? 50 : 40, i / 62.5 < 1.5 ? 9 : i / 62.5 < 4 ? 50 : 60, taps(i / 62.5)]),
  [2.6, 2.72, 2.84, 3, 3.1, 3.25, 3.4, 3.6],
  alive,
  0.1,
  WIDE,
);
const said = lively.map(({ at, do: deed, part }) => `${at} ${deed} [${part}]`).join(' · ');
check('a dialog is seen, although it dims everything else', () => {
  const [x, y, w, h] = lively[1].part;
  assert.ok(lively[1].do === 'shows' && Math.abs(x - 34) < 3 && Math.abs(y - 36) < 4 && Math.abs(w - 34) < 4 && Math.abs(h - 28) < 6, said);
});
check('a clock that ticks elsewhere is nobody\'s typing', () => {
  const type = lively.find((one) => one.do === 'type');
  assert.ok(type && type.part[0] > 34 && type.part[1] > 42 && type.part[2] < 24 && type.part[3] < 14, said);
});

check('a dark green app gets a lighter green wall', () => {
  const [near, far] = wallOf(frame([36, 52, 8], [[10, 10, 40, 40, [90, 120, 20]]]));
  assert.match(near, /^hsl\(1[4-6]\d 34% 40%\)$/);
  assert.match(far, /17%\)$/);
});
check('a white one a coloured wall that is darker than it is', () => assert.match(wallOf(frame([250, 250, 250], [[0, 0, 100, 12, [220, 90, 30]]]))[0], /^hsl\(2\d\d 48% 80%\)$/));

const take = { rel: 'assets/pier.mp4', of: 'Pier', width: 1920, height: 1200, seconds: 8, done, hand, wall: ['hsl(150 34% 40%)', 'hsl(174 34% 17%)'] };
check('its scene has the recording, a camera that follows and a pointer', () => {
  const html = followed(take, 'pier', { width: 1920, height: 1080 });
  assert.match(html, /<video id="pier-take" src="assets\/pier\.mp4" muted/);
  assert.match(html, /kit\.tour\(tl, cam, '#pier-take', \[\[1\.01, 'click', \[/);
  assert.match(html, /mouse\.trace\('#pier-take', \[\[0, 2\d/);
});
check('without a pointer of its own, none is drawn twice', () => assert.doesNotMatch(followed({ ...take, hand: [] }, 'pier', { width: 1920, height: 1080 }), /cursor/));
check('the agent is told how to go on', () => assert.match(aboutTake(take), /scene with from: "assets\/pier\.mp4"/));
console.log(`\n${passed} checks passed`);
