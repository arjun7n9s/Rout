// Started by Rout the way an agent is started. Runs console tools the way agents do (git, npm, shells): with default
// options. Reports whether it has a console to hand down, and how the tools exited.
const path = require('node:path');
const { spawn } = require('node:child_process');
const koffi = require(path.join(__dirname, '..', '..', 'node_modules', 'koffi'));

const getConsoleCP = koffi.load('kernel32.dll').func('uint32_t __stdcall GetConsoleCP()');
const run = (command, args) => new Promise((resolve) => spawn(command, args, { stdio: 'ignore' }).on('exit', resolve));

Promise.all([
  run('cmd.exe', ['/c', 'ping -n 2 127.0.0.1 >nul']),
  run('powershell.exe', ['-NoProfile', '-Command', 'Start-Sleep -Milliseconds 800']),
]).then((codes) => {
  process.stdout.write(JSON.stringify({ consoleCP: getConsoleCP(), codes }));
});
