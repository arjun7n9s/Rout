// The mixing desk. What should happen to a sound is written on its clip the way a person says it (step back while somebody
// speaks, dull from here to there, gone for half a second before the hit). The curves and effects the film engine plays are
// worked out from that, and again whenever something moves.
import type { SOUNDS_LIKE, SoundMove, SoundPlan } from '../../shared/motion';

export type Span = [number, number];
/** How loud over time: seconds after the clip's start, and what the volume is multiplied by. */
export type Curve = Array<[number, number]>;
type Params = Record<string, number | string>;
interface Lane {
  target: string;
  points: Array<{ t: number; v: number }>;
}

export const ROLES = ['voice', 'music', 'effect', 'place'] as const;

/** What a sound went through before it's heard. Set so that none is louder than the sound was. */
export const THROUGH: Record<keyof typeof SOUNDS_LIKE, { about: string; chain: (amount: number) => Array<[string, Params]> }> = {
  phone: {
    about: 'somebody on the phone',
    chain: () => [['highpass', { frequency: 420 }], ['highpass', { frequency: 420 }], ['lowpass', { frequency: 3100 }], ['lowpass', { frequency: 3100 }], ['compressor', { threshold: -30, ratio: 8, attack: 5, release: 90, makeup: 8 }], ['saturate', { threshold: -10 }], ['gain', { gain: 7.5 }]],
  },
  radio: {
    about: 'walkie-talkie, cockpit, police',
    chain: () => [['highpass', { frequency: 600 }], ['highpass', { frequency: 600 }], ['lowpass', { frequency: 2600 }], ['lowpass', { frequency: 2600 }], ['compressor', { threshold: -34, ratio: 12, attack: 3, release: 60, makeup: 14 }], ['saturate', { threshold: -14, type: 'hard' }], ['bitcrush', { bits: 8, samples: 4, mix: 0.35 }], ['gain', { gain: 5 }]],
  },
  old: {
    about: 'an old record or film',
    chain: () => [['highpass', { frequency: 260 }], ['lowpass', { frequency: 4200 }], ['lowpass', { frequency: 4200 }], ['peaking', { frequency: 1400, gain: 4, q: 0.8 }], ['saturate', { threshold: -14 }], ['chorus', { delay: 6, depth: 1.6, speed: 0.6, mix: 0.4 }], ['gain', { gain: 5.5 }]],
  },
  small: {
    about: 'a phone speaker, a cheap little radio',
    chain: () => [['highpass', { frequency: 500 }], ['highpass', { frequency: 500 }], ['peaking', { frequency: 2400, gain: 5, q: 1.2 }], ['lowpass', { frequency: 7000 }], ['gain', { gain: 1.5 }]],
  },
  'next room': {
    about: 'behind a door, the party downstairs',
    chain: (amount) => [['lowpass', { frequency: Math.round(900 - 620 * amount) }], ['lowpass', { frequency: Math.round(900 - 620 * amount) }], ['reverb', { size: 0.4, damping: 0.8, wet: 0.25, dry: 0.8 }]],
  },
  underwater: {
    about: 'inside the head, shock',
    chain: () => [['lowpass', { frequency: 380 }], ['lowpass', { frequency: 380 }], ['chorus', { delay: 14, depth: 4, speed: 0.3, mix: 0.5 }], ['gain', { gain: 4 }]],
  },
  room: {
    about: 'a normal room instead of a studio',
    chain: (amount) => [['reverb', { size: 0.25, damping: 0.6, wet: round(0.36 * amount), dry: 0.9 }]],
  },
  hall: {
    about: 'a big hall, a stage, an announcement',
    chain: (amount) => [['reverb', { size: 0.8, damping: 0.4, wet: round(0.6 * amount), dry: 0.75 }]],
  },
  church: {
    about: 'stone, a long tail, the voice of a memory',
    chain: (amount) => [['highpass', { frequency: 160 }], ['delay', { time: 90, feedback: 0.2, mix: 0.2 }], ['reverb', { size: 1, damping: 0.25, wet: round(0.95 * amount), dry: 0.6 }], ['gain', { gain: 1.5 }]],
  },
  echo: {
    about: 'comes back three or four times',
    chain: (amount) => [['delay', { time: 330, feedback: round(0.6 * amount), mix: 0.35 }], ['gain', { gain: 2.5 }]],
  },
  megaphone: {
    about: 'a loudspeaker outside',
    chain: () => [['highpass', { frequency: 550 }], ['highpass', { frequency: 550 }], ['lowpass', { frequency: 4200 }], ['peaking', { frequency: 1900, gain: 7, q: 1.4 }], ['compressor', { threshold: -28, ratio: 6, attack: 4, release: 80, makeup: 8 }], ['saturate', { threshold: -12, type: 'hard' }], ['delay', { time: 115, feedback: 0.25, mix: 0.22 }], ['gain', { gain: 4 }]],
  },
  robot: {
    about: 'a machine that talks',
    chain: () => [['bitcrush', { bits: 7, samples: 7, mix: 0.55 }], ['chorus', { delay: 9, depth: 0.1, speed: 0.1, mix: 0.5 }], ['peaking', { frequency: 1600, gain: 4, q: 1 }], ['gain', { gain: 2.5 }]],
  },
  deep: { about: 'a giant, a villain, slow motion', chain: (amount) => [['pitchshift', { semitones: -Math.round(2 + 5 * amount), mix: 1 }], ['lowshelf', { frequency: 180, gain: 3 }]] },
  tiny: { about: 'a mouse, a cartoon', chain: (amount) => [['pitchshift', { semitones: Math.round(3 + 6 * amount), mix: 1 }]] },
  close: {
    about: 'right at the microphone, warm and even',
    chain: () => [['highpass', { frequency: 80 }], ['compressor', { threshold: -24, ratio: 3, attack: 10, release: 140, makeup: 7 }], ['lowshelf', { frequency: 170, gain: 2.5 }], ['peaking', { frequency: 3600, gain: 2, q: 0.9 }]],
  },
};

