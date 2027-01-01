// The only bridge between the UI and the system. The renderer has no Node access.
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { DirectorInfo, EyeTrack, Filmed, FilmState, FilmSummary, FilmView, FirstCut, MotionEvent, MotionItem, Paced, Speeds, Stone, Subject, Technique, TimelineEdit } from '../shared/motion';
import type { Righted } from '../shared/shot';
import type { AgentEvent, AgentId, AimlEvent, Chat, ContextRequest, DockEvent, DockLayoutItem, FilesStatus, FolderChanges, ProjectContext, PromptArgs, Settings, ShelfItem, UpdateState, UsageReport } from '../shared/types';

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

/** Motion's answers come wrapped, so an error keeps its own words on the way here. */
async function motion<T>(name: string, ...args: unknown[]): Promise<T> {
  const answer = (await ipcRenderer.invoke(`motion:${name}`, ...args)) as { ok?: T; error?: string };
  if (answer.error !== undefined) {
    throw new Error(answer.error);
  }
  return answer.ok as T;
}

interface OpenedFilm {
  film: FilmState;
  items: MotionItem[];
  director: DirectorInfo;
}

const api = {
  state: {
    load: () => ipcRenderer.invoke('state:load'),
    save: (state: unknown) => ipcRenderer.send('state:save', state),
  },
  secrets: {
    set: (name: string, value: string) => ipcRenderer.invoke('secrets:set', name, value),
    has: (name: string) => ipcRenderer.invoke('secrets:has', name),
  },
  wallpaper: {
    set: (dataUrl: string | null) => ipcRenderer.invoke('wallpaper:set', dataUrl),
    get: () => ipcRenderer.invoke('wallpaper:get'),
  },
  folders: {
    pick: () => ipcRenderer.invoke('folders:pick'),
    open: (path: string) => ipcRenderer.invoke('folders:open', path),
    exists: (path: string) => ipcRenderer.invoke('folders:exists', path),
    saveChats: (path: string, chats: Chat[]) => ipcRenderer.invoke('folders:save-chats', path, chats),
    appendLog: (path: string, line: string) => ipcRenderer.invoke('folders:append-log', path, line),
    setupBrief: (path: string, name: string) => ipcRenderer.invoke('folders:setup-brief', path, name),
    list: (path: string, rel: string) => ipcRenderer.invoke('folders:list', path, rel),
    read: (path: string, rel: string) => ipcRenderer.invoke('folders:read', path, rel),
    find: (path: string, query: string) => ipcRenderer.invoke('folders:find', path, query),
    /** The folders to keep an eye on; what happens in them comes to onChanged. */
    watch: (paths: string[]) => ipcRenderer.invoke('folders:watch', paths),
    watchStatus: () => ipcRenderer.invoke('folders:watch-status') as Promise<FilesStatus>,
    onChanged: (callback: (change: FolderChanges) => void) => subscribe<FolderChanges>('folders:changed', callback),
    reveal: (path: string, rel?: string) => ipcRenderer.invoke('folders:reveal', path, rel),
    openDefault: (path: string, rel: string) => ipcRenderer.invoke('files:open-default', path, rel) as Promise<string>,
    readAsset: (url: string) => ipcRenderer.invoke('files:read-asset', url) as Promise<Uint8Array>,
    write: (path: string, rel: string, text: string) => ipcRenderer.invoke('folders:write', path, rel, text),
    createFile: (path: string, rel: string) => ipcRenderer.invoke('folders:create-file', path, rel),
    /** Moves or copies files into a folder (rel inside the added folder `path`), never over anything. */
    place: (path: string, rel: string, paths: string[], mode: 'move' | 'copy') =>
      ipcRenderer.invoke('files:place', { root: path, rel, paths, mode }) as Promise<{ placed: string[]; error?: string }>,
    saveChatsSync: (path: string, chats: Chat[]) => ipcRenderer.sendSync('folders:save-chats-sync', path, chats) as boolean,
  },
  agents: {
    availability: () => ipcRenderer.invoke('agents:availability'),
    warm: (args: { folderId: string; agentId: AgentId; cwd: string }) => ipcRenderer.invoke('agents:warm', args),
    context: (folder: string, request: ContextRequest) => ipcRenderer.invoke('agents:context', folder, request) as Promise<ProjectContext | null>,
    prompt: (args: PromptArgs) => ipcRenderer.invoke('agents:prompt', args),
    cancel: (args: { folderId: string; agentId: AgentId; chatId: string }) => ipcRenderer.invoke('agents:cancel', args),
    permission: (requestId: string, optionId: string | null) => ipcRenderer.invoke('agents:permission', requestId, optionId),
    authenticate: (args: { folderId: string; agentId: AgentId; chatId: string; methodId: string }) => ipcRenderer.invoke('agents:authenticate', args),
    retry: (args: { folderId: string; agentId: AgentId; chatId: string }) => ipcRenderer.invoke('agents:retry', args),
    loginTerminal: (agentId: AgentId) => ipcRenderer.invoke('agents:login-terminal', agentId),
    updateTerminal: (agentId: AgentId) => ipcRenderer.invoke('agents:update-terminal', agentId),
    stop: (args: { folderId: string; agentId: AgentId }) => ipcRenderer.invoke('agents:stop', args),
    onEvent: (callback: (event: AgentEvent) => void) => subscribe<AgentEvent>('agent:event', callback),
  },
  aiml: {
    models: () => ipcRenderer.invoke('aiml:models'),
    chat: (args: { requestId: string; model: string; messages: Array<{ role: string; content: string }> }) => ipcRenderer.invoke('aiml:chat', args),
    cancel: (requestId: string) => ipcRenderer.send('aiml:cancel', requestId),
    onEvent: (callback: (event: AimlEvent) => void) => subscribe<AimlEvent>('aiml:event', callback),
  },
  browser: {
    bookmarkProfiles: () => ipcRenderer.invoke('browser:bookmark-profiles'),
    bookmarks: (ids: string[]) => ipcRenderer.invoke('browser:bookmarks', ids),
    available: () => ipcRenderer.invoke('browser:available'),
    openIn: (browser: 'chrome' | 'brave' | 'edge', url: string) => ipcRenderer.invoke('browser:open-in', browser, url),
    shields: () => ipcRenderer.invoke('browser:shields'),
    setShields: (enabled: boolean) => ipcRenderer.invoke('browser:set-shields', enabled),
    onOpenUrl: (callback: (url: string) => void) => subscribe<string>('browser:open-url', callback),
    onBlocked: (callback: (event: { webContentsId: number; count: number }) => void) =>
      subscribe<{ webContentsId: number; count: number }>('browser:blocked', callback),
  },
  motion: {
    films: () => motion<FilmSummary[]>('films'),
    preferred: () => motion<AgentId>('preferred'),
    create: (options: { name: string; width: number; height: number }) => motion<OpenedFilm>('create', options),
    open: (id: string) => motion<OpenedFilm>('open', id),
    openFolder: () => motion<OpenedFilm | null>('open-folder'),
    openPath: (path: string) => motion<OpenedFilm>('open-path', path),
    forget: (id: string) => motion<void>('forget', id),
    rename: (id: string, name: string) => motion<void>('rename', id, name),
    send: (id: string, text: string, files: string[], now = false) => motion<void>('send', id, text, files, now),
    stop: (id: string) => motion<void>('stop', id),
    warm: (id: string) => motion<void>('warm', id),
    pick: (id: string, item: string, option: string) => motion<void>('pick', id, item, option),
    restore: (id: string, item: string) => motion<boolean>('restore', id, item),
    clear: (id: string) => motion<void>('clear', id),
    choose: (id: string, option: string, value: string) => motion<void>('choose', id, option, value),
    agent: (id: string, agent: AgentId) => motion<void>('agent', id, agent),
    view: (id: string, view: FilmView) => ipcRenderer.send('motion:view', id, view),
    edit: (id: string, edits: TimelineEdit[], label: string) => motion<void>('edit', id, edits, label),
    mix: (id: string) => motion<string>('mix', id),
    /** Pictures of a clip as it was filmed, at shares of its time: without the camera and the look it was given. */
    asFilmed: (id: string, clip: string, shares: number[]) => motion<string[]>('as-filmed', id, clip, shares),
    rightOf: (id: string, clip: string) => motion<Righted>('right-of', id, clip),
    speedsOf: (id: string, clip: string) => motion<Paced>('speeds-of', id, clip),
    /** Where the thing one looks at is in a clip, in percent. */
    subjectOf: (id: string, clip: string) => motion<[number, number] | null>('subject-of', id, clip),
    /** Runs a clip at other speeds. Gives back what happened, in a few words. */
    respeed: (id: string, clip: string, wish: Speeds) => motion<string>('respeed', id, clip, wish),
    stopRespeed: (id: string, clip: string) => motion<void>('stop-respeed', id, clip),
    /** All that was filmed for a clip, or for another file in its place. */
    filmedOf: (id: string, clip: string, src?: string) => motion<Filmed>('filmed-of', id, clip, src),
    rawsOf: (id: string) => motion<Array<{ src: string; name: string; picture: string }>>('raws-of', id),
    /** Shows another moment of it, or of another file, in the same place. */
    remoment: (id: string, clip: string, moment: { src: string; from: number }) => motion<void>('remoment', id, clip, moment),
    editText: (id: string, file: string, element: string, text: string) => motion<boolean>('edit-text', id, file, element, text),
    step: (id: string, direction: -1 | 1) => motion<string | null>('step', id, direction),
    bring: (id: string, paths: string[]) => motion<string[]>('bring', id, paths),
    saveFile: (id: string, name: string, data: Uint8Array) => motion<string>('save-file', id, name, data),
    reveal: (id: string, rel = '') => motion<void>('reveal', id, rel),
    playFile: (id: string, rel: string) => motion<string>('play-file', id, rel),
    stills: (id: string, times: number[]) => motion<Array<string | null>>('stills', id, times),
    /** Where people look, all through the film. Takes a few seconds, more the first time. */
    eyes: (id: string) => motion<EyeTrack | null>('eyes', id),
    export: (id: string, options: { quality: 'draft' | 'standard' | 'high'; resolution?: string; fps?: number }) => motion<string>('export', id, options),
    handOff: (id: string, options: { resolution?: string; fps?: number }) => motion<string>('hand-off', id, options),
    stopExport: (id: string) => motion<void>('stop-export', id),
    techniques: () => motion<{ groups: Record<string, string>; list: Technique[] }>('techniques'),
    fitting: (words: string) => motion<string[]>('fitting', words),
    unlearn: (id: string) => motion<void>('unlearn', id),
    placeTechnique: (id: string, technique: string, start: number) => motion<void>('place-technique', id, technique, start),
    /** Lays a first cut out of the film's raw footage. Gives back where it begins. */
    firstCut: (id: string, wish: FirstCut) => motion<number>('first-cut', id, wish),
    stopCutting: (id: string) => motion<void>('stop-cutting', id),
    subjects: () => motion<Subject[]>('subjects'),
    /** Films a window until it's stopped. The file it became, or nothing when it was given up. */
    filmWindow: (id: string, subject: Subject, talk = false) => motion<string | null>('film-window', id, subject, talk),
    /** What was said meanwhile. at: when it began, in milliseconds since 1970. */
    heard: (at: number, data: Uint8Array) => motion<void>('heard', at, data),
    stopFilming: (giveUp = false) => motion<void>('stop-filming', giveUp),
    /** Puts a scene into the film that follows what was done in a recording. */
    follow: (id: string, rel: string, start?: number) => motion<void>('follow', id, rel, start),
    stones: () => motion<Stone[]>('stones'),
    getStone: (id: string) => motion<void>('get-stone', id),
    stopStone: (id: string) => motion<void>('stop-stone', id),
    enterLibrary: (id: string, value: string) => motion<void>('enter-library', id, value),
    lookAgain: () => motion<Stone[]>('look-again'),
    toolsSize: () => motion<number>('tools-size'),
    taste: (words?: string) => motion<string>('taste', words),
    onEvent: (callback: (event: MotionEvent) => void) => subscribe<MotionEvent>('motion:event', callback),
  },
  usage: {
    report: (force?: boolean) => ipcRenderer.invoke('usage:report', force) as Promise<UsageReport>,
    signOut: (id: string) => ipcRenderer.invoke('usage:sign-out', id) as Promise<string | null>,
  },
  dock: {
    available: () => ipcRenderer.invoke('dock:available'),
    debug: () => ipcRenderer.invoke('dock:debug'),
    windows: () => ipcRenderer.invoke('dock:windows'),
    launch: (request: { appKey: string; url?: string; appId?: string; folder?: string }) => ipcRenderer.invoke('dock:launch', request),
    attach: (hwnd: number, appKey: string) => ipcRenderer.invoke('dock:attach', hwnd, appKey),
    layout: (items: DockLayoutItem[]) => ipcRenderer.send('dock:layout', items),
    picture: (rects: Array<{ x: number; y: number; width: number; height: number }>) =>
      ipcRenderer.invoke('dock:picture', rects) as Promise<Array<{ width: number; height: number; data: Uint8Array } | null> | null>,
    release: (id: string, mode: 'close' | 'popout' | 'minimize') => ipcRenderer.invoke('dock:release', id, mode),
    focus: (id: string) => ipcRenderer.invoke('dock:focus', id),
    browserUrl: (id: string) => ipcRenderer.invoke('dock:browser-url', id),
    testPress: (point: { x: number; y: number }) => ipcRenderer.invoke('dock:test-press', point),
    testType: (text: string) => ipcRenderer.invoke('dock:test-type', text),
    testHit: (point: { x: number; y: number }) => ipcRenderer.invoke('dock:test-hit', point),
    testNcHit: (point: { x: number; y: number }) => ipcRenderer.invoke('dock:test-nc-hit', point),
    testSlowPictures: (ms: number) => ipcRenderer.invoke('dock:test-slow-pictures', ms),
    reattach: (records: Array<{ id: string; hwnd: number; exe: string; appKey: string }>) => ipcRenderer.invoke('dock:reattach', records),
    onEvent: (callback: (event: DockEvent) => void) => subscribe<DockEvent>('dock:event', callback),
  },
  shelf: {
    /** Where a dropped file lives on disk ('' for one that has no file, like an image dragged off a web page). */
    pathFor: (file: File) => webUtils.getPathForFile(file),
    addPaths: (paths: string[]) => ipcRenderer.invoke('shelf:add-paths', paths) as Promise<ShelfItem[]>,
    addData: (name: string, mime: string | null, data: Uint8Array) => ipcRenderer.invoke('shelf:add-data', { name, mime, data }) as Promise<ShelfItem | null>,
    addUrl: (url: string, name?: string) => ipcRenderer.invoke('shelf:add-url', { url, name }) as Promise<ShelfItem | null>,
    paste: () => ipcRenderer.invoke('shelf:paste') as Promise<ShelfItem[]>,
    sweep: (keep: string[]) => ipcRenderer.invoke('shelf:sweep', keep),
    thumbnail: (path: string, size: number) => ipcRenderer.invoke('shelf:thumbnail', path, size) as Promise<string | null>,
    open: (path: string) => ipcRenderer.invoke('shelf:open', path),
    reveal: (path: string) => ipcRenderer.invoke('shelf:reveal', path),
    exists: (paths: string[]) => ipcRenderer.invoke('shelf:exists', paths) as Promise<boolean[]>,
    trash: (path: string) => ipcRenderer.invoke('shelf:trash', path) as Promise<string | null>,
    untrash: (trashed: string, original: string) => ipcRenderer.invoke('shelf:untrash', trashed, original) as Promise<boolean>,
    copy: (item: ShelfItem) => ipcRenderer.invoke('shelf:copy', item) as Promise<'image' | 'text'>,
    drag: (paths: string[], icon: string | undefined, zone: { x: number; y: number; width: number; height: number }) =>
      ipcRenderer.invoke('shelf:drag', { paths, icon, zone }) as Promise<{ dropped: boolean }>,
  },
  settings: {
    apply: (settings: Settings) => ipcRenderer.invoke('settings:apply', settings),
    loginItem: (enable?: boolean) => ipcRenderer.invoke('settings:login-item', enable) as Promise<{ supported: boolean; enabled: boolean }>,
    busy: (count: number) => ipcRenderer.send('app:busy', count),
    openDataFolder: () => ipcRenderer.invoke('settings:open-data'),
    clearBrowsingData: () => ipcRenderer.invoke('browser:clear-data'),
  },
  updates: {
    state: () => ipcRenderer.invoke('update:state') as Promise<UpdateState>,
    check: () => ipcRenderer.invoke('update:check') as Promise<UpdateState>,
    install: () => ipcRenderer.invoke('update:install'),
    onState: (callback: (state: UpdateState) => void) => subscribe<UpdateState>('update:state', callback),
  },
  icons: {
    get: (apps: Array<{ key: string; appId: string }>) => ipcRenderer.invoke('icons:get', apps),
  },
  apps: {
    list: () => ipcRenderer.invoke('apps:list'),
    launch: (appId: string) => ipcRenderer.invoke('apps:launch', appId),
  },
  win: {
    minimize: () => ipcRenderer.send('win:minimize'),
    toggleMaximize: () => ipcRenderer.send('win:toggle-maximize'),
    close: () => ipcRenderer.send('win:close'),
    isMaximized: () => ipcRenderer.invoke('win:is-maximized'),
    isFocused: () => ipcRenderer.invoke('win:is-focused') as Promise<boolean>,
    focus: () => ipcRenderer.send('win:focus'),
    onMaximized: (callback: (maximized: boolean) => void) => subscribe<boolean>('win:maximized', callback),
  },
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  showItem: (path: string) => ipcRenderer.invoke('shell:show-item', path),
  testSpawn: (script: string) => ipcRenderer.invoke('console:test-spawn', script),
  testMode: process.env.ROUT_TEST === '1',
};

contextBridge.exposeInMainWorld('rout', api);

export type RoutApi = typeof api;
