// The beat finder on sounds whose beat is known. Usage: node tests/motion-rhythm-test.mjs
import assert from 'node:assert/strict';
import { rhythm } from '../src/main/motion/rhythm.ts';

const RATE = 22_050;
/** Drum-like clicks at a steady pace, with a hum and some noise under them. */
function drums(bpm, seconds, offset = 0.25) {
  const wave = new Float32Array(Math.round(RATE * seconds));
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < wave.length; i++) {
    wave[i] = 0.03 * Math.sin((2 * Math.PI * 110 * i) / RATE) + 0.006 * noise();
  }
  for (let beat = 0; ; beat++) {
    const at = Math.round((offset + (beat * 60) / bpm) * RATE);
    if (at + 2000 > wave.length) {
      return wave;
    }
    for (let i = 0; i < 2000; i++) {
      wave[at + i] += (beat % 2 ? 0.35 * noise() : 0.7 * Math.sin((2 * Math.PI * 70 * i) / RATE)) * Math.exp(-i / 420);
    }
  }
}
for (const bpm of [84, 100, 120, 128, 150]) {
  const found = rhythm(drums(bpm, 14), RATE);
  assert.ok(Math.abs(found.bpm - bpm) < 1.2, `${bpm}: found ${found.bpm}`);
  const off = found.beats.map((time) => {
    const beat = (time - 0.25) / (60 / bpm);
    return Math.abs(beat - Math.round(beat)) * (60 / bpm);
  });
  const worst = off.sort((a, b) => a - b)[Math.floor(off.length * 0.9)];
  assert.ok(worst < 0.045, `${bpm}: beats ${worst.toFixed(3)} s off`);
  console.log(`PASS  ${bpm} bpm · found ${found.bpm}, ${found.beats.length} beats within ${(worst * 1000).toFixed(0)} ms, steady ${found.steady}`);
}
const silence = rhythm(new Float32Array(RATE * 5), RATE);
assert.deepEqual([silence.bpm, silence.beats.length, silence.hits.length], [0, 0, 0]);
console.log('PASS  silence has no beat');
