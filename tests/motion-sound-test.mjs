// Every style and every effect, made and measured: right length, no clipping, no silence, moments on bar lines.
// Usage: node tests/motion-sound-test.mjs [folder to write the sounds to]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import './ts-hooks.mjs';

const { brief, compose, effect, EFFECTS, play, STYLES } = await import('../src/main/motion/compose.ts');
const { rhythm } = await import('../src/main/motion/rhythm.ts');
const { RATE, wav } = await import('../src/main/motion/synth.ts');

const folder = process.argv[2];
if (folder) {
  mkdirSync(folder, { recursive: true });
}
const keep = (name, sound) => folder && writeFileSync(path.join(folder, `${name}.wav`), wav(sound));
const measure = ({ left, right }) => {
  let peak = 0;
  let power = 0;
  for (let i = 0; i < left.length; i++) {
    assert.ok(Number.isFinite(left[i]) && Number.isFinite(right[i]), 'every sample is a number');
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    power += (left[i] ** 2 + right[i] ** 2) / 2;
  }
  return { peak, rms: 20 * Math.log10(Math.sqrt(power / left.length) + 1e-9), seconds: left.length / RATE };
};

for (const [kind, { seconds }] of Object.entries(EFFECTS)) {
  const { sound, lands } = effect(kind);
  const { peak, rms } = measure(sound);
  keep(`fx-${kind}`, sound);
  assert.ok(peak > 0.08 && peak <= 0.98, `${kind}: peak ${peak.toFixed(2)}`);
  assert.ok(lands >= 0 && lands <= seconds, `${kind} lands at ${lands}`);
  console.log(`PASS  ${kind.padEnd(10)} ${seconds}s  peak ${peak.toFixed(2)}  rms ${rms.toFixed(0)} dB  lands ${lands}`);
}
for (const style of Object.keys(STYLES)) {
  const started = performance.now();
  const made = compose({ style, seconds: 24, energy: [[0, 0.25], [8, 0.9], [18, 0.6]], moments: [8, 18] });
  const took = performance.now() - started;
  const { peak, rms, seconds } = measure(made.sound);
  keep(`music-${style}`, made.sound);
  assert.ok(Math.abs(seconds - 24) < 0.01 && peak <= 0.98 && rms > -30, `${style}: ${seconds}s peak ${peak} rms ${rms}`);
  const worst = Math.max(...made.missed.map(({ moment, bar }) => Math.abs(moment - bar)));
  assert.ok(worst < 0.35, `${style}: ${worst} s from a bar line`);
  const mono = Float32Array.from({ length: Math.floor(made.sound.left.length / 2) }, (_, i) => (made.sound.left[i * 2] + made.sound.right[i * 2]) / 2);
  const heard = rhythm(mono, RATE / 2);
  console.log(`PASS  ${style.padEnd(12)} ${made.bpm} bpm (heard ${heard.bpm})  rms ${rms.toFixed(1)} dB  peak ${peak.toFixed(2)}  moments ${made.missed.map(({ moment, bar }) => `${moment}→${bar}`).join(' ')}  ${Math.round(took)} ms`);
}
const written = play({ bpm: 100, sections: [{ bars: 2, chords: 'Dm Bb', parts: { kick: 'x...x...x...x...', piano: '1+3+5 - - - d5 - - -', bass: '1 . 1 . 5 . 8 .' } }] });
keep('music-written', written);
assert.ok(measure(written).rms > -40);
assert.throws(() => play({ bpm: 100, sections: [{ bars: 1, chords: 'H', parts: {} }] }), /not a chord/);
assert.throws(() => play({ bpm: 100, sections: [{ bars: 1, chords: 'C', parts: { flute: '1' } }] }), /no part called/);
const short = brief(compose({ style: 'documentary', seconds: 30 }).score);
console.log(`PASS  a written score plays, and a 30 s track reads as ${short.sections.length} sections (${JSON.stringify(short).length} characters)`);
