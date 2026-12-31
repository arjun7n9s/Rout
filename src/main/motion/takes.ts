// What is known about a recording of a screen: what was done in it, when, and where on the picture. When the pointer was left
// out of the picture, also where it went, so that a film can draw it large and smooth, and its camera knows where to look.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname } from 'node:path';
import type { Film } from './films';

export type Deed = 'click' | 'type' | 'press' | 'hover' | 'drag' | 'scroll' | 'wait';

export interface Done {
  at: number;
  /** shows: what changed on the picture because of the step before. */
  do: Deed | 'shows';
  what: string;
  /** Where on the picture, in percent: x, y, width, height. */
  part: number[];
}

/** Seconds, then where it was in percent from the left and from the top, and a 1 where it was pressed. */
export type Hand = [number, number, number] | [number, number, number, 1];

/** What the pointer looked like from a moment on. */
export type Look = [number, 'arrow' | 'hand' | 'text' | 'hidden'];

export interface Take {
  rel: string;
  /** What was filmed: a program, or a page. */
  of: string;
  width: number;
  height: number;
  seconds: number;
  done: Done[];
  /** Nothing, when the pointer is in the picture already. */
  hand: Hand[];
  looks?: Look[];
  /** Two colours that set it off, for the wall behind it. */
  wall?: [string, string];
  /** What the person said while they showed it: the sound of it, as long as the picture, and the words. */
  voice?: string;
  said?: Array<{ at: number; text: string }>;
}

const fileOf = (film: Film, rel: string): string => film.own('shown', `${basename(rel, extname(rel))}.json`);

export async function keepTake(film: Film, take: Take): Promise<void> {
  const file = fileOf(film, take.rel);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(take));
}

export async function takeOf(film: Film, rel: string): Promise<Take | null> {
  try {
    const take = JSON.parse(await readFile(fileOf(film, rel), 'utf8')) as Take;
    return take.rel === rel ? take : null;
  } catch {
    return null;
  }
}

/** One look at the pointer: seconds, where it was in percent, and whether its button was down. */
export type Seen = [number, number, number, boolean];

/**
 * The few points that say where a hand went. Between them it moves smoothly, so its shaking is gone, and it's never further
 * off than slack, in percent of the width. ratio: height by width.
 */
export function handOf(seen: Seen[], ratio: number, slack = 0.45): Hand[] {
  if (!seen.length) {
    return [];
  }
  // A hand trembles. The mean of a few looks doesn't, and where it presses it's taken at its word.
  const calm = seen.map(([t, x, y, down], i): Seen => {
    if (down || seen[i - 1]?.[3] || seen[i + 1]?.[3]) {
      return [t, x, y, down];
    }
    const near = seen.slice(Math.max(0, i - 2), i + 3).filter((one) => !one[3] && Math.abs(one[0] - t) < 0.06);
    return [t, near.reduce((sum, one) => sum + one[1], 0) / near.length, near.reduce((sum, one) => sum + one[2], 0) / near.length, down];
  });
  const kept = new Set([0, calm.length - 1]);
  const pressed = calm.flatMap(([, , , down], i) => (down && !calm[i - 1]?.[3] ? [i] : []));
  pressed.forEach((i) => kept.add(i));
  const between = (from: number, to: number): void => {
    const [[t0, x0, y0], [t1, x1, y1]] = [calm[from], calm[to]];
    let [worst, most] = [-1, slack];
    for (let i = from + 1; i < to; i++) {
      const [t, x, y] = calm[i];
      const share = (t - t0) / (t1 - t0 || 1);
      const off = Math.hypot(x - x0 - (x1 - x0) * share, (y - y0 - (y1 - y0) * share) * ratio);
      if (off > most) {
        [worst, most] = [i, off];
      }
    }
    if (worst > 0) {
      kept.add(worst);
      between(from, worst);
      between(worst, to);
    }
  };
  const marks = [...kept].sort((a, b) => a - b);
  marks.slice(1).forEach((to, i) => between(marks[i], to));
  return [...kept]
    .sort((a, b) => a - b)
    .map((i): Hand => {
      const [t, x, y] = calm[i].slice(0, 3).map((value) => Math.round(Number(value) * 100) / 100);
      return pressed.includes(i) ? [t, x, y, 1] : [t, x, y];
    });
}

