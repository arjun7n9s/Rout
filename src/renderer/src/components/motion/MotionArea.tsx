// Motion: a film on the left with its timeline, the one who makes it on the right.
import { useEffect } from 'react';
import '../../motion.css';
import { Ic, type IconName } from '../../icons';
import { useStore } from '../../store';
import { useStills } from '../../motion/stills';
import { filmFile, useMotion, type SideTab } from '../../motion/store';
import type { FilmState } from '@shared/motion';
import { startGutterDrag } from '../Workspace';
import { Director } from './Director';
import { Subjects } from './Filming';
import { Home } from './Home';
import { Moves } from './Moves';
import { Media, ToolShelf } from './Panels';
import { hasPicture, Shot } from './Shot';
import { Timeline } from './Timeline';
import { Viewer } from './Viewer';

const TABS: Array<{ id: SideTab; name: string; icon: IconName }> = [
  { id: 'chat', name: 'Director', icon: 'chat' },
  { id: 'media', name: 'Material', icon: 'image' },
  { id: 'moves', name: 'Moves', icon: 'film' },
  { id: 'tools', name: 'Tools', icon: 'gem' },
];
const SHOT: (typeof TABS)[number] = { id: 'shot', name: 'Shot', icon: 'camera' };

function Side({ film }: { film: FilmState }) {
  const side = useMotion((s) => s.side);
  const state = useMotion((s) => s.director?.state);
  const detail = useMotion((s) => s.director?.detail);
  const waiting = useMotion((s) => s.items.some((item) => item.type === 'permission' && !item.picked));
  const empty = useMotion((s) => !s.items.length);
  // One more tab while there is a clip to work on.
  const chosen = useMotion((s) => film.timeline?.clips.some((clip) => clip.id === s.selected && hasPicture(clip)) ?? false);
  const { setSide } = useMotion.getState();
  return (
    <aside className="m-side glass">
      <div className="m-tabs" role="tablist">
        {[...TABS, ...(chosen || side === 'shot' ? [SHOT] : [])].map((tab) => (
          <button key={tab.id} role="tab" title={tab.name} aria-selected={side === tab.id} className={side === tab.id ? 'on' : ''} onClick={() => setSide(tab.id)}>
            <Ic name={tab.icon} size={15} />
            {tab.name}
            {tab.id === 'chat' && side !== 'chat' && (state === 'working' || waiting) ? <i className={waiting ? 'needs' : ''} /> : null}
          </button>
        ))}
        <span className="grow" />
        {side === 'chat' ? (
          <>
            <span className={`m-state ${state ?? 'off'}`} title={detail} />
            <button className="tool-btn" title="Start the talk over. The film stays as it is." disabled={empty || state === 'working'} onClick={() => void window.rout.motion.clear(film.id)}>
              <Ic name="trash" size={15} />
            </button>
          </>
        ) : null}
      </div>
      {side === 'chat' ? <Director film={film} /> : side === 'media' ? <Media film={film} /> : side === 'moves' ? <Moves film={film} /> : side === 'shot' ? <Shot film={film} /> : <ToolShelf />}
    </aside>
  );
}

function Lightbox({ film }: { film: FilmState }) {
  const box = useMotion((s) => s.lightbox);
  const { show, hide } = useMotion.getState();
  useEffect(() => {
    if (!box) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        hide();
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.stopPropagation();
        const next = (box.index + (event.key === 'ArrowRight' ? 1 : -1) + box.pictures.length) % box.pictures.length;
        show(box.pictures, next);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [box, show, hide]);
  if (!box) {
    return null;
  }
  return (
    <div className="m-lightbox" onClick={hide}>
      <img src={filmFile(film, box.pictures[box.index])} alt="" onClick={(event) => event.stopPropagation()} />
      {box.pictures.length > 1 ? (
        <div onClick={(event) => event.stopPropagation()}>
          {box.pictures.map((rel, i) => (
            <button key={rel} className={i === box.index ? 'on' : ''} onClick={() => show(box.pictures, i)}>
              <img src={filmFile(film, rel)} alt="" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Studio({ film }: { film: FilmState }) {
  const layout = useStore((s) => s.ui.motion);
  const stills = useStills(film);
  const { setMotion } = useStore.getState();
  return (
    <div className="m-studio">
      <div className="m-left">
        <Viewer film={film} stills={stills} />
        <div
          className="gutter-h"
          onMouseDown={(event) => {
            const from = useStore.getState().ui.motion.timelineHeight;
            startGutterDrag(event, 'y', (delta) => setMotion({ timelineHeight: Math.round(Math.min(480, Math.max(120, from - delta))) }));
          }}
        />
        <div className="m-tl-wrap" style={{ height: layout.timelineHeight }}>
          <Timeline film={film} stills={stills} />
        </div>
      </div>
      <div
        className="gutter-v"
        onMouseDown={(event) => {
          const from = useStore.getState().ui.motion.sideWidth;
          startGutterDrag(event, 'x', (delta) => setMotion({ sideWidth: Math.round(Math.min(680, Math.max(320, from - delta))) }));
        }}
      />
      <div className="m-side-wrap" style={{ width: layout.sideWidth }}>
        <Side film={film} />
      </div>
      <Lightbox film={film} />
      <Subjects film={film} />
    </div>
  );
}

export default function MotionArea() {
  const film = useMotion((s) => s.film);
  useEffect(() => useMotion.getState().start(), []);
  return <div className="m-area">{film ? <Studio key={film.id} film={film} /> : <Home />}</div>;
}
