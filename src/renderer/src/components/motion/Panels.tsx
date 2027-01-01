// The other two sides of the pane next to the film: its material, and the tools Motion works with.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FilmAsset, FilmState, Stone } from '@shared/motion';
import { Ic, type IconName } from '../../icons';
import { useStore } from '../../store';
import { clock } from '../../motion/clock';
import { attachmentsFrom, complainInMotion, filmFile, useMotion } from '../../motion/store';
import { FilmingButton } from './Filming';
import { FirstCut } from './FirstCut';

const size = (bytes: number): string => (bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);
const nameOf = (path: string): string => path.replace(/^.*\//, '');

function AssetTile({ film, asset }: { film: FilmState; asset: FilmAsset }) {
  const [playing, setPlaying] = useState(false);
  const player = useRef<HTMLAudioElement | HTMLVideoElement>(null);
  const src = filmFile(film, asset.path);
  const used = film.timeline?.clips.some((clip) => clip.src === asset.path);
  const put = () => void useMotion.getState().edit([{ op: 'add', src: asset.path, start: Math.round(clock.time * 100) / 100 }], `put ${nameOf(asset.path)} at ${clock.time.toFixed(2)} s`);
  return (
    <div
      className={`m-asset ${asset.kind}`}
      draggable={asset.kind !== 'font'}
      title={[nameOf(asset.path), size(asset.size), asset.credit].filter(Boolean).join('\n')}
      onDragStart={(event) => {
        event.dataTransfer.setData('text/rout-asset', asset.path);
        event.dataTransfer.effectAllowed = 'copy';
      }}
    >
      <button
        className="m-asset-face"
        onClick={() => {
          if (asset.kind === 'image') {
            useMotion.getState().show([asset.path], 0);
          } else if (player.current) {
            if (playing) {
              player.current.pause();
            } else {
              void player.current.play();
            }
          }
        }}
      >
        {asset.kind === 'image' ? (
          <img src={src} alt="" loading="lazy" draggable={false} />
        ) : asset.kind === 'video' ? (
          <video ref={player as React.RefObject<HTMLVideoElement>} src={`${src}#t=0.4`} preload="metadata" playsInline onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
        ) : asset.kind === 'audio' ? (
          <>
            <Ic name={playing ? 'pause' : 'play'} size={18} />
            <audio ref={player as React.RefObject<HTMLAudioElement>} src={src} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
          </>
        ) : (
          <Ic name="lines" size={18} />
        )}
      </button>
      <div className="m-asset-foot">
        <span>{nameOf(asset.path)}</span>
        {used ? <i title="On the timeline" /> : null}
        {asset.kind !== 'font' ? (
          <button title="Put it on the timeline, at the playhead" onClick={put}>
            <Ic name="plus" size={14} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

const KINDS: Array<{ id: FilmAsset['kind'] | 'all'; name: string }> = [
  { id: 'all', name: 'All' },
  { id: 'image', name: 'Pictures' },
  { id: 'video', name: 'Footage' },
  { id: 'audio', name: 'Sound' },
  { id: 'font', name: 'Fonts' },
];

export function Media({ film }: { film: FilmState }) {
  const [kind, setKind] = useState<FilmAsset['kind'] | 'all'>('all');
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const useful = useMemo(() => film.assets.filter((asset) => !/^assets\/(vendor|3d|cut)\//.test(asset.path) && !(asset.kind === 'font' && !/\/0\.woff2$|^assets\/[^/]+$/.test(asset.path))), [film.assets]);
  const shown = useful.filter((asset) => kind === 'all' || asset.kind === kind);
  const bring = async (files: Iterable<File>) => {
    try {
      for (const one of attachmentsFrom(files)) {
        if (one.path) {
          await window.rout.motion.bring(film.id, [one.path]);
        } else if (one.data) {
          await window.rout.motion.saveFile(film.id, one.name, new Uint8Array(await one.data.arrayBuffer()));
        }
      }
    } catch (error) {
      complainInMotion(error);
    }
  };
  return (
    <div
      className={`m-media ${over ? 'over' : ''}`}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setOver(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOver(false);
        }
      }}
      onDrop={(event) => {
        setOver(false);
        if (event.dataTransfer.files.length) {
          event.preventDefault();
          void bring(event.dataTransfer.files);
        }
      }}
    >
      <div className="m-kinds">
        {KINDS.filter((one) => one.id === 'all' || useful.some((asset) => asset.kind === one.id)).map((one) => (
          <button key={one.id} className={kind === one.id ? 'on' : ''} onClick={() => setKind(one.id)}>
            {one.name}
          </button>
        ))}
        <span className="grow" />
        <FilmingButton />
        <button className="chip-btn" onClick={() => picker.current?.click()}>
          <Ic name="plus" size={13} />
          Add files
        </button>
        <input ref={picker} type="file" multiple hidden onChange={(event) => { void bring([...(event.target.files ?? [])]); event.target.value = ''; }} />
      </div>
      <FirstCut film={film} />
      {shown.length ? (
        <div className="m-assets">
          {shown.map((asset) => (
            <AssetTile key={asset.path} film={film} asset={asset} />
          ))}
        </div>
      ) : (
        <div className="m-hello">
          <b>No material yet</b>
          <p>Drop pictures, footage and sound here, or film a window while you use it. What the agent finds and makes lands here too, with where it came from.</p>
        </div>
      )}
      <button className="m-link" onClick={() => void window.rout.motion.reveal(film.id)}>
        <Ic name="explorer" size={14} /> Open the film's folder
      </button>
    </div>
  );
}

const STONE_ICONS: Record<string, IconName> = { engine: 'motion', ffmpeg: 'film', cutout: 'cutout', voice: 'mic', ears: 'ear', 'ears-all': 'ear', depth: 'cube', watch: 'eye', eyes: 'eye', sense: 'eye', shapes: 'cube', props: 'cube', blender: 'cube', 'library-pixabay': 'image', 'library-pexels': 'image', 'library-openverse': 'image' };

/** What a library wants to know before it opens: a key, or an address it can write to. */
function LibraryDoor({ stone, wants, close }: { stone: Stone; wants: NonNullable<Stone['wants']>; close: () => void }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const enter = async () => {
    setBusy(true);
    await window.rout.motion.enterLibrary(stone.id, value).then(close).catch(complainInMotion);
    setBusy(false);
  };
  return (
    <form
      className="m-door"
      onSubmit={(event) => {
        event.preventDefault();
        void enter();
      }}
    >
      <input autoFocus type={wants.what === 'email' ? 'email' : 'password'} value={value} placeholder={wants.what === 'email' ? 'you@example.com' : 'Paste the key'} onChange={(event) => setValue(event.target.value)} />
      <button className="btn small primary" type="submit" disabled={!value.trim() || busy}>
        {busy ? 'Asking' : wants.what === 'email' ? 'Sign up' : 'Keep'}
      </button>
      <a onClick={() => useStore.getState().newTab(wants.where)}>{wants.what === 'email' ? 'How this works' : 'Where the key is'}</a>
    </form>
  );
}

function StoneRow({ stone }: { stone: Stone }) {
  const getting = stone.state === 'getting';
  const can = Boolean(stone.megabytes);
  const [door, setDoor] = useState(false);
  return (
    <div className={`m-stone ${stone.state}`}>
      <span className="m-stone-icon">
        <Ic name={STONE_ICONS[stone.id] ?? 'palette'} size={17} />
      </span>
      <div>
        <b>
          {stone.name}
          {stone.needed && stone.state !== 'ready' ? <em>needed</em> : null}
        </b>
        <p>{stone.what}</p>
        {stone.detail ? <small className={stone.state === 'failed' ? 'bad' : ''}>{stone.detail}</small> : null}
        {getting ? (
          <span className="m-bar">
            <i style={{ width: `${Math.round((stone.progress ?? 0) * 100)}%` }} />
          </span>
        ) : null}
        {door && stone.wants ? <LibraryDoor stone={stone} wants={stone.wants} close={() => setDoor(false)} /> : null}
      </div>
      {stone.wants && stone.state === 'ready' ? (
        <button className="btn small" title="Forget the key" onClick={() => void window.rout.motion.enterLibrary(stone.id, '').catch(complainInMotion)}>
          Forget
        </button>
      ) : stone.wants ? (
        <button className="btn small" onClick={() => setDoor(!door)}>
          {stone.wants.what === 'email' ? 'Sign up' : 'Add a key'}
        </button>
      ) : stone.state === 'ready' ? (
        <span className="m-ready" title="Ready">
          <Ic name="check" size={14} />
        </span>
      ) : getting ? (
        <button className="btn small" onClick={() => void window.rout.motion.stopStone(stone.id)}>
          Stop
        </button>
      ) : can ? (
        <button className="btn small" onClick={() => void window.rout.motion.getStone(stone.id).catch(complainInMotion)}>
          Get · {stone.megabytes} MB
        </button>
      ) : stone.id.startsWith('paint-') && /signed out/.test(stone.detail) ? (
        <button className="btn small" onClick={() => useStore.getState().loginTerminal(stone.id.slice(6) as 'codex')}>
          Sign in
        </button>
      ) : null}
    </div>
  );
}

export function StoneList({ stones }: { stones: Stone[] }) {
  return (
    <>
      {stones.map((stone) => (
        <StoneRow key={stone.id} stone={stone} />
      ))}
    </>
  );
}

export function ToolShelf() {
  const stones = useMotion((s) => s.stones);
  const [taste, setTaste] = useState<string | null>(null);
  const [saved, setSaved] = useState('');
  useEffect(() => {
    void window.rout.motion.taste().then((words) => {
      setTaste(words);
      setSaved(words);
    });
  }, []);
  const missing = stones.filter((stone) => stone.state !== 'ready' && stone.state !== 'getting' && stone.megabytes);
  return (
    <div className="m-tools">
      <div className="m-tools-head">
        <span>What the agent can reach for. It all runs on this computer, except painting and the sound studio: those go through your own accounts.</span>
        <button className="tool-btn" title="Look again" onClick={() => void window.rout.motion.lookAgain().then((list) => useMotion.setState({ stones: list }))}>
          <Ic name="reload" size={15} />
        </button>
      </div>
      {missing.length > 1 ? (
        <button className="btn m-all" onClick={() => missing.forEach((stone) => void window.rout.motion.getStone(stone.id).catch(complainInMotion))}>
          <Ic name="gem" size={15} />
          Get them all · {missing.reduce((sum, stone) => sum + (stone.megabytes ?? 0), 0)} MB
        </button>
      ) : null}
      <StoneList stones={stones} />
      <div className="m-taste">
        <b>What it remembers about your taste</b>
        <p>Rout adds a line when you correct it. Every film starts from here.</p>
        <textarea value={taste ?? ''} placeholder="Nothing yet. You can also write it yourself: “no fades, big type, always my logo at the end”." onChange={(event) => setTaste(event.target.value)} />
        {taste !== null && taste !== saved ? (
          <button className="btn small primary" onClick={() => void window.rout.motion.taste(taste).then(setSaved)}>
            Keep
          </button>
        ) : null}
      </div>
    </div>
  );
}
