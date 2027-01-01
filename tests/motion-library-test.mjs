// What Rout looks for when somebody looks for something, and what it puts first.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-library-test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { inOrder } from '../src/main/motion/judge.ts';
import { soundFits, wordsOf } from '../src/main/motion/library.ts';
import { lookIn, readHouse, stem } from '../src/main/motion/props.ts';

assert.deepEqual(wordsOf('telephone switchboard'), ['telephone', 'switchboard']);
assert.deepEqual(wordsOf('Prelinger archive footage of a woman typing, 1950s'), ['woman', 'typing', '1950s']);
assert.deepEqual(wordsOf('Telephone and Telegraph 1946, telephone operators at 6:51 to 7:33'), ['telephone', 'telegraph', '1946', 'operators']);
assert.equal(wordsOf('one two three four five six seven eight nine').length, 7);
assert.deepEqual(wordsOf('old film'), []);
console.log('PASS  the words that say what is looked for');

assert.deepEqual(['engines', 'batteries', 'glasses', 'boxes', 'glass', 'bus', 'ears', 'Headphones'].map(stem), ['engine', 'battery', 'glass', 'box', 'glass', 'bus', 'ear', 'headphone']);
console.log('PASS  one and many are the same thing');

/** A prop house with a few things in it, packed the way scripts/props.py does it. */
function houseOf(things) {
  const makers = [...new Set(things.map(({ maker }) => maker))];
  const head = JSON.stringify({ made: '2027-01-01', of: 'a test', count: things.length, each: 53, sizes: ['200x200'], makers });
  const words = Buffer.from([head, ...things.map(({ title, tags = '', shows = '', maker }) => [title, tags, shows, makers.indexOf(maker)].join('\t'))].join('\n'));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(words.length);
  const numbers = things.map(({ flags = 0, size = 8, likes = 20 }, i) => Buffer.concat([Buffer.alloc(16, i + 1), Buffer.alloc(16, 0xaa), Buffer.alloc(16, flags & 16 ? 0xbb : 0), Buffer.from([7, flags, size, 120, likes])]));
  return gzipSync(Buffer.concat([length, words, ...numbers]));
}
const folder = mkdtempSync(join(tmpdir(), 'rout-props-'));
const file = join(folder, 'props.gz');
writeFileSync(file, houseOf([
  { title: 'Car Engine', shows: 'V8 engine with chrome covers', maker: 'Ann' },
  { title: 'Classic Muscle Car', shows: 'yellow car with black stripes', maker: 'Ben', flags: 16 | 32 },
  { title: 'Bunny Ears', shows: 'pair of white rabbit ears', maker: 'Ann' },
  { title: 'Ear', shows: 'human ear on a round base', maker: 'Cem', flags: 1 | 2 },
  { title: 'Turbofan Jet Engine', shows: 'jet engine cut open to show its fans', maker: 'Ben', likes: 200 },
  { title: 'Garage', tags: 'car,tools', shows: 'room with shelves', maker: 'Ann', flags: 4 },
]));
const house = await readHouse(file);
assert.equal(lookIn(house, 'car', 3)[0].title, 'Classic Muscle Car');
assert.equal(lookIn(house, 'jet engine', 3)[0].title, 'Turbofan Jet Engine');
assert.equal(lookIn(house, 'human ear', 3)[0].title, 'Ear');
assert.deepEqual(lookIn(house, 'submarine', 3), []);
assert.equal(lookIn(house, 'cars', 9).at(-1).title, 'Garage');
const [ear] = lookIn(house, 'human ear', 1);
assert.deepEqual([ear.maker, ear.free, ear.moves, ear.megabytes, ear.faces], ['Cem', true, true, 1, 1024]);
assert.equal(ear.url, `https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/000-007/${'04'.repeat(16)}.glb`);
assert.equal(ear.thumb, `https://media.sketchfab.com/models/${'04'.repeat(16)}/thumbnails/${'aa'.repeat(16)}/200x200.jpeg`);
assert.match(lookIn(house, 'muscle car', 1)[0].thumb, /\/b{32}\.jpeg$/);
rmSync(folder, { recursive: true, force: true });
console.log('PASS  the prop house finds the thing itself, not what is only named after it');

assert.equal(soundFits('whooshes/whoosh-fast-soft.wav', 'whooshes', 'sfx-kit', ['whoosh', 'fast']) > soundFits('a/whoosh-fast.wav', 'sfx', 'plinkfx', ['whoosh', 'fast']), true);
assert.equal(soundFits('whooshes/whoosh-fast-soft.wav', 'whooshes', 'sfx-kit', ['door']), null);
assert.equal(soundFits('x.wav', 'foley', 'soundkit', []), null);
console.log('PASS  sounds made for videos come before the others');

const finds = ['a', 'b', 'c', 'd', 'e', 'f'];
const sure = (...values) => values.map((value) => value && { sure: value });
assert.deepEqual(inOrder(finds, sure(0.01, 0.9, 0.5, 0.8, 0.002, 0.4), 4).map(({ find }) => find), ['b', 'd', 'c', 'f']);
// The same picture twice is there once, and what nobody could look at comes last.
assert.deepEqual(inOrder(finds.slice(0, 3), [{ sure: 0.9 }, { sure: 0.95, twin: 0 }, null], 3).map(({ find }) => find), ['a', 'c']);
// When nothing shows it, what there is stays, in the order of how near it comes.
assert.deepEqual(inOrder(finds.slice(0, 3), sure(0.001, 0.02, 0.004), 3).map(({ find }) => find), ['b', 'c', 'a']);
// Of two that show it, the one that goes with the rest of the film.
assert.deepEqual(inOrder(['x', 'y'], [{ sure: 0.9, like: 0.1 }, { sure: 0.7, like: 0.8 }], 2).map(({ find }) => find), ['y', 'x']);
console.log('PASS  finds stand in the order of what they show');
