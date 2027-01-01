// Types Motion shares between the main process, the preload bridge and the window.
import type { CameraMove, JoinKind, Look, ShotPlan, Side } from './shot';
import type { AgentId } from './types';

export type ClipKind = 'scene' | 'graphic' | 'video' | 'image' | 'audio';

/** What happens to a sound, the way a person says it. The curves and effects that do it are worked out from this. */
export interface SoundPlan {
  /** The part it plays. Only a voice makes others step back. */
  role?: 'voice' | 'music' | 'effect' | 'place';
  /** What it goes through before it's heard: phone, hall, next room… */
  like?: string;
  /** How much of that, 0 to 1. */
  amount?: number;
  /** How far it steps back while somebody speaks, in dB. */
  room?: number;
  moves?: SoundMove[];
}

/** What a sound can go through before it's heard, and what that's called in the window. */
export const SOUNDS_LIKE = {
  phone: 'On the phone',
  radio: 'Over the radio',
  old: 'Old record',
  small: 'Phone speaker',
  'next room': 'Next room',
  underwater: 'Underwater',
  room: 'In a room',
  hall: 'In a hall',
  church: 'In a church',
  echo: 'Echo',
  megaphone: 'Megaphone',
  robot: 'Robot',
  deep: 'Deep voice',
  tiny: 'Tiny voice',
  close: 'Close to the mic',
} as const;

export interface SoundMove {
  /** Seconds after the clip's start. */
  at: number;
  do: 'gone' | 'dip' | 'swell' | 'fade' | 'muffle' | 'open' | 'thin' | 'echo' | 'space' | 'stop';
  for?: number;
  /** In dB, for dip and swell. */
  by?: number;
}

/** One thing on the timeline: an element of the film's index.html that has a time. Times are seconds. */
export interface FilmClip {
  id: string;
  name: string;
  kind: ClipKind;
  start: number;
  duration: number;
  lane: number;
  /** Its file inside the film: a scene's page, or the media. */
  src?: string;
  /** Where in the media (or the scene) it starts. */
  from: number;
  rate: number;
  volume: number;
  mix?: SoundPlan;
  /** Its volume over time, as seconds after its start and a factor. */
  curve?: Array<[number, number]>;
  fadeIn?: number;
  fadeOut?: number;
  hidden: boolean;
  /** False for graphics the film's own script animates: moving those means moving their animation too. */
  movable: boolean;
  /** Camera, colours, and how it comes in. */
  shot?: ShotPlan;
}

export interface FilmTimeline {
  width: number;
  height: number;
  duration: number;
  clips: FilmClip[];
}

/** Something Rout knows how to do, or a rule of the craft. */
export interface Technique {
  /** Its name in one word: whip-pan. */
  id: string;
  title: string;
  /** Which family it belongs to: joins, camera, type, … */
  group: string;
  /** What else it's called, and what people say when they mean it. */
  also: string;
  feels: string;
  use: string;
  not: string;
  /** Its numbers. */
  how: string;
  sound: string;
  /** Others it goes well with. */
  with: string[];
  /** Moments of its scene that show it, in seconds. */
  see: number[];
  seconds?: number;
  /** There is a scene that does it. */
  moves: boolean;
  /** Learned from this person's films and tutorials. */
  own: boolean;
  /** For a whole way of cutting a film: what it is made of. */
  style?: StyleSheet;
}

/** What a film cut in a style is made of. */
export interface StyleSheet {
  pace: string;
  type: string;
  colours: string;
  pictures: string;
  /** Which shot after which. */
  order: string;
  /** How long most shots are, in seconds, from and to. */
  cut: [number, number] | null;
  /** Lines, shapes and type are what it lives on. Every other style has things in it. */
  drawn?: boolean;
}

export type AssetKind = 'image' | 'video' | 'audio' | 'font' | 'other';

export interface FilmAsset {
  path: string;
  kind: AssetKind;
  size: number;
  /** Who made it and under which licence, when it came from a library. */
  credit?: string;
}

export interface FilmSummary {
  id: string;
  name: string;
  path: string;
  opened: number;
  duration: number;
  /** A picture for the list (a rout-film:// address). */
  poster: string | null;
}

export interface FilmState extends FilmSummary {
  timeline: FilmTimeline | null;
  /** Frames a second that suit its footage. */
  rate: number;
  /** Why there is no timeline, in words for the person. */
  problem: string | null;
  assets: FilmAsset[];
  /** Goes up with every change on disk, so the preview knows to load again. */
  version: number;
  canUndo: boolean;
  canRedo: boolean;
}

