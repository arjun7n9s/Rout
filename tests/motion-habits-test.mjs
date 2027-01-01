// What gives a film away as machine-made. Usage: node --import ./tests/ts-hooks.mjs tests/motion-habits-test.mjs
import assert from 'node:assert/strict';
import { aboutAir, aboutHeadlines, aboutJoins, aboutKickers, aboutManners, aboutScript, aboutVoice, headlineOf, headlinesSoFar, inTheMiddle, metronome, wornMusic, wornOut } from '../src/main/motion/habits.ts';

assert.deepEqual(wornOut("In today's fast-paced world, let's dive in. It's not just a phone, it's a revolution."), ["in today's fast-paced world", "let's dive in", "it's not just a phone, it's"]);
assert.equal(aboutScript('Your phone never tells anyone where it is. It only listens. Four satellites, and it knows.'), '');
assert.match(aboutScript('Have you ever wondered how it works? It is easy. You see it here.'), /“have you ever wondered”/);
assert.match(aboutScript(Array.from({ length: 3 }, () => `${'word '.repeat(23)}end.`).join(' ')), /24 words in the middle/);
assert.equal(wornMusic('Slow strings in a large hall, one piano note at 12 s'), '');
assert.equal(wornMusic('Uplifting corporate background'), 'uplifting');
console.log('PASS  worn-out words and music are turned away before anybody records them');

const cuts = (...lengths) => lengths.reduce((list, seconds) => [...list, { at: (list.at(-1)?.at ?? 0) + (list.at(-1)?.seconds ?? 0), seconds }], []);
assert.match(metronome(cuts(1.2, 2, 2, 2.05, 1.95, 3)), /From 1.2 to 9.2 s 4 shots in a row last 2 s each/);
assert.equal(metronome(cuts(1.2, 2, 2.6, 1.4, 2, 3.1, 0.8)), '');
assert.equal(metronome(cuts(0.3, 0.3, 0.3, 0.3, 0.3, 0.3)), '');
console.log('PASS  shots that all last equally long are a metronome, a fast burst is not');

const say = (sentences, rate = () => 5, pause = 0.5) => {
  let at = 0;
  return sentences.flatMap((sentence, n) => {
    const words = sentence.split(' ').map((word) => {
      const start = at;
      at += word.length / (rate(n) * 2.4);
      return [word, start, at];
    });
    at += pause;
    return words;
  });
};
const ten = Array.from({ length: 10 }, () => 'This is a sentence with seven words inside.');
assert.match(aboutVoice(say(ten, () => 5, 0.1)).join(), /Nobody takes a breath between 0 and 3\d/);
assert.match(aboutVoice(say(ten)).join(), /10 sentences are spoken at the same speed/);
assert.deepEqual(aboutVoice(say(ten, (n) => 4 + (n % 3))), []);
assert.deepEqual(aboutVoice([]), []);
console.log('PASS  a voice without a breath or a change is heard');

const clip = (start, how) => ({ kind: 'scene', hidden: false, start, duration: 2, ...(how ? { shot: { join: { how } } } : {}) });
assert.match(aboutJoins({ clips: [clip(0), clip(2, 'glitch'), clip(4, 'whip'), clip(6, 'flash'), clip(8)] }), /3 of 4 changes.*glitch, whip, flash/);
assert.match(aboutJoins({ clips: [clip(0), clip(2), clip(4), clip(6), clip(8), clip(10, 'whip'), clip(12, 'zoom'), clip(14), clip(16)] }), /follow each other at 12 s/);
assert.equal(aboutJoins({ clips: [clip(0), clip(2, 'dissolve'), clip(4, 'dissolve'), clip(6), clip(8, 'whip')] }), '');
assert.equal(aboutJoins(null), '');
assert.match(aboutAir([1, 3, 5, 8, 12], 20), /5 whooshes in 20 s/);
assert.equal(aboutAir([1, 12, 24], 45), '');
console.log('PASS  effects between shots and whooshes have a budget');

const line = (text, x, y) => ({ text, size: 80, words: 2, phone: true, box: [x, y, 400, 80] });
const middle = (n) => ({ time: n, size: [1920, 1080], lines: [line(`Line ${n}`, 760, 500)] });
assert.match(inTheMiddle([1, 2, 3, 4, 5].map(middle), 1920, 1080), /5 of 5 big lines stand dead in the middle/);
assert.equal(inTheMiddle([middle(1), middle(2), ...[3, 4, 5].map((n) => ({ time: n, lines: [line(`Left ${n}`, 100, 500)] }))], 1920, 1080), '');
console.log('PASS  lines that all stand in the middle are noticed');

const slide = (small, big) => ({ time: 1, size: [1920, 1080], lines: [{ text: small, size: 26, words: 2, phone: false, box: [160, 380, 300, 26] }, { text: big, size: 120, words: 2, phone: true, box: [162, 430, 800, 120] }] });
const heads = [slide('GPS / RADIO', 'One-way signal'), slide('01 / RANGE', 'Sphere'), slide('RECEIVER CLOCK', '+1 µs')];
assert.match(aboutKickers(heads, 1920), /“GPS \/ RADIO” over “One-way signal”.*3 times/);
assert.equal(aboutKickers(heads.slice(0, 2), 1920), '');
assert.match(aboutKickers(heads.slice(0, 1), 1920, 1), /“One-way signal”: a small line in capitals with a big one under it\. That is the head of a slide/);
assert.equal(aboutKickers([slide('a quiet line', 'One'), slide('another one', 'Two'), slide('and a third', 'Three')], 1920), '');
console.log('PASS  the head of a slide is recognised');

const page = (script, text = '') => `<div>${text}</div><script>${script}</script>`;
assert.match(aboutManners(page("tl.to(a, { ease: 'elastic.out(1, .3)' });".repeat(4))).join(), /4 things bounce/);
assert.match(aboutManners(page("tl.fromTo('#a', { scale: 0 }, { scale: 1 });".repeat(4))).join(), /4 things come out of nothing/);
assert.deepEqual(aboutManners(page("tl.fromTo('#a', { scale: 0.9 }, { scale: 1 }); dot.from(1, { scale: 0.01 }); tl.to(b, { ease: 'bounce.out' });", 'Save 20% ©')), []);
assert.match(aboutManners(page('', 'Growth 🚀')).join(), /🚀: an emoji/);
assert.match(aboutManners(page('kit.captions(tl, host, words, { max: 1 });')).join(), /one word at a time/);
console.log('PASS  bounces, things out of nothing, emojis and flashing captions are weighed');

const talk = (n, x, size = 80) => ({ time: n, size: [1920, 1080], lines: [{ ...line(`Line ${n}`, x, 300), size }, line('a caption', 700, 980)] });
assert.equal(headlineOf(talk(1, 120)), 'Line 1');
assert.equal(headlineOf(talk(1, 700)), '');
assert.equal(headlineOf(talk(1, 120, 300)), '');
const frames = (headed) => Array.from({ length: 12 }, (_, n) => talk(n, n < headed ? 120 : 700));
assert.match(aboutHeadlines(frames(6)), /A headline stands beside the thing in 6 of 12 frames \(“Line 0”, “Line 1”/);
assert.equal(aboutHeadlines(frames(3)), '');
assert.match(headlinesSoFar(['You are here.', '', 'One distance', undefined], 'You are here.'), /2 of the 3 scenes that stand/);
assert.equal(headlinesSoFar(['You are here.', undefined], 'You are here.'), '');
assert.equal(headlinesSoFar(['You are here.', 'One', ''], ''), '');
console.log('PASS  a voice with a headline beside every thing is a talk with slides');
