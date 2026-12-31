// Small pictures of the film for its timeline, drawn by the film engine. While the agent works there are few, and not
// often: it needs the engine itself.
import { useEffect, useRef, useState } from 'react';
import type { FilmClip, FilmState } from '@shared/motion';
import { useMotion } from './store';

export interface Still {
  clip: string;
  time: number;
  src: string;
}

function moments(clips: FilmClip[], few: boolean): Array<{ clip: string; time: number }> {
  const seen = clips.filter((clip) => clip.kind !== 'audio' && !clip.hidden);
  const room = few ? 14 : 44;
  const wanted = seen.map((clip) => Math.min(24, Math.max(1, Math.round(clip.duration / (few ? 2.6 : 1.1)))));
  const share = Math.min(1, room / Math.max(1, wanted.reduce((sum, one) => sum + one, 0)));
  return seen
    .flatMap((clip, i) => {
      const count = Math.max(1, Math.floor(wanted[i] * share));
      return Array.from({ length: count }, (_, n) => ({ clip: clip.id, time: Math.round((clip.start + ((n + 0.5) / count) * clip.duration) * 100) / 100 }));
    })
    .slice(0, 48);
}

export function useStills(film: FilmState): Still[] {
  const [stills, setStills] = useState<Still[]>([]);
  const working = useMotion((s) => s.director?.state === 'working');
  const last = useRef(0);

  useEffect(() => setStills([]), [film.id]);

  useEffect(() => {
    const clips = film.timeline?.clips ?? [];
    if (!clips.length) {
      return;
    }
    let over = false;
    const wait = working ? Math.max(2500, 14_000 - (Date.now() - last.current)) : 500;
    const timer = setTimeout(() => {
      const wanted = moments(clips, working);
      last.current = Date.now();
      window.rout.motion
        .stills(film.id, wanted.map((one) => one.time))
        .then((sources) => {
          if (!over) {
            setStills(wanted.flatMap((one, i) => (sources[i] ? [{ ...one, src: sources[i] as string }] : [])));
          }
        })
        .catch(() => undefined);
    }, wait);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [film.id, film.version, working]);

  return stills;
}