/** Where people look first, all through a film. Shares and places come from a model that learned it from real eyes. */
export interface EyeTrack {
  /** Seconds between two looks. */
  every: number;
  /** The places eyes go to at each, the strongest first: in percent of the picture, with their share of all looks. */
  looks: Array<Array<{ x: number; y: number; share: number }>>;
  /** The same as small maps one after the other, row by row, 0 to 255. */
  heat: { across: number; down: number; cells: Uint8Array };
  cuts: number[];
  /** Cuts that send the eye too far for a shot that short, and what to say about them. */
  far: Array<{ at: number; words: string }>;
}

/** What the person is looking at. Goes along with every message, so "this" and "here" mean something. */
export interface FilmView {
  time: number;
  playing: boolean;
  target?: ViewTarget | null;
}

/** Something picked in the picture. */
export interface ViewTarget {
  /** A CSS path that finds it in its file. */
  selector: string;
  label: string;
  text?: string;
  /** Its own id, when it has one. */
  id?: string;
  /** The clip it belongs to. */
  clip?: string;
  file?: string;
  /** Where it is in the picture, in film pixels. */
  box: { x: number; y: number; width: number; height: number };
}

export type MotionItem =
  | { id: string; at: number; type: 'you'; text: string; files?: string[]; view?: string; restore?: string }
  | { id: string; at: number; type: 'agent'; text: string; live?: boolean }
  | { id: string; at: number; type: 'thought'; text: string; live?: boolean }
  | {
      id: string;
      at: number;
      type: 'step';
      /** Rout's own tool, or the kind of thing the agent did by itself (read, edit, execute...). */
      tool: string;
      title: string;
      detail?: string;
      state: 'running' | 'done' | 'failed';
      images?: string[];
    }
  | { id: string; at: number; type: 'plan'; entries: Array<{ text: string; state: string }> }
  | { id: string; at: number; type: 'board'; shots: BoardShot[]; idea?: string; thread?: string; /** The style it's cut in. */ style?: string }
  | { id: string; at: number; type: 'choice'; question: string; options: MotionOption[]; picked?: string; /** It can be answered by filming a window. */ film?: boolean }
  | { id: string; at: number; type: 'permission'; title: string; detail?: string; options: Array<{ id: string; name: string; kind: string }>; picked?: string }
  | { id: string; at: number; type: 'note'; text: string; tone: 'info' | 'good' | 'bad' }
  | { id: string; at: number; type: 'movie'; file: string; path: string; seconds: number; bytes: number }
  /** A window was filmed. followed: a scene goes after what was done in it. */
  | { id: string; at: number; type: 'take'; file: string; of: string; seconds: number; clicks: number; said?: number; followed?: boolean };

/** What a shot is made of: a dark or a bright studio, the real thing, a screen, paper, one loud colour, lines, type. */
export type World = 'room' | 'lab' | 'table' | 'place' | 'screen' | 'paper' | 'burst' | 'line' | 'word';

/** One shot of the plan the agent makes before it builds. */
export interface BoardShot {
  from: number;
  to: number;
  see: string;
  words?: string;
  arrives?: string;
  /** How near it is: where we are, one thing and what's around it, one thing, a part of it. */
  size?: 'wide' | 'medium' | 'close' | 'detail';
  world?: World;
  /** What stands in it that one could touch. */
  things?: string[];
  /** What does it, by its name in Rout's techniques. */
  technique?: string;
  sound?: string;
  /** Names of the pictures it needs: they show up on the board as soon as they're in the film. */
  pictures?: string[];
  /** The shot the film is made for. */
  peak?: boolean;
  /** While the shots are made one by one: how far this one is, and a frame of it as it is now. */
  state?: 'making' | 'made';
  face?: string;
}

export interface MotionOption {
  id: string;
  label: string;
  detail?: string;
  image?: string;
  /** A short moving sample. */
  video?: string;
  /** One of Rout's styles or techniques, by name: it plays its own preview. */
  plays?: string;
}

export type DirectorState = 'off' | 'starting' | 'idle' | 'working';

/** The agent behind the chat: which one, what it runs on, and what it's doing. */
export interface DirectorInfo {
  agent: AgentId;
  state: DirectorState;
  /** "Codex 0.178", or why it isn't running. */
  detail: string;
  /** What the agent lets you choose: its model, how hard it thinks. */
  options: Array<{ id: string; name: string; kind: string; value: string; choices: Array<{ value: string; name: string; detail?: string }> }>;
  /** Messages waiting for the current turn to end. */
  queued: number;
  signIn?: boolean;
  /** The plan is used up. It goes on by itself at this time. */
  resumes?: number;
}

