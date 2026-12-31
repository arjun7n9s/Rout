// Going through raw footage the way an assistant does before the editor sits down: what is sharp, what is steady, when something
// happens. And a first cut out of it: the best moments, in the order they were filmed, each as long as the music wants it.
// Only arithmetic in here. rushes.ts reads the files and puts the cut into the film.

/** Clips are looked at so many times a second, this large. */
export const RATE = 12;
export const SIZE = { width: 256, height: 144 } as const;
/** A frame as it comes: light in full size and full range, and two colours at half of it. */
export const FRAME = (SIZE.width * SIZE.height * 3) / 2;

export interface Survey {
  /** For every look: how good the picture is (0 to 1), and how much more happens in it than usual (0 is as always, 2 a lot). */
  good: number[];
  event: number[];
  /** How far the picture slides from look to look, and how restless the hand is that holds the camera, in dots. */
  slide: number[];
  shaky: number;
  /** Where one take ends and another begins inside the file. */
  cuts: number[];
  /** For every second: how much the eye has to hold on to, colour and something that moves, 0 to 1. */
  draw: number[];
  /** For every second, what scopes would show: the darkest, the middle and the lightest of red, green and blue, and how much colour. */
  scopes: Scope[];
}

export interface Scope {
  low: number[];
  mid: number[];
  high: number[];
  colour: number;
  grey: number[] | null;
}

export interface Moment {
  from: number;
  to: number;
  /** About 0 to 1.5. Over 0.6 is usable, over 0.9 good. */
  score: number;
}

const smooth = (values: number[], span: number): number[] => {
  const half = Math.floor(span / 2);
  return values.map((_, i) => {
    const part = values.slice(Math.max(0, i - half), i + half + 1);
    return part.reduce((sum, value) => sum + value, 0) / part.length;
  });
};
const share = (values: ArrayLike<number>, part: number): number => {
  const sorted = Float64Array.from(values).sort();
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))] : 0;
};
const mean = (values: number[]): number => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const round = (value: number, places = 2): number => Math.round(value * 10 ** places) / 10 ** places;

/** How far one row of lights slid to become another, with the fraction between two dots. */
export function slid(before: Float32Array, after: Float32Array, reach = 14): number {
  const costs: number[] = [];
  for (let step = -reach; step <= reach; step++) {
    let sum = 0;
    let count = 0;
    for (let i = Math.max(0, -step); i < before.length - Math.max(0, step); i++) {
      sum += Math.abs(before[i] - after[i + step]);
      count++;
    }
    costs.push(sum / Math.max(1, count));
  }
  const at = costs.indexOf(Math.min(...costs));
  if (at === 0 || at === costs.length - 1) {
    return at - reach;
  }
  const [left, middle, right] = [costs[at - 1], costs[at], costs[at + 1]];
  const bottom = left - 2 * middle + right;
  return at - reach + (bottom > 1e-6 ? (0.5 * (left - right)) / bottom : 0);
}

/** Collects what has hardly a colour, out of red, green and blue from 0 to 255. */
export class Plain {
  private readonly sum = [0, 0, 0];
  private count = 0;
  private all = 0;

  take(r: number, g: number, b: number): void {
    this.all++;
    const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
    if (most - least < 26 && most > 70 && most < 232) {
      this.sum[0] += r;
      this.sum[1] += g;
      this.sum[2] += b;
      this.count++;
    }
  }

  /** Their mean, 0 to 1. Null when there are too few of them to say anything about the light. */
  mean(): number[] | null {
    return this.count > this.all * 0.04 ? this.sum.map((value) => round(value / this.count / 255, 4)) : null;
  }
}

/** Looks at a clip frame by frame and remembers only what counts. */
export class Looker {
  private before: { light: Uint8Array; columns: Float32Array; rows: Float32Array } | null = null;
  private readonly sharp: number[] = [];
  private readonly level: number[] = [];
  private readonly burnt: number[] = [];
  private readonly across: number[] = [];
  private readonly down: number[] = [];
  private readonly life: number[] = [];
  private readonly thing: number[] = [];
  private readonly scopes: Scope[] = [];

