// Where one looks to see a whole film, and how the film engine gets to it. Usage: node --import ./tests/ts-hooks.mjs tests/motion-glance-test.mjs
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { doorTo } from '../src/main/motion/engine.ts';
import { momentsIn } from '../src/main/motion/glance.ts';

const clip = (id, start, duration, more = {}) => ({ id, kind: 'scene', start, duration, lane: 1, hidden: false, ...more });
const { shots, cuts } = momentsIn({
  duration: 10,
  clips: [clip('music', 0, 10, { kind: 'audio' }), clip('sea', 0, 4), clip('moon', 4, 6, { lane: 2 }), clip('logo', 5, 1, { kind: 'image', lane: 3 }), clip('old', 2, 2, { hidden: true })],
});
assert.deepEqual(shots.map(({ time, label }) => `${label} @${Math.round(time * 100) / 100}`), ['sea 0.3 s @0.3', 'its middle, 2 s @2', 'moon 4.3 s @4.3', 'its middle, 7 s @7']);
assert.deepEqual(cuts.map((row) => row.map(({ time }) => Math.round(time * 100) / 100)), [[3.8, 3.95, 4.03, 4.12, 4.3]]);
console.log('PASS  every shot is seen twice, every cut from both sides, and nothing that is hidden or only lies on top');

const quick = momentsIn({ duration: 3, clips: [clip('a', 0, 1), clip('b', 1, 0.15), clip('c', 1.15, 1.85)] });
assert.equal(quick.cuts.length, 1);
assert.ok(momentsIn({ duration: 2, clips: [clip('a', 0, 2)] }).shots.every(({ time }) => time < 2));
assert.deepEqual(momentsIn(null), { shots: [], cuts: [] });
console.log('PASS  a burst of cuts is one, and an empty film has nothing to see');

const odd = mkdtempSync(join(tmpdir(), 'rout-door-'));
const film = join(odd, 'my [best] {film}');
mkdirSync(film);
writeFileSync(join(film, 'index.html'), 'here');
assert.equal(await doorTo(odd), odd);
const door = await doorTo(film);
assert.doesNotMatch(door, /[[\]{}]/);
assert.equal(readFileSync(join(door, 'index.html'), 'utf8'), 'here');
assert.equal(await doorTo(film), door);
unlinkSync(door);
rmSync(odd, { recursive: true, force: true });
console.log('PASS  a film in a folder with brackets in its name is reached all the same');
