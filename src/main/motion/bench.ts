// Rout's end of the workbench (bench-main.ts): starts it when there's something to do, stops it when there hasn't been
// for a while, which gives the graphics card its memory back.
import { app } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { hideChildConsole } from '../console';
import { motionResources } from './films';
import { toolsHome } from './programs';

const REST_AFTER = 4 * 60_000;
const STUCK = "Rout's workbench got stuck.";

interface Bench {
  child: ChildProcess;
  ask: (name: string, args: unknown) => Promise<unknown>;
  stop: () => void;
}

let bench: Promise<Bench> | null = null;
let resting: NodeJS.Timeout | null = null;
let busy = 0;

function start(): Promise<Bench> {
  return new Promise((resolve, reject) => {
    const pipe = `\\\\.\\pipe\\rout-bench-${process.pid}-${randomBytes(12).toString('hex')}`;
    const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
    let nextId = 1;
    let lastWords = '';
    const server = net.createServer();
    const fail = (why: string) => {
      const error = new Error(why);
      waiting.forEach((one) => one.reject(error));
      waiting.clear();
      server.close();
      bench = null;
      reject(error);
    };
    const timer = setTimeout(() => {
      child.kill();
      fail("Rout's workbench didn't start.");
    }, 90_000);
    server.once('connection', (socket) => {
      server.close();
      socket.on('error', () => undefined);
      createInterface({ input: socket }).on('line', (line) => {
        const message = JSON.parse(line) as { ready?: boolean; id?: number; result?: unknown; error?: string };
        if (message.ready) {
          clearTimeout(timer);
          resolve({
            child,
            ask: (name, args) =>
              new Promise((done, failed) => {
                const id = nextId++;
                waiting.set(id, { resolve: done, reject: failed });
                socket.write(`${JSON.stringify({ id, name, args })}\n`);
              }),
            stop: () => socket.destroy(),
          });
          return;
        }
        const one = waiting.get(message.id ?? 0);
        waiting.delete(message.id ?? 0);
        if (message.error) {
          one?.reject(new Error(message.error));
        } else {
          one?.resolve(message.result);
        }
      });
    });
    server.listen(pipe);
    const child = spawn(process.execPath, app.isPackaged ? ['--rout-bench'] : [app.getAppPath(), '--rout-bench'], {
      windowsHide: hideChildConsole(),
      env: { ...process.env, ROUT_BENCH_PIPE: pipe, ROUT_BENCH_PAGES: join(motionResources(), 'bench'), ROUT_BENCH_DATA: join(app.getPath('userData'), 'motion', 'bench'), ROUT_DEBUG_PORT: '' },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    child.stderr?.on('data', (data: Buffer) => {
      lastWords = (lastWords + data.toString('utf8')).slice(-600);
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      fail(error.message);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (code) {
        console.error('The workbench stopped', code, lastWords);
      }
      fail(code === 3 ? 'The model ran out of memory.' : code === 4 ? STUCK : "Rout's workbench stopped.");
    });
  });
}

/** Has the workbench do something. Models are looked for in Motion's tools folder. */
export async function onBench<T>(name: string, args: Record<string, unknown>): Promise<T> {
  if (resting) {
    clearTimeout(resting);
    resting = null;
  }
  const ask = async (): Promise<T> => {
    bench ??= start();
    return (await (await bench).ask(name, { home: toolsHome(), ...args })) as T;
  };
  busy++;
  try {
    // Stuck because of something else that was going on: a new one does it.
    return await ask().catch((error: Error) => {
      if (error.message !== STUCK) {
        throw error;
      }
      return ask();
    });
  } finally {
    busy--;
    if (!busy) {
      resting = setTimeout(restBench, REST_AFTER);
    }
  }
}

export function restBench(): void {
  void bench?.then((one) => one.stop()).catch(() => undefined);
  bench = null;
}
