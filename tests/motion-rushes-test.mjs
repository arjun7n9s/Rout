// Going through raw footage: which moments are good, how long each shot stays, and which goes where. And whether a shot that
// was steadied is steadier. Usage: node --import ./tests/ts-hooks.mjs tests/motion-rushes-test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { treat } from '../src/main/motion/footage.ts';
import { arrange, bestIn, FRAME, heardIn, Looker, RATE, SIZE, slotsFor, soundInWords } from '../src/main/motion/sift.ts';

let passed = 0;
async function check(name, run) {
  await run();
  passed++;
  console.log(`PASS  ${name}`);
}

const { width, height } = SIZE;
// A landscape of posts and layers, no two of them alike.
const chance = (() => {
  let seed = 7;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
})();
const [posts, layers] = [0, 1].map(() => Array.from({ length: 900 }, () => (chance() - 0.5) * 90));
/** It, looked at from a camera at x and y, with a dark thing on it, sharp or not. */
function frame({ x = 0, y = 0, thing = null, soft = 1 }) {
  const made = new Uint8Array(FRAME).fill(128);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const [a, b] = [Math.round(column + x) + 200, Math.round(row + y) + 200];
      const spots = (posts[a] + layers[b]) * (soft < 1 ? 0.08 : 0.6) + (posts[a >> 4] + layers[b >> 4]) * 0.5;
      const over = thing && Math.abs(column - thing[0]) < 14 && Math.abs(row - thing[1]) < 10;
      made[row * width + column] = Math.round(over ? 30 : 128 + spots);
    }
  }
  return made;
}
const looked = (seconds, at) => {
  const looker = new Looker();
  for (let i = 0; i < seconds * RATE; i++) {
    looker.take(frame(at(i / RATE, i)));
  }
  return looker.done();
};
const shake = (i) => ({ x: Math.sin(i * 2.4) * 5, y: Math.cos(i * 3.1) * 4 });

await check('something that comes past is found in a clip where nothing else happens', () => {
  const survey = looked(12, (t) => ({ thing: t > 7 && t < 9.4 ? [20 + (t - 7) * 90, 80] : null }));
  const [best] = bestIn(survey, 2.5);
  assert.ok(best.from > 6.2 && best.from < 7.8, JSON.stringify(bestIn(survey, 2.5)));
});
await check('a hand that shakes and a lens that hunts are left out', () => {
  const survey = looked(12, (t, i) => ({ ...(t < 5 ? shake(i) : {}), soft: t > 8.5 ? 0.3 : 1 }));
  const [best] = bestIn(survey, 2.5);
  assert.ok(best.from >= 4.8 && best.to <= 8.9, JSON.stringify(best));
  assert.ok(best.score > bestIn(survey, 2.5, { most: 1, near: 1.5, reach: 1 })[0].score + 0.3);
});
await check('a slow pan is a good shot', () => {
  const survey = looked(6, (t) => ({ x: t * 14 }));
  assert.ok(survey.shaky < 0.6 && bestIn(survey, 2.5)[0].score > 0.45, `${survey.shaky} ${JSON.stringify(bestIn(survey, 2.5))}`);
});

const beats = Array.from({ length: 121 }, (_, i) => i / 2);
const song = { beats, loud: (at) => (at < 10 ? 0.1 : at < 22 ? 1 : 0.4) };
const slots = slotsFor(30, 'even', song);
await check('every cut is on a beat, and they follow each other', () => {
  slots.forEach(({ start, duration }, i) => {
    assert.ok(!i || beats.some((beat) => Math.abs(beat - start) < 0.002), `${start}`);
    assert.ok(Math.abs((slots[i + 1]?.start ?? 30) - start - duration) < 0.002);
  });
});
await check('shots are shorter where it is loud', () => {
  const mean = (from, to) => {
    const some = slots.filter(({ start }) => start >= from && start < to);
    return some.reduce((sum, { duration }) => sum + duration, 0) / some.length;
  };
  assert.ok(mean(10, 21) < mean(0, 9) * 0.7, `${mean(10, 21)} ${mean(0, 9)}`);
});
await check('without music it is as long as it should be all the same', () => {
  const plain = slotsFor(20, 'fast', null);
  assert.ok(Math.abs(plain.reduce((sum, { duration }) => sum + duration, 0) - 20) < 0.02);
  plain.slice(1).forEach(({ duration }, i) => assert.notEqual(duration, plain[i].duration));
});