  take(frame: Uint8Array): void {
    const { width, height } = SIZE;
    const light = frame.subarray(0, width * height);
    let [sum, white] = [0, 0];
    const columns = new Float32Array(width);
    const rows = new Float32Array(height);
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        const value = light[i];
        sum += value;
        white += value > 250 ? 1 : 0;
        columns[x] += value;
        rows[y] += value;
      }
    }
    // How hard its edges are: what the strongest twentieth of all dots reach.
    const edges = new Uint32Array(1021);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1, i = y * width + 1; x < width - 1; x++, i++) {
        edges[Math.abs(4 * light[i] - light[i - 1] - light[i + 1] - light[i - width] - light[i + width])]++;
      }
    }
    let [left, hard] = [(width - 2) * (height - 2) * 0.05, 1020];
    while (hard > 0 && (left -= edges[hard]) > 0) {
      hard--;
    }
    const slope = (values: Float32Array, over: number): Float32Array => Float32Array.from({ length: values.length - 1 }, (_, i) => (values[i + 1] - values[i]) / over);
    const now = { light: Uint8Array.from(light), columns: slope(columns, height), rows: slope(rows, width) };
    const [dx, dy] = this.before ? [slid(this.before.columns, now.columns), slid(this.before.rows, now.rows)] : [0, 0];
    const [life, thing] = this.before ? this.moving(this.before.light, now.light, Math.round(dx), Math.round(dy)) : [0, 0];
    this.sharp.push(hard);
    this.level.push(sum / light.length);
    this.burnt.push(white / light.length);
    this.across.push(dx);
    this.down.push(dy);
    this.life.push(life);
    this.thing.push(thing);
    if ((this.sharp.length - 1) % RATE === RATE / 2 || !this.scopes.length) {
      this.scopes.push(this.scope(frame));
    }
    this.before = now;
  }

  /** What scopes would show of a frame. Its light comes in full size and full range, its two colours at half the size. */
  private scope(frame: Uint8Array): Scope {
    const { width, height } = SIZE;
    const [counts, area] = [[0, 1, 2].map(() => new Uint32Array(256)), width * height];
    const plain = new Plain();
    let colour = 0;
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const half = (y / 2) * (width / 2) + x / 2;
        const [light, u, v] = [frame[y * width + x], frame[area + half] - 128, frame[area * 1.25 + half] - 128];
        const rgb = [light + 1.5748 * v, light - 0.1873 * u - 0.4681 * v, light + 1.8556 * u].map((value) => clamp(Math.round(value), 0, 255));
        rgb.forEach((value, i) => counts[i][value]++);
        plain.take(rgb[0], rgb[1], rgb[2]);
        colour += Math.max(...rgb) - Math.min(...rgb);
      }
    }
    const point = (part: number): number[] =>
      counts.map((row) => {
        let sum = 0;
        return round(row.findIndex((count) => (sum += count) >= (area / 4) * part) / 255, 3);
      });
    return { low: point(0.012), mid: point(0.5), high: point(0.988), colour: round(colour / (area / 4) / 255, 3), grey: plain.mean() };
  }

  /** What is left when the camera's own way is taken out: how much moves at all, and how much of it is one thing in one place. */
  private moving(before: Uint8Array, after: Uint8Array, dx: number, dy: number): [number, number] {
    const { width, height } = SIZE;
    const [wide, high] = [width / 8, height / 8];
    const blocks = new Float32Array(wide * high);
    let [sum, count] = [0, 0];
    for (let y = Math.max(0, dy); y < height + Math.min(0, dy); y++) {
      for (let x = Math.max(0, dx); x < width + Math.min(0, dx); x++) {
        const off = Math.abs(after[y * width + x] - before[(y - dy) * width + x - dx]);
        blocks[(y >> 3) * wide + (x >> 3)] += off / 64;
        sum += off;
        count++;
      }
    }
    const usual = share(blocks, 0.6);
    return [sum / Math.max(1, count), blocks.reduce((all, block) => all + clamp(block - 2.2 * usual - 1.5, 0, 40), 0)];
  }

  done(): Survey {
    const count = this.sharp.length;
    const jerk = smooth(this.across.map((value, i) => (i ? Math.abs(value - this.across[i - 1]) + Math.abs(this.down[i] - this.down[i - 1]) : 0)), 7);
    const slide = smooth(this.across.map((value, i) => Math.hypot(value, this.down[i])), 7);
    const best = Math.max(1, share(this.sharp, 0.9));
    const crisp = smooth(this.sharp, 5).map((value) => clamp(value / best, 0, 1) ** 2);
    const life = smooth(this.life, 5);
    const usual = Math.max(0.6, share(life, 0.5));
    const things = smooth(this.thing, 9);
    const common = Math.max(45, share(things, 0.5));
    const cuts = this.life.flatMap((value, i) => (i > 3 && i < count - 3 && value > 14 && value > 4.5 * Math.max(1, share(this.life.slice(Math.max(0, i - 12), i), 0.5)) && value > 3 * this.life[i + 1] ? [i / RATE] : []));
    const good = this.sharp.map((_, i) => {
      const steady = Math.exp(-((jerk[i] / 1.6) ** 1.4)) * Math.exp(-((Math.max(0, slide[i] - 3) / 5) ** 2));
      const lit = clamp(1 - clamp(Math.abs(this.level[i] - 122) - 62, 0, 60) / 90 - Math.max(0, this.burnt[i] - 0.25), 0.2, 1);
      // The first and last moments of a clip are somebody pressing a button.
      const [at, end] = [i / RATE, (count - i) / RATE];
      const edge = Math.min(at, end) < 0.5 || cuts.some((cut) => Math.abs(cut - at) < 0.2) ? 0.3 : 1;
      return round(steady * crisp[i] * lit * edge, 3);
    });
    return {
      good,
      event: things.map((value, i) => round(clamp(value / common - 1, -0.4, 2) + 0.27 * clamp(life[i] / usual - 1, -0.5, 1.2))),
      slide: slide.map((value) => round(value)),
      shaky: round(mean(jerk)),
      cuts,
      draw: this.scopes.map(({ colour }, second) => round(clamp(Math.log2(1 + mean(things.slice(second * RATE, (second + 1) * RATE)) / 40) / 8, 0, 0.5) + clamp(colour / 0.7, 0, 0.5))),
      scopes: this.scopes,
    };
  }
}

