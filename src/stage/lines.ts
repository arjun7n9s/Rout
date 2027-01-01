// Lines in space: an arrow from one thing to another, blood in a vessel, a signal in a wire, the orbit of a moon. A line
// goes through points that may move, draws itself, and something can run along it.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, NormalBlending, ShaderMaterial, Vector3 } from 'three';

export const MOST_POINTS = 200;
const [LONG, ROUND] = [260, 12];

let tube: BufferGeometry | null = null;
/** A tube that isn't bent yet: how far along each corner is, and on which side. */
function straight(): BufferGeometry {
  if (!tube) {
    const places: number[] = [];
    const order: number[] = [];
    for (let i = 0; i <= LONG; i++) {
      for (let k = 0; k <= ROUND; k++) {
        places.push(i / LONG, (k / ROUND) * Math.PI * 2, 0);
        if (i < LONG && k < ROUND) {
          const a = i * (ROUND + 1) + k;
          order.push(a, a + 1, a + ROUND + 1, a + 1, a + ROUND + 2, a + ROUND + 1);
        }
      }
    }
    tube = new BufferGeometry();
    tube.setAttribute('position', new BufferAttribute(new Float32Array(places), 3));
    tube.setIndex(order);
  }
  return tube;
}

export interface LineLook {
  color: string;
  /** How thick, in metres. */
  thick: number;
  /** An arrow's head at its end. */
  arrow: boolean;
  /** 0 is lit like a cord, 1 shines by itself. */
  glow: number;
  /** So many things run along it at once, and how long each is. */
  dots: number;
  /** It closes: the last point leads to the first. */
  ring: boolean;
}

export interface LineNow {
  points: Array<[number, number, number]>;
  /** It is there from one share of its way to another. */
  from: number;
  to: number;
  /** How far what runs along it has come: 1 is once all the way. */
  run: number;
  thick: number;
  light: number;
}

export interface Line {
  mesh: Mesh;
  put: (now: LineNow) => void;
}

/** Makes a line. Its shape comes with every moment: the points it goes through. */
export function lineOf({ color, thick, arrow, glow, dots, ring }: LineLook): Line {
  const points = Array.from({ length: MOST_POINTS }, () => new Vector3());
  const uniforms = {
    points: { value: points }, count: { value: 2 }, ring: { value: ring ? 1 : 0 }, from: { value: 0 }, to: { value: 1 }, run: { value: 0 }, dots: { value: dots },
    thick: { value: thick }, head: { value: arrow ? 1 : 0 }, length1: { value: 1 }, color: { value: new Color(color) }, glow: { value: glow }, light: { value: 1 },
  };
  const material = new ShaderMaterial({
    uniforms,
    defines: { MOST: MOST_POINTS },
    vertexShader: `uniform vec3 points[MOST]; uniform float count, ring, from, to, thick, head, length1, dots, run; varying float along, dot1; varying vec3 normalAt, seenAt;
      vec3 pointAt(float i) { int n = int(count + .5), k = int(floor(i + .5)); return points[ring > .5 ? (k + n) % n : clamp(k, 0, n - 1)]; }
      vec3 curve(float u) {
        float parts = ring > .5 ? count : count - 1.; float x = clamp(u, 0., .99999) * parts; float i = floor(x), t = x - i;
        vec3 b = pointAt(i), c = pointAt(i + 1.);
        vec3 a = ring < .5 && i < .5 ? 2. * b - c : pointAt(i - 1.), d = ring < .5 && i > parts - 1.5 ? 2. * c - b : pointAt(i + 2.);
        return .5 * (2. * b + (c - a) * t + (2. * a - 5. * b + 4. * c - d) * t * t + (3. * b - a - 3. * c + d) * t * t * t);
      }
      void main() {
        float share = position.x, turn = position.y;
        float u = mix(from, to, share);
        vec3 here = curve(u), way = normalize(curve(min(1., u + .002)) - curve(max(0., u - .002)) + vec3(1e-6));
        // Round it is wherever one looks from, so its sides are taken from there: nothing twists when the line turns upwards.
        vec3 across = cross(way, normalize((inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz - here));
        vec3 side = normalize(dot(across, across) > .0004 ? across : cross(way, vec3(.31, .86, .4)));
        vec3 up = cross(side, way);
        vec3 out1 = side * cos(turn) + up * sin(turn);
        float gone = (1. - share) * (to - from) * length1;
        float wide = thick * .5;
        // Its ends are round, and an arrow's head is four times as wide as the line.
        float tip = thick * 6.;
        // A closed ring has none.
        if (ring < .5 || to - from < .999) {
          wide *= head > .5 ? (gone < tip ? 4.4 * gone / tip : 1.) : sqrt(clamp(gone / wide, 0., 1.));
          wide *= sqrt(clamp(share * (to - from) * length1 / (thick * .5), 0., 1.));
        }
        dot1 = 0.;
        if (dots > 0.) {
          // A round drop with a tail of light behind it, never shorter than the tube can show.
          float room = length1 / dots, away = (fract(u * dots - run * dots) - .5) * room;
          float drop = exp(-pow(away / max(thick * 1.5, length1 * (to - from) / 110.), 2.));
          dot1 = max(drop, away < 0. ? .9 * exp(away / (.14 * room)) : 0.); wide *= 1. + drop;
        }
        if (to - from < .0005) wide = 0.;
        along = u; normalAt = normalMatrix * out1;
        vec4 at = modelViewMatrix * vec4(here + out1 * wide, 1.); seenAt = -at.xyz;
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `uniform vec3 color; uniform float glow, light, dots; varying float along, dot1; varying vec3 normalAt, seenAt;
      void main() {
        vec3 n = normalize(normalAt); float up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz).y * n.y;
        float shade = mix(.58 + .42 * smoothstep(-.6, .8, n.y) + .12 * n.z, 1. + .5 * pow(max(0., n.z), 2.), glow);
        vec3 c = color * shade * (dots > 0. ? mix(.5, 1.9, dot1) : 1.) * light;
        gl_FragColor = vec4(c, 1.);
      }`,
    side: DoubleSide,
    blending: NormalBlending,
  });
  const mesh = new Mesh(straight(), material);
  mesh.frustumCulled = false;
  return {
    mesh,
    put(now) {
      // More points than fit: as many of them as do, from its first to its last.
      const all = now.points;
      const shown = all.length > MOST_POINTS ? Array.from({ length: MOST_POINTS }, (_, i) => all[Math.round((i * (all.length - 1)) / (MOST_POINTS - 1))]) : all;
      shown.forEach(([x, y, z], i) => points[i].set(x, y, z));
      uniforms.count.value = Math.max(2, shown.length);
      uniforms.length1.value = shown.reduce((sum, _, i) => sum + (i ? points[i].distanceTo(points[i - 1]) : 0), 0) || 1e-3;
      uniforms.from.value = Math.min(1, Math.max(0, now.from));
      uniforms.to.value = Math.min(1, Math.max(0, now.to));
      uniforms.run.value = now.run;
      uniforms.thick.value = now.thick;
      uniforms.light.value = now.light;
    },
  };
}

export { AdditiveBlending };