const still = looked(9, () => ({}));
const lively = looked(9, (t) => ({ thing: t > 3 && t < 6 ? [20 + (t - 3) * 70, 70] : null }));
const pile = Array.from({ length: 7 }, (_, i) => ({ rel: `assets/clip-${i + 2}.mp4`, seconds: 9, taken: `clip-${i + 2}.mp4`, survey: i % 3 === 1 ? lively : still }));
await check('everything is shown once before anything is shown twice, and nothing twice in a row', () => {
  const shots = arrange(pile, slots);
  assert.equal(shots.length, slots.length);
  assert.equal(new Set(shots.map(({ rel }) => rel)).size, 7);
  shots.slice(1).forEach(({ rel }, i) => assert.notEqual(rel, shots[i].rel));
  shots.forEach(({ from, duration }) => assert.ok(from >= 0 && from + duration <= 9.01));
});
await check('after the opening the order it was filmed in is kept', () => {
  const few = arrange(pile, slotsFor(16, 'even', null)).map(({ rel }) => Number(/\d+/.exec(rel)[0]));
  const swaps = few.slice(2).filter((n, i) => n < few[i + 1]).length;
  assert.ok(swaps <= 1, few.join(' '));
});
await check('it opens with the strongest moment, wherever that was filmed', () => {
  const show = looked(9, (t) => ({ thing: [20 + ((t * 60) % 200), 70 + Math.sin(t * 2) * 30] }));
  const late = pile.map((one, i) => (i === 5 ? { ...one, survey: { ...show, draw: show.draw.map(() => 0.9) } } : one));
  const shots = arrange(late, slots);
  assert.equal(shots[0].rel, late[5].rel, shots.map(({ rel }) => rel).join(' '));
  assert.notEqual(shots[1].rel, shots[0].rel);
});
await check('clip 10 comes after clip 9', () => {
  const [first] = arrange([{ ...pile[0], rel: 'a10', taken: 'P10.mp4' }, { ...pile[0], rel: 'a9', taken: 'P9.mp4' }], [{ start: 0, duration: 2, loud: 0.5 }, { start: 2, duration: 2, loud: 0.5 }]);
  assert.equal(first.rel, 'a9');
});
await check('what the person picked is what is shown', () => {
  const shots = arrange(pile, slots.slice(0, 3), [{ rel: 'assets/clip-5.mp4', at: 4 }, { rel: 'assets/clip-2.mp4', at: 6 }, { rel: 'assets/clip-3.mp4', at: 2 }]);
  assert.deepEqual(shots.map(({ rel }) => rel), ['assets/clip-5.mp4', 'assets/clip-2.mp4', 'assets/clip-3.mp4']);
  shots.forEach(({ from, duration }, i) => assert.ok(from <= [4, 6, 2][i] && from + duration >= [4, 6, 2][i]));
});

await check('wind on the microphone, water and silence are told apart', () => {
  const rate = 8000;
  const noise = Float32Array.from({ length: rate * 6 }, () => (chance() - 0.5) * 0.4);
  let held = 0;
  const wind = noise.map((value) => (held += (value * 6 - held) * 0.03));
  const wave = noise.map((value, i) => value * (i > rate * 4 && i < rate * 5 ? 1 : 0.15));
  assert.match(soundInWords(heardIn(wind, rate)), /rumbling/);
  assert.match(soundInWords(heardIn(wave, rate)), /rushing, swells at 4\.\d s/);
  assert.equal(soundInWords(heardIn(new Float32Array(rate * 3), rate)), 'silent');
});

// A real file with a shaking picture, its frames built on each other the way phones write them. Steadying once drew into
// frames the decoder still needed.
const room = mkdtempSync(path.join(tmpdir(), 'rout-rushes-'));
const ffmpeg = (...args) => spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { windowsHide: true, maxBuffer: 1e9 });
try {
  const [raw, steady] = ['raw.mp4', 'steady.mp4'].map((name) => path.join(room, name));
  const still = path.resolve('resources/motion/craft/stock/park.webp');
  ffmpeg('-loop', '1', '-framerate', '50', '-i', still, '-t', '3', '-vf', "scale=1400:-2,crop=1280:640:x='60+9*sin(n*0.9)+5*sin(n*1.7)':y='30+8*sin(n*1.1)+4*sin(n*0.6)'", '-c:v', 'libx265', '-preset', 'fast', '-crf', '20', '-x265-params', 'log-level=none', '-pix_fmt', 'yuv420p', raw);
  const film = { own: (...parts) => path.join(room, ...parts) };
  await treat(film, raw, steady, { steady: true });
  const restless = (file) => {
    const data = ffmpeg('-i', file, '-vf', `fps=${RATE},scale=${width}:${height}:flags=area:out_range=pc,format=yuv420p`, '-f', 'rawvideo', '-').stdout;
    const looker = new Looker();
    for (let at = 0; at + FRAME <= data.length; at += FRAME) {
      looker.take(data.subarray(at, at + FRAME));
    }
    return looker.done().shaky;
  };
  const [before, after] = [restless(raw), restless(steady)];
  await check('a shot that was steadied is steadier, and whole', () => assert.ok(before > 1.5 && after < 0.3, `${before} before, ${after} after`));
} finally {
  rmSync(room, { recursive: true, force: true });
}
console.log(`\n${passed} checks passed`);
