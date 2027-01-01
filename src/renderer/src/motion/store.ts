// What the Motion screen knows: the films, the open one, its chat, its agent, and the tools it works with. The main
// process has the truth; this is its picture of it.
import { create } from 'zustand';
import type { DirectorInfo, EyeTrack, FilmingState, FilmState, FilmSummary, MotionEvent, MotionItem, Speeds, Stone, Subject, TimelineEdit, ViewTarget } from '@shared/motion';
import type { AgentId } from '@shared/types';
import { useStore } from '../store';
import { clock } from './clock';

export type SideTab = 'chat' | 'media' | 'moves' | 'tools' | 'shot';
/** What the panel for one clip is open at. */
export type ShotPart = 'moment' | 'camera' | 'look' | 'speed' | 'join';

export interface Shape {
  id: 'wide' | 'tall' | 'square';
  name: string;
  hint: string;
  width: number;
  height: number;
}

export const SHAPES: Shape[] = [
  { id: 'wide', name: '16:9', hint: 'YouTube, screens', width: 1920, height: 1080 },
  { id: 'tall', name: '9:16', hint: 'Shorts, Reels, TikTok', width: 1080, height: 1920 },
  { id: 'square', name: '1:1', hint: 'Feeds', width: 1080, height: 1080 },
];

/** Something to send along: a file on this computer, or a picture that's only on the clipboard. */
export interface Attachment {
  key: string;
  name: string;
  path?: string;
  data?: Blob;
  preview?: string;
}

interface MotionStore {
  started: boolean;
  films: FilmSummary[];
  film: FilmState | null;
  opening: boolean;
  items: MotionItem[];
  director: DirectorInfo | null;
  /** Films an agent is working on, and films with a question nobody has answered: open or not. */
  working: string[];
  waiting: string[];
  /** How far the video being written is, 0 to 1. */
  exporting: number | null;
  stones: Stone[];
  /** The choice of windows is open, and what goes on once one was picked. */
  choosing: boolean;
  filming: FilmingState | null;
  /** How far a first cut is, 0 to 1, and what it's at. */
  cutting: { share: number; words: string } | null;
  side: SideTab;
  shotPart: ShotPart;
  /** Clips that are being made again at another speed. */
  remaking: string[];
  target: ViewTarget | null;
  selected: string | null;
  draft: string;
  attachments: Attachment[];
  /** A picture from the chat, large. */
  lightbox: { pictures: string[]; index: number } | null;
  /** Where the agent looked last, for a moment. */
  glance: { time: number; at: number } | null;
  /** The film as it was in this state, while someone holds the compare button. */
  past: string | null;
  /** Where people look in the open film, while somebody wants to see that. */
  eyes: EyeTrack | null;
  start: () => void;
  open: (id: string) => Promise<void>;
  openPath: (path: string) => Promise<void>;
  openFolder: () => Promise<void>;
  leave: () => void;
  make: (words: string, attachments: Attachment[], shape: Shape, agent: AgentId | null) => Promise<void>;
  forget: (id: string) => Promise<void>;
  send: (words?: string) => Promise<void>;
  edit: (edits: TimelineEdit[], label: string) => Promise<boolean>;
  choose: (open: boolean) => void;
  /** Films a window until somebody stops it. talk: with what is said meanwhile. */
  record: (film: string, subject: Subject, talk: boolean) => Promise<void>;
  stopFilming: () => void;
  /** Puts a file of the film into the next message. */
  mention: (film: FilmState, name: string) => void;
  setSide: (side: SideTab) => void;
  /** Opens the panel for a clip. */
  shape: (clip: string, part: ShotPart) => void;
  respeed: (clip: string, wish: Speeds) => Promise<void>;
  remoment: (clip: string, moment: { src: string; from: number }) => Promise<void>;
  setTarget: (target: ViewTarget | null) => void;
  select: (id: string | null) => void;
  setDraft: (draft: string) => void;
  attach: (list: Attachment[]) => void;
  detach: (key: string) => void;
  show: (pictures: string[], index: number) => void;
  hide: () => void;
  compare: (state: string | null) => void;
}

const motion = () => window.rout.motion;
const complain = (error: unknown) => useStore.getState().showToast(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(error));

/** A picture or a video of the open film, for the page. */
export const filmFile = (film: { id: string }, rel: string): string => `rout-film://${film.id}/${rel.split('/').map(encodeURIComponent).join('/')}`;

