// Parts of files, as players ask for them. Usage: node --import ./tests/ts-hooks.mjs tests/disk-test.mjs
import assert from 'node:assert/strict';
import { partOf } from '../src/main/disk.ts';

assert.equal(partOf(null, 1000), null);
assert.equal(partOf('bytes=-', 1000), null);
assert.deepEqual(partOf('bytes=0-', 1000), [0, 999]);
assert.deepEqual(partOf('bytes=100-199', 1000), [100, 199]);
assert.deepEqual(partOf('bytes=900-5000', 1000), [900, 999]);
assert.deepEqual(partOf('bytes=-200', 1000), [800, 999]);
assert.deepEqual(partOf('bytes=-5000', 1000), [0, 999]);
assert.equal(partOf('bytes=1000-', 1000), 'none');
assert.equal(partOf('bytes=0-', 0), 'none');
console.log('PASS  parts of files');
