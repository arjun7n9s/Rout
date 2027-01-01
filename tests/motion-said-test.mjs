// What is said and when, and whether the picture goes along. Usage: node --import ./tests/ts-hooks.mjs tests/motion-said-test.mjs
import assert from 'node:assert/strict';
import { settled } from '../src/main/motion/breath.ts';
import { arrivals, findSaid, fitting, newness, phrasesOf, saidScript, SMALL, spanOf, spokenIn, spreadOver } from '../src/main/motion/said.ts';

const clip = (more) => ({ id: 'voice', kind: 'audio', src: 'assets/voice.wav', start: 2, duration: 4, from: 0, rate: 1, hidden: false, ...more });
const words = [['The', 0.1, 0.2], ['armored', 0.3, 0.7], ['doors,', 0.75, 1.1], ['and', 2, 2.1], ['the', 2.2, 2.3], ['towers.', 2.4, 2.9], ['Gone.', 5, 5.3]];
const timeline = { width: 1, height: 1, duration: 9, clips: [clip({}), clip({ id: 'doors', kind: 'scene', src: 'compositions/armored-doors.html', start: 2.2, duration: 1.5 })] };
const spoken = spokenIn(timeline, () => words);
assert.deepEqual(spoken[1], ['armored', 2.3, 2.7]);
assert.equal(spoken.length, 6);
assert.deepEqual(spokenIn({ ...timeline, clips: [clip({ from: 2, rate: 2 })] }, () => words).map(([text, at]) => [text, at]), [['and', 2], ['the', 2.1], ['towers.', 2.2], ['Gone.', 3.5]]);
console.log('PASS  words are where the voice lies, wherever it starts and however fast it runs');

assert.deepEqual(findSaid(spoken, 'armored doors').map(({ start, end }) => [start, end]), [[2.3, 3.1]]);
assert.deepEqual(findSaid(spoken, 'Armored-doors and').length, 1);
assert.deepEqual(findSaid(spoken, 'wooden doors'), []);
const script = saidScript(spoken, timeline);
const window = {};
new Function('window', script)(window);
assert.deepEqual(window.__said.scenes, { doors: [2.2, 1.5], 'armored-doors': [2.2, 1.5] });
console.log('PASS  a phrase is found however it is written, and scenes know when they start');

// A scene begins a little before its words and lasts until what comes after them.
assert.deepEqual(spanOf(words, 'armored doors'), { start: 0, end: 1.88 });
assert.deepEqual(spanOf(words, 'and the … Gone.'), { start: 1.88, end: 5.9 });
assert.deepEqual(spanOf(words, 'the armored doors, painted green, and the towers'), { start: 0, end: 4.88 });
assert.equal(spanOf(words, 'wooden doors'), null);
// A voice that waits half a second at the start: the picture doesn't.
const later = words.map(([text, a, b]) => [text, a + 0.5, b + 0.5]);
assert.equal(spanOf(later, 'armored doors').start, 0);
assert.ok(spanOf(later, 'and the … Gone.').start > 2);
console.log('PASS  a scene is as long as its words, and the first one is there from the first frame');

assert.deepEqual(phrasesOf(words).map(({ text }) => text), ['The armored doors,', 'and the towers.', 'Gone.']);
assert.deepEqual(phrasesOf([['Oh,', 0, 0.2], ['that', 0.3, 0.4], ['one.', 0.5, 0.8]]).map(({ text }) => text), ['Oh, that one.']);
const spread = spreadOver([{ text: 'A very long sentence, here.', start: 1, end: 3 }]);
assert.equal(spread.length, 5);
assert.ok(spread[0][1] === 1 && spread.at(-1)[2] <= 3 && spread.every(([, a, b], i) => b > a && (i === 0 || a >= spread[i - 1][1])));
console.log('PASS  what is said comes in phrases, and words without times get some');

// Three breaths: where they are is in the sound, and what was heard is up to half a second off.
const breaths = [[20, 110], [160, 200], [260, 330]];
const level = Array.from({ length: 400 }, (_, i) => (breaths.some(([a, b]) => i >= a && i < b) ? 0.1 + 0.03 * Math.sin(i) : 0.0005));
const heard = [['Two', 0, 0.3], ['people', 0.3, 0.7], ['met.', 0.7, 1.5], ['Copy.', 1.9, 2.3], ['Then', 2.3, 2.9], ['paste.', 2.9, 3.6]].map(([text, start, end]) => ({ text, start, end }));
const now = settled(heard, level);
assert.deepEqual([now[0].start, now[3].start, now[4].start], [0.2, 1.6, 2.6], JSON.stringify(now));
assert.ok(now.every(({ start, end }, i) => end > start && (i === 0 || start >= now[i - 1].start)));
// Music under it: it never gets quiet, and what was heard stands.
assert.deepEqual(settled(heard, Array.from({ length: 3000 }, (_, i) => 0.1 + 0.02 * Math.sin(i / 5))), heard);
console.log('PASS  words start where the voice starts after a breath');

// Grey, then something appears at one second, then the camera slides, then a cut at three.
const size = SMALL.wide * SMALL.high * 3;
const frames = new Uint8Array(size * 48);
for (let n = 0; n < 48; n++) {
  for (let y = 0; y < SMALL.high; y++) {
    for (let x = 0; x < SMALL.wide; x++) {
      const slide = n >= 20 && n < 36 ? n - 20 : 0;
      const stripes = 110 + 60 * Math.sin((x + slide) * 0.35) + 20 * Math.sin(y * 0.3);
      const box = n >= 12 && x - 40 > -slide && x - 70 < -slide && y > 20 && y < 50;
      const value = n >= 36 ? 30 + ((x * 7 + y * 13) % 90) : box ? 250 : stripes;
      frames.fill(value, n * size + (y * SMALL.wide + x) * 3, n * size + (y * SMALL.wide + x) * 3 + 3);
    }
  }
}
const times = arrivals(newness(frames));
assert.ok(times.some((time) => Math.abs(time - 1) < 0.3), `something came at one second: ${times}`);
assert.ok(times.some((time) => Math.abs(time - 3) < 0.3), `and a cut at three: ${times}`);
assert.ok(!times.some((time) => time > 1.9 && time < 2.8), `a camera that slides brings nothing: ${times}`);
console.log('PASS  something new is seen arriving, a camera that moves is not');

const near = [[0.3, 0.1, 0.1], [0.1, 0.3, 0.1], [0.1, 0.25, 0.1]];
const { fits, mean } = fitting(near);
assert.ok(fits[0] > 0.5 && fits[1] > 0.5 && fits[2] < 0.5 && mean > 0);
// A phrase every picture is near to proves nothing.
assert.ok(Math.abs(fitting([[0.5, 0.1, 0.1], [0.5, 0.1, 0.1], [0.5, 0.1, 0.1]]).mean) < 0.01);
console.log('PASS  pictures that show what is said stand out from those that do not');
