// Rout's tools for films, served to whichever agent works on one (Model Context Protocol, over a pipe only this session's
// agent knows the name and key of). Long work becomes a job: agents give up on a tool after a minute or so.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import net from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { McpServer } from '../hub';
import { motionResources } from './films';

export interface Reply {
  text: string;
  /** Pictures for the agent to see: paths of JPEG files. */
  images?: string[];
  /** Sound for it to hear, a short WAV file. Only when it asked: not every agent has ears. */
  sound?: string;
}

export interface Tool {
  name: string;
  about: string;
  /** Properties of its arguments, as JSON Schema. */
  takes: Record<string, unknown>;
  needs?: string[];
  /** Changes nothing. */
  looks?: boolean;
  /** Reaches out to the internet. */
  outside?: boolean;
  run: (args: Record<string, unknown>, signal: AbortSignal) => Promise<Reply>;
}

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const PATIENCE = 42_000;

interface Job {
  work: Promise<Reply>;
  stop: AbortController;
  done: boolean;
}

export class ToolServer {
  private readonly server: net.Server;
  private readonly pipe = `\\\\.\\pipe\\rout-motion-${process.pid}-${randomBytes(9).toString('hex')}`;
  private readonly key = randomBytes(24).toString('hex');
  private readonly jobs = new Map<string, Job>();
  private nextJob = 1;
  private readonly tools: Tool[];
  private readonly guide: string;

  constructor(tools: Tool[], guide: string) {
    this.guide = guide;
    this.tools = [
      ...tools,
      {
        name: 'wait',
        about: 'Waits for a job that was still running when its tool answered, and gives its result.',
        takes: { job: { type: 'string', description: 'The name of the job, like "j3"' } },
        needs: ['job'],
        looks: true,
        run: async ({ job }) => {
          const one = this.jobs.get(String(job));
          if (!one) {
            throw new Error(`There is no job called ${String(job)}. Running: ${[...this.jobs].filter(([, item]) => !item.done).map(([id]) => id).join(', ') || 'none'}.`);
          }
          return this.settle(String(job), one);
        },
      },
    ];
    this.server = net.createServer((socket) => this.serve(socket));
    this.server.listen(this.pipe);
  }

  /** How an agent is told to start its end. */
  describe(): McpServer {
    return {
      name: 'motion',
      command: process.execPath,
      args: [join(motionResources(), 'bridge.cjs')],
      env: [
        { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
        { name: 'ROUT_MOTION_PIPE', value: this.pipe },
        { name: 'ROUT_MOTION_KEY', value: this.key },
      ],
    };
  }

  /** The person pressed stop: nothing goes on behind their back. */
  stopJobs(): void {
    for (const job of this.jobs.values()) {
      job.stop.abort();
    }
  }

  close(): void {
    this.stopJobs();
    this.server.close();
  }

  private async settle(id: string, job: Job): Promise<Reply> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), PATIENCE);
    });
    try {
      const reply = await Promise.race([job.work, late]);
      return reply ?? { text: `Still working on it. This is job "${id}": go on with something else and call wait with it later, or call wait now.` };
    } finally {
      clearTimeout(timer);
    }
  }

  private call(tool: Tool, args: Record<string, unknown>): Promise<Reply> {
    if (tool.name === 'wait') {
      return tool.run(args, new AbortController().signal);
    }
    const stop = new AbortController();
    const id = `j${this.nextJob++}`;
    const job: Job = { stop, done: false, work: tool.run(args, stop.signal).finally(() => (job.done = true)) };
    job.work.catch(() => undefined);
    this.jobs.set(id, job);
    if (this.jobs.size > 60) {
      const old = [...this.jobs].find(([, item]) => item.done);
      if (old) {
        this.jobs.delete(old[0]);
      }
    }
    return this.settle(id, job);
  }

  private serve(socket: net.Socket): void {
    socket.on('error', () => undefined);
    let known = false;
    const say = (message: object) => {
      if (!socket.destroyed) {
        socket.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
      }
    };
    createInterface({ input: socket }).on('line', (line) => {
      if (!known) {
        known = line === this.key;
        if (!known) {
          socket.destroy();
        }
        return;
      }
      if (line.trim()) {
        void this.answer(line, say);
      }
    });
  }

  private async answer(line: string, say: (message: object) => void): Promise<void> {
    let message: { id?: string | number; method?: string; params?: Record<string, unknown> };
    try {
      message = JSON.parse(line) as typeof message;
    } catch {
      say({ id: null, error: { code: -32700, message: 'Not JSON' } });
      return;
    }
    const { id, method, params = {} } = message;
    if (id === undefined) {
      return;
    }
    switch (method) {
      case 'initialize': {
        const asked = String(params.protocolVersion ?? '');
        say({
          id,
          result: { protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'motion', title: 'Rout Motion', version: '1.0.0' }, instructions: this.guide },
        });
        return;
      }
      case 'ping':
        say({ id, result: {} });
        return;
      case 'tools/list':
        say({
          id,
          result: {
            tools: this.tools.map((tool) => ({
              name: tool.name,
              description: tool.about,
              inputSchema: { type: 'object', properties: tool.takes, ...(tool.needs ? { required: tool.needs } : {}), additionalProperties: false },
              annotations: { readOnlyHint: Boolean(tool.looks), destructiveHint: false, openWorldHint: Boolean(tool.outside) },
            })),
          },
        });
        return;
      case 'tools/call': {
        const tool = this.tools.find((item) => item.name === params.name);
        if (!tool) {
          say({ id, error: { code: -32602, message: `There is no tool called ${String(params.name)}` } });
          return;
        }
        try {
          const args = (params.arguments ?? {}) as Record<string, unknown>;
          const lacking = (tool.needs ?? []).filter((name) => args[name] === undefined || args[name] === '');
          if (lacking.length) {
            throw new Error(`${tool.name} needs ${lacking.join(' and ')}.`);
          }
          const reply = await this.call(tool, args);
          const pictures = await Promise.all((reply.images ?? []).slice(0, 8).map(async (path) => ({ type: 'image', data: (await readFile(path)).toString('base64'), mimeType: 'image/jpeg' })));
          const sound = reply.sound ? [{ type: 'audio', data: (await readFile(reply.sound)).toString('base64'), mimeType: 'audio/wav' }] : [];
          say({ id, result: { content: [{ type: 'text', text: reply.text }, ...pictures, ...sound] } });
        } catch (error) {
          say({ id, result: { content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }], isError: true } });
        }
        return;
      }
      default:
        say({ id, error: { code: -32601, message: `No ${String(method)}` } });
    }
  }
}
