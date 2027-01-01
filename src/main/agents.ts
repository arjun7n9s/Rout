// Agent host: runs each agent's official CLI over the Agent Client Protocol (ACP),
// one process per (folder, agent), with the folder as its working directory.
import { BrowserWindow, ipcMain } from 'electron';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { createHash, randomUUID } from 'node:crypto';
import * as acp from '@agentclientprotocol/sdk';
import type { AgentAvailability, AgentEvent, AgentHint, AgentId, AuthMethodInfo, ContextRequest, PromptArgs } from '../shared/types';
import { hideChildConsole } from './console';
import { hubServers, previewContext, promptBrief, type McpServer } from './hub';

/** Where Codex keeps its sign-in and plugins: it can be told to live somewhere else. */
export const codexHome = (): string => process.env.CODEX_HOME || join(homedir(), '.codex');

export interface LaunchSpec {
  label: string;
  command: string;
  args: string[];
  shell: boolean;
  login?: string;
  update?: string;
  needsEnv?: string;
}

// Launch commands come from the ACP registry (cdn.agentclientprotocol.com/registry/v1/latest/registry.json)
// or the agent's own docs for agents installed locally.
export const LAUNCH: Record<AgentId, LaunchSpec> = {
  'claude-code': { label: 'Claude Code', command: 'npx', args: ['--prefer-offline', '-y', '@agentclientprotocol/claude-agent-acp@0.118.1'], shell: true, login: 'claude' },
  codex: { label: 'Codex', command: 'npx', args: ['--prefer-offline', '-y', '@agentclientprotocol/codex-acp@2.16.1'], shell: true, login: 'codex login' },
  hermes: { label: 'Hermes', command: 'hermes', args: ['acp'], shell: false, login: 'hermes', update: 'hermes update' },
  antigravity: { label: 'Antigravity', command: 'agy', args: ['acp', '--process-per-session'], shell: false, login: 'agy', update: 'agy update' },
  gemini: { label: 'Gemini CLI', command: 'npx', args: ['--prefer-offline', '-y', '@google/gemini-cli@0.74.0', '--acp'], shell: true, needsEnv: 'GEMINI_API_KEY', login: 'npx -y @google/gemini-cli@0.74.0' },
  'grok-build': { label: 'Grok Build', command: 'grok', args: ['agent', 'stdio'], shell: false, login: 'grok', update: 'grok update' },
  kiro: { label: 'Kiro', command: 'kiro-cli', args: ['acp'], shell: false, login: 'kiro-cli login', update: 'kiro-cli update' },
  bob: { label: 'IBM Bob', command: 'npx', args: ['--prefer-offline', '-y', '@ibm/bob@2.1.0', 'acp'], shell: true },
};

const resolvedCommands = new Map<string, string | null>();

export function whereCommand(command: string): Promise<string | null> {
  if (resolvedCommands.has(command)) {
    return Promise.resolve(resolvedCommands.get(command) ?? null);
  }
  return new Promise((resolve) => {
    execFile('where.exe', [command], { windowsHide: true, timeout: 8000 }, (error, stdout) => {
      const lines = error ? [] : stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const preferred = lines.find((line) => /\.(exe|cmd|bat)$/i.test(line)) || lines[0] || null;
      resolvedCommands.set(command, preferred);
      resolve(preferred);
    });
  });
}

// Automated checks bring an agent of their own (tests/fixtures/test-agent.mjs) in place of Kiro.
if (process.env.ROUT_TEST === '1' && process.env.ROUT_TEST_AGENT) {
  LAUNCH.kiro = { label: 'Test agent', command: 'node', args: [process.env.ROUT_TEST_AGENT], shell: false };
}

