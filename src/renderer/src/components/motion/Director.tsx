// The conversation about the film: what was said, what the agent does and looks at while it does it, the choices it puts
// up, and the place to answer.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FilmState, MotionItem } from '@shared/motion';
import type { AgentId } from '@shared/types';
import { Ic, type IconName } from '../../icons';
import { Markdown } from '../../markdown';
import { useStore } from '../../store';
import { clock } from '../../motion/clock';
import { complainInMotion, filmFile, useMotion } from '../../motion/store';
import { FilmingButton, TakeCard } from './Filming';
import { Face } from './Moves';
import { AgentPicker, agentName, ModelPickers, Prompt } from './Prompt';

type Step = Extract<MotionItem, { type: 'step' }>;
type Thought = Extract<MotionItem, { type: 'thought' }>;
type Of<T extends MotionItem['type']> = Extract<MotionItem, { type: T }>;

const ICONS: Record<string, IconName> = {
  film: 'motion', scene: 'motion', shot: 'film', look: 'eye', check: 'check', listen: 'ear', watch: 'film', find: 'search', get: 'download', imagine: 'palette', cutout: 'cutout', depth: 'cube', footage: 'scissors',
  capture: 'globe', speak: 'mic', sound: 'wave', music: 'music', blender: 'cube', timeline: 'motion', render: 'film', ask: 'help', storyboard: 'openPanes', pace: 'gauge', stranger: 'eye', mix: 'sliders', craft: 'film', track: 'pin', talk: 'mic', remember: 'brain', edit: 'mark', read: 'file', run: 'terminal', web: 'globe', think: 'brain',
};

function Pictures({ film, list, small = false }: { film: FilmState; list: string[]; small?: boolean }) {
  const show = useMotion((s) => s.show);
  return (
    <div className={`m-pictures ${small ? 'small' : ''} ${list.length === 1 ? 'one' : ''}`}>
      {list.map((rel, i) => (
        <button key={rel} title="Look closer" onClick={() => show(list, i)}>
          <img src={filmFile(film, small ? rel.replace(/(\.\w+)$/, '.s$1') : rel)} alt="" loading="lazy" onError={(event) => small && event.currentTarget.src !== filmFile(film, rel) && (event.currentTarget.src = filmFile(film, rel))} />
        </button>
      ))}
    </div>
  );
}

const StepRow = memo(function StepRow({ film, step }: { film: FilmState; step: Step }) {
  const [open, setOpen] = useState(false);
  const long = Boolean(step.detail && step.detail.length > 60);
  return (
    <div className={`m-step ${step.state}`}>
      <button className="m-step-line" disabled={!step.detail} onClick={() => setOpen(!open)}>
        <span className="m-step-icon">{step.state === 'running' ? <i className="m-spin" /> : <Ic name={step.state === 'failed' ? 'close' : (ICONS[step.tool] ?? 'sparkles')} size={14} />}</span>
        <span className="m-step-title">{step.title}</span>
        {step.detail && !long && !open && step.state !== 'failed' ? <span className="m-step-more">{step.detail}</span> : null}
      </button>
      {step.detail && (open || (step.state === 'failed' && !long)) ? <p className="m-step-detail">{step.detail}</p> : null}
      {step.images?.length ? <Pictures film={film} list={step.images} /> : null}
    </div>
  );
});

