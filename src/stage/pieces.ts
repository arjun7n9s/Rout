// What a model is made of. Models from elsewhere come with the names their programs gave them, with the ground they were
// photographed on, or all in one piece. Here they get parts a film can speak of, and break into pieces when it wants that.
import { Box3, BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, type Object3D, type SkinnedMesh, Vector3 } from 'three';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';

/** Names programs give, which say nothing about the thing. */
const WRAPPED = /^([\d\W]*default[\d\W]*|sketchfab_?model|root_?(node|joint)?|gltf_?(scene_?root_?node|created.*)|armature|scene|collada.*|object[_ ]?\d*|(default|lambert|phong|blinn|standard(surface)?|initialshadinggroup|wire)[_ ]?\w*|(material|mat|tex|texture)?[._ ]?#?\d*|[0-9a-f]{20,}\S*|\S*\.(fbx|obj|dae|3ds|blend|glb|gltf|stl|abc|max|m[ab])(\S*cleaner\S*)?|\W*)$/i;
/** Names that are only the shape somebody began with. Better than nothing, but not by much. */
const PLAIN = /^(mesh|node|group|null|untitled|model|geo|p?(cube|cylinder|sphere|plane|circle|torus|cone|disc|pipe|box)|poly(surface|mesh)?|nurbs\w*|beziercurve|line|rectangle|retopo\w*|extrude|loft|shape|icosphere|ico|grid|curve|path|text)[._ ]?\w{0,4}$/i;

/** A name as one would say it: no numbers a program put behind it, no "low", no underscores. */
export function sayable(name: string): string {
  if (WRAPPED.test(name.trim())) {
    return '';
  }
  const plain = name
    .replace(/_\d+$/, '')
    .replace(/[._ ]0\d\d$/, '')
    .replace(/^(low|high|lp|hp|sm)[_ ]/i, '')
    .replace(/[._ -]?(low(poly)?|high(poly)?|lod\d|geo(metry)?|mesh|grp|group|sm|lp|hp|blinn|lambert|mat(erial)?)(?=$|[._ -]\d*$)/gi, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return WRAPPED.test(plain) ? '' : plain;
}
export const isPlain = (name: string): boolean => PLAIN.test(name);

const named = (node: Object3D): string => (node.userData.name as string | undefined) ?? node.name;

/**
 * The parts of a model by names a film can use, and under which other names the same are known. A mesh without a name of its
 * own belongs to the group it lies in; without that it goes by what it is made of.
 */
export function partsOf(scene: Object3D): { parts: Map<string, Object3D>; also: Map<string, string> } {
  const meshes: Mesh[] = [];
  scene.traverse((node) => {
    if ((node as Mesh).isMesh) {
      meshes.push(node as Mesh);
    }
  });
  const nodes: Array<[node: Object3D, name: string]> = [];
  const said = new Map<Object3D, string>();
  /** Exporters call what has one material "door_steel_0" when it hangs in "door". If that is all there is, it is the door. */
  const ownName = (node: Object3D): string => {
    const raw = named(node);
    let home = node.parent;
    while (home && home !== scene && !sayable(named(home))) {
      home = home.parent;
    }
    const above = home && home !== scene ? named(home) : '';
    if (!above || !raw.startsWith(`${above}_`)) {
      const plain = sayable(raw);
      if (!isPlain(plain)) {
        return plain;
      }
      // "Cube.003" says nothing. What it is made of may say more.
      const stuffs = new Set<string>();
      node.traverse((below) => (below as Mesh).isMesh && [(below as Mesh).material].flat().forEach(({ name }) => stuffs.add(name)));
      const stuff = stuffs.size === 1 ? sayable([...stuffs][0]) : '';
      return stuff && !isPlain(stuff) && shared.get([...stuffs][0]) === countOf(node) ? stuff : plain;
    }
    const beside = (home as Object3D).children.filter((one) => named(one).startsWith(`${above}_`));
    return beside.length > 1 ? sayable(raw.slice(above.length + 1).replace(/_\d+$/, '')) : '';
  };
  /** How many meshes each material is on. One that is on all of them tells nothing apart. */
  const shared = new Map<string, number>();
  meshes.forEach(({ material }) => [material].flat().forEach(({ name }) => shared.set(name, (shared.get(name) ?? 0) + 1)));
  scene.traverse((node) => {
    const name = node === scene ? '' : ownName(node);
    // What holds nothing that can be seen is a bone, a lamp, a camera.
    let holds = false;
    node.traverse((below) => (holds ||= Boolean((below as Mesh).isMesh)));
    if (name && holds && !(node as { isBone?: boolean }).isBone) {
      said.set(node, name);
      nodes.push([node, name]);
    }
  });
  const inNamed = (node: Object3D | null): boolean => Boolean(node && node !== scene && (said.has(node) || inNamed(node.parent)));
  for (const mesh of meshes) {
    if (!inNamed(mesh)) {
      const stuff = [mesh.material].flat()[0]?.name ?? '';
      nodes.push([mesh, sayable(stuff) || 'piece']);
    }
  }
  // A group with one thing in it is that thing.
  const single = nodes.filter(([node, name]) => !nodes.some(([other, its]) => other !== node && its === name && isAbove(other, node) && countOf(other) === countOf(node)));
  // And a group with everything in it is the whole thing, not a part of it.
  const only = single.length > 2 ? single.filter(([node]) => countOf(node) < meshes.length || (node as Mesh).isMesh) : single;
  // "Royal typewriter buttons", "royal typewriter tape": what they all begin with is the name of the thing.
  const firsts = new Map<string, number>();
  only.forEach(([, name]) => name.split(' ').forEach((_, i, words) => i && firsts.set(words.slice(0, i).join(' '), (firsts.get(words.slice(0, i).join(' ')) ?? 0) + 1)));
  const shorter = (name: string): string => {
    const words = name.split(' ');
    for (let i = words.length - 1; i > 0; i--) {
      if ((firsts.get(words.slice(0, i).join(' ')) ?? 0) >= 3 && /[a-z]{3}/.test(words.slice(i).join(' '))) {
        return words.slice(i).join(' ');
      }
    }
    return name;
  };
  const parts = new Map<string, Object3D>();
  const also = new Map<string, string>();
  for (const [node, full] of only) {
    const name = shorter(full);
    let called = name;
    for (let n = 2; parts.has(called); n++) {
      called = `${name} ${n}`;
    }
    parts.set(called, node);
    for (const other of [node.name, named(node)]) {
      if (other && other !== called && !also.has(other)) {
        also.set(other, called);
      }
    }
  }
  return { parts, also };
}
const isAbove = (high: Object3D, low: Object3D): boolean => {
  for (let node = low.parent; node; node = node.parent) {
    if (node === high) {
      return true;
    }
  }
  return false;
};
const countOf = (node: Object3D): number => {
  let count = 0;
  node.traverse((below) => (count += Number(Boolean((below as Mesh).isMesh))));
  return count;
};

/** Meshes that are only the ground a model was shown on: flat, at its foot, and much wider than the rest. */
export function groundsIn(scene: Object3D): Mesh[] {
  const meshes: Array<{ mesh: Mesh; box: Box3; size: Vector3 }> = [];
  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    if ((node as Mesh).isMesh && !(node as SkinnedMesh).isSkinnedMesh) {
      const box = new Box3().setFromObject(node);
      meshes.push({ mesh: node as Mesh, box, size: box.getSize(new Vector3()) });
    }
  });
  const all = meshes.reduce((sum, { box }) => sum.union(box), new Box3());
  const whole = all.getSize(new Vector3());
  return meshes
    .filter(({ mesh, box, size }) => {
      const rest = meshes.filter((other) => other.mesh !== mesh).reduce((sum, other) => sum.union(other.box), new Box3());
      const other = rest.isEmpty() ? null : rest.getSize(new Vector3());
      const flat = size.y < 0.012 * Math.max(size.x, size.z) || (size.y < 0.04 * Math.max(size.x, size.z) && /plane|ground|floor|backdrop|base ?plate/i.test(named(mesh)));
      return other !== null && flat && box.max.y < all.min.y + 0.12 * whole.y && size.x * size.z > 2.2 * Math.max(1e-9, other.x * other.z);
    })
    .map(({ mesh }) => mesh);
}

