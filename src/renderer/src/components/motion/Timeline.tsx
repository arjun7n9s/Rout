// What is when: scenes, footage and sound as clips that can be dragged, trimmed, split and mixed by hand. Every change
// goes into the film's own page, so the agent sees it too.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { SOUNDS_LIKE, type FilmClip, type FilmState, type SoundPlan, type TimelineEdit } from '@shared/motion';
import { JOINS } from '@shared/shot';
import { Ic, type IconName } from '../../icons';
import { useStore } from '../../store';
import { clock } from '../../motion/clock';
import type { Still } from '../../motion/stills';
import { complainInMotion, useMotion, type ShotPart } from '../../motion/store';
import { beforeIt, hasPicture } from './Shot';

const HEAD = 34;
const SNAP = 7;
const PER_SECOND = 50;

const waves = new Map<string, Promise<number[]>>();
function waveOf(film: FilmState, src: string): Promise<number[]> {
  const size = film.assets.find((asset) => asset.path === src)?.size ?? 0;
  const key = `${film.id}|${src}|${size}`;
  let wave = waves.get(key);
  if (!wave) {
    wave = fetch(`rout-film://${film.id}/__rout/peaks?src=${encodeURIComponent(src)}`).then((answer) => (answer.ok ? (answer.json() as Promise<number[]>) : [])).catch(() => []);
    waves.set(key, wave);
  }
  return wave;
}

/** What a clip's volume is multiplied by at a moment after its start: the desk's curve and its fades. */
function loudAt({ curve, fadeIn = 0, fadeOut = 0, duration }: FilmClip, time: number): number {
  let value = 1;
  if (curve?.length) {
    const next = curve.findIndex(([at]) => at >= time);
    const [[from, a], [to, b]] = next <= 0 ? [curve[next === 0 ? 0 : curve.length - 1], curve[next === 0 ? 0 : curve.length - 1]] : [curve[next - 1], curve[next]];
    value = to === from ? b : a + ((b - a) * (time - from)) / (to - from);
  }
  return value * Math.min(1, fadeIn ? time / fadeIn : 1, fadeOut ? Math.max(0, duration - time) / fadeOut : 1);
}

