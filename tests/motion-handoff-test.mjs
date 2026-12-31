// Going on in another editor: where the picture is cut, and a timeline other programs can read.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-handoff-test.mjs
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { scenesCut, timelineFile } from '../src/main/motion/handoff.ts';
import { shares } from '../src/main/motion/hear.ts';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}

const clip = (id, start, duration, more = {}) => ({ id, name: id, kind: 'scene', src: `compositions/${id}.html`, start, duration, from: 0, rate: 1, lane: 0, volume: 1, hidden: false, ...more });
const CLIPS = [
  clip('door', 0, 2),
  // It comes in while the door is still there.
  clip('hall', 1.8, 3),
  clip('title', 2.4, 1, { kind: 'graphic', lane: 2 }),
  clip('voice', 0.5, 6, { kind: 'audio', lane: 9 }),
  clip('gone', 3, 1, { hidden: true }),
  clip('street', 5.2, 1.8),
];

check('the picture is cut where another scene begins, on whole frames, without a hole', () => {
  const cut = scenesCut(CLIPS, 7, 30);
  assert.deepEqual(cut.map(({ name, from, to }) => [name, from, to]), [['door', 0, 54], ['hall', 54, 156], ['street', 156, 210]]);
});
check('a film that begins with nothing keeps its beginning', () => {
  assert.deepEqual(scenesCut([clip('late', 1, 2)], 3, 24).map(({ name, from, to }) => [name, from, to]), [['black', 0, 24], ['late', 24, 72]]);
});

const lanes = [
  { name: 'Picture', kind: 'Video', pieces: [{ name: 'door', path: 'C:\\films\\a b\\picture\\01 door.mp4', frames: 54 }, { name: 'hall', path: 'C:\\films\\a b\\picture\\02 hall.mp4', frames: 156 }] },
  { name: 'Voice', kind: 'Audio', pieces: [{ name: 'Voice', path: 'C:\\films\\a b\\sound\\Voice.wav', frames: 210 }] },
];
const written = timelineFile('A film', lanes, 30, (path) => path);
check('the timeline only says what the standard knows', () => {
  const known = new Set(['Timeline.1', 'Stack.1', 'Track.1', 'Clip.2', 'ExternalReference.1', 'TimeRange.1', 'RationalTime.1']);
  assert.deepEqual([...new Set([...written.matchAll(/"OTIO_SCHEMA": "([^"]+)"/g)].map(([, name]) => name))].filter((name) => !known.has(name)), []);
});
check('every track is as long as the film', () => {
  const lengths = JSON.parse(written).tracks.children.map((track) => track.children.reduce((sum, one) => sum + one.source_range.duration.value, 0));
  assert.deepEqual(lengths, [210, 210]);
});
check('files are named the way each program wants it', () => {
  const first = (text) => JSON.parse(text).tracks.children[0].children[0].media_references.DEFAULT_MEDIA.target_url;
  assert.equal(first(written), 'C:\\films\\a b\\picture\\01 door.mp4');
  assert.equal(first(timelineFile('A film', lanes, 30, (path) => pathToFileURL(path).toString())), 'file:///C:/films/a%20b/picture/01%20door.mp4');
});
check('tracks written one by one get the level they have in the mix', () => {
  const wave = (rate, late = 0) => Float32Array.from({ length: 16000 }, (_, i) => (i < late ? 0 : Math.sin(i * rate)));
  const [voice, music, silence] = [wave(0.05), wave(0.013, 4000), new Float32Array(16000)];
  const mix = voice.map((value, i) => value * 0.707 + music[i] * 0.4);
  const [a, b, c] = shares([voice, music, silence], mix);
  assert.ok(Math.abs(a - 0.707) < 0.001 && Math.abs(b - 0.4) < 0.001 && c > 0, `${a} ${b} ${c}`);
});

console.log(`\n${passed} passed`);
