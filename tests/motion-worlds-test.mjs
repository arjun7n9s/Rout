// What a film is made of, in its plan and on the timeline. Usage: node --import ./tests/ts-hooks.mjs tests/motion-worlds-test.mjs
import assert from 'node:assert/strict';
import { aboutShares, aboutWorlds, astray, madeOf, sharesOf } from '../src/main/motion/worlds.ts';

const nth = (shot) => `shot at ${shot.from}`;
const plan = (worlds, seconds = 2) => worlds.map((world, i) => ({ from: i * seconds, to: (i + 1) * seconds, see: 'something', world, ...(world === 'line' || world === 'word' ? {} : { things: ['engine'] }) }));
const says = (shots, more) => aboutWorlds(shots, nth, more).join('\n');

assert.match(says([{ from: 0, to: 2, see: 'a' }, { from: 2, to: 4, see: 'b' }]), /In which world/);
assert.match(says(plan(['line', 'line', 'word', 'line', 'line', 'place', 'line', 'line']), { spoken: true }), /14 of 16 s are drawn/);
assert.equal(says(plan(['line', 'line', 'word', 'line']), { drawn: true }), '');
assert.equal(says(plan(['lab', 'lab', 'place', 'lab', 'lab', 'lab', 'table', 'table', 'line', 'table', 'lab', 'burst', 'lab']), { spoken: true }), '');
assert.match(says(plan(['lab', 'lab', 'lab', 'lab', 'lab', 'lab', 'lab', 'lab', 'lab', 'lab'])), /Leave it once/);
assert.match(says(plan(['lab', 'lab', 'lab', 'lab', 'table', 'lab', 'lab', 'place', 'lab', 'lab'])), /table comes only once/);
assert.match(says(plan(['lab', 'lab', 'lab', 'lab']).map(({ things, ...shot }) => shot)), /What stands in/);
console.log('PASS  a plan that is only drawn, never leaves its world or has nothing in it is sent back');

const studio = '<div id="a" class="kit-shot kit-stage"></div>';
const photo = '<img src="assets/ship.webp">';
const lines = '<svg><path d="M0 0"/></svg><img src="assets/vendor/mark.png"><img src="assets/logo.svg">';
assert.deepEqual([studio, photo, '<div style="background:url(assets/a.jpg)">', lines].map(madeOf), ['studio', 'picture', 'picture', 'drawn']);
const clip = (src, start, duration, kind = 'scene') => ({ src, start, duration, kind, hidden: false });
const pages = new Map([['a', studio], ['b', photo], ['c', lines]]);
const timeline = { duration: 20, clips: [clip('a', 0, 4), clip('b', 4, 4), clip('c', 8, 8), clip('c', 2, 2), clip('x.mp4', 16, 4, 'video'), clip('v.wav', 0, 20, 'audio')] };
const shares = sharesOf(timeline, pages);
assert.deepEqual(Object.values(shares).map(Math.round), [4, 8, 8]);
assert.equal(aboutShares(shares).note, '');
assert.match(aboutShares({ studio: 0, picture: 7, drawn: 38 }, { spoken: true }).note, /38 of 45 s are drawn/);
assert.equal(aboutShares({ studio: 0, picture: 7, drawn: 38 }, { drawn: true }).note, '');
console.log('PASS  the seconds of a film are counted by what one sees in them');

const board = plan(['lab', 'lab', 'line', 'place']);
assert.match(astray('drawn', 0, 4, board), /in the studio with engine, and here it is drawn/);
assert.equal(astray('studio', 0, 4, board), '');
assert.equal(astray('drawn', 4, 2, board), '');
assert.match(astray('drawn', 6, 2, board), /as place/);
console.log('PASS  a scene that is drawn where the plan has a studio is noticed');