export type StoneState = 'ready' | 'missing' | 'getting' | 'failed';

/** One of the things Motion works with: an engine, a model, a program, an account that can paint. */
export interface Stone {
  id: string;
  name: string;
  what: string;
  state: StoneState;
  detail: string;
  /** Download size in megabytes, when Rout can fetch it. */
  megabytes?: number;
  progress?: number;
  /** Motion doesn't work without it. */
  needed?: boolean;
  /** A library that wants to know who asks: what it takes, and where one finds that. */
  wants?: { what: 'key' | 'email'; where: string };
}

/** A window or a screen that can be filmed. */
export interface Subject {
  id: string;
  name: string;
  /** The program it belongs to. */
  app: string;
  /** What it shows now, and its icon: data addresses, or nothing. */
  picture: string;
  icon: string;
  /** A whole screen. */
  whole: boolean;
}

/** What goes on while a window is filmed: it's about to begin, it's on, the recording is being finished. */
export interface FilmingState {
  state: 'soon' | 'on' | 'after' | 'off';
  /** The program that is filmed. */
  name?: string;
  /** Seconds until it begins. */
  left?: number;
  seconds?: number;
  clicks?: number;
}

/** How fast a clip runs: the speed at shares of its time, 0 to 1. */
export interface Speeds {
  points: Array<[number, number]>;
  /** It stays as long as it is, and shows more or less of what was filmed. */
  keep: boolean;
}

/** How a clip runs now, and what it's cut out of. */
export interface Paced extends Speeds {
  /** What was filmed, the second of it the clip begins with, how much is seen, and how long all of it is. */
  src: string;
  from: number;
  used: number;
  whole: number;
}

/** All that was filmed for a clip: pictures from beginning to end, where something happens in it, and the part that is seen. */
export interface Filmed {
  src: string;
  whole: number;
  from: number;
  used: number;
  pictures: string[];
  /** The seconds where the best moments begin. */
  best: number[];
}

/** What a first cut out of raw footage should be like. */
export interface FirstCut {
  seconds: number;
  pace: 'calm' | 'even' | 'fast';
  /** A song that is in the film, or a style Rout writes the music in. */
  music?: string;
  style?: string;
}

/** The styles of music Rout can write, and what they're called in the window. */
export const MUSIC_STYLES = {
  upbeat: 'Upbeat',
  cinematic: 'Cinematic',
  lofi: 'Lo-fi',
  house: 'House',
  phonk: 'Phonk',
  documentary: 'Documentary',
  minimal: 'Minimal',
  tension: 'Tension',
} as const;

export type MotionEvent =
  | { type: 'film'; film: FilmState }
  | { type: 'films'; films: FilmSummary[] }
  | { type: 'item'; film: string; item: MotionItem }
  | { type: 'items'; film: string; items: MotionItem[] }
  | { type: 'delta'; film: string; id: string; text: string }
  | { type: 'director'; film: string; info: DirectorInfo }
  | { type: 'export'; film: string; progress: number | null; note?: string }
  | { type: 'stones'; stones: Stone[] }
  | ({ type: 'filming'; film: string } & FilmingState)
  /** A first cut is being made: how far it is, and what it's at. Null when it's done. */
  | { type: 'cutting'; film: string; share: number | null; words: string }
  | { type: 'seek'; film: string; time: number };

/** A change to the timeline, from a drag or from the agent. */
export type TimelineEdit =
  | { op: 'move'; id: string; start?: number; lane?: number }
  | { op: 'trim'; id: string; start?: number; duration?: number }
  | { op: 'set'; id: string; volume?: number; rate?: number; hidden?: boolean; name?: string; fadeIn?: number; fadeOut?: number }
  | { op: 'sound'; id: string; plan: SoundPlan | null }
  | { op: 'remove'; id: string }
  | { op: 'split'; id: string; at: number }
  | { op: 'add'; src: string; start: number; duration?: number; lane?: number; id?: string; name?: string; volume?: number; from?: number }
  /** Where its camera goes, and its light and colours. Null takes one of them away, and what isn't named stays. */
  | { op: 'shot'; id: string; move?: CameraMove | null; look?: Look | null }
  /** How it comes in over the one before, or null for a plain cut. */
  | { op: 'join'; id: string; how: JoinKind | null; dir?: Side; seconds?: number }
  /** Another file in its place, from this second of it. */
  | { op: 'swap'; id: string; src: string; from: number; duration?: number }
  | { op: 'film'; duration?: number; width?: number; height?: number };
