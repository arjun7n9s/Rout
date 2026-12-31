// One clip, close up: where its camera goes, its light and colours, how fast it runs, and how it comes in. What is
// dragged shows in the picture at once, and letting go keeps it.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { Filmed, FilmClip, FilmState, Paced } from '@shared/motion';
import { EASES, filterOf, gradeOf, inside, JOINS, LOOKS, speedAt, type CameraMove, type Framing, type JoinKind, type Look, type Side } from '@shared/shot';
import { Ic, type IconName } from '../../icons';
import { clock } from '../../motion/clock';
import { Stage } from '../../motion/stage';
import { complainInMotion, filmFile, useMotion, type ShotPart } from '../../motion/store';
import { Picker } from './Prompt';

const PARTS: Array<{ id: ShotPart; name: string }> = [
  { id: 'moment', name: 'Moment' },
  { id: 'camera', name: 'Camera' },
  { id: 'look', name: 'Look' },
  { id: 'speed', name: 'Speed' },
  { id: 'join', name: 'Join' },
];

export const hasPicture = (clip: FilmClip): boolean => clip.kind !== 'audio' && clip.kind !== 'graphic' && Boolean(clip.src);

/** The clip one lane's length before this one, if the two touch. */
export const beforeIt = (clips: FilmClip[], clip: FilmClip): FilmClip | null =>
  clips
    .filter((one) => one.id !== clip.id && one.lane === clip.lane && hasPicture(one) && one.start < clip.start - 0.001 && one.start + one.duration > clip.start - 0.05)
    .sort((a, b) => b.start - a.start)[0] ?? null;

const pictures = new Map<string, Promise<string[]>>();
/** The clip as it was filmed, at shares of its time. */
function useAsFilmed(film: FilmState, clip: FilmClip | null, shares: number[]): string[] {
  const [list, setList] = useState<string[]>([]);
  const key = clip ? `${film.id}|${clip.src}|${clip.from}|${clip.duration}|${clip.rate}|${shares.join()}` : '';
  useEffect(() => {
    if (!clip) {
      return;
    }
    let over = false;
    const asked = pictures.get(key) ?? window.rout.motion.asFilmed(film.id, clip.id, shares);
    pictures.set(key, asked);
    asked.then((found) => !over && setList(found)).catch(() => pictures.delete(key));
    return () => {
      over = true;
    };
  }, [key]);
  return list;
}

const raws = new Map<string, Promise<Array<{ src: string; name: string; picture: string }>>>();
const minutes = (time: number): string => `${Math.floor(time / 60)}:${(time % 60).toFixed(1).padStart(4, '0')}`;

