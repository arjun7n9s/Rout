// What the catalogue of film sounds finds.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { afterSlate, bare, readReels, reelsFor, takesOn } from '../src/main/motion/reels.ts';

const pass = (name) => console.log(`PASS  ${name}`);
const all = readReels(await readFile(new URL('../resources/motion/reels.txt', import.meta.url), 'utf8'));
assert.ok(all.length > 3500);
pass(`${all.length} recordings are in the catalogue`);

assert.deepEqual(['crying', 'cries', 'rolling', 'rolls', 'running', 'ticking', 'bed', 'glass'].map(bare), ['cry', 'cry', 'roll', 'roll', 'run', 'tick', 'bed', 'glass']);
pass('words are the same however they end');

const first = (what) => reelsFor(all, what)[0]?.title ?? '';
assert.match(first('baby crying'), /baby cries/i);
assert.match(first('clock ticking'), /clock|tim(er|ing)/i);
assert.match(first('airplane interior'), /plane|aircraft|interior|jet/i);
assert.ok(reelsFor(all, 'glass breaking').length > 2);
assert.ok(reelsFor(all, 'heartbeat').length > 2);
assert.deepEqual(reelsFor(all, 'zebra on a unicycle'), []);
pass('a thing is found by what people call it');

assert.ok(all.every(({ title }) => title && !/_CS_USC|^[GR]\d\d-/.test(title)));
pass('names are for people');

// Three knocks on a tape, one of them softer, and something that hums all the time.
const rate = 4000;
const tape = Float32Array.from({ length: rate * 6 }, (_, i) => {
  const t = i / rate;
  const knock = [0.5, 2, 4].find((at) => t >= at && t < at + 0.2);
  return 0.001 * Math.sin(t * 900) + (knock === undefined ? 0 : (knock === 2 ? 0.3 : 0.8) * Math.sin(t * 2400) * Math.exp(-(t - knock) * 12));
});
const knocks = takesOn(tape, rate);
assert.deepEqual(knocks.map(({ from }) => Math.round(from * 10) / 10), [0.5, 2, 4]);
assert.ok(knocks.every(({ from, to }) => to - from > 0.15 && to - from < 0.6));
assert.equal(takesOn(tape.map((_, i) => 0.4 * Math.sin(i / 7)), rate).length, 1);
pass('the takes on a tape are heard one by one, and a hum is one');

// Somebody says what is on the tape, then there is a breath, then it hums for eight seconds.
const spoken = Float32Array.from({ length: rate * 10 }, (_, i) => {
  const t = i / rate;
  return t > 0.4 && t < 1.5 ? 0.5 * Math.sin(t * 1700) * (0.6 + 0.4 * Math.sin(t * 30)) : t > 1.7 ? 0.05 * Math.sin(t * 700) : 0.0004 * Math.sin(t * 3000);
});
const slate = afterSlate(spoken, rate);
assert.ok(slate > 1.49 && slate < 1.72, `${slate}`);
const [hum, ...others] = takesOn(spoken.slice(Math.round(slate * rate)), rate);
assert.ok(!others.length && hum.to - hum.from > 8.2);
pass('the announcer is left out, and what hums is there from its first moment to its last');
