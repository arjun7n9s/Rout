// Motion: films made in conversation. This is the part the window talks to; the work is in the files next to it.
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import type { DirectorInfo, FilmState, FilmSummary, FirstCut, FilmView, MotionEvent, MotionItem, Speeds, Stone, Subject, Technique, TimelineEdit } from '../../shared/motion';
import type { Righted } from '../../shared/shot';
import type { AgentId } from '../../shared/types';
import { LAUNCH } from '../agents';
import { restBench } from './bench';
import { asScene, fitting, GROUPS, techniques, unlearn } from './craft';
import { balanced } from './desk';
import { Director } from './director';
import { engineReady, look, shrink, type Quality } from './engine';
import { Filming, subjects } from './filming';
import { Films, type Film } from './films';
import { asFilmed, filmedOf, rawsOf, remoment, respeed, rightOf, speedsOf, subjectOf } from './hands';
import { handOff } from './handoff';
import { writeFilm } from './master';
import { eyesOver } from './onlookers';
import { roughCut } from './rushes';
import { serveFilms } from './serve';
import { enterLibrary, getStone, lookAgain, onStones, stones, stopStone, toolsSize } from './stones';
import { followed, takeOf } from './takes';
import { tasteFile } from './tools';

interface Opened {
  film: FilmState;
  items: MotionItem[];
  director: DirectorInfo;
}