/** Triangles of a geometry that hang together, as lists of their numbers. Corners at the same place count as one. */
function islandsOf(geometry: BufferGeometry): number[][] {
  const place = geometry.attributes.position as BufferAttribute;
  const index = geometry.index;
  const count = (index?.count ?? place.count) / 3;
  geometry.computeBoundingBox();
  const fine = (geometry.boundingBox as Box3).getSize(new Vector3()).length() / 20000 || 1e-6;
  const spots = new Map<string, number>();
  const spotOf = new Int32Array(place.count);
  for (let i = 0; i < place.count; i++) {
    const key = `${Math.round(place.getX(i) / fine)},${Math.round(place.getY(i) / fine)},${Math.round(place.getZ(i) / fine)}`;
    const known = spots.get(key);
    spotOf[i] = known ?? spots.size;
    if (known === undefined) {
      spots.set(key, spots.size);
    }
  }
  const head = Int32Array.from({ length: spots.size }, (_, i) => i);
  const find = (i: number): number => {
    let at = i;
    while (head[at] !== at) {
      head[at] = head[head[at]];
      at = head[at];
    }
    return at;
  };
  const corner = (triangle: number, k: number): number => spotOf[index ? index.getX(triangle * 3 + k) : triangle * 3 + k];
  for (let t = 0; t < count; t++) {
    const a = find(corner(t, 0));
    head[find(corner(t, 1))] = a;
    head[find(corner(t, 2))] = a;
  }
  const islands = new Map<number, number[]>();
  for (let t = 0; t < count; t++) {
    const root = find(corner(t, 0));
    const list = islands.get(root);
    if (list) {
      list.push(t);
    } else {
      islands.set(root, [t]);
    }
  }
  return [...islands.values()];
}

