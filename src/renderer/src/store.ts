// All UI state in one store. `ui` is saved to %APPDATA%\Rout\state.json; each folder's chats are saved
// to <folder>\.rout\chats.json; everything else is runtime only.
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type {
  AgentAvailability,
  AgentEvent,
  AgentHint,
  AgentId,
  AimlEvent,
  AuthMethodInfo,
  Chat,
  ChatMessage,
  DockCaption,
  DockEvent,
  DockInfo,
  FileContent,
  FileEntry,
  FolderData,
  FolderChanges,
  FolderRecord,
  PermissionOptionInfo,
  RecentTurn,
  Settings,
  ShelfItem,
  StartApp,
  UpdateState,
} from '@shared/types';
import { DEFAULT_SETTINGS } from '@shared/types';
import {
  AGENT,
  AGENT_DESKTOP,
  AGENTS,
  APPS,
  EDITOR_APPS,
  PRESETS,
  SEARCH_ENGINES,
  hostOf,
  looksLikeUrl,
  normalizeUrl,
  pickModel,
  searchUrl,
  type ChatTab,
  type Mode,
  type Theme,
} from './catalog';
import { webviewReady, webviews } from './webviews';

// ------------------------------------------------------------------ types

export interface Pin {
  id: string;
  /** The folder view the pane was dropped into; it shows only there. */
  viewId?: string;
  folderId: string;
  agentId: AgentId;
  chatId: string;
  index: number;
}

export type BrowserApp = 'chrome' | 'brave' | 'edge';
/** Which engine shows a browser tab: Rout's own, or a real browser window docked in. */
export type BrowserEngine = 'rout' | BrowserApp;
/** An agent pane shows its chat with the CLI agent (terminal) or the agent's desktop app docked in (desktop). */
export type PaneMode = 'terminal' | 'desktop';

/** A real window docked in Rout. 'pending' while it launches, 'detached' when it is gone after a restart. */
export interface DockedWindow {
  id: string;
  hwnd: number;
  exe: string;
  state: 'pending' | 'live' | 'detached';
}

export interface BrowserTab {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  dock?: DockedWindow & { browser: BrowserApp };
}

export interface AppDock extends DockedWindow {
  appKey: string;
  name: string;
  icon: string;
  title: string;
  /** Set when the window is an agent pane's desktop mode: sk(folderId, agentId). Otherwise it has a tools tab. */
  pane?: string;
}

export interface BookmarkItem {
  title: string;
  url: string;
  folder?: string;
}

export interface BookmarkGroup {
  id: string;
  name: string;
  items: BookmarkItem[];
}

export interface OpenFile {
  folderId: string;
  path: string;
}

export interface AimlMessage {
  role: 'user' | 'assistant' | 'error';
  text: string;
}

/**
 * Where the compact sidebar rests and how big it is when it's out. On an edge it's a sliver there; floating, it's a
 * dot at (x, y). Null sizes and top are the defaults (292 wide, top to three quarters down), so Reset is just that.
 */
export interface SlideOverPlace {
  dock: 'left' | 'right' | 'float';
  top: number | null;
  x: number;
  y: number;
  width: number | null;
  height: number | null;
}

export const DEFAULT_SLIDE_OVER: SlideOverPlace = { dock: 'left', top: null, x: 0, y: 0, width: null, height: null };
/** The shelf starts on the right edge, below the top bar. */
export const DEFAULT_SHELF_PLACE: SlideOverPlace = { dock: 'right', top: null, x: 0, y: 0, width: null, height: null };

function sanitizeShelfItems(value: unknown): ShelfItem[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is ShelfItem => Boolean(item) && typeof item.id === 'string' && ['file', 'folder', 'link', 'text'].includes(item.kind))
    .slice(0, 500);
}

function sanitizeSlideOver(value: unknown, fallback: SlideOverPlace = DEFAULT_SLIDE_OVER): SlideOverPlace {
  if (!value || typeof value !== 'object') {
    return { ...fallback };
  }
  const place = value as Partial<SlideOverPlace>;
  const number = (item: unknown, fallback: number) => (typeof item === 'number' && Number.isFinite(item) ? item : fallback);
  const optional = (item: unknown) => (typeof item === 'number' && Number.isFinite(item) ? item : null);
  return {
    dock: place.dock === 'left' || place.dock === 'right' || place.dock === 'float' ? place.dock : fallback.dock,
    top: optional(place.top),
    x: number(place.x, 0),
    y: number(place.y, 0),
    width: optional(place.width),
    height: optional(place.height),
  };
}

export interface UiState {
  version: 1;
  mode: Mode;
  folders: FolderRecord[];
  folderList: string[];
  active: string | null;
  open: Record<string, AgentId[]>;
  current: Record<string, string>;
  hidden: Record<string, AgentId[]>;
  order: AgentId[];
  pins: Pin[];
  expandedFolders: Record<string, boolean>;
  expanded: Record<string, boolean>;
  sizes: Record<string, number>;
  rowSizes: Record<string, number>;
  maxKey: string | null;
  compact: boolean;
  slideOver: SlideOverPlace;
  /** The shelf: where it rests and what's on it. */
  shelf: { place: SlideOverPlace; items: ShelfItem[] };
  theme: Theme;
  chat: { open: boolean; tab: ChatTab; model: string; family: string; messages: AimlMessage[] };
  tools: { open: boolean; tab: string; wide?: boolean };
  appDocks: AppDock[];
  paneMode: Record<string, PaneMode>;
  /** Which of a pane's desktop windows is showing, when its app has opened more than one. */
  paneWindow: Record<string, string>;
  toolsWidth: number;
  ide: { dockWidth: number; dockAgent: Record<string, AgentId>; openFiles: OpenFile[]; activeFile: string | null; expanded: Record<string, boolean> };
  browser: { tabs: BrowserTab[]; active: string | null; nextId: number; bookmarks: BookmarkGroup[]; openGroups: Record<string, boolean>; shields: boolean };
  motion: { film: string | null; sideWidth: number; timelineHeight: number };
  plugins: { agents: Record<string, boolean>; apps: Record<string, boolean> };
  settings: Settings;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type Overlay =
  | { kind: 'picker'; folderId: string; anchor: Rect }
  | { kind: 'create'; anchor: Rect }
  | { kind: 'menu'; anchor: Rect }
  | { kind: 'theme'; anchor: Rect }
  | { kind: 'settings'; section?: string }
  | { kind: 'context'; folderId: string; chat: string; query: string }
  | { kind: 'new-file'; folderId: string }
  | { kind: 'dock-picker' }
  | { kind: 'bookmarks' }
  | { kind: 'usage' };

/** Overlays that dim the whole window, as opposed to menus that float. */
export const DIALOG_KINDS = new Set<Overlay['kind']>(['settings', 'new-file', 'dock-picker', 'bookmarks', 'usage', 'context']);

export interface PermissionRequest {
  requestId: string;
  title: string;
  options: PermissionOptionInfo[];
}

export interface Pane {
  key: string;
  folderId: string;
  agentId: AgentId;
  chatId: string | null;
  pinned: boolean;
  pinId?: string;
}

export interface DragItem {
  folderId: string;
  agentId: AgentId;
  chatId?: string;
}

export interface TrayApp {
  id: string;
  name: string;
  icon: string;
  appId: string;
}

interface NavEntry {
  folderId: string;
  agentId: AgentId;
  chatId: string | null;
}

type TreeState = FileEntry[] | 'loading' | { error: string };

export interface FileState {
  content?: FileContent;
  error?: string;
  loading?: boolean;
  version: number;
}

export interface Store {
  ready: boolean;
  ui: UiState;
  chats: Record<string, Chat[]>;
  loaded: Record<string, boolean>;
  agentStatus: Record<string, { status: 'starting' | 'ready' | 'exited'; detail?: string; hint?: AgentHint }>;
  permissions: Record<string, PermissionRequest[]>;
  auth: Record<string, { methods: AuthMethodInfo[]; loginCommand: string | null }>;
  errors: Record<string, { message: string; log?: string; hint?: AgentHint }>;
  catchup: Record<string, boolean>;
  availability: Record<string, AgentAvailability> | null;
  apps: TrayApp[];
  /** Real icons of installed apps and browsers (PNG data URLs), keyed by app id. */
  realIcons: Record<string, string>;
  update: UpdateState | null;
  folderMeta: Record<string, { hasBrief: boolean; git: boolean; missing?: boolean }>;
  tree: Record<string, TreeState>;
  files: Record<string, FileState>;
  dirtyFiles: Record<string, boolean>;
  memory: Record<string, { decisions: number; tasks: number; log: number }>;
  hasAimlKey: boolean;
  aimlModels: string[];
  aimlError: string | null;
  aimlRequest: string | null;
  customWallpaper: string | null;
  browserMounted: boolean;
  mountedTabs: Record<string, boolean>;
  tabState: Record<
    string,
    {
      loading: boolean;
      canBack: boolean;
      canForward: boolean;
      blocked: number;
      webContentsId?: number;
      widevine?: boolean;
      hintDismissed?: boolean;
    }
  >;
  chatWebMounted: Record<string, boolean>;
  browsersAvailable: { chrome: boolean; brave: boolean; edge: boolean };
  dockAvailable: boolean;
  overlay: Overlay | null;
  omni: string;
  omniOpen: boolean;
  toast: { text: string; id: number; action?: string } | null;
  flashKey: string | null;
  nav: { stack: NavEntry[]; index: number };
  drag: DragItem | null;
  lastPrompt: Record<string, string>;
  maximized: boolean;
  /** The compact sidebar is slid out over the work area. */
  sidebarPeek: boolean;
  /** Docked windows whose own caption buttons were cut out: where Rout's close button goes instead. */
  dockChrome: Record<string, DockCaption>;
  /** Files shown as a preview or as code, when they can be both (Markdown, SVG, CSV, HTML). */
  fileView: Record<string, 'preview' | 'code'>;
  setFileView: (key: string, view: 'preview' | 'code') => void;