/** "Make a 30 second film about the first divers" is a film called "The first divers". */
export function nameFrom(words: string): string {
  const line = words.split(/[\n.!?]\s/)[0].replace(/https?:\/\/\S+/g, '').trim();
  // What to do with a video isn't what the film is about; the agent finds a name once it knows.
  if (/\b(watch|learn|same style|in the style)\b/i.test(line)) {
    return 'New film';
  }
  const about = /\b(?:about|on|for|of|explaining|showing|how)\b\s+(.+)$/i.exec(line)?.[1] ?? line.replace(/^(please\s+)?(can you\s+)?(make|create|build|edit|do|give me|i want|i need)\s+(me\s+)?(a|an|the|my|some)?\s*/i, '');
  const short = about.replace(/^(a|an|the|my|our)\s+/i, '').split(/\s+/).slice(0, 5).join(' ').replace(/[.,;:\-–]+$/, '').trim();
  return short ? short[0].toUpperCase() + short.slice(1) : 'New film';
}

function put(items: MotionItem[], item: MotionItem): MotionItem[] {
  const at = items.findIndex((one) => one.id === item.id);
  return at < 0 ? [...items, item] : items.map((one, i) => (i === at ? item : one));
}

/** What is said while a window is filmed. */
let voice: { end: () => void } | null = null;
async function listen(): Promise<{ end: () => void }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 160_000 });
  const parts: Blob[] = [];
  let began = 0;
  recorder.onstart = () => {
    began = performance.timeOrigin + performance.now();
  };
  recorder.ondataavailable = ({ data }) => parts.push(data);
  recorder.onstop = () => {
    stream.getTracks().forEach((track) => track.stop());
    void new Blob(parts).arrayBuffer().then((data) => window.rout.motion.heard(began, new Uint8Array(data)));
  };
  recorder.start();
  return { end: () => recorder.state === 'inactive' || recorder.stop() };
}

const without = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((one) => one !== id) : list);
const withIt = (list: string[], id: string): string[] => (list.includes(id) ? list : [...list, id]);

