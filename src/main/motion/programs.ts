// Finding and running the programs Motion works with. Everything runs hidden, can be stopped, and says what went wrong.
import { app } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { hideChildConsole } from '../console';

/** Where the engines and models live that Rout downloads for Motion. Shared by all films. */
export const toolsHome = (): string => process.env.ROUT_MOTION_TOOLS || join(app.getPath('userData'), 'motion', 'tools');

/** The film engine: which one, and where it lies. */
export const BLOODMOTION = {
  version: '0.5.0',
  url: 'https://github.com/bikinmotion/bloodmotion/releases/download/v0.5.0/bloodmotion-0.5.0-windows-x86_64.zip',
  sha256: '58ce39f8a9d78d338fc0312b24ada10e8effeda209a5ab98de020636aec819ac',
  megabytes: 62,
};

export const engineFolder = (): string => join(toolsHome(), `bloodmotion-${BLOODMOTION.version}`);

const located = new Map<string, Promise<string | null>>();

/** A program on PATH. Asked once a session; `again` looks anew, after something was installed. */
export function locate(name: string, again = false): Promise<string | null> {
  if (again) {
    located.delete(name);
  }
  const known = located.get(name);
  if (known) {
    return known;
  }
  const answer = new Promise<string | null>((resolve) => {
    execFile('where.exe', [name], { windowsHide: true, timeout: 8000 }, (error, stdout) => {
      const lines = error ? [] : stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      resolve(lines.find((line) => /\.(exe|cmd|bat)$/i.test(line)) ?? null);
    });
  });
  located.set(name, answer);
  return answer;
}

export interface Ran {
  code: number;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string>;
  /** Milliseconds. */
  timeout?: number;
  signal?: AbortSignal;
  onLine?: (line: string) => void;
  input?: string;
}

/** Runs a program to its end. Rejects when it can't start, takes too long or is stopped; an exit code is an answer. */
export function run(program: string, args: string[], options: RunOptions = {}): Promise<Ran> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error('Stopped.'));
      return;
    }
    const child = spawn(program, args, {
      cwd: options.cwd,
      windowsHide: hideChildConsole(),
      env: { ...process.env, ...options.env },
      stdio: [options.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let partial = '';
    let over: Error | null = null;
    const stop = (reason: Error) => {
      over ??= reason;
      if (child.pid) {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
      }
    };
    const onAbort = () => stop(new Error('Stopped.'));
    const timer = setTimeout(() => stop(new Error(`${name(program)} took longer than ${Math.round((options.timeout ?? 120_000) / 1000)} seconds.`)), options.timeout ?? 120_000);
    options.signal?.addEventListener('abort', onAbort, { once: true });
    const lines = (data: Buffer) => {
      if (options.onLine) {
        partial += data.toString('utf8');
        const parts = partial.split(/[\r\n]+/);
        partial = parts.pop() ?? '';
        parts.filter(Boolean).forEach(options.onLine);
      }
    };
    child.stdout?.on('data', (data: Buffer) => {
      out.push(data);
      lines(data);
    });
    child.stderr?.on('data', (data: Buffer) => {
      err.push(data);
      lines(data);
    });
    const done = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    };
    child.once('error', (error) => {
      done();
      reject(new Error(`${name(program)} couldn't start: ${error.message}`));
    });
    child.once('close', (code) => {
      done();
      if (over) {
        reject(over);
      } else {
        resolve({ code: code ?? -1, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
      }
    });
    if (options.input !== undefined) {
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(options.input);
    }
  });
}

/** What a program writes to its output, as it is. */
export function bytes(program: string, args: string[], signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { windowsHide: hideChildConsole(), stdio: ['ignore', 'pipe', 'ignore'], signal });
    const parts: Buffer[] = [];
    child.stdout.on('data', (part: Buffer) => parts.push(part));
    child.once('error', reject);
    child.once('close', () => resolve(Buffer.concat(parts)));
  });
}

const name = (program: string): string => program.replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|bat)$/i, '');

/** Runs a program that has to succeed. The last lines it printed say why it didn't. */
export async function must(program: string, args: string[], options: RunOptions = {}): Promise<Ran> {
  const ran = await run(program, args, options);
  if (ran.code !== 0) {
    const tail = (ran.stderr.trim() || ran.stdout.trim()).split(/\r?\n/).slice(-4).join(' ').slice(-500);
    throw new Error(`${name(program)} stopped with an error: ${tail || `exit code ${ran.code}`}`);
  }
  return ran;
}

export async function ffmpeg(args: string[], options: RunOptions = {}): Promise<Ran> {
  const program = await locate('ffmpeg');
  if (!program) {
    throw new Error('FFmpeg is missing. Get it from the Tools panel in Motion.');
  }
  return must(program, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...args], options);
}

/** Downloads one file, checks that it's the file we know, and only then puts it in place. */
export async function download(
  source: { url: string; sha256?: string },
  target: string,
  onProgress: (share: number) => void = () => undefined,
  signal?: AbortSignal,
): Promise<void> {
  await mkdir(dirname(target), { recursive: true });
  const part = `${target}.part`;
  const response = await fetch(source.url, { signal, headers: { 'User-Agent': 'Rout' } });
  if (!response.ok || !response.body) {
    throw new Error(`The download answered ${response.status}.`);
  }
  const total = Number(response.headers.get('content-length')) || 0;
  const hash = createHash('sha256');
  let got = 0;
  let told = 0;
  const file = createWriteStream(part);
  const body = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
  body.on('data', (chunk: Buffer) => {
    hash.update(chunk);
    got += chunk.length;
    if (total && (got - told > total / 100 || got === total)) {
      told = got;
      onProgress(got / total);
    }
  });
  try {
    await finished(body.pipe(file));
    const digest = hash.digest('hex');
    if (source.sha256 && digest !== source.sha256) {
      throw new Error("The download isn't the file Rout expects, so it was thrown away.");
    }
    await rm(target, { force: true });
    await rename(part, target);
  } catch (error) {
    file.destroy();
    await rm(part, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** Unpacks a zip into a new folder. Windows' own tar reads zips. */
export async function unpack(zip: string, folder: string): Promise<void> {
  const making = `${folder}.new`;
  await rm(making, { recursive: true, force: true });
  await mkdir(making, { recursive: true });
  await must(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', making], { timeout: 180_000 });
  // One folder inside the zip isn't worth a level of its own.
  const inside = await readdir(making);
  const only = inside.length === 1 && (await stat(join(making, inside[0]))).isDirectory() ? join(making, inside[0]) : making;
  await rm(folder, { recursive: true, force: true });
  for (let tries = 1; ; tries++) {
    try {
      await rename(only, folder);
      break;
    } catch (error) {
      // Antivirus programs look at new files first, and Windows won't rename the folder until they're done.
      if (tries === 40) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  if (existsSync(making)) {
    await rm(making, { recursive: true, force: true });
  }
}
