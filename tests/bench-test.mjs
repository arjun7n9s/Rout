// The workbench asked for several things at the same moment, the way agents do it. Two models that thought at once used to
// wait for each other forever, and with them everything else.
// Usage: npm run build, then node tests/bench-test.mjs   Needs Motion's tools: an installed Rout's, or ROUT_MOTION_TOOLS
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { appRoot, checkDir } from './electron-cdp.mjs';

const home = process.env.ROUT_MOTION_TOOLS || path.join(process.env.APPDATA ?? '', 'Rout', 'motion', 'tools');
if (!existsSync(path.join(home, 'models', 'sense-sees.onnx'))) {
  console.log('SKIP  the sense for pictures is not on this computer');
  process.exit(0);
}
const strips = path.join(appRoot, 'resources', 'motion', 'craft', 'strips');
const pictures = readdirSync(strips).slice(0, 6).map((name) => path.join(strips, name));
const jobs = [
  { name: 'sense', args: { files: pictures.slice(0, 3), texts: ['a chart', 'a street'] } },
  { name: 'sense', args: { files: pictures.slice(3), texts: ['a word', 'a face'] } },
  ...(existsSync(path.join(home, 'models', 'eyes.onnx')) ? [{ name: 'eyes', args: { files: pictures.slice(0, 2) } }] : []),
  { name: 'sheet', args: { cells: pictures.map((src) => ({ src, label: 'a strip' })), columns: 2, out: path.join(checkDir, 'bench-test.jpg') } },
];

const pipe = `\\\\.\\pipe\\rout-bench-test-${process.pid}`;
const answers = new Map();
const began = Date.now();
const server = net.createServer((socket) => {
  socket.on('error', () => undefined);
  createInterface({ input: socket }).on('line', (line) => {
    const message = JSON.parse(line);
    if (message.ready) {
      jobs.forEach(({ name, args }, id) => socket.write(`${JSON.stringify({ id, name, args: { home, ...args } })}\n`));
      return;
    }
    answers.set(message.id, { seconds: Math.round((Date.now() - began) / 100) / 10, error: message.error });
    if (answers.size === jobs.length) {
      socket.destroy();
    }
  });
});
server.listen(pipe);
const child = spawn(path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron.exe'), [appRoot, '--rout-bench'], {
  env: { ...process.env, ROUT_BENCH_PIPE: pipe, ROUT_BENCH_PAGES: path.join(appRoot, 'resources', 'motion', 'bench'), ROUT_BENCH_DATA: path.join(checkDir, 'bench-test') },
  stdio: 'ignore',
  windowsHide: true,
});
const late = setTimeout(() => child.kill(), 90_000);
child.once('exit', () => {
  clearTimeout(late);
  jobs.forEach(({ name }, id) => {
    const answer = answers.get(id);
    console.log(`${answer && !answer.error ? 'PASS' : 'FAIL'}  ${name}  · ${answer ? (answer.error ?? `${answer.seconds} s`) : 'never came back'}`);
  });
  process.exit(jobs.every((_, id) => answers.get(id) && !answers.get(id).error) ? 0 : 1);
});