export const MOVES: Record<SoundMove['do'], string> = {
  gone: 'nothing at all for a moment (0.5 s): before the hit, before the punchline',
  dip: 'steps back by some dB (8) for a while, softly',
  swell: 'grows by some dB (5) and is back to normal at `at`: into a hit',
  fade: 'dies away from `at` on',
  muffle: 'goes dull at `at`, as if a door closed, and is clear again at once afterwards',
  open: 'was dull and opens up, clear at `at`: into a drop',
  thin: 'only the top is left, like from a phone; the bass comes back at the end: before a drop',
  echo: 'from `at` on it repeats itself: the last word of a line',
  space: 'from `at` on it stands in a huge room',
  stop: 'somebody stops the tape: it slows down and dies, and is back after `for` seconds if you say so',
};

const round = (value: number, places = 3): number => Math.round(value * 10 ** places) / 10 ** places;
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const gainOf = (db: number): number => 10 ** (db / 20);

/** Reads what is written on a clip. Null when there is nothing, or nothing sensible. */
export function readPlan(text: string | null): SoundPlan | null {
  if (!text) {
    return null;
  }
  try {
    const plan = JSON.parse(text) as SoundPlan;
    return plan && typeof plan === 'object' ? tidy(plan) : null;
  } catch {
    return null;
  }
}

/** Takes out what means nothing. Null when nothing is left. */
export function tidy(plan: SoundPlan): SoundPlan | null {
  const like = plan.like && plan.like in THROUGH ? plan.like : undefined;
  const room = Number(plan.room) > 0.5 ? round(clamp(Number(plan.room), 1, 40), 1) : undefined;
  const moves = (Array.isArray(plan.moves) ? plan.moves : [])
    .filter((move) => move && move.do in MOVES && Number.isFinite(Number(move.at)))
    .map((move) => ({ at: round(Number(move.at)), do: move.do, ...(Number(move.for) > 0 ? { for: round(Number(move.for)) } : {}), ...(Number.isFinite(Number(move.by)) && move.by !== undefined ? { by: round(Number(move.by), 1) } : {}) }))
    .sort((a, b) => a.at - b.at);
  const made: SoundPlan = {
    ...(plan.role && ROLES.includes(plan.role) ? { role: plan.role } : {}),
    ...(like ? { like } : {}),
    ...(like && Number.isFinite(Number(plan.amount)) && plan.amount !== undefined ? { amount: round(clamp(Number(plan.amount), 0, 1), 2) } : {}),
    ...(room ? { room } : {}),
    ...(moves.length ? { moves } : {}),
  };
  return Object.keys(made).length ? made : null;
}

