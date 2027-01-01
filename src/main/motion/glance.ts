// The whole film at a glance: every shot just after it begins and in its middle, and the frames around every cut. Only these are
// drawn. A studio takes a second for each picture, and nobody needs all of them to see whether the film holds together.
import type { FilmTimeline } from '../../shared/motion';
import { onBench } from './bench';
import { look, type Still } from './engine';
import type { Film } from './films';

export interface Moment {
  time: number;
  label: string;
}

const clock = (value: number): string => String(Math.round(value * 100) / 100);
/** Around a cut: the last of the one, the first of the other, and where that has got to. */
const AROUND = [-0.2, -0.05, 0.03, 0.12, 0.3];
/** More rows than this nobody compares. */
const ROWS = 7;

/** Where to look. What lies under a picture that fills the frame isn't asked about: nobody sees it. */
export function momentsIn(timeline: FilmTimeline | null): { shots: Moment[]; cuts: Moment[][] } {
  const end = timeline?.duration ?? 0;
  const seen = (timeline?.clips ?? []).filter(({ kind, hidden, duration }) => kind !== 'audio' && !hidden && duration > 0.1).sort((a, b) => a.start - b.start || a.lane - b.lane);
  // What comes in while another one goes on, a caption or a picture in the picture, is no shot of its own.
  const shots = seen.filter((clip, i) => !seen.slice(0, i).some((other) => other.start <= clip.start + 0.05 && other.start + other.duration > clip.start + clip.duration - 0.05 && other.lane <= clip.lane && other.kind === 'scene' && clip.kind !== 'scene'));
  const within = (time: number): number => Math.min(Math.max(0, time), Math.max(0, end - 0.03));
  return {
    shots: shots.flatMap(({ id, start, duration }) => {
      const [first, middle] = [start + Math.min(0.3, duration * 0.2), start + duration / 2];
      return [{ time: within(first), label: `${id} ${clock(first)} s` }, { time: within(middle), label: `its middle, ${clock(middle)} s` }];
    }),
    cuts: shots
      .filter(({ start }) => start > 0.1 && start < end - 0.1)
      .filter(({ start }, i, all) => !i || start - all[i - 1].start > 0.2)
      .map(({ id, start }) => AROUND.map((by) => ({ time: within(start + by), label: by < 0 ? `${clock(start + by)} s` : `${id} ${clock(start + by)} s` }))),
  };
}

export async function glance(film: Film, signal?: AbortSignal): Promise<{ stills: Still[]; sheets: string[] }> {
  const { shots, cuts } = momentsIn(film.timeline);
  const key = (time: number): string => time.toFixed(3);
  const times = [...new Map([...shots, ...cuts.flat()].map(({ time }) => [key(time), time])).values()].sort((a, b) => a - b);
  const { stills } = await look(film, { at: times }, signal);
  const drawn = new Map(stills.map((still, i) => [key(times[i]), still]));
  const ratio = (film.timeline?.width ?? 16) / (film.timeline?.height ?? 9);
  const sheets: string[] = [];
  const sheet = async (name: string, moments: Moment[], columns: number): Promise<void> => {
    const cells = moments.flatMap(({ time, label }) => (drawn.has(key(time)) ? [{ src: (drawn.get(key(time)) as Still).path, label }] : []));
    if (cells.length) {
      const out = film.own('looks', 'shown', `${Date.now().toString(36)}-${name}.jpg`);
      await onBench('sheet', { cells, columns, width: 1920, ratio, out });
      sheets.push(out);
    }
  };
  for (let n = 0; n < shots.length; n += 24) {
    await sheet(`shots-${n}`, shots.slice(n, n + 24), ratio < 1 ? 8 : shots.length > 12 ? 6 : 4);
  }
  for (let n = 0; n < cuts.length; n += ROWS) {
    await sheet(`cuts-${n}`, cuts.slice(n, n + ROWS).flat(), AROUND.length);
  }
  return { stills: stills.filter(({ time }) => shots.some((one) => Math.abs(one.time - time) < 0.002)), sheets };
}
