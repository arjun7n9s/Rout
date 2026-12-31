// What can be set on a picture of the timeline, by hand or by the director: where the camera goes while it runs, its light
// and colours, and how it comes in. It's kept as numbers in the film's own page, and the kit (kit.shots) plays them, in
// the preview and in the finished film.

/** What the camera sees: the middle of it in percent of the picture, and how many times closer than the whole. */
export type Framing = [x: number, y: number, zoom: number];

export interface CameraMove {
  from: Framing;
  to: Framing;
  ease?: keyof typeof EASES;
  /** When it begins and how long it takes, in seconds of the clip. All of the clip if not given. */
  at?: number;
  for?: number;
}

/** How a move gets going and settles, by GSAP's names. */
export const EASES = {
  'sine.inOut': 'Soft',
  none: 'Even',
  'power3.out': 'Quick, then slow',
  'power2.in': 'Slow, then quick',
  'expo.inOut': 'All at once',
} as const;

export interface Look {
  /** One of LOOKS, and how much of it, 0 to 1. */
  name?: string;
  much?: number;
  /** From -1 to 1. */
  light?: number;
  contrast?: number;
  colour?: number;
  warm?: number;
  /** Its blacks, whites and a colour cast set right, by what was measured in it. */
  right?: Righted;
}

export interface Righted {
  curve: Array<[number, number]>;
  gains: number[];
  colour: number;
}

/** A look as numbers: a curve for red, green and blue, and before that how the three mix, row by row. */
export interface Grade {
  r: number[];
  g: number[];
  b: number[];
  mix: number[];
}

export type Side = 'left' | 'right' | 'up' | 'down';

/** How one picture becomes the next while both are there. */
export const JOINS = {
  dissolve: { name: 'Dissolve', about: 'Time passes', seconds: 0.7 },
  dip: { name: 'Through black', about: 'A chapter ends', seconds: 0.9 },
  whip: { name: 'Whip', about: 'The camera swings over', seconds: 0.4, sides: true },
  push: { name: 'Push', about: 'One shoves the other out', seconds: 0.55, sides: true },
  zoom: { name: 'Zoom through', about: 'Straight into the next place', seconds: 0.5 },
  flash: { name: 'Flash', about: 'A hit, a memory', seconds: 0.35 },
  iris: { name: 'Circle', about: 'It opens from the middle', seconds: 0.6 },
  panels: { name: 'Panels', about: 'Strips close over it', seconds: 0.65, sides: true },
  slash: { name: 'Slash', about: 'A blade cuts it in two', seconds: 0.9 },
  burn: { name: 'Light leak', about: 'The film runs out', seconds: 0.75, sides: true },
  blot: { name: 'Ink', about: 'Spots grow together', seconds: 0.8 },
  glitch: { name: 'Glitch', about: 'The signal breaks', seconds: 0.35 },
  blocks: { name: 'Blocks', about: 'It builds up out of tiles', seconds: 0.5 },
  column: { name: 'Column', about: 'A column turns it over', seconds: 0.7, sides: true },
  negative: { name: 'Negative', about: 'One beat, inside out', seconds: 0.2 },
  focus: { name: 'Out of focus', about: 'Into a thought', seconds: 0.7 },
} as const satisfies Record<string, { name: string; about: string; seconds: number; sides?: boolean }>;

export type JoinKind = keyof typeof JOINS;

export interface Join {
  how: JoinKind;
  dir?: Side;
}

export interface ShotPlan {
  move?: CameraMove;
  look?: Look;
  /** The look, worked out. */
  grade?: Grade;
  /** How it comes in, for as long as the one before is still there. */
  join?: Join;
}

type Curve = Array<[number, number]>;
interface Recipe {
  name: string;
  about: string;
  r: Curve;
  g: Curve;
  b: Curve;
  colour: number;
}
const all = (curve: Curve): Pick<Recipe, 'r' | 'g' | 'b'> => ({ r: curve, g: curve, b: curve });
/** A look that gives every lightness a colour of its own, from dark to light. The kit has the same ones (kit.tone). */
const scale = (stops: Array<[number, string]>): Pick<Recipe, 'r' | 'g' | 'b' | 'colour'> => {
  const part = (c: number): Curve => stops.map(([at, tone]) => [at, Math.round((parseInt(tone.slice(1 + c * 2, 3 + c * 2), 16) / 255) * 1000) / 1000]);
  return { r: part(0), g: part(1), b: part(2), colour: 0 };
};

