// Music and sound effects for films, made to measure. A track gets a style, a length and a curve of energy; tell it where
// the big moments are and it picks the tempo that puts a bar line on them. Every effect knows the moment it lands.
import { blank, dice, DRUMS, echo, Filter, hertz, lay, master, PLAYERS, RATE, room, type Sound } from './synth';

// ---- the score -------------------------------------------------------------------------------------------------------

export interface Section {
  bars: number;
  /** One chord a bar, repeated as needed: "Dm Bb F C". */
  chords: string;
  /**
   * What plays: a pattern for each part. Drums are steps: "x...x...x...x..." (x a hit, X a hard one, o a soft one).
   * Notes are steps too, split by spaces: 1 3 5 7 are tones of the chord, 8 its octave, "." a rest, "-" holds on,
   * "d4" a note by name, "1+3+5" several at once. A pattern may run over several bars, split by "|".
   */
  parts: Record<string, string>;
}

export interface Score {
  bpm: number;
  swing?: number;
  sections: Section[];
}

interface Seat {
  gain: number;
  pan?: number;
  room?: number;
  echo?: number;
  /** How far it steps back for the kick. */
  duck?: number;
  octave?: number;
  /** Which player, when it isn't called like the part. */
  plays?: string;
}

const SEATS: Record<string, Seat> = {
  kick: { gain: 0.92 },
  softkick: { gain: 0.85 },
  snare: { gain: 0.6, room: 0.14 },
  clap: { gain: 0.5, room: 0.2 },
  snap: { gain: 0.5, room: 0.22 },
  rim: { gain: 0.3, pan: 0.22, room: 0.16 },
  hat: { gain: 0.5, pan: 0.18 },
  openhat: { gain: 0.42, pan: 0.14 },
  shaker: { gain: 0.5, pan: -0.24 },
  tick: { gain: 0.3, pan: -0.3, room: 0.1 },
  tom: { gain: 0.8, room: 0.32 },
  bass: { gain: 0.6, octave: 2, duck: 0.45 },
  deep: { gain: 0.78, octave: 1 },
  pulse: { gain: 0.36, octave: 3, duck: 0.3, room: 0.1, pan: -0.1 },
  pluck: { gain: 0.55, octave: 4, room: 0.26, echo: 0.2, pan: 0.16 },
  piano: { gain: 0.62, octave: 4, room: 0.3 },
  keys: { gain: 0.56, octave: 4, room: 0.2, duck: 0.2 },
  bell: { gain: 0.4, octave: 5, room: 0.42, echo: 0.3, pan: -0.22 },
  pad: { gain: 0.5, octave: 3, room: 0.5, duck: 0.45 },
  strings: { gain: 0.44, octave: 4, room: 0.42, duck: 0.22 },
  short: { gain: 0.5, octave: 4, room: 0.3, pan: -0.18, duck: 0.12 },
  brass: { gain: 0.5, octave: 3, room: 0.32, duck: 0.15 },
  lead: { gain: 0.34, octave: 5, room: 0.26, echo: 0.3, duck: 0.2 },
};

export const PARTS = Object.keys(SEATS);

const STEPS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