export interface Heard {
  /** How loud it is on the whole, in dB under the loudest a file can hold, and where it gets loudest. */
  level: number;
  loudest: number;
  above: number;
  /** How much of it is rumble under 150 Hz, which is mostly wind that hits the microphone, and how much lies over 1500 Hz. */
  rumble: number;
  hiss: number;
}

/** What a clip sounds like, by its samples. */
export function heardIn(wave: Float32Array, rate: number): Heard | null {
  const span = Math.floor(rate / 2);
  if (wave.length < span) {
    return null;
  }
  const [slow, fast] = [1 - Math.exp((-2 * Math.PI * 150) / rate), 1 - Math.exp((-2 * Math.PI * 1500) / rate)];
  let [low, middle, all, deep, high] = [0, 0, 0, 0, 0];
  const steps: number[] = [];
  let sum = 0;
  for (let i = 0; i < wave.length; i++) {
    low += (wave[i] - low) * slow;
    middle += (wave[i] - middle) * fast;
    const power = wave[i] * wave[i];
    all += power;
    deep += low * low;
    high += (wave[i] - middle) ** 2;
    sum += power;
    if ((i + 1) % span === 0) {
      steps.push(sum / span);
      sum = 0;
    }
  }
  const mean = all / wave.length;
  if (mean < 1e-8) {
    return null;
  }
  // The first and the last moment are somebody at the button.
  const inner = steps.length > 4 ? steps.map((value, i) => (i && i < steps.length - 1 ? value : 0)) : steps;
  const top = inner.indexOf(Math.max(...inner));
  return { level: Math.round(10 * Math.log10(mean)), loudest: top / 2, above: Math.round(10 * Math.log10(steps[top] / mean)), rumble: round(deep / all), hiss: round(high / all) };
}

