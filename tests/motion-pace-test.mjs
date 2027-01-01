// Cuts in lively footage, and a film held to its style. Usage: node --import ./tests/ts-hooks.mjs tests/motion-pace-test.mjs
import assert from 'node:assert/strict';
import { FPS, HEIGHT, scenes, WIDTH } from '../src/main/motion/scenes.ts';
import { judge } from '../src/main/motion/study.ts';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}

/** Small frames: a light arm that swings through a dark room, and another room from the cut on. */
function swinging(seconds, cut) {
  const frames = new Uint8Array(seconds * FPS * WIDTH * HEIGHT * 3);
  for (let n = 0; n < seconds * FPS; n++) {
    const time = n / FPS;
    const arm = WIDTH * (0.5 + 0.45 * Math.sin(time * 3));
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const room = time < cut ? (y % 9 < 3 ? 70 : 8) : x < WIDTH / 2 ? 110 : 12;
        const value = Math.abs(x - arm) < 4 && y > 8 ? 225 : room;
        frames.fill(value, (n * WIDTH * HEIGHT + y * WIDTH + x) * 3, (n * WIDTH * HEIGHT + y * WIDTH + x + 1) * 3);
      }
    }
  }
  return frames;
}

check('a cut in footage full of movement is a cut', () => {
  const cuts = scenes(swinging(6, 3), 6).slice(1).filter(({ by }) => by === 'cut');
  assert.deepEqual(cuts.map(({ start }) => start), [3]);
});
check('movement alone is none', () => {
  assert.equal(scenes(swinging(6, 99), 6).slice(1).filter(({ by }) => by === 'cut').length, 0);
});

const pace = (more) => ({ seconds: 25, things: 13, middle: 1.8, longest: 5, stillShare: 0, emptyShare: 0, still: [], empty: [], cuts: [], ...more });
const style = { title: 'Archive and serif', style: { cut: [0.5, 1] } };
const slow = { title: 'Shown, never explained', style: { cut: [1.5, 4.5] } };
check('a film is as fast as its style, not as fast as any film', () => {
  assert.match(judge(pace({ cuts: [{ at: 3, seconds: 1 }, { at: 6, seconds: 1 }, { at: 9, seconds: 1 }, { at: 12, seconds: 1 }, { at: 15, seconds: 1 }, { at: 18, seconds: 1 }, { at: 21, seconds: 1 }] }), null, style).notes.join(), /every 1.8 s; Archive and serif does it every 0.5 to 1 s/);
  assert.equal(judge(pace({ middle: 4, things: 6 }), null, slow).notes.length, 0);
  assert.match(judge(pace({ middle: 4, things: 6 }), null).notes.join(), /every 4 s/);
});
check('a style that lives on cuts has none for sixteen seconds', () => {
  const notes = judge(pace({ middle: 0.9, cuts: [{ at: 1, seconds: 1 }, { at: 2, seconds: 1 }, { at: 3, seconds: 1 }, { at: 6.5, seconds: 16 }, { at: 22.5, seconds: 2.5 }] }), null, style).notes;
  assert.equal(notes.length, 1);
  assert.match(notes[0], /single cut at 6.5–22.5 s/);
});
console.log(`${passed} passed`);
