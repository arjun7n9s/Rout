// The first screen: say what the film is, or go on with one.
import { useEffect, useState } from 'react';
import type { FilmSummary, Technique } from '@shared/motion';
import type { AgentId } from '@shared/types';
import { Ic, type IconName } from '../../icons';
import { SHAPES, useMotion, type Attachment, type Shape } from '../../motion/store';
import { ago } from '../../store';
import { StoneList } from './Panels';
import { AgentPicker, Prompt } from './Prompt';
import { inStyle, StyleStrip } from './Styles';

const IDEAS: Array<{ icon: IconName; name: string; words: string }> = [
  { icon: 'cube', name: 'Explain how it works', words: 'Explain in 45 seconds how ___ works, with a voice. Open it up and show what nobody can see, so well that people watch it to the end.' },
  { icon: 'globe', name: 'Introduce my app', words: 'A 30 second film that introduces https://___. First what hurts without it, as a picture nobody has seen before, then the real thing. Open it, use it and film that. A voice with dry humour, few big words.' },
  { icon: 'mic', name: 'Tell a story', words: 'A 30 second story about the first people who walked on the sea floor. Fast, with a voice, pictures popping up on every word.' },
  { icon: 'eye', name: 'Learn from a video', words: 'Watch the first 60 seconds of this and make me one in the same style about ___:\n' },
  { icon: 'scissors', name: 'Cut my footage', words: 'Cut the clips I added into a fast 30 second reel: best moments only, speed ramps, cuts on the beat, captions for what is said.' },
];

const stampOf = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

function FilmCard({ film }: { film: FilmSummary }) {
  const { open, forget } = useMotion.getState();
  return (
    <div className="m-card" onClick={() => void open(film.id)} title={film.path}>
      <div className="m-card-face" style={film.poster ? { backgroundImage: `url("${film.poster}")` } : undefined}>
        {film.poster ? null : <Ic name="motion" size={26} />}
        {film.duration ? <span>{stampOf(film.duration)}</span> : null}
      </div>
      <div className="m-card-foot">
        <b>{film.name}</b>
        <small>{ago(film.opened)}</small>
        <button
          title="Off this list. The folder stays where it is."
          onClick={(event) => {
            event.stopPropagation();
            void forget(film.id);
          }}
        >
          <Ic name="close" size={12} />
        </button>
      </div>
    </div>
  );
}

export function Home() {
  const films = useMotion((s) => s.films);
  const stones = useMotion((s) => s.stones);
  const opening = useMotion((s) => s.opening);
  const [words, setWords] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [shape, setShape] = useState<Shape>(SHAPES[0]);
  const [agent, setAgent] = useState<AgentId>('codex');
  const [style, setStyle] = useState<Technique | null>(null);
  const { make, openFolder } = useMotion.getState();
  const missing = stones.filter((stone) => stone.needed && stone.state !== 'ready');

  useEffect(() => {
    document.getElementById('m-new')?.focus();
    void window.rout.motion.preferred().then(setAgent).catch(() => undefined);
  }, []);

  const go = () => {
    const wish = words.trim() || (style && !attachments.length ? 'Ask me what the film should be about.' : 'Look at what I gave you and suggest what we could make of it.');
    void make(style ? `${wish}\n\n${inStyle(style)}` : wish, attachments, shape, agent);
  };

  return (
    <div className="m-home">
      <div className="m-home-in">
        <h1>What are we making?</h1>
        <Prompt
          big
          id="m-new"
          value={words}
          onChange={setWords}
          onSend={go}
          attachments={attachments}
          onAttach={(list) => setAttachments((now) => [...now, ...list].slice(0, 60))}
          onDetach={(key) => setAttachments((now) => now.filter((one) => one.key !== key))}
          placeholder="An idea, a link to a video you like, your footage, a website…"
          chip={
            style ? (
              <span className="m-file target">
                <Ic name="film" size={13} />
                <span>{style.title}</span>
                <button type="button" title="Not that style" onClick={() => setStyle(null)}>
                  <Ic name="close" size={11} />
                </button>
              </span>
            ) : null
          }
          foot={
            <>
              <AgentPicker agent={agent} onPick={setAgent} />
              <div className="m-seg" role="radiogroup" aria-label="Shape">
                {SHAPES.map((one) => (
                  <button type="button" key={one.id} role="radio" aria-checked={shape.id === one.id} title={one.hint} className={shape.id === one.id ? 'on' : ''} onClick={() => setShape(one)}>
                    <i className={one.id} />
                    {one.name}
                  </button>
                ))}
              </div>
            </>
          }
        />
        <div className="m-ideas">
          {IDEAS.map((idea) => (
            <button
              key={idea.name}
              onClick={() => {
                setWords(idea.words);
                requestAnimationFrame(() => {
                  const area = document.getElementById('m-new') as HTMLTextAreaElement | null;
                  const gap = idea.words.indexOf('___');
                  area?.focus();
                  area?.setSelectionRange(gap < 0 ? idea.words.length : gap, gap < 0 ? idea.words.length : gap + 3);
                });
              }}
            >
              <Ic name={idea.icon} size={15} />
              {idea.name}
            </button>
          ))}
        </div>
        <StyleStrip
          picked={style}
          onPick={(next) => {
            setStyle(next);
            document.getElementById('m-new')?.focus();
          }}
        />
        {missing.length ? (
          <div className="m-need glass">
            <b>Motion needs {missing.length === 1 ? 'one thing' : 'two things'} before it can draw</b>
            <StoneList stones={missing} />
          </div>
        ) : null}
        {films.length ? (
          <>
            <div className="m-home-line">
              <span>Films</span>
              <button className="m-link" onClick={() => void openFolder()}>
                <Ic name="folderOpen" size={14} /> Open a film folder
              </button>
            </div>
            <div className="m-cards">
              {films.map((film) => (
                <FilmCard key={film.id} film={film} />
              ))}
            </div>
          </>
        ) : (
          <button className="m-link m-alone" onClick={() => void openFolder()}>
            <Ic name="folderOpen" size={14} /> Open a film folder
          </button>
        )}
      </div>
      {opening ? <div className="m-opening"><i className="m-spin" /></div> : null}
    </div>
  );
}
