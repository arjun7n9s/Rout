// From a pile of clips to something one can watch, with one click: the best moments, on the beat.
import { useMemo, useState } from 'react';
import { MUSIC_STYLES, type FilmState } from '@shared/motion';
import { Ic } from '../../icons';
import { clock } from '../../motion/clock';
import { complainInMotion, useMotion } from '../../motion/store';
import { Picker } from './Prompt';

const LENGTHS = [15, 30, 60, 120];
const PACES = [
  { id: 'calm', name: 'Calm' },
  { id: 'even', name: 'Even' },
  { id: 'fast', name: 'Fast' },
] as const;

export function FirstCut({ film }: { film: FilmState }) {
  const [open, setOpen] = useState(false);
  const [seconds, setSeconds] = useState(30);
  const [pace, setPace] = useState<(typeof PACES)[number]['id']>('even');
  const cutting = useMotion((s) => s.cutting);
  const clips = film.assets.filter(({ kind, path }) => kind === 'video' && !path.startsWith('assets/cut/')).length;
  const songs = useMemo(() => film.assets.filter(({ kind, size }) => kind === 'audio' && size > 250_000).map(({ path }) => path), [film.assets]);
  const [music, setMusic] = useState('style:upbeat');
  if (clips < 2 && !cutting) {
    return null;
  }
  const chosen = music.startsWith('song:') && !songs.includes(music.slice(5)) ? 'style:upbeat' : music;
  const cut = () => {
    setOpen(false);
    const [kind, name] = [chosen.slice(0, chosen.indexOf(':')), chosen.slice(chosen.indexOf(':') + 1)];
    window.rout.motion
      .firstCut(film.id, { seconds, pace, ...(kind === 'song' ? { music: name } : kind === 'style' ? { style: name } : {}) })
      .then((start) => {
        clock.seek(start);
        useMotion.getState().setSide('chat');
      })
      .catch((error: unknown) => {
        if (!/stopped/i.test(String(error))) {
          complainInMotion(error);
        }
      });
  };
  if (cutting) {
    return (
      <div className="m-first going">
        <span>
          <b>{cutting.words}</b>
          <span className="m-bar">
            <i style={{ width: `${Math.round(cutting.share * 100)}%` }} />
          </span>
        </span>
        <button className="btn small" onClick={() => void window.rout.motion.stopCutting(film.id)}>
          Stop
        </button>
      </div>
    );
  }
  return (
    <div className={`m-first ${open ? 'open' : ''}`}>
      <button className="m-first-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Ic name="scissors" size={16} />
        <span>
          <b>First cut</b>
          <small>The best moments of {clips} clips, on the beat</small>
        </span>
        <Ic name="chevronDown" size={13} className={`ic m-turn ${open ? 'open' : ''}`} />
      </button>
      {open ? (
        <div className="m-first-body">
          <div className="m-pop-row">
            <span>Length</span>
            <div className="m-seg">
              {LENGTHS.map((one) => (
                <button key={one} className={seconds === one ? 'on' : ''} onClick={() => setSeconds(one)}>
                  {one < 60 ? `${one} s` : `${one / 60} min`}
                </button>
              ))}
            </div>
          </div>
          <div className="m-pop-row">
            <span>Pace</span>
            <div className="m-seg">
              {PACES.map((one) => (
                <button key={one.id} className={pace === one.id ? 'on' : ''} onClick={() => setPace(one.id)}>
                  {one.name}
                </button>
              ))}
            </div>
          </div>
          <div className="m-pop-row">
            <span>Music</span>
            <Picker
              title="What it's cut to"
              value={chosen}
              icon={<Ic name="music" size={13} />}
              onPick={setMusic}
              choices={[
                ...songs.map((path) => ({ value: `song:${path}`, name: path.replace(/^.*\//, ''), detail: 'In this film', icon: <Ic name="music" size={13} /> })),
                ...Object.entries(MUSIC_STYLES).map(([id, name]) => ({ value: `style:${id}`, name, detail: 'Rout writes it' })),
                { value: 'none:', name: 'No music', detail: 'The clips as they sound' },
              ]}
            />
          </div>
          <button className="btn primary m-write" onClick={cut}>
            Cut it
          </button>
        </div>
      ) : null}
    </div>
  );
}
