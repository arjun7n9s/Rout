// Show Rout a program by using it. A window is picked from its picture, and what's done in it is filmed.
import { useEffect, useState } from 'react';
import type { FilmState, MotionItem, Subject } from '@shared/motion';
import { Ic } from '../../icons';
import { complainInMotion, filmFile, useMotion } from '../../motion/store';

/** Opens the choice of windows, or stops what is being filmed. */
export function FilmingButton({ small = false }: { small?: boolean }) {
  const filming = useMotion((s) => s.filming);
  const { choose, stopFilming } = useMotion.getState();
  if (small) {
    return (
      <button type="button" className={`tool-btn m-rec ${filming ? 'on' : ''}`} title={filming ? 'Stop filming' : 'Show it a program: Rout films a window while you use it'} onClick={() => (filming ? stopFilming() : choose(true))}>
        <i />
      </button>
    );
  }
  return (
    <button className={`chip-btn m-rec ${filming ? 'on' : ''}`} onClick={() => (filming ? stopFilming() : choose(true))}>
      <i />
      {filming ? 'Stop filming' : 'Film a window'}
    </button>
  );
}

export function Subjects({ film }: { film: FilmState }) {
  const [list, setList] = useState<Subject[] | null>(null);
  const [talk, setTalk] = useState(() => localStorage.getItem('m-talk') === 'yes');
  const open = useMotion((s) => s.choosing);
  const { choose, record } = useMotion.getState();

  useEffect(() => {
    if (!open) {
      return;
    }
    let here = true;
    const look = () =>
      window.rout.motion
        .subjects()
        .then((found) => here && setList(found))
        .catch(complainInMotion);
    void look();
    // Somebody opens the window they mean while they look for it here.
    const again = setInterval(look, 2500);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        choose(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      here = false;
      clearInterval(again);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, choose]);

  if (!open) {
    return null;
  }
  const pick = (subject: Subject) => {
    localStorage.setItem('m-talk', talk ? 'yes' : 'no');
    choose(false);
    void record(film.id, subject, talk);
  };
  return (
    <div className="m-subjects-back" onClick={() => choose(false)}>
      <div className="m-subjects glass-strong" role="dialog" aria-label="Film a window" onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <b>Which window should Rout film?</b>
            <p>Use it like you'd show it to a friend. Your clicks are noted, waiting is cut out, and the pointer is drawn in afterwards: large, calm, and with the camera on it.</p>
          </div>
          <button className="tool-btn" title="Close" onClick={() => choose(false)}>
            <Ic name="close" size={15} />
          </button>
        </header>
        {list ? (
          <div className="m-subject-list">
            {list.map((one) => (
              <button key={one.id} title={one.name} onClick={() => pick(one)}>
                <span className="m-subject-face">{one.picture ? <img src={one.picture} alt="" draggable={false} /> : <Ic name="window" size={26} />}</span>
                <span className="m-subject-name">
                  {one.icon ? <img src={one.icon} alt="" /> : <Ic name={one.whole ? 'max' : 'window'} size={14} />}
                  <span>{one.name}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="m-waiting">
            <i className="m-spin" /> Looking at what is open
          </div>
        )}
        <footer>
          <button className={`m-talk ${talk ? 'on' : ''}`} role="switch" aria-checked={talk} onClick={() => setTalk(!talk)}>
            <Ic name="mic" size={15} />
            <span>
              <b>Talk while you show it</b>
              <small>What you say becomes the voice, and tells the director what matters</small>
            </span>
            <i />
          </button>
        </footer>
      </div>
    </div>
  );
}

/** A recording in the chat, with what can be made of it at once. */
export function TakeCard({ film, item }: { film: FilmState; item: Extract<MotionItem, { type: 'take' }> }) {
  const name = item.file.split('/').pop() ?? item.file;
  return (
    <div className="m-movie m-take">
      <video src={`${filmFile(film, item.file)}#t=0.1`} controls muted preload="metadata" />
      <div>
        <span>
          <b>{item.of}, filmed</b>
          <small>
            {Math.round(item.seconds * 10) / 10} s · {item.clicks} {item.clicks === 1 ? 'click' : 'clicks'}
            {item.said === undefined ? '' : item.said ? ` · ${item.said} ${item.said === 1 ? 'thing' : 'things'} you said` : ' · with your voice'}
          </small>
        </span>
        <button className="btn small" title="Talk about it: it goes along with your next message" onClick={() => useMotion.getState().mention(film, name)}>
          Use it for…
        </button>
        <button className="btn small primary" disabled={item.followed} title="A scene whose camera goes where you clicked" onClick={() => void window.rout.motion.follow(film.id, item.file).catch(complainInMotion)}>
          {item.followed ? 'In the film' : 'Follow the clicks'}
        </button>
      </div>
    </div>
  );
}
