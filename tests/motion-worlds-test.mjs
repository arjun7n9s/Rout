// What a film is made of, in its plan and on the timeline. Usage: node --import ./tests/ts-hooks.mjs tests/motion-worlds-test.mjs
import assert from 'node:assert/strict';
import { aboutShares, aboutWorlds, astray, beginnings, madeOf, refused, sharesOf, standsIn } from '../src/main/motion/worlds.ts';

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

const begin = beginnings([{ ...board[2] }, { ...board[0], things: ['jet engine, cut open', 'two balls on a track', 'a 2-euro coin'] }, { ...board[0], world: 'table', things: ['room', '…'] }]);
assert.match(begin, /Shot 2 \(lab\)/);
assert.match(begin, /Shot 3 \(table\)/);
const made = [];
const room = { model: (src) => made.push(src), to: () => 0 };
for (const code of begin.split('\n\n').map((part) => part.split('\n').slice(2).join('\n'))) {
  // eslint-disable-next-line no-new-func
  new Function('kit', 'tl', code)({ stage: () => room }, null);
}
assert.equal(made.length, 5);
assert.ok(made.every((src) => /^assets\/[a-z0-9][\w-]*\.glb$|^assets\/\.glb$/.test(src)), made.join(', '));
console.log('PASS  the first lines of a studio scene are handed out with its own things, and they run');

const long = plan(['lab', 'lab', 'line', 'place', 'line', 'table', 'word', 'line'], 5);
const may = (html, start, seconds, already = 0) => refused(html, { start, seconds }, long, already, 40);
assert.match(may(lines, 0, 5), /Not written.*with engine.*drawn: true/s);
assert.match(may(lines, 5, 5), /Shot 2 \(lab\) begins like this/);
assert.equal(may(studio, 0, 5), '');
assert.equal(may(lines, 10, 5), '');
assert.equal(may(lines, 10, 5, 9), '');
assert.match(may(lines, 10, 5, 10), /15 of 40 s would be drawn/);
assert.equal(may(photo, 10, 5, 30), '');
assert.equal(refused(lines, { start: 0, seconds: 5 }, [], 0, 40), '');
console.log('PASS  a drawing is turned away where a studio was planned, and when too much is drawn already');

// Somebody wanted to get around it: a bar in the studio, and a phone drawn over it.
const ticks = Array.from({ length: 40 }, (_, i) => `<path d="M${i} 0v9"/>`).join('');
const alibi = `<div id="s" class="kit-stage fill"></div><svg id="phone">${ticks}</svg><script>const lab = kit.stage(tl, '#s', {}); lab.shape('box', { wide: 7 }); tl.to('#phone', { x: 9 });</script>`;
assert.deepEqual(standsIn(alibi), { things: 2, drawn: 40 });
assert.equal(madeOf(alibi), 'drawn');
assert.match(may(alibi, 0, 5), /Not written.*hardly anything in it and 40 shapes drawn over/s);
// The same drawing on the screen of a phone is what it's for.
const laid = alibi.replace("lab.shape('box', { wide: 7 });", "lab.device('phone', { size: 1.6, x: 1, screen: '#phone' });");
assert.deepEqual(standsIn(laid), { things: 10, drawn: 0 });
assert.equal(may(laid, 0, 5), '');
assert.equal(madeOf(alibi.replace("lab.shape('box', { wide: 7 });", "lab.model('assets/engine.glb', { size: 2 });")), 'studio');
console.log('PASS  a studio with next to nothing in it is no studio, and a drawing that lies on something is in it');
