// What Rout looks for when somebody looks for something. Usage: node --import ./tests/ts-hooks.mjs tests/motion-library-test.mjs
import assert from 'node:assert/strict';
import { wordsOf } from '../src/main/motion/library.ts';

assert.deepEqual(wordsOf('telephone switchboard'), ['telephone', 'switchboard']);
assert.deepEqual(wordsOf('Prelinger archive footage of a woman typing, 1950s'), ['woman', 'typing', '1950s']);
assert.deepEqual(wordsOf('Telephone and Telegraph 1946, telephone operators at 6:51 to 7:33'), ['telephone', 'telegraph', '1946', 'operators']);
assert.equal(wordsOf('one two three four five six seven eight nine').length, 7);
assert.deepEqual(wordsOf('old film'), []);
console.log('PASS  the words that say what is looked for');
