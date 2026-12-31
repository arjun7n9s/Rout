// Everything Rout knows how to do, to look through: hover and it plays. Hand one to the director, or put it into the film.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FilmState, Technique } from '@shared/motion';
import { Ic } from '../../icons';
import { clock } from '../../motion/clock';
import { complainInMotion, useMotion } from '../../motion/store';

const address = (what: 'technique' | 'poster', id: string): string => `rout-film://craft/__rout/${what}?id=${encodeURIComponent(id)}`;

function Playing({ id }: { id: string }) {
  const [here, setHere] = useState(false);
  return <iframe className={here ? 'here' : ''} src={address('technique', id)} sandbox="allow-scripts allow-same-origin" tabIndex={-1} title="" onLoad={() => setHere(true)} />;
}

/** A still of it that starts to move under the mouse, or by itself. What was learned from a film has only words. */
export function Face({ one, plays = false }: { one: Pick<Technique, 'id' | 'moves' | 'own' | 'title'>; plays?: boolean }) {
  const [over, setOver] = useState(false);
  const waiting = useRef(0);
  useEffect(() => () => window.clearTimeout(waiting.current), []);
  return (
    <span
      className={`m-move-face ${one.moves ? '' : 'words'}`}
      onMouseEnter={() => (waiting.current = window.setTimeout(() => setOver(true), 140))}
      onMouseLeave={() => {
        window.clearTimeout(waiting.current);
        setOver(false);
      }}
    >
      {one.moves ? <img src={address('poster', one.id)} alt="" loading="lazy" draggable={false} onError={(event) => (event.currentTarget.style.visibility = 'hidden')} /> : <i>{one.title}</i>}
      {one.moves && (over || plays) ? <Playing id={one.id} /> : null}
      {one.own ? <em>learned</em> : null}
    </span>
  );
}

function Tile({ one, onOpen }: { one: Technique; onOpen: () => void }) {
  return (
    <button className={`m-move ${one.moves ? '' : 'written'}`} onClick={onOpen}>
      {one.moves ? <Face one={one} /> : null}
      <b>{one.title}</b>
      {one.moves ? null : <small>{one.feels || one.use}</small>}
    </button>
  );
}

