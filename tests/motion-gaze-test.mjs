// Where people look: what Rout makes of the model's answer. Usage: node --import ./tests/ts-hooks.mjs tests/motion-gaze-test.mjs
import assert from 'node:assert/strict';
import { aboutGaze, aboutJumps, jumpsBetween, named, placeOf, trouble } from '../src/main/motion/gaze.ts';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}
const spot = (x, y, share) => ({ x, y, share, power: share });
const gaze = (...spots) => ({ spots, map: { across: 32, down: 18, cells: [] } });
const tall = (...spots) => ({ spots, map: { across: 32, down: 57, cells: [] } });
const read = { time: 1, size: [1920, 1080], lines: [{ text: 'you already', size: 46, words: 2, phone: true, box: [350, 470, 250, 50] }, { text: 'know', size: 200, words: 1, phone: true, box: [230, 520, 500, 170] }] };

check('a place has a name', () => {
  assert.equal(placeOf({ x: 12, y: 20 }), 'top left (12, 20)');
  assert.equal(placeOf({ x: 51, y: 48 }), 'middle (51, 48)');
  assert.equal(placeOf({ x: 80, y: 50 }), 'right (80, 50)');
});
check('and is called by the words that stand there', () => {
  assert.equal(named(spot(22, 42, 0.4), read), '“you already”');
  assert.equal(named(spot(24, 55, 0.4), read), '“know”');
  assert.equal(named(spot(55, 26, 0.4), read), 'top (55, 26)');
  assert.equal(named(spot(22, 42, 0.4)), 'left (22, 42)');
});
check('two things that shout are noticed, a clear one is not', () => {
  assert.equal(trouble(gaze(spot(20, 40, 0.34), spot(75, 45, 0.31))), 'torn');
  assert.equal(trouble(gaze(spot(20, 40, 0.34), spot(38, 45, 0.31))), null);
  assert.equal(trouble(gaze(spot(20, 40, 0.6), spot(75, 45, 0.2))), null);
  assert.equal(trouble(gaze(spot(50, 50, 0.12), spot(20, 20, 0.1))), 'lost');
  // Side by side is near in a tall frame, top and bottom is far.
  assert.equal(trouble(tall(spot(25, 40, 0.34), spot(75, 40, 0.31))), null);
  assert.equal(trouble(tall(spot(50, 20, 0.34), spot(50, 75, 0.31))), 'torn');
});
check('the director hears where eyes go, and what to do when they are torn', () => {
  const said = aboutGaze([{ time: 1, ...gaze(spot(22, 42, 0.36), spot(80, 26, 0.33)) }], [read]);
  assert.match(said, /- 1 s: “you already” 36%, top right \(80, 26\) 33%/);
  assert.match(said, /Torn at 1 s: “you already” and top right/);
  // Both ends of one long line are one look.
  const line = { time: 2, size: [1920, 1080], lines: [{ text: 'nobody had ever seen it', size: 80, words: 5, phone: true, box: [200, 480, 1500, 90] }] };
  assert.match(aboutGaze([{ time: 2, ...gaze(spot(20, 48, 0.4), spot(70, 48, 0.38)) }], [line]), /- 2 s: “nobody had ever seen it” 78%$/);
  assert.equal(aboutGaze([]), '');
});
check('a cut that sends the eye across the frame is only a fault when the shot is short', () => {
  const cuts = [{ at: 1, seconds: 0.4 }, { at: 1.4, seconds: 3 }, { at: 4.4, seconds: 0.5 }];
  const before = [gaze(spot(20, 50, 0.6)), gaze(spot(20, 50, 0.6)), gaze(spot(50, 50, 0.6))];
  const after = [gaze(spot(80, 50, 0.6)), gaze(spot(80, 50, 0.6)), gaze(spot(52, 48, 0.6))];
  const jumps = jumpsBetween(cuts, before, after);
  assert.deepEqual(jumps.map(({ far }) => far), [0.6, 0.6, 0.02]);
  const said = aboutJumps(jumps);
  assert.match(said, /- 1 s: from the left \(20, 50\) to the right \(80, 50\), 60%, and the shot is over after 0.4 s/);
  assert.doesNotMatch(said, /- 1.4 s/);
  assert.equal(aboutJumps([]), '');
});
check('the second look counts when it is nearly as strong and nearer', () => {
  const [jump] = jumpsBetween([{ at: 1, seconds: 0.5 }], [gaze(spot(20, 50, 0.6))], [gaze(spot(80, 50, 0.4), spot(24, 50, 0.35))]);
  assert.equal(jump.far, 0.04);
});
console.log(`${passed} passed`);