export const LOOKS: Record<string, Recipe> = {
  warm: { name: 'Late sun', about: 'The hour before evening', r: [[0, 0.01], [0.25, 0.275], [0.5, 0.555], [0.75, 0.81], [1, 1]], g: [[0, 0], [0.25, 0.25], [0.5, 0.515], [0.75, 0.77], [1, 0.99]], b: [[0, 0.005], [0.25, 0.215], [0.5, 0.45], [0.75, 0.69], [1, 0.92]], colour: 1.08 },
  cinema: { name: 'Cinema', about: 'Cool shadows, warm skin', r: [[0, 0], [0.28, 0.205], [0.7, 0.75], [1, 1]], g: [[0, 0.01], [0.3, 0.295], [0.7, 0.715], [1, 0.985]], b: [[0, 0.065], [0.3, 0.345], [0.72, 0.65], [1, 0.92]], colour: 1.05 },
  vivid: { name: 'Vivid', about: 'Clear and strong', ...all([[0, 0], [0.25, 0.215], [0.5, 0.515], [0.75, 0.8], [1, 1]]), colour: 1.3 },
  faded: { name: 'Faded', about: 'An old print', r: [[0, 0.11], [0.5, 0.53], [1, 0.95]], g: [[0, 0.095], [0.5, 0.51], [1, 0.93]], b: [[0, 0.115], [0.5, 0.5], [1, 0.87]], colour: 0.72 },
  cold: { name: 'Cold', about: 'Winter, steel, morning', r: [[0, 0], [0.25, 0.215], [0.5, 0.455], [0.75, 0.71], [1, 0.95]], g: [[0, 0.005], [0.25, 0.245], [0.5, 0.505], [0.75, 0.765], [1, 0.99]], b: [[0, 0.03], [0.25, 0.29], [0.5, 0.555], [0.75, 0.81], [1, 1]], colour: 0.86 },
  night: { name: 'Night', about: 'Day turned to night', r: [[0, 0], [0.5, 0.215], [1, 0.7]], g: [[0, 0.005], [0.5, 0.275], [1, 0.79]], b: [[0, 0.04], [0.5, 0.385], [1, 0.92]], colour: 0.62 },
  noir: { name: 'Noir', about: 'Hard black and white', ...all([[0, 0], [0.22, 0.12], [0.7, 0.82], [1, 1]]), colour: 0 },
  archive: { name: 'Newsreel', about: 'Brown with age', r: [[0, 0.055], [0.5, 0.565], [1, 1]], g: [[0, 0.048], [0.5, 0.512], [1, 0.91]], b: [[0, 0.036], [0.5, 0.41], [1, 0.745]], colour: 0 },
  ember: { name: 'Ember', about: 'Black, red and fire', ...scale([[0, '#050203'], [0.22, '#3a0508'], [0.45, '#b3160f'], [0.66, '#ff6418'], [0.84, '#ffbf52'], [1, '#fff6dc']]) },
  gold: { name: 'Old gold', about: 'A print in one ink', ...scale([[0, '#120702'], [0.35, '#7c3206'], [0.62, '#f08a1d'], [0.85, '#ffcf7d'], [1, '#fff3d8']]) },
  red: { name: 'Darkroom', about: 'Nothing but red', ...scale([[0, '#080002'], [0.4, '#8f0610'], [0.7, '#f0212b'], [0.9, '#ff8f86'], [1, '#ffeceb']]) },
  blue: { name: 'Blueprint', about: 'Nothing but blue', ...scale([[0, '#040a16'], [0.4, '#17427f'], [0.7, '#5fa3e0'], [1, '#eef7ff']]) },
  heat: { name: 'Heat', about: 'What is light is hot', ...scale([[0, '#05010f'], [0.16, '#1a0a6b'], [0.32, '#6a0fa0'], [0.47, '#c7186b'], [0.62, '#ff5a1c'], [0.8, '#ffc21f'], [1, '#fffbe0']]) },
  negative: { name: 'Negative', about: 'Light and dark change places', ...scale([[0, '#f6f4ef'], [1, '#040404']]) },
};