  init: () => Promise<void>;
  setMode: (mode: Mode) => void;
  setMotion: (part: Partial<UiState['motion']>) => void;
  toggleCompact: () => void;
  /** Moves or resizes the compact sidebar. */
  setSlideOver: (place: Partial<SlideOverPlace>) => void;
  /** Puts the compact sidebar back on the left edge at its first size. */
  resetSlideOver: () => void;
  /** The compact sidebar is being dragged somewhere new. */
  slideDragging: boolean;
  setSlideDragging: (dragging: boolean) => void;
  /** The shelf is out, or being dragged somewhere new. */
  shelfPeek: boolean;
  shelfDragging: boolean;
  setShelfPeek: (open: boolean) => void;
  setShelfDragging: (dragging: boolean) => void;
  setShelfPlace: (place: Partial<SlideOverPlace>) => void;
  resetShelfPlace: () => void;
  /** Puts things on the shelf (newest first), or one back where it was. */
  addShelfItems: (items: ShelfItem[], at?: number) => void;
  removeShelfItem: (id: string) => void;
  clearShelf: () => void;
  addFolder: () => Promise<void>;
  addFolderPath: (path: string) => Promise<void>;
  removeFolder: (folderId: string) => void;
  selectFolder: (folderId: string) => void;
  toggleFolder: (folderId: string) => void;
  collapseAll: () => void;
  revealFolder: (folderId: string) => void;
  openAgent: (folderId: string, agentId: AgentId) => void;
  closeAgent: (folderId: string, agentId: AgentId) => void;
  focusAgent: (folderId: string, agentId: AgentId, record?: boolean) => void;
  toggleAgentGroup: (folderId: string, agentId: AgentId) => void;
  openChat: (folderId: string, agentId: AgentId, chatId: string) => void;
  newChat: (folderId: string, agentId: AgentId) => void;
  deleteChat: (folderId: string, chatId: string) => void;
  hidePane: (key: string) => void;
  closePane: (key: string) => void;
  toggleMax: (key: string) => void;
  dropOnPanes: (item: DragItem, index: number) => void;
  setDrag: (item: DragItem | null) => void;
  setSizes: (changes: Record<string, number>) => void;
  setRowSizes: (changes: Record<string, number>) => void;
  setToolsWidth: (percent: number) => void;
  setDockWidth: (px: number) => void;
  sendPrompt: (folderId: string, agentId: AgentId, chatId: string, text: string) => void;
  cancelTurn: (folderId: string, agentId: AgentId, chatId: string) => void;
  answerPermission: (chatId: string, requestId: string, optionId: string | null) => void;
  authenticate: (folderId: string, agentId: AgentId, chatId: string, methodId: string) => void;
  loginTerminal: (agentId: AgentId) => void;
  updateTerminal: (agentId: AgentId) => void;
  retryStart: (folderId: string, agentId: AgentId) => void;
  restartAndResend: (folderId: string, agentId: AgentId, chatId: string) => Promise<void>;
  dismissCatchup: (chatId: string) => void;
  handleAgentEvent: (event: AgentEvent) => void;
  refreshAvailability: () => Promise<void>;
  setupBrief: (folderId: string) => Promise<void>;
  loadMemory: (folderId: string) => Promise<void>;
  toggleDir: (folderId: string, rel: string) => void;
  /** In the IDE, folds every folder but the open file's, and opens the way down to that file. */
  foldIdeTree: () => void;
  loadDir: (folderId: string, rel: string) => Promise<void>;
  openFile: (folderId: string, rel: string) => void;
  loadFile: (folderId: string, rel: string) => Promise<void>;
  closeFile: (key: string) => void;
  setActiveFile: (key: string) => void;
  markDirty: (key: string, dirty: boolean) => void;
  saveFile: (key: string, text: string) => Promise<boolean>;
  createFile: (folderId: string, rel: string) => Promise<void>;
  refreshFolderFiles: (folderId: string) => void;
  /** Something changed in a folder (in Explorer, by an agent, by git): the tree and open files follow. */
  folderChanged: (change: FolderChanges) => void;
  newTab: (url?: string) => void;
  closeTab: (id: string) => void;
  selectTab: (id: string) => void;
  navigate: (input: string, inNewTab?: boolean) => void;
  updateTab: (id: string, patch: Partial<BrowserTab>) => void;
  setTabState: (id: string, patch: Partial<Store['tabState'][string]>) => void;
  /** Imports the bookmarks of these Chrome / Brave profiles; profiles left out are removed. */
  importBookmarks: (ids: string[]) => Promise<void>;
  toggleBookmarkGroup: (id: string) => void;
  openIn: (browser: 'chrome' | 'brave' | 'edge', url?: string) => void;
  toggleShields: () => Promise<void>;
  toggleDrawer: (tab?: ChatTab) => void;
  sendAiml: (text: string) => void;
  cancelAiml: () => void;
  clearAiml: () => void;
  handleAimlEvent: (event: AimlEvent) => void;
  setFamily: (family: string) => void;
  setModel: (model: string) => void;
  saveAimlKey: (key: string) => Promise<void>;
  loadModels: () => Promise<void>;
  setPreset: (preset: string) => void;
  updateTheme: (patch: Partial<Theme>) => void;
  setCustomWallpaper: (dataUrl: string) => Promise<void>;
  openOverlay: (overlay: Overlay) => void;
  closeOverlay: () => void;
  setOmni: (value: string, open?: boolean) => void;
  /** A short note at the bottom; with an action (Undo, say), it shows a button and stays a little longer. */
  showToast: (text: string, action?: { label: string; run: () => void }) => void;
  runToastAction: () => void;
  flash: (key: string) => void;
  navBack: () => void;
  navForward: () => void;
  reload: () => void;
  launchApp: (id: string) => void;
  togglePlugin: (kind: 'agents' | 'apps', id: string) => void;
  openTools: (tab: string) => void;
  /** Shows or hides the side panel (library, plugins, docked apps) on the tab it had. */
  toggleTools: () => void;
  toggleToolsWide: () => void;
  openInBrowser: (browser: BrowserApp, url?: string) => Promise<void>;
  switchEngine: (tabId: string | null, engine: BrowserEngine) => Promise<void>;
  setPaneMode: (folderId: string, agentId: AgentId, mode: PaneMode) => Promise<void>;
  selectPaneWindow: (paneKey: string, dockId: string) => void;
  openApp: (id: string) => Promise<void>;
  dockWindow: (hwnd: number, title: string) => Promise<void>;
  releaseDock: (dockId: string, mode: 'close' | 'popout' | 'minimize') => void;
  focusDock: (dockId: string) => void;
  handleDockEvent: (event: DockEvent) => void;
  reattachDocks: () => Promise<void>;
  closeTools: () => void;
  setMaximized: (value: boolean) => void;
  setUpdate: (update: UpdateState) => void;
  setSidebarPeek: (open: boolean) => void;
  setSetting: (patch: Partial<Settings>) => void;
  flushAll: () => void;
}

// ------------------------------------------------------------------ helpers

export const BROWSER_NAMES: Record<BrowserApp, string> = { chrome: 'Chrome', brave: 'Brave', edge: 'Edge' };

export const sk = (folderId: string, agentId: string) => `${folderId}|${agentId}`;

/** The start page for new tabs: the home page of the search engine picked in Settings. */
export function homePage(state: Pick<Store, 'ui'>): string {
  return SEARCH_ENGINES[state.ui.settings.searchEngine]?.home ?? SEARCH_ENGINES.google.home;
}

/** Every desktop app window docked into a folder's agent pane (an app can open more than one). */
export function paneDocks(state: Pick<Store, 'ui'>, folderId: string, agentId: string): AppDock[] {
  const key = sk(folderId, agentId);
  return state.ui.appDocks.filter((dock) => dock.pane === key);
}

/** The desktop window a pane shows: the one picked in its switcher, else the newest. */
export function paneDock(state: Pick<Store, 'ui'>, folderId: string, agentId: string): AppDock | undefined {
  const all = paneDocks(state, folderId, agentId);
  const picked = state.ui.paneWindow[sk(folderId, agentId)];
  return all.find((dock) => dock.id === picked) ?? all[all.length - 1];
}
export const fileKey = (folderId: string, path: string) => `${folderId}:${path}`;

export function splitFileKey(key: string): { folderId: string; path: string } {
  const index = key.indexOf(':');
  return { folderId: key.slice(0, index), path: key.slice(index + 1) };
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

type View = Pick<Store, 'ui' | 'chats'>;

export function folderById(state: Pick<Store, 'ui'>, id: string | null | undefined): FolderRecord | null {
  if (!id) {
    return null;
  }
  return state.ui.folders.find((folder) => folder.id === id) ?? null;
}

/** Last user exchange per chat, not thoughts, tools, unsent drafts or
 * partial replies. Local only; the same picker filters it and disk history. */
export function recentTurns(state: View, folderId: string, receiver: string): RecentTurn[] {
  const recent: RecentTurn[] = [];
  const chats = (state.chats[folderId] ?? []).filter((c) => c.id !== receiver);
  for (const c of chats.sort((a, b) => b.updated - a.updated)) {
    const start = c.messages.findLastIndex((m) => m.role === 'user');
    const user = c.messages[start];
    if (!user || user.streaming || user.text.length > 8192) {
      continue;
    }
    const messages = [user];
    if (c.status === 'done') {
      const index = c.messages.findLastIndex((m) => m.role === 'agent');
      const reply = c.messages[index];
      if (index > start && !reply.streaming && !reply.incomplete && reply.text.length <= 8192) {
        messages.push(reply);
      }
    }
    recent.push({
      id: c.id, agentId: c.agentId, status: c.status, updated: c.updated,
      messages: messages.map(({ id, role, text, at }) => ({ id, role, text, at })),
    });
    if (recent.length === 12) {
      break;
    }
  }
  return recent;
}

export function listedFolders(state: Pick<Store, 'ui'>): FolderRecord[] {
  return state.ui.folderList.map((id) => folderById(state, id)).filter((folder): folder is FolderRecord => Boolean(folder));
}

export function chatsOf(state: View, folderId: string, agentId: AgentId): Chat[] {
  return (state.chats[folderId] ?? []).filter((chat) => chat.agentId === agentId);
}

export function findChat(state: View, folderId: string, chatId: string | null | undefined): Chat | null {
  if (!chatId) {
    return null;
  }
  return (state.chats[folderId] ?? []).find((chat) => chat.id === chatId) ?? null;
}

export function currentChat(state: View, folderId: string, agentId: AgentId): Chat | null {
  const list = chatsOf(state, folderId, agentId);
  const id = state.ui.current[sk(folderId, agentId)];
  return list.find((chat) => chat.id === id) ?? list.slice().sort((a, b) => b.updated - a.updated)[0] ?? null;
}

function orderIndex(state: Pick<Store, 'ui'>, agentId: AgentId): number {
  const index = state.ui.order.indexOf(agentId);
  return index < 0 ? 999 : index;
}

export function sortedOpen(state: Pick<Store, 'ui'>, folderId: string): AgentId[] {
  return [...(state.ui.open[folderId] ?? [])].sort((a, b) => orderIndex(state, a) - orderIndex(state, b));
}

export function isHidden(state: Pick<Store, 'ui'>, folderId: string, agentId: AgentId): boolean {
  return (state.ui.hidden[folderId] ?? []).includes(agentId);
}

export function paneList(state: View, viewFolderId: string | null): Pane[] {
  if (!viewFolderId) {
    return [];
  }
  const list: Pane[] = sortedOpen(state, viewFolderId)
    .filter((agentId) => !isHidden(state, viewFolderId, agentId))
    .map((agentId) => {
      const chat = currentChat(state, viewFolderId, agentId);
      return { key: `a:${viewFolderId}:${agentId}`, folderId: viewFolderId, agentId, chatId: chat ? chat.id : null, pinned: false };
    });
  const pins = state.ui.pins
    .filter(
      (pin) =>
        (pin.viewId ?? viewFolderId) === viewFolderId &&
        state.ui.folderList.includes(pin.folderId) &&
        (state.ui.open[pin.folderId] ?? []).includes(pin.agentId) &&
        findChat(state, pin.folderId, pin.chatId),
    )
    .sort((a, b) => a.index - b.index);
  for (const pin of pins) {
    const duplicate = list.findIndex((pane) => !pane.pinned && pane.folderId === pin.folderId && pane.agentId === pin.agentId && pane.chatId === pin.chatId);
    if (duplicate >= 0) {
      list.splice(duplicate, 1);
    }
    list.splice(Math.min(pin.index, list.length), 0, {
      key: `p:${pin.id}`,
      folderId: pin.folderId,
      agentId: pin.agentId,
      chatId: pin.chatId,
      pinned: true,
      pinId: pin.id,
    });
  }
  return list;
}

export function allWorking(state: View): Array<{ folderId: string; agentId: AgentId; chat: Chat }> {
  const running: Array<{ folderId: string; agentId: AgentId; chat: Chat }> = [];
  for (const folderId of state.ui.folderList) {
    for (const chat of state.chats[folderId] ?? []) {
      if (chat.status === 'working' || chat.status === 'needs') {
        running.push({ folderId, agentId: chat.agentId, chat });
      }
    }
  }
  return running.sort((a, b) => (a.chat.status === 'needs' ? -1 : 0) - (b.chat.status === 'needs' ? -1 : 0) || b.chat.updated - a.chat.updated);
}

export function folderStatus(state: View, folderId: string): { working: boolean; needs: boolean } {
  let working = false;
  let needs = false;
  const open = state.ui.open[folderId] ?? [];
  for (const chat of state.chats[folderId] ?? []) {
    if (!open.includes(chat.agentId)) {
      continue;
    }
    working = working || chat.status === 'working';
    needs = needs || chat.status === 'needs';
  }
  return { working, needs };
}

export function anyNeedsYou(state: View): boolean {
  return state.ui.folderList.some((folderId) => folderStatus(state, folderId).needs);
}

export function ago(timestamp: number): string {
  const elapsed = Date.now() - timestamp;
  if (elapsed < 60_000) {
    return 'now';
  }
  if (elapsed < 3_600_000) {
    return `${Math.floor(elapsed / 60_000)}m`;
  }
  if (elapsed < 86_400_000) {
    return `${Math.floor(elapsed / 3_600_000)}h`;
  }
  return `${Math.floor(elapsed / 86_400_000)}d`;
}

export function agoLong(timestamp: number): string {
  const short = ago(timestamp);
  if (short === 'now') {
    return 'just now';
  }
  const unit = short.slice(-1);
  const value = Number(short.slice(0, -1));
  const word = unit === 'm' ? 'min' : unit === 'h' ? 'hour' : 'day';
  return `${value} ${word}${value === 1 || unit === 'm' ? '' : 's'} ago`;
}

function titleFrom(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 52 ? `${clean.slice(0, 51)}…` : clean || 'New chat';
}

export function summaryOf(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((item) => item.replace(/^[#>*\-\s]+/, '').replace(/[`*_]/g, '').trim())
    .find(Boolean);
  if (!line) {
    return '';
  }
  return line.length > 96 ? `${line.slice(0, 95)}…` : line;
}

function stamp(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function newChatRecord(agentId: AgentId): Chat {
  const now = Date.now();
  return { id: uid(), agentId, title: 'New chat', sub: '', sessionId: null, status: 'idle', created: now, updated: now, messages: [] };
}

// A past partial answer must not turn into a result just because another
// question was asked later, or the app reopened with nothing streaming.
function interruptReply(chat: Chat): void {
  for (let i = chat.messages.length - 1; i >= 0 && chat.messages[i].role !== 'user'; i--) {
    if (chat.messages[i].role === 'agent') {
      chat.messages[i].incomplete = true;
    }
  }
}

function finalizeStreaming(chat: Chat): void {
  for (const message of chat.messages) {
    if (message.streaming) {
      message.streaming = false;
    }
  }
}

const AGENT_IDS = new Set<string>(AGENTS.map((agent) => agent.id));

function defaultUi(): UiState {
  return {
    version: 1,
    mode: 'agents',
    folders: [],
    folderList: [],
    active: null,
    open: {},
    current: {},
    hidden: {},
    order: AGENTS.map((agent) => agent.id),
    pins: [],
    expandedFolders: {},
    expanded: {},
    sizes: {},
    rowSizes: {},
    maxKey: null,
    compact: false,
    slideOver: { ...DEFAULT_SLIDE_OVER },
    shelf: { place: { ...DEFAULT_SHELF_PLACE }, items: [] },
    theme: { preset: 'katana', ...PRESETS.katana },
    chat: { open: false, tab: 'aiml', model: '', family: 'GPT', messages: [] },
    tools: { open: false, tab: 'library', wide: false },
    appDocks: [],
    paneMode: {},
    paneWindow: {},
    toolsWidth: 30,
    ide: { dockWidth: 380, dockAgent: {}, openFiles: [], activeFile: null, expanded: {} },
    browser: { tabs: [], active: null, nextId: 1, bookmarks: [], openGroups: {}, shields: true },
    motion: { film: null, sideWidth: 400, timelineHeight: 252 },
    plugins: { agents: {}, apps: {} },
    settings: { ...DEFAULT_SETTINGS },
  };
}

function mergeUi(saved: unknown): UiState {
  const base = defaultUi();
  if (!saved || typeof saved !== 'object') {
    return base;
  }
  const value = saved as Partial<UiState>;
  const ui: UiState = {
    ...base,
    ...value,
    version: 1,
    theme: { ...base.theme, ...(value.theme ?? {}) },
    slideOver: sanitizeSlideOver(value.slideOver),
    shelf: {
      place: sanitizeSlideOver(value.shelf?.place, DEFAULT_SHELF_PLACE),
      items: sanitizeShelfItems(value.shelf?.items),
    },
    chat: { ...base.chat, ...(value.chat ?? {}) },
    // The side panel starts closed: it opens when asked for, or when an app docks into it.
    tools: { ...base.tools, ...(value.tools ?? {}), open: false },
    appDocks: Array.isArray(value.appDocks) ? value.appDocks : [],
    paneMode: value.paneMode && typeof value.paneMode === 'object' ? { ...value.paneMode } : {},
    paneWindow: value.paneWindow && typeof value.paneWindow === 'object' ? { ...value.paneWindow } : {},
    ide: { ...base.ide, ...(value.ide ?? {}) },
    browser: { ...base.browser, ...(value.browser ?? {}) },
    motion: { ...base.motion, ...(value.motion ?? {}) },
    plugins: { ...base.plugins, ...(value.plugins ?? {}) },
    settings: { ...base.settings, ...(value.settings ?? {}) },
  };
  if (!ui.settings.shareContext || !Array.isArray(ui.settings.projectBriefs)) {
    ui.settings.projectBriefs = [];
  }
  for (const [folderId, list] of Object.entries(ui.open)) {
    ui.open[folderId] = list.filter((agentId) => AGENT_IDS.has(agentId));
  }
  const order = ui.order.filter((agentId) => AGENT_IDS.has(agentId));
  for (const agent of AGENTS) {
    if (!order.includes(agent.id)) {
      order.push(agent.id);
    }
  }
  ui.order = order;
  ui.folderList = ui.folderList.filter((id) => ui.folders.some((folder) => folder.id === id));
  if (ui.active && !ui.folderList.includes(ui.active)) {
    ui.active = ui.folderList[0] ?? null;
  }
  return ui;
}

function sanitizeChats(chats: Chat[]): Chat[] {
  return chats
    .filter((chat) => chat && AGENT_IDS.has(chat.agentId) && Array.isArray(chat.messages))
    .map((chat) => {
      const clean: Chat = {
        ...chat,
        status: chat.status === 'working' || chat.status === 'needs' ? 'idle' : chat.status,
        messages: chat.messages.map((m) => ({ ...m, streaming: false, incomplete: m.incomplete || (m.role === 'agent' && m.streaming) || undefined })),
      };
      if (chat.status !== 'done') {
        interruptReply(clean);
      }
      return clean;
    });
}

/** A pane's desktop window is going away: show another of its windows, or go back to the terminal if none is left. */
function forgetPaneWindow(s: { ui: UiState }, dockId: string): void {
  const pane = s.ui.appDocks.find((dock) => dock.id === dockId)?.pane;
  if (!pane) {
    return;
  }
  if (s.ui.paneWindow[pane] === dockId) {
    delete s.ui.paneWindow[pane];
  }
  if (!s.ui.appDocks.some((dock) => dock.pane === pane && dock.id !== dockId)) {
    s.ui.paneMode[pane] = 'terminal';
  }
}

/** The tools tab to show after an app tab closes: the newest docked app that has a tab, else the library. */
function lastToolsTab(docks: AppDock[]): string {
  const withTab = docks.filter((dock) => !dock.pane);
  return withTab.length ? `app:${withTab[withTab.length - 1].id}` : 'library';
}

/**
 * A docked app left the side panel (call after it's out of appDocks). If its tab was showing, the next app's tab shows,
 * and when it was the last one the panel closes, the way it was before the app opened it.
 */
function leaveToolsTab(s: { ui: UiState }, dockId: string): void {
  if (s.ui.tools.tab !== `app:${dockId}`) {
    return;
  }
  s.ui.tools.tab = lastToolsTab(s.ui.appDocks);
  if (s.ui.tools.tab === 'library') {
    s.ui.tools.open = false;
  }
}

function rectOf(element: Element | null): Rect {
  const rect = element?.getBoundingClientRect();
  return rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : { left: 300, top: 120, right: 300, bottom: 120 };
}

export function anchorRect(element: Element | null): Rect {
  return rectOf(element);
}

// Chunks arrive many times a second; they are applied in small batches to keep the UI smooth.
let pendingChunks: Array<Extract<AgentEvent, { type: 'chunk' }>> = [];
let chunkTimer: ReturnType<typeof setTimeout> | null = null;
let toastCounter = 0;
/** What the toast's button does, kept out of the store (functions don't belong in saved state). */
let toastAction: { id: number; run: () => void } | null = null;
let initStarted = false;
const cancelTimers = new Map<string, ReturnType<typeof setTimeout>>();

// ------------------------------------------------------------------ store

export const useStore = create<Store>()(
  immer((set, get) => {
    const toast = (text: string) => get().showToast(text);

    const flushChunks = () => {
      if (chunkTimer) {
        clearTimeout(chunkTimer);
        chunkTimer = null;
      }
      if (!pendingChunks.length) {
        return;
      }
      const batch = pendingChunks;
      pendingChunks = [];
      set((s) => {
        const now = Date.now();
        for (const event of batch) {
          const chat = (s.chats[event.folderId] ?? []).find((item) => item.id === event.chatId);
          if (!chat) {
            continue;
          }
          const last = chat.messages[chat.messages.length - 1];
          if (last && last.role === event.role && last.streaming) {
            last.text += event.text;
          } else {
            chat.messages.push({ id: uid(), role: event.role, text: event.text, at: now, streaming: true });
          }
          chat.updated = now;
          if (event.role === 'agent') {
            chat.sub = 'Writing…';
          }
        }
      });
    };

    const dispatchPrompt = (folderId: string, agentId: AgentId, chatId: string, text: string, history: Chat['messages']) => {
      const state = get();
      const folder = folderById(state, folderId);
      const chat = findChat(state, folderId, chatId);
      if (!folder || !chat) {
        return;
      }
      const recap = history
        .filter((message) => message.role === 'user' || (message.role === 'agent' && !message.incomplete && !message.streaming))
        .slice(-12)
        .map((message) => ({ role: message.role as 'user' | 'agent', text: message.text }));
      const settings = state.ui.settings;
      const recent = settings.shareContext && settings.projectBriefs.includes(folder.path) ? recentTurns(state, folderId, chatId) : undefined;
      window.rout.agents
        .prompt({ folderId, agentId, cwd: folder.path, chatId, sessionId: chat.sessionId, text, history: recap, recent })
        .catch((error: unknown) => {
          get().handleAgentEvent({ type: 'error', folderId, agentId, chatId, message: String((error as Error)?.message ?? error) });
        });
    };

    const ensureCurrentChat = (s: Store, folderId: string, agentId: AgentId): Chat => {
      const existing = currentChat(s, folderId, agentId);
      if (existing) {
        s.ui.current[sk(folderId, agentId)] = existing.id;
        return existing;
      }
      const fresh = newChatRecord(agentId);
      (s.chats[folderId] ??= []).push(fresh);
      s.ui.current[sk(folderId, agentId)] = fresh.id;
      return fresh;
    };

    const pushNav = (entry: NavEntry) => {
      set((s) => {
        const top = s.nav.stack[s.nav.index];
        if (top && top.folderId === entry.folderId && top.agentId === entry.agentId && top.chatId === entry.chatId) {
          return;
        }
        s.nav.stack = s.nav.stack.slice(0, s.nav.index + 1);
        s.nav.stack.push(entry);
        if (s.nav.stack.length > 60) {
          s.nav.stack.shift();
        }
        s.nav.index = s.nav.stack.length - 1;
      });
    };

    // A Windows notification when an agent finishes or needs you and Rout isn't the window in front (Settings).
    const notify = (folderId: string, agentId: AgentId, chatId: string, body: string) => {
      if (!get().ui.settings.notify || typeof Notification === 'undefined') {
        return;
      }
      window.rout.win
        .isFocused()
        .then((focused) => {
          if (focused) {
            return;
          }
          const folder = folderById(get(), folderId);
          const note = new Notification(`${AGENT[agentId].name}${folder ? ` · ${folder.name}` : ''}`, { body: body.slice(0, 180) });
          note.onclick = () => {
            window.rout.win.focus();
            get().setMode('agents');
            get().openChat(folderId, agentId, chatId);
          };
        })
        .catch(() => undefined);
    };

    const focusComposer = (paneKey: string) => {
      requestAnimationFrame(() => {
        const input = document.querySelector<HTMLTextAreaElement>(`textarea[data-composer="${CSS.escape(paneKey)}"]`);
        input?.focus();
      });
    };

    const applyLoadedFolder = (s: Store, data: FolderData, restoreAgents: boolean) => {
      const id = data.folder.id;
      const chats = sanitizeChats(data.chats);
      s.chats[id] = chats;
      s.loaded[id] = true;
      s.folderMeta[id] = { hasBrief: data.hasBrief, git: data.git };
      if (restoreAgents && !s.ui.open[id]) {
        const agents: AgentId[] = [];
        for (const chat of chats.slice().sort((a, b) => b.updated - a.updated)) {
          if (!agents.includes(chat.agentId)) {
            agents.push(chat.agentId);
          }
        }
        s.ui.open[id] = agents;
      }
      for (const agentId of s.ui.open[id] ?? []) {
        const chat = currentChat(s, id, agentId);
        if (chat) {
          s.ui.current[sk(id, agentId)] = chat.id;
          if (chat.messages.length) {
            s.catchup[chat.id] = true;
          }
        }
      }
    };

    return {
      ready: false,
      ui: defaultUi(),
      chats: {},
      loaded: {},
      agentStatus: {},
      permissions: {},
      auth: {},
      errors: {},
      catchup: {},
      availability: null,
      apps: [],
      realIcons: {},
      update: null,
      folderMeta: {},
      tree: {},
      files: {},
      dirtyFiles: {},
      memory: {},
      hasAimlKey: false,
      aimlModels: [],
      aimlError: null,
      aimlRequest: null,
      customWallpaper: null,
      browserMounted: false,
      mountedTabs: {},
      tabState: {},
      chatWebMounted: {},
      browsersAvailable: { chrome: false, brave: false, edge: false },
      dockAvailable: false,
      overlay: null,
      omni: '',
      omniOpen: false,
      toast: null,
      flashKey: null,
      nav: { stack: [], index: -1 },
      drag: null,
      lastPrompt: {},
      maximized: false,
      sidebarPeek: false,
    slideDragging: false,
    shelfPeek: false,
    shelfDragging: false,
      dockChrome: {},
      fileView: {},

      // -------------------------------------------------------------- startup

      init: async () => {
        if (initStarted) {
          return;
        }
        initStarted = true;
        const saved = await window.rout.state.load().catch(() => null);
        const ui = mergeUi(saved);
        set((s) => {
          s.ui = ui;
          if (ui.mode === 'browser') {
            s.browserMounted = true;
            if (ui.browser.active) {
              s.mountedTabs[ui.browser.active] = true;
            }
          }
          if (ui.chat.open && ui.chat.tab !== 'aiml') {
            s.chatWebMounted[ui.chat.tab] = true;
          }
        });
        window.rout.settings.apply(ui.settings).catch(() => undefined);
        const [wallpaper, hasKey, maximized] = await Promise.all([
          window.rout.wallpaper.get().catch(() => null),
          window.rout.secrets.has('aiml').catch(() => false),
          window.rout.win.isMaximized().catch(() => false),
        ]);
        set((s) => {
          s.customWallpaper = wallpaper as string | null;
          s.hasAimlKey = Boolean(hasKey);
          s.maximized = Boolean(maximized);
          if (s.ui.theme.wallpaper === 'custom' && !wallpaper) {
            s.ui.theme.wallpaper = PRESETS[s.ui.theme.preset]?.wallpaper ?? 'katana';
          }
        });
        await Promise.all(
          listedFolders(get()).map(async (folder) => {
            try {
              const exists = await window.rout.folders.exists(folder.path);
              if (!exists) {
                set((s) => {
                  s.folderMeta[folder.id] = { hasBrief: false, git: false, missing: true };
                });
                return;
              }
              const data = (await window.rout.folders.open(folder.path)) as FolderData;
              set((s) => applyLoadedFolder(s, data, true));
            } catch (error) {
              console.error('Could not load folder', folder.path, error);
              set((s) => {
                s.folderMeta[folder.id] = { hasBrief: false, git: false, missing: true };
              });
            }
          }),
        );
        set((s) => {
          s.ready = true;
        });
        const state = get();
        if (state.ui.mode === 'ide' && state.ui.active) {
          void state.loadDir(state.ui.active, '');
        }
        for (const file of state.ui.ide.openFiles) {
          if (fileKey(file.folderId, file.path) === state.ui.ide.activeFile) {
            void state.loadFile(file.folderId, file.path);
          }
        }
        // Background lookups.
        window.rout.updates
          .state()
          .then((update) => get().setUpdate(update))
          .catch(() => undefined);
        void get().refreshAvailability();
        window.rout.apps
          .list()
          .then((list: StartApp[]) => {
            const found: TrayApp[] = [];
            for (const meta of APPS) {
              const match = list.find((item) => meta.match.test(item.Name.trim()));
              if (match) {
                found.push({ id: meta.id, name: meta.name, icon: meta.icon, appId: match.AppID });
              }
            }
            set((s) => {
              s.apps = found;
            });
            return window.rout.icons.get(found.map((app) => ({ key: app.id, appId: app.appId })));
          })
          .then((icons: Record<string, string> | undefined) => {
            if (icons && Object.keys(icons).length) {
              set((s) => {
                s.realIcons = icons;
              });
            }
          })
          .catch(() => undefined);
        window.rout.browser
          .available()
          .then((available: Store['browsersAvailable']) =>
            set((s) => {
              s.browsersAvailable = available;
            }),
          )
          .catch(() => undefined);
        if (!state.ui.browser.shields) {
          window.rout.browser.setShields(false).catch(() => undefined);
        }
        if (get().hasAimlKey) {
          void get().loadModels();
        }
        window.rout.dock
          .available()
          .then((available: boolean) => {
            set((s) => {
              s.dockAvailable = available;
            });
            return get().reattachDocks();
          })
          .catch(() => undefined);
      },

      setMode: (mode) => {
        set((s) => {
          s.ui.mode = mode;
          s.omni = '';
          s.omniOpen = false;
          if (mode === 'browser') {
            s.browserMounted = true;
            if (!s.ui.browser.tabs.length) {
              const id = `t${s.ui.browser.nextId++}`;
              const engine = SEARCH_ENGINES[s.ui.settings.searchEngine] ?? SEARCH_ENGINES.google;
              s.ui.browser.tabs.push({ id, url: engine.home, title: engine.name });
              s.ui.browser.active = id;
            }
            if (s.ui.browser.active) {
              s.mountedTabs[s.ui.browser.active] = true;
            }
          }
        });
        const state = get();
        if (mode === 'ide') {
          for (const folder of listedFolders(state)) {
            if (state.ui.ide.expanded[fileKey(folder.id, '')] && !state.tree[fileKey(folder.id, '')]) {
              void state.loadDir(folder.id, '');
            }
          }
          if (state.ui.active && !state.ui.ide.expanded[fileKey(state.ui.active, '')]) {
            state.toggleDir(state.ui.active, '');
          }
        }
      },

      setMotion: (part) =>
        set((s) => {
          Object.assign(s.ui.motion, part);
        }),

      toggleCompact: () =>
        set((s) => {
          s.ui.compact = !s.ui.compact;
          s.sidebarPeek = false;
        }),

      setSlideOver: (place) =>
        set((s) => {
          s.ui.slideOver = { ...s.ui.slideOver, ...place };
        }),

      resetSlideOver: () =>
        set((s) => {
          s.ui.slideOver = { ...DEFAULT_SLIDE_OVER };
        }),

      setSlideDragging: (dragging) => {
        if (get().slideDragging !== dragging) {
          set((s) => {
            s.slideDragging = dragging;
          });
        }
      },

      setShelfPeek: (open) => {
        if (get().shelfPeek !== open) {
          set((s) => {
            s.shelfPeek = open;
          });
        }
      },

      setShelfDragging: (dragging) => {
        if (get().shelfDragging !== dragging) {
          set((s) => {
            s.shelfDragging = dragging;
          });
        }
      },

      setShelfPlace: (place) =>
        set((s) => {
          s.ui.shelf.place = { ...s.ui.shelf.place, ...place };
        }),

      resetShelfPlace: () =>
        set((s) => {
          s.ui.shelf.place = { ...DEFAULT_SHELF_PLACE };
        }),

      addShelfItems: (items, at = 0) =>
        set((s) => {
          const fresh = items.filter((item) => !s.ui.shelf.items.some((existing) => existing.id === item.id));
          s.ui.shelf.items.splice(Math.min(Math.max(at, 0), s.ui.shelf.items.length), 0, ...fresh);
        }),

      removeShelfItem: (id) =>
        set((s) => {
          s.ui.shelf.items = s.ui.shelf.items.filter((item) => item.id !== id);
        }),

      clearShelf: () =>
        set((s) => {
          s.ui.shelf.items = [];
        }),

      // -------------------------------------------------------------- folders

      addFolder: async () => {
        const path = (await window.rout.folders.pick()) as string | null;
        if (path) {
          await get().addFolderPath(path);
        }
      },

      addFolderPath: async (path) => {
        let data: FolderData;
        try {
          data = (await window.rout.folders.open(path)) as FolderData;
        } catch (error) {
          toast(`Couldn't open that folder: ${String((error as Error)?.message ?? error)}`);
          return;
        }
        const id = data.folder.id;
        const alreadyListed = get().ui.folderList.includes(id);
        set((s) => {
          if (!s.ui.folders.some((folder) => folder.id === id)) {
            s.ui.folders.push(data.folder);
          }
          if (!s.ui.folderList.includes(id)) {
            s.ui.folderList.push(id);
          }
          s.ui.active = id;
          s.ui.expandedFolders[id] = true;
          if (s.ui.mode === 'browser' || s.ui.mode === 'motion') {
            s.ui.mode = 'agents';
          }
          if (!s.loaded[id]) {
            applyLoadedFolder(s, data, true);
          }
        });
        const restored = (get().ui.open[id] ?? []).length;
        toast(
          alreadyListed
            ? `${data.folder.name} is already in your list`
            : restored
              ? `${data.folder.name} added · ${restored} agent${restored === 1 ? '' : 's'} restored with their chats`
              : `${data.folder.name} added · press + to open an agent in it`,
        );
        if (get().ui.mode === 'ide') {
          get().toggleDir(id, '');
        }
      },

      removeFolder: (folderId) => {
        const state = get();
        const folder = folderById(state, folderId);
        if (!folder) {
          return;
        }
        if (state.ui.settings.projectBriefs.includes(folder.path)) {
          state.setSetting({ projectBriefs: state.ui.settings.projectBriefs.filter((path) => path !== folder.path) });
        }
        state.flushAll();
        for (const agentId of state.ui.open[folderId] ?? []) {
          window.rout.agents.stop({ folderId, agentId }).catch(() => undefined);
        }
        set((s) => {
          const index = s.ui.folderList.indexOf(folderId);
          s.ui.folderList = s.ui.folderList.filter((id) => id !== folderId);
          if (s.ui.active === folderId) {
            s.ui.active = s.ui.folderList[Math.min(index, s.ui.folderList.length - 1)] ?? null;
          }
          s.ui.pins = s.ui.pins.filter((pin) => pin.folderId !== folderId && pin.viewId !== folderId);
          s.ui.ide.openFiles = s.ui.ide.openFiles.filter((file) => file.folderId !== folderId);
          if (s.ui.ide.activeFile && splitFileKey(s.ui.ide.activeFile).folderId === folderId) {
            const first = s.ui.ide.openFiles[0];
            s.ui.ide.activeFile = first ? fileKey(first.folderId, first.path) : null;
          }
          delete s.loaded[folderId];
          delete s.chats[folderId];
        });
        toast(`${folder.name} removed from the list · its chats stay in ${folder.name}\\.rout`);
      },

      selectFolder: (folderId) => {
        set((s) => {
          s.ui.active = folderId;
          s.ui.expandedFolders[folderId] = true;
          s.ui.maxKey = null;
        });
      },

      toggleFolder: (folderId) =>
        set((s) => {
          s.ui.expandedFolders[folderId] = !s.ui.expandedFolders[folderId];
        }),

      collapseAll: () =>
        set((s) => {
          if (s.ui.mode === 'ide') {
            s.ui.ide.expanded = {};
          } else if (s.ui.mode === 'browser') {
            s.ui.browser.openGroups = {};
          } else {
            s.ui.expandedFolders = {};
            s.ui.expanded = {};
          }
        }),

      revealFolder: (folderId) => {
        const folder = folderById(get(), folderId);
        if (folder) {
          window.rout.folders.reveal(folder.path).catch(() => undefined);
        }
      },

      // -------------------------------------------------------------- agents & panes

      openAgent: (folderId, agentId) => {
        const state = get();
        const folder = folderById(state, folderId);
        if (!folder) {
          toast('Add a folder first, then open agents in it');
          return;
        }
        const available = state.availability?.[agentId];
        set((s) => {
          const list = (s.ui.open[folderId] ??= []);
          if (!list.includes(agentId)) {
            list.push(agentId);
          }
          s.ui.hidden[folderId] = (s.ui.hidden[folderId] ?? []).filter((id) => id !== agentId);
          s.ui.active = folderId;
          s.ui.expandedFolders[folderId] = true;
          s.ui.maxKey = null;
          if (s.ui.mode === 'browser' || s.ui.mode === 'motion') {
            s.ui.mode = 'agents';
          }
          if (s.ui.mode === 'ide') {
            s.ui.ide.dockAgent[folderId] = agentId;
          }
          const chat = ensureCurrentChat(s, folderId, agentId);
          if (chat.messages.length && chat.status !== 'working') {
            s.catchup[chat.id] = true;
          }
          s.overlay = null;
        });
        if (available?.available !== false) {
          window.rout.agents.warm({ folderId, agentId, cwd: folder.path }).catch(() => undefined);
        }
        get().flash(`a:${folderId}:${agentId}`);
        focusComposer(get().ui.mode === 'ide' ? `d:${folderId}:${agentId}` : `a:${folderId}:${agentId}`);
      },

      closeAgent: (folderId, agentId) => {
        window.rout.agents.stop({ folderId, agentId }).catch(() => undefined);
        for (const desktop of paneDocks(get(), folderId, agentId)) {
          // A window opened for this folder closes with it; an app's only window goes back to being a normal window.
          get().releaseDock(desktop.id, EDITOR_APPS.has(desktop.appKey) ? 'close' : 'minimize');
        }
        set((s) => {
          delete s.ui.paneMode[sk(folderId, agentId)];
          delete s.ui.paneWindow[sk(folderId, agentId)];
          s.ui.open[folderId] = (s.ui.open[folderId] ?? []).filter((id) => id !== agentId);
          s.ui.pins = s.ui.pins.filter((pin) => !(pin.folderId === folderId && pin.agentId === agentId));
          if (s.ui.maxKey === `a:${folderId}:${agentId}`) {
            s.ui.maxKey = null;
          }
          for (const chat of s.chats[folderId] ?? []) {
            if (chat.agentId === agentId && (chat.status === 'working' || chat.status === 'needs')) {
              chat.status = 'idle';
              interruptReply(chat);
              finalizeStreaming(chat);
            }
          }
          delete s.agentStatus[sk(folderId, agentId)];
        });
        toast(`${AGENT[agentId].name} closed in ${folderById(get(), folderId)?.name ?? 'this folder'} · its chats are kept`);
      },

      focusAgent: (folderId, agentId, record = true) => {
        set((s) => {
          s.ui.active = folderId;
          s.ui.expandedFolders[folderId] = true;
          s.ui.hidden[folderId] = (s.ui.hidden[folderId] ?? []).filter((id) => id !== agentId);
          if (s.ui.mode === 'browser' || s.ui.mode === 'motion') {
            s.ui.mode = 'agents';
          }
          if (s.ui.mode === 'ide') {
            s.ui.ide.dockAgent[folderId] = agentId;
          }
          if (s.ui.maxKey && !s.ui.maxKey.endsWith(`:${folderId}:${agentId}`)) {
            s.ui.maxKey = null;
          }
          ensureCurrentChat(s, folderId, agentId);
        });
        const chat = currentChat(get(), folderId, agentId);
        if (record) {
          pushNav({ folderId, agentId, chatId: chat?.id ?? null });
        }
        get().flash(`a:${folderId}:${agentId}`);
      },

      toggleAgentGroup: (folderId, agentId) =>
        set((s) => {
          const key = sk(folderId, agentId);
          s.ui.expanded[key] = !s.ui.expanded[key];
        }),

      openChat: (folderId, agentId, chatId) => {
        set((s) => {
          s.ui.current[sk(folderId, agentId)] = chatId;
        });
        get().focusAgent(folderId, agentId);
      },

      newChat: (folderId, agentId) => {
        const fresh = newChatRecord(agentId);
        set((s) => {
          (s.chats[folderId] ??= []).push(fresh);
          s.ui.current[sk(folderId, agentId)] = fresh.id;
          s.ui.expanded[sk(folderId, agentId)] = true;
        });
        get().focusAgent(folderId, agentId);
        focusComposer(get().ui.mode === 'ide' ? `d:${folderId}:${agentId}` : `a:${folderId}:${agentId}`);
      },

      deleteChat: (folderId, chatId) => {
        const chat = findChat(get(), folderId, chatId);
        if (!chat || chat.status === 'working') {
          return;
        }
        set((s) => {
          s.chats[folderId] = (s.chats[folderId] ?? []).filter((item) => item.id !== chatId);
          s.ui.pins = s.ui.pins.filter((pin) => pin.chatId !== chatId);
          const key = sk(folderId, chat.agentId);
          if (s.ui.current[key] === chatId) {
            delete s.ui.current[key];
          }
        });
      },

      hidePane: (key) => {
        if (key.startsWith('p:')) {
          set((s) => {
            s.ui.pins = s.ui.pins.filter((pin) => `p:${pin.id}` !== key);
          });
          return;
        }
        const [, folderId, agentId] = key.split(':') as [string, string, AgentId];
        set((s) => {
          const hidden = (s.ui.hidden[folderId] ??= []);
          if (!hidden.includes(agentId)) {
            hidden.push(agentId);
          }
          if (s.ui.maxKey === key) {
            s.ui.maxKey = null;
          }
        });
        toast(`${AGENT[agentId].name} hidden · click it in the sidebar to bring it back`);
      },

      closePane: (key) => {
        if (key.startsWith('p:')) {
          get().hidePane(key);
          return;
        }
        const [, folderId, agentId] = key.split(':') as [string, string, AgentId];
        get().closeAgent(folderId, agentId);
      },

      toggleMax: (key) =>
        set((s) => {
          s.ui.maxKey = s.ui.maxKey === key ? null : key;
        }),

      dropOnPanes: (item, index) => {
        const state = get();
        const view = state.ui.active;
        if (!view) {
          toast('Select a folder first');
          return;
        }
        const source = folderById(state, item.folderId);
        if (!source || !(state.ui.open[item.folderId] ?? []).includes(item.agentId)) {
          return;
        }
        const current = currentChat(state, item.folderId, item.agentId);
        const chatId = item.chatId ?? current?.id ?? null;
        if (!chatId) {
          return;
        }
        if (item.folderId === view && (!current || chatId === current.id)) {
          // Same folder: move the pane.
          const list = paneList(state, view);
          const defaults = list.filter((pane) => !pane.pinned).map((pane) => pane.agentId);
          let before = 0;
          list.slice(0, index).forEach((pane) => {
            if (!pane.pinned && pane.agentId !== item.agentId) {
              before += 1;
            }
          });
          const reordered = defaults.filter((id) => id !== item.agentId);
          reordered.splice(before, 0, item.agentId);
          const visible = new Set(reordered);
          let cursor = 0;
          set((s) => {
            s.ui.hidden[view] = (s.ui.hidden[view] ?? []).filter((id) => id !== item.agentId);
            if (!visible.size) {
              return;
            }
            s.ui.order = s.ui.order.map((id) => (visible.has(id) ? reordered[cursor++] : id));
          });
          get().flash(`a:${view}:${item.agentId}`);
          return;
        }
        const existing = state.ui.pins.find(
          (pin) => (pin.viewId ?? view) === view && pin.folderId === item.folderId && pin.agentId === item.agentId && pin.chatId === chatId,
        );
        if (existing) {
          get().flash(`p:${existing.id}`);
          toast('That chat is already on screen');
          return;
        }
        const id = `pin-${uid()}`;
        set((s) => {
          for (const pin of s.ui.pins) {
            if ((pin.viewId ?? view) === view && pin.index >= index) {
              pin.index += 1;
            }
          }
          s.ui.pins.push({ id, viewId: view, folderId: item.folderId, agentId: item.agentId, chatId, index });
          s.ui.maxKey = null;
        });
        get().flash(`p:${id}`);
        toast(`${AGENT[item.agentId].name} · ${source.name} opened beside your ${folderById(state, view)?.name ?? ''} panes`);
      },

      setDrag: (item) =>
        set((s) => {
          s.drag = item;
        }),

      setSizes: (changes) =>
        set((s) => {
          Object.assign(s.ui.sizes, changes);
        }),

      setRowSizes: (changes) =>
        set((s) => {
          Object.assign(s.ui.rowSizes, changes);
        }),

      setToolsWidth: (percent) =>
        set((s) => {
          s.ui.toolsWidth = Math.max(18, Math.min(60, percent));
        }),

      setDockWidth: (px) =>
        set((s) => {
          s.ui.ide.dockWidth = Math.max(300, Math.min(900, px));
        }),

      // -------------------------------------------------------------- talking to agents

      sendPrompt: (folderId, agentId, chatId, text) => {
        const trimmed = text.trim();
        const state = get();
        const chat = findChat(state, folderId, chatId);
        if (!trimmed || !chat) {
          return;
        }
        if (chat.status === 'working') {
          toast(`${AGENT[agentId].name} is still working · stop it or wait`);
          return;
        }
        const history = chat.messages.slice();
        set((s) => {
          const target = findChat(s, folderId, chatId);
          if (!target) {
            return;
          }
          target.messages.push({ id: uid(), role: 'user', text: trimmed, at: Date.now() });
          if (target.title === 'New chat') {
            target.title = titleFrom(trimmed);
          }
          target.status = 'working';
          target.updated = Date.now();
          target.sub = 'Working…';
          delete s.errors[chatId];
          delete s.auth[chatId];
          delete s.catchup[chatId];
          s.lastPrompt[chatId] = trimmed;
        });
        dispatchPrompt(folderId, agentId, chatId, trimmed, history);
      },

      cancelTurn: (folderId, agentId, chatId) => {
        for (const request of get().permissions[chatId] ?? []) {
          window.rout.agents.permission(request.requestId, null).catch(() => undefined);
        }
        window.rout.agents.cancel({ folderId, agentId, chatId }).catch(() => undefined);
        set((s) => {
          delete s.permissions[chatId];
          delete s.auth[chatId];
        });
        const previous = cancelTimers.get(chatId);
        if (previous) {
          clearTimeout(previous);
        }
        // If the agent ignores the cancel (or never got going), stop its process.
        cancelTimers.set(
          chatId,
          setTimeout(() => {
            cancelTimers.delete(chatId);
            const chat = findChat(get(), folderId, chatId);
            if (chat && (chat.status === 'working' || chat.status === 'needs')) {
              window.rout.agents.stop({ folderId, agentId }).catch(() => undefined);
              set((s) => {
                const target = findChat(s, folderId, chatId);
                if (target) {
                  target.status = 'idle';
                  target.sub = 'Stopped';
                  interruptReply(target);
                  finalizeStreaming(target);
                  target.messages.push({ id: uid(), role: 'system', text: 'Stopped', at: Date.now() });
                }
                delete s.agentStatus[sk(folderId, agentId)];
              });
            }
          }, 5000),
        );
      },

      answerPermission: (chatId, requestId, optionId) => {
        window.rout.agents.permission(requestId, optionId).catch(() => undefined);
        set((s) => {
          s.permissions[chatId] = (s.permissions[chatId] ?? []).filter((request) => request.requestId !== requestId);
        });
      },

      authenticate: (folderId, agentId, chatId, methodId) => {
        set((s) => {
          delete s.auth[chatId];
          const chat = findChat(s, folderId, chatId);
          if (chat) {
            chat.status = 'working';
            chat.sub = 'Signing in…';
          }
        });
        window.rout.agents.authenticate({ folderId, agentId, chatId, methodId }).catch(() => undefined);
      },

      loginTerminal: (agentId) => {
        window.rout.agents
          .loginTerminal(agentId)
          .then((ok: boolean) => toast(ok ? `A terminal opened for ${AGENT[agentId].name} sign-in · come back and press Retry` : `No terminal sign-in for ${AGENT[agentId].name}`))
          .catch(() => undefined);
      },

      updateTerminal: (agentId) => {
        window.rout.agents
          .updateTerminal(agentId)
          .then((ok: boolean) => toast(ok ? `Updating ${AGENT[agentId].name} in a terminal · press Retry when it's done` : `No update command for ${AGENT[agentId].name}`))
          .catch(() => undefined);
      },

      retryStart: (folderId, agentId) => {
        const folder = folderById(get(), folderId);
        if (!folder) {
          return;
        }
        set((s) => {
          delete s.agentStatus[sk(folderId, agentId)];
        });
        window.rout.agents.warm({ folderId, agentId, cwd: folder.path }).catch(() => undefined);
      },

      restartAndResend: async (folderId, agentId, chatId) => {
        const chat = findChat(get(), folderId, chatId);
        if (!chat) {
          return;
        }
        await window.rout.agents.retry({ folderId, agentId, chatId }).catch(() => undefined);
        const lastUser = [...chat.messages].map((message, index) => ({ message, index })).reverse().find((entry) => entry.message.role === 'user');
        const text = get().lastPrompt[chatId] ?? lastUser?.message.text;
        if (!text) {
          set((s) => {
            delete s.errors[chatId];
            delete s.auth[chatId];
            const target = findChat(s, folderId, chatId);
            if (target) {
              target.status = 'idle';
            }
          });
          return;
        }
        const history = lastUser ? chat.messages.slice(0, lastUser.index) : chat.messages.slice();
        set((s) => {
          delete s.errors[chatId];
          delete s.auth[chatId];
          const target = findChat(s, folderId, chatId);
          if (target) {
            target.status = 'working';
            target.sub = 'Working…';
            target.updated = Date.now();
          }
        });
        dispatchPrompt(folderId, agentId, chatId, text, history);
      },

      dismissCatchup: (chatId) =>
        set((s) => {
          delete s.catchup[chatId];
        }),

      handleAgentEvent: (event) => {
        if (event.type === 'chunk') {
          pendingChunks.push(event);
          if (!chunkTimer) {
            chunkTimer = setTimeout(flushChunks, 50);
          }
          return;
        }
        flushChunks();
        const key = sk(event.folderId, event.agentId);
        switch (event.type) {
          case 'status':
            set((s) => {
              s.agentStatus[key] = { status: event.status, detail: event.detail, hint: event.hint };
            });
            break;
          case 'session':
            set((s) => {
              const chat = findChat(s, event.folderId, event.chatId);
              if (!chat) {
                return;
              }
              const hadSession = Boolean(chat.sessionId);
              chat.sessionId = event.sessionId;
              const earlier = chat.messages.filter((message) => message.role === 'user').length > 1;
              if (event.resumed) {
                chat.messages.splice(chat.messages.length - 1, 0, {
                  id: uid(),
                  role: 'system',
                  text: `Resumed ${AGENT[event.agentId].name}'s saved session`,
                  at: Date.now(),
                });
              } else if (earlier) {
                chat.messages.splice(chat.messages.length - 1, 0, {
                  id: uid(),
                  role: 'system',
                  text: hadSession ? 'The old session was gone · started a new one with a recap of this chat' : 'New session · Rout sent a recap of this chat',
                  at: Date.now(),
                });
              }
            });
            break;
          case 'tool':
            set((s) => {
              const chat = findChat(s, event.folderId, event.chatId);
              if (!chat) {
                return;
              }
              const id = `t:${event.toolCallId}`;
              const existing = chat.messages.find((message) => message.id === id);
              if (existing) {
                if (event.title) {
                  existing.text = event.title;
                }
                if (event.status) {
                  existing.toolStatus = event.status;
                }
                if (event.kind) {
                  existing.toolKind = event.kind;
                }
              } else {
                chat.messages.push({
                  id,
                  role: 'tool',
                  text: event.title || 'Tool call',
                  at: Date.now(),
                  toolStatus: event.status ?? 'pending',
                  toolKind: event.kind ?? 'other',
                });
              }
              if (event.title) {
                chat.sub = event.title;
              }
              chat.updated = Date.now();
            });
            break;
          case 'plan':
            set((s) => {
              const chat = findChat(s, event.folderId, event.chatId);
              if (!chat) {
                return;
              }
              let lastUser = -1;
              chat.messages.forEach((message, index) => {
                if (message.role === 'user') {
                  lastUser = index;
                }
              });
              const plan = chat.messages.slice(lastUser + 1).find((message) => message.role === 'plan');
              if (plan) {
                plan.entries = event.entries;
              } else {
                chat.messages.push({ id: uid(), role: 'plan', text: 'Plan', at: Date.now(), entries: event.entries });
              }
            });
            break;
          case 'permission':
            set((s) => {
              (s.permissions[event.chatId] ??= []).push({ requestId: event.requestId, title: event.title, options: event.options });
              const chat = findChat(s, event.folderId, event.chatId);
              if (chat) {
                chat.status = 'needs';
                chat.sub = `Needs you: ${event.title}`;
                chat.updated = Date.now();
              }
            });
            notify(event.folderId, event.agentId, event.chatId, `Needs you: ${event.title}`);
            break;
          case 'permission-done':
            set((s) => {
              s.permissions[event.chatId] = (s.permissions[event.chatId] ?? []).filter((request) => request.requestId !== event.requestId);
              const chat = findChat(s, event.folderId, event.chatId);
              if (chat && chat.status === 'needs' && !s.permissions[event.chatId].length && !s.auth[event.chatId]) {
                chat.status = 'working';
                chat.sub = 'Working…';
              }
            });
            break;
          case 'auth-required':
            set((s) => {
              s.auth[event.chatId] = { methods: event.methods, loginCommand: event.loginCommand };
              const chat = findChat(s, event.folderId, event.chatId);
              if (chat) {
                finalizeStreaming(chat);
                chat.status = 'needs';
                chat.sub = `Needs you: sign in to ${AGENT[event.agentId].name}`;
              }
            });
            notify(event.folderId, event.agentId, event.chatId, 'Needs you to sign in');
            break;
          case 'turn-end': {
            const timer = cancelTimers.get(event.chatId);
            if (timer) {
              clearTimeout(timer);
              cancelTimers.delete(event.chatId);
            }
            set((s) => {
              const chat = findChat(s, event.folderId, event.chatId);
              delete s.permissions[event.chatId];
              if (!chat) {
                return;
              }
              finalizeStreaming(chat);
              const lastAgent = [...chat.messages].reverse().find((message) => message.role === 'agent');
              if (event.stopReason !== 'end_turn') {
                interruptReply(chat);
              }
              chat.status = event.stopReason === 'cancelled' ? 'idle' : 'done';
              chat.updated = Date.now();
              chat.sub =
                event.stopReason === 'cancelled'
                  ? 'Stopped'
                  : event.stopReason === 'refusal'
                    ? 'The agent declined'
                    : event.stopReason === 'max_tokens' || event.stopReason === 'max_turn_requests'
                      ? 'Stopped at its limit · reply "continue"'
                      : summaryOf(lastAgent?.text ?? '') || 'Done';
            });
            const state = get();
            const folder = folderById(state, event.folderId);
            const chat = findChat(state, event.folderId, event.chatId);
            if (chat && event.stopReason !== 'cancelled') {
              notify(event.folderId, event.agentId, event.chatId, chat.sub ? `Finished · ${chat.sub}` : 'Finished');
            }
            if (folder && chat) {
              window.rout.folders
                .appendLog(folder.path, `- ${stamp()} · ${AGENT[event.agentId].name} · ${chat.title} · ${chat.sub}`)
                .catch(() => undefined);
              state.refreshFolderFiles(event.folderId);
              if (state.ui.tools.open && state.ui.active === event.folderId) {
                void state.loadMemory(event.folderId);
              }
            }
            break;
          }
          case 'error':
            if (!event.chatId) {
              toast(`${AGENT[event.agentId].name}: ${event.message}`);
              break;
            }
            set((s) => {
              const chatId = event.chatId as string;
              s.errors[chatId] = { message: event.message, log: event.log, hint: event.hint };
              const chat = findChat(s, event.folderId, chatId);
              if (chat) {
                interruptReply(chat);
                finalizeStreaming(chat);
                chat.status = 'error';
                chat.sub = 'Stopped with an error';
              }
            });
            break;
          default:
            break;
        }
      },

      refreshAvailability: async () => {
        try {
          const availability = (await window.rout.agents.availability()) as Record<string, AgentAvailability>;
          set((s) => {
            s.availability = availability;
          });
        } catch (error) {
          console.error('availability failed', error);
        }
      },

      setupBrief: async (folderId) => {
        const folder = folderById(get(), folderId);
        if (!folder) {
          return;
        }
        try {
          const created = (await window.rout.folders.setupBrief(folder.path, folder.name)) as string[];
          set((s) => {
            s.folderMeta[folderId] = { ...(s.folderMeta[folderId] ?? { git: false }), hasBrief: true };
          });
          toast(created.length ? `Created ${created.join(' and ')} in ${folder.name}` : 'The shared brief is already set up');
          get().refreshFolderFiles(folderId);
        } catch (error) {
          toast(`Couldn't create the brief: ${String((error as Error)?.message ?? error)}`);
        }
      },

      loadMemory: async (folderId) => {
        const folder = folderById(get(), folderId);
        if (!folder) {
          return;
        }
        const read = async (name: string) => {
          try {
            const result = (await window.rout.folders.read(folder.path, `.rout/memory/${name}`)) as FileContent;
            return result.text.split(/\r?\n/);
          } catch {
            return [] as string[];
          }
        };
        const [decisions, tasks, log] = await Promise.all([read('decisions.md'), read('tasks.md'), read('log.md')]);
        set((s) => {
          s.memory[folderId] = {
            decisions: decisions.filter((line) => /^\s*[-*]\s+\S/.test(line)).length,
            tasks: tasks.filter((line) => /^\s*[-*]\s+\[ \]\s+\S/.test(line)).length,
            log: log.filter((line) => /^\s*-\s+\S/.test(line)).length,
          };
        });
      },

      // -------------------------------------------------------------- IDE

      toggleDir: (folderId, rel) => {
        const key = fileKey(folderId, rel);
        const expanding = !get().ui.ide.expanded[key];
        set((s) => {
          s.ui.ide.expanded[key] = expanding;
          if (!rel && expanding) {
            s.ui.active = folderId;
          }
        });
        if (expanding && !get().tree[key]) {
          void get().loadDir(folderId, rel);
        }
      },

      foldIdeTree: () => {
        const state = get();
        const active = state.ui.ide.activeFile;
        const file = active ? state.ui.ide.openFiles.find((item) => fileKey(item.folderId, item.path) === active) : null;
        if (!file || !state.ui.folderList.includes(file.folderId)) {
          return;
        }
        // '', 'src', 'src/lib' for src/lib/file.ts: the folder itself and every folder on the way to the file.
        const parts = file.path.split('/').slice(0, -1);
        const ways = ['', ...parts.map((_, index) => parts.slice(0, index + 1).join('/'))];
        const toLoad = ways.filter((rel) => !state.tree[fileKey(file.folderId, rel)]);
        const changes = state.ui.folderList.some((id) => id !== file.folderId && state.ui.ide.expanded[fileKey(id, '')]) || ways.some((rel) => !state.ui.ide.expanded[fileKey(file.folderId, rel)]);
        if (!changes) {
          return;
        }
        set((s) => {
          for (const id of s.ui.folderList) {
            if (id !== file.folderId) {
              s.ui.ide.expanded[fileKey(id, '')] = false;
            }
          }
          for (const rel of ways) {
            s.ui.ide.expanded[fileKey(file.folderId, rel)] = true;
          }
        });
        for (const rel of toLoad) {
          void get().loadDir(file.folderId, rel);
        }
      },

      loadDir: async (folderId, rel) => {
        const folder = folderById(get(), folderId);
        if (!folder) {
          return;
        }
        const key = fileKey(folderId, rel);
        if (!get().tree[key]) {
          set((s) => {
            s.tree[key] = 'loading';
          });
        }
        try {
          const entries = (await window.rout.folders.list(folder.path, rel)) as FileEntry[];
          set((s) => {
            s.tree[key] = entries;
          });
        } catch (error) {
          set((s) => {
            s.tree[key] = { error: String((error as Error)?.message ?? error) };
          });
        }
      },

      openFile: (folderId, rel) => {
        const key = fileKey(folderId, rel);
        set((s) => {
          if (!s.ui.ide.openFiles.some((file) => fileKey(file.folderId, file.path) === key)) {
            s.ui.ide.openFiles.push({ folderId, path: rel });
          }
          s.ui.ide.activeFile = key;
          s.ui.mode = 'ide';
        });
        if (!get().files[key]?.content) {
          void get().loadFile(folderId, rel);
        }
      },

      loadFile: async (folderId, rel) => {
        const folder = folderById(get(), folderId);
        if (!folder) {
          return;
        }
        const key = fileKey(folderId, rel);
        set((s) => {
          const existing = s.files[key];
          s.files[key] = { ...(existing ?? { version: 0 }), loading: true };
        });
        try {
          const content = (await window.rout.folders.read(folder.path, rel)) as FileContent;
          set((s) => {
            const existing = s.files[key];
            const changed = existing?.content?.text !== content.text;
            s.files[key] = { content, version: (existing?.version ?? 0) + (changed ? 1 : 0), loading: false };
          });
        } catch (error) {
          set((s) => {
            s.files[key] = { error: String((error as Error)?.message ?? error), version: (s.files[key]?.version ?? 0) + 1, loading: false };
          });
        }
      },

      closeFile: (key) => {
        if (get().dirtyFiles[key] && !window.confirm('This file has unsaved changes. Close it anyway?')) {
          return;
        }
        set((s) => {
          const files = s.ui.ide.openFiles;
          const index = files.findIndex((file) => fileKey(file.folderId, file.path) === key);
          if (index < 0) {
            return;
          }
          files.splice(index, 1);
          delete s.dirtyFiles[key];
          if (s.ui.ide.activeFile === key) {
            const next = files[index] ?? files[index - 1];
            s.ui.ide.activeFile = next ? fileKey(next.folderId, next.path) : null;
          }
        });
      },

      setActiveFile: (key) => {
        set((s) => {
          s.ui.ide.activeFile = key;
        });
        const { folderId, path } = splitFileKey(key);
        if (!get().files[key]?.content) {
          void get().loadFile(folderId, path);
        }
      },

      markDirty: (key, dirty) => {
        if (Boolean(get().dirtyFiles[key]) === dirty) {
          return;
        }
        set((s) => {
          if (dirty) {
            s.dirtyFiles[key] = true;
          } else {
            delete s.dirtyFiles[key];
          }
        });
      },

      saveFile: async (key, text) => {
        const { folderId, path } = splitFileKey(key);
        const folder = folderById(get(), folderId);
        if (!folder) {
          return false;
        }
        try {
          await window.rout.folders.write(folder.path, path, text);
          set((s) => {
            delete s.dirtyFiles[key];
            const existing = s.files[key];
            if (existing?.content) {
              existing.content.text = text;
              existing.content.size = new Blob([text]).size;
            }
          });
          toast(`Saved ${path.split('/').pop()}`);
          return true;
        } catch (error) {
          toast(`Couldn't save: ${String((error as Error)?.message ?? error)}`);
          return false;
        }
      },

      createFile: async (folderId, rel) => {
        const folder = folderById(get(), folderId);
        if (!folder) {
          return;
        }
        try {
          const created = (await window.rout.folders.createFile(folder.path, rel)) as string;
          const parent = created.includes('/') ? created.slice(0, created.lastIndexOf('/')) : '';
          set((s) => {
            s.ui.ide.expanded[fileKey(folderId, '')] = true;
            let walk = '';
            for (const part of parent.split('/').filter(Boolean)) {
              walk = walk ? `${walk}/${part}` : part;
              s.ui.ide.expanded[fileKey(folderId, walk)] = true;
            }
            s.overlay = null;
          });
          await get().loadDir(folderId, '');
          let walk = '';
          for (const part of parent.split('/').filter(Boolean)) {
            walk = walk ? `${walk}/${part}` : part;
            await get().loadDir(folderId, walk);
          }
          get().openFile(folderId, created);
        } catch (error) {
          toast(`Couldn't create the file: ${String((error as Error)?.message ?? error)}`);
        }
      },

      folderChanged: ({ root, changes, lost }) => {
        const state = get();
        const folder = listedFolders(state).find((item) => samePath(item.path, root));
        if (!folder) {
          return;
        }
        if (lost) {
          state.refreshFolderFiles(folder.id);
          return;
        }
        const dirs = new Set<string>();
        const written = new Set<string>();
        for (const change of changes) {
          if (change.kind !== 'gone') {
            written.add(fileKey(folder.id, change.rel));
          }
          if (change.kind !== 'written') {
            dirs.add(change.rel.includes('/') ? change.rel.slice(0, change.rel.lastIndexOf('/')) : '');
          }
        }
        for (const rel of dirs) {
          // Only folders that were opened in the tree have anything to show.
          if (Array.isArray(state.tree[fileKey(folder.id, rel)])) {
            void state.loadDir(folder.id, rel);
          }
        }
        for (const file of state.ui.ide.openFiles) {
          const key = fileKey(file.folderId, file.path);
          if (written.has(key) && !state.dirtyFiles[key] && state.files[key]) {
            void state.loadFile(file.folderId, file.path);
          }
        }
      },

      refreshFolderFiles: (folderId) => {
        const state = get();
        for (const file of state.ui.ide.openFiles) {
          const key = fileKey(file.folderId, file.path);
          if (file.folderId === folderId && !state.dirtyFiles[key] && state.files[key]) {
            void state.loadFile(file.folderId, file.path);
          }
        }
        for (const key of Object.keys(state.tree)) {
          if (key.startsWith(`${folderId}:`) && state.ui.ide.expanded[key]) {
            void state.loadDir(folderId, key.slice(folderId.length + 1));
          }
        }
        set((s) => {
          for (const key of Object.keys(s.tree)) {
            if (key.startsWith(`${folderId}:`) && !s.ui.ide.expanded[key]) {
              delete s.tree[key];
            }
          }
        });
      },

      // -------------------------------------------------------------- browser

      newTab: (url) => {
        set((s) => {
          const id = `t${s.ui.browser.nextId++}`;
          const engine = SEARCH_ENGINES[s.ui.settings.searchEngine] ?? SEARCH_ENGINES.google;
          const target = url ?? engine.home;
          s.ui.browser.tabs.push({ id, url: target, title: target === engine.home ? engine.name : target });
          s.ui.browser.active = id;
          s.mountedTabs[id] = true;
          s.browserMounted = true;
          s.ui.mode = 'browser';
        });
      },

      closeTab: (id) => {
        webviews.delete(id);
        const closing = get().ui.browser.tabs.find((tab) => tab.id === id);
        if (closing?.dock?.state === 'live') {
          window.rout.dock.release(closing.dock.id, 'close').catch(() => undefined);
        }
        set((s) => {
          const tabs = s.ui.browser.tabs;
          const index = tabs.findIndex((tab) => tab.id === id);
          if (index < 0) {
            return;
          }
          tabs.splice(index, 1);
          delete s.mountedTabs[id];
          delete s.tabState[id];
          if (s.ui.browser.active === id) {
            const next = tabs[index] ?? tabs[index - 1];
            s.ui.browser.active = next?.id ?? null;
            if (next) {
              s.mountedTabs[next.id] = true;
            }
          }
        });
      },

      selectTab: (id) =>
        set((s) => {
          s.ui.browser.active = id;
          s.mountedTabs[id] = true;
          s.browserMounted = true;
          s.ui.mode = 'browser';
        }),

      navigate: (input, inNewTab = false) => {
        const text = input.trim();
        if (!text) {
          return;
        }
        const state = get();
        const url = looksLikeUrl(text) ? normalizeUrl(text) : searchUrl(text, state.ui.settings.searchEngine);
        const tab = state.ui.browser.tabs.find((item) => item.id === state.ui.browser.active);
        if (!tab || inNewTab || tab.dock) {
          state.newTab(url);
          return;
        }
        const view = webviews.get(tab.id);
        set((s) => {
          s.ui.mode = 'browser';
          s.browserMounted = true;
          s.mountedTabs[tab.id] = true;
          const target = s.ui.browser.tabs.find((item) => item.id === tab.id);
          if (target) {
            target.url = url;
          }
        });
        if (webviewReady(view)) {
          view.loadURL(url).catch(() => undefined);
        }
      },

      updateTab: (id, patch) =>
        set((s) => {
          const tab = s.ui.browser.tabs.find((item) => item.id === id);
          if (tab) {
            Object.assign(tab, patch);
          }
        }),

      setTabState: (id, patch) =>
        set((s) => {
          s.tabState[id] = { ...(s.tabState[id] ?? { loading: false, canBack: false, canForward: false, blocked: 0 }), ...patch };
        }),

      importBookmarks: async (ids) => {
        try {
          const groups = (await window.rout.browser.bookmarks(ids)) as BookmarkGroup[];
          set((s) => {
            s.ui.browser.bookmarks = groups.map((group) => ({ ...group, items: group.items.slice(0, 1500) }));
            for (const group of groups) {
              s.ui.browser.openGroups[group.id] ??= false;
            }
          });
          const total = groups.reduce((sum, group) => sum + group.items.length, 0);
          toast(
            groups.length
              ? `Imported ${total} bookmarks from ${groups.length === 1 ? groups[0].name : `${groups.length} profiles`}`
              : ids.length
                ? 'Those profiles have no bookmarks'
                : 'Bookmarks removed',
          );
        } catch (error) {
          toast(`Couldn't import bookmarks: ${String((error as Error)?.message ?? error)}`);
        }
      },

      toggleBookmarkGroup: (id) =>
        set((s) => {
          s.ui.browser.openGroups[id] = !s.ui.browser.openGroups[id];
        }),

      openIn: (browser, url) => {
        const state = get();
        const target = url ?? state.ui.browser.tabs.find((tab) => tab.id === state.ui.browser.active)?.url;
        if (!target) {
          return;
        }
        window.rout.browser
          .openIn(browser, target)
          .then((ok: boolean) => toast(ok ? `Opened in ${browser[0].toUpperCase()}${browser.slice(1)}` : `${browser} isn't installed`))
          .catch(() => undefined);
      },

      toggleShields: async () => {
        const next = !get().ui.browser.shields;
        set((s) => {
          s.ui.browser.shields = next;
        });
        try {
          await window.rout.browser.setShields(next);
          toast(next ? 'Shields on · ads and trackers blocked' : 'Shields off for all sites');
        } catch {
          toast('Shields could not start (no network for the block lists?)');
        }
      },

      // -------------------------------------------------------------- chat drawer

      toggleDrawer: (tab) =>
        set((s) => {
          if (!tab) {
            s.ui.chat.open = !s.ui.chat.open;
          } else if (s.ui.chat.open && s.ui.chat.tab === tab) {
            s.ui.chat.open = false;
          } else {
            s.ui.chat.open = true;
            s.ui.chat.tab = tab;
          }
          if (s.ui.chat.open && s.ui.chat.tab !== 'aiml') {
            s.chatWebMounted[s.ui.chat.tab] = true;
          }
        }),

      sendAiml: (text) => {
        const trimmed = text.trim();
        const state = get();
        if (!trimmed || state.aimlRequest) {
          return;
        }
        if (!state.hasAimlKey) {
          toast('Add your AIML API key first');
          return;
        }
        const model = state.ui.chat.model || pickModel(state.aimlModels, state.ui.chat.family) || 'gpt-4o';
        const requestId = uid();
        const history = [...state.ui.chat.messages, { role: 'user' as const, text: trimmed }]
          .filter((message) => message.role !== 'error')
          .slice(-24)
          .map((message) => ({ role: message.role, content: message.text }));
        set((s) => {
          s.ui.chat.messages.push({ role: 'user', text: trimmed });
          s.ui.chat.messages.push({ role: 'assistant', text: '' });
          if (s.ui.chat.messages.length > 200) {
            s.ui.chat.messages.splice(0, s.ui.chat.messages.length - 200);
          }
          s.ui.chat.model = model;
          s.aimlRequest = requestId;
        });
        window.rout.aiml.chat({ requestId, model, messages: history }).catch(() => undefined);
      },

      cancelAiml: () => {
        const requestId = get().aimlRequest;
        if (requestId) {
          window.rout.aiml.cancel(requestId);
        }
      },

      clearAiml: () =>
        set((s) => {
          s.ui.chat.messages = [];
        }),

      handleAimlEvent: (event) => {
        if (event.requestId !== get().aimlRequest) {
          return;
        }
        set((s) => {
          const messages = s.ui.chat.messages;
          const last = messages[messages.length - 1];
          if (event.type === 'chunk') {
            if (last && last.role === 'assistant') {
              last.text += event.text;
            }
            return;
          }
          if (event.type === 'error') {
            if (last && last.role === 'assistant' && !last.text) {
              messages.pop();
            }
            messages.push({ role: 'error', text: event.message });
          } else if (last && last.role === 'assistant' && !last.text) {
            messages.pop();
          }
          s.aimlRequest = null;
        });
      },

      setFamily: (family) => {
        const model = pickModel(get().aimlModels, family);
        set((s) => {
          s.ui.chat.family = family;
          if (model) {
            s.ui.chat.model = model;
          }
        });
        if (!model && get().aimlModels.length) {
          toast(`Your AIML key has no ${family} model`);
        }
      },

      setModel: (model) =>
        set((s) => {
          s.ui.chat.model = model;
        }),

      saveAimlKey: async (key) => {
        await window.rout.secrets.set('aiml', key.trim());
        const has = Boolean(await window.rout.secrets.has('aiml'));
        set((s) => {
          s.hasAimlKey = has;
        });
        toast(has ? 'AIML key saved (encrypted with Windows)' : 'AIML key removed');
        if (has) {
          await get().loadModels();
        } else {
          set((s) => {
            s.aimlModels = [];
          });
        }
      },

      loadModels: async () => {
        const result = (await window.rout.aiml.models().catch((error: unknown) => ({ error: String(error), models: [] }))) as {
          error: string | null;
          models: string[];
        };
        const models = [...result.models].sort((a, b) => a.localeCompare(b));
        set((s) => {
          s.aimlModels = models;
          s.aimlError = result.error === 'no-key' ? null : result.error;
          if (models.length && !models.includes(s.ui.chat.model)) {
            s.ui.chat.model = pickModel(models, s.ui.chat.family) ?? models[0];
          }
        });
      },

      // -------------------------------------------------------------- theme

      setPreset: (preset) =>
        set((s) => {
          const values = PRESETS[preset];
          if (values) {
            s.ui.theme = { preset, ...values };
          }
        }),

      updateTheme: (patch) =>
        set((s) => {
          s.ui.theme = { ...s.ui.theme, ...patch, preset: 'custom' };
        }),

      setCustomWallpaper: async (dataUrl) => {
        await window.rout.wallpaper.set(dataUrl);
        set((s) => {
          s.customWallpaper = dataUrl;
          s.ui.theme = { ...s.ui.theme, wallpaper: 'custom', preset: 'custom' };
        });
      },

      // -------------------------------------------------------------- overlays & feedback

      openOverlay: (overlay) =>
        set((s) => {
          s.overlay = overlay;
          s.omniOpen = false;
        }),

      closeOverlay: () =>
        set((s) => {
          s.overlay = null;
        }),

      setOmni: (value, open = true) =>
        set((s) => {
          s.omni = value;
          s.omniOpen = open;
          if (open) {
            s.overlay = null;
          }
        }),

      showToast: (text, action) => {
        toastCounter += 1;
        const id = toastCounter;
        toastAction = action ? { id, run: action.run } : null;
        set((s) => {
          s.toast = { text, id, action: action?.label };
        });
        setTimeout(
          () => {
            if (get().toast?.id === id) {
              set((s) => {
                s.toast = null;
              });
            }
          },
          action ? 6000 : 2800,
        );
      },

      runToastAction: () => {
        const toast = get().toast;
        const action = toastAction;
        if (toast && action && action.id === toast.id) {
          toastAction = null;
          set((s) => {
            s.toast = null;
          });
          action.run();
        }
      },

      flash: (key) => {
        set((s) => {
          s.flashKey = key;
        });
        setTimeout(() => {
          if (get().flashKey === key) {
            set((s) => {
              s.flashKey = null;
            });
          }
        }, 650);
      },

      // -------------------------------------------------------------- navigation

      navBack: () => {
        const state = get();
        if (state.ui.mode === 'browser') {
          const view = webviews.get(state.ui.browser.active ?? '');
          if (webviewReady(view) && view.canGoBack()) {
            view.goBack();
          }
          return;
        }
        if (state.ui.mode === 'motion') {
          window.dispatchEvent(new Event('rout:films'));
          return;
        }
        if (state.ui.mode === 'ide') {
          const files = state.ui.ide.openFiles;
          const index = files.findIndex((file) => fileKey(file.folderId, file.path) === state.ui.ide.activeFile);
          const target = files[index - 1];
          if (target) {
            state.setActiveFile(fileKey(target.folderId, target.path));
          }
          return;
        }
        const entry = state.nav.stack[state.nav.index - 1];
        if (!entry) {
          return;
        }
        set((s) => {
          s.nav.index -= 1;
          if (entry.chatId) {
            s.ui.current[sk(entry.folderId, entry.agentId)] = entry.chatId;
          }
        });
        get().focusAgent(entry.folderId, entry.agentId, false);
      },

      navForward: () => {
        const state = get();
        if (state.ui.mode === 'browser') {
          const view = webviews.get(state.ui.browser.active ?? '');
          if (webviewReady(view) && view.canGoForward()) {
            view.goForward();
          }
          return;
        }
        if (state.ui.mode === 'motion') {
          return;
        }
        if (state.ui.mode === 'ide') {
          const files = state.ui.ide.openFiles;
          const index = files.findIndex((file) => fileKey(file.folderId, file.path) === state.ui.ide.activeFile);
          const target = files[index + 1];
          if (target) {
            state.setActiveFile(fileKey(target.folderId, target.path));
          }
          return;
        }
        const entry = state.nav.stack[state.nav.index + 1];
        if (!entry) {
          return;
        }
        set((s) => {
          s.nav.index += 1;
          if (entry.chatId) {
            s.ui.current[sk(entry.folderId, entry.agentId)] = entry.chatId;
          }
        });
        get().focusAgent(entry.folderId, entry.agentId, false);
      },

      reload: () => {
        const state = get();
        if (state.ui.mode === 'browser') {
          const view = webviews.get(state.ui.browser.active ?? '');
          if (webviewReady(view)) {
            view.reload();
          }
          return;
        }
        if (state.ui.mode === 'ide') {
          for (const folder of listedFolders(state)) {
            state.refreshFolderFiles(folder.id);
          }
          toast('Files reloaded from disk');
          return;
        }
        if (state.ui.mode === 'motion') {
          window.dispatchEvent(new Event('rout:film-reload'));
          return;
        }
        void state.refreshAvailability().then(() => toast('Agent list refreshed'));
      },

      launchApp: (id) => {
        const app = get().apps.find((item) => item.id === id);
        if (!app) {
          return;
        }
        window.rout.apps
          .launch(app.appId)
          .then((ok: boolean) => toast(ok ? `Opening ${app.name}…` : `Couldn't open ${app.name}`))
          .catch(() => undefined);
      },

      togglePlugin: (kind, id) =>
        set((s) => {
          const map = s.ui.plugins[kind];
          map[id] = map[id] === false;
        }),

      openTools: (tab) => {
        set((s) => {
          s.ui.tools = { ...s.ui.tools, open: true, tab };
          s.overlay = null;
        });
        const active = get().ui.active;
        if (tab === 'library' && active) {
          void get().loadMemory(active);
        }
        if (tab === 'plugins') {
          void get().refreshAvailability();
        }
      },

      closeTools: () =>
        set((s) => {
          s.ui.tools.open = false;
        }),

      toggleTools: () => {
        const tools = get().ui.tools;
        if (tools.open) {
          get().closeTools();
        } else {
          get().openTools(tools.tab);
        }
      },

      toggleToolsWide: () =>
        set((s) => {
          s.ui.tools.wide = !s.ui.tools.wide;
        }),

      // -------------------------------------------------------------- docked windows

      openInBrowser: async (browser, url) => {
        const state = get();
        if (!state.dockAvailable) {
          state.openIn(browser, url);
          return;
        }
        const active = state.ui.browser.tabs.find((tab) => tab.id === state.ui.browser.active);
        const target = url ?? (active && !active.dock ? active.url : homePage(state));
        const name = BROWSER_NAMES[browser];
        let tabId = '';
        set((s) => {
          tabId = `t${s.ui.browser.nextId++}`;
          s.ui.browser.tabs.push({ id: tabId, url: target, title: `${name} · opening…`, dock: { id: '', hwnd: 0, exe: '', state: 'pending', browser } });
          s.ui.browser.active = tabId;
          s.browserMounted = true;
          s.ui.mode = 'browser';
        });
        const result = (await window.rout.dock.launch({ appKey: browser, url: target }).catch((error: unknown) => ({
          ok: false,
          reason: String((error as Error)?.message ?? error),
        }))) as { ok: boolean; dock?: DockInfo; reason?: string };
        if (!result.ok || !result.dock) {
          set((s) => {
            s.ui.browser.tabs = s.ui.browser.tabs.filter((tab) => tab.id !== tabId);
            if (s.ui.browser.active === tabId) {
              s.ui.browser.active = s.ui.browser.tabs[s.ui.browser.tabs.length - 1]?.id ?? null;
            }
          });
          toast(`${name}: ${result.reason ?? "couldn't open"}`);
          return;
        }
        const dock = result.dock;
        set((s) => {
          const tab = s.ui.browser.tabs.find((item) => item.id === tabId);
          if (tab) {
            tab.dock = { id: dock.id, hwnd: dock.hwnd, exe: dock.exe, state: 'live', browser };
            tab.title = dock.title || name;
          }
        });
      },

      switchEngine: async (tabId, engine) => {
        const state = get();
        const tab = tabId ? state.ui.browser.tabs.find((item) => item.id === tabId) : undefined;
        if (!tab) {
          if (engine === 'rout') {
            state.newTab();
          } else {
            await state.openInBrowser(engine);
          }
          return;
        }
        const current: BrowserEngine = tab.dock?.browser ?? 'rout';
        if (current === engine || tab.dock?.state === 'pending') {
          return;
        }
        const previous = tab.dock;
        // Carry the page over: a docked browser may have moved on since it opened, so ask it where it is now.
        let url = tab.url;
        if (previous?.state === 'live') {
          const live = (await window.rout.dock.browserUrl(previous.id).catch(() => null)) as string | null;
          if (live) {
            url = live;
          }
        }
        if (!/^https?:\/\//i.test(url)) {
          url = homePage(get());
        }
        const closePrevious = () => {
          if (previous?.state === 'live') {
            window.rout.dock.release(previous.id, 'close').catch(() => undefined);
          }
        };
        const toRout = (s: Store) => {
          const target = s.ui.browser.tabs.find((item) => item.id === tab.id);
          if (target) {
            delete target.dock;
            delete target.favicon;
            target.url = url;
            target.title = hostOf(url) || 'New tab';
          }
          s.mountedTabs[tab.id] = true;
          delete s.tabState[tab.id];
        };
        if (engine === 'rout') {
          closePrevious();
          set(toRout);
          return;
        }
        if (!state.dockAvailable) {
          state.openIn(engine, url);
          return;
        }
        const name = BROWSER_NAMES[engine];
        set((s) => {
          const target = s.ui.browser.tabs.find((item) => item.id === tab.id);
          if (target) {
            target.dock = { id: '', hwnd: 0, exe: '', state: 'pending', browser: engine };
            target.url = url;
            target.title = `${name} · opening…`;
          }
          delete s.tabState[tab.id];
        });
        closePrevious();
        const result = (await window.rout.dock.launch({ appKey: engine, url }).catch((error: unknown) => ({
          ok: false,
          reason: String((error as Error)?.message ?? error),
        }))) as { ok: boolean; dock?: DockInfo; reason?: string };
        if (!get().ui.browser.tabs.some((item) => item.id === tab.id)) {
          // The tab was closed while the browser started.
          if (result.dock) {
            window.rout.dock.release(result.dock.id, 'close').catch(() => undefined);
          }
          return;
        }
        if (!result.ok || !result.dock) {
          set(toRout);
          toast(`${name}: ${result.reason ?? "couldn't open"} · back to Rout's own tab`);
          return;
        }
        const dock = result.dock;
        set((s) => {
          const target = s.ui.browser.tabs.find((item) => item.id === tab.id);
          if (target) {
            target.dock = { id: dock.id, hwnd: dock.hwnd, exe: dock.exe, state: 'live', browser: engine };
            target.title = dock.title || name;
          }
        });
      },

      setPaneMode: async (folderId, agentId, mode) => {
        const key = sk(folderId, agentId);
        const state = get();
        const paneKey = state.ui.mode === 'ide' ? `d:${folderId}:${agentId}` : `a:${folderId}:${agentId}`;
        if (mode === 'terminal') {
          set((s) => {
            s.ui.paneMode[key] = 'terminal';
          });
          focusComposer(paneKey);
          return;
        }
        const appKey = AGENT_DESKTOP[agentId];
        const app = appKey ? state.apps.find((item) => item.id === appKey) : undefined;
        const folder = folderById(state, folderId);
        if (!appKey || !app || !folder) {
          toast(`${AGENT[agentId].name} has no desktop app on this PC`);
          return;
        }
        if (!state.dockAvailable) {
          state.launchApp(appKey);
          return;
        }
        const bound = paneDock(state, folderId, agentId);
        if (bound && bound.state !== 'detached') {
          set((s) => {
            s.ui.paneMode[key] = 'desktop';
          });
          if (bound.state === 'live') {
            setTimeout(() => get().focusDock(bound.id), 150);
          }
          return;
        }
        // Apps with a single window: move it here from its tools tab or another pane.
        const elsewhere = EDITOR_APPS.has(appKey) ? undefined : state.ui.appDocks.find((dock) => dock.appKey === appKey && dock.state === 'live');
        if (elsewhere) {
          set((s) => {
            const entry = s.ui.appDocks.find((dock) => dock.id === elsewhere.id);
            if (!entry) {
              return;
            }
            if (entry.pane) {
              s.ui.paneMode[entry.pane] = 'terminal';
            }
            entry.pane = key;
            s.ui.paneMode[key] = 'desktop';
            leaveToolsTab(s, entry.id);
          });
          setTimeout(() => get().focusDock(elsewhere.id), 150);
          return;
        }
        const pendingId = `pending-${appKey}-${uid()}`;
        set((s) => {
          s.ui.appDocks = s.ui.appDocks.filter((dock) => !(dock.pane === key && dock.state === 'detached'));
          s.ui.appDocks.push({ id: pendingId, appKey, name: app.name, icon: app.icon, hwnd: 0, exe: '', title: app.name, state: 'pending', pane: key });
          s.ui.paneMode[key] = 'desktop';
        });
        const result = (await window.rout.dock
          .launch({ appKey, appId: app.appId, folder: EDITOR_APPS.has(appKey) ? folder.path : undefined })
          .catch((error: unknown) => ({ ok: false, reason: String((error as Error)?.message ?? error) }))) as {
          ok: boolean;
          dock?: DockInfo;
          reason?: string;
        };
        const stillWanted = get().ui.appDocks.some((dock) => dock.id === pendingId);
        if (!result.ok || !result.dock || !stillWanted) {
          set((s) => {
            s.ui.appDocks = s.ui.appDocks.filter((dock) => dock.id !== pendingId);
            if (s.ui.paneMode[key] === 'desktop' && !s.ui.appDocks.some((dock) => dock.pane === key)) {
              s.ui.paneMode[key] = 'terminal';
            }
          });
          if (!stillWanted && result.dock) {
            window.rout.dock.release(result.dock.id, 'minimize').catch(() => undefined);
          } else if (!result.ok) {
            toast(`${app.name}: ${result.reason ?? "couldn't open"}`);
          }
          return;
        }
        const dock = result.dock;
        set((s) => {
          const already = s.ui.appDocks.find((item) => item.id === dock.id);
          if (already) {
            // The app brought forward a window that was already docked: move that one here.
            if (already.pane && already.pane !== key) {
              s.ui.paneMode[already.pane] = 'terminal';
            }
            already.pane = key;
            s.ui.appDocks = s.ui.appDocks.filter((item) => item.id !== pendingId);
            return;
          }
          const entry = s.ui.appDocks.find((item) => item.id === pendingId);
          if (entry) {
            Object.assign(entry, { id: dock.id, hwnd: dock.hwnd, exe: dock.exe, title: dock.title || app.name, state: 'live' });
          }
        });
      },

      selectPaneWindow: (paneKey, dockId) => {
        set((s) => {
          s.ui.paneWindow[paneKey] = dockId;
        });
        setTimeout(() => get().focusDock(dockId), 150);
      },

      openApp: async (id) => {
        const state = get();
        const app = state.apps.find((item) => item.id === id);
        if (!app) {
          return;
        }
        if (!state.dockAvailable) {
          state.launchApp(id);
          return;
        }
        const existing = state.ui.appDocks.find((dock) => dock.appKey === id && dock.state !== 'detached');
        if (existing?.pane) {
          // It's docked in an agent pane (desktop mode): go there.
          const [folderId, agentId] = existing.pane.split('|') as [string, AgentId];
          set((s) => {
            s.ui.mode = 'agents';
          });
          state.focusAgent(folderId, agentId);
          if (existing.state === 'live') {
            setTimeout(() => get().focusDock(existing.id), 150);
          }
          return;
        }
        if (existing) {
          set((s) => {
            s.ui.tools.open = true;
            s.ui.tools.tab = `app:${existing.id}`;
          });
          if (existing.state === 'live') {
            setTimeout(() => get().focusDock(existing.id), 150);
          }
          return;
        }
        const pendingId = `pending-${id}`;
        set((s) => {
          s.ui.appDocks = s.ui.appDocks.filter((dock) => !(dock.appKey === id && dock.state === 'detached'));
          s.ui.appDocks.push({ id: pendingId, appKey: id, name: app.name, icon: app.icon, hwnd: 0, exe: '', title: app.name, state: 'pending' });
          s.ui.tools.open = true;
          s.ui.tools.tab = `app:${pendingId}`;
        });
        const result = (await window.rout.dock.launch({ appKey: id, appId: app.appId }).catch((error: unknown) => ({
          ok: false,
          reason: String((error as Error)?.message ?? error),
        }))) as { ok: boolean; dock?: DockInfo; reason?: string };
        if (!result.ok || !result.dock) {
          set((s) => {
            s.ui.appDocks = s.ui.appDocks.filter((dock) => dock.id !== pendingId);
            leaveToolsTab(s, pendingId);
          });
          toast(`${app.name}: ${result.reason ?? "couldn't open"}`);
          return;
        }
        const dock = result.dock;
        set((s) => {
          const entry = s.ui.appDocks.find((item) => item.id === pendingId);
          if (entry) {
            Object.assign(entry, { id: dock.id, hwnd: dock.hwnd, exe: dock.exe, title: dock.title || app.name, state: 'live' });
          }
          if (s.ui.tools.tab === `app:${pendingId}`) {
            s.ui.tools.tab = `app:${dock.id}`;
          }
        });
      },

      dockWindow: async (hwnd, title) => {
        const dock = (await window.rout.dock.attach(hwnd, 'window').catch(() => null)) as DockInfo | null;
        if (!dock) {
          toast("That window couldn't be docked (it may have closed)");
          return;
        }
        set((s) => {
          s.overlay = null;
          s.ui.appDocks.push({
            id: dock.id,
            appKey: 'window',
            name: (dock.title || title).split(' - ').pop()?.slice(0, 28) || 'Window',
            icon: 'window',
            hwnd: dock.hwnd,
            exe: dock.exe,
            title: dock.title || title,
            state: 'live',
          });
          s.ui.tools.open = true;
          s.ui.tools.tab = `app:${dock.id}`;
        });
      },

      releaseDock: (dockId, mode) => {
        window.rout.dock.release(dockId, mode).catch(() => undefined);
        set((s) => {
          const tab = s.ui.browser.tabs.find((item) => item.dock?.id === dockId);
          if (tab) {
            const index = s.ui.browser.tabs.indexOf(tab);
            s.ui.browser.tabs.splice(index, 1);
            if (s.ui.browser.active === tab.id) {
              const next = s.ui.browser.tabs[index] ?? s.ui.browser.tabs[index - 1];
              s.ui.browser.active = next?.id ?? null;
              if (next) {
                s.mountedTabs[next.id] = true;
              }
            }
          }
          forgetPaneWindow(s, dockId);
          s.ui.appDocks = s.ui.appDocks.filter((dock) => dock.id !== dockId);
          delete s.dockChrome[dockId];
          leaveToolsTab(s, dockId);
        });
      },

      focusDock: (dockId) => {
        window.rout.dock.focus(dockId).catch(() => undefined);
      },

      handleDockEvent: (event) => {
        const state = get();
        if (event.type === 'chrome') {
          set((s) => {
            if (event.caption) {
              s.dockChrome[event.id] = event.caption;
            } else {
              delete s.dockChrome[event.id];
            }
          });
          return;
        }
        if (event.type === 'pressed') {
          // A click into a docked app counts as a click outside: menus close and the compact sidebar slides away.
          if (state.overlay && !DIALOG_KINDS.has(state.overlay.kind)) {
            state.closeOverlay();
          }
          if (state.omniOpen) {
            state.setOmni(state.omni, false);
          }
          const sidebar = document.getElementById('sidebar');
          if (sidebar?.contains(document.activeElement)) {
            (document.activeElement as HTMLElement).blur();
          }
          if (state.sidebarPeek && !sidebar?.matches(':hover')) {
            state.setSidebarPeek(false);
          }
          return;
        }
        if (event.type === 'adopted') {
          const parentTab = state.ui.browser.tabs.find((item) => item.dock?.id === event.parent);
          const parentApp = state.ui.appDocks.find((dock) => dock.id === event.parent);
          const meta = APPS.find((app) => app.id === event.appKey);
          set((s) => {
            if (parentTab?.dock) {
              // A new window from a docked browser: the next tab over.
              const id = `t${s.ui.browser.nextId++}`;
              const index = s.ui.browser.tabs.findIndex((item) => item.id === parentTab.id);
              s.ui.browser.tabs.splice(index + 1, 0, {
                id,
                url: '',
                title: event.title || BROWSER_NAMES[parentTab.dock.browser],
                dock: { id: event.id, hwnd: event.hwnd, exe: event.exe, state: 'live', browser: parentTab.dock.browser },
              });
              s.ui.browser.active = id;
              s.browserMounted = true;
              s.ui.mode = 'browser';
              return;
            }
            s.ui.appDocks.push({
              id: event.id,
              appKey: event.appKey,
              name: parentApp?.name ?? meta?.name ?? (event.title.split(' - ').pop()?.slice(0, 28) || 'Window'),
              icon: parentApp?.icon ?? meta?.icon ?? 'window',
              hwnd: event.hwnd,
              exe: event.exe,
              title: event.title,
              state: 'live',
              pane: parentApp?.pane,
            });
            if (parentApp?.pane) {
              // Same pane as the window it came from; the pane switches to it.
              s.ui.paneWindow[parentApp.pane] = event.id;
              s.ui.paneMode[parentApp.pane] = 'desktop';
            } else {
              s.ui.tools.open = true;
              s.ui.tools.tab = `app:${event.id}`;
            }
          });
          return;
        }
        const tab = state.ui.browser.tabs.find((item) => item.dock?.id === event.id);
        const app = state.ui.appDocks.find((dock) => dock.id === event.id);
        if (event.type === 'title') {
          set((s) => {
            const targetTab = s.ui.browser.tabs.find((item) => item.dock?.id === event.id);
            if (targetTab) {
              targetTab.title = event.title;
            }
            const targetApp = s.ui.appDocks.find((dock) => dock.id === event.id);
            if (targetApp) {
              targetApp.title = event.title;
            }
          });
          return;
        }
        const label = tab ? BROWSER_NAMES[tab.dock?.browser ?? 'chrome'] : app?.name ?? 'The window';
        set((s) => {
          s.ui.browser.tabs = s.ui.browser.tabs.filter((item) => item.dock?.id !== event.id);
          if (tab && s.ui.browser.active === tab.id) {
            s.ui.browser.active = s.ui.browser.tabs[s.ui.browser.tabs.length - 1]?.id ?? null;
          }
          forgetPaneWindow(s, event.id);
          s.ui.appDocks = s.ui.appDocks.filter((dock) => dock.id !== event.id);
          delete s.dockChrome[event.id];
          leaveToolsTab(s, event.id);
        });
        if (tab || app) {
          toast(event.type === 'popped' ? `${label} popped out into its own window` : `${label} closed`);
        }
      },

      reattachDocks: async () => {
        const state = get();
        if (!state.ui.settings.redock) {
          // Settings say last time's windows stay where they are: docked tabs become Rout tabs, panes go back to chat.
          set((s) => {
            for (const tab of s.ui.browser.tabs) {
              if (tab.dock) {
                delete tab.dock;
                if (!/^https?:\/\//i.test(tab.url)) {
                  tab.url = homePage(s);
                }
              }
            }
            for (const dock of s.ui.appDocks) {
              if (dock.pane) {
                s.ui.paneMode[dock.pane] = 'terminal';
              }
            }
            s.ui.appDocks = [];
            s.ui.paneWindow = {};
            if (s.ui.tools.tab.startsWith('app:')) {
              s.ui.tools.tab = 'library';
            }
            if (s.ui.browser.active) {
              s.mountedTabs[s.ui.browser.active] = true;
            }
          });
          return;
        }
        const records = [
          ...state.ui.browser.tabs
            .filter((tab) => tab.dock && tab.dock.state === 'live')
            .map((tab) => ({ id: tab.dock!.id, hwnd: tab.dock!.hwnd, exe: tab.dock!.exe, appKey: tab.dock!.browser })),
          ...state.ui.appDocks.filter((dock) => dock.state === 'live').map((dock) => ({ id: dock.id, hwnd: dock.hwnd, exe: dock.exe, appKey: dock.appKey })),
        ];
        const results = (await window.rout.dock.reattach(records).catch(() => ({}))) as Record<string, boolean>;
        set((s) => {
          for (const tab of s.ui.browser.tabs) {
            if (tab.dock && (tab.dock.state === 'pending' || (tab.dock.state === 'live' && !results[tab.dock.id]))) {
              tab.dock.state = 'detached';
            }
          }
          for (const dock of s.ui.appDocks) {
            if (dock.pane && !(dock.state === 'live' && results[dock.id])) {
              s.ui.paneMode[dock.pane] = 'terminal';
            }
          }
          s.ui.appDocks = s.ui.appDocks.filter((dock) => dock.state === 'live' && results[dock.id]);
          if (s.ui.tools.tab.startsWith('app:') && !s.ui.appDocks.some((dock) => s.ui.tools.tab === `app:${dock.id}`)) {
            s.ui.tools.tab = 'library';
          }
        });
      },

      setMaximized: (value) =>
        set((s) => {
          s.maximized = value;
        }),

      setUpdate: (update) =>
        set((s) => {
          s.update = update;
        }),

      setSetting: (patch) => {
        set((s) => {
          Object.assign(s.ui.settings, patch);
          if (!s.ui.settings.shareContext) {
            s.ui.settings.projectBriefs = [];
          }
        });
        window.rout.settings.apply(get().ui.settings).catch(() => undefined);
      },

      setFileView: (key, view) =>
        set((s) => {
          s.fileView[key] = view;
        }),

      setSidebarPeek: (open) => {
        if (get().sidebarPeek !== open) {
          set((s) => {
            s.sidebarPeek = open;
          });
        }
      },

      flushAll: () => {
        flushChunks();
        const state = get();
        if (!state.ready) {
          return;
        }
        window.rout.state.save(state.ui);
        for (const folderId of Object.keys(chatSaveTimers)) {
          clearTimeout(chatSaveTimers[folderId]);
          delete chatSaveTimers[folderId];
          const folder = folderById(state, folderId);
          if (folder && state.loaded[folderId]) {
            window.rout.folders.saveChatsSync(folder.path, trimForDisk(state.chats[folderId] ?? []));
          }
        }
      },
    };
  }),
);

// ------------------------------------------------------------------ persistence

const chatSaveTimers: Record<string, ReturnType<typeof setTimeout>> = {};
let uiSaveTimer: ReturnType<typeof setTimeout> | null = null;

// Match the native writer: 600 complete recent entries plus up to 2 MiB
// of older dialogue. Older tools and thoughts don't crowd out decisions.
function trimForDisk(chats: Chat[]): Chat[] {
  const encoder = new TextEncoder();
  return chats.map((chat) => {
    const split = chat.messages.length - 600;
    if (split <= 0) {
      return chat;
    }
    const earlier: ChatMessage[] = [];
    let bytes = 0;
    for (let i = split - 1; i >= 0 && earlier.length < 4096; i--) {
      const m = chat.messages[i];
      if (m.role !== 'user' && m.role !== 'agent' && !(m.role === 'system' && m.text === 'Stopped')) {
        continue;
      }
      bytes += encoder.encode(JSON.stringify(m)).length + 1;
      if (bytes > 2 * 1024 * 1024) {
        break;
      }
      earlier.push(m);
    }
    return { ...chat, messages: earlier.reverse().concat(chat.messages.slice(split)) };
  });
}

function scheduleChatSave(folderId: string): void {
  if (chatSaveTimers[folderId]) {
    clearTimeout(chatSaveTimers[folderId]);
  }
  chatSaveTimers[folderId] = setTimeout(() => {
    delete chatSaveTimers[folderId];
    const state = useStore.getState();
    const folder = folderById(state, folderId);
    if (!folder || !state.loaded[folderId]) {
      return;
    }
    window.rout.folders.saveChats(folder.path, trimForDisk(state.chats[folderId] ?? [])).catch((error: unknown) => {
      console.error('Could not save chats', folder.path, error);
    });
  }, 700);
}

// In the IDE only the open file's folder stays open; the others fold away. Opening another folder by hand lasts until
// the compact sidebar hides again, or another file comes to the front.
useStore.subscribe((state, previous) => {
  if (!state.ready || state.ui.mode !== 'ide') {
    return;
  }
  const fileChanged = state.ui.ide.activeFile !== previous.ui.ide.activeFile;
  const sidebarHid = previous.sidebarPeek && !state.sidebarPeek;
  const cameToIde = previous.ui.mode !== 'ide';
  if (fileChanged || sidebarHid || cameToIde) {
    state.foldIdeTree();
  }
});

// Listed folders are watched, so the tree, open files and search keep up with whatever happens in them.
function samePath(a: string, b: string): boolean {
  const plain = (path: string) => path.replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase();
  return plain(a) === plain(b);
}
let lastWatched = '';
useStore.subscribe((state, previous) => {
  if (state.loaded === previous.loaded && state.ui.folderList === previous.ui.folderList && state.ui.folders === previous.ui.folders) {
    return;
  }
  const paths = listedFolders(state)
    .filter((folder) => state.loaded[folder.id])
    .map((folder) => folder.path);
  if (paths.join('|') !== lastWatched) {
    lastWatched = paths.join('|');
    void window.rout.folders.watch(paths);
  }
});
window.rout.folders.onChanged((change) => useStore.getState().folderChanged(change));

// The main process asks before quitting while agents work, so it needs to know how many are.
let lastBusy = -1;
useStore.subscribe((state, previous) => {
  if (state.chats === previous.chats && state.ui === previous.ui) {
    return;
  }
  const busy = allWorking(state).length;
  if (busy !== lastBusy) {
    lastBusy = busy;
    window.rout.settings.busy(busy);
  }
});

useStore.subscribe((state, previous) => {
  if (!state.ready) {
    return;
  }
  if (state.ui !== previous.ui) {
    if (uiSaveTimer) {
      clearTimeout(uiSaveTimer);
    }
    uiSaveTimer = setTimeout(() => {
      uiSaveTimer = null;
      window.rout.state.save(useStore.getState().ui);
    }, 400);
  }
  if (state.chats !== previous.chats) {
    for (const [folderId, list] of Object.entries(state.chats)) {
      if (list !== previous.chats[folderId] && state.loaded[folderId]) {
        scheduleChatSave(folderId);
      }
    }
  }
});

export type { ChatMessage };