/** When the pointer changed its look, without the flicker of passing over something. */
export function looksOf(seen: Look[], least = 0.08): Look[] {
  const runs = seen.filter(([, look], i) => look !== seen[i - 1]?.[1]);
  return runs.filter(([at], i) => i === 0 || (runs[i + 1]?.[0] ?? Infinity) - at >= least).filter(([, look], i, kept) => look !== kept[i - 1]?.[1]);
}

/**
 * Stretches in which nothing happens: nothing moves, nobody does or says anything. They can go, and nobody sees where they
 * were. busy: whether something happened, one answer for every step seconds.
 */
export function idleIn(busy: boolean[], step: number, { least = 1.6, before = 0.7, after = 0.4 } = {}): Array<[number, number]> {
  const found: Array<[number, number]> = [];
  let from = 0;
  const end = (to: number): void => {
    if ((to - from) * step >= least) {
      found.push([Math.round((from * step + before) * 100) / 100, Math.round((to * step - after) * 100) / 100]);
    }
  };
  busy.forEach((something, i) => {
    if (something) {
      end(i);
      from = i + 1;
    }
  });
  end(busy.length);
  return found;
}

/** What time it is when these stretches are gone. */
export const without = (cuts: Array<[number, number]>) => (at: number): number =>
  at - cuts.reduce((sum, [from, to]) => sum + Math.max(0, Math.min(at, to) - from), 0);

/** Small enough to compare two frames in no time, large enough to know a line of a list. */
export const GRID = 96;

const light = (frame: Uint8Array, i: number): number => frame[i * 4] * 0.11 + frame[i * 4 + 1] * 0.59 + frame[i * 4 + 2] * 0.3;

/** Which dots of a small frame are others than before. dimmed: how much darker everything behind a dialog has become. */
function changed(before: Uint8Array, after: Uint8Array, dimmed = 1): Uint8Array {
  const dots = new Uint8Array(before.length / 4);
  for (let i = 0; i < dots.length; i++) {
    const at = i * 4;
    dots[i] = Math.abs(before[at] * dimmed - after[at]) + Math.abs(before[at + 1] * dimmed - after[at + 1]) + Math.abs(before[at + 2] * dimmed - after[at + 2]) > 26 ? 1 : 0;
  }
  return dots;
}

const count = (dots: Uint8Array): number => dots.reduce((sum, dot) => sum + dot, 0);

/** The pieces of it that lie together, the largest first: how many dots, and their place in percent. */
function pieces(dots: Uint8Array, wide: number, reach = 3): Array<{ size: number; part: number[] }> {
  const high = dots.length / wide;
  const left = Uint8Array.from(dots);
  const found: Array<{ size: number; part: number[] }> = [];
  for (let first = 0; first < left.length; first++) {
    if (!left[first]) {
      continue;
    }
    left[first] = 0;
    const [columns, rows] = [new Uint16Array(wide), new Uint16Array(high)];
    const line = [first];
    let size = 0;
    for (let next = line.pop(); next !== undefined; next = line.pop()) {
      const [x, y] = [next % wide, Math.floor(next / wide)];
      columns[x]++;
      rows[y]++;
      size++;
      for (let down = Math.max(0, y - reach); down <= Math.min(high - 1, y + reach); down++) {
        for (let across = Math.max(0, x - reach); across <= Math.min(wide - 1, x + reach); across++) {
          const at = down * wide + across;
          if (left[at]) {
            left[at] = 0;
            line.push(at);
          }
        }
      }
    }
    const [x0, x1, y0, y1] = [columns.findIndex(Boolean), columns.findLastIndex(Boolean) + 1, rows.findIndex(Boolean), rows.findLastIndex(Boolean) + 1];
    found.push({ size, part: [x0 / wide, y0 / high, (x1 - x0) / wide, (y1 - y0) / high].map((value) => Math.round(value * 1000) / 10) });
  }
  return found.sort((a, b) => b.size - a.size);
}

