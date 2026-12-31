// Writing the film to a file: how good, how big, and how far it is.
import { useEffect, useRef, useState } from 'react';
import type { FilmState } from '@shared/motion';
import { Ic } from '../../icons';
import { complainInMotion, useMotion } from '../../motion/store';

type Quality = 'draft' | 'standard' | 'high';

const QUALITIES: Array<{ id: Quality; name: string; about: string }> = [
  { id: 'high', name: 'Best', about: 'For the real thing' },
  { id: 'standard', name: 'Good', about: 'Smaller file' },
  { id: 'draft', name: 'Quick', about: 'To check the timing' },
];

export function ExportButton({ film, disabled }: { film: FilmState; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [quality, setQuality] = useState<Quality>('high');
  const [size, setSize] = useState('');
  // As many as its footage has, unless somebody wants it otherwise.
  const [asked, setFps] = useState<number | null>(null);
  const fps = asked ?? film.rate;
  const progress = useMotion((s) => s.exporting);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  const { width, height } = film.timeline ?? { width: 1920, height: 1080 };
  const shape = width === height ? 'square' : width > height ? 'landscape' : 'portrait';
  const full = Math.min(width, height) === 1080 && [16 / 9, 9 / 16, 1].some((ratio) => Math.abs(width / height - ratio) < 0.01);
  const sizes = full
    ? [
        { id: '', name: '1080p' },
        { id: `${shape}-4k`, name: '4K' },
        { id: `${shape}-720p`, name: '720p' },
      ]
    : [{ id: '', name: `${width}×${height}` }];

  const write = (what: 'video' | 'pieces') => {
    setOpen(false);
    useMotion.getState().setSide('chat');
    const how = { ...(size ? { resolution: size } : {}), fps };
    (what === 'video' ? window.rout.motion.export(film.id, { quality, ...how }) : window.rout.motion.handOff(film.id, how)).catch((error: unknown) => {
      if (!/stopped/i.test(String(error))) {
        complainInMotion(error);
      }
    });
  };

  if (progress !== null) {
    return (
      <button className="m-export going" title="Stop writing" onClick={() => void window.rout.motion.stopExport(film.id)}>
        <i style={{ width: `${Math.round(progress * 100)}%` }} />
        <span>{Math.round(progress * 100)}%</span>
      </button>
    );
  }
  return (
    <div className="m-export-wrap" ref={box}>
      <button className="m-export" disabled={disabled} title="Write the film to a file" onClick={() => setOpen(!open)}>
        <Ic name="download" size={15} />
        <span>Export</span>
      </button>
      {open ? (
        <div className="m-pop glass-strong">
          <div className="m-pop-title">Quality</div>
          <div className="m-choices">
            {QUALITIES.map((one) => (
              <button key={one.id} className={quality === one.id ? 'on' : ''} onClick={() => setQuality(one.id)}>
                <b>{one.name}</b>
                <small>{one.about}</small>
              </button>
            ))}
          </div>
          <div className="m-pop-row">
            <span>Size</span>
            <div className="m-seg">
              {sizes.map((one) => (
                <button key={one.id} className={size === one.id ? 'on' : ''} onClick={() => setSize(one.id)}>
                  {one.name}
                </button>
              ))}
            </div>
          </div>
          <div className="m-pop-row">
            <span>Frames a second</span>
            <div className="m-seg">
              {[...new Set([24, 30, 60, film.rate])].sort((a, b) => a - b).map((one) => (
                <button key={one} className={fps === one ? 'on' : ''} onClick={() => setFps(one)}>
                  {one}
                </button>
              ))}
            </div>
          </div>
          <button className="btn primary m-write" onClick={() => write('video')}>
            Write the video
          </button>
          <button className="m-handoff" title="A folder with the picture cut into its scenes, the voice, music and effects on tracks of their own, and a timeline that puts them together" onClick={() => write('pieces')}>
            <span>Go on in another editor</span>
            <small>Cut into scenes, sound on its own tracks, for DaVinci Resolve and Premiere</small>
          </button>
        </div>
      ) : null}
    </div>
  );
}