/** The same in a few words. */
export function soundInWords(heard: Heard | null): string {
  if (!heard) {
    return 'silent';
  }
  const kind = heard.rumble > 0.6 ? 'mostly wind rumbling on the microphone' : heard.hiss > 0.07 ? 'bright and rushing' : '';
  return [`sound ${heard.level} dB`, kind, heard.above >= 5 ? `swells at ${heard.loudest.toFixed(1)} s` : ''].filter(Boolean).join(', ');
}

/** How good a stretch is: sharp and steady all the way, and better when something happens in it. */
export function scoreOf({ good, event, cuts, draw }: Survey, from: number, to: number): number {
  const [a, b] = [Math.round(from * RATE), Math.max(Math.round(from * RATE) + 1, Math.round(to * RATE))];
  if (cuts.some((cut) => cut > from + 0.05 && cut < to - 0.05)) {
    return 0;
  }
  const part = good.slice(a, b);
  return part.length ? mean(part) * 0.8 + Math.min(...part) * 0.2 + 0.22 * mean(event.slice(a, b)) + 0.5 * (mean(draw.slice(Math.floor(from), Math.max(Math.floor(from) + 1, Math.ceil(to)))) - 0.45) : 0;
}

/** The best stretches of a clip, none of them over another. near: only around this second. */
export function bestIn(survey: Survey, long: number, { most = 3, apart = 1, near, reach = 2 }: { most?: number; apart?: number; near?: number; reach?: number } = {}): Moment[] {
  const length = survey.good.length / RATE;
  if (length <= long + 0.1) {
    return near === undefined || most ? [{ from: 0, to: length, score: round(scoreOf(survey, 0, length)) }] : [];
  }
  const [first, last] = near === undefined ? [0, length - long] : [clamp(near - reach, 0, length - long), clamp(near + reach, 0, length - long)];
  const all: Moment[] = [];
  for (let from = first; from <= last + 1e-6; from += 2 / RATE) {
    all.push({ from: round(from), to: round(from + long), score: scoreOf(survey, from, from + long) });
  }
  const kept: Moment[] = [];
  for (const one of all.sort((a, b) => b.score - a.score)) {
    if (kept.every((other) => one.to + apart <= other.from || one.from >= other.to + apart)) {
      kept.push({ ...one, score: round(one.score) });
    }
    if (kept.length >= most) {
      break;
    }
  }
  return kept;
}

export type Pace = 'calm' | 'even' | 'fast';
/** How long a shot stays at each pace when the music is neither quiet nor loud. */
const STAYS: Record<Pace, number> = { calm: 3.6, even: 2.4, fast: 1.35 };

export interface Slot {
  start: number;
  duration: number;
  /** 0 is the quietest moment of the music, 1 the loudest. */
  loud: number;
}

/**
 * How long each shot stays. With beats every cut is on one, sooner when it's loud and later when it's quiet, and rather on a
 * hit than beside it. The last shot stays longer than the others.
 */
