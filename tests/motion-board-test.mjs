// What Rout says about a storyboard: a slide show with good photos is noticed, a film that shows things passes.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-board-test.mjs
import assert from 'node:assert/strict';
import { objections, shows, tooFew } from '../src/main/motion/board.ts';
import { fitting, techniques } from '../src/main/motion/craft.ts';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}
const families = new Map((await techniques()).map((one) => [one.id, one.group]));
const shot = (from, to, see, technique, more = {}) => ({ from, to, see, technique, pictures: [`p${from}`], sound: `sound ${from}`, arrives: `way ${from}`, ...more });

// A real first try: every shot a photo from the archive with a word beside it.
const slides = [
  shot(0, 1.5, 'The astronaut in the cockpit, archival detail', 'punch-in'),
  shot(1.5, 3.7, 'The lander above the surface, photographed from orbit', 'slow-push'),
  shot(3.7, 5.6, 'The Moon in the window', 'cut-on-action'),
  shot(5.6, 7.5, 'The computer display on a photograph', 'punch-in'),
  shot(7.5, 9.5, 'Keypad framed by the alarm code', 'slam'),
  shot(9.5, 12.3, 'The astronaut again', 'cutaway'),
  shot(12.3, 15, 'The radar dish', 'match-cut'),
  shot(15, 17.7, 'Instruments fill the frame as the task queue builds', 'slow-push', { words: 'Jobs pile up faster than the machine can clear them.' }),
];
const film = [
  shot(0, 1.4, 'An altitude number falls fast in the dark, 12 000 metres', 'rolling-number'),
  shot(1.4, 3.6, 'Through the window the Moon, the altitude small in the corner, 9 000', 'handheld'),
  shot(3.6, 6, 'Job cards rain onto one slot until it is buried, the altitude keeps falling', 'window-swarm', { words: 'Jobs pile up faster than the machine can clear them.' }),
  shot(6, 8, 'A red number stamps itself over everything', 'stamp'),
  shot(8, 10.4, 'The room in Houston, everybody still', 'slow-push'),
  shot(10.4, 12.8, 'Two ways, split down the middle, his face on the line', 'panels', { peak: true }),
  shot(12.8, 15, 'The altitude reaches zero. Dust.', 'rolling-number'),
];
['detail', 'medium', 'close', 'detail', 'wide', 'close', 'medium'].forEach((size, i) => (film[i].size = size));
['word', 'place', 'table', 'burst', 'place', 'place', 'word'].forEach((world, i) => (film[i].world = world));
const dropped = ['The keyboard tells it', 'A mother at the radio', 'What if it had said nothing'];
const about = (plan) => objections(plan, null, families);

check('it knows a picture from something made', () => {
  assert.equal(shows(slides[0], families), false);
  assert.equal(shows(film[2], families), true);
});
check('photos with words on them are called a slide show', () => {
  const said = about({ shots: slides }).join(' ');
  assert.match(said, /slide show/);
  assert.match(said, /idea/);
  assert.match(said, /thread/);
  assert.match(said, /peak/);
});
check('a film with an idea, a thread and a peak passes', () => {
  assert.deepEqual(about({ shots: film, idea: 'The computer that landed on the Moon was drowning, and said so', thread: 'The altitude number that falls from 12 000 metres to zero', dropped }), []);
});
const archive = (await techniques()).find((one) => one.id === 'archive-serif');
const manner = { ...archive.style, title: archive.title, techniques: archive.with };
const plan = { idea: 'x y z', thread: 'the altitude', dropped };
check('a film has to be cut the way its style is', () => {
  const said = objections({ shots: film, ...plan }, null, families, manner).join(' ');
  assert.match(said, /Archive and serif lives on shots of 0.5 to 1 s, and yours are 2.2 s/);
  assert.match(said, /Its techniques: one-scale/);
});
check('and one that is passes', () => {
  const quick = Array.from({ length: 16 }, (_, i) => shot(i * 0.9, (i + 1) * 0.9, `The altitude on machine ${i}, “somebody ${i}”`, ['one-scale', 'tv-in-the-room', 'negative-beat', 'rolling-number'][i % 4], { size: ['wide', 'close', 'detail', 'medium'][i % 4], ...(i === 11 ? { peak: true } : {}) }));
  const said = objections({ shots: quick, ...plan }, null, families, manner).join(' ');
  assert.doesNotMatch(said, /Archive and serif/);
});
check('a thread nobody sees is noticed', () => {
  const said = about({ shots: film, idea: 'x y z', thread: 'a candle that burns down' }).join(' ');
  assert.match(said, /candle/);
});
check('the first idea that came is questioned', () => {
  assert.match(about({ shots: film, idea: 'x y z', thread: 'the altitude' }).join(' '), /drop/);
});
check('shots that are all equally near are noticed', () => {
  const flat = film.map((one) => ({ ...one, size: 'wide' }));
  const said = about({ shots: flat, idea: 'x', thread: 'the altitude', dropped }).join(' ');
  assert.match(said, /7 of 7 shots are wide/);
  assert.match(said, /all the way in/);
  assert.match(said, /three shots in a row are wide/);
});
check('a silent film has to say it in the frame', () => {
  const silent = film.map(({ words: _words, ...one }) => ({ ...one, technique: 'panels' }));
  assert.match(about({ shots: silent, idea: 'x', thread: 'the altitude', dropped }).join(' '), /sound off/);
  assert.ok(!/sound off/.test(about({ shots: silent, idea: 'x', thread: 'the altitude', dropped, spoken: true }).join(' ')));
  const written = silent.map((one, i) => (i % 2 ? { ...one, see: `${one.see}, and “1202” over it` } : one));
  assert.ok(!/sound off/.test(about({ shots: written, idea: 'x', thread: 'the altitude', dropped }).join(' ')));
});
check('small films and single shots are left in peace', () => {
  assert.ok(!about({ shots: [shot(0, 2, 'A cup on a table', 'slow-push'), shot(2, 4, 'Coffee runs into it', 'rack-focus')] }).some((line) => /idea|thread|peak|slide show/.test(line)));
});
const found = (await fitting('Jobs pile up faster than the machine can clear them', { count: 3 })).map(({ one }) => one.id);
check('for a sentence nobody can photograph there is a way to show it', () => assert.ok(found.includes('too-much'), found.join(', ')));

check('one shot for every paragraph is sent back with the phrases', () => {
  const phrases = Array.from({ length: 18 }, (_, i) => ({ text: `phrase ${i}`, start: i * 2.5, end: i * 2.5 + 2 }));
  const plan = (count) => Array.from({ length: count }, (_, i) => shot((i * 45) / count, ((i + 1) * 45) / count, 'a thing', 'growing'));
  const few = tooFew(plan(7), phrases);
  assert.match(few, /7 shots for 45 s.*So 12 to 18 shots/s);
  assert.match(few, /- 2\.5–4\.5 phrase 1/);
  assert.equal(tooFew(plan(13), phrases), '');
  assert.equal(tooFew(plan(3), []), '');
  assert.equal(tooFew(plan(3).map((one) => ({ ...one, to: one.to / 4, from: one.from / 4 })), phrases), '');
});

console.log(`\n${passed} checks passed`);