/**
 * Where something else is to be seen than before, in percent, or null when hardly anything is. Everything, when most of it is
 * another picture. A dialog that dims what is behind it is still only a dialog. restless: dots that change by themselves.
 */
export function changedIn(before: Uint8Array, after: Uint8Array, wide: number, restless?: Uint8Array): number[] | null {
  let dots = changed(before, after);
  if (count(dots) > dots.length * 0.4) {
    const shares: number[] = [];
    for (let i = 0; i < dots.length; i += 7) {
      if (light(before, i) > 12) {
        shares.push(light(after, i) / light(before, i));
      }
    }
    const usual = shares.sort((a, b) => a - b)[Math.floor(shares.length / 2)] ?? 1;
    const through = usual > 0.25 && usual < 4 && Math.abs(usual - 1) > 0.06 ? changed(before, after, usual) : dots;
    if (count(through) > dots.length * 0.4) {
      return [0, 0, 100, 100];
    }
    dots = through;
  }
  if (restless) {
    dots = dots.map((dot, i) => (restless[i] ? 0 : dot));
  }
  const found = pieces(dots, wide);
  if (!found.length || found.reduce((sum, { size }) => sum + size, 0) < 6) {
    return null;
  }
  // A stray dot far off isn't part of it.
  return joined(found.filter(({ size }) => size >= found[0].size * 0.2).map(({ part }) => part));
}

/** The dots that change all the time: a clock, a loader, a film. Nobody did that. */
function restlessIn(frames: Uint8Array[]): Uint8Array {
  const often = new Uint8Array((frames[0]?.length ?? 0) / 4);
  frames.slice(1).forEach((frame, i) => changed(frames[i], frame).forEach((dot, k) => (often[k] += dot)));
  return often.map((times) => (times >= 2 ? 1 : 0));
}

const joined = (parts: number[][]): number[] => {
  const [left, top] = [Math.min(...parts.map(([x]) => x)), Math.min(...parts.map(([, y]) => y))];
  const [right, bottom] = [Math.max(...parts.map(([x, , w]) => x + w)), Math.max(...parts.map(([, y, , h]) => y + h))];
  return [left, top, right - left, bottom - top].map((value) => Math.round(value * 10) / 10);
};
const inside = ([x, y, w, h]: number[], [left, top, wide, high]: number[]): boolean => x >= left - 2 && y >= top - 2 && x + w <= left + wide + 2 && y + h <= top + high + 2;
const round = (value: number): number => Math.round(value * 100) / 100;

/**
 * What somebody did, out of what could be seen of it: the pointer, the moments a key or the wheel was used, and small frames
 * of the picture, one for every step seconds.
 */
