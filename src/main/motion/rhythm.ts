// Finds the beat and the hits in a recording, so cuts can land on them. No model needed: energy that suddenly appears,
// the pace at which it repeats, and the best path of beats through it (Ellis, "Beat Tracking by Dynamic Programming").

export interface Rhythm {
  /** Beats per minute, 0 when there is no steady beat. */
  bpm: number;
  beats: number[];
  /** Sudden sounds, strongest first in `strength`. */
  hits: Array<{ time: number; strength: number }>;
  /** 0 to 1: how sure the beat is. */
  steady: number;
}

const SIZE = 1024;
const HOP = 256;

function transform(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let span = 2; span <= n; span <<= 1) {
    const angle = (-2 * Math.PI) / span;
    const [stepRe, stepIm] = [Math.cos(angle), Math.sin(angle)];
    for (let start = 0; start < n; start += span) {
      let [turnRe, turnIm] = [1, 0];
      for (let k = 0; k < span / 2; k++) {
        const a = start + k;
        const b = a + span / 2;
        const [xRe, xIm] = [re[b] * turnRe - im[b] * turnIm, re[b] * turnIm + im[b] * turnRe];
        [re[b], im[b]] = [re[a] - xRe, im[a] - xIm];
        [re[a], im[a]] = [re[a] + xRe, im[a] + xIm];
        [turnRe, turnIm] = [turnRe * stepRe - turnIm * stepIm, turnRe * stepIm + turnIm * stepRe];
      }
    }
  }
}

/** How much new sound there is, 86 times a second. */
function newness(samples: Float32Array, rate: number): Float32Array {
  const frames = Math.max(0, Math.floor((samples.length - SIZE) / HOP) + 1);
  const window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (SIZE - 1)));
  // Bands as ears hear them: narrow at the bottom, wide on top.
  const edges = Array.from({ length: 41 }, (_, i) => {
    const mel = (2595 * Math.log10(1 + Math.min(10_000, rate / 2) / 700) * i) / 40;
    return Math.max(i + 1, Math.round((700 * (10 ** (mel / 2595) - 1) * SIZE) / rate));
  });
  const rising = new Float32Array(frames);
  let before = new Float64Array(40);
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  for (let frame = 0; frame < frames; frame++) {
    for (let i = 0; i < SIZE; i++) {
      re[i] = samples[frame * HOP + i] * window[i];
    }
    im.fill(0);
    transform(re, im);
    const now = new Float64Array(40);
    let sum = 0;
    for (let band = 0; band < 40; band++) {
      let power = 0;
      for (let bin = edges[band]; bin < Math.max(edges[band] + 1, edges[band + 1]); bin++) {
        power += re[bin] * re[bin] + im[bin] * im[bin];
      }
      now[band] = Math.log1p(1000 * power);
      sum += Math.max(0, now[band] - before[band]);
    }
    rising[frame] = frame ? sum : 0;
    before = now;
  }
  return rising;
}

