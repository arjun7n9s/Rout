// Words that were written down by ear know their order well and their moments badly: up to half a second off. The recording
// itself says exactly when somebody starts to speak after a breath. This brings the two together. Only arithmetic in here.
import type { Word } from './hear';

/** A stretch in which somebody speaks, in hundredths of a second. */
type Stretch = [from: number, to: number];

/** Where there is a voice, from how loud every hundredth of a second is. Gaps as short as in "explain" don't end a stretch. */
export function stretches(level: ArrayLike<number>, gap = 9): Stretch[] {
  const sorted = Float32Array.from(level).sort();
  const loud = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
  const floor = sorted[Math.floor(sorted.length * 0.05)] ?? 0;
  const quiet = Math.max(0.002, Math.min(loud * 0.07, Math.max(loud * 0.035, floor * 4)));
  const found: Stretch[] = [];
  for (let i = 0; i < level.length; i++) {
    if (level[i] < quiet) {
      continue;
    }
    const last = found.at(-1);
    if (last && i - last[1] <= gap) {
      last[1] = i + 1;
    } else {
      found.push([i, i + 1]);
    }
  }
  // A click or a breath of a few hundredths isn't a word.
  return found.filter(([from, to]) => to - from >= 5);
}

/** About how long a word takes, against the others. */
const weight = (word: string): number => {
  const letters = word.replace(/[^\p{L}\p{N}]/gu, '');
  const digits = letters.replace(/\D/g, '').length;
  return 1.1 + (letters.length - digits) + digits * 4;
};

const ends = (word: string): boolean => /[.!?…,;:—–]["”’)]*$/.test(word);

/**
 * The words with their moments put right. Every stretch of voice gets the words that fit into it, in order: as many as its
 * length has room for, near to where they were heard, and a breath likes to come after a comma.
 */
export function settled(words: Word[], level: ArrayLike<number>): Word[] {
  const all = stretches(level);
  // With music under it nobody ever stops, and then the recording says nothing about words.
  if (!words.length || !all.length || all.some(([a, b]) => b - a > 1400)) {
    return words;
  }
  const count = words.length;
  const weights = [0];
  for (const { text } of words) {
    weights.push(weights[weights.length - 1] + weight(text));
  }
  const voiced = all.reduce((sum, [from, to]) => sum + to - from, 0);
  const pace = voiced / weights[count];
  const far = (off: number): number => Math.min(1.5, (off / 50) ** 2);
  // best[s][w]: the cheapest way in which the first s stretches hold the first w words.
  const best = Array.from({ length: all.length + 1 }, () => new Float64Array(count + 1).fill(Infinity));
  const from = Array.from({ length: all.length + 1 }, () => new Array<[stretch: number, word: number] | undefined>(count + 1));
  best[0][0] = 0;
  for (let s = 1; s <= all.length; s++) {
    // Up to three stretches can be one: somebody stops inside a word, or a p holds the breath.
    for (let first = s; first >= Math.max(1, s - 2); first--) {
      const [a, b] = [all[first - 1][0], all[s - 1][1]];
      let [length, broken] = [0, 0];
      for (let k = first; k <= s; k++) {
        length += all[k - 1][1] - all[k - 1][0];
        const hole = k > first ? all[k - 1][0] - all[k - 2][1] : 0;
        broken += hole ? 0.25 + Math.max(0, hole - 12) * 0.12 : 0;
      }
      if (broken > 4) {
        break;
      }
      for (let before = 0; before <= count; before++) {
        const so = best[first - 1][before];
        // Nobody hears a word three seconds off.
        if (so === Infinity || Math.abs((words[before]?.start ?? words[count - 1].end) * 100 - a) > 300) {
          continue;
        }
        // Nobody says a word here: a breath, a cough, a chair.
        if (first === s && so + 1 + length * 0.07 < best[s][before]) {
          best[s][before] = so + 1 + length * 0.07;
          from[s][before] = [s - 1, before];
        }
        // Inside a breath: words that were heard elsewhere, and commas nobody stopped at.
        for (let after = before + 1; after <= count; after++) {
          const wanted = (weights[after] - weights[before]) * pace;
          if (wanted > length * 2.4 + 30) {
            break;
          }
          let start = far(words[before].start * 100 - a);
          for (let k = before + 1; k < after; k++) {
            start += far(words[k].start * 100 - (a + ((b - a) * (weights[k] - weights[before])) / (weights[after] - weights[before]))) * 0.5;
            start += ends(words[k - 1].text) ? 1.5 : 0;
          }
          const end = far(words[after - 1].end * 100 - b) * 0.4;
          const fits = Math.min(14, ((length - wanted) / (7 + wanted * 0.2)) ** 2);
          const rest = after < count && !ends(words[after - 1].text) && s < all.length ? Math.min(4, (all[s][0] - b) * 0.1) : 0;
          const cost = so + start + end + fits + rest + broken;
          if (cost < best[s][after]) {
            best[s][after] = cost;
            from[s][after] = [first - 1, before];
          }
        }
      }
    }
  }
  if (best[all.length][count] === Infinity) {
    return words;
  }
  const out = words.slice();
  for (let s = all.length, w = count; s > 0; ) {
    const [earlier, before] = from[s][w] as [number, number];
    if (before < w) {
      place(out, words, before, w, all.slice(earlier, s), weights);
    }
    [s, w] = [earlier, before];
  }
  return out;
}

/** Words of one breath: in a short one how long they are says most, in a long one when they were heard. */
function place(out: Word[], words: Word[], before: number, after: number, held: Stretch[], weights: number[]): void {
  const length = held.reduce((sum, [a, b]) => sum + b - a, 0);
  /** A moment of the voice, with the holes in it left out, on the clock of the recording. */
  const clock = (spoken: number): number => {
    let left = spoken;
    for (const [a, b] of held) {
      if (left <= b - a) {
        return a + left;
      }
      left -= b - a;
    }
    return held[held.length - 1][1];
  };
  const [heardFrom, heardTo] = [words[before].start, words[after - 1].end];
  const heard = (time: number): number => (heardTo > heardFrom ? (time - heardFrom) / (heardTo - heardFrom) : 0);
  const whole = weights[after] - weights[before];
  const trust = 1 / (1 + (length / 250) ** 2);
  const starts: number[] = [];
  for (let i = before; i < after; i++) {
    const share = ((weights[i] - weights[before]) / whole) * trust + heard(words[i].start) * (1 - trust);
    starts.push(Math.max(starts.at(-1) ?? 0, share * length));
  }
  for (let i = before; i < after; i++) {
    const start = clock(starts[i - before] + (i > before ? 0.01 : 0));
    const end = clock(i + 1 < after ? starts[i - before + 1] : length);
    out[i] = { text: words[i].text, start: Math.round(start) / 100, end: Math.max(start + 4, Math.round(end)) / 100 };
  }
}