/** A geometry with only some triangles of another. */
function some(geometry: BufferGeometry, triangles: number[]): BufferGeometry {
  const made = new BufferGeometry();
  const index = geometry.index;
  const corners = triangles.flatMap((t) => [0, 1, 2].map((k) => (index ? index.getX(t * 3 + k) : t * 3 + k)));
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const { itemSize, normalized } = attribute as BufferAttribute;
    const from = attribute as BufferAttribute;
    const values = new Float32Array(corners.length * itemSize);
    corners.forEach((corner, i) => {
      for (let k = 0; k < itemSize; k++) {
        values[i * itemSize + k] = from.getComponent(corner, k);
      }
    });
    made.setAttribute(name, new BufferAttribute(values, itemSize, normalized && false));
  }
  return made;
}

const boxOfTriangles = (geometry: BufferGeometry, triangles: number[], to: Matrix4): Box3 => {
  const place = geometry.attributes.position as BufferAttribute;
  const box = new Box3();
  const spot = new Vector3();
  const step = Math.max(1, Math.floor(triangles.length / 400));
  for (let i = 0; i < triangles.length; i += step) {
    for (let k = 0; k < 3; k++) {
      box.expandByPoint(spot.fromBufferAttribute(place, geometry.index ? geometry.index.getX(triangles[i] * 3 + k) : triangles[i] * 3 + k).applyMatrix4(to));
    }
  }
  return box;
};

