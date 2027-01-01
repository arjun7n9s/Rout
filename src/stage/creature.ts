// Any thing can wake up: a battery, a coin, a satellite, a logo. It gets thin arms with gloves, legs with shoes, two eyes and a
// mouth, and acts like the host does, with the same poses. Until it wakes it is only what it was: it stands on the ground and
// nobody suspects anything.
import { Group, Mesh, type MeshPhysicalMaterial, type Object3D, Quaternion, SphereGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { type Act, type Acting, acting, arrived } from './acting';
import type { Host } from './host';
import { bent, FaceBody, HandBody, Hose, jointOf, LARGE } from './limbs';

export interface CreatureLook {
  /** How long its legs are, as a share of how high the thing is. */
  legs: number;
  arms: boolean;
  /** When it wakes up. */
  wakes: number;
  /** How high its face is on it, 0 to 1, and how large: 1 fits the thing. */
  face: number;
  big: number;
  /** limb, glove, shoe, eyes. */
  colors: Record<string, string>;
  acts: Act[];
  you?: (time: number) => [number, number, number];
}

type Stuff = (name: string, color: string) => MeshPhysicalMaterial;
const COLORS: Record<string, string> = { limb: '#17181c', glove: '#fbf7ee', shoe: '#d8452f', eyes: '#15120f' };
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** size: how large the thing is, in metres. round: its front bulges like that of a ball. What stands in seat goes where its body goes. */
export function creatureOf(look: CreatureLook, size: Vector3, round: boolean, stuff: Stuff): Host & { seat: Group; high: number } {
  const color = (name: string): MeshPhysicalMaterial => stuff('matte', look.colors[name] || COLORS[name]);
  const [limb, glove, shoe, eyes] = ['limb', 'glove', 'shoe', 'eyes'].map(color);
  // Everything in here is in shares of how high it is when it stands on its legs.
  const high = size.y * (1 + look.legs);
  const [wide, tall, deep, leg] = [size.x / high, size.y / high, size.z / high, (size.y * look.legs) / high];
  const group = new Group();
  const parts = new Map<string, Object3D>();
  const named = (name: string, node: Object3D): Object3D => {
    parts.set(name, node);
    node.name = name;
    node.matrixAutoUpdate = false;
    group.add(node);
    return node;
  };
  const tube = (count: number): Hose => {
    const hose = new Hose(count, 12);
    group.add(Object.assign(new Mesh(hose.geometry, limb), { frustumCulled: false }));
    return hose;
  };
  const body = named('body', new Group());
  const seat = new Group();
  // The thing keeps its own metres in here.
  seat.scale.setScalar(1 / high);
  body.add(seat);

  const [w, h, d] = [wide / 2, tall / 2, deep / 2];
  const face = new Group();
  body.add(face);
  const scale = (Math.min(wide, tall) / 0.27) * look.big;
  const features = new FaceBody(face, (x, y, facing) => {
    const up = (y - h) / h;
    if (!round) {
      facing.set(0, 0, 1);
      return d;
    }
    const z = Math.sqrt(Math.max(0.0001, 1 - clamp(x / w, -0.99, 0.99) ** 2 - clamp(up, -0.99, 0.99) ** 2));
    facing.set(x / w ** 2, (y - h) / h ** 2, (z * d) / d ** 2).normalize();
    return z * d;
  }, { eye: eyes, brow: null, light: stuff('matte', '#ffffff'), mouth: true }, scale, tall * look.face);

  const hands = look.arms ? ([0, 1] as const).map((which) => new HandBody(which, () => glove)) : [];
  hands.forEach((hand, which) => named(which ? 'right hand' : 'left hand', hand.node));
  const feet = ['left foot', 'right foot'].map((name) => {
    const foot = named(name, new Group());
    const egg = new Mesh(new SphereGeometry(1, 28, 20), shoe);
    egg.scale.set(0.046, 0.036, 0.075);
    egg.position.set(0, -0.016, 0.034);
    const sole = new Mesh(new RoundedBoxGeometry(0.086, 0.02, 0.148, 4, 0.009), glove);
    sole.position.set(0, -0.046, 0.034);
    foot.add(egg, sole);
    return foot;
  });
  const arms = look.arms ? [tube(22), tube(22)] : [];
  const legs = [tube(18), tube(18)];
  /** Hands and feet are as large as they look good on it. */
  const fits = clamp(Math.max(wide, tall) * 1.15, 0.62, 1.15);

  let plan: Acting | null = null;
  const put = (time: number, now: ReturnType<Acting['at']>): void => {
    // It grows out of the ground with its legs, all at once, and a little too far.
    const awake = look.wakes <= 0 ? 1 : arrived(time - look.wakes, 0.13);
    const there = clamp(awake, 0, 1);
    for (const node of [...arms, ...legs].map(({ geometry }) => geometry)) {
      node.setDrawRange(0, there > 0.02 ? Infinity : 0);
    }
    const turn = new Quaternion().slerpQuaternions(now.chest, now.head, 0.45).slerp(new Quaternion(), 1 - there);
    const foot = new Vector3(now.hips.x, leg * awake + (now.hips.y - 0.486) * 0.6 * there, 0);
    body.position.copy(foot);
    body.quaternion.copy(turn);
    body.updateMatrix();
    features.put(now.face, now.looking, there);
    const inBody = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z).applyQuaternion(turn).add(foot);
    const back = now.chest.clone().invert();
    const reach = clamp(tall * 0.66, 0.26, 0.44);
    hands.forEach((hand, which) => {
      const side = which ? 1 : -1;
      const own = now.hands[which];
      // Where a person has his hand is beside the thing or in front of it, as far from it as from him.
      const from = own.at.clone().sub(now.neck).applyQuaternion(back);
      const aside = from.x * side;
      const at = own.exact
        ? own.at.clone()
        : inBody(side * (aside > 0.02 ? w + (aside - 0.05) * (reach / 0.34) : aside * 0.9 + w * 0.3), h + (from.y + 0.13) * (reach / 0.34), d * 0.75 + from.z * (reach / 0.34) * 0.8);
      const facing = turn.clone().multiply(back).multiply(own.turn);
      hand.node.position.copy(at);
      hand.node.quaternion.copy(facing);
      hand.node.scale.setScalar(Math.max(1e-3, fits * there));
      hand.node.updateMatrix();
      hand.put(own);
      const shoulder = inBody(side * w * 0.97, h * 0.98, 0);
      const wrist = new Vector3(0, -0.03 * LARGE * fits, 0).applyQuaternion(facing).add(at);
      const joint = jointOf(shoulder, wrist, reach / 2, reach / 2, own.elbow.clone().applyQuaternion(turn));
      const line = bent(shoulder, joint.at, shoulder.clone().lerp(wrist, there), 22, 0.95);
      const across = new Vector3(0, 0, 1).applyQuaternion(turn);
      arms[which].put(line, () => across, () => [0.0125 * fits, 0.0125 * fits]);
    });
    feet.forEach((node, which) => {
      const side = which ? 1 : -1;
      const own = now.feet[which];
      const spread = clamp(w * 0.55, 0.05, 0.16);
      const at = new Vector3(own.exact ? own.at.x : side * spread + (own.at.x - side * 0.07), own.at.y, own.at.z);
      node.position.copy(at).setY(at.y * fits + (1 - there) * 0);
      node.quaternion.copy(own.turn);
      node.scale.setScalar(Math.max(1e-3, fits * there));
      node.updateMatrix();
      const hip = inBody(side * spread * 0.9, 0.012, 0);
      const ankle = node.position.clone().add(new Vector3(0, 0.01, -0.004));
      const joint = jointOf(hip, ankle, leg * 0.56, leg * 0.56, now.knees[which]);
      legs[which].put(bent(hip, joint.at, ankle, 18, 0.95), () => new Vector3(0, 0, 1), () => [0.0135 * fits, 0.0135 * fits]);
    });
  };

  let [last, deep1] = ['', false];
  const planned = (): Acting => (plan ??= acting(look.acts, look.you));
  return {
    group,
    parts,
    seat,
    high,
    sign(time) {
      group.updateWorldMatrix(true, false);
      const awake = look.wakes <= 0 ? 1 : arrived(time - look.wakes, 0.13);
      return JSON.stringify([awake, planned().at(time, group.matrixWorld.clone().invert())], (_, value: unknown) => (typeof value === 'number' ? Math.round(value * 1e5) : value));
    },
    put(time) {
      if (deep1) {
        return;
      }
      group.updateWorldMatrix(true, false);
      const inward = group.matrixWorld.clone().invert();
      const key = `${time} ${inward.elements.join()}`;
      if (key === last) {
        return;
      }
      last = key;
      deep1 = true;
      try {
        put(time, planned().at(time, inward));
      } finally {
        deep1 = false;
      }
    },
  };
}
