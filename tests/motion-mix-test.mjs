// The mixing desk: music that makes room for a voice wherever it goes, and moves that stay at their moment of the film.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-mix-test.mjs
import assert from 'node:assert/strict';
import { applyEdit, onlySound, readTimeline, remix } from '../src/main/motion/markup.ts';
import { makingRoom, readPlan, shifted, tapeStop, THROUGH, tidy, valueAt, worked } from '../src/main/motion/mix.ts';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}

const FILM = `<!doctype html><html><head></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="20" data-width="1920" data-height="1080">
  <audio id="voice" src="assets/voice.wav" data-start="4" data-duration="6" data-track-index="9" data-volume="1"></audio>
  <audio id="music" src="assets/music.wav" data-start="0" data-duration="20" data-track-index="10" data-volume="0.8"></audio>
  <video id="face" src="assets/face.mp4" data-start="12" data-duration="4" data-track-index="0" data-has-audio="true"></video>
</div></body></html>`;
// Somebody speaks for two seconds, takes a breath, speaks again. And later in the video.
const speech = (src) => ({ 'assets/voice.wav': [[0.5, 2.5], [3, 5]], 'assets/face.mp4': [[1, 2]] })[src] ?? [];
const lengthOf = () => 30;
const edit = (html, ...edits) => remix(edits.reduce((page, one) => applyEdit(page, one, lengthOf), html), lengthOf, speech);
const music = (html) => readTimeline(html).clips.find((clip) => clip.id === 'music');
const loud = (html, at) => Math.round(valueAt(music(html).curve, at) * 100) / 100;

const mixed = edit(FILM, { op: 'sound', id: 'music', plan: { role: 'music', room: 12 } });
check('music steps back while somebody speaks, and not for a breath', () => {
  assert.deepEqual([1, 5, 6.75, 8, 11, 13.5, 18].map((at) => loud(mixed, at)), [1, 0.25, 0.25, 0.25, 1, 0.25, 1]);
});
check('a voice that is moved takes the dip along', () => {
  const moved = edit(mixed, { op: 'move', id: 'voice', start: 6 });
  assert.deepEqual([5, 7, 10.5].map((at) => loud(moved, at)), [1, 0.25, 0.25]);
});
check('a voice that is hidden or gone needs no room', () => {
  assert.equal(loud(edit(mixed, { op: 'set', id: 'voice', hidden: true }), 5), 1);
  assert.equal(loud(edit(mixed, { op: 'remove', id: 'voice' }), 5), 1);
});

const quiet = edit(FILM, { op: 'sound', id: 'music', plan: { role: 'music', moves: [{ at: 9, do: 'gone', for: 0.5 }, { at: 15, do: 'muffle', for: 2 }] } });
check('moves stay at their second of the film when the beginning is cut off', () => {
  const cut = edit(quiet, { op: 'trim', id: 'music', start: 5 });
  assert.deepEqual(music(cut).mix.moves.map(({ at }) => at), [4, 10]);
  assert.equal(loud(cut, 4.2), 0);
});
check('a split gives each half its own moves', () => {
  const halves = readTimeline(edit(quiet, { op: 'split', id: 'music', at: 12 })).clips.filter((clip) => clip.id.startsWith('music'));
  assert.deepEqual(halves.map((clip) => (clip.mix.moves ?? []).map(({ at, do: what }) => [what, at])), [[['gone', 9]], [['muffle', 3]]]);
});
check('taking the plan away takes its curves and effects away', () => {
  assert.ok(/data-automation/.test(quiet) && /data-fx-chain/.test(quiet));
  assert.ok(!/data-automation|data-fx-chain|data-rout-mix/.test(edit(quiet, { op: 'sound', id: 'music', plan: null })));
});

check('nonsense on a clip is left alone', () => {
  assert.equal(readPlan('not json'), null);
  assert.equal(tidy({ like: 'spaceship', moves: [{ do: 'explode', at: 1 }], room: 0 }), null);
  assert.deepEqual(tidy({ like: 'phone', amount: 7, room: 99 }), { like: 'phone', amount: 1, room: 40 });
});
check('a move that began before the cut goes on for what is left of it', () => {
  assert.deepEqual(shifted({ moves: [{ at: 2, do: 'muffle', for: 3 }] }, 4, 10), { moves: [{ at: 0, do: 'muffle', for: 1 }] });
  assert.equal(shifted({ moves: [{ at: 2, do: 'gone', for: 0.5 }] }, 4, 10), null);
});

check('curves are in order and inside the clip', () => {
  const { automation } = worked({ room: 9, moves: [{ at: 0, do: 'gone' }, { at: 3, do: 'swell' }, { at: 9.8, do: 'dip', for: 3 }, { at: 5, do: 'open', for: 9 }] }, 10, [[-1, 0.5], [9, 14]]);
  for (const { target, points } of JSON.parse(automation).lanes) {
    assert.ok(points.every(({ t, v }, i) => t >= 0 && t <= 10 && v >= 0 && (!i || t > points[i - 1].t)), target);
  }
});
check('everything a sound can go through is something the engine knows', () => {
  const known = /^(gain|peaking|lowshelf|highshelf|highpass|lowpass|compressor|limiter|truepeak|gate|saturate|bitcrush|pitchshift|delay|chorus|phaser|reverb)$/;
  for (const [name, { chain }] of Object.entries(THROUGH)) {
    assert.ok(chain(0.6).every(([type]) => known.test(type)), name);
  }
});
check('making room begins before the first word', () => {
  const curve = makingRoom([[2, 3]], 12);
  assert.ok(valueAt(curve, 2) < 0.26 && valueAt(curve, 1.8) === 1 && valueAt(curve, 3.7) === 1);
});

check('the sound of a film can stand alone, with all it goes through', () => {
  const page = onlySound(edit(mixed, { op: 'sound', id: 'voice', plan: { role: 'voice', like: 'phone' } }), () => true);
  assert.equal([...page.matchAll(/<audio /g)].length, 3);
  assert.ok(/id="voice"[^>]*data-fx-chain/.test(page) && /id="music"[^>]*data-automation/.test(page) && !/<video/.test(page));
  assert.equal([...onlySound(mixed, (clip) => clip.id === 'voice').matchAll(/<audio /g)].length, 1);
});

check('a stopped tape gets slower and lower until it stands', () => {
  const rate = 48000;
  const tone = Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate));
  const out = tapeStop(tone, rate / 2);
  const crossings = (from, to) => out.slice(from, to).reduce((count, value, i, all) => count + (i && value * all[i - 1] < 0 ? 1 : 0), 0);
  assert.ok(crossings(0, 6000) > 2.2 * crossings(12000, 18000));
  assert.ok(Math.abs(out.at(-1)) < 0.01);
});

console.log(`\n${passed} checks passed`);