/**
 * Takes a model in one piece apart where nothing holds it together: every screw and every plate is an island. Small ones go
 * with the larger one next to them, so that there are at most so many. They are called piece 1 and so on, the largest first.
 */
export function pullPieces(scene: Object3D, most: number): void {
  scene.updateMatrixWorld(true);
  const into = scene.matrixWorld.clone().invert();
  const all: Array<{ mesh: Mesh; triangles: number[]; box: Box3; much: number }> = [];
  scene.traverse((node) => {
    const mesh = node as Mesh;
    if (mesh.isMesh && !(mesh as SkinnedMesh).isSkinnedMesh) {
      const to = into.clone().multiply(mesh.matrixWorld);
      for (const triangles of islandsOf(mesh.geometry)) {
        const box = boxOfTriangles(mesh.geometry, triangles, to);
        const size = box.getSize(new Vector3());
        all.push({ mesh, triangles, box, much: size.x * size.y + size.y * size.z + size.z * size.x });
      }
    }
  });
  all.sort((a, b) => b.much - a.much);
  const kept = all.slice(0, most).map((one) => ({ ...one, members: [one] }));
  const middle = new Vector3();
  for (const one of all.slice(most)) {
    one.box.getCenter(middle);
    const home = kept.reduce((best, other) => (other.box.distanceToPoint(middle) < best.box.distanceToPoint(middle) ? other : best));
    home.members.push(one);
  }
  kept.forEach(({ members }, i) => {
    const piece = new Group();
    piece.name = `piece ${i + 1}`;
    for (const mesh of new Set(members.map((one) => one.mesh))) {
      const triangles = members.filter((one) => one.mesh === mesh).flatMap((one) => one.triangles);
      const made = new Mesh(some(mesh.geometry, triangles), mesh.material);
      made.applyMatrix4(into.clone().multiply(mesh.matrixWorld));
      piece.add(made);
    }
    scene.add(piece);
  });
  for (const mesh of new Set(all.map((one) => one.mesh))) {
    mesh.removeFromParent();
  }
}

/** One of the pieces something has broken into. */
export interface Shard {
  group: Group;
  /** Its middle and how far it reaches from there, in the thing's metres. */
  middle: Vector3;
  reach: number;
  /** Which way its biggest side looks. */
  flat: Vector3;
  chance: [number, number, number, number];
}

/** Always the same row of numbers between 0 and 1. */
export function dice(seed: number): () => number {
  let state = (seed * 2654435761) >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
}

/** Something with large flat sides breaks along their edges, and that looks like a toy. So they are made of more triangles first. */
function fineEnough(geometry: BufferGeometry, first: number, most: number, wanted: number): { geometry: BufferGeometry; first: number; number: number } {
  const count = Math.min(most, (geometry.index?.count ?? geometry.attributes.position.count) / 3 - first);
  if (count >= wanted || count < 1) {
    return { geometry, first, number: most };
  }
  const own = some(geometry, Array.from({ length: count }, (_, t) => first + t));
  own.computeBoundingBox();
  const size = (own.boundingBox as Box3).getSize(new Vector3()).length();
  const fine = new TessellateModifier(size / 14, 7).modify(own);
  return { geometry: fine, first: 0, number: Infinity };
}

