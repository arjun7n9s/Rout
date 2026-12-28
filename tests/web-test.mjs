// The web reader (native/web) as an agent uses it: an MCP server that turns public pages into text, several at a time,
// and stays away from this computer and the local network. Needs the internet.
// Usage: node tests/web-test.mjs
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { appRoot } from './electron-cdp.mjs';

const results = [];
function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const child = spawn(path.join(appRoot, 'native', 'out', 'rout-web.exe'), [], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
const waiting = new Map();
createInterface({ input: child.stdout }).on('line', (line) => {
  const message = JSON.parse(line);
  waiting.get(message.id)?.(message);
});
let nextId = 1;
const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const request = (method, params) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, resolve);
    setTimeout(() => reject(new Error(`${method} took too long`)), 60000);
    send({ id, method, params });
  });
const read = async (args) => {
  const started = performance.now();
  const answer = await request('tools/call', { name: 'read_pages', arguments: args });
  return { text: answer.result?.content?.[0]?.text ?? JSON.stringify(answer), error: Boolean(answer.result?.isError), ms: Math.round(performance.now() - started) };
};

// Something on this computer that a page or an agent might try to reach.
let reached = 0;
const local = createServer((_request, response) => {
  reached++;
  response.end('<p>secret</p>');
}).listen(0, '127.0.0.1');

try {
  await new Promise((resolve) => local.once('listening', resolve));
  const port = local.address().port;
  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  send({ method: 'notifications/initialized' });

  const one = await read({ urls: ['https://en.wikipedia.org/wiki/Web_browser'] });
  check('it reads an article', one.text.includes('# Web browser') && one.text.includes('rendering'), `${one.ms} ms, ${one.text.length} characters`);
  const long = await read({ urls: ['https://en.wikipedia.org/wiki/Web_browser'], want: 'everything' });
  const more = /ask again with from: (\d+)/.exec(long.text);
  const rest = more ? await read({ urls: ['https://en.wikipedia.org/wiki/Web_browser'], want: 'everything', from: Number(more[1]) }) : null;
  check('a long page comes in parts', Boolean(rest) && !rest.text.includes('past the end') && rest.text.length > 500, more?.[0] ?? 'it fit in one');
  const list = await read({ urls: ['https://news.ycombinator.com'] });
  check('a page that is a list comes whole', (list.text.match(/points by/g) ?? []).length > 20, `${list.ms} ms`);

  const urls = [
    'https://react.dev/learn', 'https://developer.mozilla.org/en-US/docs/Web/HTML', 'https://doc.rust-lang.org/book/', 'https://docs.python.org/3/tutorial/',
    'https://www.electronjs.org/docs/latest/', 'https://modelcontextprotocol.io/', 'https://agentclientprotocol.com/', 'https://tauri.app/start/',
    'https://servo.org/', 'https://ladybird.org/', 'https://blood-lang.org/', 'https://github.com/arjun7n9s/Rout',
  ];
  const many = await read({ urls });
  const missing = many.text.match(/Couldn't read it: .*/g) ?? [];
  check('twelve pages at once', missing.length === 0 && urls.every((url) => many.text.includes(`<${new URL(url).origin}`)), `${many.ms} ms, ${many.text.length} characters${missing.length ? ` · ${missing.join(' | ')}` : ''}`);

  for (const [name, url] of [
    ['an address on this computer', `http://127.0.0.1:${port}/`],
    ['the same over https', `https://127.0.0.1:${port}/`],
    ['a public name that leads to this computer', `https://localtest.me:${port}/`],
    ['the local network', 'https://192.168.1.1/'],
    ['a file', 'file:///C:/Windows/win.ini'],
  ]) {
    const refused = await read({ urls: [url] });
    check(`it stays away from ${name}`, refused.text.includes("Couldn't read it") && !refused.text.includes('secret'), refused.text.split("Couldn't read it: ")[1]?.trim().slice(0, 110));
  }
  check('and nothing here was contacted', reached === 0, `${reached} requests`);
  const gone = await read({ urls: ['https://github.com/arjun7n9s/this-does-not-exist'] });
  check('a page that is not there says so', gone.text.includes('404'));
  const none = await read({ urls: [] });
  check('no addresses is an error', none.error);
} catch (error) {
  check('run', false, String(error?.stack ?? error));
} finally {
  child.stdin.end();
  local.close();
  setTimeout(() => child.kill(), 1000).unref();
  console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
  process.exitCode = results.every(Boolean) ? 0 : 1;
}