/** The same plan after the clip's beginning moved by some seconds: what happens stays at its moment of the film. */
export function shifted(plan: SoundPlan, by: number, length: number): SoundPlan | null {
  const moves = (plan.moves ?? []).flatMap((move) => {
    const lasts = move.for ?? LASTS[move.do];
    const at = move.at - by;
    const [first, last] = move.do === 'swell' || move.do === 'open' ? [at - lasts, at] : [at, at + lasts];
    if (last <= 0 || first >= length) {
      return [];
    }
    return [at < 0 && first === at ? { ...move, at: 0, for: round(lasts + at) } : { ...move, at }];
  });
  return tidy({ ...plan, moves });
}

/** Seconds a move takes when nobody says. */
const LASTS: Record<SoundMove['do'], number> = { gone: 0.5, dip: 2, swell: 1.5, fade: 1.5, muffle: 2, open: 3, thin: 2, echo: 60, space: 60, stop: 3600 };

export function valueAt(curve: Curve, time: number): number {
  const next = curve.findIndex(([at]) => at >= time);
  if (next <= 0) {
    return (next === 0 ? curve[0] : (curve.at(-1) ?? [0, 1]))[1];
  }
  const [[from, a], [to, b]] = [curve[next - 1], curve[next]];
  return to === from ? b : a + ((b - a) * (time - from)) / (to - from);
}

/** All of them at once. */
function together(curves: Curve[], length: number): Curve {
  const times = [...new Set([0, length, ...curves.flat().map(([at]) => clamp(round(at), 0, length))])].sort((a, b) => a - b);
  const all = times.map((time): [number, number] => [time, round(curves.reduce((value, curve) => value * valueAt(curve, time), 1))]);
  // A point on the straight line between its neighbours says nothing.
  return all.filter(([time, value], i) => {
    const [before, after] = [all[i - 1], all[i + 1]];
    return !before || !after || Math.abs(before[1] + ((after[1] - before[1]) * (time - before[0])) / (after[0] - before[0]) - value) > 0.002;
  });
}

/** Down a moment before somebody speaks, up again after them; not for a pause that is only a breath. */
export function makingRoom(speech: Span[], by: number): Curve {
  const low = gainOf(-by);
  const spans = speech.toSorted((a, b) => a[0] - b[0]).reduce<Span[]>((list, [start, end]) => {
    const last = list.at(-1);
    if (last && start - last[1] < 1) {
      last[1] = Math.max(last[1], end);
    } else {
      list.push([start, end]);
    }
    return list;
  }, []);
  return spans.flatMap(([start, end]): Curve => [[start - 0.16, 1], [start - 0.02, low], [end + 0.08, low], [end + 0.6, 1]]);
}

const step = (from: number, to: number, value: number, soft: [number, number], rest = 1): Curve => [[from - soft[0], rest], [from, value], [to, value], [to + soft[1], rest]];

