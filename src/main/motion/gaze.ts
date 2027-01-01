// Where people look first in a frame. A small model says it, trained on people whose eyes were followed. Here it becomes
// something an editor can use: what the eye lands on, what it's torn between, and how far it has to jump at a cut.
import { onBench } from './bench';
import type { ReadStill } from './reader';
import { getStone, hasStone } from './stones';
import type { Still } from './values';

export interface Spot {
  /** Where, in percent of the frame. */
  x: number;
  y: number;
  /** How much of all the looking goes there, 0 to 1. */
  share: number;
  power: number;
}

export interface Gaze {
  spots: Spot[];
  /** The same as a small map, row by row, 0 to 255. */
  map: { across: number; down: number; cells: number[] };
}

export interface Seen extends Gaze {
  time: number;
}

let coming: Promise<unknown> | null = null;

/** Where people look in these frames. The model comes by itself the first time; nobody waits for it unless they ask to. */
export async function gazes(stills: Still[], { wait = false } = {}): Promise<Seen[]> {
  if (!stills.length) {
    return [];
  }
  if (!hasStone('eyes')) {
    if (process.env.ROUT_TEST_AGENT) {
      return [];
    }
    coming ??= getStone('eyes').catch((error) => {
      coming = null;
      console.error('The eyes did not come', error);
    });
    if (!wait) {
      return [];
    }
    await coming;
    if (!hasStone('eyes')) {
      return [];
    }
  }
  const made = await onBench<Gaze[]>('eyes', { files: stills.map(({ path }) => path) });
  return made.map((one, i) => ({ ...one, time: stills[i].time }));
}

/** How far apart two places are, as a share of the frame's longer side, so that tall films count like wide ones. */
function apart(a: Spot, b: Spot, { across, down }: Gaze['map']): number {
  const ratio = down / across;
  return Math.hypot(b.x - a.x, (b.y - a.y) * ratio) / 100 / Math.max(1, ratio);
}

const percent = (share: number): string => `${Math.round(share * 100)}%`;
const second = (time: number): string => `${Math.round(time * 100) / 100} s`;

/** A place in words, "top left (12, 20)" for the director, "at the top left" for everybody else. */
export function placeOf({ x, y }: { x: number; y: number }, exact = true): string {
  const down = y < 30 ? 'top' : y > 70 ? 'bottom' : '';
  const across = x < 32 ? 'left' : x > 68 ? 'right' : '';
  const place = [down, across].filter(Boolean).join(' ') || 'middle';
  return exact ? `${place} (${Math.round(x)}, ${Math.round(y)})` : `${place === 'middle' ? 'in' : 'at'} the ${place}`;
}

/** What is there: the words, if some are written at the spot, or where it is. */
export function named(spot: Spot, read?: ReadStill): string {
  const [wide, high] = read?.size ?? [0, 0];
  const near = (read?.lines ?? [])
    .map((line) => {
      const [left, top, width, height] = [line.box[0] / wide, line.box[1] / high, line.box[2] / wide, line.box[3] / high].map((part) => part * 100);
      // Eyes land a little beside a word, more so above it.
      const [dx, dy] = [Math.max(left - spot.x, spot.x - left - width, 0), Math.max(top - spot.y, spot.y - top - height, 0)];
      return { text: line.text, far: Math.hypot(dx, dy * 0.6) };
    })
    .filter(({ far }) => far < 4)
    .sort((a, b) => a.far - b.far)[0];
  return near ? `“${near.text.slice(0, 40)}”` : placeOf(spot);
}

/** Two places want the eye at once, or none of them holds it. Null when it knows where to go, as in 365 of 374 frames of good reels. */
export function trouble({ spots, map }: Gaze): 'torn' | 'lost' | null {
  const [first, second] = spots;
  if (!first || first.share < 0.17) {
    return 'lost';
  }
  return second && first.share < 0.45 && second.share > first.share * 0.82 && apart(first, second, map) > 0.3 ? 'torn' : null;
}

