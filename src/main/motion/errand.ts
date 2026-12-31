// A small job for an agent, done in an empty folder of its own while the film goes on: a picture, a recording. It costs a
// little of the plan that agent is signed in to, so the thinking is kept short.
import type { NewSessionResponse, SessionNotification } from '@agentclientprotocol/sdk';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentId } from '../../shared/types';
import type { McpServer } from '../hub';
import { link } from './link';

export interface Errand {
  agent: AgentId;
  /** What to do, in words, one block after the other. */
  ask: string[];
  /** Files it finds in its folder: where they are now, and what they're called there. */
  bring?: Array<[path: string, name: string]>;
  /** Pictures (JPEG) it sees along with the words. */
  show?: string[];
  /** How hard it thinks. A little, if not said. */
  effort?: 'low' | 'medium';
  servers?: McpServer[];
  onUpdate?: (update: SessionNotification['update']) => void;
  signal?: AbortSignal;
}

/** Sends the agent off and gives its folder and its last words to `collect` before both are gone. */
export async function errand<T>(job: Errand, collect: (room: string, words: string) => Promise<T>): Promise<T> {
  const room = await mkdtemp(join(tmpdir(), 'rout-errand-'));
  let words = '';
  const line = await link(job.agent, room, {
    // It works in an empty folder, on something the person asked for: there is nothing to ask them again.
    permission: async ({ options }) => {
      const yes = options.find((option) => option.kind === 'allow_once') ?? options.find((option) => option.kind === 'allow_always');
      return yes ? { outcome: { outcome: 'selected', optionId: yes.optionId } } : { outcome: { outcome: 'cancelled' } };
    },
    update: ({ update }) => {
      if (update.sessionUpdate === 'agent_message_chunk') {
        words += (update.content as { text?: string }).text ?? '';
      }
      job.onUpdate?.(update);
    },
  });
  const stop = () => line.close();
  job.signal?.addEventListener('abort', stop, { once: true });
  try {
    for (const [path, name] of job.bring ?? []) {
      await copyFile(path, join(room, name));
    }
    const session: NewSessionResponse = await line.agent.request('session/new', { cwd: room, mcpServers: job.servers ?? [] });
    const effort = session.configOptions?.find((option) => option.category === 'thought_level' && option.type === 'select');
    const wanted = effort?.type === 'select' ? (effort.options as Array<{ value?: string }>).find((option) => option.value === (job.effort ?? 'low'))?.value : undefined;
    if (effort && wanted) {
      await line.agent.request('session/set_config_option', { sessionId: session.sessionId, configId: effort.id, value: wanted }).catch(() => undefined);
    }
    const pictures = await Promise.all((job.show ?? []).map(async (path) => ({ type: 'image' as const, data: (await readFile(path)).toString('base64'), mimeType: 'image/jpeg' })));
    await line.agent.request('session/prompt', { sessionId: session.sessionId, prompt: [...pictures, ...job.ask.map((text) => ({ type: 'text' as const, text }))] });
    if (job.signal?.aborted) {
      throw new Error('Stopped.');
    }
    return await collect(room, words.trim());
  } finally {
    job.signal?.removeEventListener('abort', stop);
    line.close();
    setTimeout(() => void rm(room, { recursive: true, force: true }).catch(() => undefined), 1500);
  }
}
