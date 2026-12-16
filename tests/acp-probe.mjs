// Starts one agent command, sends ACP initialize, and prints what comes back (stdout, stderr, exit).
// Usage: node tests/acp-probe.mjs <command> [args...]
import { spawn } from 'node:child_process';

const [command, ...args] = process.argv.slice(2);
const started = Date.now();
const child = spawn(command, args, { shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } });
let stdout = '';
let stderr = '';
child.stdout.on('data', (data) => {
  stdout += data.toString();
  if (stdout.includes('"result"')) {
    console.log(`initialize answered after ${Date.now() - started} ms:\n${stdout.slice(0, 1500)}`);
    child.kill();
    process.exit(0);
  }
});
child.stderr.on('data', (data) => {
  stderr += data.toString();
});
child.on('exit', (code) => {
  console.log(`exited with ${code} after ${Date.now() - started} ms`);
  console.log(`stdout:\n${stdout.slice(0, 2000)}`);
  console.log(`stderr:\n${stderr.slice(-3000)}`);
  process.exit(1);
});
const initialize = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'probe', version: '0' } },
};
child.stdin.write(`${JSON.stringify(initialize)}\n`);
setTimeout(() => {
  console.log(`no answer after 170 s\nstdout:\n${stdout.slice(0, 2000)}\nstderr:\n${stderr.slice(-3000)}`);
  child.kill();
  process.exit(2);
}, 170000);
