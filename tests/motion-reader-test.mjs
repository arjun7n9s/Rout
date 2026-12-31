// What Rout reads on a picture, where it says it is, and what it thinks a phone loses.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-reader-test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aboutReading, aboutTemplate, linesOf, ownWords, placesOf, readPictures, readStills } from '../src/main/motion/reader.ts';

let passed = 0;
async function check(name, run) {
  const note = await run();
  passed++;
  console.log(`PASS  ${name}${note ? `  · ${note}` : ''}`);
}

const word = (text, x, y, height = 30) => ({ text, x, y, width: text.length * height * 0.55, height });
const line = (words, x, y, height) => {
  let at = x;
  return words.split(' ').map((text) => {
    const one = word(text, at, y, height);
    at += one.width + height * 0.4;
    return one;
  });
};
const page = (own, phone = []) => ({ width: 1920, height: 1080, read: [own, phone] });

await check('words are found where they are, in percent of the picture', () => {
  const [one] = placesOf(page([line('Write to Claude', 192, 540, 27), line('New folder', 960, 108, 27)]), 'new folder');
  assert.equal(one.text, 'New folder');
  assert.equal(one.part[0], 50);
  assert.equal(one.part[1], 10);
  assert.equal(one.part[3], 2.5);
});
await check('one letter read wrong is still the word', () => {
  assert.equal(placesOf(page([line('ptace the order', 100, 100)]), 'place').length, 1);
  assert.equal(placesOf(page([line('plate and cup', 100, 100)]), 'folder').length, 0);
});
await check('type counts as readable when the small picture still says it', () => {
  const lines = linesOf(page([line('One window for all', 100, 100, 90), line('collapse all folders', 100, 400, 14)], [line('One window for all', 100, 100, 90)]));
  assert.deepEqual(lines.map(({ phone }) => phone), [true, false]);
  assert.ok(lines[1].size > 14 && lines[1].size < 26);
});
await check('a scene knows its own words, from its page and its script', () => {
  const own = ownWords(`<template><style>#a { color: red }</style><h1 id="a">Code beside</h1><script>kit.say(tl, 'It simply works', 1)</script></template>`);
  assert.ok(own.includes('Code beside') && own.includes('It simply works'));
  assert.ok(!own.some((piece) => /color: red/.test(piece)));
});

const small = Array.from({ length: 14 }, (_, i) => line('tiny words nobody will read here', 200, 100 + i * 40, 11));
const still = (time, own, phone) => ({ time, lines: linesOf(page(own, phone)) });
await check('a whole screen nobody can read is named, with a way out', () => {
  const said = aboutReading([still(1, small, []), still(2, small, []), still(3, small, [])], []);
  assert.match(said, /Nobody can read the screen at 1 s, 2 s, 3 s/);
  assert.match(said, /kit\.lift/);
});
await check('a screen that is there for one moment is fine', () => {
  const near = [line('make the sunset warmer', 300, 500, 60)];
  assert.equal(aboutReading([still(1, small, []), still(2, near, near), still(3, near, near), still(4, near, near)], []), '');
});
await check("the scene's own type is named when it is too small", () => {
  const caption = [line('Code beside your agents', 200, 1000, 22)];
  const said = aboutReading([still(1, caption, []), still(2, caption, [])], ['Code beside your agents.']);
  assert.match(said, /Too small for a phone: “Code beside your agents”/);
  assert.equal(aboutReading([still(1, caption, []), still(2, caption, caption)], ['Code beside your agents.']), '');
});
await check('one word on a button is not the scene speaking', () => {
  assert.equal(aboutReading([still(1, [line('Agents', 200, 100, 14)], [])], ['Code beside your agents.']), '');
});

const titled = (time, words, x, y, height = 110) => still(time, [line(words, x, y, height)], [line(words, x, y, height)]);
await check('titles in the same place are a template', () => {
  const said = aboutTemplate([titled(1, 'Your agents', 90, 80), titled(3, 'Your browser', 92, 84), titled(5, 'Your code', 90, 80), titled(7, 'One window', 900, 500)], 1920, 1080);
  assert.match(said, /“Your agents”, “Your browser”, “Your code” stand in the same place/);
  assert.ok(!/One window/.test(said));
});
await check('each in its own place is a film, and captions stay where they are', () => {
  assert.equal(aboutTemplate([titled(1, 'Your agents', 90, 80), titled(3, 'Your browser', 1100, 700), titled(5, 'Your code', 500, 400)], 1920, 1080), '');
  assert.equal(aboutTemplate([titled(1, 'they walked', 700, 900), titled(3, 'to the edge', 700, 900), titled(5, 'and looked down', 700, 900)], 1920, 1080), '');
});

const room = mkdtempSync(join(tmpdir(), 'rout-reader-'));
const drawn = join(room, 'type.png');
const draw = `Add-Type -AssemblyName System.Drawing
$b = New-Object System.Drawing.Bitmap 1920, 1080; $g = [System.Drawing.Graphics]::FromImage($b)
$g.TextRenderingHint = 'AntiAlias'; $g.Clear([System.Drawing.Color]::FromArgb(6, 28, 22))
$g.DrawString('Every agent in one window', (New-Object System.Drawing.Font 'Segoe UI', 60, 'Bold', 'Pixel'), [System.Drawing.Brushes]::White, 200, 200)
$g.DrawString('and a line far too small for a phone', (New-Object System.Drawing.Font 'Segoe UI', 18, 'Regular', 'Pixel'), [System.Drawing.Brushes]::White, 200, 700)
$b.Save('${drawn}')`;
spawnSync('powershell.exe', ['-NoProfile', '-Command', draw], { windowsHide: true });
const [seen] = await readPictures([{ path: drawn, wide: [0] }]);
if (seen) {
  await check('Windows reads a real picture', () => {
    const [found] = placesOf(seen, 'one window');
    assert.ok(found && Math.abs(found.part[1] - 20) < 3, JSON.stringify(found));
    return found.part.join(', ');
  });
  await check('and a phone loses the small line only', async () => {
    const [{ lines }] = await readStills([{ path: drawn.replaceAll('\\', '/'), time: 1 }]);
    assert.deepEqual(lines.map(({ phone }) => phone), [true, false], JSON.stringify(lines));
  });
} else {
  console.log('SKIP  this Windows has no reader for pictures');
}
rmSync(room, { recursive: true, force: true });
console.log(`\n${passed} checks passed`);