const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value));
const round = (value: number): number => Math.round(value * 10_000) / 10_000;

/** A curve through these points that never swings back between them. */
export function through(points: Curve): (x: number) => number {
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / Math.max(1e-6, x - points[i][0]));
  const lean = points.map((_, i) => {
    const [before, after] = [slopes[i - 1] ?? slopes[i], slopes[i] ?? slopes[i - 1]];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return (x) => {
    const next = points.findIndex(([at]) => at >= x);
    if (next <= 0) {
      return next === 0 ? points[0][1] : (points.at(-1) as [number, number])[1];
    }
    const [[a, from], [b, to]] = [points[next - 1], points[next]];
    const wide = b - a;
    const t = (x - a) / wide;
    const [t2, t3] = [t * t, t * t * t];
    return from * (2 * t3 - 3 * t2 + 1) + lean[next - 1] * wide * (t3 - 2 * t2 + t) + to * (3 * t2 - 2 * t3) + lean[next] * wide * (t3 - t2);
  };
}

const LIGHT = [0.2126, 0.7152, 0.0722];
const POINTS = 25;

/** The numbers for a look, or null when it changes nothing. */
export function gradeOf(look: Look | undefined): Grade | null {
  const { name, much = 1, light = 0, contrast = 0, colour = 0, warm = 0, right } = look ?? {};
  const recipe = name ? LOOKS[name] : undefined;
  const share = recipe ? clamp(much) : 0;
  if (!share && !right && ![light, contrast, colour, warm].some((value) => Math.abs(value) > 0.004)) {
    return null;
  }
  const saturation = (right?.colour ?? 1) * (recipe ? 1 + (recipe.colour - 1) * share : 1) * (colour < 0 ? 1 + colour : 1 + colour * 0.8);
  const gains = right?.gains ?? [1, 1, 1];
  const mix = [0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => round((LIGHT[column] * (1 - saturation) + (row === column ? saturation : 0)) * gains[column])));
  const levels = right ? through(right.curve) : (x: number) => x;
  const lit = 2 ** (-0.75 * clamp(light, -1, 1));
  const tints = [1 + 0.1 * warm, 1 + 0.012 * warm, 1 - 0.13 * warm];
  const channel = (key: 'r' | 'g' | 'b', c: number): number[] => {
    const own = recipe ? through(recipe[key]) : null;
    return Array.from({ length: POINTS }, (_, i) => {
      let value = clamp(levels(i / (POINTS - 1)));
      value += own ? (own(value) - value) * share : 0;
      value = clamp(value) ** lit;
      const bent = contrast > 0 ? value * value * (3 - 2 * value) : 0.5 + (value - 0.5) * 0.55;
      value += (bent - value) * Math.abs(clamp(contrast, -1, 1));
      return round(clamp(value * tints[c]));
    });
  };
  return { r: channel('r', 0), g: channel('g', 1), b: channel('b', 2), mix };
}

/** The same as an SVG filter's inside, for a page that has the picture. */
export function filterOf({ r, g, b, mix }: Grade): string {
  const rows = [0, 1, 2].map((row) => `${mix.slice(row * 3, row * 3 + 3).join(' ')} 0 0`).join(' ');
  const curve = (name: string, values: number[]): string => `<feFunc${name} type="table" tableValues="${values.join(' ')}"/>`;
  return `<feColorMatrix type="matrix" values="${rows} 0 0 0 1 0"/><feComponentTransfer>${curve('R', r)}${curve('G', g)}${curve('B', b)}</feComponentTransfer>`;
}

/** Keeps the camera inside the picture. */
export function inside([x, y, zoom]: Framing): Framing {
  const z = clamp(zoom, 1, 8);
  const edge = 50 / z;
  return [round(clamp(x, edge, 100 - edge)), round(clamp(y, edge, 100 - edge)), round(z)];
}

