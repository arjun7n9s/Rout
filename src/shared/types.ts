// Types shared by the main process, the preload bridge and the renderer.

export type AgentId = 'claude-code' | 'codex' | 'hermes' | 'antigravity' | 'gemini' | 'grok-build' | 'kiro' | 'bob';

export type ChatStatus = 'idle' | 'working' | 'done' | 'needs' | 'error';

export interface ChatMessage {
  id: string;
  role: 'user' | 'agent' | 'thought' | 'tool' | 'plan' | 'system' | 'error';
  text: string;
  at: number;
  streaming?: boolean;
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

export interface PromptArgs {
  folderId: string;
  agentId: AgentId;
  cwd: string;
  chatId: string;
  sessionId: string | null;
  text: string;
  history: Array<{ role: 'user' | 'agent'; text: string }>;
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

export type DockEvent =
  | { type: 'closed' | 'popped'; id: string }
  | { type: 'title'; id: string; title: string }
  /** A docked app opened another window while you worked in it; it was docked too, next to `parent`. */
  | { type: 'adopted'; id: string; parent: string; appKey: string; hwnd: number; exe: string; title: string };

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
