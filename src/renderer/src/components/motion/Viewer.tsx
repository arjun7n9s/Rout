// The film, playing: its picture, pointing at things in it, changing words in place, and the controls under it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { FilmState, ViewTarget } from '@shared/motion';
import { Ic } from '../../icons';
import { clock } from '../../motion/clock';
import { Stage } from '../../motion/stage';
import { complainInMotion, filmFile, useMotion } from '../../motion/store';
import { ExportButton } from './Export';
import { Eyes } from './Eyes';

export const stamp = (time: number): string => {
  const whole = Math.max(0, time);
  const minutes = Math.floor(whole / 60);
  const seconds = Math.floor(whole % 60);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${Math.floor((whole % 1) * 10)}`;
};

function Clock({ duration }: { duration: number }) {
  const now = useRef<HTMLElement>(null);
  useEffect(() => clock.watch((time) => {
    if (now.current) {
      now.current.textContent = stamp(time);
    }
  }), []);
  return (
    <span className="m-time">
      <b ref={now}>0:00.0</b>
      <span>{stamp(duration)}</span>
    </span>
  );
}

function PlayButton({ stage }: { stage: () => Stage | null }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => clock.watch((_time, on) => setPlaying(on)), []);
  return (
    <button className="m-play" title={playing ? 'Pause (Space)' : 'Play (Space)'} aria-label={playing ? 'Pause' : 'Play'} onClick={() => stage()?.toggle()}>
      <Ic name={playing ? 'pause' : 'play'} size={20} />
    </button>
  );
}

/** The soft light around the picture: the nearest small picture of the film, very blurred. */
function Glow({ stills }: { stills: Array<{ time: number; src: string }> }) {
  const [src, setSrc] = useState('');
  useEffect(() => clock.watch((time) => {
    const near = stills.reduce<{ time: number; src: string } | null>((best, one) => (!best || Math.abs(one.time - time) < Math.abs(best.time - time) ? one : best), null);
    setSrc(near?.src ?? '');
  }), [stills]);
  return <div className="m-glow" style={src ? { backgroundImage: `url("${src}")` } : undefined} />;
}

export function Viewer({ film, stills }: { film: FilmState; stills: Array<{ time: number; src: string }> }) {
  const holder = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const [scale, setScale] = useState(0.4);
  const [shown, setShown] = useState(false);
  const [hover, setHover] = useState<ViewTarget | null>(null);
  const [words, setWords] = useState<{ target: ViewTarget; text: string } | null>(null);
  const [volume, setVolume] = useState(1);
  const [quiet, setQuiet] = useState(false);
  const [loop, setLoop] = useState(false);
  const [wide, setWide] = useState(false);
  const [watching, setWatching] = useState(false);
  const eyes = useMotion((s) => s.eyes);
  const target = useMotion((s) => s.target);
  const past = useMotion((s) => s.past);
  const working = useMotion((s) => s.director?.state === 'working' || s.director?.state === 'starting');
  const before = useMotion((s) => s.items.findLast((item) => item.type === 'you' && item.restore));
  const { setTarget, compare } = useMotion.getState();
  const { width, height } = film.timeline ?? { width: 1920, height: 1080 };
  const length = film.timeline?.duration ?? 0;
  const empty = !film.timeline?.clips.length;

  useLayoutEffect(() => {
    const box = holder.current;
    if (!box) {
      return;
    }
    const fit = () => {
      const { clientWidth, clientHeight } = box;
      setScale(Math.max(0.05, Math.min((clientWidth - 36) / width, (clientHeight - 30) / height)));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [width, height, wide]);

  useEffect(() => {
    if (!frame.current) {
      return;
    }
    const made = new Stage(frame.current, setShown);
    stage.current = made;
    setShown(false);
    return () => {
      made.close();
      stage.current = null;
    };
  }, [film.id, width, height]);

  // Every change on disk is a new version; the stage changes over when the new one is ready.
  useEffect(() => {
    if (!empty || past) {
      stage.current?.load(`${filmFile(film, `${past ? `@${past}/` : ''}index.html`)}?v=${film.version}`, width, height, length);
    }
    setHover(null);
  }, [film.id, film.version, past, empty, width, height]);

  // Where people look is measured again for every version of the film, for as long as somebody wants to see it.
  useEffect(() => setWatching(false), [film.id]);
  useEffect(() => {
    useMotion.setState({ eyes: null });
    if (!watching || empty) {
      return;
    }
    let late = false;
    window.rout.motion.eyes(film.id).then(
      (track) => {
        if (late) {
          return;
        }
        if (!track) {
          setWatching(false);
          complainInMotion(new Error("Rout's eyes didn't come. Look for Eyes in the Tools panel."));
        }
        useMotion.setState({ eyes: track });
      },
      (error) => {
        if (!late) {
          setWatching(false);
          complainInMotion(error);
        }
      },
    );
    return () => {
      late = true;
    };
  }, [watching, film.id, film.version, empty]);

  useEffect(() => stage.current?.sound(volume, quiet), [volume, quiet, film.id]);
  useEffect(() => stage.current?.loop(loop), [loop, film.id]);
  useEffect(() => {
    clock.point(target);
    clock.tell(film.id, true);
  }, [target, film.id]);
  useEffect(() => clock.watch(() => clock.tell(film.id)), [film.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const at = event.target as HTMLElement;
      if (at.closest('input, textarea, select, [contenteditable="true"]') || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const step = event.shiftKey ? 1 : 1 / 30;
      if (event.key === ' ') {
        event.preventDefault();
        stage.current?.toggle();
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        stage.current?.pause();
        clock.seek(Math.min(length, clock.time + (event.key === 'ArrowLeft' ? -step : step)));
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        clock.seek(event.key === 'Home' ? 0 : length - 0.04);
      } else if (event.key === 'f') {
        setWide((on) => !on);
      } else if (event.key === 'e') {
        setWatching((on) => !on);
      } else if (event.key === 'Escape') {
        setWide(false);
        setTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [length, setTarget]);

  const point = (event: ReactPointerEvent): { x: number; y: number } => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * width, y: ((event.clientY - box.top) / box.height) * height };
  };

  const asking = useRef(false);
  const onMove = (event: ReactPointerEvent) => {
    if (clock.playing || asking.current || words) {
      return;
    }
    const { x, y } = point(event);
    asking.current = true;
    void stage.current?.at(x, y).then((found) => {
      asking.current = false;
      setHover(found);
    });
  };

  const lastPick = useRef(0);
  const onPick = async (event: ReactPointerEvent) => {
    // The second half of a double-click isn't a change of mind.
    const again = event.timeStamp - lastPick.current < 400;
    lastPick.current = event.timeStamp;
    if (event.button !== 0 || words || again) {
      return;
    }
    const { x, y } = point(event);
    stage.current?.pause();
    const found = (await stage.current?.at(x, y)) ?? null;
    setTarget(found && target?.selector === found.selector && target.file === found.file ? null : found);
    if (found?.clip) {
      useMotion.getState().select(found.clip);
    }
    document.getElementById('m-say')?.focus();
  };

  const changeWords = async () => {
    if (!words) {
      return;
    }
    const { target: what, text } = words;
    setWords(null);
    if (text.trim() === (what.text ?? '').trim()) {
      return;
    }
    try {
      const done = what.id && what.file ? await window.rout.motion.editText(film.id, what.file, what.id, text.trim()) : false;
      if (!done) {
        // Words a script puts together, or with other things in them: the agent knows how.
        await useMotion.getState().send(`Change the words “${what.text}” to “${text.trim()}”, nothing else.`);
      }
    } catch (error) {
      complainInMotion(error);
    }
  };

  const outline = (box: ViewTarget['box']) => ({ left: box.x * scale, top: box.y * scale, width: box.width * scale, height: box.height * scale });
  const theStage = useCallback(() => stage.current, []);

  return (
    <section className={`m-viewer glass ${wide ? 'wide' : ''}`}>
      <Glow stills={stills} />
      <div className="m-holder" ref={holder}>
        <div className={`m-frame ${shown && !empty ? 'on' : ''}`} style={{ width: width * scale, height: height * scale }}>
          <div className="m-picture" ref={frame} />
          {eyes && !past && !empty ? <Eyes track={eyes} width={width * scale} /> : null}
          {empty ? (
            <div className="m-nothing">
              <span className={`m-orb ${working ? 'going' : ''}`} />
              <b>{working ? 'It starts here in a moment' : 'Nothing on the timeline yet'}</b>
              <span>{working ? 'Every scene shows up as soon as it moves.' : 'Say what you want on the right, or drop footage here.'}</span>
            </div>
          ) : (
            <div
              className="m-glass"
              onPointerMove={onMove}
              onPointerLeave={() => setHover(null)}
              onPointerDown={(event) => void onPick(event)}
              onDoubleClick={() => {
                if (target?.text) {
                  setWords({ target, text: target.text });
                }
              }}
            >
              {hover && hover.selector !== target?.selector ? <div className="m-outline" style={outline(hover.box)} /> : null}
              {target && !words ? (
                <div className="m-outline picked" style={outline(target.box)}>
                  <span className={target.box.y * scale < 26 ? 'below' : ''}>
                    {target.label}
                    {target.text ? <em>double-click to change the words</em> : null}
                  </span>
                </div>
              ) : null}
            </div>
          )}
          {words ? (
            <textarea
              className="m-words"
              autoFocus
              value={words.text}
              style={{ left: words.target.box.x * scale, top: words.target.box.y * scale, minWidth: Math.max(180, words.target.box.width * scale), minHeight: Math.max(40, Math.min(160, words.target.box.height * scale)) }}
              onChange={(event) => setWords({ ...words, text: event.target.value })}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void changeWords();
                } else if (event.key === 'Escape') {
                  setWords(null);
                }
              }}
              onBlur={() => void changeWords()}
            />
          ) : null}
          {past ? <span className="m-badge">Before</span> : watching && !eyes ? <span className="m-badge going">Finding out where people look</span> : null}
        </div>
      </div>
      <div className="m-transport">
        <div className="m-side-left">
          <Clock duration={length} />
          <button className="tool-btn" title={quiet ? 'Sound on' : 'Mute'} onClick={() => setQuiet(!quiet)}>
            <Ic name={quiet || !volume ? 'mute' : 'sound'} />
          </button>
          <input className="m-volume" type="range" min="0" max="1" step="0.02" value={quiet ? 0 : volume} aria-label="Volume" onChange={(event) => { setQuiet(false); setVolume(Number(event.target.value)); }} />
        </div>
        <div className="m-middle">
          <button className="tool-btn" title="To the start (Home)" onClick={() => clock.seek(0)}>
            <Ic name="toStart" />
          </button>
          <PlayButton stage={theStage} />
          <button className={`tool-btn ${loop ? 'on' : ''}`} title="Play again and again" aria-pressed={loop} onClick={() => setLoop(!loop)}>
            <Ic name="loop" />
          </button>
        </div>
        <div className="m-side-right">
          <button className="tool-btn" title="Undo (Ctrl+Z)" disabled={!film.canUndo} onClick={() => void window.rout.motion.step(film.id, -1).catch(complainInMotion)}>
            <Ic name="undo" />
          </button>
          <button className="tool-btn" title="Redo (Ctrl+Y)" disabled={!film.canRedo} onClick={() => void window.rout.motion.step(film.id, 1).catch(complainInMotion)}>
            <Ic name="redo" />
          </button>
          <button
            className={`tool-btn ${past ? 'on' : ''}`}
            title="Hold to see the film as it was before your last message"
            disabled={!before || !('restore' in before) || empty}
            onPointerDown={() => before && 'restore' in before && before.restore && compare(before.restore)}
            onPointerUp={() => compare(null)}
            onPointerLeave={() => past && compare(null)}
          >
            <Ic name="compare" />
          </button>
          <button className={`tool-btn ${watching ? 'on' : ''}`} title="Where people look first (E)" aria-pressed={watching} disabled={empty} onClick={() => setWatching(!watching)}>
            <Ic name="eye" />
          </button>
          <button className={`tool-btn ${wide ? 'on' : ''}`} title="Large picture (F)" onClick={() => setWide(!wide)}>
            <Ic name={wide ? 'collapse' : 'expand'} />
          </button>
          <ExportButton film={film} disabled={empty} />
        </div>
      </div>
    </section>
  );
}