/** What eyes go to in a frame, by name. Two looks at the same words are one. */
function looksOf({ spots }: Gaze, read?: ReadStill): Array<{ name: string; share: number }> {
  const shares = new Map<string, number>();
  for (const spot of spots) {
    const name = named(spot, read);
    shares.set(name, (shares.get(name) ?? 0) + spot.share);
  }
  return [...shares].map(([name, share]) => ({ name, share })).sort((a, b) => b.share - a.share);
}

/** What the director is told about a few frames: where eyes go, and what to do when they don't know. */
export function aboutGaze(seen: Seen[], read: ReadStill[] = []): string {
  if (!seen.length) {
    return '';
  }
  const at = (time: number): ReadStill | undefined => read.find((one) => Math.abs(one.time - time) < 0.01);
  const lines = seen.slice(0, 8).map((one) => `- ${second(one.time)}: ${looksOf(one, at(one.time)).slice(0, 3).map(({ name, share }) => `${name} ${percent(share)}`).join(', ') || 'nowhere in particular'}`);
  const troubled = seen.map((one) => ({ one, what: trouble(one) }));
  const torn = troubled.filter(({ one, what }) => what === 'torn' && named(one.spots[0], at(one.time)) !== named(one.spots[1], at(one.time))).slice(0, 3);
  const lost = troubled.filter(({ what }) => what === 'lost').slice(0, 4);
  return [
    'Where people look in the first second, with their share of all looks and places in percent. A model learned this from real eyes on still pictures: it is right about faces, people and things, gives words a little too much, and what moves pulls harder than it knows. Is it what the shot is about?',
    ...lines,
    ...torn.map(({ one }) => `Torn at ${second(one.time)}: ${named(one.spots[0], at(one.time))} and ${named(one.spots[1], at(one.time))} want the eye at once. Take something from the one that matters less (craft: flatten, difference).`),
    lost.length ? `Nothing holds the eye at ${lost.map(({ one }) => second(one.time)).join(', ')}. One thing has to be different from everything else (craft: difference, one-subject).` : '',
  ].filter(Boolean).join('\n');
}

export interface Jump {
  /** When the cut is, how long the shot after it stays, and how far the eye has to go, as a share of the frame's longer side. */
  at: number;
  seconds: number;
  far: number;
  from: Spot;
  to: Spot;
}

/** Cuts that send the eye across the frame. Fast shots can't afford that: it takes a fifth of a second to get there. */
export function jumpsBetween(cuts: Array<{ at: number; seconds: number }>, before: Gaze[], after: Gaze[]): Jump[] {
  return cuts.flatMap(({ at, seconds }, i): Jump[] => {
    const [from, to] = [before[i]?.spots[0], after[i]?.spots[0]];
    if (!from || !to) {
      return [];
    }
    // It may be there already with its second look.
    const second = after[i].spots[1];
    const way = (spot: Spot): number => apart(from, spot, after[i].map);
    const near = second && second.share > to.share * 0.7 && way(second) < way(to) ? second : to;
    return [{ at, seconds, far: Math.round(way(near) * 100) / 100, from, to: near }];
  });
}

/** The ones that hurt: far, and the shot is over before the eye has settled. The worst first. */
export const tooFar = (jumps: Jump[]): Jump[] => jumps.filter(({ far, seconds }) => far > 0.3 && seconds < 1.3).sort((a, b) => b.far / b.seconds - a.far / a.seconds);

export function aboutJumps(jumps: Jump[]): string {
  if (!jumps.length) {
    return '';
  }
  const hard = tooFar(jumps);
  const mean = jumps.reduce((sum, { far }) => sum + far, 0) / jumps.length;
  const head = `At a cut the eye has to go ${percent(mean)} of the frame on average. In nearly two hundred cuts of well-made reels it was 11%, and of the fast ones only four in a hundred went over 30%.`;
  return hard.length
    ? `${head}\nToo far for shots this short:\n${hard.slice(0, 6).map(({ at, seconds, far, from, to }) => `- ${second(at)}: from the ${placeOf(from)} to the ${placeOf(to)}, ${percent(far)}, and the shot is over after ${second(seconds)}`).join('\n')}\nMove the crop so that what matters lies where the eye already is (craft: eye-trace, locked-on), or let the shot stand longer.`
    : head;
}
