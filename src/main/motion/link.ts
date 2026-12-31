// A line to an agent for one film: its official program, started in the film's folder and spoken to over the Agent Client
// Protocol. agents.ts does the same for the panes; this one hands over tools and passes on everything the agent sends.
import * as acp from '@agentclientprotocol/sdk';
import { spawn, type ChildProcess } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import type { AgentId } from '../../shared/types';
import { acquireNpxLock, downloaded, healNpxCache, killTree, LAUNCH, whereCommand, type LaunchSpec } from '../agents';
import { hideChildConsole } from '../console';

export interface LinkHandlers {
  update: (update: acp.SessionNotification) => void;
  permission: (request: acp.RequestPermissionRequest, signal: AbortSignal) => Promise<acp.RequestPermissionResponse>;
  /** The program ended by itself. */
  gone?: (why: string) => void;
}

export interface Link {
  agent: acp.ClientConnection['agent'];
  init: acp.InitializeResponse;
  lastWords: (lines?: number) => string;
  close: () => void;
}

async function open(spec: LaunchSpec, command: string, cwd: string, handlers: LinkHandlers, bin?: string): Promise<Link> {
  const env = { ...process.env, ...(bin ? { PATH: `${bin};${process.env.PATH ?? ''}` } : {}), FORCE_COLOR: '0', NO_COLOR: '1' };
  const options = { cwd, windowsHide: hideChildConsole(), env, stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe'] };
  // npx is a script that Windows only runs through a shell; its arguments are fixed.
  const child: ChildProcess = spec.shell ? spawn(`${spec.command} ${spec.args.join(' ')}`, { ...options, shell: true }) : spawn(command, spec.args, options);
  const words: string[] = [];
  const lastWords = (lines = 12): string => words.slice(-lines).join('\n');
  child.stderr?.on('data', (data: Buffer) => {
    words.push(...data.toString('utf8').split(/\r?\n/).filter((line) => line.trim()));
    words.splice(0, Math.max(0, words.length - 80));
  });
  let state: 'opening' | 'open' | 'closed' = 'opening';
  const failed = new Promise<never>((_resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => {
      reject(new Error(`${spec.label} stopped before it was ready (exit code ${code}).${words.length ? `\n${lastWords(6)}` : ''}`));
      if (state === 'open') {
        state = 'closed';
        handlers.gone?.(`${spec.label} stopped (exit code ${code ?? 'unknown'}).`);
      }
    });
  });
  failed.catch(() => undefined);
  const connection = acp
    .client({ name: 'Rout' })
    .onRequest('session/request_permission', (context) => handlers.permission(context.params, context.signal))
    .onNotification('session/update', (context) => handlers.update(context.params))
    .connect(acp.ndJsonStream(Writable.toWeb(child.stdin!) as unknown as WritableStream<Uint8Array>, Readable.toWeb(child.stdout!) as unknown as ReadableStream<Uint8Array>));
  const close = (): void => {
    state = 'closed';
    try {
      connection.close();
    } catch {
      // closed already
    }
    killTree(child.pid);
  };
  let timer: NodeJS.Timeout | undefined;
  try {
    const hello = connection.agent.request('initialize', {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'rout', title: 'Rout', version: '0.1.0' },
    });
    hello.catch(() => undefined);
    const init = await Promise.race([
      hello.catch(async (error: unknown) => {
        // If the program died, its own words say more than "connection closed".
        await Promise.race([failed, new Promise((resolve) => setTimeout(resolve, 1500))]);
        throw error;
      }),
      failed,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${spec.label} didn't answer within 3 minutes.`)), 180_000);
      }),
    ]);
    state = 'open';
    return { agent: connection.agent, init, lastWords, close };
  } catch (error) {
    close();
    throw Object.assign(error instanceof Error ? error : new Error(String((error as { message?: string })?.message ?? error)), { log: lastWords() });
  } finally {
    clearTimeout(timer);
  }
}

/** Starts an agent in a folder. npx-run ones start from the copy npx has already, when it has one. */
export async function link(agentId: AgentId, cwd: string, handlers: LinkHandlers): Promise<Link> {
  const spec = LAUNCH[agentId];
  const command = await whereCommand(spec.command);
  if (!command) {
    throw new Error(`${spec.label} isn't installed (couldn't find "${spec.command}" on PATH).`);
  }
  if (spec.command !== 'npx') {
    return open(spec, command, cwd, handlers);
  }
  const copy = downloaded(spec);
  const node = copy && (await whereCommand('node'));
  if (copy && node) {
    try {
      return await open({ ...spec, args: [copy.script, ...copy.args], shell: false }, node, cwd, handlers, copy.bin);
    } catch {
      // npx gets to sort it out.
    }
  }
  const release = await acquireNpxLock();
  try {
    for (let tries = 1; ; tries++) {
      try {
        return await open(spec, command, cwd, handlers);
      } catch (error) {
        if (tries === 3 || !healNpxCache((error as { log?: string }).log ?? '')) {
          throw error;
        }
      }
    }
  } finally {
    release();
  }
}
