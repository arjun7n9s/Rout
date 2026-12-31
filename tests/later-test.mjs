// What agents say when a plan is used up, and when Rout goes on.
// Usage: node --import ./tests/ts-hooks.mjs tests/later-test.mjs
import assert from 'node:assert/strict';
import { backAt } from '../src/main/later.ts';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}
const now = new Date(2026, 11, 31, 22, 10).getTime();
const at = (message) => {
  const found = backAt(message, now);
  return found === null ? null : new Date(found);
};
const clock = (date) => `${date.getMonth() + 1}-${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;

check('a time today', () => assert.equal(clock(at('You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 11:35 PM.')), '12-31 23:35'));
check('a time that is over is tomorrow', () => assert.equal(clock(at('5-hour limit reached · resets 3am')), '1-1 3:00'));
check('a date', () => assert.equal(clock(at("You've hit your usage limit. Try again at Jan 5, 2027 9:40 AM.")), '1-5 9:40'));
check('a date without a year, across new year', () => assert.equal(at('Weekly limit reached, resets Jan 4, 10am').getFullYear(), 2027));
check('how long it takes', () => assert.equal(clock(at("You've hit your usage limit. Try again in 2 hours 14 minutes.")), '1-1 0:24'));
check('how long it takes, in short', () => assert.equal(clock(at('You have exhausted your capacity on this model. Your quota will reset after 1h5m30s.')), '12-31 23:15'));
check('24 hours a day', () => assert.equal(clock(at('Usage limit reached. It resets at 23:35.')), '12-31 23:35'));
check('other trouble is not a limit', () => {
  assert.equal(at('The network is gone. Try again in 5 minutes.'), null);
  assert.equal(at('Meet me at 11:35 PM'), null);
});
check('a limit that says nothing about when', () => assert.equal(at("You've reached your usage limit."), null));
console.log(`\n${passed} checks passed`);