export function slotsFor(seconds: number, pace: Pace, music: { beats: number[]; loud: (at: number) => number; hits?: Array<{ time: number; strength: number }> } | null): Slot[] {
  const stay = STAYS[pace];
  if (!music || music.beats.length < 4) {
    // Without music nothing says when to cut. Never two of the same length in a row all the same.
    const lengths: number[] = [];
    const turns = [1.05, 0.8, 1.2, 0.9, 0.72, 1.15];
    for (let sum = 0; sum < seconds - stay * 1.9; sum += lengths.at(-1) as number) {
      lengths.push(round(stay * turns[lengths.length % turns.length]));
    }
    const gone = lengths.reduce((sum, value) => sum + value, 0);
    lengths.push(round(seconds - gone));
    let start = 0;
    return lengths.map((duration, i) => {
      const slot = { start: round(start), duration, loud: i === lengths.length - 1 ? 0.2 : 0.5 };
      start += duration;
      return slot;
    });
  }
  const beats = music.beats.filter((beat) => beat > 0.25);
  const beat = share(beats.slice(1).map((at, i) => at - beats[i]), 0.5);
  const end = beats.reduce((near, at) => (Math.abs(at - seconds) < Math.abs(near - seconds) ? at : near), beats[0]);
  const slots: Slot[] = [];
  let at = 0;
  while (at < end - 0.05) {
    const loud = clamp(music.loud(at + 0.4), 0, 1);
    const wanted = stay * (1.4 - 0.8 * loud) * [1, 0.86, 1.14][slots.length % 3];
    const left = end - at;
    if (left < wanted * 1.7) {
      slots.push({ start: round(at, 3), duration: round(left, 3), loud });
      break;
    }
    const choices = [1, 2, 3, 4, 6, 8, 12, 16].flatMap((count) => {
      const until = beats.find((one) => one >= at + (count - 0.4) * beat);
      if (until === undefined || until > end - 0.6) {
        return [];
      }
      const long = until - at;
      const hit = music.hits?.reduce((most, one) => (Math.abs(one.time - until) < 0.07 ? Math.max(most, one.strength) : most), 0) ?? 0;
      return [{ until, cost: Math.abs(Math.log(long / wanted)) + ([1, 2, 4, 8, 16].includes(count) ? 0 : 0.22) - 0.25 * hit + (long < 0.6 ? 1 : 0) }];
    });
    const next = choices.sort((a, b) => a.cost - b.cost)[0]?.until ?? end;
    slots.push({ start: round(at, 3), duration: round(next - at, 3), loud });
    at = next;
  }
  return slots;
}

export interface Rush {
  rel: string;
  seconds: number;
  /** Where it comes among the others: when it was filmed, or its name in the order cameras count. */
  taken: string;
  survey: Survey;
}

export interface Shot extends Slot {
  rel: string;
  from: number;
  score: number;
}

const inOrder = (a: Rush, b: Rush): number => a.taken.localeCompare(b.taken, 'en', { numeric: true });

interface Choice {
  rush: Rush;
  moment: Moment;
  /** How much happens in it, how much there is to see, and where it belongs in the order, 0 to 1. */
  busy: number;
  draw: number;
  place: number;
}

/** How likely somebody stays who only wanted to have a look. */
const pull = ({ moment, busy, draw }: Choice): number => draw + 0.35 * busy + 0.4 * Math.min(1.2, moment.score);

/**
 * Which moment goes where. It opens with the strongest of all, wherever that was filmed. After it everything worth showing
 * once before anything twice, in the order it was filmed. Neighbours may swap when what happens fits the music better that
 * way, and one clip never follows itself. picks: only these, in this order.
 */