async function availability(): Promise<Record<string, AgentAvailability>> {
  const result: Record<string, AgentAvailability> = {};
  for (const [agentId, spec] of Object.entries(LAUNCH)) {
    const found = await whereCommand(spec.command);
    if (!found) {
      result[agentId] = { available: false, detail: `${spec.command} isn't installed or isn't on PATH` };
    } else if (spec.needsEnv && !process.env[spec.needsEnv]) {
      result[agentId] = { available: true, detail: `needs ${spec.needsEnv} set` };
    } else if (spec.command === 'npx') {
      result[agentId] = { available: true, detail: 'runs through npx; the first start downloads the adapter' };
    } else {
      result[agentId] = { available: true, detail: found };
    }
  }
  return result;
}

export function isAuthError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  return code === -32000 || /auth(entication)? required|not (logged|signed) in|login required/i.test(message);
}

/** Turns a CLI's own complaint into something the user can act on. */
export function explain(agentId: AgentId, message: string, stderr: string): { message: string; hint?: AgentHint } {
  const spec = LAUNCH[agentId];
  const text = `${message}\n${stderr}`;
  if (/unexpected argument "?acp|unknown (sub)?command:? "?acp|unrecognized (sub)?command.*acp|invalid choice: 'acp'|no such (sub)?command.*acp/i.test(text)) {
    return {
      message: `This ${spec.label} CLI is too old for agent mode (ACP).${spec.update ? ` Update it with "${spec.update}", then retry.` : ' Update it, then retry.'}`,
      hint: spec.update ? 'update' : undefined,
    };
  }
  if (/not (logged|signed) in|please (log|sign) in|login required|unauthori[sz]ed|\b401\b|invalid api key|authentication/i.test(text)) {
    return { message, hint: spec.login ? 'login' : undefined };
  }
  return { message };
}

export function describeError(error: unknown): string {
  const { message, data } = (error ?? {}) as { message?: unknown; data?: unknown };
  const words = typeof message === 'string' ? message : String(error);
  // "Internal error" helps nobody. What went wrong is next to it.
  if (data && /^(invalid (params|request)|internal error)\.?$/i.test(words)) {
    return `${words}: ${(typeof data === 'string' ? data : ((data as { details?: string }).details ?? JSON.stringify(data))).slice(0, 400)}`;
  }
  return words;
}

export function killTree(pid: number | undefined): void {
  if (!pid) {
    return;
  }
  try {
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  } catch {
    // the process is already gone
  }
}

// npx corrupts its cache when two installs run at once, so npx-based agents start one at a time.
let npxQueue: Promise<void> = Promise.resolve();

export function acquireNpxLock(): Promise<() => void> {
  let release: () => void = () => undefined;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const previous = npxQueue;
  npxQueue = previous.then(() => next);
  return previous.then(() => release);
}