export function registerMotion(getWindow: () => BrowserWindow | null): { close: () => Promise<void> } {
  const emit = (event: MotionEvent): void => {
    const window = getWindow();
    if (window && !window.isDestroyed()) {
      window.webContents.send('motion:event', event);
    }
  };
  const films = new Films(emit);
  const directors = new Map<string, Director>();
  const exporting = new Map<string, AbortController>();
  const settingsFile = (): string => join(app.getPath('userData'), 'motion', 'settings.json');

  /** The agent of the last film, or one that's signed in. */
  const preferred = (): AgentId => {
    try {
      const last = (JSON.parse(readFileSync(settingsFile(), 'utf8')) as { agent?: AgentId }).agent;
      if (last && last in LAUNCH) {
        return last;
      }
    } catch {
      // Nothing chosen yet.
    }
    const home = homedir();
    return existsSync(join(home, '.codex', 'auth.json')) || !existsSync(join(home, '.claude', '.credentials.json')) ? 'codex' : 'claude-code';
  };

  serveFilms(films);
  onStones((list) => emit({ type: 'stones', stones: list }));

  const handle = <A extends unknown[], R>(name: string, work: (...args: A) => R | Promise<R>): void => {
    ipcMain.handle(`motion:${name}`, async (_event, ...args) => {
      try {
        return { ok: await work(...(args as A)) };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    });
  };

  const opened = async (film: Film): Promise<Opened> => {
    let director = directors.get(film.id);
    if (!director) {
      director = new Director(film, emit, preferred);
      directors.set(film.id, director);
      await director.load();
    }
    film.opened = Date.now();
    film.tell();
    director.tell();
    return { film: film.state(), items: director.items, director: director.now };
  };
  const directorOf = (id: string): Director => {
    const director = directors.get(id);
    if (!director) {
      throw new Error('That film is not open.');
    }
    return director;
  };

  handle('films', (): FilmSummary[] => films.list());
  handle('preferred', (): AgentId => preferred());
  handle('create', async (options: { name: string; width: number; height: number }) => opened(await films.create(options)));
  handle('open', async (id: string) => {
    const root = films.rootOf(id);
    if (!root) {
      throw new Error('That film is gone.');
    }
    return opened(await films.openAt(root));
  });
  handle('open-folder', async () => {
    const window = getWindow();
    const picked = window && (await dialog.showOpenDialog(window, { title: 'Open a film folder', properties: ['openDirectory'] }));
    return picked?.filePaths[0] ? opened(await films.openAt(picked.filePaths[0])) : null;
  });
  handle('open-path', async (path: string) => opened(await films.openAt(path)));
  handle('forget', async (id: string) => {
    await directors.get(id)?.close();
    directors.delete(id);
    await films.forget(id);
  });
  handle('rename', (id: string, name: string) => films.must(id).rename(name));

  handle('send', (id: string, text: string, files: string[], now: boolean) => directorOf(id).send(text, files, now));
  handle('stop', (id: string) => directorOf(id).stop());
  handle('warm', (id: string) => directorOf(id).warm());
  handle('pick', (id: string, item: string, option: string) => directorOf(id).pick(item, option));
  handle('restore', (id: string, item: string) => directorOf(id).restore(item));
  handle('clear', (id: string) => directorOf(id).clear());
  handle('choose', (id: string, option: string, value: string) => directorOf(id).choose(option, value));
  handle('agent', async (id: string, agent: AgentId) => {
    if (!(agent in LAUNCH)) {
      throw new Error('Rout doesn\'t know that agent.');
    }
    await directorOf(id).setAgent(agent);
    await mkdir(dirname(settingsFile()), { recursive: true });
    await writeFile(settingsFile(), JSON.stringify({ agent }));
  });

  ipcMain.on('motion:view', (_event, id: string, view: FilmView) => {
    const film = films.get(id);
    if (film && view && Number.isFinite(view.time)) {
      film.view = view;
    }
  });
  handle('edit', (id: string, edits: TimelineEdit[], label: string) => films.must(id).edit(edits, 'you', label));
  /** One click at the mixing desk. Gives back what was done, in a few words. */
  handle('mix', async (id: string): Promise<string> => {
    const film = films.must(id);
    const { seats, edits } = await balanced(film);
    if (!seats.length) {
      throw new Error('There is no sound in this film yet.');
    }
    if (edits.length) {
      await film.edit(edits, 'you', 'mixed the sound');
    }
    const voices = seats.filter(({ role }) => role === 'voice').length;
    return !edits.length ? 'The sound was mixed already' : voices && seats.some(({ role }) => role === 'music') ? 'Mixed. The music makes room for the voice' : 'Mixed. Everybody has their level';
  });
  handle('edit-text', (id: string, file: string, element: string, text: string) => films.must(id).editText(file, element, text));
  handle('step', (id: string, direction: -1 | 1) => films.must(id).step(direction));
  handle('bring', (id: string, paths: string[]) => films.must(id).bringIn(paths));
  handle('save-file', async (id: string, name: string, data: Uint8Array) => {
    const film = films.must(id);
    const rel = film.freeName(name);
    await mkdir(dirname(film.path(rel)), { recursive: true });
    await writeFile(film.path(rel), data);
    return rel;
  });
  handle('reveal', (id: string, rel: string) => films.must(id).reveal(rel));
  handle('play-file', (id: string, rel: string) => shell.openPath(films.must(id).path(rel)));

  /** Small pictures of the film for its timeline. Drawn once for every version of the film. */
  handle('stills', async (id: string, times: number[]) => {
    const film = films.must(id);
    if (!engineReady() || !film.timeline?.clips.length) {
      return [];
    }
    const mark = await film.fingerprint();
    const folder = film.own('stills', mark);
    const name = (time: number): string => `${Math.round(time * 1000)}.jpg`;
    const missing = times.filter((time) => !existsSync(join(folder, name(time))));
    if (missing.length) {
      const made = await look(film, { at: missing.slice(0, 48) });
      await Promise.all(made.stills.map((still, i) => shrink(still.path, join(folder, name(missing[i])), 288)));
      // Pictures of versions long gone.
      const old = (await readdir(film.own('stills'))).filter((one) => one !== mark);
      await Promise.all(old.slice(0, Math.max(0, old.length - 3)).map((one) => rm(film.own('stills', one), { recursive: true, force: true })));
    }
    return times.map((time) => (existsSync(join(folder, name(time))) ? `rout-film://${id}/.rout/stills/${mark}/${name(time)}` : null));
  });

  /** Where people look, all through the film as it is now. */
  handle('eyes', (id: string) => eyesOver(films.must(id)));

  /** What the panel for one clip needs: its pictures as they were filmed, its light measured, and other speeds for it. */
  handle('as-filmed', (id: string, clip: string, shares: number[]): Promise<string[]> => asFilmed(films.must(id), clip, shares.slice(0, 8)));
  handle('right-of', (id: string, clip: string): Promise<Righted> => rightOf(films.must(id), clip));
  handle('subject-of', (id: string, clip: string) => subjectOf(films.must(id), clip));
  handle('speeds-of', (id: string, clip: string) => speedsOf(films.must(id), clip));
  handle('filmed-of', (id: string, clip: string, src?: string) => filmedOf(films.must(id), clip, src));
  handle('raws-of', (id: string) => rawsOf(films.must(id)));
  /** A clip is made again once at a time: whoever changes their mind doesn't wait for the last idea. */
  const running = new Map<string, AbortController>();
  const again = async <T>(id: string, clip: string, work: (film: Film, signal: AbortSignal) => Promise<T>): Promise<T> => {
    const key = `${id}/${clip}`;
    running.get(key)?.abort();
    const stop = new AbortController();
    running.set(key, stop);
    try {
      return await work(films.must(id), stop.signal);
    } finally {
      if (running.get(key) === stop) {
        running.delete(key);
      }
    }
  };
  handle('respeed', (id: string, clip: string, wish: Speeds): Promise<string> => again(id, clip, (film, signal) => respeed(film, clip, wish, signal)));
  handle('remoment', (id: string, clip: string, moment: { src: string; from: number }): Promise<void> => again(id, clip, (film, signal) => remoment(film, clip, moment, signal)));
  handle('stop-respeed', (id: string, clip: string) => running.get(`${id}/${clip}`)?.abort());

  /** One film is written once at a time, and can be stopped. */
  const writing = async (id: string, what: string, write: (film: Film, progress: (share: number) => void, signal: AbortSignal) => Promise<string>): Promise<string> => {
    const film = films.must(id);
    if (exporting.has(id)) {
      throw new Error('This film is being written already.');
    }
    const stop = new AbortController();
    exporting.set(id, stop);
    emit({ type: 'export', film: id, progress: 0 });
    try {
      return await write(film, (share) => emit({ type: 'export', film: id, progress: share }), stop.signal);
    } catch (error) {
      if (!stop.signal.aborted) {
        directors.get(id)?.note(`${what} couldn't be written. ${error instanceof Error ? error.message : String(error)}`, 'bad');
      }
      throw error;
    } finally {
      exporting.delete(id);
      emit({ type: 'export', film: id, progress: null });
    }
  };
  handle('export', (id: string, options: { quality: Quality; resolution?: string; fps?: number }) =>
    writing(id, 'The video', async (film, progress, signal) => {
      const made = await writeFilm(film, options, progress, signal);
      directors.get(id)?.movie(made);
      return made.rel;
    }),
  );
  handle('hand-off', (id: string, options: { resolution?: string; fps?: number }) =>
    writing(id, 'The folder for the other program', async (film, progress, signal) => {
      const made = await handOff(film, options, progress, signal);
      directors.get(id)?.note(`Ready for DaVinci Resolve and Premiere: ${made.rel}. The picture is cut into its scenes, and the sound lies on its own tracks.`, 'good');
      film.reveal(made.rel);
      return made.rel;
    }),
  );
  handle('stop-export', (id: string) => exporting.get(id)?.abort());

  /** Raw footage becomes a first cut, by itself: the person takes it from there, or the agent does. */
  const cutting = new Map<string, AbortController>();
  handle('first-cut', async (id: string, wish: FirstCut): Promise<number> => {
    const film = films.must(id);
    if (cutting.has(id)) {
      throw new Error('A first cut is being made already.');
    }
    const stop = new AbortController();
    cutting.set(id, stop);
    try {
      const made = await roughCut(film, wish, 'you', (share, words) => emit({ type: 'cutting', film: id, share, words }), stop.signal);
      const clips = new Set(made.shots.map(({ rel }) => rel)).size;
      directors.get(id)?.note(`A first cut: ${made.shots.length} shots from ${clips} clips, ${Math.round(made.seconds)} s${made.bpm ? `, on the beat at ${Math.round(made.bpm)} bpm` : ''}. Drag and trim the shots, or say what should change.`, 'good');
      return made.start;
    } finally {
      cutting.delete(id);
      emit({ type: 'cutting', film: id, share: null, words: '' });
    }
  });
  handle('stop-cutting', (id: string) => cutting.get(id)?.abort());

  /** One window is filmed at a time. */
  let filming: Filming | null = null;
  handle('subjects', (): Promise<Subject[]> => subjects());
  handle('film-window', async (id: string, subject: Subject, talk?: boolean): Promise<string | null> => {
    const film = films.must(id);
    if (filming) {
      throw new Error('Rout is filming already.');
    }
    filming = new Filming(film, (state) => emit({ type: 'filming', film: id, ...state }), talk);
    try {
      const take = await filming.take(subject);
      if (take) {
        const clicks = take.done.filter((one) => one.do === 'click').length;
        film.byHand.push(`filmed ${take.of} while they used it: ${take.rel}, ${take.seconds} s, ${clicks} clicks. Look at the file to know what was done in it and when`);
        directors.get(id)?.took(take);
      }
      return take?.rel ?? null;
    } finally {
      filming = null;
      emit({ type: 'filming', film: id, state: 'off' });
      const window = getWindow();
      if (window && !window.isDestroyed() && !process.env.ROUT_TEST) {
        window.show();
        window.focus();
      }
    }
  });
  handle('heard', (at: number, data: Uint8Array) => filming?.heard(at, data));
  handle('stop-filming', (giveUp?: boolean) => (giveUp ? filming?.giveUp() : filming?.end()));
  /** A scene that goes after what was done in a recording, put into the film. */
  handle('follow', async (id: string, rel: string, start?: number) => {
    const film = films.must(id);
    const take = await takeOf(film, rel);
    if (!take) {
      throw new Error('Rout doesn\'t know what was done in that one.');
    }
    const stem = basename(rel, extname(rel)).replace(/[^a-z0-9]+/gi, '-').replace(/^[^a-z]+|-+$/gi, '') || 'take';
    let name = stem;
    for (let n = 2; existsSync(film.path(`compositions/${name}.html`)) || film.timeline?.clips.some((clip) => clip.src === `compositions/${name}.html`); n++) {
      name = `${stem}-${n}`;
    }
    const src = `compositions/${name}.html`;
    await mkdir(film.path('compositions'), { recursive: true });
    await writeFile(film.path(src), followed(take, name, film.timeline ?? { width: 1920, height: 1080 }));
    const at = start ?? film.timeline?.duration ?? 0;
    const voice = take.voice && existsSync(film.path(take.voice)) ? [{ op: 'add' as const, src: take.voice, start: at, duration: take.seconds }] : [];
    await film.edit([{ op: 'add', src, start: at, duration: take.seconds }, ...voice], 'you', `put ${name} in the film, a scene that follows ${rel}`);
    directors.get(id)?.follows(rel);
  });

  handle('techniques', async (): Promise<{ groups: Record<string, string>; list: Technique[] }> => ({ groups: GROUPS, list: await techniques() }));
  handle('fitting', async (words: string): Promise<string[]> => (await fitting(words, { count: 40 })).map(({ one }) => one.id));
  handle('unlearn', (id: string) => unlearn(id));
  /** By hand: a technique's scene goes into the film as it is, to be changed there. */
  handle('place-technique', async (id: string, technique: string, start: number) => {
    const film = films.must(id);
    let name = technique;
    for (let n = 2; existsSync(film.path(`compositions/${name}.html`)); n++) {
      name = `${technique}-${n}`;
    }
    const { html } = await asScene(film, technique, name);
    const src = `compositions/${name}.html`;
    await mkdir(film.path('compositions'), { recursive: true });
    await writeFile(film.path(src), html);
    const duration = Number(/data-duration="([\d.]+)"/.exec(html)?.[1]) || 3;
    await film.edit([{ op: 'add', src, start, duration }], 'you', `put ${name} at ${start.toFixed(2)} s`);
  });
  handle('stones', (): Promise<Stone[]> => stones());
  handle('get-stone', (id: string) => getStone(id));
  handle('stop-stone', (id: string) => stopStone(id));
  handle('enter-library', (id: string, value: string) => enterLibrary(id, value));
  handle('look-again', () => lookAgain());
  handle('tools-size', () => toolsSize());
  handle('taste', async (words?: string) => {
    if (typeof words === 'string') {
      await mkdir(dirname(tasteFile()), { recursive: true });
      await writeFile(tasteFile(), words);
    }
    return readFile(tasteFile(), 'utf8').catch(() => '');
  });

  return {
    close: async () => {
      [...exporting.values(), ...cutting.values()].forEach((stop) => stop.abort());
      await Promise.all([...directors.values()].map((director) => director.close()));
      films.closeAll();
      restBench();
    },
  };
}
