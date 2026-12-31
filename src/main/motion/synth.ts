// The instruments: everything here is made of arithmetic, so it's nobody's recording and costs no download. Stereo, 48 kHz.

export const RATE = 48_000;
const TAU = Math.PI * 2;

export interface Sound {
  left: Float32Array;
  right: Float32Array;
}

export const blank = (seconds: number): Sound => {
  const length = Math.max(1, Math.ceil(seconds * RATE));
  return { left: new Float32Array(length), right: new Float32Array(length) };
};

/** Chance that is the same every time: a film sounds the same whenever it's made. */
export function dice(seed: number): () => number {
  let state = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export const hertz = (note: number): number => 440 * 2 ** ((note - 69) / 12);

/** A filter whose corner can move while it runs (Simper's state variable filter). */
export class Filter {
  private a = 0;
  private b = 0;
  private readonly kind: 'low' | 'high' | 'band';
  constructor(kind: 'low' | 'high' | 'band') {
    this.kind = kind;
  }
  run(input: number, corner: number, bite = 0.7): number {
    const g = Math.tan((Math.PI * Math.min(corner, RATE * 0.45)) / RATE);
    const k = 1 / bite;
    const a1 = 1 / (1 + g * (g + k));
    const v3 = input - this.b;
    const v1 = a1 * this.a + a1 * g * v3;
    const v2 = this.b + a1 * g * this.a + a1 * g * g * v3;
    this.a = 2 * v1 - this.a;
    this.b = 2 * v2 - this.b;
    return this.kind === 'low' ? v2 : this.kind === 'band' ? v1 * k : input - k * v1 - v2;
  }
}

/** A sawtooth without the harsh mirror tones a plain one has in digital sound. */
class Saw {
  private phase: number;
  constructor(phase: number) {
    this.phase = phase;
  }
  next(frequency: number): number {
    const step = frequency / RATE;
    this.phase += step;
    if (this.phase >= 1) {
      this.phase -= 1;
    }
    let value = 2 * this.phase - 1;
    if (this.phase < step) {
      const t = this.phase / step;
      value -= t + t - t * t - 1;
    } else if (this.phase > 1 - step) {
      const t = (this.phase - 1) / step;
      value -= t * t + t + t + 1;
    }
    return value;
  }
}

/** Rises in `attack`, falls to `level` in `decay`, lets go at `hold` over `release`. Seconds. */
function shape(t: number, attack: number, decay: number, level: number, hold: number, release: number): number {
  const at = (time: number): number => (time < attack ? time / attack : level + (1 - level) * Math.exp(-(time - attack) / decay));
  return t < hold ? at(t) : at(hold) * Math.exp(-(t - hold) / release);
}

export interface Voice {
  note: number;
  /** Seconds the note is held. */
  hold: number;
  /** 0 to 1. */
  force: number;
  seed: number;
}

type Player = (voice: Voice) => Sound;

const drum = (seconds: number, make: (t: number, i: number) => number): Sound => {
  const sound = blank(seconds);
  for (let i = 0; i < sound.left.length; i++) {
    const value = make(i / RATE, i);
    sound.left[i] = value;
    sound.right[i] = value;
  }
  return sound;
};

const fadeEnd = (sound: Sound, seconds = 0.01): Sound => {
  const n = Math.min(sound.left.length, Math.round(seconds * RATE));
  for (let i = 0; i < n; i++) {
    const gain = i / n;
    sound.left[sound.left.length - 1 - i] *= gain;
    sound.right[sound.right.length - 1 - i] *= gain;
  }
  return sound;
};

export const DRUMS: Record<string, (force: number, seed: number) => Sound> = {
  kick: (force) => {
    let phase = 0;
    return fadeEnd(
      drum(0.42, (t) => {
        phase += (46 + 150 * Math.exp(-t / 0.021) + 40 * Math.exp(-t / 0.004)) / RATE;
        const body = Math.sin(TAU * phase) * Math.exp(-t / 0.135);
        return Math.tanh((body * 1.7 + 0.35 * Math.sin(TAU * 1900 * t) * Math.exp(-t / 0.0022)) * (0.7 + 0.5 * force)) * 0.86 * force;
      }),
    );
  },
  softkick: (force) => {
    let phase = 0;
    return fadeEnd(
      drum(0.34, (t) => {
        phase += (50 + 62 * Math.exp(-t / 0.03)) / RATE;
        return Math.sin(TAU * phase) * Math.min(1, t / 0.003) * Math.exp(-t / 0.11) * 0.8 * force;
      }),
    );
  },
  snare: (force, seed) => {
    const chance = dice(seed);
    const [high, band] = [new Filter('high'), new Filter('band')];
    return fadeEnd(
      drum(0.3, (t) => {
        const noise = chance() * 2 - 1;
        const wires = high.run(noise, 1500) * Math.exp(-t / 0.075) * 0.55 + band.run(noise, 4200, 1.4) * Math.exp(-t / 0.05) * 0.3;
        const skin = Math.sin(TAU * (182 * t + 0.9 * (1 - Math.exp(-t / 0.012)))) * Math.exp(-t / 0.06) * 0.6;
        return Math.tanh((wires + skin) * 1.3) * 0.68 * force;
      }),
    );
  },
  clap: (force, seed) => {
    const chance = dice(seed);
    const band = new Filter('band');
    const high = new Filter('high');
    return fadeEnd(
      drum(0.34, (t) => {
        const bursts = [0, 0.011, 0.021].reduce((sum, at) => sum + (t >= at && t < at + 0.01 ? Math.exp(-(t - at) / 0.0035) : 0), 0);
        const tail = t > 0.029 ? Math.exp(-(t - 0.029) / 0.062) : 0;
        return high.run(band.run(chance() * 2 - 1, 1450, 1.1), 700) * (bursts * 0.9 + tail) * 1.1 * force;
      }),
    );
  },
  snap: (force, seed) => {
    const chance = dice(seed);
    const [a, b] = [new Filter('band'), new Filter('band')];
    return fadeEnd(
      drum(0.2, (t) => {
        const noise = chance() * 2 - 1;
        const early = t < 0.007 ? Math.exp(-t / 0.002) * 0.4 : 0;
        const main = t >= 0.007 ? Math.exp(-(t - 0.007) / 0.016) : 0;
        return (a.run(noise, 2300, 3) + 0.6 * b.run(noise, 1250, 4)) * (early + main) * 1.15 * force;
      }),
    );
  },
  hat: (force, seed) => metal(0.075, 0.016, force * 0.42, seed),
  openhat: (force, seed) => metal(0.38, 0.11, force * 0.36, seed),
  shaker: (force, seed) => {
    const chance = dice(seed);
    const band = new Filter('band');
    return fadeEnd(drum(0.12, (t) => band.run(chance() * 2 - 1, 6800, 1.2) * Math.min(1, t / 0.018) * Math.exp(-Math.max(0, t - 0.018) / 0.026) * 0.42 * force));
  },
  rim: (force) => fadeEnd(drum(0.1, (t) => (Math.sin(TAU * 1720 * t) * 0.6 + Math.sin(TAU * 1105 * t) * 0.5) * Math.exp(-t / 0.011) * 0.62 * force)),
  tick: (force, seed) => {
    const chance = dice(seed);
    const band = new Filter('band');
    return fadeEnd(drum(0.05, (t) => band.run(chance() * 2 - 1, 4800, 5) * Math.exp(-t / 0.005) * 1.1 * force));
  },
  tom: (force, seed) => {
    let phase = 0;
    const chance = dice(seed);
    const low = new Filter('low');
    return fadeEnd(
      drum(1.1, (t) => {
        phase += (64 + 58 * Math.exp(-t / 0.05)) / RATE;
        const skin = Math.sin(TAU * phase) * Math.exp(-t / 0.3) + 0.3 * Math.sin(TAU * phase * 1.59) * Math.exp(-t / 0.13);
        return Math.tanh((skin + low.run(chance() * 2 - 1, 900) * Math.exp(-t / 0.03) * 0.6) * 1.4) * 0.72 * force;
      }),
    );
  },
};

function metal(seconds: number, decay: number, force: number, seed: number): Sound {
  const chance = dice(seed);
  const high = new Filter('high');
  const tones = [2051, 3073, 3667, 4111, 5405, 6113].map((frequency) => ({ frequency, phase: chance() }));
  return fadeEnd(
    drum(seconds, (t) => {
      const ring = tones.reduce((sum, tone) => sum + ((tone.phase + tone.frequency * t) % 1 < 0.5 ? 1 : -1), 0) / 6;
      return high.run(ring * 0.55 + (chance() * 2 - 1) * 0.6, 7400) * Math.exp(-t / decay) * force;
    }),
  );
}

/** A plucked string: a burst of noise going round and losing its brightness (Karplus and Strong). */
const pluck: Player = ({ note, hold, force, seed }) => {
  const chance = dice(seed);
  const seconds = Math.min(2.6, hold + 1.1);
  const sound = blank(seconds);
  for (const [side, detune] of [
    [sound.left, 0.9992],
    [sound.right, 1.0008],
  ] as Array<[Float32Array, number]>) {
    const length = RATE / (hertz(note) * detune);
    const size = Math.ceil(length) + 2;
    const line = new Float32Array(size);
    let smooth = 0;
    for (let i = 0; i < Math.floor(length); i++) {
      smooth += (chance() * 2 - 1 - smooth) * (0.35 + 0.5 * force);
      line[i] = smooth;
    }
    let last = 0;
    const keep = 0.9965 ** (220 / hertz(note)) * (note > 76 ? 0.992 : 1);
    for (let i = 0, write = Math.floor(length); i < side.length; i++, write++) {
      const read = write - length + size * 4;
      const at = Math.floor(read);
      const value = line[at % size] * (1 - (read - at)) + line[(at + 1) % size] * (read - at);
      last = last * 0.42 + value * 0.58;
      line[write % size] = last * keep;
      const t = i / RATE;
      side[i] = value * (t < hold ? 1 : Math.exp(-(t - hold) / 0.22)) * force * 1.05;
    }
  }
  return fadeEnd(sound, 0.03);
};

/** A soft piano with felt on its hammers: partials a little sharp, the high ones gone first. */
const piano: Player = ({ note, hold, force, seed }) => {
  const chance = dice(seed);
  const base = hertz(note);
  const seconds = Math.min(5.5, hold + 1.4);
  const sound = blank(seconds);
  const stiff = 0.00012 * 2 ** ((note - 60) / 14);
  const partials = Array.from({ length: Math.min(14, Math.floor(9000 / base)) }, (_, k) => {
    const n = k + 1;
    const frequency = base * n * Math.sqrt(1 + stiff * n * n);
    return { frequency, level: (1 / n ** 1.25) * Math.exp(-frequency / (1500 + 3400 * force)) * (n === 1 ? 1 : 0.9), life: 3.4 / (1 + frequency / 520) + 0.22, turn: chance() * 0.6 };
  });
  const thump = new Filter('low');
  for (const partial of partials) {
    for (const [side, detune] of [
      [sound.left, 0.99975],
      [sound.right, 1.00025],
    ] as Array<[Float32Array, number]>) {
      const step = (TAU * partial.frequency * detune) / RATE;
      // A turning pointer is a sine without calling one.
      let [x, y] = [Math.sin(partial.turn), Math.cos(partial.turn)];
      const [sin, cos] = [Math.sin(step), Math.cos(step)];
      let level = partial.level;
      const fall = Math.exp(-1 / (partial.life * RATE));
      const let_go = Math.exp(-1 / (0.16 * RATE));
      for (let i = 0; i < side.length; i++) {
        side[i] += x * level;
        [x, y] = [x * cos + y * sin, y * cos - x * sin];
        level *= i / RATE < hold ? fall : fall * let_go;
      }
    }
  }
  for (let i = 0; i < sound.left.length; i++) {
    const t = i / RATE;
    const rise = Math.min(1, t / 0.004);
    const felt = thump.run(chance() * 2 - 1, 420) * Math.exp(-t / 0.018) * 0.5;
    sound.left[i] = (sound.left[i] * rise + felt) * force * 0.46;
    sound.right[i] = (sound.right[i] * rise + felt) * force * 0.46;
  }
  return fadeEnd(sound, 0.05);
};

/** An electric piano: one sine bending another, with a tine that fades quickly. */
const keys: Player = ({ note, hold, force, seed }) => {
  const base = hertz(note);
  const sound = blank(Math.min(4, hold + 0.9));
  const drift = 1 + (dice(seed)() - 0.5) * 0.002;
  for (let i = 0; i < sound.left.length; i++) {
    const t = i / RATE;
    const level = shape(t, 0.003, 1.3, 0.12, hold, 0.18);
    const tine = Math.sin(TAU * base * 14 * t) * Math.exp(-t / 0.055) * 0.55 * force;
    const body = Math.sin(TAU * base * drift * t + Math.sin(TAU * base * t) * (0.35 + 1.1 * force) * Math.exp(-t / 0.55) + tine);
    const sway = 0.16 * Math.sin(TAU * 4.7 * t);
    sound.left[i] = body * level * (1 + sway) * 0.5 * force;
    sound.right[i] = body * level * (1 - sway) * 0.5 * force;
  }
  return fadeEnd(sound, 0.03);
};

const bell: Player = ({ note, hold, force }) => {
  const base = hertz(note);
  const sound = blank(Math.min(3.5, hold + 1.8));
  for (let i = 0; i < sound.left.length; i++) {
    const t = i / RATE;
    const bend = Math.sin(TAU * base * 3.51 * t) * 2.1 * force * Math.exp(-t / 0.5);
    const value = (Math.sin(TAU * base * t + bend) * Math.exp(-t / 0.85) + 0.3 * Math.sin(TAU * base * 2.76 * t) * Math.exp(-t / 0.3)) * Math.min(1, t / 0.002) * 0.34 * force;
    sound.left[i] = value * (1 + 0.12 * Math.sin(TAU * 1.3 * t));
    sound.right[i] = value * (1 - 0.12 * Math.sin(TAU * 1.3 * t));
  }
  return fadeEnd(sound, 0.05);
};

interface Stack {
  attack: number;
  decay: number;
  level: number;
  release: number;
  voices: number;
  spread: number;
  /** Where the filter sits, how far it opens at the start, and how fast it closes. */
  corner: number;
  open: number;
  close: number;
  bite?: number;
  sub?: number;
  gain: number;
}

/** A stack of slightly mistuned sawtooths behind a filter: pads, strings, basses and leads, by numbers. */
const stack =
  (to: Stack): Player =>
  ({ note, hold, force, seed }) => {
    const chance = dice(seed);
    const base = hertz(note);
    const sound = blank(hold + to.release * 4.5);
    const saws = Array.from({ length: to.voices }, (_, k) => {
      const place = to.voices > 1 ? (k / (to.voices - 1)) * 2 - 1 : 0;
      return { saw: new Saw(chance()), tune: 2 ** ((place * to.spread + (chance() - 0.5) * 2) / 1200), left: Math.sqrt((1 - place * 0.75) / 2), right: Math.sqrt((1 + place * 0.75) / 2), sway: 0.12 + chance() * 0.35, at: chance() };
    });
    const [low, high] = [new Filter('low'), new Filter('low')];
    const scale = to.gain / Math.sqrt(to.voices);
    for (let i = 0; i < sound.left.length; i++) {
      const t = i / RATE;
      const level = shape(t, to.attack, to.decay, to.level, hold, to.release) * force * scale;
      let [left, right] = [0, 0];
      for (const one of saws) {
        const value = one.saw.next(base * one.tune * (1 + 0.0012 * Math.sin(TAU * (one.sway * t * 4 + one.at))));
        left += value * one.left;
        right += value * one.right;
      }
      const corner = Math.min(16_000, to.corner * (0.55 + 0.75 * force) + to.open * force * Math.exp(-t / to.close));
      const deep = to.sub ? Math.sin(TAU * base * t) * to.sub * Math.sqrt(to.voices) : 0;
      sound.left[i] = (low.run(left, corner, to.bite) + deep) * level;
      sound.right[i] = (high.run(right, corner, to.bite) + deep) * level;
    }
    return fadeEnd(sound, 0.02);
  };

/** The long bass of trap and phonk: a sine that starts high, growls a little, and rings. */
const deep: Player = ({ note, hold, force }) => {
  const base = hertz(note);
  const sound = blank(hold + 0.25);
  let phase = 0;
  for (let i = 0; i < sound.left.length; i++) {
    const t = i / RATE;
    phase += (base * (1 + 1.6 * Math.exp(-t / 0.018))) / RATE;
    const value = Math.tanh(Math.sin(TAU * phase) * (1.5 + 1.4 * force)) * shape(t, 0.002, 0.9, 0.35, hold, 0.06) * 0.62 * force;
    sound.left[i] = value;
    sound.right[i] = value;
  }
  return fadeEnd(sound, 0.01);
};

export const PLAYERS: Record<string, Player> = {
  pluck,
  piano,
  keys,
  bell,
  deep,
  bass: stack({ attack: 0.004, decay: 0.28, level: 0.55, release: 0.06, voices: 2, spread: 5, corner: 240, open: 1300, close: 0.09, bite: 1.1, sub: 0.85, gain: 0.4 }),
  pulse: stack({ attack: 0.003, decay: 0.12, level: 0.18, release: 0.05, voices: 3, spread: 9, corner: 420, open: 3600, close: 0.07, bite: 1.4, gain: 0.42 }),
  pad: stack({ attack: 0.7, decay: 3, level: 0.85, release: 0.75, voices: 7, spread: 17, corner: 900, open: 500, close: 2.5, gain: 0.3 }),
  strings: stack({ attack: 0.16, decay: 1.5, level: 0.85, release: 0.3, voices: 6, spread: 13, corner: 2300, open: 800, close: 0.8, gain: 0.27 }),
  short: stack({ attack: 0.008, decay: 0.13, level: 0.12, release: 0.09, voices: 5, spread: 12, corner: 1700, open: 2600, close: 0.09, gain: 0.42 }),
  brass: stack({ attack: 0.07, decay: 0.9, level: 0.75, release: 0.22, voices: 5, spread: 10, corner: 520, open: 1900, close: 0.55, bite: 0.9, gain: 0.36 }),
  lead: stack({ attack: 0.01, decay: 0.5, level: 0.7, release: 0.14, voices: 3, spread: 8, corner: 2600, open: 2600, close: 0.3, gain: 0.34 }),
};

/** Adds one sound to another at a moment. */
export function lay(onto: Sound, sound: Sound, seconds: number, gain = 1, pan = 0): void {
  const start = Math.round(seconds * RATE);
  const [l, r] = [gain * Math.min(1, 1 - pan), gain * Math.min(1, 1 + pan)];
  const from = Math.max(0, -start);
  const to = Math.min(sound.left.length, onto.left.length - start);
  for (let i = from; i < to; i++) {
    onto.left[start + i] += sound.left[i] * l;
    onto.right[start + i] += sound.right[i] * r;
  }
}

/** A room: eight delays feeding each other, each pass a little darker. */
export function room(dry: Sound, size: number, dark: number, wet = 1): Sound {
  const lengths = [1123, 1367, 1559, 1801, 2039, 2287, 2503, 2741].map((n) => Math.round(n * (0.6 + size * 1.5)));
  const lines = lengths.map((n) => new Float32Array(n));
  const heads = lengths.map(() => 0);
  const damp = new Float64Array(8);
  const back = lengths.map((n) => 10 ** ((-3 * n) / RATE / (0.35 + size * 3.6)));
  const lag = Math.round(0.012 * RATE);
  const out = { left: new Float32Array(dry.left.length), right: new Float32Array(dry.right.length) };
  const values = new Float64Array(8);
  for (let i = 0; i < dry.left.length; i++) {
    let sum = 0;
    for (let k = 0; k < 8; k++) {
      values[k] = lines[k][heads[k]];
      damp[k] += (values[k] - damp[k]) * (1 - dark);
      sum += damp[k];
    }
    const [l, r] = i >= lag ? [dry.left[i - lag], dry.right[i - lag]] : [0, 0];
    for (let k = 0; k < 8; k++) {
      lines[k][heads[k]] = (damp[k] - sum / 4) * back[k] + (k % 2 ? r : l) * 0.42;
      heads[k] = (heads[k] + 1) % lengths[k];
    }
    out.left[i] = (values[0] + values[2] - values[4] + values[6]) * wet * 0.5;
    out.right[i] = (values[1] + values[3] - values[5] + values[7]) * wet * 0.5;
  }
  return out;
}

/** Repeats that wander from ear to ear. */
export function echo(dry: Sound, seconds: number, again: number, wet: number): Sound {
  const lag = Math.max(1, Math.round(seconds * RATE));
  const out = { left: new Float32Array(dry.left.length), right: new Float32Array(dry.right.length) };
  const [a, b] = [new Filter('low'), new Filter('low')];
  for (let i = lag; i < dry.left.length; i++) {
    out.left[i] = a.run((dry.left[i - lag] + dry.right[i - lag]) * 0.5 * wet + out.right[i - lag] * again, 3600);
    out.right[i] = b.run(out.left[i - lag] * again + out.left[i - lag] * 0.35, 3600);
  }
  return out;
}

/** One pole: everything slower than the corner. */
const slow = (corner: number): ((input: number) => number) => {
  const step = 1 - Math.exp((-TAU * corner) / RATE);
  let held = 0;
  return (input) => (held += (input - held) * step);
};

/**
 * The last step of a mix: rumble out, less weight below, more air above, wider where the ear looks for width, and an
 * even, full level with no peak getting through. `target` is RMS while it plays, in dB.
 */
export function master(mix: Sound, target = -15): Sound {
  const length = mix.left.length;
  const out = { left: new Float32Array(length), right: new Float32Array(length) };
  const [rumbleL, rumbleR, weightL, weightR, bodyL, bodyR] = [slow(30), slow(30), slow(95), slow(95), slow(2600), slow(2600)];
  const narrow = slow(210);
  let power = 0;
  let count = 0;
  for (let i = 0; i < length; i++) {
    let left = mix.left[i] - rumbleL(mix.left[i]);
    let right = mix.right[i] - rumbleR(mix.right[i]);
    left += (left - bodyL(left)) * 0.95 - weightL(left) * 0.38;
    right += (right - bodyR(right)) * 0.95 - weightR(right) * 0.38;
    const side = (left - right) / 2;
    const wide = (side - narrow(side)) * 0.75;
    out.left[i] = left + wide;
    out.right[i] = right - wide;
    if (i % 3 === 0) {
      const value = (out.left[i] ** 2 + out.right[i] ** 2) / 2;
      if (value > 1e-6) {
        power += value;
        count++;
      }
    }
  }
  const gain = count ? 10 ** (target / 20) / Math.sqrt(power / count) : 1;
  const ahead = Math.round(0.004 * RATE);
  // Low enough that the wave between two samples stays under full scale too.
  const ceiling = 0.79;
  // The gain comes down before a peak arrives and goes back up slowly after it.
  const wanted = new Float32Array(length);
  for (let i = length - 1, coming = 1; i >= 0; i--) {
    const peak = Math.max(Math.abs(out.left[i]), Math.abs(out.right[i])) * gain;
    coming = Math.min(peak > ceiling ? ceiling / peak : 1, coming + (1 - coming) / ahead);
    wanted[i] = coming;
  }
  let hold = 1;
  for (let i = 0; i < length; i++) {
    hold = wanted[i] < hold ? wanted[i] : hold + (wanted[i] - hold) * 0.00025;
    out.left[i] = Math.max(-0.83, Math.min(0.83, out.left[i] * gain * hold));
    out.right[i] = Math.max(-0.83, Math.min(0.83, out.right[i] * gain * hold));
  }
  return out;
}

export function wav({ left, right }: Sound): Uint8Array {
  const data = new DataView(new ArrayBuffer(44 + left.length * 4));
  const text = (at: number, word: string) => [...word].forEach((letter, i) => data.setUint8(at + i, letter.charCodeAt(0)));
  text(0, 'RIFF');
  data.setUint32(4, 36 + left.length * 4, true);
  text(8, 'WAVEfmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 2, true);
  data.setUint32(24, RATE, true);
  data.setUint32(28, RATE * 4, true);
  data.setUint16(32, 4, true);
  data.setUint16(34, 16, true);
  text(36, 'data');
  data.setUint32(40, left.length * 4, true);
  for (let i = 0; i < left.length; i++) {
    data.setInt16(44 + i * 4, Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), true);
    data.setInt16(46 + i * 4, Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), true);
  }
  return new Uint8Array(data.buffer);
}