/** What the film engine needs to hear of a plan: its curves and its effects, as it writes them on a clip. */
export function worked(plan: SoundPlan, length: number, speech: Span[] = []): { automation: string | null; chain: string | null; curve: Curve } {
  const curves: Curve[] = plan.room && speech.length ? [makingRoom(speech, plan.room)] : [];
  const lanes = new Map<string, Curve[]>();
  const effects: Array<{ type: string; id: string; params: Params }> = (plan.like && plan.like in THROUGH ? THROUGH[plan.like as keyof typeof THROUGH].chain(plan.amount ?? 0.6) : []).map(([type, params], i) => ({ type, id: `through-${i}`, params }));
  /** An effect that is there all the time and does nothing until its moment. */
  const during = (type: string, id: string, params: Params, turned: string, curve: Curve): void => {
    if (!effects.some((one) => one.id === id)) {
      effects.push({ type, id, params });
    }
    const lane = `fx.${id}.${turned}`;
    lanes.set(lane, [...(lanes.get(lane) ?? []), curve]);
  };
  for (const move of plan.moves ?? []) {
    const lasts = move.for ?? LASTS[move.do];
    const [at, end] = [move.at, move.at + lasts];
    if (move.do === 'gone') {
      curves.push(step(at, end, 0, [0.012, 0.008]));
    } else if (move.do === 'dip') {
      curves.push(step(at + 0.12, Math.max(at + 0.13, end - 0.3), gainOf(-Math.abs(move.by ?? 8)), [0.12, 0.3]));
    } else if (move.do === 'swell') {
      curves.push([[at - lasts, 1], [at - 0.01, gainOf(Math.abs(move.by ?? 5))], [at, 1]]);
    } else if (move.do === 'fade') {
      curves.push([[at, 1], [at + lasts * 0.5, 0.4], [end, 0]]);
    } else if (move.do === 'stop') {
      curves.push(step(at, end, 0, [0.004, 0.008]));
    } else if (move.do === 'muffle') {
      for (const id of ['dull-1', 'dull-2']) {
        during('lowpass', id, { frequency: 20000 }, 'frequency', step(at + 0.1, end, 380, [0.12, 0.012], 20000));
      }
    } else if (move.do === 'open') {
      for (const id of ['dull-1', 'dull-2']) {
        during('lowpass', id, { frequency: 20000 }, 'frequency', [[Math.max(0, at - lasts) - 0.012, 20000], [Math.max(0, at - lasts), 300], [at, 20000]]);
      }
    } else if (move.do === 'thin') {
      for (const id of ['thin-1', 'thin-2']) {
        during('highpass', id, { frequency: 20 }, 'frequency', step(at + 0.05, end, 900, [0.05, 0.012], 20));
      }
    } else if (move.do === 'echo') {
      during('delay', 'echo', { time: 330, feedback: 0.45, mix: 0 }, 'mix', step(at, end, 0.45, [0.03, 0.4], 0));
    } else {
      during('reverb', 'space', { size: 1, damping: 0.3, wet: 0, dry: 1 }, 'wet', step(at, end, 0.7, [0.05, 0.6], 0));
    }
  }
  const curve = curves.length ? together(curves, length) : [];
  const written: Lane[] = curve.length ? [{ target: 'volume', points: curve.map(([t, v]) => ({ t, v })) }] : [];
  for (const [target, parts] of lanes) {
    const base = parts[0].at(-1)?.[1] ?? 0;
    // Two of the same move one after the other: whoever is further from doing nothing counts.
    const times = [...new Set([0, length, ...parts.flat().map(([at]) => clamp(round(at), 0, length))])].sort((a, b) => a - b);
    written.push({ target, points: times.map((t) => ({ t, v: round(parts.map((part) => valueAt(part, t)).reduce((most, value) => (Math.abs(value - base) > Math.abs(most - base) ? value : most), base), 2) })) });
  }
  return {
    automation: written.length ? JSON.stringify({ version: 1, lanes: written }) : null,
    chain: effects.length ? JSON.stringify({ version: 1, nodes: effects }) : null,
    curve,
  };
}

/** The volume over time that is written on a clip, for drawing it. */
export function curveOf(automation: string | null): Curve {
  if (!automation) {
    return [];
  }
  try {
    const { lanes } = JSON.parse(automation) as { lanes: Lane[] };
    return (lanes.find((lane) => lane.target === 'volume')?.points ?? []).map(({ t, v }) => [t, v]);
  } catch {
    return [];
  }
}

/** A plan in words, for the outline of a film. */
export function planInWords(plan: SoundPlan, start: number): string {
  const time = (at: number): string => `${Math.round((start + at) * 100) / 100} s`;
  return [
    plan.like ? `through ${plan.like}` : '',
    plan.room ? `makes room for voices (${plan.room} dB)` : '',
    ...(plan.moves ?? []).map((move) => `${move.do} at ${time(move.at)}`),
  ].filter(Boolean).join(', ');
}

/** What a tape does when somebody stops it: slower and lower, until it stands. */
export function tapeStop(wave: Float32Array, frames: number): Float32Array {
  const out = new Float32Array(frames);
  let place = 0;
  for (let i = 0; i < frames; i++) {
    const left = 1 - i / frames;
    const at = Math.floor(place);
    const part = place - at;
    out[i] = ((wave[at] ?? 0) * (1 - part) + (wave[at + 1] ?? 0) * part) * Math.min(1, left * 5);
    place += left ** 1.4;
  }
  return out;
}
