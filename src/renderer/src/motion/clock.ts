// Where the film is, sixty times a second. Kept out of the store: only the playhead and the numbers next to it move.
import type { FilmView } from '@shared/motion';

type Watcher = (time: number, playing: boolean) => void;

const watchers = new Set<Watcher>();
let time = 0;
let playing = false;
let touched = 0;
let told = 0;
let seeker: ((time: number) => void) | null = null;
let target: FilmView['target'] = null;

const tellAll = (): void => watchers.forEach((watcher) => watcher(time, playing));

export const clock = {
  get time(): number {
    return time;
  },
  get playing(): boolean {
    return playing;
  },
  watch(watcher: Watcher): () => void {
    watchers.add(watcher);
    watcher(time, playing);
    return () => watchers.delete(watcher);
  },
  /** The stage says where it is. */
  set(now: number, isPlaying: boolean): void {
    if (now === time && isPlaying === playing) {
      return;
    }
    time = now;
    playing = isPlaying;
    tellAll();
  },
  /** The stage takes seeks from here. */
  drive(seek: ((time: number) => void) | null): void {
    seeker = seek;
  },
  /** Someone wants to be at this moment. */
  seek(to: number, byHand = true): void {
    if (byHand) {
      touched = Date.now();
    }
    time = Math.max(0, to);
    seeker?.(time);
    tellAll();
  },
  /** The agent looks somewhere: go along, unless the person is busy with the film. */
  follow(to: number): void {
    if (!playing && Date.now() - touched > 5000) {
      clock.seek(to, false);
    }
  },
  touch(): void {
    touched = Date.now();
  },
  point(at: FilmView['target']): void {
    target = at;
  },
  /** Lets the main process know what the person sees, a few times a second at most. */
  tell(film: string, now = false): void {
    if (now || Date.now() - told > 300) {
      told = Date.now();
      window.rout.motion.view(film, { time, playing, target });
    }
  },
  reset(): void {
    time = 0;
    playing = false;
    target = null;
    touched = 0;
    tellAll();
  },
};
