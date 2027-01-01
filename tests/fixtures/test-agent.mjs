// Stands in for an agent in tests: speaks just enough ACP, starts the MCP servers it's given, and does what the prompt
// says instead of thinking. "folder_context {}" calls that tool; the tool's answer is the agent's answer. "write {}"
// is the one tool of its own: it writes a file in its folder. Given one shot of a film to make, it changes a line of it.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

const say = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

/** A minimal MCP client for one stdio server. */
function connect(server) {
  const env = { ...process.env, ...Object.fromEntries((server.env ?? []).map(({ name, value }) => [name, value])) };
  const child = spawn(server.command, server.args, { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true, env });
  const waiting = new Map();
  let nextId = 1;
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const request = (method, params) =>
    new Promise((resolve) => {
      const id = nextId++;
      waiting.set(id, resolve);
      send({ id, method, params });
    });
  const ready = request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test-agent', version: '1' } }).then(() =>
    send({ method: 'notifications/initialized' }),
  );
  return { request: (method, params) => ready.then(() => request(method, params)) };
}

const sessions = new Map();
createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') {
    say({ id, result: { protocolVersion: 1, agentCapabilities: { loadSession: false }, agentInfo: { name: 'test-agent', version: '1' } } });
  } else if (method === 'session/new') {
    const sessionId = sessions.size ? `test-session-${sessions.size + 1}` : 'test-session';
    sessions.set(sessionId, { folder: params.cwd, servers: params.mcpServers.map(connect) });
    // Real agents need a moment for this. What comes in meanwhile has to wait.
    setTimeout(() => say({ id, result: { sessionId } }), 700);
  } else if (method === 'session/prompt' && !sessions.has(params.sessionId)) {
    say({ id, error: { code: -32602, message: 'Invalid params' } });
  } else if (method === 'session/prompt' && params.prompt.at(-1)?.text === 'limit') {
    // A plan that is used up, the way one of them says it.
    const message = "You've hit your usage limit. Upgrade, or try again in 2 hours 5 minutes.";
    say({ method: 'session/update', params: { sessionId: params.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: message } } } });
    say({ id, error: { code: -32603, message } });
  } else if (method === 'session/prompt') {
    const asked = params.prompt.at(-1)?.text ?? '';
    const { folder, servers } = sessions.get(params.sessionId);
    const shot = /^Make shot \d+ of \d+: the scene ([\w-]+),/.exec(asked)?.[1];
    let answer = 'no tools';
    if (asked.startsWith('inspect:')) {
      // Echo the wire shape to the isolated test profile, not to another tool.
      answer = JSON.stringify(params.prompt);
    } else if (asked.startsWith('write ')) {
      const { path, text } = JSON.parse(asked.slice(6));
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
      answer = `Wrote ${path}`;
    } else if (shot) {
      await servers[0].request('tools/call', { name: 'scene', arguments: { name: shot, changes: [{ find: '</template>', with: '<!-- made by itself -->\n</template>' }] } });
      answer = `This is ${shot}.\n0.4 a thud\nnothing`;
    } else if (/^(Here are both|Still to be mended)/.test(asked)) {
      answer = 'It stays as it is.\n0.4 a thud\nnothing';
    } else if (asked.startsWith('<rout>')) {
      answer = 'Noted.';
    } else if (servers.length) {
      const [, tool, args] = /^(\S+)\s*(.*)$/s.exec(asked);
      const offers = await Promise.all(servers.map((server) => server.request('tools/list', {}).then((list) => list.result.tools.map((item) => item.name))));
      if (tool === 'tools') {
        answer = offers.flat().join(' ');
      } else {
        const result = await servers[Math.max(0, offers.findIndex((names) => names.includes(tool)))].request('tools/call', { name: tool, arguments: JSON.parse(args || '{}') });
        answer = result.result?.content?.[0]?.text ?? JSON.stringify(result);
      }
    }
    say({ method: 'session/update', params: { sessionId: params.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: answer } } } });
    say({ id, result: { stopReason: 'end_turn' } });
  } else if (id !== undefined) {
    say({ id, error: { code: -32601, message: `No ${method}` } });
  }
});
process.stdin.on('end', () => process.exit(0));