export function arrange(rushes: Rush[], slots: Slot[], picks?: Array<{ rel: string; at: number }>): Shot[] {
  const usual = share(slots.map(({ duration }) => duration), 0.5);
  const fit = ({ rush, moment }: Pick<Choice, 'rush' | 'moment'>, slot: Slot): Shot => {
    const long = Math.min(slot.duration, rush.seconds);
    const [best] = bestIn(rush.survey, long, { most: 1, near: moment.from + (moment.to - moment.from - long) / 2, reach: 0.9 });
    return { ...slot, rel: rush.rel, from: round(clamp(best?.from ?? moment.from, 0, Math.max(0, rush.seconds - long))), score: moment.score };
  };
  if (picks?.length) {
    return slots.flatMap((slot, i) => {
      const pick = picks[i % picks.length];
      const rush = rushes.find((one) => one.rel === pick.rel);
      return rush ? [fit({ rush, moment: { from: Math.max(0, pick.at - slot.duration / 2), to: pick.at + slot.duration / 2, score: 1 } }, slot)] : [];
    });
  }
  const sorted = [...rushes].sort(inOrder);
  const all = sorted.map((rush, n): Choice[] =>
    bestIn(rush.survey, usual, { most: 4 }).map((moment) => {
      const part = rush.survey.event.slice(Math.round(moment.from * RATE), Math.round(moment.to * RATE));
      const seen = rush.survey.draw.slice(Math.floor(moment.from), Math.max(Math.floor(moment.from) + 1, Math.ceil(moment.to)));
      return { rush, moment, busy: clamp((mean(part) + 0.4) / 1.6, 0, 1), draw: mean(seen), place: (n + 0.5) / sorted.length };
    }),
  );
  // It opens with what makes somebody stay. That clip only comes again in its place if it has more to show.
  const opener = all.flat().sort((a, b) => pull(b) - pull(a))[0];
  if (!opener || !slots.length) {
    return [];
  }
  const left = all.map((some) => some.filter((one) => one !== opener && (one.rush !== opener.rush || one.moment.score > 0.6)));
  const firsts = left.flatMap(([first]) => (first ? [first] : []));
  const seconds = left.flatMap(([, ...rest]) => rest).filter(({ moment }) => moment.score > 0.35).sort((a, b) => b.moment.score - a.moment.score);
  const places = slots.length - 1;
  let row: Choice[];
  if (firsts.length >= places) {
    // More clips than places: the weakest stay at home, and who was seen already.
    const kept = new Set([...firsts].sort((a, b) => Number(a.rush === opener.rush) - Number(b.rush === opener.rush) || b.moment.score - a.moment.score).slice(0, places));
    row = firsts.filter((one) => kept.has(one));
  } else {
    row = [...firsts];
    const more = seconds.length ? seconds : firsts.length ? firsts : [opener];
    for (let n = 0; row.length < places; n++) {
      const one = more[n % more.length];
      // As far from the other pictures of its clip as possible, and not before anything was seen.
      const gaps = Array.from({ length: row.length }, (_, i) => i + 1).map((at) => {
        const far = Math.min(...row.map((other, i) => (other.rush === one.rush ? Math.abs(i + 0.5 - at) : 99)));
        return { at, worth: Math.min(4, far) - Math.abs(at / (row.length + 1) - one.place) };
      });
      row.splice(gaps.sort((a, b) => b.worth - a.worth)[0]?.at ?? row.length, 0, one);
    }
  }
  row.unshift(opener);
  // Loud music for what is lively, quiet music for what is still.
  const cost = (list: Choice[]): number =>
    list.reduce((sum, one, i) => {
      const same = (off: number): number => (list[i - off]?.rush === one.rush ? 1 : 0);
      const short = one.rush.seconds < slots[i].duration ? 2 : 0;
      // It ends calmly, with something to look at.
      const edge = i === list.length - 1 ? one.busy * 0.8 + (1 - one.draw) * 0.5 : 0;
      return sum + Math.abs(slots[i].loud - one.busy) * 0.7 + 3 * same(1) + same(2) + short + edge + (i ? Math.abs(one.place - (i + 0.5) / list.length) * 2.2 : 0);
    }, 0);
  let now = cost(row);
  for (let round = 0; round < 6; round++) {
    let better = false;
    for (let i = 1; i < row.length; i++) {
      for (let j = i + 1; j < Math.min(row.length, i + 4); j++) {
        const next = [...row];
        [next[i], next[j]] = [next[j], next[i]];
        const then = cost(next);
        if (then < now - 1e-6) {
          [row, now, better] = [next, then, true];
        }
      }
    }
    if (!better) {
      break;
    }
  }
  return row.map((one, i) => fit(one, slots[i]));
}
