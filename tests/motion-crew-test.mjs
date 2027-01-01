// The shots of a plan, handed out one by one. Usage: node --import ./tests/ts-hooks.mjs tests/motion-crew-test.mjs
import assert from 'node:assert/strict';
import { againstDraft, backInHand, nextOf, orderInWords, planFor, poorer, stirred, takenFrom } from '../src/main/motion/crew.ts';
import { aboutHanding } from '../src/main/motion/draft.ts';
import { opinionInWords, planInWords, readOpinion } from '../src/main/motion/second.ts';

const plan = [
  { from: 0, to: 2, see: 'A phone lies on a table, a blue dot blinks', world: 'table', things: ['phone with a map', 'keys'], words: 'Your phone knows' },
  { from: 2, to: 4, see: 'A satellite turns to us', world: 'lab', things: ['GPS satellites'] },
  { from: 4, to: 6, see: 'It shouts', world: 'lab', things: ['small satellite', 'two big rings'], peak: true },
  { from: 6, to: 8, see: 'The phone hears it', world: 'lab', things: ['phone', 'satellite'] },
  { from: 8, to: 10, see: 'A street', world: 'place', things: ['street'] },
  { from: 10, to: 12, see: 'A harbour', world: 'place', things: ['two small boats'] },
];
const takes = takenFrom(plan, [1, 2, 3, 4, 5, 6]);
assert.deepEqual([...takes.values()], [[], [], [2], [2, 1], [], []]);
console.log('PASS  a shot takes over what was seen before: the same thing, the same room, but not just any place outside');

const tasks = plan.map(({ from, to }, i) => ({ shot: i + 1, name: `shot-${i + 1}`, from, to, state: 'open' }));
const peaks = new Set([3]);
const order = [];
const busy = new Set();
for (let next = nextOf(tasks, takes, busy, peaks); next; next = nextOf(tasks, takes, busy, peaks)) {
  order.push(next.shot);
  busy.add(next.shot);
}
assert.deepEqual(order, [2, 1, 5, 6]);
tasks[1].state = 'made';
assert.equal(nextOf(tasks, takes, busy, peaks).shot, 3);
busy.add(3);
assert.equal(nextOf(tasks, takes, busy, peaks), undefined);
tasks[0].state = 'left';
assert.equal(nextOf(tasks, takes, busy, peaks).shot, 4);
console.log('PASS  what others wait for is made first, and nobody begins before what they need is there');

const words = planFor(tasks[2], tasks, plan);
assert.match(words, /^- 1 shot-1, 0–2 s \(table\): A phone lies on a table, a blue dot blinks “Your phone knows”$/m);
assert.match(words, /^→ 3 shot-3, 4–6 s \(lab\): yours$/m);
const asked = orderInWords({ task: tasks[2], count: 6, shot: plan[2], said: [['It', -0.1, 0.1], ['shouts', 0.42, 0.8]], plan: words, technique: '# radio', html: '<template>x</template>', code: [], neighbours: [true, false] });
assert.match(asked, /^Make shot 3 of 6: the scene shot-3, 4 to 6 s of the film, 2 s long\. It is the peak/);
assert.match(asked, /It 0 · shouts 0\.42/);
assert.match(asked, /shows how the shot before ends, the draft at six moments\.\n/);
assert.match(asked, /compositions\/shot-3\.html\n```html\n<template>x<\/template>\n```$/);
console.log('PASS  an order says what to show, what is said when, and what it begins with');

const frame = (...places) => Uint8Array.from(places.flatMap((value) => [value, value, value, 255]));
assert.equal(stirred(frame(0, 0, 100, 100), frame(0, 4, 100, 200)), 0.25);
const seen = (more) => ({ stir: 0.3, words: 3, headed: 0, headline: '', ...more });
assert.deepEqual(poorer(seen(), seen({ stir: 0.25 }), false), []);
assert.match(poorer(seen(), seen({ stir: 0.05 }), false).join(), /30% of the frame changes in the draft, and 5% in yours/);
assert.match(poorer(seen(), seen({ headed: 5, headline: 'You are here.' }), false).join(), /“You are here\.” stands beside the thing/);
assert.deepEqual(poorer(seen(), seen({ headed: 5, headline: 'You are here.', words: 12 }), true), []);
assert.match(poorer(seen(), seen({ words: 14 }), false).join(), /14 words to read in it, and 3 in the draft/);
assert.match(againstDraft(['Too dark'], 0), /What was found in yours:\n- Too dark\n/);
assert.doesNotMatch(againstDraft([], 0), /What was found/);
assert.match(againstDraft(['Too dark'], 1), /^Still to be mended:\n- Too dark/);
console.log('PASS  a shot that is poorer than its draft is told so, and one that is not is left alone');

const back = backInHand([{ ...tasks[0], state: 'made', says: 'A phone.\n0.4 glass on wood\nnothing' }, { ...tasks[1], state: 'left' }], '\nThe person says: louder');
assert.match(back, /^- 1 shot-1, 0–2 s: A phone\. \/ 0\.4 glass on wood \/ nothing$/m);
assert.match(back, /^- 2 shot-2, 2–4 s: still the draft/m);
assert.match(back, /The person says: louder\n<\/rout>$/);
assert.match(aboutHanding([{ shot: 1, name: 'phone', from: 0, to: 2, technique: 'found-you' }], plan), /- 1 phone, 0 to 2 s: found-you\nYou don't make these yourself/);
console.log('PASS  the film comes back with what was made, what lands when, and what the person said meanwhile');

assert.match(planInWords(plan), /^3\. 4–6 s, lab, the peak: One sees: It shouts \[small satellite, two big rings\]$/m);
const opinion = readOpinion('Here: {"holds":false,"why":"Nothing asks.","shots":[{"shot":2,"weak":"It floats","instead":"It is screwed together","technique":"taken-apart"},{"shot":99,"weak":"a","instead":"b"},{"shot":3,"weak":"Loud","instead":"Louder.","technique":"made-up"}],"surprise":"Shot 5: a whale","wrong":"nothing"}', 6, new Set(['taken-apart']));
assert.deepEqual(opinionInWords(opinion), ['They would go on: Nothing asks.', 'Shot 2: It floats. Instead: It is screwed together. (craft: taken-apart)', 'Shot 3: Loud. Instead: Louder.', 'What nobody would expect: Shot 5: a whale']);
assert.throws(() => readOpinion('I like it', 6, new Set()), /about the plan/);
console.log('PASS  somebody else reads the plan, and what they say is kept to what helps');