export function doneIn(seen: Seen[], keys: number[], frames: Uint8Array[], step: number, wide = GRID): Done[] {
  const frame = (at: number): Uint8Array => frames[Math.min(frames.length - 1, Math.max(0, Math.round(at / step)))];
  const done: Done[] = [];
  let press: { at: number; path: Seen[] } | null = null;
  for (const one of seen) {
    if (one[3]) {
      press ??= { at: one[0], path: [] };
      press.path.push(one);
    } else if (press) {
      const { at, path } = press;
      press = null;
      const place = joined(path.map(([, x, y]) => [x, y, 0, 0]));
      const last = done.at(-1);
      if (Math.max(place[2], place[3]) > 2.5 && one[0] - at > 0.15) {
        done.push({ at: round(at), do: 'drag', what: '', part: [place[0] - 3, place[1] - 3, place[2] + 6, place[3] + 6].map(round) });
      } else if (last?.do === 'click' && at - last.at < 0.5) {
        // Clicked twice: it's one thing that was done.
        last.what ||= 'twice';
      } else {
        done.push({ at: round(at), do: 'click', what: '', part: [place[0] - 5, place[1] - 4, 10, 8].map(round) });
      }
    }
  }
  // Keys come in runs. What changes meanwhile is where somebody writes, unless everything goes by.
  const runs: number[][] = [];
  for (const at of keys) {
    if (at - (runs.at(-1)?.at(-1) ?? -9) < 0.8) {
      runs.at(-1)?.push(at);
    } else {
      runs.push([at]);
    }
  }
  /** What went on by itself in the second before. */
  const quiet = (at: number): Uint8Array => {
    const [from, to] = [Math.max(0, Math.round((at - 1.1) / step)), Math.max(1, Math.round((at - 0.1) / step))];
    return restlessIn(frames.slice(from, to + 1));
  };
  for (const run of runs) {
    const [from, to] = [run[0], (run.at(-1) as number) + 0.3];
    const alone = quiet(from);
    const all = new Uint8Array(alone.length);
    let [steps, tall] = [0, 0];
    for (let at = from - step; at < to; at += step) {
      const dots = changed(frame(at), frame(at + step)).map((dot, i) => (alone[i] ? 0 : dot));
      if (count(dots) > 2) {
        const part = joined(pieces(dots, wide).map((one) => one.part));
        steps++;
        tall += part[3] > 34 && part[2] > 25 ? 1 : 0;
        dots.forEach((dot, i) => (all[i] ||= dot));
      }
    }
    if (!steps) {
      continue;
    }
    if (tall > steps * 0.4 && run.length > 1) {
      done.push({ at: round(from), do: 'scroll', what: '', part: [0, 0, 100, 100] });
      continue;
    }
    // Somebody writes where they clicked last, or else where most has changed.
    const last = done.findLast((one) => one.do === 'click' && one.at < from && from - one.at < 8)?.part;
    const off = ([x, y, w, h]: number[]): number => (last ? Math.hypot(Math.max(x - last[0] - last[2] / 2, 0, last[0] + last[2] / 2 - x - w), Math.max(y - last[1] - last[3] / 2, 0, last[1] + last[3] / 2 - y - h)) : 0);
    const [place] = pieces(all, wide, 5)
      .filter(({ size }) => size > 2)
      .sort((a, b) => (last ? off(a.part) - off(b.part) : 0));
    if (place) {
      done.push({ at: round(from), do: run.length > 2 ? 'type' : 'press', what: '', part: place.part });
    }
  }
  done.sort((a, b) => a.at - b.at);
  return done.flatMap((one, i) => {
    if (one.do === 'scroll' || one.do === 'type') {
      return [one];
    }
    const next = done[i + 1]?.at ?? Infinity;
    const part = changedIn(frame(one.at - 0.1), frame(Math.min(next - 0.1, one.at + 0.9)), wide, quiet(one.at));
    // A button that looks pressed isn't what came of it.
    return part && !inside(part, one.part) ? [one, { at: round(Math.min(next - 0.05, one.at + 0.3)), do: 'shows' as const, what: '', part }] : [one];
  });
}

/** A wall that sets a screen off: its strongest colour, lighter than a dark screen and darker than a bright one. */
export function wallOf(frame: Uint8Array): [string, string] {
  let [east, north, light, colour] = [0, 0, 0, 0];
  for (let i = 0; i < frame.length; i += 4) {
    const [b, g, r] = [frame[i] / 255, frame[i + 1] / 255, frame[i + 2] / 255];
    const [high, low] = [Math.max(r, g, b), Math.min(r, g, b)];
    light += (high + low) / 2;
    const much = high - low;
    if (much > 0.12) {
      const turn = (high === r ? ((g - b) / much + 6) % 6 : high === g ? (b - r) / much + 2 : (r - g) / much + 4) * (Math.PI / 3);
      east += Math.cos(turn) * much;
      north += Math.sin(turn) * much;
      colour += much;
    }
  }
  const count = frame.length / 4;
  const hue = colour > count * 0.012 ? Math.round(((Math.atan2(north, east) * 180) / Math.PI + 360) % 360) : 222;
  const strong = colour > count * 0.012 ? 34 : 14;
  return light / count < 0.42 ? [`hsl(${hue} ${strong}% 40%)`, `hsl(${(hue + 24) % 360} ${strong}% 17%)`] : [`hsl(${hue} ${strong + 14}% 80%)`, `hsl(${(hue + 28) % 360} ${strong + 8}% 62%)`];
}

const listed = (rows: Array<Array<number | string | number[]>>): string => `[${rows.map((row) => `[${row.map((one) => (Array.isArray(one) ? `[${one.join(', ')}]` : typeof one === 'string' ? `'${one}'` : one)).join(', ')}]`).join(', ')}]`;