/** Makes npx worth another try: removes a half-written cache entry named in npm's error output, if that's what it was. */
export function healNpxCache(stderr: string): boolean {
  // npm sometimes loses its own lock while it reads a long list of versions (Codex' is 24 MB). The next try has it cached.
  if (/ECOMPROMISED|Lock compromised/.test(stderr)) {
    return true;
  }
  const match = stderr.replace(/\r?\n/g, '').match(/([A-Za-z]:\\[^'"]*?_npx\\[0-9a-f]{6,})\\package\.json/);
  if (!match || !existsSync(match[1])) {
    return false;
  }
  try {
    rmSync(match[1], { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

interface Downloaded {
  script: string;
  args: string[];
  bin: string;
}

/**
 * The copy of an agent that npx downloaded earlier. npx takes seconds to conclude that it already has it, so Rout starts
 * that copy itself. Null when it isn't there, or not in the version Rout asks for.
 */
export function downloaded(spec: LaunchSpec): Downloaded | null {
  const at = spec.args.findIndex((arg) => !arg.startsWith('-'));
  const wanted = spec.args[at] ?? '';
  const [, name, version] = /^(@?[^@]+)@(.+)$/.exec(wanted) ?? [];
  const cache = process.env.npm_config_cache || (process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'npm-cache'));
  if (!name || !cache) {
    return null;
  }
  // npx names the folder after what was asked for.
  const modules = join(cache, '_npx', createHash('sha512').update(wanted).digest('hex').slice(0, 16), 'node_modules');
  try {
    const info = JSON.parse(readFileSync(join(modules, name, 'package.json'), 'utf8')) as { version?: string; bin?: string | Record<string, string> };
    const file = typeof info.bin === 'string' ? info.bin : Object.values(info.bin ?? {})[0];
    const script = file ? join(modules, name, file) : '';
    return info.version === version && existsSync(script) ? { script, args: spec.args.slice(at + 1), bin: join(modules, '.bin') } : null;
  } catch {
    return null;
  }
}

type EventBody = AgentEvent extends infer E ? (E extends AgentEvent ? Omit<E, 'folderId' | 'agentId'> : never) : never;

class AgentProcess {
  readonly key: string;
  disposed = false;
  private child: ChildProcess | null = null;
  private connection: acp.ClientConnection | null = null;
  private init: acp.InitializeResponse | null = null;
  private readonly ready: Promise<void>;
  private readonly sessionToChat = new Map<string, string>();
  private readonly chatToSession = new Map<string, string>();
  private readonly replaying = new Set<string>();
  private readonly pendingAuth = new Map<string, PromptArgs>();
  private readonly preparing = new Map<string, symbol>();
  private readonly stderr: string[] = [];

  constructor(private readonly host: AcpHost, readonly folderId: string, readonly agentId: AgentId, readonly cwd: string) {
    this.key = `${folderId}|${agentId}`;
    // A process that failed to start is dropped, so the next prompt tries again (e.g. after installing the agent).
    this.ready = this.start().catch((error: unknown) => {
      this.disposed = true;
      this.host.remove(this.key, this);
      killTree(this.child?.pid);
      throw error;
    });
    this.ready.catch(() => undefined);
  }

  /** Start the agent ahead of the first prompt so the pane shows its real status. */
  async warm(): Promise<void> {
    try {
      await this.ready;
    } catch (error) {
      const explained = explain(this.agentId, describeError(error), this.stderrTail());
      this.emit({ type: 'status', status: 'exited', detail: explained.message, hint: explained.hint });
    }
  }

  private emit(body: EventBody): void {
    this.host.emit({ folderId: this.folderId, agentId: this.agentId, ...body } as AgentEvent);
  }

  private stderrTail(lines = 12): string {
    return this.stderr.slice(-lines).join('\n');
  }

  private async start(): Promise<void> {
    const spec = LAUNCH[this.agentId];
    const resolved = await whereCommand(spec.command);
    if (!resolved) {
      throw new Error(`${spec.label} isn't installed (couldn't find "${spec.command}" on PATH).`);
    }
    const usesNpx = spec.command === 'npx';
    if (usesNpx && (await this.startDownloaded(spec))) {
      this.emitReady();
      return;
    }
    const release = usesNpx ? await acquireNpxLock() : () => undefined;
    try {
      if (this.disposed) {
        throw new Error(`${spec.label} was closed before it started.`);
      }
      this.emit({
        type: 'status',
        status: 'starting',
        detail: usesNpx ? 'Starting… the first start downloads the agent adapter' : 'Starting…',
      });
      // npx has bad moments (a half-written cache, a lock it loses): it gets two more tries when that's what it was.
      for (let tries = 1; ; tries++) {
        try {
          await this.launch(spec, resolved);
          break;
        } catch (error) {
          if (!usesNpx || this.disposed || tries === 3 || !healNpxCache(this.stderr.join('\n'))) {
            throw error;
          }
          this.stderr.length = 0;
          this.emit({ type: 'status', status: 'starting', detail: 'npx tripped over its cache · starting again…' });
        }
      }
    } finally {
      release();
    }
    this.emitReady();
  }

  private emitReady(): void {
    const info = this.init?.agentInfo;
    this.emit({ type: 'status', status: 'ready', detail: info ? `${info.title || info.name} ${info.version}` : undefined });
  }

  /** Starts the copy npx has already. False when there's none or it doesn't run, and npx gets to sort it out. */
  private async startDownloaded(spec: LaunchSpec): Promise<boolean> {
    const copy = downloaded(spec);
    const node = copy && (await whereCommand('node'));
    if (!copy || !node || this.disposed) {
      return false;
    }
    this.emit({ type: 'status', status: 'starting', detail: 'Starting…' });
    try {
      await this.launch({ ...spec, args: [copy.script, ...copy.args], shell: false }, node, copy.bin);
      return true;
    } catch (error) {
      if (this.disposed) {
        throw error;
      }
      this.stderr.length = 0;
      return false;
    }
  }

  /** Spawns the agent and completes the ACP initialize handshake. `bin` goes on PATH first, as npx has it. */
  private async launch(spec: LaunchSpec, resolved: string, bin?: string): Promise<void> {
    // npx is a .cmd script, which Windows only runs through a shell; its arguments are fixed strings.
    // Agents share Rout's windowless console (see console.ts), so the tools they run never pop up a terminal.
    const child = spec.shell
      ? spawn(`${spec.command} ${spec.args.join(' ')}`, {
          cwd: this.cwd,
          shell: true,
          windowsHide: hideChildConsole(),
          env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
          stdio: ['pipe', 'pipe', 'pipe'],
        })
      : spawn(resolved, spec.args, {
          cwd: this.cwd,
          windowsHide: hideChildConsole(),
          env: { ...process.env, ...(bin ? { PATH: `${bin};${process.env.PATH ?? ''}` } : {}), FORCE_COLOR: '0', NO_COLOR: '1' },
          stdio: ['pipe', 'pipe', 'pipe'],
        });
    this.child = child;
    let ready = false;
    const failed = new Promise<never>((_resolve, reject) => {
      child.once('error', (error) => reject(error));
      child.once('exit', (code) => {
        const tail = this.stderrTail(6);
        reject(new Error(`${spec.label} stopped before it was ready (exit code ${code}).${tail ? `\n${tail}` : ''}`));
      });
    });
    failed.catch(() => undefined);
    child.stderr?.on('data', (data: Buffer) => {
      for (const line of data.toString('utf8').split(/\r?\n/)) {
        if (line.trim()) {
          this.stderr.push(line);
        }
      }
      if (this.stderr.length > 80) {
        this.stderr.splice(0, this.stderr.length - 80);
      }
    });
    child.once('exit', (code) => {
      if (ready && this.child === child) {
        this.onExit(code);
      }
    });

    const output = Writable.toWeb(child.stdin!) as unknown as WritableStream<Uint8Array>;
    const input = Readable.toWeb(child.stdout!) as unknown as ReadableStream<Uint8Array>;
    const stream = acp.ndJsonStream(output, input);
    const clientApp = acp.client({ name: 'Rout' })
      .onRequest('session/request_permission', (context) => this.onPermission(context.params, context.signal))
      .onNotification('session/update', (context) => {
        this.onUpdate(context.params);
      });
    const connection = clientApp.connect(stream);
    this.connection = connection;

    let timer: NodeJS.Timeout | null = null;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`${spec.label} didn't answer within 3 minutes.`)), 180_000);
    });
    try {
      // If the process dies, report that (with its error output) rather than "connection closed".
      const initialize = connection.agent.request('initialize', {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'rout', title: 'Rout', version: '0.1.0' },
      });
      initialize.catch(() => undefined);
      this.init = await Promise.race([
        initialize.catch(async (error: unknown) => {
          await Promise.race([failed, new Promise((resolve) => setTimeout(resolve, 1500))]);
          throw error;
        }),
        failed,
        timeout,
      ]);
      ready = true;
    } catch (error) {
      killTree(child.pid);
      throw error;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  private onExit(code: number | null): void {
    const wasRunning = !this.disposed;
    this.disposed = true;
    this.host.remove(this.key, this);
    if (wasRunning) {
      this.emit({ type: 'status', status: 'exited', detail: `exit code ${code ?? 'unknown'}` });
    }
  }

  /** Starts a session with the hub, or without it when the agent won't have it. */
  private async withHub<T>(start: (mcpServers: McpServer[]) => Promise<T>): Promise<T> {
    const servers = hubServers(LAUNCH[this.agentId].label, this.cwd);
    if (!servers.length) {
      return start([]);
    }
    try {
      return await start(servers);
    } catch (error) {
      if (isAuthError(error)) {
        throw error;
      }
      return start([]);
    }
  }

  private async ensureSession(chatId: string, storedSessionId: string | null): Promise<{ sessionId: string; restored: boolean; fresh: boolean }> {
    const known = this.chatToSession.get(chatId);
    if (known) {
      return { sessionId: known, restored: false, fresh: false };
    }
    await this.ready;
    const agent = this.connection!.agent;
    if (storedSessionId && this.init?.agentCapabilities?.loadSession) {
      this.replaying.add(storedSessionId);
      this.sessionToChat.set(storedSessionId, chatId);
      try {
        await this.withHub((mcpServers) => agent.request('session/load', { sessionId: storedSessionId, cwd: this.cwd, mcpServers }));
        this.chatToSession.set(chatId, storedSessionId);
        return { sessionId: storedSessionId, restored: true, fresh: false };
      } catch (error) {
        this.sessionToChat.delete(storedSessionId);
        if (isAuthError(error)) {
          throw error;
        }
      } finally {
        this.replaying.delete(storedSessionId);
      }
    }
    const created = await this.withHub<acp.NewSessionResponse>((mcpServers) => agent.request('session/new', { cwd: this.cwd, mcpServers }));
    this.sessionToChat.set(created.sessionId, chatId);
    this.chatToSession.set(chatId, created.sessionId);
    return { sessionId: created.sessionId, restored: false, fresh: true };
  }

  async prompt(args: PromptArgs): Promise<void> {
    const { chatId } = args;
    const turn = Symbol();
    this.preparing.set(chatId, turn);
    try {
      const { sessionId, restored, fresh } = await this.ensureSession(chatId, args.sessionId);
      if (fresh || restored) {
        this.emit({ type: 'session', chatId, sessionId, resumed: restored });
      }
      let text = args.text;
      if (fresh && args.history.length) {
        const recap = args.history
          .slice(-12)
          .map((message) => `${message.role === 'user' ? 'User' : 'Assistant'}: ${message.text.slice(0, 700)}`)
          .join('\n');
        text = `Context restored by Rout. This chat so far:\n${recap}\n\nNew message from the user:\n${args.text}`;
      }
      const reference = await promptBrief(this.cwd, { chat: chatId, query: args.text, recent: args.recent ?? [] });
      if (this.disposed || this.preparing.get(chatId) !== turn) {
        return;
      }
      this.preparing.delete(chatId);
      const prompt: acp.ContentBlock[] = [];
      if (reference) {
        prompt.push({ type: 'text', text: reference });
      }
      prompt.push({ type: 'text', text });
      const response = await this.connection!.agent.request('session/prompt', { sessionId, prompt });
      this.emit({ type: 'turn-end', chatId, stopReason: response.stopReason });
    } catch (error) {
      if (isAuthError(error)) {
        // A delayed retry needs a fresh disk read, not the previous snapshot.
        this.pendingAuth.set(chatId, { ...args, recent: undefined });
        const methods: AuthMethodInfo[] = (this.init?.authMethods ?? []).map((method) => ({
          id: method.id,
          name: method.name,
          description: method.description ?? null,
          type: (method as { type?: string }).type ?? 'agent',
        }));
        this.emit({ type: 'auth-required', chatId, methods, loginCommand: LAUNCH[this.agentId].login ?? null });
        return;
      }
      const tail = this.stderrTail();
      let message = describeError(error);
      if (/is not recognized|ENOENT/i.test(`${message}\n${tail}`)) {
        message = `${LAUNCH[this.agentId].label} couldn't start. Is it installed? (${message})`;
      }
      const explained = explain(this.agentId, message, tail);
      this.emit({ type: 'error', chatId, message: explained.message, log: tail, hint: explained.hint });
    } finally {
      if (this.preparing.get(chatId) === turn) {
        this.preparing.delete(chatId);
      }
    }
  }

  cancel(chatId: string): void {
    this.pendingAuth.delete(chatId);
    if (this.preparing.delete(chatId)) {
      this.emit({ type: 'turn-end', chatId, stopReason: 'cancelled' });
      return;
    }
    const sessionId = this.chatToSession.get(chatId);
    if (sessionId && this.connection) {
      this.connection.agent.notify('session/cancel', { sessionId }).catch(() => undefined);
    }
  }

  async authenticate(methodId: string, chatId: string): Promise<void> {
    await this.ready;
    await this.connection!.agent.request('authenticate', { methodId });
    const pending = this.pendingAuth.get(chatId);
    if (pending) {
      this.pendingAuth.delete(chatId);
      await this.prompt(pending);
    }
  }

  async retry(chatId: string): Promise<void> {
    const pending = this.pendingAuth.get(chatId);
    if (pending) {
      this.pendingAuth.delete(chatId);
      await this.prompt(pending);
    }
  }

  private onUpdate(notification: acp.SessionNotification): void {
    if (this.replaying.has(notification.sessionId)) {
      return;
    }
    const chatId = this.sessionToChat.get(notification.sessionId);
    if (!chatId) {
      return;
    }
    const update = notification.update;
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
      case 'agent_thought_chunk': {
        const content = update.content as { type: string; text?: string };
        if (content.type === 'text' && content.text) {
          this.emit({ type: 'chunk', chatId, role: update.sessionUpdate === 'agent_message_chunk' ? 'agent' : 'thought', text: content.text });
        }
        break;
      }
      case 'tool_call':
        this.emit({ type: 'tool', chatId, toolCallId: update.toolCallId, title: update.title, status: update.status ?? 'pending', kind: update.kind });
        break;
      case 'tool_call_update':
        this.emit({
          type: 'tool',
          chatId,
          toolCallId: update.toolCallId,
          title: update.title ?? undefined,
          status: update.status ?? undefined,
          kind: update.kind ?? undefined,
        });
        break;
      case 'plan':
        this.emit({ type: 'plan', chatId, entries: update.entries.map((entry) => ({ content: entry.content, status: entry.status })) });
        break;
      default:
        break;
    }
  }

  private onPermission(params: acp.RequestPermissionRequest, signal: AbortSignal): Promise<acp.RequestPermissionResponse> {
    const chatId = this.sessionToChat.get(params.sessionId) ?? '';
    const requestId = randomUUID();
    return new Promise((resolve) => {
      let settled = false;
      const finish = (optionId: string | null) => {
        if (settled) {
          return;
        }
        settled = true;
        this.host.permissions.delete(requestId);
        this.emit({ type: 'permission-done', chatId, requestId });
        resolve(optionId ? { outcome: { outcome: 'selected', optionId } } : { outcome: { outcome: 'cancelled' } });
      };
      this.host.permissions.set(requestId, finish);
      signal.addEventListener('abort', () => finish(null), { once: true });
      this.emit({
        type: 'permission',
        chatId,
        requestId,
        title: params.toolCall.title || 'The agent wants to run a tool',
        options: params.options.map((option) => ({ optionId: option.optionId, name: option.name, kind: option.kind })),
      });
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    try {
      this.connection?.close();
    } catch {
      // already closed
    }
    killTree(this.child?.pid);
  }
}

export class AcpHost {
  readonly permissions = new Map<string, (optionId: string | null) => void>();
  private readonly processes = new Map<string, AgentProcess>();

  constructor(private readonly getWindow: () => BrowserWindow | null) {}

  emit(event: AgentEvent): void {
    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('agent:event', event);
    }
  }

  private get(folderId: string, agentId: AgentId, cwd: string): AgentProcess {
    const key = `${folderId}|${agentId}`;
    let process = this.processes.get(key);
    if (process && process.cwd !== cwd) {
      throw new Error('The agent belongs to a different project. Reopen it first.');
    }
    if (!process || process.disposed) {
      process = new AgentProcess(this, folderId, agentId, cwd);
      this.processes.set(key, process);
    }
    return process;
  }

  remove(key: string, process: AgentProcess): void {
    if (this.processes.get(key) === process) {
      this.processes.delete(key);
    }
  }

  registerIpc(): void {
    ipcMain.handle('agents:availability', () => availability());
    ipcMain.handle('agents:warm', (_event, args: { folderId: string; agentId: AgentId; cwd: string }) => {
      this.get(args.folderId, args.agentId, args.cwd).warm().catch(() => undefined);
      return true;
    });
    ipcMain.handle('agents:context', (_event, folder: string, request: ContextRequest) => previewContext(folder, request));
    ipcMain.handle('agents:prompt', (_event, args: PromptArgs) => {
      this.get(args.folderId, args.agentId, args.cwd).prompt(args).catch(() => undefined);
      return true;
    });
    ipcMain.handle('agents:cancel', (_event, args: { folderId: string; agentId: AgentId; chatId: string }) => {
      this.processes.get(`${args.folderId}|${args.agentId}`)?.cancel(args.chatId);
      return true;
    });
    ipcMain.handle('agents:permission', (_event, requestId: string, optionId: string | null) => {
      this.permissions.get(requestId)?.(optionId);
      return true;
    });
    ipcMain.handle('agents:authenticate', async (_event, args: { folderId: string; agentId: AgentId; chatId: string; methodId: string }) => {
      const process = this.processes.get(`${args.folderId}|${args.agentId}`);
      if (!process) {
        return false;
      }
      try {
        await process.authenticate(args.methodId, args.chatId);
        return true;
      } catch (error) {
        this.emit({ type: 'error', folderId: args.folderId, agentId: args.agentId, chatId: args.chatId, message: `Sign-in failed: ${describeError(error)}` });
        return false;
      }
    });
    ipcMain.handle('agents:retry', async (_event, args: { folderId: string; agentId: AgentId; chatId: string }) => {
      const key = `${args.folderId}|${args.agentId}`;
      const process = this.processes.get(key);
      if (process) {
        // A fresh process picks up a login made in the terminal.
        process.dispose();
        this.processes.delete(key);
      }
      return true;
    });
    ipcMain.handle('agents:login-terminal', (_event, agentId: AgentId) => {
      const login = LAUNCH[agentId]?.login;
      if (!login) {
        return false;
      }
      spawn(`start "Rout sign-in: ${LAUNCH[agentId].label}" cmd /k ${login}`, { shell: true, detached: true, stdio: 'ignore' }).unref();
      return true;
    });
    ipcMain.handle('agents:update-terminal', (_event, agentId: AgentId) => {
      const update = LAUNCH[agentId]?.update;
      if (!update) {
        return false;
      }
      spawn(`start "Rout: update ${LAUNCH[agentId].label}" cmd /k ${update}`, { shell: true, detached: true, stdio: 'ignore' }).unref();
      return true;
    });
    ipcMain.handle('agents:stop', (_event, args: { folderId: string; agentId: AgentId }) => {
      const key = `${args.folderId}|${args.agentId}`;
      this.processes.get(key)?.dispose();
      this.processes.delete(key);
      return true;
    });
  }

  disposeAll(): void {
    for (const process of this.processes.values()) {
      process.dispose();
    }
    this.processes.clear();
  }
}