/** Breaks meshes into so many shards, each what is nearest to one of so many points. Smaller where there is more to see. */
export function breakUp(meshes: Mesh[], count: number, holder: Object3D): Shard[] {
  const into = holder.matrixWorld.clone().invert();
  const chance = dice(count + 7);
  // What has several materials is taken one material at a time.
  const stuffs = meshes.flatMap((mesh) => (Array.isArray(mesh.material) && mesh.geometry.groups.length ? mesh.geometry.groups.map(({ start, count: much, materialIndex = 0 }) => ({ mesh, first: start / 3, number: much / 3, stuff: materialIndex })) : [{ mesh, first: 0, number: Infinity, stuff: 0 }]));
  const sources = stuffs.map(({ mesh, first, number: most, stuff }) => {
    const shape = fineEnough(mesh.geometry, first, most, count * 10);
    const place = shape.geometry.attributes.position as BufferAttribute;
    const { index } = shape.geometry;
    const to = into.clone().multiply(mesh.matrixWorld);
    const number = Math.min(shape.number, (index?.count ?? place.count) / 3 - shape.first);
    const middles = new Float32Array(number * 3);
    const areas = new Float32Array(number);
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    for (let t = 0; t < number; t++) {
      [a, b, c].forEach((spot, k) => {
        const corner = (shape.first + t) * 3 + k;
        spot.fromBufferAttribute(place, index ? index.getX(corner) : corner).applyMatrix4(to);
      });
      middles.set([(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3], t * 3);
      areas[t] = b.sub(a).cross(c.sub(a)).length() / 2;
    }
    return { mesh, stuff, geometry: shape.geometry, first: shape.first, to, number, middles, areas };
  });
  const whole = sources.reduce((sum, { areas }) => sum + areas.reduce((a, b) => a + b, 0), 0) || 1;
  const seeds: Vector3[] = [];
  for (let n = 0; n < count; n++) {
    let left = chance() * whole;
    search: for (const { number, middles, areas } of sources) {
      for (let t = 0; t < number; t++) {
        left -= areas[t];
        if (left <= 0) {
          seeds.push(new Vector3(middles[t * 3], middles[t * 3 + 1], middles[t * 3 + 2]));
          break search;
        }
      }
    }
  }
  const lists = seeds.map(() => new Map<(typeof sources)[number], number[]>());
  for (const source of sources) {
    for (let t = 0; t < source.number; t++) {
      const [x, y, z] = source.middles.subarray(t * 3, t * 3 + 3);
      let [best, near] = [0, Infinity];
      for (let s = 0; s < seeds.length; s++) {
        const far = (seeds[s].x - x) ** 2 + (seeds[s].y - y) ** 2 + (seeds[s].z - z) ** 2;
        if (far < near) {
          [best, near] = [s, far];
        }
      }
      const list = lists[best].get(source);
      if (list) {
        list.push(t);
      } else {
        lists[best].set(source, [t]);
      }
    }
  }
  return lists.flatMap((list) => {
    if (!list.size) {
      return [];
    }
    const group = new Group();
    const box = new Box3();
    // Which way its biggest side looks: on that it comes to lie.
    const flat = new Vector3(0, 1, 0);
    let most = 0;
    for (const [{ mesh, stuff, geometry, first, to, areas }, triangles] of list) {
      const own = triangles.map((t) => first + t);
      box.union(boxOfTriangles(geometry, own, to));
      const big = triangles.reduce((best, t) => (areas[t] > areas[best] ? t : best), triangles[0]);
      if (areas[big] > most) {
        most = areas[big];
        const { index } = geometry;
        const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(geometry.attributes.position as BufferAttribute, index ? index.getX((first + big) * 3 + k) : (first + big) * 3 + k).applyMatrix4(to));
        flat.copy(b.sub(a).cross(c.sub(a))).normalize();
      }
      const made = new Mesh(some(geometry, own), [mesh.material].flat()[stuff]);
      made.applyMatrix4(to);
      Object.assign(made, { castShadow: mesh.castShadow, receiveShadow: true });
      // What it was a part of: it is painted like that.
      Object.assign(made.userData, { of: mesh, stuff });
      group.add(made);
    }
    // Its middle is its origin: it turns round that.
    const middle = box.getCenter(new Vector3());
    const back = new Matrix4().makeTranslation(-middle.x, -middle.y, -middle.z);
    group.children.forEach((child) => child.applyMatrix4(back));
    return [{ group, middle, flat, reach: box.getSize(new Vector3()).length() / 2, chance: [chance(), chance(), chance(), chance()] as Shard['chance'] }];
  });
}
