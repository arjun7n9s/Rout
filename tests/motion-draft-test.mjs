// The storyboard as a film that moves. Usage: node --import ./tests/ts-hooks.mjs tests/motion-draft-test.mjs
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { aboutDraft, draftsUnder, foreign, insteadOf, inWords, isDraft, layOut, standIn, standIns, takePlace, tidyExamples, unmarked } from '../src/main/motion/draft.ts';

const scene = '<template><div id="root" data-composition-id="phone" data-width="1920" data-height="1080" data-duration="4.6"><p>Words</p></div><script>1</script></template>';
const marked = standIn(scene, 2.714, '3');
assert.match(marked, /data-duration="2.71"/);
assert.ok(isDraft(marked) && !isDraft(scene));
assert.ok(marked.indexOf('kit-draft') < marked.indexOf('</div><script>') || /kit-draft">3<\/div>\s*<\/div><script>/.test(marked));
assert.equal(unmarked(marked).replace(/\s+/g, ''), scene.replace('4.6', '2.71').replace(/\s+/g, ''));
const timed = standIn(scene.replace('1</script>', "const tl = 1;\n  window.__timelines['phone'] = tl;\n</script>"), 2, '1', [['Your', 0.1, 0.3], ['phone', 0.32, 0.7]]);
assert.match(timed, /const tl = 1;\n {2}\/\/ The voice in here[^\n]*Your 0\.1 · phone 0\.32\n {2}\/\/ kit\.said[^\n]*\n {2}window\.__timelines\['phone'\]/);
console.log('PASS  a stand-in is as long as its shot, knows its words, and its mark comes off again');

const card = inWords('shot-4', { from: 3, to: 5.5, see: 'A <b>whale</b> & a cup' }, 4, { width: 1080, height: 1920 });
assert.ok(isDraft(card) && card.includes('A &lt;b>whale&lt;/b> &amp; a cup') && card.includes('data-duration="2.5"') && card.includes("__timelines['shot-4']"));
console.log('PASS  a shot nobody knows a movement for stands there in words');

const example = `<p>All of it</p><script>room.label(1, heart.part('a'), 'Left chamber', { note: 'fills first' }); room.solid({ words: 'NORTH' });</script>`;
assert.deepEqual(foreign(example, example, ''), ['All of it', 'Left chamber', 'fills first', 'NORTH']);
assert.deepEqual(foreign(example.replace('NORTH', 'ROUT').replace('All of it', 'All of us'), example, 'the left chamber fills'), ['fills first']);
console.log('PASS  words that belong to the example are found, and those of the film are left alone');

const root = mkdtempSync(join(tmpdir(), 'rout-draft-'));
mkdirSync(join(root, 'compositions'));
writeFileSync(join(root, 'index.html'), '<html></html>');
const film = {
  timeline: { width: 1920, height: 1080, duration: 12, clips: [] },
  spoken: [['satellite', 0, 1]],
  path: (rel) => join(root, rel),
  async edit(edits) {
    for (const edit of edits) {
      if (edit.op === 'remove') {
        this.timeline.clips = this.timeline.clips.filter(({ id }) => id !== edit.id);
      } else {
        this.timeline.clips.push({ id: basename(edit.src, '.html'), kind: 'scene', src: edit.src, start: edit.start, duration: edit.duration, hidden: false });
      }
    }
  },
};
const plan = [
  { from: 0, to: 3, see: 'A laptop opens and its light falls on the desk', world: 'lab', things: ['silver laptop'], technique: 'device-wakes' },
  // It names something flat, and stands in a studio.
  { from: 3, to: 6, see: 'Satellites high above the earth send their signal down to one place', world: 'lab', things: ['satellite'], technique: 'whip-pan', peak: true },
  { from: 6, to: 9, see: 'zzz qqq', world: 'line' },
  { from: 9, to: 12, see: 'A laptop again', world: 'lab', things: ['laptop'], technique: 'device-wakes' },
];
const laid = await layOut(film, plan);
assert.deepEqual(laid.map(({ name }) => name), ['laptop', 'satellite', 'shot-3', 'laptop-2']);
assert.equal(laid[0].technique, 'device-wakes');
assert.notEqual(laid[1].technique, 'whip-pan');
assert.match(readFileSync(join(root, 'compositions/satellite.html'), 'utf8'), /kit-stage/);
assert.equal(laid[2].technique, undefined);
assert.match(aboutDraft(laid, plan), /satellite first: it is the peak/);
assert.equal((await standIns(film, plan)).length, 4);
console.log('PASS  every shot is laid on the timeline with a scene that fits what it is made of');

// Somebody works on the first, builds something over the third, and plans the rest anew.
const first = join(root, 'compositions/laptop.html');
writeFileSync(first, unmarked(readFileSync(first, 'utf8')));
assert.match((await standIns(film, plan)).join('\n'), /laptop\.html still shows what belongs to the example.*example-/);
assert.match(await draftsUnder(film, 6.2, 2.9), /shot-3\.html \(6 to 9 s\)/);
// A scene from nothing where a draft lies gets the draft's code back. Words on a card and scenes somebody made are nothing to start from.
assert.match(await insteadOf(film, 'compositions/other.html', 3.1, 2.8), /as the scene satellite, and it moves.*anew: true\.\n\n<template>.*kit\.stage/s);
assert.ok(!(await insteadOf(film, 'compositions/satellite.html', 20, 2)).includes('kit-draft'));
assert.equal(await insteadOf(film, 'compositions/laptop.html', 0, 3), '');
assert.equal(await insteadOf(film, 'compositions/new.html', 6, 3), '');
writeFileSync(join(root, 'compositions/own.html'), scene);
await film.edit([{ op: 'add', src: 'compositions/own.html', start: 5.9, duration: 3.1 }]);
assert.deepEqual(await takePlace(film, 'compositions/own.html'), ['shot-3']);
assert.ok(!existsSync(join(root, 'compositions/shot-3.html')));
const again = await layOut(film, [...plan.slice(0, 3), { from: 9, to: 12, see: 'Coins pile up higher and higher', world: 'table', things: ['coins'], technique: 'growing' }]);
assert.deepEqual(again.map(({ name }) => name), ['satellite', 'coins']);
assert.deepEqual(film.timeline.clips.map(({ id }) => id).sort(), ['coins', 'laptop', 'own', 'satellite']);
console.log('PASS  what somebody made stays, and the drafts of an old plan make room for the new one');

writeFileSync(join(root, 'assets/example-nobody.webp'), '');
await tidyExamples(film);
assert.ok(!existsSync(join(root, 'assets/example-nobody.webp')) && readdirSync(join(root, 'assets')).some((file) => file.startsWith('example-')));
rmSync(root, { recursive: true, force: true });
console.log('PASS  example pictures nobody needs are taken away');