function Wave({ film, clip, width, height }: { film: FilmState; clip: FilmClip; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wide = Math.min(4000, Math.max(1, Math.round(width)));
  useEffect(() => {
    let over = false;
    void waveOf(film, clip.src ?? '').then((peaks) => {
      const g = canvas.current?.getContext('2d');
      if (over || !g || !canvas.current) {
        return;
      }
      const ratio = devicePixelRatio || 1;
      canvas.current.width = wide * ratio;
      canvas.current.height = height * ratio;
      g.scale(ratio, ratio);
      g.fillStyle = getComputedStyle(canvas.current).color;
      const middle = height / 2;
      const loud = Math.min(1.4, clip.volume);
      for (let x = 0; x < wide; x += 2) {
        const from = clip.from + (x / wide) * clip.duration * clip.rate;
        const to = clip.from + ((x + 2) / wide) * clip.duration * clip.rate;
        let peak = 0;
        for (let i = Math.floor(from * PER_SECOND); i <= Math.floor(to * PER_SECOND); i++) {
          peak = Math.max(peak, peaks[i] ?? 0);
        }
        const now = loudAt(clip, (x / wide) * clip.duration);
        const tall = Math.max(0.7, Math.min(1, Math.sqrt(peak / 255) * (0.35 + loud * 0.65) * Math.sqrt(now)) * (middle - 3));
        g.fillRect(x, middle - tall, 1.3, tall * 2);
      }
      if (clip.curve?.length) {
        g.beginPath();
        for (let x = 0; x <= wide; x += 1) {
          g.lineTo(x, height - 2 - Math.min(1, loudAt(clip, (x / wide) * clip.duration) / 1.4) * (height - 5));
        }
        g.strokeStyle = '#ffffff';
        g.globalAlpha = 0.75;
        g.lineWidth = 1.2;
        g.stroke();
      }
    });
    return () => {
      over = true;
    };
  }, [film.id, clip.src, clip.from, clip.duration, clip.rate, clip.volume, JSON.stringify([clip.curve, clip.fadeIn, clip.fadeOut]), wide, height]);
  return <canvas className="m-wave" ref={canvas} style={{ width, height }} />;
}

interface Row {
  key: string;
  lane: number;
  sound: boolean;
  tall: number;
  icon: IconName;
  clips: FilmClip[];
}

function rowsOf(clips: FilmClip[]): Row[] {
  const lanes = new Map<string, Row>();
  for (const clip of clips) {
    const sound = clip.kind === 'audio';
    const key = `${sound ? 'a' : 'v'}${clip.lane}`;
    const row = lanes.get(key) ?? { key, lane: clip.lane, sound, tall: 0, icon: 'film' as IconName, clips: [] };
    row.clips.push(clip);
    lanes.set(key, row);
  }
  const rows = [...lanes.values()];
  for (const row of rows) {
    const has = (kind: FilmClip['kind']) => row.clips.some((clip) => clip.kind === kind);
    const plays = (role: SoundPlan['role'], name: RegExp) => row.clips.some((clip) => (clip.mix?.role ? clip.mix.role === role : name.test(clip.id)));
    const voice = plays('voice', /voice|speech|narrat|speaker/i);
    const music = plays('music', /music|song|track|score/i) || row.clips.some((clip) => clip.duration > 12);
    // Effects are many and short: a slim row does.
    row.tall = row.sound ? (voice || music ? 34 : 26) : has('scene') || has('graphic') ? 58 : 44;
    row.icon = row.sound ? (voice ? 'mic' : music ? 'music' : 'wave') : has('scene') || has('graphic') ? 'motion' : has('video') ? 'film' : 'image';
  }
  // Pictures from the top layer down, then sound.
  return [...rows.filter((row) => !row.sound).sort((a, b) => b.lane - a.lane), ...rows.filter((row) => row.sound).sort((a, b) => a.lane - b.lane)];
}

function Ruler({ width, pps, onScrub }: { width: number; pps: number; onScrub: (event: ReactPointerEvent) => void }) {
  const far = useMotion((s) => s.eyes?.far);
  const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((one) => one * pps >= 58) ?? 300;
  const small = step / (step === 0.25 || step === 15 ? 5 : step === 0.1 ? 2 : 4);
  const count = Math.min(1200, Math.ceil(width / pps / small) + 1);
  const label = (time: number) => (time >= 60 ? `${Math.floor(time / 60)}:${String(Math.round(time % 60)).padStart(2, '0')}` : `${Math.round(time * 100) / 100}s`);
  return (
    <div className="m-ruler" onPointerDown={onScrub}>
      {Array.from({ length: count }, (_, i) => {
        const time = i * small;
        const big = Math.abs(time / step - Math.round(time / step)) < 0.001;
        return (
          <i key={i} className={big ? 'big' : ''} style={{ left: time * pps }}>
            {big ? <span>{label(time)}</span> : null}
          </i>
        );
      })}
      {far?.map(({ at, words }) => (
        <button key={at} className="m-far" style={{ left: at * pps }} title={words} onPointerDown={(event) => event.stopPropagation()} onClick={() => clock.seek(at)}>
          <Ic name="eye" size={11} />
        </button>
      ))}
    </div>
  );
}

interface Held {
  id: string;
  mode: 'move' | 'left' | 'right';
  start: number;
  duration: number;
  lane: number;
  version: number;
  going: boolean;
}

/** Pictures side by side as wide as they are; where there are few, the nearest one stands in. */
function Strip({ film, clip, width, tall, stills }: { film: FilmState; clip: FilmClip; width: number; tall: number; stills: Still[] }) {
  const each = tall * Math.min(1.9, Math.max(0.6, (film.timeline?.width ?? 16) / (film.timeline?.height ?? 9)));
  const count = Math.min(60, Math.max(1, Math.round(width / each)));
  return (
    <div className="m-strip">
      {Array.from({ length: count }, (_, i) => {
        const time = clip.start + ((i + 0.5) / count) * clip.duration;
        const near = stills.reduce((best, one) => (Math.abs(one.time - time) < Math.abs(best.time - time) ? one : best));
        return <img key={i} src={near.src} alt="" draggable={false} />;
      })}
    </div>
  );
}

function ClipBar({ film, clip, pps, tall, held, selected, stills, onGrab, onMenu }: { film: FilmState; clip: FilmClip; pps: number; tall: number; held: Held | null; selected: boolean; stills: Still[]; onGrab: (event: ReactPointerEvent, clip: FilmClip, mode: Held['mode']) => void; onMenu: (clip: FilmClip, x: number, y: number) => void }) {
  const start = held?.start ?? clip.start;
  const duration = held?.duration ?? clip.duration;
  const width = Math.max(3, duration * pps);
  const remaking = useMotion((s) => s.remaking.includes(clip.id));
  return (
    <div
      className={`m-clip ${clip.kind} ${selected ? 'on' : ''} ${clip.hidden ? 'off' : ''} ${held?.going ? 'held' : ''} ${remaking ? 'remaking' : ''}`}
      style={{ left: start * pps, width, height: tall - 6 }}
      title={`${clip.name} · ${clip.start.toFixed(2)}–${(clip.start + clip.duration).toFixed(2)} s`}
      onPointerDown={(event) => onGrab(event, clip, 'move')}
      onContextMenu={(event) => {
        event.preventDefault();
        useMotion.getState().select(clip.id);
        onMenu(clip, event.clientX, event.clientY);
      }}
    >
      {clip.kind === 'audio' ? (
        <Wave film={film} clip={held ? { ...clip, duration, from: clip.from + (held.mode === 'left' ? (start - clip.start) * clip.rate : 0) } : clip} width={width} height={tall - 6} />
      ) : stills.length ? (
        <Strip film={film} clip={clip} width={width} tall={tall - 6} stills={stills} />
      ) : null}
      {width > 44 ? <span className="m-clip-name">{clip.name}</span> : null}
      {clip.rate !== 1 ? <span className="m-clip-tag">{clip.rate}×</span> : null}
      {width > 64 && (clip.shot?.move || clip.shot?.look) ? (
        <span className="m-clip-tag set">
          {clip.shot.move ? <Ic name="camera" size={10} /> : null}
          {clip.shot.look ? <Ic name="palette" size={10} /> : null}
        </span>
      ) : null}
      <i className="m-trim left" onPointerDown={(event) => onGrab(event, clip, 'left')} />
      <i className="m-trim right" onPointerDown={(event) => onGrab(event, clip, 'right')} />
    </div>
  );
}

/** Takes away what is before or after a moment of a clip, or all of it, and has what comes after it on its lane move up. */
function closing(clips: FilmClip[], clip: FilmClip, what: 'before' | 'after' | 'all', at: number): TimelineEdit[] {
  const round = (value: number): number => Math.round(value * 1000) / 1000;
  const end = clip.start + clip.duration;
  const lane = clips.filter((one) => one.id !== clip.id && one.lane === clip.lane && (one.kind === 'audio') === (clip.kind === 'audio'));
  const later = lane.filter((one) => one.movable && one.start > clip.start + 0.001).sort((a, b) => a.start - b.start);
  const before = Math.max(clip.start, ...lane.filter((one) => one.start < clip.start).map((one) => one.start + one.duration));
  const by = what === 'all' ? (later[0]?.start ?? end) - before : what === 'before' ? at - clip.start : end - at;
  const moves = later.map((one): TimelineEdit => ({ op: 'move', id: one.id, start: round(one.start - by) }));
  if (what === 'all') {
    return [{ op: 'remove', id: clip.id }, ...moves];
  }
  if (by < 0.02 || clip.duration - by < 0.05) {
    return [];
  }
  return what === 'before' ? [{ op: 'trim', id: clip.id, start: round(at) }, { op: 'move', id: clip.id, start: clip.start }, ...moves] : [{ op: 'trim', id: clip.id, duration: round(at - clip.start) }, ...moves];
}

const CONTROLS: Array<{ part: ShotPart; name: string; icon: IconName }> = [
  { part: 'moment', name: 'Moment: which part of the footage is seen', icon: 'film' },
  { part: 'camera', name: 'Camera: closer, further, along', icon: 'camera' },
  { part: 'look', name: 'Light and colours', icon: 'palette' },
  { part: 'speed', name: 'Speed: slower, faster, a ramp', icon: 'gauge' },
];

/** Every place where one clip becomes the next can be more than a cut. */
function Joints({ clips, pps, tall }: { clips: FilmClip[]; pps: number; tall: number }) {
  const picked = useMotion((s) => (s.side === 'shot' && s.shotPart === 'join' ? s.selected : null));
  return (
    <>
      {clips.map((clip) => {
        const before = clip.movable ? beforeIt(clips, clip) : null;
        if (!before) {
          return null;
        }
        const over = Math.max(0, before.start + before.duration - clip.start);
        const how = clip.shot?.join?.how;
        return (
          <button
            key={clip.id}
            className={`m-joint ${how && over > 0.04 ? 'has' : ''} ${picked === clip.id ? 'on' : ''}`}
            style={{ left: clip.start * pps, width: Math.max(18, over * pps), marginLeft: over * pps < 18 ? (over * pps - 18) / 2 : 0, top: 3, height: tall - 6 }}
            title={how ? `${JOINS[how].name}, ${over.toFixed(2)} s. Click to change it` : `${before.name} to ${clip.name}: a cut. Click for something else`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => useMotion.getState().shape(clip.id, 'join')}
          >
            <i>
              <Ic name="join" size={11} />
            </i>
          </button>
        );
      })}
    </>
  );
}

/** What can be set on the clip that's picked. */
function ClipBarTools({ film, clip }: { film: FilmState; clip: FilmClip }) {
  const open = useMotion((s) => (s.side === 'shot' ? s.shotPart : null));
  const { edit, select } = useMotion.getState();
  const [volume, setVolume] = useState(clip.volume);
  useEffect(() => setVolume(clip.volume), [clip.id, clip.volume]);
  const sounds = clip.kind === 'audio' || clip.kind === 'video';
  const splits = clip.kind === 'audio' || clip.kind === 'video' || clip.kind === 'image';
  return (
    <div className="m-clip-tools">
      <b>{clip.name}</b>
      <span className="m-dim">
        {clip.start.toFixed(2)} s · {clip.duration.toFixed(2)} s
      </span>
      {sounds ? (
        <label title="Volume">
          <Ic name={volume ? 'sound' : 'mute'} size={15} />
          <input
            type="range"
            min="0"
            max="1.5"
            step="0.01"
            value={volume}
            onChange={(event) => setVolume(Number(event.target.value))}
            onPointerUp={() => volume !== clip.volume && void edit([{ op: 'set', id: clip.id, volume }], `set the volume of ${clip.name} to ${volume}`)}
            onKeyUp={() => volume !== clip.volume && void edit([{ op: 'set', id: clip.id, volume }], `set the volume of ${clip.name} to ${volume}`)}
          />
          <em>{Math.round(volume * 100)}%</em>
        </label>
      ) : null}
      {sounds ? (
        <select title="What it goes through before it's heard" value={clip.mix?.like ?? ''} onChange={(event) => void edit([{ op: 'sound', id: clip.id, plan: { ...clip.mix, like: event.target.value || undefined } }], event.target.value ? `made ${clip.name} sound like: ${SOUNDS_LIKE[event.target.value as keyof typeof SOUNDS_LIKE]}` : `took the effect off ${clip.name}`)}>
          <option value="">Sounds as it is</option>
          {Object.entries(SOUNDS_LIKE).map(([name, label]) => (
            <option key={name} value={name}>
              {label}
            </option>
          ))}
        </select>
      ) : null}
      {sounds && clip.mix?.role !== 'voice' ? (
        <button className={`tool-btn ${clip.mix?.room ? 'on' : ''}`} aria-pressed={Boolean(clip.mix?.room)} title={clip.mix?.room ? 'Steps back while somebody speaks. Click to let it play through' : 'Step back while somebody speaks'} onClick={() => void edit([{ op: 'sound', id: clip.id, plan: { ...clip.mix, room: clip.mix?.room ? 0 : 12 } }], `${clip.mix?.room ? 'let' : 'made'} ${clip.name} ${clip.mix?.room ? 'play through the voice' : 'make room for the voice'}`)}>
          <Ic name="duck" size={15} />
        </button>
      ) : null}
      {hasPicture(clip)
        ? CONTROLS.filter((one) => (one.part !== 'speed' && one.part !== 'moment') || clip.kind === 'video').map((one) => (
            <button key={one.part} className={`tool-btn ${open === one.part ? 'on' : ''}`} title={one.name} onClick={() => useMotion.getState().shape(clip.id, one.part)}>
              <Ic name={one.icon} size={15} />
            </button>
          ))
        : null}
      {clip.kind === 'audio' ? (
        <select title="Speed" value={String(clip.rate)} onChange={(event) => void edit([{ op: 'set', id: clip.id, rate: Number(event.target.value) }], `set the speed of ${clip.name} to ${event.target.value}`)}>
          {[...new Set([0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4, clip.rate])].sort((a, b) => a - b).map((rate) => (
            <option key={rate} value={rate}>{`${rate}×`}</option>
          ))}
        </select>
      ) : null}
      {splits ? (
        <button className="tool-btn" title="Split here (S)" onClick={() => void edit([{ op: 'split', id: clip.id, at: Math.round(clock.time * 1000) / 1000 }], `split ${clip.name} at ${clock.time.toFixed(2)} s`)}>
          <Ic name="scissors" size={15} />
        </button>
      ) : null}
      <button className="tool-btn" title={clip.hidden ? 'Show' : 'Hide'} onClick={() => void edit([{ op: 'set', id: clip.id, hidden: !clip.hidden }], `${clip.hidden ? 'showed' : 'hid'} ${clip.name}`)}>
        <Ic name="eye" size={15} />
      </button>
      <button
        className="tool-btn"
        title="Take it out (Delete)"
        onClick={() => {
          select(null);
          void edit([{ op: 'remove', id: clip.id }], `removed ${clip.name}`);
        }}
      >
        <Ic name="trash" size={15} />
      </button>
      <button
        className="chip-btn"
        title="Say what should happen with it"
        onClick={() => {
          clock.seek(clip.start + clip.duration / 2);
          useMotion.getState().setTarget({ selector: `#${clip.id}`, label: clip.name, clip: clip.id, file: clip.src ?? 'index.html', box: { x: 0, y: 0, width: film.timeline?.width ?? 1920, height: film.timeline?.height ?? 1080 } });
          document.getElementById('m-say')?.focus();
        }}
      >
        <Ic name="chat" size={14} />
        <span>Talk about it</span>
      </button>
    </div>
  );
}

export function Timeline({ film, stills }: { film: FilmState; stills: Still[] }) {
  const scroll = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(800);
  const [zoom, setZoom] = useState<number | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [guide, setGuide] = useState<number | null>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const [magnet, setMagnet] = useState(true);
  const [mixing, setMixing] = useState(false);
  const [menu, setMenu] = useState<{ clip: FilmClip; x: number; y: number } | null>(null);
  const selected = useMotion((s) => s.selected);
  const glance = useMotion((s) => s.glance);
  const { select, edit } = useMotion.getState();
  const clips = film.timeline?.clips ?? [];
  const length = film.timeline?.duration ?? 0;
  const rows = useMemo(() => rowsOf(clips), [clips]);
  const picked = clips.find((clip) => clip.id === selected) ?? null;
  const fitted = Math.max(4, (room - HEAD - 24) / Math.max(length, 3));
  const pps = zoom ?? fitted;
  const width = Math.max(room - HEAD, length * pps + 120);
  const byClip = useMemo(() => {
    const map = new Map<string, Still[]>();
    stills.forEach((still) => map.set(still.clip, [...(map.get(still.clip) ?? []), still]));
    return map;
  }, [stills]);

  useLayoutEffect(() => {
    const box = scroll.current;
    if (!box) {
      return;
    }
    const measure = () => setRoom(box.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  useEffect(() => setZoom(null), [film.id]);
  // The change is in the film now, or it was refused: either way what's on disk counts.
  useEffect(() => setHeld((one) => (one && !one.going && one.version !== film.version ? null : one)), [film.version]);

  useEffect(() => clock.watch((time, playing) => {
    const box = scroll.current;
    if (line.current) {
      line.current.style.transform = `translateX(${time * pps}px)`;
    }
    if (box && playing) {
      const x = time * pps + HEAD;
      if (x > box.scrollLeft + box.clientWidth - 60 || x < box.scrollLeft + HEAD) {
        box.scrollLeft = Math.max(0, x - HEAD - 80);
      }
    }
  }), [pps]);

  const timeAt = (clientX: number): number => {
    const box = scroll.current;
    if (!box) {
      return 0;
    }
    return Math.max(0, (clientX - box.getBoundingClientRect().left + box.scrollLeft - HEAD) / pps);
  };

  const scrub = (event: ReactPointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    const to = (clientX: number) => clock.seek(Math.min(Math.max(0, length - 0.02), timeAt(clientX)));
    to(event.clientX);
    const move = (next: PointerEvent) => to(next.clientX);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const grab = (event: ReactPointerEvent, clip: FilmClip, mode: Held['mode']) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    select(clip.id);
    const [fromX, fromY] = [event.clientX, event.clientY];
    const points = [0, length, clock.time, ...clips.filter((one) => one.id !== clip.id).flatMap((one) => [one.start, one.start + one.duration])];
    const pull = (time: number, free: boolean): [number, number | null] => {
      if (free || !magnet) {
        return [time, null];
      }
      const near = points.reduce<number | null>((best, one) => (Math.abs(one - time) * pps < SNAP && (best === null || Math.abs(one - time) < Math.abs(best - time)) ? one : best), null);
      return near === null ? [time, null] : [near, near];
    };
    let now: Held = { id: clip.id, mode, start: clip.start, duration: clip.duration, lane: clip.lane, version: film.version, going: true };
    let moved = false;
    const move = (next: PointerEvent) => {
      const by = (next.clientX - fromX) / pps;
      if (!moved && Math.abs(next.clientX - fromX) < 3 && Math.abs(next.clientY - fromY) < 6) {
        return;
      }
      moved = true;
      let mark: number | null = null;
      if (mode === 'move') {
        const start = Math.max(0, clip.start + by);
        const [a, atStart] = pull(start, next.altKey);
        const [b, atEnd] = pull(start + clip.duration, next.altKey);
        mark = atStart ?? atEnd;
        const row = document.elementFromPoint(next.clientX, next.clientY)?.closest<HTMLElement>('[data-lane]');
        const same = row && (row.dataset.sound === 'true') === (clip.kind === 'audio');
        now = { ...now, start: atStart !== null ? a : atEnd !== null ? Math.max(0, b - clip.duration) : start, lane: same ? Number(row.dataset.lane) : now.lane };
      } else if (mode === 'left') {
        const [start, at] = pull(Math.min(clip.start + clip.duration - 0.05, Math.max(0, clip.start + by)), next.altKey);
        mark = at;
        const first = clip.kind === 'image' ? start : Math.max(start, clip.start - clip.from / clip.rate);
        now = { ...now, start: first, duration: clip.start + clip.duration - first };
      } else {
        const [end, at] = pull(Math.max(clip.start + 0.05, clip.start + clip.duration + by), next.altKey);
        mark = at;
        now = { ...now, duration: end - clip.start };
      }
      setGuide(mark);
      setHeld(now);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('keydown', onKey, true);
      setGuide(null);
      if (!moved) {
        setHeld(null);
        return;
      }
      const round = (value: number) => Math.round(value * 1000) / 1000;
      const change =
        mode === 'move'
          ? { op: 'move' as const, id: clip.id, start: round(now.start), ...(now.lane !== clip.lane ? { lane: now.lane } : {}) }
          : { op: 'trim' as const, id: clip.id, start: round(now.start), duration: round(now.duration) };
      setHeld({ ...now, going: false });
      void edit([change], mode === 'move' ? `moved ${clip.name} to ${now.start.toFixed(2)} s` : `trimmed ${clip.name} to ${now.start.toFixed(2)}–${(now.start + now.duration).toFixed(2)} s`).then((done) => {
        if (!done) {
          setHeld(null);
        }
      });
    };
    const onKey = (key: KeyboardEvent) => {
      if (key.key === 'Escape') {
        key.stopPropagation();
        moved = false;
        up();
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('keydown', onKey, true);
  };

  const onWheel = (event: React.WheelEvent) => {
    const box = scroll.current;
    if (!box || !event.ctrlKey) {
      return;
    }
    const time = timeAt(event.clientX);
    const next = Math.min(600, Math.max(fitted * 0.6, pps * Math.exp(-event.deltaY * 0.0016)));
    setZoom(next);
    const x = event.clientX - box.getBoundingClientRect().left;
    requestAnimationFrame(() => {
      box.scrollLeft = time * next + HEAD - x;
    });
  };
  useEffect(() => {
    // React listens passively, and a passive wheel can't keep the page from zooming.
    const box = scroll.current;
    const stop = (event: WheelEvent) => event.ctrlKey && event.preventDefault();
    box?.addEventListener('wheel', stop, { passive: false });
    return () => box?.removeEventListener('wheel', stop);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest('input, textarea, select')) {
        return;
      }
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
        event.preventDefault();
        void window.rout.motion.step(film.id, key === 'y' || event.shiftKey ? 1 : -1).catch(complainInMotion);
        return;
      }
      // Without a picked clip these mean the footage under the playhead: that's quick.
      const at = Math.round(clock.time * 1000) / 1000;
      const here = (one: FilmClip): boolean => at > one.start + 0.02 && at < one.start + one.duration - 0.02;
      const meant = picked ?? clips.filter((one) => (one.kind === 'video' || one.kind === 'image') && here(one)).sort((a, b) => a.lane - b.lane)[0];
      if (!meant || event.ctrlKey || event.altKey) {
        return;
      }
      if ((key === 'delete' || key === 'backspace') && picked) {
        event.preventDefault();
        select(null);
        void edit(event.shiftKey ? closing(clips, picked, 'all', 0) : [{ op: 'remove', id: picked.id }], `removed ${picked.name}`);
      } else if (key === 's' && here(meant)) {
        event.preventDefault();
        void edit([{ op: 'split', id: meant.id, at }], `split ${meant.name} at ${at.toFixed(2)} s`);
      } else if ((key === 'q' || key === 'w') && here(meant)) {
        event.preventDefault();
        const edits = closing(clips, meant, key === 'q' ? 'before' : 'after', at);
        if (edits.length) {
          void edit(edits, `cut away what was ${key === 'q' ? 'before' : 'after'} ${at.toFixed(2)} s in ${meant.name}`).then((done) => done && key === 'q' && clock.seek(meant.start));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [film.id, clips, picked, edit, select]);

  useEffect(() => {
    if (!menu) {
      return;
    }
    const close = () => setMenu(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('blur', close);
    };
  }, [menu]);

  const onDrop = async (event: DragEvent) => {
    event.preventDefault();
    const start = drop ?? timeAt(event.clientX);
    setDrop(null);
    const own = event.dataTransfer.getData('text/rout-asset');
    try {
      const sources = own ? [own] : await window.rout.motion.bring(film.id, [...event.dataTransfer.files].map((file) => window.rout.shelf.pathFor(file)).filter(Boolean));
      const usable = sources.filter((src) => /\.(html?|mp4|mov|webm|mkv|m4v|mp3|wav|m4a|ogg|aac|flac|png|jpe?g|webp|gif|avif|svg)$/i.test(src));
      if (!usable.length) {
        useStore.getState().showToast("That can't go on the timeline");
        return;
      }
      await edit(usable.map((src) => ({ op: 'add' as const, src, start: Math.round(start * 1000) / 1000 })), `put ${usable.map((src) => src.split('/').pop()).join(', ')} at ${start.toFixed(2)} s`);
    } catch (error) {
      complainInMotion(error);
    }
  };

  const mix = async () => {
    setMixing(true);
    try {
      useStore.getState().showToast(await window.rout.motion.mix(film.id));
    } catch (error) {
      complainInMotion(error);
    } finally {
      setMixing(false);
    }
  };

  const recent = glance && Date.now() - glance.at < 4000 ? glance : null;

  return (
    <section className="m-timeline glass">
      <div className="m-tl-bar">
        {picked ? (
          <ClipBarTools film={film} clip={picked} />
        ) : (
          <span className="m-dim">{clips.length ? 'Drag to move, pull the edges to trim. S splits at the playhead, Q and W cut away what is before or after it' : 'Scenes, footage and sound line up here'}</span>
        )}
        <span className="grow" />
        {rows.some((row) => row.sound) ? (
          <button className="tool-btn" title="Mix the sound: everybody gets their level, and the music makes room for voices" disabled={mixing} onClick={() => void mix()}>
            <Ic name="sliders" />
          </button>
        ) : null}
        <button className={`tool-btn ${magnet ? 'on' : ''}`} title="Clips stick to each other (hold Alt to let go)" aria-pressed={magnet} onClick={() => setMagnet(!magnet)}>
          <Ic name="magnet" />
        </button>
        <button className="tool-btn" title="The whole film (Ctrl+wheel zooms)" onClick={() => setZoom(null)}>
          <Ic name="fit" />
        </button>
      </div>
      <div
        className="m-tl-scroll"
        ref={scroll}
        onWheel={onWheel}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files') || event.dataTransfer.types.includes('text/rout-asset')) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            setDrop(timeAt(event.clientX));
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDrop(null);
          }
        }}
        onDrop={(event) => void onDrop(event)}
      >
        <div className="m-tl-inner" style={{ width: width + HEAD }}>
          <div className="m-tl-top">
            <span className="m-tl-corner" />
            <Ruler width={width} pps={pps} onScrub={scrub} />
          </div>
          {rows.map((row) => (
            <div key={row.key} className={`m-row ${row.sound ? 'sound' : ''}`} data-lane={row.lane} data-sound={row.sound} style={{ height: row.tall }}>
              <span className="m-row-head">
                <Ic name={row.icon} size={14} />
              </span>
              <div
                className="m-row-body"
                onPointerDown={(event) => {
                  if (event.target === event.currentTarget) {
                    select(null);
                    scrub(event);
                  }
                }}
              >
                {row.clips.map((clip) => (
                  <ClipBar key={clip.id} film={film} clip={clip} pps={pps} tall={row.tall} held={held?.id === clip.id ? held : null} selected={clip.id === selected} stills={byClip.get(clip.id) ?? []} onGrab={grab} onMenu={(one, x, y) => setMenu({ clip: one, x, y })} />
                ))}
                {row.sound || held ? null : <Joints clips={row.clips} pps={pps} tall={row.tall} />}
              </div>
            </div>
          ))}
          {!rows.length ? <div className="m-row empty" onPointerDown={scrub} /> : null}
          <div className="m-over" style={{ left: HEAD }}>
            <div className="m-end" style={{ left: length * pps }} />
            {guide !== null ? <div className="m-guide" style={{ left: guide * pps }} /> : null}
            {drop !== null ? <div className="m-guide drop" style={{ left: drop * pps }} /> : null}
            {recent ? (
              <div className="m-glance" key={recent.at} style={{ left: recent.time * pps }}>
                <Ic name="eye" size={13} />
              </div>
            ) : null}
            <div className="m-playhead" ref={line}>
              <i onPointerDown={scrub} />
            </div>
          </div>
        </div>
      </div>
      {menu ? (
        <div className="m-menu glass-strong" style={{ left: Math.min(menu.x, innerWidth - 210), top: Math.min(menu.y, innerHeight - 330) }} onPointerDown={(event) => event.stopPropagation()}>
          {menu.clip.kind !== 'scene' && menu.clip.kind !== 'graphic' ? (
            <button className="menu-item" onClick={() => { setMenu(null); void edit([{ op: 'split', id: menu.clip.id, at: Math.round(clock.time * 1000) / 1000 }], `split ${menu.clip.name}`); }}>
              <Ic name="scissors" /> Split at the playhead
            </button>
          ) : null}
          {menu.clip.kind === 'audio' || menu.clip.kind === 'video' ? (
            <button className="menu-item" onClick={() => { setMenu(null); void edit([{ op: 'set', id: menu.clip.id, fadeIn: 0.4, fadeOut: 0.8 }], `faded ${menu.clip.name} in and out`); }}>
              <Ic name="wave" /> Fade in and out
            </button>
          ) : null}
          <button className="menu-item" onClick={() => { setMenu(null); void edit([{ op: 'set', id: menu.clip.id, hidden: !menu.clip.hidden }], `${menu.clip.hidden ? 'showed' : 'hid'} ${menu.clip.name}`); }}>
            <Ic name="eye" /> {menu.clip.hidden ? 'Show' : 'Hide'}
          </button>
          {menu.clip.src ? (
            <button className="menu-item" onClick={() => { setMenu(null); void window.rout.motion.reveal(film.id, menu.clip.src); }}>
              <Ic name="explorer" /> Show the file
            </button>
          ) : null}
          <div className="menu-sep" />
          {menu.clip.movable && menu.clip.kind !== 'scene' ? (
            (['before', 'after'] as const).map((what) => (
              <button key={what} className="menu-item" disabled={!(clock.time > menu.clip.start + 0.02 && clock.time < menu.clip.start + menu.clip.duration - 0.02)} onClick={() => { setMenu(null); void edit(closing(clips, menu.clip, what, Math.round(clock.time * 1000) / 1000), `cut away what was ${what} ${clock.time.toFixed(2)} s in ${menu.clip.name}`); }}>
                <Ic name={what === 'before' ? 'toStart' : 'fit'} /> Cut away what's {what} <kbd>{what === 'before' ? 'Q' : 'W'}</kbd>
              </button>
            ))
          ) : null}
          <button className="menu-item" onClick={() => { setMenu(null); select(null); void edit(closing(clips, menu.clip, 'all', 0), `removed ${menu.clip.name} and closed the gap`); }}>
            <Ic name="minus" /> Take it out, close the gap
          </button>
          <button className="menu-item" onClick={() => { setMenu(null); select(null); void edit([{ op: 'remove', id: menu.clip.id }], `removed ${menu.clip.name}`); }}>
            <Ic name="trash" /> Take it out
          </button>
        </div>
      ) : null}
    </section>
  );
}