export const useMotion = create<MotionStore>()((set, get) => {
  /** Films take minutes, and people are elsewhere meanwhile. */
  const call = (id: string, words: string): void => {
    const main = useStore.getState();
    const film = get().films.find((one) => one.id === id);
    if (!film) {
      return;
    }
    const go = () => {
      main.setMode('motion');
      void get().open(id);
    };
    void window.rout.win.isFocused().then((focused) => {
      if (!focused && main.ui.settings.notify && typeof Notification !== 'undefined') {
        const note = new Notification(film.name, { body: words });
        note.onclick = () => {
          window.rout.win.focus();
          go();
        };
      } else if (focused && (useStore.getState().ui.mode !== 'motion' || get().film?.id !== id)) {
        main.showToast(`${film.name}: ${words}`);
      }
    });
  };

  /** What goes on in every film, not only in the open one. */
  const follow = (event: MotionEvent): void => {
    const { working, waiting } = get();
    if (event.type === 'director') {
      const busy = event.info.state === 'working';
      if (!busy && working.includes(event.film) && !waiting.includes(event.film)) {
        call(event.film, 'ready to watch');
      }
      set({ working: busy ? withIt(working, event.film) : without(working, event.film) });
    } else if (event.type === 'item' && (event.item.type === 'choice' || event.item.type === 'permission')) {
      if (!event.item.picked && !waiting.includes(event.film)) {
        call(event.film, 'has a question for you');
      }
      set({ waiting: event.item.picked ? without(waiting, event.film) : withIt(waiting, event.film) });
    } else if (event.type === 'item' && event.item.type === 'you') {
      set({ waiting: without(waiting, event.film) });
    }
  };

  const onEvent = (event: MotionEvent): void => {
    follow(event);
    const { film } = get();
    switch (event.type) {
      case 'films':
        set({ films: event.films });
        return;
      case 'film':
        set((s) => ({
          films: s.films.some((one) => one.id === event.film.id) ? s.films.map((one) => (one.id === event.film.id ? { ...one, name: event.film.name, duration: event.film.duration, poster: event.film.poster, opened: event.film.opened } : one)) : [event.film, ...s.films],
          ...(film?.id === event.film.id ? { film: event.film, target: event.film.version === film.version ? s.target : null } : {}),
        }));
        return;
      case 'stones':
        set({ stones: event.stones });
        return;
      case 'filming':
        set({ filming: event.state === 'off' ? null : event });
        if (event.state === 'after') {
          voice?.end();
        }
        return;
      default:
    }
    if (!film || event.film !== film.id) {
      return;
    }
    if (event.type === 'item') {
      set((s) => ({ items: put(s.items, event.item) }));
    } else if (event.type === 'items') {
      set({ items: event.items });
    } else if (event.type === 'delta') {
      set((s) => ({ items: s.items.map((item) => (item.id === event.id && (item.type === 'agent' || item.type === 'thought') ? { ...item, text: item.text + event.text } : item)) }));
    } else if (event.type === 'director') {
      set({ director: event.info });
    } else if (event.type === 'export') {
      set({ exporting: event.progress });
    } else if (event.type === 'cutting') {
      set({ cutting: event.share === null ? null : { share: event.share, words: event.words } });
    } else if (event.type === 'seek') {
      set({ glance: { time: event.time, at: Date.now() } });
      clock.follow(event.time);
    }
  };

  const take = (opened: { film: FilmState; items: MotionItem[]; director: DirectorInfo } | null): void => {
    if (!opened) {
      set({ opening: false });
      return;
    }
    clock.reset();
    set({ film: opened.film, items: opened.items, director: opened.director, opening: false, target: null, selected: null, exporting: null, cutting: null, past: null, eyes: null, side: 'chat', draft: '', attachments: [] });
    useStore.getState().setMotion({ film: opened.film.id });
    void motion().warm(opened.film.id);
  };

  /** Files as paths the main process can take. A pasted picture becomes a file of the film first. */
  const settle = async (film: FilmState, list: Attachment[]): Promise<string[]> => {
    const paths: string[] = [];
    for (const one of list) {
      if (one.path) {
        paths.push(one.path);
      } else if (one.data) {
        const rel = await motion().saveFile(film.id, one.name, new Uint8Array(await one.data.arrayBuffer()));
        paths.push(`${film.path}/${rel}`);
      }
    }
    return paths;
  };

  /** A clip gets another file, which takes a moment. The timeline shows it. */
  const remake = async (clip: string, work: (film: string) => Promise<void>): Promise<void> => {
    const { film } = get();
    if (!film) {
      return;
    }
    set((s) => ({ remaking: withIt(s.remaking, clip) }));
    try {
      await work(film.id);
    } catch (error) {
      if (!/stopped/i.test(String(error))) {
        complain(error);
      }
    } finally {
      set((s) => ({ remaking: without(s.remaking, clip) }));
    }
  };

  return {
    started: false,
    films: [],
    film: null,
    opening: false,
    items: [],
    director: null,
    working: [],
    waiting: [],
    exporting: null,
    stones: [],
    choosing: false,
    filming: null,
    cutting: null,
    side: 'chat',
    shotPart: 'camera',
    remaking: [],
    target: null,
    selected: null,
    draft: '',
    attachments: [],
    lightbox: null,
    glance: null,
    past: null,
    eyes: null,

    start: () => {
      if (get().started) {
        return;
      }
      set({ started: true });
      motion().onEvent(onEvent);
      window.addEventListener('rout:films', () => get().leave());
      window.addEventListener('rout:film-reload', () => {
        const { film } = get();
        if (film) {
          set({ film: { ...film, version: film.version + 0.001 } });
        }
      });
      void motion().films().then((films) => {
        set({ films });
        const last = useStore.getState().ui.motion.film;
        if (last && !get().film && films.some((one) => one.id === last)) {
          void get().open(last);
        }
      });
      void motion().stones().then((stones) => set({ stones }));
    },

    open: async (id) => {
      if (get().film?.id === id) {
        return;
      }
      set({ opening: true });
      try {
        take(await motion().open(id));
      } catch (error) {
        set({ opening: false });
        useStore.getState().setMotion({ film: null });
        complain(error);
      }
    },
    openPath: async (path) => {
      set({ opening: true });
      try {
        take(await motion().openPath(path));
      } catch (error) {
        set({ opening: false });
        complain(error);
      }
    },
    openFolder: async () => {
      try {
        const opened = await motion().openFolder();
        if (opened) {
          take(opened);
        }
      } catch (error) {
        complain(error);
      }
    },
    leave: () => {
      clock.reset();
      set({ film: null, items: [], director: null, target: null, selected: null, past: null, eyes: null });
      useStore.getState().setMotion({ film: null });
      void motion().films().then((films) => set({ films }));
    },

    make: async (words, attachments, shape, agent) => {
      set({ opening: true });
      try {
        const opened = await motion().create({ name: nameFrom(words), width: shape.width, height: shape.height });
        if (agent && agent !== opened.director.agent) {
          await motion().agent(opened.film.id, agent);
        }
        take(opened);
        await motion().send(opened.film.id, words, await settle(opened.film, attachments), false);
      } catch (error) {
        set({ opening: false });
        complain(error);
      }
    },
    forget: async (id) => {
      if (get().film?.id === id) {
        get().leave();
      }
      await motion().forget(id).catch(complain);
    },

    send: async (words) => {
      const { film, draft, attachments } = get();
      const text = (words ?? draft).trim();
      if (!film || (!text && !attachments.length)) {
        return;
      }
      if (words === undefined) {
        set({ draft: '', attachments: [] });
      }
      try {
        clock.tell(film.id, true);
        await motion().send(film.id, text, words === undefined ? await settle(film, attachments) : [], true);
        set({ target: null });
        clock.tell(film.id, true);
      } catch (error) {
        set({ draft: text, attachments });
        complain(error);
      }
    },

    edit: async (edits, label) => {
      const { film } = get();
      if (!film) {
        return false;
      }
      try {
        await motion().edit(film.id, edits, label);
        return true;
      } catch (error) {
        complain(error);
        return false;
      }
    },

    choose: (choosing) => set({ choosing }),
    record: async (id, subject, talk) => {
      if (get().filming) {
        return;
      }
      try {
        voice = talk ? await listen() : null;
      } catch {
        complain(new Error('There is no microphone Rout may use. It films without your voice.'));
        voice = null;
      }
      set({ filming: { state: 'soon', name: subject.app || subject.name } });
      try {
        const rel = await motion().filmWindow(id, subject, Boolean(voice));
        if (rel) {
          set({ side: 'chat' });
          // The director asked to be shown something: this is the answer.
          const asked = get().items.findLast((item) => item.type === 'choice' || item.type === 'you');
          const { film } = get();
          if (film?.id === id && asked?.type === 'choice' && asked.film) {
            await motion().send(id, 'Here it is.', [`${film.path}/${rel}`], true);
          }
        }
      } catch (error) {
        complain(error);
      } finally {
        voice?.end();
        voice = null;
        set({ filming: null });
      }
    },
    stopFilming: () => void motion().stopFilming().catch(complain),
    mention: (film, name) => {
      get().attach([{ key: `m${name}`, name, path: `${film.path}/assets/${name}` }]);
      set({ side: 'chat' });
      setTimeout(() => document.getElementById('m-say')?.focus(), 30);
    },

    setSide: (side) => set({ side }),
    shape: (id, shotPart) => {
      const clip = get().film?.timeline?.clips.find((one) => one.id === id);
      // The picture shows what is worked on.
      if (clip && (shotPart === 'join' || clock.time < clip.start || clock.time > clip.start + clip.duration - 0.03)) {
        clock.seek(shotPart === 'join' ? clip.start + 0.02 : clip.start + clip.duration / 2);
      }
      set({ selected: id, side: 'shot', shotPart });
    },
    respeed: (clip, wish) => remake(clip, async (film) => useStore.getState().showToast(await motion().respeed(film, clip, wish))),
    remoment: (clip, moment) => remake(clip, (film) => motion().remoment(film, clip, moment)),
    setTarget: (target) => set({ target }),
    select: (selected) => set({ selected }),
    setDraft: (draft) => set({ draft }),
    attach: (list) => set((s) => ({ attachments: [...s.attachments, ...list.filter((one) => !one.path || !s.attachments.some((other) => other.path === one.path))].slice(0, 60) })),
    detach: (key) => set((s) => ({ attachments: s.attachments.filter((one) => one.key !== key) })),
    show: (pictures, index) => set({ lightbox: { pictures, index } }),
    hide: () => set({ lightbox: null }),
    compare: (past) => set({ past }),
  };
});

let nextKey = 1;

/** Dropped, picked or pasted files as attachments. */
export function attachmentsFrom(files: Iterable<File>): Attachment[] {
  return [...files].map((file) => {
    const path = window.rout.shelf.pathFor(file) || undefined;
    const picture = file.type.startsWith('image/');
    return {
      key: `a${nextKey++}`,
      name: file.name && file.name !== 'image.png' ? file.name : `pasted-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.png`,
      ...(path ? { path } : { data: file }),
      ...(picture ? { preview: URL.createObjectURL(file) } : {}),
    };
  });
}

export const complainInMotion = complain;
