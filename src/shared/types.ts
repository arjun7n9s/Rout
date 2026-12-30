// Types shared by the main process, the preload bridge and the renderer.

export type AgentId = 'claude-code' | 'codex' | 'hermes' | 'antigravity' | 'gemini' | 'grok-build' | 'kiro' | 'bob';

export type ChatStatus = 'idle' | 'working' | 'done' | 'needs' | 'error';

export interface ChatMessage {
  id: string;
  role: 'user' | 'agent' | 'thought' | 'tool' | 'plan' | 'system' | 'error';
  text: string;
  at: number;
  streaming?: boolean;
  incomplete?: boolean;
  toolStatus?: string;
  toolKind?: string;
  entries?: Array<{ content: string; status: string }>;
}

export interface Chat {
  id: string;
  agentId: AgentId;
  title: string;
  sub: string;
  sessionId: string | null;
  status: ChatStatus;
  created: number;
  updated: number;
  messages: ChatMessage[];
  catchupDismissed?: boolean;
}

export interface FolderRecord {
  id: string;
  name: string;
  path: string;
}

export interface FolderData {
  folder: FolderRecord;
  chats: Chat[];
  hasBrief: boolean;
  git: boolean;
}

export interface FileEntry {
  name: string;
  rel: string;
  dir: boolean;
}

/** Something that happened to a file or folder inside one of your folders. */
export interface FileChange {
  kind: 'made' | 'written' | 'gone';
  rel: string;
}

export interface FolderChanges {
  root: string;
  changes: FileChange[];
  /** Too much happened at once to keep track: read the folder again. */
  lost: boolean;
}

/** What watches the folders, and how big each one is (Settings, tests). */
export interface FilesStatus {
  engine: 'blood' | 'node' | 'off';
  folders: Record<string, { files: number; ms: number }>;
}

export interface FileContent {
  text: string;
  binary: boolean;
  truncated: boolean;
  size: number;
}

export interface PermissionOptionInfo {
  optionId: string;
  name: string;
  kind: string;
}

export interface AuthMethodInfo {
  id: string;
  name: string;
  description?: string | null;
  type?: string;
}

export interface AgentAvailability {
  available: boolean;
  detail: string;
}

/** Live tail sent to the local picker while the on-disk copy catches up. */
export type RecentTurn = Pick<Chat, 'id' | 'agentId' | 'updated' | 'status' | 'messages'>;

export interface ContextRequest {
  query: string;
  chat: string;
  recent: RecentTurn[];
}

export interface ProjectContext {
  prompt: string;
  brief: {
    ambiguous: boolean;
    partial: boolean;
    rows: Array<{ source: string; chat: string; message: string; at: number; kind: string; via: string; text: string }>;
  };
}

export interface PromptArgs {
  folderId: string;
  agentId: AgentId;
  cwd: string;
  chatId: string;
  sessionId: string | null;
  text: string;
  history: Array<{ role: 'user' | 'agent'; text: string }>;
  recent?: RecentTurn[];
}

interface AgentEventBase {
  folderId: string;
  agentId: AgentId;
  chatId?: string;
}

/** What the user can do about a failure: update the agent's CLI, or sign in. */
export type AgentHint = 'update' | 'login';

export type AgentEvent =
  | (AgentEventBase & { type: 'status'; status: 'starting' | 'ready' | 'exited'; detail?: string; hint?: AgentHint })
  | (AgentEventBase & { type: 'session'; chatId: string; sessionId: string; resumed: boolean })
  | (AgentEventBase & { type: 'chunk'; chatId: string; role: 'agent' | 'thought'; text: string })
  | (AgentEventBase & { type: 'tool'; chatId: string; toolCallId: string; title?: string; status?: string; kind?: string })
  | (AgentEventBase & { type: 'plan'; chatId: string; entries: Array<{ content: string; status: string }> })
  | (AgentEventBase & { type: 'permission'; chatId: string; requestId: string; title: string; options: PermissionOptionInfo[] })
  | (AgentEventBase & { type: 'permission-done'; chatId: string; requestId: string })
  | (AgentEventBase & { type: 'auth-required'; chatId: string; methods: AuthMethodInfo[]; loginCommand: string | null })
  | (AgentEventBase & { type: 'turn-end'; chatId: string; stopReason: string })
  | (AgentEventBase & { type: 'error'; message: string; log?: string; hint?: AgentHint });

export type AimlEvent =
  | { requestId: string; type: 'chunk'; text: string }
  | { requestId: string; type: 'done' }
  | { requestId: string; type: 'error'; message: string };

export interface StartApp {
  Name: string;
  AppID: string;
}

/** A real app window docked inside Rout. */
export interface DockInfo {
  id: string;
  hwnd: number;
  exe: string;
  title: string;
  appKey: string;
}

export interface DockRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Something of Rout's floating over a docked window (the compact sidebar, a menu), in CSS pixels. */
export interface DockCut extends DockRect {
  radius: number;
}