function Thinking({ item }: { item: Thought }) {
  const [open, setOpen] = useState(false);
  const last = item.text.trim().split('\n').filter(Boolean).at(-1)?.replace(/^[*#\s]+|[*]+$/g, '') ?? '';
  return (
    <div className={`m-thought ${item.live ? 'live' : ''}`}>
      <button onClick={() => setOpen(!open)}>
        <Ic name="brain" size={14} />
        <span>{item.live ? last.slice(0, 90) || 'Thinking…' : 'Thought about it'}</span>
      </button>
      {open ? <p>{item.text}</p> : null}
    </div>
  );
}

/** A run of files it looked at one after the other: a row of small pictures instead of a page of big ones. */
function Glances({ film, steps }: { film: FilmState; steps: Step[] }) {
  return (
    <div className="m-step done glances">
      <div className="m-step-line">
        <span className="m-step-icon">
          <Ic name="eye" size={14} />
        </span>
        <span className="m-step-title">Looked at {steps.length} files</span>
      </div>
      <Pictures film={film} list={steps.flatMap((step) => step.images ?? [])} small />
    </div>
  );
}

/** The same parts, with three or more looks in a row taken together. */
function gather(parts: Array<Step | Thought>): Array<Step | Thought | Step[]> {
  const rows: Array<Step | Thought | Step[]> = [];
  for (const part of parts) {
    const last = rows.at(-1);
    if (part.type === 'step' && part.tool === 'look' && part.state === 'done' && part.images?.length === 1) {
      if (Array.isArray(last)) {
        last.push(part);
      } else {
        rows.push([part]);
      }
    } else {
      rows.push(part);
    }
  }
  return rows.flatMap((row) => (Array.isArray(row) && row.length < 3 ? row : [row]));
}

/** Everything between two things that were said. Open while it happens, one line with its pictures afterwards. */
function Work({ film, parts, live }: { film: FilmState; parts: Array<Step | Thought>; live: boolean }) {
  const [open, setOpen] = useState(false);
  // What didn't work out and then did (or was a command of the agent's own) is its business once the work is done.
  const kept = useMemo(
    () => parts.filter((part, i) => live || part.type !== 'step' || part.state !== 'failed' || (part.tool !== 'run' && !parts.slice(i + 1).some((later) => later.type === 'step' && later.tool === part.tool && later.state === 'done'))),
    [parts, live],
  );
  const rows = useMemo(() => gather(kept), [kept]);
  const steps = kept.filter((part): part is Step => part.type === 'step');
  const pictures = steps.flatMap((step) => step.images ?? []);
  const row = (part: Step | Thought | Step[]) =>
    Array.isArray(part) ? <Glances key={part[0].id} film={film} steps={part} /> : part.type === 'step' ? <StepRow key={part.id} film={film} step={part} /> : <Thinking key={part.id} item={part} />;
  if (live) {
    const tail = rows.slice(-5);
    const earlier = rows.length - tail.length;
    return (
      <div className="m-work live">
        {earlier ? (
          <button className="m-work-head" onClick={() => setOpen(!open)}>
            <Ic name="chevronDown" size={12} className={`ic m-turn ${open ? 'open' : ''}`} />
            {earlier} earlier {earlier === 1 ? 'step' : 'steps'}
          </button>
        ) : null}
        {open ? rows.slice(0, -5).map(row) : null}
        {tail.map(row)}
      </div>
    );
  }
  if (!steps.length) {
    return null;
  }
  if (kept.length <= 3) {
    return <div className="m-work">{steps.map(row)}</div>;
  }
  return (
    <div className="m-work">
      <button className="m-work-head" onClick={() => setOpen(!open)}>
        <Ic name="chevronDown" size={12} className={`ic m-turn ${open ? 'open' : ''}`} />
        {steps.length} steps
      </button>
      {open ? rows.map(row) : pictures.length ? <Pictures film={film} list={pictures.slice(-4)} small /> : null}
    </div>
  );
}

function You({ film, item, busy }: { film: FilmState; item: Of<'you'>; busy: boolean }) {
  return (
    <div className="m-you">
      {item.files?.length ? (
        <div className="m-you-files">
          {item.files.map((rel) =>
            /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(rel) ? (
              <button key={rel} onClick={() => useMotion.getState().show([rel], 0)}>
                <img src={filmFile(film, rel)} alt={rel} />
              </button>
            ) : (
              <span key={rel} className="m-file">
                <Ic name={/\.(mp4|mov|webm|mkv)$/i.test(rel) ? 'film' : 'file'} size={14} />
                <span>{rel.split('/').pop()}</span>
              </span>
            ),
          )}
        </div>
      ) : null}
      {item.text ? <div className="m-bubble">{item.text}</div> : null}
      <div className="m-you-foot">
        {item.view ? (
          <span title="What you had picked">
            <Ic name="pointer" size={11} /> {item.view}
          </span>
        ) : null}
        {item.restore && !busy ? (
          <button title="The film goes back to how it was before this message. The chat stays." onClick={() => void window.rout.motion.restore(film.id, item.id).catch(complainInMotion)}>
            <Ic name="undo" size={12} /> Go back to before this
          </button>
        ) : null}
      </div>
    </div>
  );
}

function ChoiceCard({ film, item, last }: { film: FilmState; item: Of<'choice'>; last: boolean }) {
  const pick = (id: string) => void window.rout.motion.pick(film.id, item.id, id).catch(complainInMotion);
  const shows = item.options.some((option) => option.image || option.video || option.plays);
  return (
    <div className={`m-choice ${item.picked ? 'done' : ''}`}>
      <b>{item.question}</b>
      <div className={`m-options ${shows ? 'pictures' : ''}`}>
        {item.options.map((option) => (
          <button key={option.id} className={item.picked === option.id ? 'on' : ''} disabled={Boolean(item.picked)} onClick={() => pick(option.id)}>
            {option.plays ? (
              <Face one={{ id: option.plays, moves: true, own: false, title: option.label }} plays />
            ) : option.video ? (
              <video src={filmFile(film, option.video)} autoPlay loop muted playsInline />
            ) : option.image ? (
              <img src={filmFile(film, option.image)} alt="" />
            ) : null}
            <span>
              <strong>{option.label}</strong>
              {option.detail ? <small>{option.detail}</small> : null}
            </span>
            {item.picked === option.id ? <Ic name="check" size={14} /> : null}
          </button>
        ))}
      </div>
      {item.film && last && !item.picked ? <FilmingButton /> : null}
      {last && !item.picked ? <p>{item.film ? 'Or tell it in your own words.' : 'Or say it in your own words.'}</p> : null}
    </div>
  );
}

/** The plan as a strip of cards. A picture appears on its card the moment it's in the film. */
function Board({ film, item }: { film: FilmState; item: Of<'board'> }) {
  const [open, setOpen] = useState(true);
  const faces = useMemo(() => {
    const plain = (name: string) => name.toLowerCase().replace(/^.*\//, '').replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-');
    const seen = film.assets.filter((asset) => asset.kind === 'image' || asset.kind === 'video').map((asset) => ({ asset, name: plain(asset.path) }));
    // The cut out one is what the film shows, so it goes before the raw one.
    const find = (wanted: string) => {
      const name = plain(wanted);
      return (seen.find((one) => one.name === `${name}-cut`) ?? seen.find((one) => one.name === name) ?? seen.find((one) => one.name.startsWith(name)))?.asset;
    };
    return item.shots.map((shot) => (shot.pictures ?? []).map((name) => ({ name, asset: find(name) })));
  }, [item.shots, film.assets]);
  const wanted = faces.flat();
  const here = wanted.filter((one) => one.asset).length;
  const made = item.shots.filter((shot) => shot.state === 'made').length;
  return (
    <div className="m-board">
      <button className="m-board-head" onClick={() => setOpen(!open)}>
        <Ic name="chevronDown" size={12} className={`ic m-turn ${open ? 'open' : ''}`} />
        <b>Storyboard</b>
        <span>
          {item.style ? `${item.style} · ` : ''}
          {made || item.shots.some((shot) => shot.state) ? `${made} of ${item.shots.length} shots made` : `${item.shots.length} shots${wanted.length ? ` · ${here} of ${wanted.length} pictures` : ''}`}
        </span>
      </button>
      {open && (item.idea || item.thread) ? (
        <p className="m-board-idea">
          {item.idea}
          {item.thread ? <small>{item.thread}</small> : null}
        </p>
      ) : null}
      {open ? (
        <ol>
          {item.shots.map((shot, i) => (
            <li key={i} className={`${shot.peak ? 'peak' : ''} ${shot.state ?? ''}`}>
              <button onClick={() => clock.seek(shot.from)} title={[shot.arrives, shot.sound].filter(Boolean).join(' · ')}>
                <span className="m-board-face">
                  {shot.face ? (
                    <img key={shot.face} className="real" src={filmFile(film, shot.face)} alt="" />
                  ) : faces[i].length ? (
                    faces[i].slice(0, 3).map((one) =>
                      one.asset ? one.asset.kind === 'video' ? <video key={one.name} src={`${filmFile(film, one.asset.path)}#t=0.3`} preload="metadata" muted /> : <img key={one.name} src={filmFile(film, one.asset.path)} alt="" loading="lazy" /> : <i key={one.name} />,
                    )
                  ) : shot.technique ? (
                    <img src={`rout-film://craft/__rout/poster?id=${encodeURIComponent(shot.technique)}`} alt="" loading="lazy" onError={(event) => (event.currentTarget.style.visibility = 'hidden')} />
                  ) : (
                    <Ic name="motion" size={14} />
                  )}
                </span>
                <span className="m-board-text">
                  <em>
                    {shot.from.toFixed(1)}–{shot.to.toFixed(1)}
                    {shot.size ? <i>{shot.size}</i> : null}
                  </em>
                  {shot.peak ? <b title="The shot this film is made for">Peak</b> : null}
                  {shot.see}
                  {shot.words ? <q>{shot.words}</q> : null}
                  {shot.technique ? <small>{shot.technique.replace(/-/g, ' ')}</small> : null}
                </span>
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function Permission({ film, item }: { film: FilmState; item: Of<'permission'> }) {
  const said = item.options.find((option) => option.id === item.picked);
  return (
    <div className={`m-permission ${item.picked ? 'done' : ''}`}>
      <b>{item.title}</b>
      {item.detail ? <code>{item.detail}</code> : null}
      {item.picked ? (
        <span className="m-dim">{said ? (said.kind === 'reject' ? 'You said no' : 'You allowed it') : 'No longer needed'}</span>
      ) : (
        <div>
          {item.options.map((option) => (
            <button key={option.id} className={`btn small ${option.kind === 'allow' ? 'primary' : ''}`} onClick={() => void window.rout.motion.pick(film.id, item.id, option.id).catch(complainInMotion)}>
              {option.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Movie({ film, item }: { film: FilmState; item: Of<'movie'> }) {
  return (
    <div className="m-movie">
      <video src={filmFile(film, item.file)} controls preload="metadata" />
      <div>
        <span>
          <b>{item.file.split('/').pop()}</b>
          <small>
            {item.seconds} s · {item.bytes > 1e6 ? `${(item.bytes / 1e6).toFixed(1)} MB` : `${Math.round(item.bytes / 1000)} KB`}
          </small>
        </span>
        <button className="btn small" onClick={() => void window.rout.motion.playFile(film.id, item.file)}>
          Open
        </button>
        <button className="btn small" onClick={() => void window.rout.motion.reveal(film.id, item.file)}>
          Show in folder
        </button>
      </div>
    </div>
  );
}

type Block = { key: string; item?: MotionItem; parts?: Array<Step | Thought> };

function blocksOf(items: MotionItem[]): Block[] {
  const blocks: Block[] = [];
  for (const item of items) {
    if (item.type === 'step' || item.type === 'thought') {
      const last = blocks.at(-1);
      if (last?.parts) {
        last.parts.push(item);
      } else {
        blocks.push({ key: `w${item.id}`, parts: [item] });
      }
    } else {
      blocks.push({ key: item.id, item });
    }
  }
  return blocks;
}

function Entry({ film, block, last, busy }: { film: FilmState; block: Block; last: boolean; busy: boolean }) {
  if (block.parts) {
    return <Work film={film} parts={block.parts} live={last && busy} />;
  }
  const item = block.item as MotionItem;
  switch (item.type) {
    case 'you':
      return <You film={film} item={item} busy={busy} />;
    case 'agent':
      return (
        <div className={`m-said msg-agent ${item.live ? 'live' : ''}`}>
          <Markdown text={item.text} />
        </div>
      );
    case 'plan':
      return (
        <div className="m-plan">
          {item.entries.map((entry, i) => (
            <div key={i} className={entry.state}>
              <Ic name={entry.state === 'completed' ? 'check' : 'minus'} size={12} />
              {entry.text}
            </div>
          ))}
        </div>
      );
    case 'board':
      return <Board film={film} item={item} />;
    case 'choice':
      return <ChoiceCard film={film} item={item} last={last} />;
    case 'permission':
      return <Permission film={film} item={item} />;
    case 'movie':
      return <Movie film={film} item={item} />;
    case 'take':
      return <TakeCard film={film} item={item} />;
    case 'note':
      return <div className={`m-note ${item.tone}`}>{item.text}</div>;
    default:
      return null;
  }
}

const STARTS = ['Make the opening hit harder', 'Give it more rhythm: cut on the beat', 'Show me three different looks for the title', 'Write a voice for it'];

export function Director({ film }: { film: FilmState }) {
  const items = useMotion((s) => s.items);
  const info = useMotion((s) => s.director);
  const target = useMotion((s) => s.target);
  const draft = useMotion((s) => s.draft);
  const attachments = useMotion((s) => s.attachments);
  const { setDraft, attach, detach, send, setTarget } = useMotion.getState();
  const box = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const [away, setAway] = useState(false);
  const blocks = useMemo(() => blocksOf(items), [items]);
  // Waking up by itself, because a film was opened, isn't work to be stopped.
  const busy = info?.state === 'working' || (info?.state === 'starting' && items.at(-1)?.type === 'you');
  const agent: AgentId = info?.agent ?? 'codex';

  useLayoutEffect(() => {
    if (stuck.current && box.current) {
      box.current.scrollTop = box.current.scrollHeight;
    }
  }, [items, busy]);
  useEffect(() => {
    // Pictures arrive after their row did.
    const node = box.current;
    const onLoad = () => stuck.current && node && (node.scrollTop = node.scrollHeight);
    // A video has its size once it knows how long it is.
    const kinds = ['load', 'loadedmetadata'];
    kinds.forEach((kind) => node?.addEventListener(kind, onLoad, true));
    return () => kinds.forEach((kind) => node?.removeEventListener(kind, onLoad, true));
  }, []);
  useEffect(() => {
    stuck.current = true;
    setAway(false);
  }, [film.id]);

  const say = () => {
    stuck.current = true;
    clock.touch();
    void send();
  };

  return (
    <div className="m-chat">
      <div
        className="m-items"
        ref={box}
        onScroll={(event) => {
          const node = event.currentTarget;
          stuck.current = node.scrollHeight - node.scrollTop - node.clientHeight < 60;
          setAway(!stuck.current);
        }}
      >
        {items.length ? (
          blocks.map((block, i) => <Entry key={block.key} film={film} block={block} last={i === blocks.length - 1} busy={busy} />)
        ) : (
          <div className="m-hello">
            <span className="m-orb" />
            <b>What should happen with it?</b>
            <p>Say it like you'd say it to an editor next to you. Click something in the picture to talk about exactly that.</p>
            {film.timeline?.clips.length ? (
              <div className="m-starts">
                {STARTS.map((text) => (
                  <button key={text} onClick={() => setDraft(text)}>
                    {text}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )}
        {busy && blocks.at(-1)?.item ? (
          <div className="m-waiting">
            <i className="m-spin" /> {info?.state === 'starting' ? `Waking up ${agentName(agent)}` : 'Working on it'}
          </div>
        ) : null}
        {info?.resumes && !busy ? (
          <div className="m-later">
            <span>
              Goes on by itself at <b>{new Date(info.resumes).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</b>
            </span>
            <button className="btn small" onClick={() => void window.rout.motion.stop(film.id).catch(complainInMotion)}>
              Don't
            </button>
          </div>
        ) : null}
      </div>
      {away ? (
        <button
          className="m-down"
          title="To the newest"
          onClick={() => {
            stuck.current = true;
            box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' });
          }}
        >
          <Ic name="chevronDown" size={14} />
        </button>
      ) : null}
      {info?.signIn ? (
        <div className="m-signin">
          <span>{agentName(agent)} is signed out.</span>
          <button className="btn small primary" onClick={() => useStore.getState().loginTerminal(agent)}>
            Sign in
          </button>
        </div>
      ) : null}
      <Prompt
        value={draft}
        onChange={setDraft}
        onSend={say}
        onStop={() => void window.rout.motion.stop(film.id).catch(complainInMotion)}
        attachments={attachments}
        onAttach={attach}
        onDetach={detach}
        going={busy}
        placeholder={target ? 'What about it?' : busy ? 'Say something in between, it goes right in…' : 'What should change?'}
        chip={
          target ? (
            <span className="m-file target">
              <Ic name="pointer" size={13} />
              <span>{target.label}</span>
              <button type="button" title="Not that" onClick={() => setTarget(null)}>
                <Ic name="close" size={11} />
              </button>
            </span>
          ) : null
        }
        foot={
          info ? (
            <>
              <FilmingButton small />
              <AgentPicker agent={agent} onPick={(next) => void window.rout.motion.agent(film.id, next).then(() => window.rout.motion.warm(film.id)).catch(complainInMotion)} />
              <ModelPickers info={info} onChoose={(id, value) => void window.rout.motion.choose(film.id, id, value).catch(complainInMotion)} />
              {info.queued ? <span className="m-dim">{info.queued} waiting</span> : null}
            </>
          ) : null
        }
      />
    </div>
  );
}