/** What the camera sees at a share of its way. The picture gets closer evenly, and towards one point. */
export function between(from: Framing, to: Framing, k: number): Framing {
  const [a, b] = [inside(from), inside(to)];
  const size = (1 / a[2]) * (a[2] / b[2]) ** k;
  const way = Math.abs(a[2] - b[2]) < 0.001 ? k : (1 / a[2] - size) / (1 / a[2] - 1 / b[2]);
  return [a[0] + (b[0] - a[0]) * way, a[1] + (b[1] - a[1]) * way, 1 / size];
}

/** The speed at a share of the clip's time, gliding from point to point. */
export function speedAt(points: Array<[number, number]>, share: number): number {
  const next = points.findIndex(([at]) => at > share);
  if (next <= 0) {
    return (next < 0 ? points.at(-1) : points[0])?.[1] ?? 1;
  }
  const [[a, from], [b, to]] = [points[next - 1], points[next]];
  const t = (share - a) / Math.max(1e-6, b - a);
  // Twice as fast is as far from normal as half as fast.
  return from * (to / from) ** (t * t * (3 - 2 * t));
}

const number = (value: unknown, low: number, high: number): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? clamp(value, low, high) : undefined);
const framing = (value: unknown): Framing | null => (Array.isArray(value) && value.length === 3 && value.every((one) => typeof one === 'number' && Number.isFinite(one)) ? inside(value as Framing) : null);
const kept = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, one]) => one !== undefined)) as T;

/** What is set on a clip, for somebody who can't see it. */
export function setInWords({ move, look, join }: ShotPlan): string {
  const seen = ([x, y, zoom]: Framing): string => (zoom === 1 ? 'the whole picture' : `${zoom}× on ${Math.round(x)},${Math.round(y)}`);
  const same = move && move.from.every((value, i) => value === move.to[i]);
  const dials = look ? (['light', 'contrast', 'colour', 'warm'] as const).flatMap((name) => (look[name] ? [`${name} ${look[name]}`] : [])) : [];
  return [
    move ? `camera: ${same ? seen(move.from) : `${seen(move.from)} to ${seen(move.to)}`}${move.for !== undefined ? ` in ${move.for} s from ${move.at ?? 0} s on` : ''}` : '',
    look ? `look: ${[look.name ? `${look.name}${look.much !== undefined && look.much < 1 ? ` ${look.much}` : ''}` : '', look.right ? 'set right' : '', ...dials].filter(Boolean).join(', ')}` : '',
    join ? `comes in with ${join.how}${join.dir ? ` ${join.dir}` : ''}` : '',
  ].filter(Boolean).join('; ');
}

/** A plan from outside, with nothing in it that isn't meant to be. */
export function tidyShot(plan: ShotPlan): ShotPlan | null {
  const [from, to] = [framing(plan.move?.from), framing(plan.move?.to ?? plan.move?.from)];
  const still = from && to && from.every((value, i) => value === to[i]);
  const move = from && to && !(still && from[2] === 1) ? kept({ from, to, ease: plan.move?.ease && plan.move.ease in EASES ? plan.move.ease : undefined, at: number(plan.move?.at, -3600, 3600), for: number(plan.move?.for, 0.02, 3600) }) : undefined;
  const asked = plan.look;
  const look = asked
    ? kept({
        name: asked.name && asked.name in LOOKS ? asked.name : undefined,
        much: asked.name && asked.name in LOOKS ? number(asked.much, 0, 1) : undefined,
        light: number(asked.light, -1, 1) || undefined,
        contrast: number(asked.contrast, -1, 1) || undefined,
        colour: number(asked.colour, -1, 1) || undefined,
        warm: number(asked.warm, -1, 1) || undefined,
        right: asked.right,
      })
    : undefined;
  const grade = gradeOf(look) ?? undefined;
  const join = plan.join && plan.join.how in JOINS ? kept({ how: plan.join.how, dir: plan.join.dir && /^(left|right|up|down)$/.test(plan.join.dir) ? plan.join.dir : undefined }) : undefined;
  const made = kept({ move, look: grade ? look : undefined, grade, join });
  return Object.keys(made).length ? made : null;
}