export function rhythm(samples: Float32Array, rate: number): Rhythm {
  const rising = newness(samples, rate);
  const n = rising.length;
  const perSecond = rate / HOP;
  // The middle of a frame is where its sound is.
  const timeOf = (frame: number): number => Math.round(((frame * HOP + SIZE / 2) / rate) * 1000) / 1000;
  if (n < perSecond) {
    return { bpm: 0, beats: [], hits: [], steady: 0 };
  }
  const reach = Math.round(perSecond * 0.4);
  const flat = new Float32Array(n);
  let sum = 0;
  let square = 0;
  for (let i = 0; i < n; i++) {
    let around = 0;
    let count = 0;
    for (let j = Math.max(0, i - reach); j < Math.min(n, i + reach); j++) {
      around += rising[j];
      count++;
    }
    flat[i] = Math.max(0, rising[i] - around / count);
    sum += flat[i];
    square += flat[i] * flat[i];
  }
  const spread = Math.sqrt(Math.max(1e-9, square / n - (sum / n) ** 2));
  for (let i = 0; i < n; i++) {
    flat[i] /= spread;
  }

  const hits: Rhythm['hits'] = [];
  const gap = Math.round(perSecond * 0.07);
  for (let i = 1; i < n - 1; i++) {
    if (flat[i] > 1.6 && flat[i] >= flat[i - 1] && flat[i] > flat[i + 1]) {
      const last = hits.at(-1);
      if (last && timeOf(i) - last.time < gap / perSecond) {
        if (flat[i] > last.strength) {
          hits[hits.length - 1] = { time: timeOf(i), strength: flat[i] };
        }
      } else {
        hits.push({ time: timeOf(i), strength: flat[i] });
      }
    }
  }
  const loudest = Math.max(1, ...hits.map((hit) => hit.strength));
  hits.forEach((hit) => {
    hit.strength = Math.round((hit.strength / loudest) * 100) / 100;
  });

  // The pace that best explains when hits repeat. People tap near 120 when in doubt. Blurred a little first: beats
  // seldom fall on whole frames, and shouldn't count as misses for that.
  const soft = flat.map((_, i) => [0.3, 0.7, 1, 0.7, 0.3].reduce((total, share, j) => total + share * (flat[i + j - 2] ?? 0), 0));
  const zero = soft.reduce((total, value) => total + value * value, 0) || 1;
  let period = 0;
  let best = 0;
  const echo = (lag: number): number => {
    let total = 0;
    for (let i = lag; i < n; i++) {
      total += soft[i] * soft[i - lag];
    }
    return total / zero;
  };
  const scores = new Map<number, number>();
  for (let lag = Math.floor((60 / 210) * perSecond); lag <= Math.ceil((60 / 55) * perSecond) && lag * 3 < n; lag++) {
    const bpm = (60 * perSecond) / lag;
    const score = (echo(lag) + 0.5 * echo(lag * 2)) * Math.exp(-0.5 * (Math.log2(bpm / 122) / 0.75) ** 2);
    scores.set(lag, score);
    if (score > best) {
      best = score;
      period = lag;
    }
  }
  // Every second beat explains a fast song nearly as well as every beat does. Take the beat, up to a brisk 160.
  const faster = Math.round(period / 2);
  const halves = [faster - 1, faster, faster + 1].filter((lag) => scores.has(lag) && (60 * perSecond) / lag <= 162);
  const half = halves.sort((one, two) => echo(two) - echo(one))[0];
  if (half && echo(half) > 0.42 * echo(period)) {
    period = half;
    best = scores.get(half) ?? best;
  }
  const steady = Math.min(1, Math.max(0, period ? echo(period) * 1.6 : 0));
  if (!period || steady < 0.12) {
    return { bpm: 0, beats: [], hits, steady: Math.round(steady * 100) / 100 };
  }
  // Between two frames lies the true pace.
  const [a, b, c] = [scores.get(period - 1) ?? 0, best, scores.get(period + 1) ?? 0];
  const exact = period + (a - 2 * b + c ? (0.5 * (a - c)) / (a - 2 * b + c) : 0);

  const total = new Float64Array(n);
  const from = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    let gain = 0;
    for (let j = i - Math.round(exact * 2); j <= i - Math.round(exact / 2); j++) {
      if (j < 0) {
        continue;
      }
      const value = total[j] - 100 * Math.log((i - j) / exact) ** 2;
      if (value > gain) {
        gain = value;
        from[i] = j;
      }
    }
    total[i] = flat[i] + gain;
  }
  let end = 0;
  for (let i = Math.max(0, n - Math.round(exact * 1.5)); i < n; i++) {
    if (total[i] > total[end]) {
      end = i;
    }
  }
  const beats: number[] = [];
  for (let i = end; i >= 0; i = from[i]) {
    beats.push(timeOf(i));
    if (from[i] < 0) {
      break;
    }
  }
  return { bpm: Math.round(((60 * perSecond) / exact) * 10) / 10, beats: beats.reverse(), hits, steady: Math.round(steady * 100) / 100 };
}
