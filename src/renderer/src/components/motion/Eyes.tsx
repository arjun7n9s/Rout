// Where people look first, over the picture: what they don't see goes dark, and the first places they go to are numbered.
// It goes along while the film plays.
import { useEffect, useRef } from 'react';
import type { EyeTrack } from '@shared/motion';
import { clock } from '../../motion/clock';

/** Cells around the picture, so that the soft edge doesn't come into it. */
const RIM = 3;
const DARK = 0.8;

/** The look at a time, and how far it is on the way to the next. Nothing is halfway across a cut. */
function between({ every, looks, cuts }: EyeTrack, time: number): { one: number; two: number; way: number } {
  const last = looks.length - 1;
  const one = Math.min(last, Math.max(0, Math.floor(time / every)));
  const two = Math.min(last, one + 1);
  const cut = cuts.find((at) => at > one * every && at <= two * every);
  return { one, two, way: cut === undefined ? Math.min(1, time / every - one) : time >= cut ? 1 : 0 };
}

export function Eyes({ track, width }: { track: EyeTrack; width: number }) {
  const sheet = useRef<HTMLCanvasElement>(null);
  const rings = useRef<Array<HTMLElement | null>>([]);
  const { across, down, cells } = track.heat;

  useEffect(() => {
    const paper = sheet.current?.getContext('2d');
    if (!paper) {
      return;
    }
    const [wide, high] = [across + RIM * 2, down + RIM * 2];
    const dark = paper.createImageData(wide, high);
    const inside = (value: number, most: number): number => Math.min(most - 1, Math.max(0, value - RIM));
    return clock.watch((time) => {
      const { one, two, way } = between(track, time);
      const [from, to] = [one * across * down, two * across * down];
      for (let y = 0; y < high; y++) {
        for (let x = 0; x < wide; x++) {
          const cell = inside(y, down) * across + inside(x, across);
          const looked = (cells[from + cell] * (1 - way) + cells[to + cell] * way) / 255;
          dark.data[(y * wide + x) * 4 + 3] = 255 * DARK * (1 - Math.min(1, looked * 1.7) ** 0.7);
        }
      }
      paper.putImageData(dark, 0, 0);
      const spots = track.looks[way < 0.5 ? one : two];
      rings.current.forEach((ring, i) => {
        const spot = spots[i];
        if (!ring) {
          return;
        }
        ring.classList.toggle('on', Boolean(spot));
        if (spot) {
          const size = Math.max(26, width * 0.16 * Math.sqrt(spot.share));
          Object.assign(ring.style, { left: `${spot.x}%`, top: `${spot.y}%`, width: `${size}px`, height: `${size}px` });
          (ring.lastElementChild as HTMLElement).textContent = `${Math.round(spot.share * 100)}%`;
        }
      });
    });
  }, [track, width, across, down, cells]);

  const part = (cellsThere: number, of: number): string => `${(cellsThere / of) * 100}%`;
  return (
    <div className="m-eyes">
      <canvas
        ref={sheet}
        width={across + RIM * 2}
        height={down + RIM * 2}
        style={{ left: part(-RIM, across), top: part(-RIM, down), width: part(across + RIM * 2, across), height: part(down + RIM * 2, down), filter: `blur(${width / 50}px)` }}
      />
      {[0, 1, 2].map((i) => (
        <span key={i} className={i ? '' : 'first'} ref={(ring) => { rings.current[i] = ring; }}>
          <b>{i + 1}</b>
          <em />
        </span>
      ))}
    </div>
  );
}
