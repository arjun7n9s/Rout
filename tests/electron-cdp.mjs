// Launches the built Rout app in test mode (isolated profile, off-screen, unfocused) and drives it over the
// DevTools protocol. No npm packages needed.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const appRoot = path.resolve(here, '..');
export const checkDir = path.join(appRoot, '.check');
export const shotsDir = path.join(appRoot, 'shots');
const electronExe = path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron.exe');
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getJson(url, attempts = 120) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      // Something else on the port may accept the connection and never answer.
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) {
        return await response.json();
      }
    } catch {
      // not up yet
    }
    await sleep(250);
  }
  throw new Error(`DevTools endpoint not reachable: ${url}`);
}

/** The preferred DevTools port, or any free one when another program already holds it. */
function freePort(preferred) {
  const tryListen = (port) =>
    new Promise((resolve) => {
      const server = net.createServer();
      server.once('error', () => resolve(null));
      server.listen(port, '127.0.0.1', () => {
        const bound = server.address().port;
        server.close(() => resolve(bound));
      });
    });
  return tryListen(preferred).then((port) => port ?? tryListen(0));
}

/** Starts Rout from source, or a packaged build when `executable` is given (e.g. dist/win-unpacked/Rout.exe). */
export async function launchApp({ port: preferredPort = 9341, fresh = true, profile = 'userdata', executable = null, args = [] } = {}) {
  const port = await freePort(preferredPort);
  const userData = path.join(checkDir, profile);
  mkdirSync(shotsDir, { recursive: true });
  if (fresh) {
    rmSync(userData, { recursive: true, force: true });
  }
  mkdirSync(userData, { recursive: true });
  const child = spawn(executable ?? electronExe, executable ? [...args] : [appRoot, ...args], {
    cwd: appRoot,
    env: { ...process.env, ROUT_TEST: '1', ROUT_DEBUG_PORT: String(port), ROUT_USER_DATA: userData, ELECTRON_ENABLE_LOGGING: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs = [];
  child.stdout.on('data', (data) => logs.push(data.toString()));
  child.stderr.on('data', (data) => logs.push(data.toString()));

  let pageTarget = null;
  for (let attempt = 0; attempt < 80 && !pageTarget; attempt++) {
    const targets = await getJson(`http://127.0.0.1:${port}/json/list`);
    pageTarget = targets.find((target) => target.type === 'page' && /index\.html/.test(target.url));
    if (!pageTarget) {
      await sleep(250);
    }
  }
  if (!pageTarget) {
    throw new Error('Rout window never appeared');
  }
  const socket = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let nextId = 1;
  const pending = new Map();
  const consoleLines = [];
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) {
        reject(new Error(message.error.message));
      } else {
        resolve(message.result);
      }
    } else if (message.method === 'Runtime.consoleAPICalled') {
      const text = message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ');
      consoleLines.push(`[${message.params.type}] ${text}`);
    } else if (message.method === 'Runtime.exceptionThrown') {
      consoleLines.push(`[exception] ${message.params.exceptionDetails?.exception?.description ?? message.params.exceptionDetails?.text}`);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    }
    return response.result.value;
  };
  const waitFor = async (expression, timeoutMs = 15000, intervalMs = 200) => {
    const started = Date.now();
    let last;
    while (Date.now() - started < timeoutMs) {
      try {
        last = await evaluate(expression);
        if (last) {
          return last;
        }
      } catch (error) {
        last = String(error);
      }
      await sleep(intervalMs);
    }
    throw new Error(`Timed out waiting for: ${expression} (last: ${JSON.stringify(last)})`);
  };
  const shot = async (name) => {
    await evaluate("document.querySelector('.toast')?.classList.remove('show')");
    await sleep(300);
    const response = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(shotsDir, name), Buffer.from(response.data, 'base64'));
    return path.join(shotsDir, name);
  };
  const close = async () => {
    try {
      socket.close();
    } catch {
      // ignore
    }
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(800);
    // Make sure no test instance survives (it would sit off-screen holding the single-instance lock).
    spawnSync(
      'powershell.exe',
      ['-NoProfile', '-Command', `Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${electronExe.replace(/'/g, "''")}' } | Stop-Process -Force`],
      { stdio: 'ignore' },
    );
  };
  await send('Runtime.enable');
  await send('Page.enable');
  // Resolves when the app's process ends (after a graceful quit, for example).
  const exited = new Promise((resolve) => child.once('exit', resolve));
  return { send, evaluate, waitFor, shot, close, exited, logs, consoleLines, userData };
}
