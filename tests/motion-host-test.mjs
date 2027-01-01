// Somebody who tells it: he is in his pose on the word, stands still in it, reaches what he has to, and has something to do for
// what is said.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-host-test.mjs
import assert from 'node:assert/strict';
import { Matrix4, Object3D, Vector3 } from 'three';
import { acting, arrived, POSES, STANCES, talk } from '../src/stage/acting.ts';
import { creatureOf } from '../src/stage/creature.ts';
import { hostOf, HAIRS } from '../src/stage/host.ts';
import { jointOf } from '../src/stage/limbs.ts';
import { MeshPhysicalMaterial } from 'three';

let passed = 0;
function check(name, run) {
  run();
  passed++;
  console.log(`PASS  ${name}`);
}

const here = new Matrix4();
const pose = (at, name, more = {}) => ({ at, do: 'pose', name, ...more });
/** How far his hands and his head go between two moments. */
const moved = (one, a, b) => {
  const [first, second] = [one.at(a, here), one.at(b, here)];
  return Math.max(first.headAt.distanceTo(second.headAt), ...[0, 1].map((k) => first.hands[k].at.distanceTo(second.hands[k].at)));
};
/** Words with times, as somebody says them. */
const spoken = (text) => {
  let now = 0.2;
  return text.split(' ').map((word) => {
    const start = now;
    now += 0.14 + word.length * 0.06;
    const stop = now;
    now += /[.!?]$/.test(word) ? 0.4 : 0.03;
    return [word, start, stop];
  });
};

check('he is in his pose on the moment, after three frames', () => {
  const one = acting([pose(1, 'wide'), pose(2, 'think')]);
  assert.ok(moved(one, 0.5, 0.92) < 1e-9, 'nothing moves before');
  assert.ok(moved(one, 0.9, 1.03) > 0.15, 'then he is there');
  assert.ok(moved(one, 1.03, 1.9) < 0.03, 'and hardly goes too far');
});
check('a pose that is held is quite still', () => {
  const one = acting([pose(1, 'explain')]);
  assert.equal(moved(one, 1.5, 3.5), 0);
});
check('the spring goes a little too far and comes back', () => {
  const way = Array.from({ length: 60 }, (_, i) => arrived(i / 100, 0.085));
  assert.equal(way[0], 0);
  assert.ok(Math.max(...way) > 1.02 && Math.max(...way) < 1.1);
  assert.ok(Math.abs(way.at(-1) - 1) < 1e-3);
  assert.ok(way[9] > 0.95);
});
check('every pose can be taken, with either hand, in every way to stand', () => {
  for (const name of Object.keys(POSES)) {
    for (const hand of ['', 'left', 'right']) {
      for (const stance of STANCES) {
        const state = acting([{ at: -1, do: 'stand', name: stance, seat: 0.27 }, pose(0, name, { hand, to: () => [1.2, 0.5, 0.6] })]).at(1, here);
        for (const value of [...state.hips.toArray(), ...state.head.toArray(), ...state.headAt.toArray(), ...state.hands.flatMap((one) => [...one.at.toArray(), ...one.turn.toArray()]), ...state.feet.flatMap((one) => one.at.toArray())]) {
          assert.ok(Number.isFinite(value), `${name} ${hand} ${stance}`);
        }
        assert.ok(Math.abs(state.head.length() - 1) < 1e-6);
      }
    }
  }
});
check('the other hand does the same on the other side', () => {
  const [right, left] = ['right', 'left'].map((hand) => acting([pose(0, 'idea', { hand })]).at(1, here));
  assert.ok(Math.abs(right.hands[1].at.x + left.hands[0].at.x) < 1e-9);
  assert.ok(Math.abs(right.hands[1].at.y - left.hands[0].at.y) < 1e-9);
});
check('his arm gets as long as it has to', () => {
  const far = [-3, 0.4, 0.2];
  const state = acting([pose(0, 'grab', { to: () => far })]).at(1, here);
  assert.ok(state.hands[0].at.distanceTo(new Vector3(...far)) < 0.04, 'the hand on that side is there');
  const { stretch } = jointOf(new Vector3(), new Vector3(2, 0, 0), 0.17, 0.17, new Vector3(0, -1, 0));
  assert.ok(stretch > 5);
  const { at, stretch: none } = jointOf(new Vector3(), new Vector3(0.2, 0, 0), 0.17, 0.17, new Vector3(0, -1, 0));
  assert.equal(none, 1);
  assert.ok(Math.abs(at.length() - 0.17) < 1e-9 && at.y < 0, 'an elbow hangs down, and bones keep their length');
});
check('pointing is done from where he stands', () => {
  const state = acting([pose(0, 'point', { to: () => [3, 0.6, 0.4] })]).at(1, here);
  assert.ok(state.hands[1].at.distanceTo(state.neck) < 0.48);
  assert.ok(state.hands[1].at.x > 0.2);
});
check('he looks at what he points at, and then at you again', () => {
  const one = acting([pose(0, 'point', { to: () => [3, 0.9, 0.2] })]);
  const aside = (time) => new Vector3(0, 0, 1).applyQuaternion(one.at(time, here).head).x;
  assert.ok(aside(0.3) > 0.5);
  assert.ok(Math.abs(aside(1.2)) < 0.25);
});
check('he says with his hands what is said', () => {
  const words = spoken('There is no signal at all. So think about one tiny clock. Everything in the whole world needs it!');
  const made = talk({ at: 0, do: 'talk', words, until: 99, lively: 0.7 });
  const at = (name) => made.find((act) => act.name === name)?.at;
  const start = (word) => words.find(([text]) => text.startsWith(word))[1];
  assert.ok(Math.abs(at('no') - start('no')) < 1e-9);
  assert.ok(['think', 'small', 'one', 'wide'].filter((name) => at(name) !== undefined).length >= 3, made.map(({ name }) => name).join(' '));
  // Every pose begins with a word, never in the middle of one.
  made.slice(0, -1).forEach((act) => assert.ok(words.some(([, from]) => Math.abs(from - act.at) < 1e-9)));
  assert.equal(made.at(-1).name, 'rest');
});
check('he never does the same twice in a row, and nothing for too long', () => {
  const words = spoken(Array.from({ length: 12 }, (_, i) => `The signal leaves a satellite and travels down through the clouds to a phone number ${i}.`).join(' '));
  const made = talk({ at: 0, do: 'talk', words, until: 999, lively: 0.6 });
  made.slice(1).forEach((act, i) => {
    assert.notEqual(act.name, made[i].name);
    assert.ok(act.at - made[i].at < 3, `${act.at - made[i].at}`);
    assert.ok(act.at - made[i].at > 0.28);
  });
  assert.deepEqual(made, talk({ at: 0, do: 'talk', words, until: 999, lively: 0.6 }), 'always the same');
});
check('what somebody asked for is not talked over', () => {
  const words = spoken('Every satellite in the whole sky sends its time, all day and every night, to everybody in the world.');
  const { acts } = acting([pose(2, 'cheer'), { at: 0, do: 'talk', words, until: 99 }]);
  const mine = acts.filter((act) => act.do === 'pose' && !act.own);
  assert.equal(mine.length, 1);
  assert.ok(acts.filter((act) => act.own && act.do === 'pose').every(({ at }) => at < 1.67 || at > 2.74));
});
check('an unknown pose or face is named', () => {
  assert.throws(() => acting([pose(0, 'dance')]), /no pose called dance.*explain/);
  assert.throws(() => acting([{ at: 0, do: 'face', name: 'grim' }]), /no face called grim.*happy/);
});
check('he has a body: everything has a place, and his hands are where they say', () => {
  for (const hair of HAIRS) {
    const acts = [pose(1, 'wide')];
    const host = hostOf({ hair, top: 'tee', extras: ['glasses', 'headphones', 'headband', 'scarf', 'backpack'], colors: {}, acts }, () => new MeshPhysicalMaterial());
    const home = new Object3D();
    home.add(host.group);
    host.put(1.6);
    home.updateMatrixWorld(true);
    const at = new Vector3().setFromMatrixPosition(host.parts.get('right hand').matrixWorld);
    assert.ok(at.x > 0.3 && at.y > 0.6, `${hair} ${at.toArray()}`);
    host.group.traverse((node) => node.isMesh && node.geometry.attributes.position.array.forEach((value) => assert.ok(Number.isFinite(value), hair)));
    assert.equal(host.sign(2.5), host.sign(3.5), 'still is still');
    assert.notEqual(host.sign(0.5), host.sign(3.5));
  }
});