export interface DockCaption {
  width: number;
  height: number;
  /** The app's title bar colour there, when Rout could read it. */
  color: string | null;
}

/** Where a docked window goes (null parks it), and what to cut out of it. */
export interface DockLayoutItem {
  id: string;
  rect: DockRect | null;
  cuts: DockCut[];
}

export type DockEvent =
  | { type: 'closed' | 'popped'; id: string }
  | { type: 'title'; id: string; title: string }
  /** A click went into a docked window (Rout's menus close, as for a click anywhere else). */
  | { type: 'pressed'; id: string }
  /** Where a docked app's own caption buttons were cut out (CSS pixels from the slot's top-right), and their colour. */
  | { type: 'chrome'; id: string; caption: DockCaption | null }
  /** A docked app opened another window while you worked in it; it was docked too, next to `parent`. */
  | { type: 'adopted'; id: string; parent: string; appKey: string; hwnd: number; exe: string; title: string };

/** One limit of an account: a 5-hour window, a week, a model's daily quota. */
export interface UsageWindow {
  label: string;
  usedPercent: number;
  /** When it resets, in epoch milliseconds, if known. */
  resetsAt: number | null;
}

/** An account Rout's agents or chats use, with whatever its service says about limits and credits. */
export interface UsageAccount {
  id: string;
  name: string;
  /** Brand icon. */
  icon: string;
  /** What the account covers, in a few words. */
  covers: string;
  signedIn: boolean;
  email?: string;
  plan?: string;
  windows: UsageWindow[];
  balance?: { amount: number; currency: string };
  /** Why something is missing, or what would bring it back. */
  note?: string;
  /** The service's own usage page. */
  dashboard?: string;
  /** How to sign in: a terminal running the tool's login, Rout's key box, or its web app in the chat drawer. */
  signIn?: 'terminal' | 'key' | 'web';
  signOut?: boolean;
}

export interface UsageReport {
  accounts: UsageAccount[];
  updatedAt: number;
}

/** A Chrome or Brave profile whose bookmarks can be imported. */
export interface BookmarkProfile {
  /** browser:profile folder, e.g. chrome:Default */
  id: string;
  browser: 'chrome' | 'brave';
  browserName: string;
  name: string;
  email: string;
  /** Its picture as a data URL, when the browser has one. */
  avatar: string | null;
  color: string | null;
  count: number;
}

export interface DockableWindow {
  hwnd: number;
  title: string;
  exe: string;
  className: string;
}

/** Where updating stands. 'off' when running from source or in tests. */
export interface UpdateState {
  status: 'off' | 'idle' | 'checking' | 'downloading' | 'ready' | 'error';
  /** The version running now. */
  version: string;
  /** The newer version being downloaded or ready to install. */
  next?: string;
  error?: string;
}

export type SearchEngine = 'google' | 'duckduckgo' | 'bing' | 'brave';

/** Everything in Settings. Saved with the UI state; the main process gets the parts it acts on. */
export interface Settings {
  /** Docked apps when Rout closes: close with it, or stay open as their own windows. */
  docksOnQuit: 'close' | 'keep';
  /** Dock the windows that are still open from last time again when Rout starts. */
  redock: boolean;
  /** Dock a new window that a docked app opens while you work in it (an agent window, a new browser window). */
  adoptWindows: boolean;
  /** Ask before quitting while an agent is still working. */
  confirmQuit: boolean;
  /** A Windows notification when an agent finishes or needs you while Rout isn't in front. */
  notify: boolean;
  /** Look for updates every few hours on its own. */
  autoUpdate: boolean;
  searchEngine: SearchEngine;
  /** Where web links in agent replies and chats open. */
  openLinksIn: 'rout' | 'system';
  /** Interface size, as a zoom factor. */
  zoom: number;
  /** The shelf: a place to drop files, images, links and text, and drag them out again. */
  shelf: boolean;
  /** Agents can read their folder's memory and each other's chats there, leave notes, and see the shelf. */
  shareContext: boolean;
  /** Explicit opt-in for automatic excerpts. Stored here, never in the project. */
  projectBriefs: string[];
  /** Agents get a fast reader for web pages (experimental). */
  webReader: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  docksOnQuit: 'keep',
  redock: true,
  adoptWindows: true,
  confirmQuit: true,
  notify: true,
  autoUpdate: true,
  searchEngine: 'google',
  openLinksIn: 'rout',
  zoom: 1,
  shelf: true,
  shareContext: true,
  projectBriefs: [],
  webReader: false,
};

/** Something kept on the shelf: a file or folder (yours, or one the shelf saved), a link, or a bit of text. */
export interface ShelfItem {
  id: string;
  kind: 'file' | 'folder' | 'link' | 'text';
  /** What it's called on the shelf: the file's name, the page's title, the text's first line. */
  name: string;
  /** Files and folders. */
  path?: string;
  /** The shelf saved this file itself (an image dragged off a web page, say), so it goes when the item does. */
  owned?: boolean;
  size?: number;
  url?: string;
  text?: string;
  addedAt: number;
}
