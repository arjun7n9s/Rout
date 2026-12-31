// Flat things made solid: outlines read from pixels, sharp corners, holes, and fronts that are closed all the way.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-solid-test.mjs
import assert from 'node:assert/strict';
import { solid, trace } from '../src/stage/outline.ts';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}

const inside = (loop, x, y) => {
  let on = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [[ax, ay], [bx, by]] = [loop[i], loop[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) {
      on = !on;
    }
  }
  return on;
};
/** Draws shapes the way a canvas does, with soft edges. A shape in a shape is a hole. */
const draw = (shapes, width, height, fine = 4) =>
  Float32Array.from({ length: width * height }, (_, i) => {
    let much = 0;
    for (let k = 0; k < fine * fine; k++) {
      const [x, y] = [(i % width) + ((k % fine) + 0.5) / fine - 0.5, Math.floor(i / width) + (Math.floor(k / fine) + 0.5) / fine - 0.5];
      much += shapes.reduce((on, loop) => on !== inside(loop, x, y), false) ? 1 : 0;
    }
    return much / fine / fine;
  });
const circle = (x, y, r) => Array.from({ length: 90 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 45), y + r * Math.sin((i * Math.PI) / 45)]);
const area = (loop) => loop.reduce((sum, [x, y], i) => sum + (x * loop[(i + 1) % loop.length][1] - loop[(i + 1) % loop.length][0] * y) / 2, 0);
/** How much its front covers, and whether a part of it lies the wrong way round. */
const front = (made) => {
  const { start, count } = made.groups[0];
  const { array } = made.attributes.position;
  let [covered, turned] = [0, 0];
  for (let i = start; i < start + count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => array.slice((i + k) * 3, (i + k) * 3 + 3));
    const much = ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    covered += a[2] > 0 ? much : 0;
    turned += a[2] > 0 && much < 0 ? 1 : 0;
  }
  return { covered, turned };
};

const N = [[20, 20], [70, 20], [170, 180], [170, 20], [220, 20], [220, 260], [170, 260], [70, 100], [70, 260], [20, 260]];
check('a letter keeps its corners', () => {
  const [piece] = trace(draw([N], 240, 280), 240, 280);
  assert.equal(piece.outside.length, N.length);
  for (const [x, y] of N) {
    assert.ok(piece.outside.some(([px, py]) => Math.hypot(px - x, 280 - py - y) < 1.6), `${x} ${y}`);
  }
});
check('a hole stays a hole', () => {
  const pieces = trace(draw([circle(100, 100, 80), circle(100, 100, 40)], 200, 200), 200, 200);
  assert.deepEqual([pieces.length, pieces[0].holes.length], [1, 1]);
  assert.ok(Math.abs(area(pieces[0].outside) + area(pieces[0].holes[0]) - Math.PI * (80 ** 2 - 40 ** 2)) < 80);
});
check('pieces come from left to right', () => {
  const pieces = trace(draw([circle(150, 50, 30), circle(50, 50, 30), circle(100, 50, 12)], 200, 100), 200, 100);
  assert.deepEqual(pieces.map(({ outside }) => Math.round(outside.reduce((sum, [x]) => sum + x, 0) / outside.length / 10) * 10), [50, 100, 150]);
});
check('fronts are closed, with any bevel', () => {
  const star = Array.from({ length: 10 }, (_, i) => [150 + (i % 2 ? 30 : 140) * Math.sin((i * Math.PI) / 5), 150 - (i % 2 ? 30 : 140) * Math.cos((i * Math.PI) / 5)]);
  const stroke = [[10, 150], [120, 60], [290, 20], [130, 74], [20, 154]];
  for (const shape of [[N], [star], [stroke], [circle(150, 150, 130), circle(150, 150, 90)]]) {
    for (const piece of trace(draw(shape, 300, 300), 300, 300)) {
      const whole = area(piece.outside) + piece.holes.reduce((sum, hole) => sum + area(hole), 0);
      let before = whole * 1.02;
      for (const bevel of [0, 2, 5, 12]) {
        const { covered, turned } = front(solid(piece, 60, bevel, 300, 300));
        assert.equal(turned, 0);
        assert.ok(covered > 0 && covered <= before, `${covered} of ${whole} with ${bevel}`);
        before = covered;
      }
    }
  }
});

console.log(`\n${passed} passed`);
