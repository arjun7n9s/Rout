// Whether a film's light changes at all, from numbers taken off real ones.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-values-test.mjs
import assert from 'node:assert/strict';
import { apartIn } from '../src/main/motion/values.ts';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}

const dark = Array.from({ length: 12 }, (_, i) => [15 + (i % 4), 4 + (i % 2), -1]);
check('a film that is equally dark all the way stays close together', () => assert.ok(apartIn(dark) < 6));
check('one that goes from a grey desk to a dark room does not', () => assert.ok(apartIn([...dark.slice(0, 6), ...Array.from({ length: 6 }, () => [68, -1, -4])]) > 40));
check('one bright frame is a flash, not a turn', () => assert.ok(apartIn([...dark, ...dark, [95, 0, 0]]) < 18));
check('a change of colour alone counts too', () => assert.ok(apartIn([...dark.slice(0, 6), ...dark.slice(0, 6).map(([light]) => [light, 40, 28])]) > 30));
console.log(`\n${passed} checks passed`);