check('he walks step by step, and no foot slides', () => {
  const long = 1.5;
  const path = (time) => [Math.min(1, Math.max(0, time / long)) * 2, 0, 0];
  const one = acting([{ at: 0, do: 'walk', seconds: long, steps: 5, path }]);
  const rest = { at: (time) => one.at(time, new Matrix4().makeTranslation(-path(time)[0], 0, 0)) };
  const foot = (time, which) => rest.at(time).feet[which].at.x + path(time)[0];
  let [moved1, still] = [0, 0];
  for (let time = 0.15; time < long - 0.05; time += 0.02) {
    const [left, right] = [0, 1].map((which) => Math.abs(foot(time + 0.01, which) - foot(time, which)));
    // One of them stands while the other one is in the air.
    assert.ok(Math.min(left, right) < 1e-6, `${time}: ${left} ${right}`);
    still += Math.min(left, right);
    moved1 += Math.max(left, right);
  }
  assert.ok(moved1 > 0.9 && still < 1e-4);
  assert.ok(Math.abs(foot(long + 0.6, 0) - 2) < 0.1 && Math.abs(foot(long + 0.6, 1) - 2) < 0.1, 'then he stands there');
  assert.equal(JSON.stringify(rest.at(long + 1).hips), JSON.stringify(rest.at(long + 2).hips));
});
check('a thing is only a thing until it wakes up, and then stands on its own legs', () => {
  const size = new Vector3(0.44, 0.84, 0.44);
  const made = creatureOf({ legs: 0.42, arms: true, wakes: 1, face: 0.6, big: 1, colors: {}, acts: [pose(3, 'cheer')] }, size, false, () => new MeshPhysicalMaterial());
  const home = new Object3D();
  made.group.scale.setScalar(made.high);
  home.add(made.group);
  const thing = new Object3D();
  made.seat.add(thing);
  const at = (time, node = thing) => {
    made.put(time);
    home.updateMatrixWorld(true);
    return new Vector3().setFromMatrixPosition(node.matrixWorld);
  };
  assert.ok(at(0.5).length() < 1e-9, 'it stands where it stood');
  assert.ok(Math.abs(new Vector3().setFromMatrixScale(thing.matrixWorld).y - 1) < 1e-9, 'and is as large as it was');
  assert.ok(Math.abs(at(2.5).y - 0.42 * 0.84) < 0.02, 'its legs are as long as they should be');
  assert.ok(at(3.5, made.parts.get('right hand')).y > 1, 'it cheers');
  made.group.traverse((node) => node.isMesh && node.geometry.attributes.position.array.forEach((value) => assert.ok(Number.isFinite(value))));
  assert.notEqual(made.sign(0.9), made.sign(1.05));
});

console.log(`${passed} passed`);