/** Which seconds of the footage are seen. The cut stays, and so do the camera and the look. */
function Moment({ film, clip }: { film: FilmState; clip: FilmClip }) {
  const { remoment } = useMotion.getState();
  const busy = useMotion((s) => s.remaking.includes(clip.id));
  const [is, setIs] = useState<Filmed | null>(null);
  const [from, setFrom] = useState(0);
  const [others, setOthers] = useState<Array<{ src: string; name: string; picture: string }>>([]);
  const strip = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLVideoElement>(null);
  const footage = clip.kind === 'video';
  const show = (src?: string): Promise<Filmed> =>
    window.rout.motion.filmedOf(film.id, clip.id, src).then((found) => {
      setIs(found);
      setFrom(found.from);
      return found;
    });
  useEffect(() => {
    if (footage) {
      show().catch(() => setIs(null));
    }
  }, [film.id, clip.id, clip.src, clip.from, clip.duration]);
  const count = film.assets.filter(({ kind, path }) => kind === 'video' && !path.startsWith('assets/cut/')).length;
  useEffect(() => {
    if (!footage) {
      return;
    }
    const key = `${film.id}|${count}`;
    const asked = raws.get(key) ?? window.rout.motion.rawsOf(film.id);
    raws.set(key, asked);
    asked.then(setOthers).catch(() => raws.delete(key));
  }, [film.id, count, footage]);
  // The picture follows the window. A video element only goes to the next place once it has been at the last one.
  useEffect(() => {
    const video = screen.current;
    if (video && Math.abs(video.currentTime - from) > 0.02) {
      video.currentTime = from;
    }
  }, [from, is?.src]);

  if (!footage) {
    return <p className="m-hint">Footage has other moments to choose from. This is {clip.kind === 'image' ? 'a picture' : 'a scene'}.</p>;
  }
  if (!is) {
    return <div className="m-try loading" style={{ aspectRatio: `${film.timeline?.width ?? 16} / ${film.timeline?.height ?? 9}` }}><span className="m-spin" /></div>;
  }
  const last = Math.max(0, is.whole - is.used);
  const put = (at: number) => {
    const to = Math.min(last, Math.max(0, at));
    setFrom(to);
    void remoment(clip.id, { src: is.src, from: to });
  };
  const grab = (event: ReactPointerEvent) => {
    event.preventDefault();
    const area = strip.current?.getBoundingClientRect();
    if (!area) {
      return;
    }
    const second = (x: number): number => ((x - area.left) / area.width) * is.whole;
    const inWindow = second(event.clientX) >= from && second(event.clientX) <= from + is.used;
    // Taken where it's held, or its middle comes to the pointer.
    const held = inWindow ? second(event.clientX) - from : is.used / 2;
    let now = Math.min(last, Math.max(0, second(event.clientX) - held));
    setFrom(now);
    const drag = (moved: PointerEvent) => {
      now = Math.min(last, Math.max(0, second(moved.clientX) - held));
      setFrom(now);
    };
    const drop = () => {
      window.removeEventListener('pointermove', drag);
      window.removeEventListener('pointerup', drop);
      if (Math.abs(now - is.from) > 0.02) {
        void remoment(clip.id, { src: is.src, from: now });
      }
    };
    window.addEventListener('pointermove', drag);
    window.addEventListener('pointerup', drop);
  };
  return (
    <>
      <div className="m-try" style={{ aspectRatio: `${film.timeline?.width ?? 16} / ${film.timeline?.height ?? 9}` }}>
        <video ref={screen} key={is.src} src={filmFile(film, is.src)} muted preload="auto" onLoadedMetadata={(event) => (event.currentTarget.currentTime = from)} />
        <span className="m-when">{busy ? <span className="m-spin" /> : null}{minutes(from)}</span>
      </div>
      <div className="m-raw" ref={strip} onPointerDown={grab} title="Drag the window to what should be seen">
        {is.pictures.map((picture) => (
          <img key={picture} src={picture} alt="" draggable={false} />
        ))}
        <i style={{ left: `${(from / is.whole) * 100}%`, width: `${(is.used / is.whole) * 100}%` }} />
      </div>
      {is.best.length ? (
        <div className="m-shot-line">
          <span className="m-dim">Where something happens</span>
          <div className="m-ways">
            {[...is.best].sort((a, b) => a - b).map((at) => (
              <button key={at} className={Math.abs(at - from) < 0.06 ? 'on' : ''} onClick={() => put(at)}>
                {minutes(at)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {others.length > 1 ? (
        <>
          <span className="m-dim">Or another clip in its place</span>
          <div className="m-raws">
            {others.map((one) => (
              <button key={one.src} className={one.src === is.src ? 'on' : ''} title={one.name} disabled={busy} onClick={() => one.src !== is.src && void show(one.src).then((found) => remoment(clip.id, { src: found.src, from: found.from }))}>
                <img src={one.picture} alt="" draggable={false} />
                <span>{one.name}</span>
              </button>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}

const STILL: CameraMove = { from: [50, 50, 1], to: [50, 50, 1] };
const box = ([x, y, zoom]: Framing): CSSProperties => ({ left: `${x - 50 / zoom}%`, top: `${y - 50 / zoom}%`, width: `${100 / zoom}%`, height: `${100 / zoom}%` });

/** Two frames on the picture: what the camera sees when the clip begins, and when it ends. */
function Camera({ film, clip }: { film: FilmState; clip: FilmClip }) {
  const { edit } = useMotion.getState();
  const kept = clip.shot?.move;
  const [move, setMove] = useState<CameraMove>(kept ?? STILL);
  const [end, setEnd] = useState<'from' | 'to'>('to');
  const [subject, setSubject] = useState<[number, number] | null>(null);
  const [first, last] = useAsFilmed(film, clip, [0.02, 0.98]);
  const stage = useRef<HTMLDivElement>(null);
  const { width, height } = film.timeline ?? { width: 16, height: 9 };
  useEffect(() => setMove(kept ?? STILL), [clip.id, JSON.stringify(kept)]);
  useEffect(() => {
    let over = false;
    setSubject(null);
    window.rout.motion.subjectOf(film.id, clip.id).then((found) => !over && setSubject(found)).catch(() => undefined);
    return () => {
      over = true;
    };
  }, [film.id, clip.id, clip.src]);

  const begins = clip.start + (move.at ?? 0);
  const ends = Math.min(clip.start + clip.duration, begins + (move.for ?? clip.duration - (move.at ?? 0)));
  const keep = (next: CameraMove) => {
    const plain = next.from[2] === 1 && next.to[2] === 1;
    setMove(plain ? STILL : next);
    void edit([{ op: 'shot', id: clip.id, move: plain ? null : next }], `moved the camera in ${clip.name}`);
  };
  const look = (which: 'from' | 'to') => {
    setEnd(which);
    clock.seek(which === 'from' ? begins : ends - 0.05);
  };

  const grab = (event: ReactPointerEvent, which: 'from' | 'to', corner: boolean) => {
    event.preventDefault();
    event.stopPropagation();
    look(which);
    const area = stage.current?.getBoundingClientRect();
    if (!area) {
      return;
    }
    const [x0, y0, zoom] = move[which];
    const [startX, startY] = [event.clientX, event.clientY];
    let now = move;
    const drag = (moved: PointerEvent) => {
      const [dx, dy] = [((moved.clientX - startX) / area.width) * 100, ((moved.clientY - startY) / area.height) * 100];
      const [px, py] = [((moved.clientX - area.left) / area.width) * 100, ((moved.clientY - area.top) / area.height) * 100];
      const next: Framing = corner ? inside([x0, y0, 50 / Math.max(6, Math.min(50, Math.max(Math.abs(px - x0), Math.abs(py - y0))))]) : inside([x0 + dx, y0 + dy, zoom]);
      now = { ...now, [which]: next };
      setMove(now);
      Stage.now?.try(clip.id, { move: now });
    };
    const drop = () => {
      window.removeEventListener('pointermove', drag);
      window.removeEventListener('pointerup', drop);
      if (now !== move) {
        keep(now);
      }
    };
    window.addEventListener('pointermove', drag);
    window.addEventListener('pointerup', drop);
  };

  const [sx, sy] = subject ?? [50, 46];
  const here = Math.round(Math.min(clip.duration - 0.1, Math.max(0, clock.time - clip.start)) * 100) / 100;
  const ways: Array<{ name: string; move: () => CameraMove }> = [
    { name: 'Still', move: () => STILL },
    { name: 'Push in', move: () => ({ from: [50, 50, 1], to: inside([sx, sy, 1.25]) }) },
    { name: 'Pull out', move: () => ({ from: inside([sx, sy, 1.3]), to: [50, 50, 1] }) },
    { name: 'Pan left', move: () => ({ from: [58, sy, 1.18], to: [42, sy, 1.18] }) },
    { name: 'Pan right', move: () => ({ from: [42, sy, 1.18], to: [58, sy, 1.18] }) },
    { name: 'Rise', move: () => ({ from: [sx, 58, 1.18], to: [sx, 42, 1.18] }) },
    { name: 'Punch in here', move: () => ({ from: [50, 50, 1], to: inside([sx, sy, 1.4]), ease: 'power3.out', at: here, for: 0.16 }) },
    { name: 'Closer', move: () => ({ from: inside([sx, sy, 1.5]), to: inside([sx, sy, 1.5]) }) },
  ];
  const takes = move.for === undefined ? 'all' : String(move.for);
  const picture = end === 'from' ? first : (last ?? first);
  const on = move.from[2] > 1 || move.to[2] > 1;
  return (
    <>
      <div className="m-cam" ref={stage} style={{ aspectRatio: `${width} / ${height}` }}>
        {picture ? <img src={picture} alt="" draggable={false} /> : null}
        {(['from', 'to'] as const).map((which) => (
          <div key={which} className={`m-cam-frame ${which} ${end === which ? 'on' : ''}`} style={box(move[which])} onPointerDown={(event) => grab(event, which, false)}>
            <span>{which === 'from' ? 'Start' : 'End'}</span>
            <i className="nw" onPointerDown={(event) => grab(event, which, true)} />
            <i className="ne" onPointerDown={(event) => grab(event, which, true)} />
            <i className="sw" onPointerDown={(event) => grab(event, which, true)} />
            <i className="se" onPointerDown={(event) => grab(event, which, true)} />
          </div>
        ))}
      </div>
      <div className="m-shot-line">
        <div className="m-seg">
          <button className={end === 'from' ? 'on' : ''} onClick={() => look('from')}>
            Start {move.from[2].toFixed(2)}×
          </button>
          <button className={end === 'to' ? 'on' : ''} onClick={() => look('to')}>
            End {move.to[2].toFixed(2)}×
          </button>
        </div>
        <button className="tool-btn" title="Turn it round" disabled={!on} onClick={() => keep({ ...move, from: move.to, to: move.from })}>
          <Ic name="swap" size={15} />
        </button>
        <button className="tool-btn" title="Play it" onClick={() => Stage.now?.glance(clip.start, clip.start + clip.duration)}>
          <Ic name="play" size={15} />
        </button>
      </div>
      <div className="m-ways">
        {ways.map((one) => (
          <button
            key={one.name}
            onClick={() => {
              const next = one.move();
              keep(next);
              Stage.now?.glance(clip.start + Math.max(0, (next.at ?? 0) - 0.6), Math.min(clip.start + clip.duration, clip.start + (next.at !== undefined ? next.at + 1.4 : clip.duration)));
            }}
          >
            {one.name}
          </button>
        ))}
      </div>
      <div className="m-shot-line">
        <Picker title="How it gets going and settles" value={move.ease ?? 'sine.inOut'} choices={Object.entries(EASES).map(([value, name]) => ({ value, name }))} onPick={(ease) => keep({ ...move, ease: ease as CameraMove['ease'] })} />
        <Picker
          title="How long it takes"
          value={takes}
          choices={[{ value: 'all', name: 'All of the clip' }, ...[...new Set(['0.16', '0.4', '0.8', '1.5', ...(takes === 'all' ? [] : [takes])])].sort((a, b) => Number(a) - Number(b)).map((value) => ({ value, name: `${value} s`, detail: 'From where you are' }))]}
          onPick={(value) => keep(value === 'all' ? { ...move, at: undefined, for: undefined } : { ...move, at: here, for: Number(value) })}
        />
      </div>
    </>
  );
}

function Dial({ name, value, onTry, onKeep }: { name: string; value: number; onTry: (value: number) => void; onKeep: (value: number) => void }) {
  return (
    <label className="m-dial" title="Double-click puts it back" onDoubleClick={() => onKeep(0)}>
      <span>{name}</span>
      <input type="range" min="-100" max="100" value={Math.round(value * 100)} onChange={(event) => onTry(Number(event.target.value) / 100)} onPointerUp={(event) => onKeep(Number(event.currentTarget.value) / 100)} onKeyUp={(event) => onKeep(Number(event.currentTarget.value) / 100)} />
      <em>{value ? `${value > 0 ? '+' : '−'}${Math.abs(Math.round(value * 100))}` : '0'}</em>
    </label>
  );
}

function Colours({ film, clip }: { film: FilmState; clip: FilmClip }) {
  const { edit } = useMotion.getState();
  const kept = clip.shot?.look;
  const [look, setLook] = useState<Look>(kept ?? {});
  const [measuring, setMeasuring] = useState(false);
  const [still] = useAsFilmed(film, clip, [0.5]);
  useEffect(() => setLook(kept ?? {}), [clip.id, JSON.stringify(kept)]);
  const tried = (next: Look) => {
    setLook(next);
    Stage.now?.try(clip.id, { grade: gradeOf(next) });
  };
  const keep = (next: Look) => {
    tried(next);
    if (JSON.stringify(gradeOf(next)) !== JSON.stringify(clip.shot?.grade ?? null)) {
      void edit([{ op: 'shot', id: clip.id, look: gradeOf(next) ? next : null }], `changed the look of ${clip.name}`);
    }
  };
  const right = async () => {
    if (look.right) {
      keep({ ...look, right: undefined });
      return;
    }
    setMeasuring(true);
    try {
      keep({ ...look, right: await window.rout.motion.rightOf(film.id, clip.id) });
    } catch (error) {
      complainInMotion(error);
    } finally {
      setMeasuring(false);
    }
  };
  const others = (film.timeline?.clips ?? []).filter((one) => one.id !== clip.id && (one.kind === 'video' || one.kind === 'image'));
  const tiles = useMemo(() => [undefined, ...Object.keys(LOOKS)].map((name) => ({ name, grade: gradeOf({ ...look, name, much: 1 }) })), [JSON.stringify({ ...look, name: '', much: 1 })]);
  return (
    <>
      <div className="m-looks">
        {tiles.map(({ name, grade }) => (
          <button key={name ?? 'none'} className={look.name === name ? 'on' : ''} title={name ? LOOKS[name].about : 'The way it was filmed'} onClick={() => keep({ ...look, name, much: name ? (look.name ? look.much : 0.8) : undefined })}>
            <svg width="0" height="0">
              <filter id={`m-look-${name ?? 'none'}`} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB" dangerouslySetInnerHTML={{ __html: grade ? filterOf(grade) : '<feOffset/>' }} />
            </svg>
            {still ? <img src={still} alt="" style={{ filter: `url(#m-look-${name ?? 'none'})` }} draggable={false} /> : <span className="m-blank" />}
            <span>{name ? LOOKS[name].name : 'As it is'}</span>
          </button>
        ))}
      </div>
      {look.name ? (
        <label className="m-dial">
          <span>How much</span>
          <input type="range" min="0" max="100" value={Math.round((look.much ?? 1) * 100)} onChange={(event) => tried({ ...look, much: Number(event.target.value) / 100 })} onPointerUp={(event) => keep({ ...look, much: Number(event.currentTarget.value) / 100 })} onKeyUp={(event) => keep({ ...look, much: Number(event.currentTarget.value) / 100 })} />
          <em>{Math.round((look.much ?? 1) * 100)}%</em>
        </label>
      ) : null}
      {(['light', 'contrast', 'colour', 'warm'] as const).map((key) => (
        <Dial key={key} name={{ light: 'Light', contrast: 'Contrast', colour: 'Colour', warm: 'Warmth' }[key]} value={look[key] ?? 0} onTry={(value) => tried({ ...look, [key]: value })} onKeep={(value) => keep({ ...look, [key]: value || undefined })} />
      ))}
      <div className="m-shot-line">
        {clip.kind === 'video' || clip.kind === 'image' ? (
          <button className={`btn small ${look.right ? 'on' : ''}`} title="Measures it: blacks, whites, and a colour cast" disabled={measuring} onClick={() => void right()}>
            <Ic name={look.right ? 'check' : 'wand'} size={13} /> Set right
          </button>
        ) : null}
        {others.length ? (
          <button className="btn small" title="Gives every clip and photo this look. What was measured stays each one's own" onClick={() => void edit(others.map((one) => ({ op: 'shot' as const, id: one.id, look: gradeOf(look) ? { ...look, right: one.shot?.look?.right } : null })), `gave ${others.length + 1} clips the same look`)}>
            <Ic name="copy" size={13} /> Same for all {others.length + 1}
          </button>
        ) : null}
      </div>
    </>
  );
}

const RAMPS: Array<{ name: string; points: Array<[number, number]> }> = [
  { name: '¼×', points: [[0, 0.25], [1, 0.25]] },
  { name: '½×', points: [[0, 0.5], [1, 0.5]] },
  { name: '1×', points: [[0, 1], [1, 1]] },
  { name: '2×', points: [[0, 2], [1, 2]] },
  { name: '4×', points: [[0, 4], [1, 4]] },
  { name: 'Into slow', points: [[0, 1], [0.35, 1], [0.5, 0.3], [1, 0.3]] },
  { name: 'Out of slow', points: [[0, 0.3], [0.45, 0.3], [0.62, 1.6], [1, 1.6]] },
  { name: 'Rush, then hit', points: [[0, 1], [0.2, 1], [0.34, 5], [0.5, 5], [0.58, 0.25], [1, 0.25]] },
  { name: 'Breath', points: [[0, 1.4], [0.28, 1.4], [0.5, 0.35], [0.72, 1.4], [1, 1.4]] },
];
const TOP = 3;
const levelOf = (speed: number): number => 0.5 - Math.log2(speed) / (2 * TOP);
const speedFor = (level: number): number => Math.min(8, Math.max(0.125, 2 ** ((0.5 - level) * 2 * TOP)));
const said = (speed: number): string => `${speed < 1 ? Math.round(speed * 100) / 100 : Math.round(speed * 10) / 10}×`;

/** The speed over the clip's time, as a line one can bend. */
function Speed({ film, clip }: { film: FilmState; clip: FilmClip }) {
  const { respeed } = useMotion.getState();
  const busy = useMotion((s) => s.remaking.includes(clip.id));
  const [is, setIs] = useState<Paced | null>(null);
  const [points, setPoints] = useState<Array<[number, number]>>([[0, 1], [1, 1]]);
  const [keep, setKeep] = useState(true);
  const [held, setHeld] = useState<number | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const graph = useRef<SVGSVGElement>(null);
  const screen = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let over = false;
    window.rout.motion.speedsOf(film.id, clip.id).then((found) => {
      if (!over) {
        setIs(found);
        setPoints(found.points);
        setKeep(found.keep);
      }
    }).catch(() => undefined);
    return () => {
      over = true;
    };
  }, [film.id, clip.id, clip.src, clip.rate, clip.from, clip.duration]);

  const steps = 72;
  const speeds = useMemo(() => Array.from({ length: steps + 1 }, (_, i) => speedAt(points, i / steps)), [points]);
  const mean = speeds.slice(1).reduce((sum, speed, i) => sum + (speed + speeds[i]) / 2, 0) / steps;
  const seconds = is ? Math.min(keep ? clip.duration : is.used / mean, is.whole / mean) : clip.duration;
  const takes = seconds * mean;
  const line = speeds.map((speed, i) => `${i ? 'L' : 'M'}${((i / steps) * 100).toFixed(2)} ${(levelOf(speed) * 100).toFixed(2)}`).join('');
  const same = is ? JSON.stringify(points) === JSON.stringify(is.points) && keep === is.keep : true;

  const spot = (event: { clientX: number; clientY: number }): [number, number] => {
    const area = graph.current?.getBoundingClientRect() ?? new DOMRect(0, 0, 1, 1);
    const speed = speedFor(Math.min(1, Math.max(0, (event.clientY - area.top) / area.height)));
    // It likes to rest where nothing is sped up or slowed down, and at the round ones.
    const round = [0.25, 0.5, 1, 2, 4].find((one) => Math.abs(Math.log2(speed / one)) < 0.09) ?? Math.round(speed * 100) / 100;
    return [Math.min(1, Math.max(0, (event.clientX - area.left) / area.width)), round];
  };
  const grab = (event: ReactPointerEvent, i: number) => {
    event.preventDefault();
    event.stopPropagation();
    setHeld(i);
    const drag = (moved: PointerEvent) => {
      const [share, speed] = spot(moved);
      setPoints((list) => list.map((one, n): [number, number] => (n !== i ? one : [i === 0 ? 0 : i === list.length - 1 ? 1 : Math.min(list[i + 1][0] - 0.02, Math.max(list[i - 1][0] + 0.02, share)), speed])));
    };
    const drop = () => {
      setHeld(null);
      window.removeEventListener('pointermove', drag);
      window.removeEventListener('pointerup', drop);
    };
    window.addEventListener('pointermove', drag);
    window.addEventListener('pointerup', drop);
  };

  // What it will feel like, from the file as it was filmed: a video element that is told its speed over and over.
  const trying = useRef(0);
  const stop = () => {
    cancelAnimationFrame(trying.current);
    trying.current = 0;
    screen.current?.pause();
    setShown(null);
  };
  useEffect(() => stop, [clip.id]);
  const play = async () => {
    const video = screen.current;
    if (!video || !is) {
      return;
    }
    stop();
    const from = Math.max(0, Math.min(is.from, is.whole - takes));
    const where = (share: number): number => {
      const whole = share * steps;
      const full = Math.floor(whole);
      let gone = 0;
      for (let i = 1; i <= full; i++) {
        gone += (speeds[i] + speeds[i - 1]) / 2 / steps;
      }
      return from + (gone + ((whole - full) / steps) * speeds[Math.min(steps, full)]) * seconds;
    };
    video.currentTime = from;
    await video.play().catch(() => undefined);
    const began = performance.now();
    const tick = () => {
      const share = (performance.now() - began) / 1000 / seconds;
      if (share >= 1) {
        stop();
        return;
      }
      const [wanted, speed] = [where(share), speedAt(points, share)];
      // Ahead or behind, it catches up without a jump, as long as it isn't far.
      const off = wanted - video.currentTime;
      if (Math.abs(off) > 0.5) {
        video.currentTime = wanted;
      }
      video.playbackRate = Math.min(12, Math.max(0.07, speed + off * 1.5));
      setShown(share);
      trying.current = requestAnimationFrame(tick);
    };
    trying.current = requestAnimationFrame(tick);
  };

  if (clip.kind !== 'video') {
    return <p className="m-hint">Only footage runs at other speeds. A scene says itself how fast it is.</p>;
  }
  return (
    <>
      <div className="m-try" style={{ aspectRatio: `${film.timeline?.width ?? 16} / ${film.timeline?.height ?? 9}` }}>
        {is ? <video ref={screen} src={`${filmFile(film, is.src)}#t=${is.from.toFixed(2)}`} muted preload="auto" /> : null}
        <button className={trying.current ? 'going' : ''} title="Feel it, before it's made" onClick={() => (trying.current ? stop() : void play())}>
          <Ic name={shown !== null ? 'pause' : 'play'} size={18} />
        </button>
      </div>
      <svg className="m-speed" ref={graph} viewBox="0 0 100 100" preserveAspectRatio="none" onDoubleClick={(event) => {
        const [share, speed] = spot(event);
        setPoints((list) => [...list, [share, speed] as [number, number]].sort((a, b) => a[0] - b[0]));
      }}>
        {[0.25, 0.5, 1, 2, 4].map((speed) => (
          <line key={speed} className={speed === 1 ? 'one' : ''} x1="0" x2="100" y1={levelOf(speed) * 100} y2={levelOf(speed) * 100} />
        ))}
        <path className="fill" d={`${line}L100 50L0 50Z`} />
        <path d={line} />
        {shown !== null ? <line className="now" x1={shown * 100} x2={shown * 100} y1="0" y2="100" /> : null}
      </svg>
      <div className="m-speed-points">
        {[4, 2, 1, 0.5, 0.25].map((speed) => (
          <em key={speed} style={{ top: `${levelOf(speed) * 100}%` }}>{said(speed)}</em>
        ))}
        {points.map(([share, speed], i) => (
          <i
            key={i}
            className={held === i ? 'on' : ''}
            style={{ left: `${share * 100}%`, top: `${levelOf(speed) * 100}%` }}
            title="Drag it. Double-click takes it away"
            onPointerDown={(event) => grab(event, i)}
            onDoubleClick={(event) => {
              event.stopPropagation();
              if (i && i < points.length - 1) {
                setPoints(points.filter((_, n) => n !== i));
              }
            }}
          >
            {held === i ? <b>{said(speed)}</b> : null}
          </i>
        ))}
      </div>
      <div className="m-ways">
        {RAMPS.map((ramp) => (
          <button key={ramp.name} className={JSON.stringify(ramp.points) === JSON.stringify(points) ? 'on' : ''} onClick={() => setPoints(ramp.points)}>
            {ramp.name}
          </button>
        ))}
      </div>
      <div className="m-shot-line">
        <div className="m-seg">
          <button className={keep ? 'on' : ''} title="It stays as long as it is, and every cut where it is" onClick={() => setKeep(true)}>
            The cuts stay
          </button>
          <button className={keep ? '' : 'on'} title="The same stretch, in more or less time. What comes after goes along" onClick={() => setKeep(false)}>
            Its length changes
          </button>
        </div>
      </div>
      <p className="m-hint">
        {is ? `${seconds.toFixed(1)} s on the timeline, out of ${takes.toFixed(1)} of the ${is.whole.toFixed(1)} s that were filmed.${keep && clip.duration * mean > is.whole + 0.05 ? ' There is no more of it, so it gets shorter.' : ''}` : ' '}
      </p>
      {busy ? (
        <button className="btn small m-write" onClick={() => void window.rout.motion.stopRespeed(film.id, clip.id)}>
          <span className="m-spin" /> Making it. Stop
        </button>
      ) : (
        <button className="btn primary m-write" disabled={same} onClick={() => void respeed(clip.id, { points, keep })}>
          {same ? 'This is how it runs' : speeds.some((speed) => speed < 0.9) ? 'Make it, with the frames in between' : 'Make it'}
        </button>
      )}
    </>
  );
}

const SIDES: Array<{ id: Side; icon: IconName; name: string }> = [
  { id: 'left', icon: 'back', name: 'To the left' },
  { id: 'right', icon: 'forward', name: 'To the right' },
  { id: 'up', icon: 'arrowUp', name: 'Up' },
  { id: 'down', icon: 'chevronDown', name: 'Down' },
];

/** How it comes in over the clip before. */
function Joining({ film, clip }: { film: FilmState; clip: FilmClip }) {
  const { edit } = useMotion.getState();
  const before = beforeIt(film.timeline?.clips ?? [], clip);
  const [out] = useAsFilmed(film, before, [0.98]);
  const [into] = useAsFilmed(film, clip, [0.03]);
  const now = before ? clip.shot?.join : undefined;
  const over = before ? Math.max(0, before.start + before.duration - clip.start) : 0;
  const [long, setLong] = useState(over);
  useEffect(() => setLong(over), [clip.id, over]);
  if (!before) {
    return <p className="m-hint">Nothing ends where this clip begins. Drag it against another one, then it can come in over it.</p>;
  }
  const set = async (how: JoinKind | null, more: { dir?: Side; seconds?: number } = {}) => {
    const cut = clip.start + over / 2;
    if (await edit([{ op: 'join', id: clip.id, how, ...(now?.how === how && now?.dir ? { dir: now.dir } : {}), ...more }], how ? `joined ${before.name} and ${clip.name}: ${JOINS[how].name}` : `made it a plain cut from ${before.name} to ${clip.name}`)) {
      Stage.now?.glance(cut - 0.9, cut + 1);
    }
  };
  const sides = now && 'sides' in JOINS[now.how];
  return (
    <>
      <button className={`m-plain ${now ? '' : 'on'}`} onClick={() => void set(null)}>
        <Ic name="scissors" size={14} />
        Plain cut
        <small>Nine times out of ten this is right</small>
      </button>
      <div className="m-joins">
        {(Object.keys(JOINS) as JoinKind[]).map((how) => (
          <button key={how} className={now?.how === how ? 'on' : ''} title={JOINS[how].about} onClick={() => void set(how, now ? {} : { seconds: JOINS[how].seconds })}>
            <span className={`m-join-demo ${how}`}>
              <i style={{ backgroundImage: `url("${out ?? ''}")` }} />
              <i style={{ backgroundImage: `url("${into ?? ''}")` }} />
              <b />
            </span>
            <span>{JOINS[how].name}</span>
          </button>
        ))}
      </div>
      {now ? (
        <>
          <label className="m-dial">
            <span>How long</span>
            <input type="range" min="12" max="200" value={Math.round(long * 100)} onChange={(event) => setLong(Number(event.target.value) / 100)} onPointerUp={() => Math.abs(long - over) > 0.01 && void set(now.how, { seconds: long })} onKeyUp={() => Math.abs(long - over) > 0.01 && void set(now.how, { seconds: long })} />
            <em>{long.toFixed(2)} s</em>
          </label>
          {sides ? (
            <div className="m-shot-line">
              <span className="m-dim">Which way</span>
              <div className="m-seg">
                {SIDES.map((side) => (
                  <button key={side.id} title={side.name} className={(now.dir ?? 'left') === side.id ? 'on' : ''} onClick={() => void set(now.how, { dir: side.id })}>
                    <Ic name={side.icon} size={13} />
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : null}
      <p className="m-hint">Both clips go on a little beyond the cut for this, so nothing else moves. Whoever has nothing left there lets the other give more.</p>
    </>
  );
}

export function Shot({ film }: { film: FilmState }) {
  const selected = useMotion((s) => s.selected);
  const part = useMotion((s) => s.shotPart);
  const { shape, setSide } = useMotion.getState();
  const clip = film.timeline?.clips.find((one) => one.id === selected && hasPicture(one)) ?? null;
  if (!clip) {
    return <p className="m-hint alone">Pick a clip on the timeline, and its camera, colours, speed and the way it comes in are here.</p>;
  }
  return (
    <div className="m-shot">
      <div className="m-shot-head">
        <b>{clip.name}</b>
        <button className="tool-btn" title="Close" onClick={() => setSide('chat')}>
          <Ic name="close" size={13} />
        </button>
      </div>
      <div className="m-seg wide">
        {PARTS.map((one) => (
          <button key={one.id} className={part === one.id ? 'on' : ''} onClick={() => shape(clip.id, one.id)}>
            {one.name}
          </button>
        ))}
      </div>
      {part === 'moment' ? <Moment film={film} clip={clip} /> : part === 'camera' ? <Camera film={film} clip={clip} /> : part === 'look' ? <Colours film={film} clip={clip} /> : part === 'speed' ? <Speed film={film} clip={clip} /> : <Joining film={film} clip={clip} />}
    </div>
  );
}