const pitch = (name: string): number | null => {
  const found = /^([a-g])([#b♯♭]?)(-?\d)$/i.exec(name);
  return found ? 12 * (Number(found[3]) + 1) + STEPS[found[1].toLowerCase()] + (/[#♯]/.test(found[2]) ? 1 : found[2] ? -1 : 0) : null;
};

interface Chord {
  root: number;
  tones: number[];
}

function chord(name: string): Chord {
  const found = /^([A-Ga-g])([#b♯♭]?)(.*)$/.exec(name.trim());
  if (!found) {
    throw new Error(`"${name}" is not a chord. Write them like Dm, Bb, F, Cmaj7, Gsus2.`);
  }
  const root = STEPS[found[1].toLowerCase()] + (/[#♯]/.test(found[2]) ? 1 : found[2] ? -1 : 0);
  const kind = found[3].toLowerCase().replace(/\/.*$/, '');
  const minor = /^(m|min|-)(?!aj)/.test(kind);
  const third = /sus2/.test(kind) ? 2 : /sus/.test(kind) ? 5 : minor || /dim|°/.test(kind) ? 3 : 4;
  const fifth = /dim|°|b5/.test(kind) ? 6 : /aug|\+/.test(kind) ? 8 : 7;
  const seventh = /maj7|maj9|Δ/.test(kind) ? 11 : /dim7/.test(kind) ? 9 : /7|9/.test(kind) ? 10 : /6/.test(kind) ? 9 : 12;
  return { root: (root + 12) % 12, tones: [0, third, fifth, seventh, 12, 12 + third, 12 + fifth, 12 + seventh, /9|add9|sus2/.test(kind) ? 14 : 24] };
}

/** The tone a number means: 1 3 5 7 of the chord, 8 10 12 the same an octave up, 9 the colour on top. */
const DEGREES: Record<string, number> = { '1': 0, '3': 1, '5': 2, '7': 3, '8': 4, '10': 5, '12': 6, '14': 7, '9': 8 };

interface Note {
  part: string;
  time: number;
  hold: number;
  pitches: number[];
  force: number;
}

/** Reads a score into notes. Low notes stay low and the rest sits close together, whatever the chord is. */
function notesOf(score: Score): { notes: Note[]; bars: Array<{ start: number; section: number }>; seconds: number } {
  const beat = 60 / score.bpm;
  const bar = beat * 4;
  const swing = Math.min(0.6, Math.max(0, score.swing ?? 0)) * 0.5;
  const notes: Note[] = [];
  const bars: Array<{ start: number; section: number }> = [];
  let at = 0;
  score.sections.forEach((section, index) => {
    const names = section.chords.split(/[\s|,]+/).filter(Boolean);
    const chords = names.map(chord);
    if (!chords.length) {
      throw new Error('Every section needs chords.');
    }
    for (let n = 0; n < section.bars; n++, at += bar) {
      bars.push({ start: at, section: index });
      const now = chords[n % chords.length];
      for (const [name, pattern] of Object.entries(section.parts)) {
        const part = name.toLowerCase();
        const seat = SEATS[part];
        if (!seat) {
          throw new Error(`There is no part called "${name}". There are: ${PARTS.join(', ')}.`);
        }
        const lines = pattern.split('|').map((line) => line.trim());
        const line = lines[n % lines.length];
        const steps = part in DRUMS ? [...line.replace(/\s+/g, '')] : line.split(/\s+/).filter(Boolean);
        const step = bar / Math.max(1, steps.length);
        steps.forEach((token, i) => {
          if (/^[.\-_~]$/.test(token)) {
            return;
          }
          // Swing leans every second short step back.
          const time = at + i * step + (steps.length >= 8 && i % 2 ? step * swing : 0);
          const force = /^X|!$/.test(token) ? 1 : token === 'o' || /\?$/.test(token) ? 0.45 : 0.78;
          if (part in DRUMS) {
            notes.push({ part, time, hold: 0, pitches: [0], force });
            return;
          }
          let length = 1;
          while (/^[-_~]$/.test(steps[i + length] ?? '')) {
            length++;
          }
          const base = 12 * ((seat.octave ?? 4) + 1);
          const pitches = token
            .replace(/[!?]$/, '')
            .split('+')
            .map((word) => {
              const named = pitch(word);
              if (named !== null) {
                return named;
              }
              const [, up, degree, down] = /^(\^*)(\d+)(,*)$/.exec(word) ?? [];
              if (degree === undefined || DEGREES[degree] === undefined) {
                throw new Error(`"${word}" in ${name} is not a note. Use 1 3 5 7 8 9 for tones of the chord, or names like d4.`);
              }
              // Roots above F sit under the middle, so no chord makes everything jump.
              const root = now.root > 6 ? now.root - 12 : now.root;
              return base + root + now.tones[DEGREES[degree]] + 12 * (up.length - down.length);
            });
          notes.push({ part, time, hold: step * length * 0.96, pitches, force });
        });
      }
    }
  });
  return { notes, bars, seconds: at };
}

/** Plays a score. */
export function play(score: Score, options: { seconds?: number; seed?: number; crackle?: number; start?: number } = {}): Sound {
  const { notes, seconds: whole } = notesOf(score);
  const start = options.start ?? 0;
  const seconds = options.seconds ?? whole + 2.4;
  const seed = options.seed ?? 1;
  const chance = dice(seed * 31 + 7);
  const buses = new Map<string, Sound>();
  const wet = blank(seconds);
  const repeats = blank(seconds);
  const kicks: number[] = [];
  const known = new Map<string, Sound>();
  for (const note of notes) {
    const due = note.time + start;
    if (due >= seconds || due + note.hold < -0.05 || (due < -0.001 && !note.hold)) {
      continue;
    }
    const seat = SEATS[note.part];
    const bus = buses.get(note.part) ?? blank(seconds);
    buses.set(note.part, bus);
    const drum = DRUMS[note.part] as (typeof DRUMS)[string] | undefined;
    if (note.part === 'kick') {
      kicks.push(due);
    }
    // Nobody plays exactly on the line, or twice the same.
    const loose = drum ? 0.0025 : 0.005;
    const time = due < 0 ? due : Math.max(0, due + (chance() - 0.5) * loose);
    const force = note.force * (0.93 + chance() * 0.14);
    const variant = Math.floor(chance() * 3);
    note.pitches.forEach((pitched, i) => {
      const key = `${note.part}|${pitched}|${note.hold.toFixed(3)}|${note.force}|${variant}`;
      let sound = known.get(key);
      if (!sound) {
        sound = drum ? drum(note.force, seed + variant * 17) : PLAYERS[seat.plays ?? note.part]({ note: pitched, hold: note.hold, force: note.force, seed: seed + variant * 131 + pitched });
        known.set(key, sound);
      }
      // A chord is rolled a little, as fingers do.
      const roll = note.pitches.length > 1 && /piano|keys|pluck/.test(note.part) ? i * 0.009 : 0;
      lay(bus, sound, time + roll, (force / note.force) * seat.gain * (note.pitches.length > 1 ? 0.78 : 1), seat.pan ?? 0);
    });
  }
  const duck = new Float32Array(Math.ceil(seconds * RATE)).fill(1);
  for (const time of kicks) {
    const from = Math.round(time * RATE);
    for (let i = Math.max(0, -from); i < RATE * 0.26 && from + i < duck.length; i++) {
      duck[from + i] = Math.min(duck[from + i], 1 - Math.exp(-i / RATE / 0.085));
    }
  }
  const mix = blank(seconds);
  for (const [part, bus] of buses) {
    const seat = SEATS[part];
    for (let i = 0; i < mix.left.length; i++) {
      const gain = seat.duck ? 1 - seat.duck * (1 - duck[i]) : 1;
      const [l, r] = [bus.left[i] * gain, bus.right[i] * gain];
      mix.left[i] += l;
      mix.right[i] += r;
      if (seat.room) {
        wet.left[i] += l * seat.room;
        wet.right[i] += r * seat.room;
      }
      if (seat.echo) {
        repeats.left[i] += l * seat.echo;
        repeats.right[i] += r * seat.echo;
      }
    }
  }
  const delayed = echo(repeats, (60 / score.bpm) * 0.75, 0.42, 1);
  lay(mix, delayed, 0, 0.8);
  lay(wet, delayed, 0, 0.3);
  lay(mix, room(wet, 0.62, 0.36), 0, 0.95);
  if (options.crackle) {
    lay(mix, crackle(seconds, options.crackle, seed), 0);
  }
  if (start < 0) {
    // Coming in halfway a held note must not click.
    for (let i = 0; i < 400; i++) {
      mix.left[i] *= i / 400;
      mix.right[i] *= i / 400;
    }
  }
  return mix;
}

function crackle(seconds: number, amount: number, seed: number): Sound {
  const chance = dice(seed + 99);
  const sound = blank(seconds);
  const low = new Filter('band');
  for (let i = 0; i < sound.left.length; i++) {
    const hiss = low.run(chance() * 2 - 1, 5200) * 0.012;
    const pop = chance() < 0.00012 ? (chance() - 0.5) * 0.5 * chance() : 0;
    sound.left[i] = (hiss + pop) * amount;
    sound.right[i] = (hiss * 0.9 + pop * chance()) * amount;
  }
  return sound;
}

// ---- styles ----------------------------------------------------------------------------------------------------------

interface Layer {
  part: string;
  /** Joins in from this much energy, and leaves again above `until`. */
  from: number;
  until?: number;
  /** Ways of playing it. One is chosen for a track, and may change with the section. */
  lines: string[];
}

interface Style {
  about: string;
  bpm: number;
  swing?: number;
  crackle?: number;
  /** Chords for calm parts, and for full ones. */
  calm: string[];
  full: string[];
  layers: Layer[];
}

export const STYLES: Record<string, Style> = {
  documentary: {
    about: 'curious and driving: plucked figures, soft pulse, strings that arrive late. Explainers, stories, "how did this happen"',
    bpm: 106,
    calm: ['Dm Dm Bb Bb', 'Am Am F F', 'Dm F Bb Gm'],
    full: ['Dm Bb F C', 'Am F C G', 'Dm Gm Bb A'],
    layers: [
      { part: 'pluck', from: 0, lines: ['1 5 8 5 10 5 8 5 | 1 5 8 5 12 10 8 5', '1 . 5 8 . 5 10 . | 1 . 5 8 . 10 8 5', '8 5 1 5 8 5 10 8'] },
      { part: 'piano', from: 0.12, until: 0.75, lines: ['1+5+8 - - - . . 10? .', '1+5 - - - 3+8 - - -'] },
      { part: 'pad', from: 0.18, lines: ['1+5+10 - - -', '1+3+5 - - -'] },
      { part: 'bass', from: 0.34, until: 0.66, lines: ['1 - - - . . 1? .'] },
      { part: 'tick', from: 0.3, lines: ['x.o.x.o.x.o.x.oo'] },
      { part: 'softkick', from: 0.42, until: 0.72, lines: ['x.......x.......', 'x.....o.x.......'] },
      { part: 'shaker', from: 0.52, lines: ['o.x.o.x.o.x.o.x.'] },
      { part: 'pulse', from: 0.66, lines: ['1 1 1? 1 1 1? 1 1', '1 1? 1 1? 1 1? 5 1?'] },
      { part: 'bass', from: 0.66, lines: ['1 - . 1 - . 1 . | 1 - . 1 - . 5 8'] },
      { part: 'kick', from: 0.72, lines: ['x...x...x...x...', 'x..x..x.x..x..x.'] },
      { part: 'clap', from: 0.7, lines: ['....x.......x...'] },
      { part: 'short', from: 0.6, lines: ['8 8? 10 8? 12 8? 10 8?', '8 5? 8 10? 8 5? 12 10?'] },
      { part: 'strings', from: 0.78, lines: ['8 - - - 10 - - - | 12 - - - - - 10 -', '10 - - - - - 12 - | 8 - - - - - - -'] },
      { part: 'hat', from: 0.82, lines: ['..x...x...x...x.'] },
    ],
  },
  tension: {
    about: 'dark and waiting: low drone, ticking, far drums. Mysteries, crime, "something is wrong"',
    bpm: 84,
    calm: ['Cm Cm Cm Cm', 'Dm Dm Dm Dm'],
    full: ['Cm Ab Fm G', 'Dm Bb Gm A'],
    layers: [
      { part: 'pad', from: 0, lines: ['1,+5,+1 - - -'] },
      { part: 'tick', from: 0.1, lines: ['x...o...x...o...', 'x.o.x.o.x.o.x.o.'] },
      { part: 'piano', from: 0.22, lines: ['1 - - . . 3? - . | . . . . 9? - - .', '. . 8 - . . 10? -'] },
      { part: 'deep', from: 0.32, lines: ['1 - - - . . . . | . . . . . . . .'] },
      { part: 'tom', from: 0.45, lines: ['X......o........', 'X.....o.x.......'] },
      { part: 'pulse', from: 0.5, lines: ['1 1? 1? 1 1? 1? 1 1?'] },
      { part: 'short', from: 0.6, lines: ['1 3 1 5 1 3 1 7', '8 7 8 10 8 7 5 7'] },
      { part: 'strings', from: 0.68, lines: ['8 - - - - - - - | 9 - - - - - - -'] },
      { part: 'brass', from: 0.8, lines: ['1+5 - - - . . . .'] },
      { part: 'kick', from: 0.76, lines: ['x.....x.x.......'] },
      { part: 'snare', from: 0.84, lines: ['........X.......'] },
    ],
  },
  upbeat: {
    about: 'bright and moving: snaps, bouncing bass, bells. Launches, tutorials, good news',
    bpm: 118,
    calm: ['Fmaj7 C Dm Bb', 'Gmaj7 D Em C'],
    full: ['F C Dm Bb', 'G D Em C', 'C G Am F'],
    layers: [
      { part: 'keys', from: 0, lines: ['1+5+8 - . 3+8 - . 5+10 . | 1+5+8 - . 3+8 - . 7? .', '. 3+5+8 . 3+5+8 . . 3+5+8 .'] },
      { part: 'snap', from: 0.2, until: 0.66, lines: ['....x.......x...'] },
      { part: 'bass', from: 0.3, lines: ['1 . . 1 . 8 . 5 | 1 . . 1 . 5 8 .', '1 . 1 . . 8 5 .'] },
      { part: 'pluck', from: 0.38, lines: ['8 . 10 . 12 . 10 8 | . 8 . 10 . 12 . .', '12 10 8 . 10 8 5 .'] },
      { part: 'kick', from: 0.45, lines: ['x...x...x...x...', 'x..o..x.x..o..x.'] },
      { part: 'shaker', from: 0.4, lines: ['o.x.o.x.o.x.o.x.', 'ooxoooxoooxoooxo'] },
      { part: 'clap', from: 0.66, lines: ['....x.......x...', '....x.......x..o'] },
      { part: 'openhat', from: 0.62, lines: ['..x...x...x...x.'] },
      { part: 'pad', from: 0.5, lines: ['1+3+5 - - -'] },
      { part: 'bell', from: 0.72, lines: ['12 . . 10 . . 8 . | . . 10 . 12 . . .', '8 . 12 . . 10 . . | 8 . . . . . . .'] },
      { part: 'strings', from: 0.86, lines: ['8 - - - 12 - 10 -'] },
    ],
  },
  minimal: {
    about: 'clean and precise: few notes, much space, small sounds. Product films, interfaces, design',
    bpm: 112,
    calm: ['Am7 Am7 Fmaj7 Fmaj7', 'Dsus2 Dsus2 Bm7 Bm7'],
    full: ['Am7 Fmaj7 C G', 'D A Bm7 G'],
    layers: [
      { part: 'pluck', from: 0, lines: ['1 . . 8 . . 5 . | . . 10 . . 8 . .', '. 8 . . 5 . . 10'] },
      { part: 'softkick', from: 0.24, until: 0.7, lines: ['x.........x.....', 'x.......x.......'] },
      { part: 'rim', from: 0.3, lines: ['....x..o....x...', '......x.....x..o'] },
      { part: 'pad', from: 0.26, lines: ['1+5+9 - - -'] },
      { part: 'bass', from: 0.42, lines: ['1 - . . 1 . . . | 1 - . . . . 5? .'] },
      { part: 'tick', from: 0.45, lines: ['x.ox.ox.x.ox.oxo'] },
      { part: 'snap', from: 0.55, lines: ['....x.......x...'] },
      { part: 'kick', from: 0.7, lines: ['x..x......x.....', 'x...x...x...x...'] },
      { part: 'bell', from: 0.6, lines: ['. . 12 . . . 10 . | . . . . 8 . . .'] },
      { part: 'hat', from: 0.74, lines: ['..x...x...x...x.'] },
      { part: 'pulse', from: 0.82, lines: ['1 . 1? 1 . 1? 1 .'] },
    ],
  },
  cinematic: {
    about: 'wide and rising: piano alone, then strings, then drums that shake the room. Trailers, space, history',
    bpm: 76,
    calm: ['Dm Bb F C', 'Em C G D'],
    full: ['Dm Bb F C', 'Em C G D', 'Bm G D A'],
    layers: [
      { part: 'piano', from: 0, lines: ['1 5 8 10 8 5 8 5', '1+5 - 8 - 10 - 8 -'] },
      { part: 'pad', from: 0.14, lines: ['1+5+10 - - -'] },
      { part: 'strings', from: 0.32, lines: ['8 - - - - - - - | 10 - - - 9 - - -', '5 - - - 8 - - -'] },
      { part: 'deep', from: 0.42, lines: ['1 - - - - - . .'] },
      { part: 'short', from: 0.5, lines: ['1 5 8 5 1 5 8 5 1 5 10 5 1 5 8 5', '8 8? 8? 8 8? 8? 8 8? 10 10? 10? 10 10? 10? 12 10'] },
      { part: 'tom', from: 0.56, lines: ['X.....x.....x.o.', 'X..x..x.X..x..oo'] },
      { part: 'brass', from: 0.7, lines: ['1+5 - - - - - - . | 3+5 - - - - - 5 .'] },
      { part: 'lead', from: 0.82, lines: ['8 - - 10 - - 12 - | 10 - 9 - 8 - - -'] },
      { part: 'snare', from: 0.86, lines: ['........X.......', '....x.......x.oo'] },
      { part: 'kick', from: 0.78, lines: ['X.....x.X.......'] },
    ],
  },
  lofi: {
    about: 'warm and unhurried: dusty keys, lazy drums. Vlogs, study, talking over it',
    bpm: 80,
    swing: 0.42,
    crackle: 0.9,
    calm: ['Fmaj7 Em7 Dm7 Cmaj7', 'Am7 Dm7 Gmaj7 Cmaj7'],
    full: ['Fmaj7 Em7 Dm7 Cmaj7', 'Dm7 G7 Cmaj7 Am7'],
    layers: [
      { part: 'keys', from: 0, lines: ['1+3+7+9 - - - . . 5? . | 1+3+7+9 - - . 3+7 - - .', '. 3+7+9 - - . 3+5+7 - .'] },
      { part: 'softkick', from: 0.2, lines: ['x......x..x.....', 'x.....o..xx.....'] },
      { part: 'rim', from: 0.24, until: 0.55, lines: ['....x.......x...'] },
      { part: 'bass', from: 0.3, lines: ['1 - . . 5? . 1 . | 1 - - . . 7? 5 .'] },
      { part: 'hat', from: 0.36, lines: ['x.o.x.o.x.o.x.oo'] },
      { part: 'snare', from: 0.55, lines: ['....x.......x..o'] },
      { part: 'bell', from: 0.55, lines: ['. . 12 10 . 8 . . | . . . 9 . 5 . .', '12 . 10 . . . 8 . | . . . . . . . .'] },
      { part: 'pad', from: 0.6, lines: ['1+5+7 - - -'] },
    ],
  },
  phonk: {
    about: 'hard and hypnotic: growling bass, rolling hats, a bell that repeats. Edits, sport, cars, memes',
    bpm: 132,
    calm: ['Fm Fm Db Db', 'Em Em C C'],
    full: ['Fm Fm Db C', 'Em Em C B'],
    layers: [
      { part: 'bell', from: 0, lines: ['8 . 10 8 . 8 12 . | 8 . 10 8 . 7 5 .', '8 8 . 10 . 8 7 5'] },
      { part: 'pad', from: 0, until: 0.6, lines: ['1+5 - - -'] },
      { part: 'hat', from: 0.3, lines: ['x.xxx.x.x.xxx.xx', 'x.x.x.xxx.x.xxxx'] },
      { part: 'deep', from: 0.45, lines: ['1 . . 1 . . 1 . | 1 . . 1 . 5 8 .', '1 - . 1 . 1 . .'] },
      { part: 'kick', from: 0.5, lines: ['X..x..x...x..x..', 'X.....x.X..x....'] },
      { part: 'snare', from: 0.55, lines: ['........X.......', '....X.......X...'] },
      { part: 'openhat', from: 0.66, lines: ['......x.......x.'] },
      { part: 'lead', from: 0.76, lines: ['8 - . 10 - . 7 - | 8 - . 5 - - - .'] },
      { part: 'brass', from: 0.86, lines: ['1+5! - . . 1+5 . . .'] },
    ],
  },
  house: {
    about: 'four to the floor: steady kick, offbeat hats, chords that pump. Fashion, nightlife, fast montages',
    bpm: 124,
    calm: ['Am7 Fmaj7 Am7 Em7', 'Cm7 Abmaj7 Cm7 Gm7'],
    full: ['Am F C G', 'Cm Ab Eb Bb'],
    layers: [
      { part: 'keys', from: 0, lines: ['. 1+3+7 . . 1+3+7 . . 1+3+7 | . . 1+3+7 . . 1+3+7 . .'] },
      { part: 'shaker', from: 0.2, lines: ['ooxoooxoooxoooxo'] },
      { part: 'kick', from: 0.34, lines: ['x...x...x...x...'] },
      { part: 'bass', from: 0.42, lines: ['. 1 . 1 . 1 . 1', '. 1 . 8 . 1 5 .'] },
      { part: 'openhat', from: 0.46, lines: ['..x...x...x...x.'] },
      { part: 'clap', from: 0.52, lines: ['....x.......x...'] },
      { part: 'pad', from: 0.5, lines: ['1+3+5+7 - - -'] },
      { part: 'pluck', from: 0.64, lines: ['8 . . 10 . . 12 . | . 10 . . 8 . . .'] },
      { part: 'strings', from: 0.8, lines: ['12 - - - 10 - - -'] },
    ],
  },
};

export interface Track {
  style: string;
  seconds: number;
  bpm?: number;
  /** Energy over time: [[0, 0.2], [8, 0.9]] is calm that breaks open at 8 seconds. 0 to 1. */
  energy?: Array<[number, number]>;
  /** Moments a bar should start on: a drop, a reveal. */
  moments?: number[];
  seed?: number;
}

export interface Composed {
  sound: Sound;
  score: Score;
  bpm: number;
  beats: number[];
  bars: number[];
  /** How far each wanted moment is from the bar line it got, in seconds. */
  missed: Array<{ moment: number; bar: number }>;
}

const energyAt = (curve: Array<[number, number]>, time: number): number => {
  const before = curve.filter(([at]) => at <= time + 0.001).at(-1) ?? curve[0];
  const after = curve.find(([at]) => at > time + 0.001);
  // Energy is a plan of sections, not a slope: a step to the next level is heard, a slide isn't. Long gaps rise.
  if (!after || after[0] - before[0] < 6 || after[1] <= before[1]) {
    return before[1];
  }
  return before[1] + (after[1] - before[1]) * 0.45 * ((time - before[0]) / (after[0] - before[0]));
};

/**
 * The tempo near the wanted one, and the beat to come in on, that put bar lines closest to the moments. A track may
 * start on the second, third or fourth beat of its first bar, the way a pickup does.
 */
export function fitTempo(bpm: number, moments: number[], slack = 0.1): { bpm: number; pickup: number } {
  let best = { bpm, pickup: 0 };
  if (!moments.length) {
    return best;
  }
  let least = Infinity;
  for (let tried = bpm * (1 - slack); tried <= bpm * (1 + slack); tried += 0.05) {
    const bar = 240 / tried;
    for (let pickup = 0; pickup < 4; pickup++) {
      const cost = moments.reduce((sum, moment) => {
        const bars = moment / bar + pickup / 4;
        return sum + ((bars - Math.round(bars)) * bar) ** 2;
      }, 0);
      const total = Math.sqrt(cost / moments.length) + Math.abs(tried / bpm - 1) * 0.05 + (pickup ? 0.004 : 0);
      if (total < least) {
        least = total;
        best = { bpm: Math.round(tried * 100) / 100, pickup };
      }
    }
  }
  return best;
}

/** Writes and plays a track. */
export function compose(track: Track): Composed {
  const style = STYLES[track.style];
  if (!style) {
    throw new Error(`There is no style called "${track.style}". There are: ${Object.keys(STYLES).join(', ')}.`);
  }
  const seconds = Math.min(600, Math.max(2, track.seconds));
  const seed = track.seed ?? 1;
  const chance = dice(seed * 7919);
  const pick = <T>(list: T[]): T => list[Math.floor(chance() * list.length)];
  const moments = (track.moments ?? []).filter((time) => time > 0.5 && time < seconds);
  const { bpm, pickup } = fitTempo(track.bpm ?? style.bpm, moments);
  const bar = 240 / bpm;
  // The first bar line may lie before the film starts.
  const start = (-pickup * bar) / 4;
  const at = (n: number): number => start + n * bar;
  const curve = (track.energy?.length ? track.energy.toSorted((a, b) => a[0] - b[0]) : [[0, 0.35], [seconds * 0.25, 0.7], [seconds * 0.6, 0.95]]) as Array<[number, number]>;
  const [calm, full] = [pick(style.calm), pick(style.full)];
  const lines = style.layers.map((layer) => [pick(layer.lines), pick(layer.lines)]);
  const count = Math.max(1, Math.ceil((seconds - start) / bar - 0.15));

  const sections: Section[] = [];
  let level = -1;
  for (let n = 0; n < count; n++) {
    const energy = Math.min(1, Math.max(0, energyAt(curve, Math.max(0, at(n) + 0.05))));
    const rise = n + 1 < count ? energyAt(curve, Math.max(0, at(n + 1) + 0.05)) - energy : 0;
    const chords = energy < 0.5 ? calm : full;
    const names = chords.split(/\s+/);
    const parts: Record<string, string> = {};
    style.layers.forEach((layer, i) => {
      if (energy >= layer.from && !(layer.until !== undefined && energy >= layer.until)) {
        parts[layer.part] = lines[i][Math.floor(n / 8) % 2].split('|')[n % lines[i][Math.floor(n / 8) % 2].split('|').length].trim();
      }
    });
    if (n === count - 1 && count > 2) {
      // The last bar is one chord that rings out.
      const last: Record<string, string> = {};
      for (const [part, how] of [['piano', '1+5+8 - - -'], ['pad', '1+5+10 - - -'], ['bass', '1 - - -'], ['deep', '1 - - -'], ['tom', 'X...............'], ['keys', '1+3+7 - - -'], ['pluck', '1+5+8 - - -'], ['strings', '8 - - -'], ['bell', '12 - - -']]) {
        if (part in parts) {
          last[part] = how;
        }
      }
      sections.push({ bars: 1, chords: names[0], parts: Object.keys(last).length ? last : { piano: '1+5+8 - - -' } });
      break;
    }
    if (rise > 0.18) {
      // Something big is next: the drums run up to it, and the bass gets out of the way.
      if ('snare' in parts || 'clap' in parts || rise > 0.3) {
        parts[/tension|cinematic/.test(track.style) ? 'tom' : 'snare'] = 'o...o...o.o.xxxx';
      }
      delete parts.kick;
      delete parts.bass;
      delete parts.deep;
    }
    if (energy - level > 0.18 && level >= 0) {
      // It arrives.
      parts.tom = parts.tom ? `X${parts.tom.slice(1)}` : 'X...............';
      if (parts.hat || parts.openhat || energy > 0.7) {
        parts.openhat = parts.openhat ? `X${parts.openhat.slice(1)}` : 'X...............';
      }
    }
    level = energy;
    sections.push({ bars: 1, chords: names[n % names.length], parts });
  }
  const score: Score = { bpm, ...(style.swing ? { swing: style.swing } : {}), sections };
  const mix = play(score, { seconds, seed, crackle: style.crackle, start });
  // Air rushing in before each big step.
  for (let n = 1; n < sections.length; n++) {
    const [before, now] = [energyAt(curve, Math.max(0, at(n - 1) + 0.05)), energyAt(curve, Math.max(0, at(n) + 0.05))];
    if (now - before > 0.18 && at(n) > 0.4) {
      const { sound } = effect('riser', { seconds: Math.min(bar, at(n)), power: 0.55, seed: seed + n });
      lay(mix, sound, at(n) - sound.left.length / RATE, 0.3);
    }
  }
  const ending = Math.round(Math.min(1.4, seconds / 5) * RATE);
  for (let i = 0; i < ending; i++) {
    const gain = (i / ending) ** 1.4;
    mix.left[mix.left.length - 1 - i] *= gain;
    mix.right[mix.right.length - 1 - i] *= gain;
  }
  const ms = (time: number): number => Math.round(time * 1000) / 1000;
  const bars = Array.from({ length: count + 1 }, (_, n) => ms(at(n))).filter((time) => time >= 0 && time < seconds);
  return {
    sound: master(mix),
    score,
    bpm,
    beats: Array.from({ length: (count + 1) * 4 }, (_, n) => ms(start + (n * bar) / 4)).filter((time) => time >= 0 && time < seconds),
    bars,
    missed: moments.map((moment) => ({ moment, bar: bars.reduce((near, time) => (Math.abs(time - moment) < Math.abs(near - moment) ? time : near), bars[0] ?? 0) })),
  };
}

/** Puts a year of one-bar sections back together, so a score is short enough to read and change. */
export function brief(score: Score): Score {
  const sections: Section[] = [];
  for (const section of score.sections) {
    const last = sections.at(-1);
    if (last && JSON.stringify(last.parts) === JSON.stringify(section.parts) && section.bars === 1) {
      last.bars++;
      last.chords += ` ${section.chords}`;
    } else {
      sections.push({ ...section });
    }
  }
  return { ...score, sections };
}

// ---- effects ---------------------------------------------------------------------------------------------------------

export interface EffectOptions {
  seconds?: number;
  power?: number;
  /** Higher or lower: 1 is as it is, 2 an octave up. */
  pitch?: number;
  seed?: number;
}

export interface Effect {
  sound: Sound;
  /** When it lands, in seconds from its start: put this on the frame where the thing happens. */
  lands: number;
}

type Maker = (options: { seconds: number; power: number; pitch: number; chance: () => number; seed: number }) => Effect;

const bump = (t: number, at: number, rise: number, fall: number): number => (t < at ? Math.exp(-(((t - at) / rise) ** 2)) : Math.exp(-(((t - at) / fall) ** 2)));

/** Air moving past: noise through a filter that opens as it comes close and closes as it goes. */
const passing =
  (low: number, high: number, narrow: number): Maker =>
  ({ seconds, power, pitch, chance }) => {
    const sound = blank(seconds);
    const [a, b, c] = [new Filter('band'), new Filter('band'), new Filter('low')];
    const lands = seconds * 0.58;
    for (let i = 0; i < sound.left.length; i++) {
      const t = i / RATE;
      const near = bump(t, lands, seconds * 0.25, seconds * 0.17);
      const corner = (low + (high - low) * near) * pitch;
      const noise = chance() * 2 - 1;
      const air = a.run(noise, corner, narrow) + 0.45 * b.run(noise, corner * 2.1, narrow) + 0.5 * c.run(noise, 160 + 260 * near);
      const side = Math.max(-1, Math.min(1, ((t - lands) / seconds) * 2.6));
      sound.left[i] = air * near * power * 0.95 * Math.sqrt((1 - side * 0.72) / 1.2);
      sound.right[i] = air * near * power * 0.95 * Math.sqrt((1 + side * 0.72) / 1.2);
    }
    return { sound, lands };
  };

const with_room = (dry: Sound, size: number, wet: number): Sound => {
  lay(dry, room({ left: dry.left.slice(), right: dry.right.slice() }, size, 0.34), 0, wet);
  return dry;
};

const tone = (sound: Sound, at: number, frequency: number, life: number, level: number, bend = 0): void => {
  let phase = 0;
  for (let i = Math.round(at * RATE); i < sound.left.length; i++) {
    const t = i / RATE - at;
    phase += (frequency * (1 + bend * Math.exp(-t / 0.018))) / RATE;
    const value = Math.sin(Math.PI * 2 * phase) * Math.exp(-t / life) * Math.min(1, t / 0.0012) * level;
    sound.left[i] += value;
    sound.right[i] += value;
  }
};

const grit = (sound: Sound, at: number, corner: number, life: number, level: number, chance: () => number, narrow = 1.2, pan = 0): void => {
  const band = new Filter('band');
  for (let i = Math.max(0, Math.round(at * RATE)); i < sound.left.length; i++) {
    const t = i / RATE - at;
    if (t > life * 9) {
      break;
    }
    const value = band.run(chance() * 2 - 1, corner, narrow) * Math.exp(-t / life) * level;
    sound.left[i] += value * (1 - Math.max(0, pan));
    sound.right[i] += value * (1 + Math.min(0, pan));
  }
};

export const EFFECTS: Record<string, { about: string; seconds: number; make: Maker }> = {
  whoosh: { about: 'something passes: moves, transitions', seconds: 0.75, make: passing(320, 2300, 1.1) },
  swish: { about: 'small and quick: text, cards, cursors', seconds: 0.3, make: passing(1500, 5600, 1.5) },
  flyby: {
    about: 'big and heavy goes by: planes, trucks, planets',
    seconds: 1.8,
    make: (options) => {
      const made = passing(110, 900, 0.9)(options);
      let phase = 0;
      for (let i = 0; i < made.sound.left.length; i++) {
        const t = i / RATE;
        phase += ((92 * options.pitch * (1.18 - 0.36 / (1 + Math.exp(-(t - made.lands) * 14)))) / RATE) * 1;
        const near = bump(t, made.lands, options.seconds * 0.27, options.seconds * 0.2);
        const engine = Math.tanh(Math.sin(Math.PI * 2 * phase) + 0.6 * Math.sin(Math.PI * 2 * phase * 2.02) + 0.35 * Math.sin(Math.PI * 2 * phase * 3.01)) * near * 0.4 * options.power;
        made.sound.left[i] += engine;
        made.sound.right[i] += engine;
      }
      return made;
    },
  },
  hit: {
    about: 'a hard landing with weight: titles, reveals',
    seconds: 1.5,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      tone(sound, 0.004, 52 * pitch, 0.34, 0.95 * power, 2.4);
      tone(sound, 0.004, 104 * pitch, 0.13, 0.4 * power, 1.4);
      grit(sound, 0.003, 1900 * pitch, 0.02, 1.5 * power, chance, 0.8);
      grit(sound, 0.003, 360 * pitch, 0.1, 1.1 * power, chance, 0.8);
      return { sound: with_room(sound, 0.55, 0.5), lands: 0.006 };
    },
  },
  boom: {
    about: 'deep and long: the floor drops',
    seconds: 3,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      let phase = 0;
      for (let i = 0; i < sound.left.length; i++) {
        const t = i / RATE;
        phase += ((30 + 62 * Math.exp(-t / 0.35)) * pitch) / RATE;
        const value = Math.tanh(Math.sin(Math.PI * 2 * phase) * 1.8) * Math.exp(-t / (seconds * 0.27)) * Math.min(1, t / 0.004) * 0.82 * power;
        sound.left[i] += value;
        sound.right[i] += value;
      }
      grit(sound, 0.002, 240, 0.16, 1.1 * power, chance, 0.7);
      return { sound: with_room(sound, 0.85, 0.45), lands: 0.008 };
    },
  },
  thud: {
    about: 'soft landing: objects on a table, stamps',
    seconds: 0.4,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      tone(sound, 0.002, 88 * pitch, 0.055, 0.9 * power, 0.9);
      grit(sound, 0.001, 620 * pitch, 0.016, 1.1 * power, chance, 0.8);
      return { sound: with_room(sound, 0.15, 0.2), lands: 0.004 };
    },
  },
  riser: {
    about: 'tension that climbs and ends where the next thing starts',
    seconds: 2,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      const [a, b] = [new Filter('band'), new Filter('band')];
      let phase = 0;
      for (let i = 0; i < sound.left.length; i++) {
        const along = i / sound.left.length;
        const level = along ** 2.3 * power;
        phase += (180 * pitch * 2 ** (along * 2)) / RATE;
        const shake = 0.75 + 0.25 * Math.sin(Math.PI * 2 * (4 * along + 9 * along * along) * seconds);
        const whine = (((phase % 1) * 2 - 1) * 0.16 + Math.sin(Math.PI * 4 * phase) * 0.08) * shake;
        const corner = (500 + 7600 * along ** 1.6) * pitch;
        sound.left[i] = (a.run(chance() * 2 - 1, corner, 1.6) * 0.8 + whine) * level;
        sound.right[i] = (b.run(chance() * 2 - 1, corner * 1.04, 1.6) * 0.8 + whine) * level;
      }
      return { sound, lands: seconds };
    },
  },
  swell: {
    about: 'a sound played backwards: a breath before a cut',
    seconds: 1.2,
    make: ({ seconds, power, pitch, seed }) => {
      const sound = blank(seconds);
      for (const note of [50, 57, 62, 65, 69]) {
        lay(sound, PLAYERS.piano({ note: note + Math.round(12 * Math.log2(pitch)), hold: seconds, force: 0.7, seed: seed + note }), 0, 0.5 * power);
      }
      with_room(sound, 0.75, 0.8);
      sound.left.reverse();
      sound.right.reverse();
      for (let i = 0; i < 300; i++) {
        sound.left[sound.left.length - 1 - i] *= i / 300;
        sound.right[sound.right.length - 1 - i] *= i / 300;
      }
      return { sound, lands: seconds };
    },
  },
  drop: {
    about: 'falls away: things shutting down, jokes that end',
    seconds: 1.1,
    make: ({ seconds, power, pitch }) => {
      const sound = blank(seconds);
      let phase = 0;
      for (let i = 0; i < sound.left.length; i++) {
        const t = i / RATE;
        phase += (520 * pitch * Math.exp(-t / (seconds * 0.3)) + 34) / RATE;
        const value = Math.tanh(Math.sin(Math.PI * 2 * phase) * 1.7) * Math.min(1, t / 0.006) * (1 - t / seconds) ** 1.2 * 0.6 * power;
        sound.left[i] = value;
        sound.right[i] = value;
      }
      return { sound, lands: 0.01 };
    },
  },
  click: {
    about: 'a mouse or a button',
    seconds: 0.09,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      grit(sound, 0.001, 3600 * pitch, 0.0022, 2.2 * power, chance, 1.6);
      tone(sound, 0.001, 1650 * pitch, 0.004, 0.32 * power);
      grit(sound, 0.052, 4300 * pitch, 0.0016, 1.2 * power, chance, 1.6);
      return { sound, lands: 0.001 };
    },
  },
  pop: {
    about: 'something small appears',
    seconds: 0.16,
    make: ({ seconds, power, pitch }) => {
      const sound = blank(seconds);
      let phase = 0;
      for (let i = 0; i < sound.left.length; i++) {
        const t = i / RATE;
        phase += (330 + 620 * Math.min(1, t / 0.03)) * (pitch / RATE);
        const value = Math.sin(Math.PI * 2 * phase) * Math.min(1, t / 0.002) * Math.exp(-t / 0.024) * 0.8 * power;
        sound.left[i] = value;
        sound.right[i] = value;
      }
      return { sound, lands: 0.004 };
    },
  },
  tick: {
    about: 'one tick: counters, lists, clocks',
    seconds: 0.06,
    make: ({ power, pitch, chance, seconds }) => {
      const sound = blank(seconds);
      grit(sound, 0.001, 5200 * pitch, 0.003, 2.4 * power, chance, 4);
      tone(sound, 0.001, 2700 * pitch, 0.005, 0.26 * power);
      return { sound, lands: 0.001 };
    },
  },
  typing: {
    about: 'keys for as long as the text takes',
    seconds: 1.5,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      for (let t = 0.004; t < seconds - 0.09; t += 0.062 + chance() * 0.07) {
        const pan = (chance() - 0.5) * 0.5;
        const key = 0.75 + chance() * 0.5;
        grit(sound, t, 2300 * pitch * key, 0.005, 1.1 * power, chance, 1.4, pan);
        grit(sound, t + 0.006, 620 * pitch * key, 0.012, 0.8 * power, chance, 1.1, pan);
        grit(sound, t + 0.055, 3100 * pitch * key, 0.003, 0.35 * power, chance, 1.6, pan);
      }
      return { sound, lands: 0.004 };
    },
  },
  shutter: {
    about: 'a camera takes a picture',
    seconds: 0.34,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      for (const [at, corner, life, level] of [[0.002, 2600, 0.006, 2], [0.012, 900, 0.014, 1.5], [0.05, 1700, 0.01, 0.7], [0.096, 3100, 0.005, 1.8], [0.104, 1100, 0.018, 1.2]]) {
        grit(sound, at, corner * pitch, life, level * power, chance, 1.5);
      }
      tone(sound, 0.012, 210 * pitch, 0.012, 0.5 * power);
      return { sound: with_room(sound, 0.12, 0.18), lands: 0.004 };
    },
  },
  paper: {
    about: 'paper slides or unfolds: collage, documents',
    seconds: 0.5,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      const [a, b] = [new Filter('band'), new Filter('high')];
      let rough = 0;
      for (let i = 0; i < sound.left.length; i++) {
        const t = i / RATE;
        if (i % 90 === 0) {
          rough = 0.25 + 0.75 * chance() ** 2;
        }
        const level = bump(t, seconds * 0.4, seconds * 0.24, seconds * 0.3);
        const noise = chance() * 2 - 1;
        const spark = chance() < 0.004 ? (chance() - 0.5) * 1.6 : 0;
        const value = (a.run(noise * rough, 3300 * pitch, 0.8) + b.run(spark, 1800)) * level * 0.85 * power;
        sound.left[i] = value * 1.05;
        sound.right[i] = value * 0.92;
      }
      return { sound, lands: seconds * 0.4 };
    },
  },
  tear: {
    about: 'paper torn: a rip between two things',
    seconds: 0.55,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      const a = new Filter('band');
      let next = 0;
      let spark = 0;
      for (let i = 0; i < sound.left.length; i++) {
        const along = i / sound.left.length;
        if (i >= next) {
          spark = 0.5 + chance();
          next = i + 40 + chance() * 190;
        }
        spark *= 0.985;
        const value = a.run((chance() * 2 - 1) * spark, (1500 + 2600 * along) * pitch, 0.9) * Math.sin(Math.PI * along ** 0.7) * 1.5 * power;
        sound.left[i] = value;
        sound.right[i] = value * 0.94;
      }
      return { sound, lands: 0.05 };
    },
  },
  ding: {
    about: 'a small bell: ideas, right answers',
    seconds: 1.6,
    make: ({ seconds, power, pitch }) => {
      const sound = blank(seconds);
      for (const [ratio, level, life] of [[1, 0.5, 0.5], [2.01, 0.24, 0.32], [3.9, 0.13, 0.16], [5.4, 0.07, 0.09]]) {
        tone(sound, 0.002, 1320 * pitch * ratio, life, level * power);
      }
      return { sound: with_room(sound, 0.4, 0.3), lands: 0.003 };
    },
  },
  done: {
    about: 'two notes up: it worked',
    seconds: 1.1,
    make: ({ seconds, power, pitch }) => {
      const sound = blank(seconds);
      for (const [at, frequency] of [[0.002, 784], [0.11, 1175]]) {
        tone(sound, at, frequency * pitch, 0.24, 0.42 * power);
        tone(sound, at, frequency * pitch * 2, 0.11, 0.14 * power);
      }
      return { sound: with_room(sound, 0.3, 0.25), lands: 0.112 };
    },
  },
  wrong: {
    about: 'a dull buzz: no',
    seconds: 0.42,
    make: ({ seconds, power, pitch }) => {
      const sound = blank(seconds);
      const low = new Filter('low');
      for (let i = 0; i < sound.left.length; i++) {
        const t = i / RATE;
        const on = t < 0.13 || (t > 0.18 && t < 0.38) ? 1 : 0;
        const value = low.run((Math.sin(Math.PI * 2 * 147 * pitch * t) > 0 ? 1 : -1) * 0.5 + (Math.sin(Math.PI * 2 * 139 * pitch * t) > 0 ? 0.5 : -0.5) * 0.5, 1500) * on * 0.5 * power;
        sound.left[i] = value;
        sound.right[i] = value;
      }
      return { sound, lands: 0.002 };
    },
  },
  glitch: {
    about: 'digital stutter: errors, hacks, hard cuts',
    seconds: 0.4,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      let kind = 0;
      let next = 0;
      let frequency = 400;
      let held = 0;
      for (let i = 0; i < sound.left.length; i++) {
        if (i >= next) {
          kind = Math.floor(chance() * 4);
          frequency = (120 + chance() ** 2 * 5200) * pitch;
          next = i + RATE * (0.008 + chance() * 0.045);
        }
        if (i % 7 === 0) {
          held = chance() * 2 - 1;
        }
        const t = i / RATE;
        const value = (kind === 0 ? 0 : kind === 1 ? held * 0.7 : kind === 2 ? Math.sign(Math.sin(Math.PI * 2 * frequency * t)) * 0.5 : Math.sin(Math.PI * 2 * frequency * t * (1 + (i % 480) / 480)) * 0.7) * power * 0.62;
        sound.left[i] = value * (kind === 1 ? 0.5 : 1);
        sound.right[i] = value * (kind === 2 ? 0.5 : 1);
      }
      return { sound, lands: 0.002 };
    },
  },
  sparkle: {
    about: 'high notes running up: magic, stars, something new',
    seconds: 1.5,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      [84, 88, 91, 96, 100, 103, 108].forEach((note, i) => {
        const at = 0.004 + i * 0.052 + chance() * 0.012;
        const one = blank(seconds);
        tone(one, at, hertz(note) * pitch, 0.24, 0.2 * power);
        tone(one, at, hertz(note) * pitch * 2.76, 0.07, 0.06 * power);
        lay(sound, one, 0, 1, (chance() - 0.5) * 1.2);
      });
      return { sound: with_room(sound, 0.7, 0.6), lands: 0.3 };
    },
  },
  heartbeat: {
    about: 'two beats, close',
    seconds: 1,
    make: ({ seconds, power, pitch }) => {
      const sound = blank(seconds);
      tone(sound, 0.004, 48 * pitch, 0.07, 0.95 * power, 0.6);
      tone(sound, 0.27, 43 * pitch, 0.085, 0.75 * power, 0.5);
      return { sound, lands: 0.008 };
    },
  },
  static: {
    about: 'radio noise and old tape, as long as needed',
    seconds: 2,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      const [a, b] = [new Filter('band'), new Filter('high')];
      let drift = 0;
      for (let i = 0; i < sound.left.length; i++) {
        drift += (chance() - 0.5) * 0.004 - drift * 0.0002;
        const noise = chance() * 2 - 1;
        const value = (a.run(noise, 1900 * pitch, 0.7) * 0.45 + b.run(chance() < 0.0009 ? noise * 2 : 0, 900)) * (0.7 + drift * 3) * Math.min(1, i / 900, (sound.left.length - i) / 900) * power * 0.6;
        sound.left[i] = value;
        sound.right[i] = value * 0.93 + (chance() - 0.5) * 0.03 * power;
      }
      return { sound, lands: 0 };
    },
  },
  air: {
    about: 'a room or wind, barely there: under scenes so silence is not dead',
    seconds: 6,
    make: ({ seconds, power, pitch, chance }) => {
      const sound = blank(seconds);
      const [a, b] = [new Filter('low'), new Filter('low')];
      for (let i = 0; i < sound.left.length; i++) {
        const t = i / RATE;
        const gust = 0.6 + 0.25 * Math.sin(t * 0.9) + 0.15 * Math.sin(t * 2.3 + 1);
        const edge = Math.min(1, t / 0.6, (seconds - t) / 0.6) * power * 1.5;
        sound.left[i] = a.run(chance() * 2 - 1, (280 + 220 * gust) * pitch) * gust * edge;
        sound.right[i] = b.run(chance() * 2 - 1, (300 + 200 * gust) * pitch) * gust * edge;
      }
      return { sound, lands: 0 };
    },
  },
};

export function effect(kind: string, options: EffectOptions = {}): Effect {
  const found = EFFECTS[kind];
  if (!found) {
    throw new Error(`There is no sound called "${kind}". There are: ${Object.keys(EFFECTS).join(', ')}.`);
  }
  const seed = options.seed ?? 1;
  const made = found.make({
    seconds: Math.min(60, Math.max(0.04, options.seconds ?? found.seconds)),
    power: Math.min(1.4, Math.max(0.05, options.power ?? 0.85)),
    pitch: Math.min(4, Math.max(0.25, options.pitch ?? 1)),
    chance: dice(seed * 101 + kind.length),
    seed,
  });
  for (const side of [made.sound.left, made.sound.right]) {
    for (let i = 0; i < side.length; i++) {
      const value = side[i];
      side[i] = Math.abs(value) > 0.8 ? Math.sign(value) * (0.8 + 0.17 * Math.tanh((Math.abs(value) - 0.8) / 0.17)) : value;
    }
  }
  return { ...made, lands: Math.round(made.lands * 1000) / 1000 };
}