/** The steps as kit.tour takes them. */
export const stepsOf = (done: Done[]): string => listed(done.map(({ at, do: deed, part }) => [at, deed, part]));

/** What happened in it, for whoever builds a scene around it. */
export function aboutTake({ rel, of, width, height, seconds, done, hand, voice, said }: Take): string {
  const steps = done.map(({ at, do: deed, what, part }) => `${at} s ${deed}${what ? ` “${what.slice(0, 40)}”` : ''} [${part.join(', ')}]`);
  return [
    `${rel} (${width}×${height}, ${seconds} s) shows ${of} while it's used${hand.length ? ', filmed from the person\'s own screen. The pointer isn\'t in it, so that it can be drawn over it, large and smooth' : ', the pointer is in it'}.${done.length ? ' What happened when, and where on the picture in percent:' : ''}`,
    ...steps,
    voice ? `They talked along: ${voice} starts with the picture and is as long.${said?.length ? ` Part of it may be meant for you, about what to show and what to leave out:\n${said.map(({ at, text }) => `${at} s “${text}”`).join('\n')}` : ' What they said can\'t be written down here yet (Ears, in Tools).'}` : '',
    hand.length
      ? `A scene that follows it is made in one go: scene with from: "${rel}". It has the camera (kit.tour), the pointer (mouse.trace) and a wall behind it in fitting colours. Change it from there.`
      : `In a scene: <video id="take" src="${rel}" muted playsinline data-start="0" data-duration="${seconds}" data-track-index="1"> inside the world of a camera, and kit.tour(tl, cam, '#take', ${stepsOf(done)}) goes in where something happens and back out again. Or start from one that has it all: scene with from: "${rel}".`,
    'Sounds: a click at each click, typing under what is typed.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** A scene around a recording: the camera goes where something happens, and the pointer is drawn as smooth as it should have been. */
export function followed({ rel, width, height, seconds, done, hand, looks = [], wall = ['hsl(222 14% 40%)', 'hsl(246 14% 17%)'] }: Take, name: string, film: { width: number; height: number }): string {
  const wide = Math.round(Math.min(film.width * 0.86, film.height * 0.86 * (width / height)));
  const high = Math.round((wide * height) / width);
  const [left, top] = [Math.round((film.width - wide) / 2), Math.round((film.height - high) / 2)];
  const size = Math.round(Math.min(film.width, film.height) * 0.04);
  return `<template>
<style>
  #root { position: absolute; inset: 0; overflow: hidden; background: linear-gradient(135deg, ${wall[0]}, ${wall[1]}); }
  #${name}-world { position: absolute; inset: 0; }
  #${name}-take { position: absolute; left: ${left}px; top: ${top}px; width: ${wide}px; height: ${high}px; border-radius: ${Math.round(size * 0.36)}px; box-shadow: 0 0 0 1px rgba(255, 255, 255, .1), 0 ${size}px ${size * 3}px rgba(0, 0, 0, .42); }
</style>
<div id="root" data-composition-id="${name}" data-width="${film.width}" data-height="${film.height}" data-duration="${seconds}">
  <div id="${name}-world">
    <video id="${name}-take" src="${rel}" muted playsinline data-start="0" data-duration="${seconds}" data-track-index="1"></video>
  </div>
</div>
<script>
(() => {
  const kit = window.kit(document);
  const tl = gsap.timeline({ paused: true });
  const cam = kit.camera(tl, '#${name}-world');
  // When, what, and on which part of the picture in percent.
  kit.tour(tl, cam, '#${name}-take', ${stepsOf(done)}, { end: ${seconds} });${
    hand.length
      ? `
  // Where the pointer was: seconds, from the left and the top in percent, and a 1 where it was pressed.
  const mouse = kit.cursor(tl, '#${name}-world', { size: ${size} });
  mouse.trace('#${name}-take', ${listed(hand)}${looks.length > 1 ? `, { looks: ${listed(looks)} }` : ''});`
      : ''
  }
  window.__timelines['${name}'] = tl;
})();
</script>
</template>
`;
}
