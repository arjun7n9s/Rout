// Launches the built Rout app in test mode (isolated profile, off-screen, unfocused) and drives it over the
// DevTools protocol. No npm packages needed.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import koffi from 'koffi';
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

const user32 = koffi.load('user32.dll');
const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()');
const SetForegroundWindow = user32.func('bool __stdcall SetForegroundWindow(intptr_t hwnd)');
const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32_t *pid)');

/**
 * Tests run while people work. A simulated click into a docked test window makes that app activate its top-level
 * window, which is Rout's off-screen test window, and once you've been idle a while Windows lets it take the
 * foreground (and your keyboard). If the app under test ever takes the foreground, it's handed straight back.
 */
function guardForeground(pid) {
  const owner = (hwnd) => {
    const out = [0];
    GetWindowThreadProcessId(hwnd, out);
    return out[0];
  };
  let theirs = 0;
  let handedBack = 0;
  const timer = setInterval(() => {
    const now = Number(GetForegroundWindow());
    if (!now) {
      return;
    }
    if (owner(now) !== pid) {
      theirs = now;
    } else if (theirs) {
      handedBack++;
      SetForegroundWindow(theirs);
    }
  }, 25);
  return { stop: () => clearInterval(timer), count: () => handedBack };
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
  const guard = guardForeground(child.pid);
  child.once('exit', guard.stop);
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
    guard.stop();
    try {
      socket.close();
    } catch {
      // ignore
    }
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    await sleep(800);
    // Make sure nothing of this run survives (it would sit off-screen holding its profile). Other runs go on.
    const mine = `Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${userData.replace(/'/g, "''")}') }`;
    spawnSync(
      'powershell.exe',
      ['-NoProfile', '-Command', `foreach ($i in 1..3) { ${mine} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep -Milliseconds 250 }`],
      { stdio: 'ignore' },
    );
  };
  await send('Runtime.enable');
  await send('Page.enable');
  // Resolves when the app's process ends (after a graceful quit, for example).
  const exited = new Promise((resolve) => child.once('exit', resolve));
  return { port, send, evaluate, waitFor, shot, close, exited, logs, consoleLines, userData, handedBack: guard.count };
}