function Detail({ film, one, all, onOpen, onBack, onGone }: { film: FilmState; one: Technique; all: Technique[]; onOpen: (id: string) => void; onBack: () => void; onGone: () => void }) {
  const friends = one.with.map((id) => all.find((other) => other.id === id)).filter((other): other is Technique => Boolean(other));
  const hand = () => {
    const motion = useMotion.getState();
    const draft = motion.draft.trim();
    motion.setDraft(`${draft ? `${draft} ` : ''}${one.group === 'style' ? `Cut this film in the style “${one.title}” (${one.id}). ` : `Use “${one.title}” (${one.id}) ${one.moves ? 'here' : 'for this film'}: `}`);
    motion.setSide('chat');
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.m-chat textarea')?.focus());
  };
  const place = () => void window.rout.motion.placeTechnique(film.id, one.id, Math.round(clock.time * 100) / 100).catch(complainInMotion);
  const { pace = '', type = '', colours = '', pictures = '', order = '' } = one.style ?? {};
  const rows: Array<[string, string]> = [['For', one.use], ['Not', one.not], ['How', one.how], ['Pace', pace], ['Type', type], ['Colour', colours], ['Pictures', pictures], ['Order', order], ['Sound', one.sound]];
  return (
    <div className="m-move-one">
      <button className="m-link" onClick={onBack}>
        <Ic name="back" size={14} /> All moves
      </button>
      {one.moves ? (
        <div className="m-move-stage">
          <Playing key={one.id} id={one.id} />
        </div>
      ) : null}
      <h3>{one.title}</h3>
      {one.feels ? <p className="m-move-feels">{one.feels}</p> : null}
      <div className="m-move-do">
        <button className="btn small primary" onClick={hand}>
          <Ic name={one.group === 'style' ? 'film' : 'chat'} size={14} /> {one.group === 'style' ? 'Cut the film like this' : 'Tell the director'}
        </button>
        {one.moves && one.group !== 'style' ? (
          <button className="btn small" title="At the playhead, with example pictures you can change" onClick={place}>
            <Ic name="plus" size={14} /> Put it in the film
          </button>
        ) : null}
        {one.own ? (
          <button className="tool-btn" title="Forget it" onClick={() => void window.rout.motion.unlearn(one.id).then(onGone).catch(complainInMotion)}>
            <Ic name="trash" size={15} />
          </button>
        ) : null}
      </div>
      <dl>
        {rows
          .filter(([, words]) => words)
          .map(([name, words]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{words}</dd>
            </div>
          ))}
      </dl>
      {friends.length ? (
        <div className="m-move-friends">
          {friends.map((other) => (
            <button key={other.id} onClick={() => onOpen(other.id)}>
              {other.title}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function Moves({ film }: { film: FilmState }) {
  const [known, setKnown] = useState<{ groups: Record<string, string>; list: Technique[] } | null>(null);
  const [asked, setAsked] = useState('');
  const [found, setFound] = useState<string[] | null>(null);
  const [group, setGroup] = useState('all');
  const [open, setOpen] = useState<string | null>(null);
  const load = () => void window.rout.motion.techniques().then(setKnown).catch(complainInMotion);
  useEffect(load, []);
  useEffect(() => {
    const words = asked.trim();
    if (!words) {
      setFound(null);
      return;
    }
    let still = true;
    const timer = window.setTimeout(() => void window.rout.motion.fitting(words).then((ids) => still && setFound(ids)).catch(complainInMotion), 160);
    return () => {
      still = false;
      window.clearTimeout(timer);
    };
  }, [asked]);

  const shown = useMemo(() => {
    const list = known?.list ?? [];
    const chosen = found ? found.map((id) => list.find((one) => one.id === id)).filter((one): one is Technique => Boolean(one)) : list;
    return chosen.filter((one) => group === 'all' || (group === 'own' && one.own) || (group === 'rules' ? !one.moves : one.group === group));
  }, [known, found, group]);
  const one = open ? known?.list.find((other) => other.id === open) : null;
  if (!known) {
    return <div className="m-moves" />;
  }
  if (one) {
    return (
      <div className="m-moves">
        <Detail
          film={film}
          one={one}
          all={known.list}
          onOpen={setOpen}
          onBack={() => setOpen(null)}
          onGone={() => {
            setOpen(null);
            load();
          }}
        />
      </div>
    );
  }
  const tiles = (list: Technique[]) => (
    <div className="m-move-grid">
      {list.map((other) => (
        <Tile key={other.id} one={other} onOpen={() => setOpen(other.id)} />
      ))}
    </div>
  );
  const families = Object.entries(known.groups);
  const [moving, written] = [shown.filter((other) => other.moves), shown.filter((other) => !other.moves)];
  return (
    <div className="m-moves">
      <label className="m-find">
        <Ic name="search" size={15} />
        <input value={asked} placeholder="What should they see, or feel?" onChange={(event) => setAsked(event.target.value)} spellCheck={false} />
        {asked ? (
          <button type="button" title="Everything" onClick={() => setAsked('')}>
            <Ic name="close" size={12} />
          </button>
        ) : null}
      </label>
      <div className="m-chips">
        {[
          ['all', 'All'],
          ...(known.list.some((other) => other.own) ? [['own', 'Learned']] : []),
          ...families.filter(([id]) => known.list.some((other) => other.moves && other.group === id)),
          ['rules', 'Rules of the craft'],
        ].map(([id, name]) => (
          <button key={id} className={group === id ? 'on' : ''} onClick={() => setGroup(id)}>
            {name}
          </button>
        ))}
      </div>
      {found ? (
        <>
          {moving.length ? tiles(moving) : null}
          {written.length ? tiles(written) : null}
        </>
      ) : (
        families
          .map(([id, name]) => ({ id, name, list: shown.filter((other) => other.group === id && (other.moves || other.own || group !== 'all')) }))
          .filter(({ list }) => list.length)
          .map(({ id, name, list }) => (
            <section key={id}>
              <h4>{name}</h4>
              {tiles(list)}
            </section>
          ))
      )}
      {shown.length ? null : (
        <div className="m-hello">
          <b>Nothing like that yet</b>
          <p>Say it another way, or show the director a video that does it. It can learn it.</p>
        </div>
      )}
    </div>
  );
}
