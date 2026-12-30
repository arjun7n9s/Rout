// The hub (native/hub): an agent Rout starts can read the folder's memory, another agent's chat and the shelf, and
// leave notes. Uses a stand-in agent, so no account is touched.
// Usage: node tests/hub-test.mjs
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { appRoot, checkDir, launchApp, sleep } from './electron-cdp.mjs';

const results = [];
function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

mkdirSync(checkDir, { recursive: true });
const work = mkdtempSync(path.join(checkDir, 'hub-'));
const folder = path.join(work, 'shop');
mkdirSync(path.join(folder, '.rout', 'memory'), { recursive: true });
writeFileSync(path.join(folder, '.rout', 'memory', 'brief.md'), '# Brief\n\nA shop for old maps.\n');
const chat = { id: 'c-codex', agentId: 'codex', title: 'Checkout bug', sub: 'Finished', sessionId: null, status: 'done', created: 1, updated: 2 };
writeFileSync(
  path.join(folder, '.rout', 'chats.json'),
  JSON.stringify([{ ...chat, messages: [{ id: 'a', role: 'user', text: 'Why does checkout fail?', at: 1 }, { id: 'b', role: 'agent', text: 'The tax table is empty ☕', at: 2 }] }]),
);

process.env.ROUT_TEST_AGENT = path.join(appRoot, 'tests', 'fixtures', 'test-agent.mjs');

// An npm cache of its own, where npx left "Codex" earlier. It's the stand-in again, as far as the test can tell apart.
const wanted = /'(@agentclientprotocol\/codex-acp@[^']+)'/.exec(readFileSync(path.join(appRoot, 'src', 'main', 'agents.ts'), 'utf8'))[1];
const npm = path.join(work, 'npm');
const copy = path.join(npm, '_npx', createHash('sha512').update(wanted).digest('hex').slice(0, 16), 'node_modules', '@agentclientprotocol', 'codex-acp');
mkdirSync(copy, { recursive: true });
copyFileSync(process.env.ROUT_TEST_AGENT, path.join(copy, 'index.mjs'));
writeFileSync(path.join(copy, 'package.json'), JSON.stringify({ version: wanted.split('@').at(-1), bin: { 'codex-acp': 'index.mjs' } }));
process.env.npm_config_cache = npm;

const app = await launchApp({ port: 9377, profile: path.join(path.basename(work), 'profile') });
const S = '__rout.getState()';
try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  await app.evaluate(`${S}.addFolderPath(${JSON.stringify(folder)})`);
  const id = await app.waitFor(`${S}.ui.folderList[0] || null`, 8000);
  await app.evaluate(`__rout.setState((s) => { s.ui.shelf.items = [{ id: 't1', kind: 'text', name: 'A hint', text: 'look at tax.csv', addedAt: 1 }]; s.ui = { ...s.ui }; })`);
  await sleep(900);
  await app.evaluate(`${S}.openAgent('${id}', 'kiro')`);
  const chatId = await app.waitFor(`(${S}.chats['${id}'] || []).find((c) => c.agentId === 'kiro')?.id || null`, 8000);

  /** Sends a prompt and gives back the stand-in's answer, which is what the tool said. */
  const ask = async (text) => {
    const before = await app.evaluate(`(${S}.chats['${id}'] || []).filter((c) => c.agentId === 'kiro').flatMap((c) => c.messages).filter((m) => m.role === 'agent').length`);
    await app.evaluate(`${S}.sendPrompt('${id}', 'kiro', '${chatId}', ${JSON.stringify(text)})`);
    return app.waitFor(
      `(() => { const said = (${S}.chats['${id}'] || []).filter((c) => c.agentId === 'kiro').flatMap((c) => c.messages).filter((m) => m.role === 'agent' && !m.streaming); return said.length > ${before} ? said.at(-1).text : null; })()`,
      15000,
      60,
    );
  };
  const tools = await ask('tools');
  check('an agent gets the hub and its tools', tools === 'folder_context recall project_brief read_chat propose_review review checkpoint recheck add_note shelf', tools);
  const inspect = 'inspect: Why does checkout fail?';
  const manual = JSON.parse(await ask(inspect));
  check('automatic excerpts are off by default', manual.length === 1 && manual[0].text === inspect);
  const context = await ask('folder_context {}');
  check("it reads the folder's memory and sees the other agent's chat", context.includes('A shop for old maps.') && context.includes('c-codex · codex · Checkout bug'), context.slice(0, 80));
  const chatHit = await ask('recall {"query":"tax table","scope":"chats","limit":1}');
  check('a focused lookup names the original reply',
    chatHit.includes('c-codex · b · codex · agent') && chatHit.includes('The tax table is empty ☕') && !chatHit.includes('checkout fail'));
  const handoff = await ask('project_brief {"query":"What happened at checkout?","chat":"' + chatId + '"}');
  check('the next agent can retrieve both sides of a prior exchange',
    handoff.includes('Why does checkout fail?') && handoff.includes('The tax table is empty ☕') && handoff.includes('Agent report') && !handoff.includes('look at tax.csv'));
  const read = await ask('read_chat {"id":"c-codex"}');
  check("it reads the other agent's chat", read.includes('codex: The tax table is empty ☕'), read.slice(-60));
  const noted = await ask('add_note {"kind":"decision","text":"Taxes come from tax.csv"}');
  const decisions = readFileSync(path.join(folder, '.rout', 'memory', 'decisions.md'), 'utf8');
  check('it leaves a decision, signed', /· Test agent: Taxes come from tax\.csv\n$/.test(decisions), `${noted} → ${decisions.trim().split('\n').at(-1)}`);
  const noteHit = await ask('recall {"query":"tax.csv","scope":"notes"}');
  check('a new decision is searchable without restarting the agent',
    noteHit.includes('decisions.md:') && noteHit.includes('Taxes come from tax.csv') && !noteHit.includes('look at tax.csv'));
  // An agent proposes the conditions, not the answers. A window records two
  // sets of observations. The next read sees the changes without a restart.
  const suggestion = {
    title: 'Receipt delivery',
    checks: [
      { id: 'email', ask: 'Can the mail provider deliver?', cost: 2 },
      { id: 'print', ask: 'Is the printer working?', cost: 1 },
      { id: 'consent', ask: 'Did the customer opt in?', cost: 1 },
    ],
    choices: [
      { id: 'mail', name: 'Send email', owner: 'Checkout', active: true, paths: [['email', 'consent']] },
      { id: 'paper', name: 'Offer paper', owner: 'Counter', active: false, paths: [['!email', 'print']] },
      { id: 'available', name: 'Receipt available', owner: 'Support', active: true, paths: [['mail'], ['print']] },
      { id: 'opt_in', name: 'Consent on file', owner: 'Privacy', active: true, paths: [['consent']] },
    ],
  };
  const proposed = JSON.parse(await ask(`propose_review ${JSON.stringify(suggestion)}`));
  const reviewFile = path.join(folder, '.rout', 'memory', 'reviews.json');
  const book = JSON.parse(readFileSync(reviewFile, 'utf8'));
  check('a proposal carries no observations', proposed.id === 1 && book.reviews[0].history.length === 0);
  book.reviews[0].history = [
    { changes: ['email', 'consent'], source: 'Mail trial', at: 1 },
    { changes: ['!email', 'print'], source: 'Provider down; printer tested', at: 2 },
  ];
  const savedReview = JSON.stringify(book);
  writeFileSync(reviewFile, savedReview);
  const change = JSON.parse(await ask('review {"id":1,"since":1}'));
  check('an independent reason saves a decision while the parked option reopens',
    !change.hypothetical && change.review.revision === 2 && change.impact.length === 3
    && change.impact[0].after === 'revisit' && change.impact[1].after === 'reopen'
    && change.impact[2].rerouted && change.impact[2].after === 'keep'
    && change.result.verdicts[2].because[0] === 'print');
  const hypothetical = JSON.parse(await ask('review {"id":1,"what_if":["?print"]}'));
  check('a what-if is labeled, does not become a result and cannot mutate history',
    hypothetical.hypothetical && hypothetical.result.verdicts[1].state === 'unknown'
    && readFileSync(reviewFile, 'utf8') === savedReview);
  const digest = await ask('folder_context {}');
  check('the overview mentions the changed review', digest.includes('Receipt delivery') && digest.includes('"rerouted":true'));

  const answer = await ask('recall {"query":"receipt delivery","scope":"reviews"}');
  check('recall includes the current sourced answer, not a simulated withdrawal',
    answer.includes('review 1 · r2 · print') && answer.includes('Provider down; printer tested')
    && !answer.includes('Withdrawn'));
  const point = JSON.parse(await ask('checkpoint {"id":1,"revision":2,"choice":"available"}'));
  check('an agent can carry a small checkpoint without copying the sources',
    point.used.length === 1 && point.used[0] === 'print' && point.stamp.length === 64
    && !JSON.stringify(point).includes('Provider') && readFileSync(reviewFile, 'utf8') === savedReview);
  // A returning reader would miss a reversal if the hub compared only endpoints.
  book.reviews[0].history.push(
    { changes: ['?print'], source: 'Release put on hold', at: 3 },
    { changes: ['print'], source: 'Release approved', at: 4 },
  );
  writeFileSync(reviewFile, JSON.stringify(book));
  const missed = JSON.parse(await ask('review {"id":1,"since":2}'));
  check('a returning reader sees an interruption, not a new reason or a false all clear',
    missed.impact.length === 2 && missed.impact.every((row) => row.before === row.after
      && !row.rerouted && row.interruption.revision === 3 && row.interruption.state === 'unknown'));

  const status = JSON.parse(await ask(`recheck ${JSON.stringify(point)}`));
  check('work that relied on a withdrawn answer is not silently cleared',
    status.verdict === 'keep' && status.basis === 'restored' && status.gaps[0].first_gap.revision === 3
    && status.gaps[0].first_gap.source === 'Release put on hold' && status.gaps[0].restored);

  const shelf = await ask('shelf {}');
  check("it sees what's on the shelf", shelf.includes('look at tax.csv'), shelf);

  await app.evaluate(`${S}.openAgent('${id}', 'codex')`);
  const started = await app.waitFor(`${S}.agentStatus['${id}|codex']?.status === 'ready' ? ${S}.agentStatus['${id}|codex'].detail : null`, 6000).catch(() => null);
  check('an agent npx has downloaded before starts without npx', started === 'test-agent 1', String(started));

  // Something else that writes the folder's chats (the native window does): Rout saving its own must not undo that.
  const chatsFile = path.join(folder, '.rout', 'chats.json');
  await sleep(900);
  const before = JSON.parse(readFileSync(chatsFile, 'utf8'));
  before.find((item) => item.id === 'c-codex').title = 'Checkout works again';
  before.find((item) => item.id === 'c-codex').updated = Date.now() + 1000;
  writeFileSync(chatsFile, JSON.stringify([...before, { ...chat, id: 'c-elsewhere', title: 'Made elsewhere', messages: [] }]));
  for (const round of ['once', 'twice']) {
    await ask('tools');
    await sleep(1100);
    const titles = JSON.parse(readFileSync(chatsFile, 'utf8')).map((item) => item.title);
    check(`saving keeps what others wrote, ${round}`, titles.includes('Made elsewhere') && titles.includes('Checkout works again') && titles.length === before.length + 1, titles.join(' | '));
  }

  // This other chat has not hit the disk yet. Its latest request can be
  // shared, but not a claim the agent is still composing.
  await app.evaluate(`${S}.setSetting({ projectBriefs: [${JSON.stringify(folder)}] })`);
  await app.evaluate(`__rout.setState((s) => {
    s.chats['${id}'].push({
      id: 'pending', agentId: 'gemini', status: 'working', created: Date.now(), updated: Date.now(),
      messages: [
        { id: 'q', role: 'user', text: 'Review keyboard support', at: Date.now() },
        { id: 'a', role: 'agent', text: 'Never send this partial', streaming: true, at: Date.now() },
      ],
    });
  })`);
  const parts = JSON.parse(await ask(inspect));
  const attached = parts[0].text;
  check('context is its own block, not a rewrite of the current question',
    parts.length === 2 && parts[1].text === inspect && attached.includes('The tax table is empty ☕') && !attached.includes(inspect));
  check('the newest parallel request arrives without its streaming reply',
    attached.includes('Review keyboard support') && attached.includes('In progress') && !attached.includes('Never send this partial'));
  await app.evaluate(`${S}.openOverlay({ kind: 'context', folderId: '${id}', chat: '${chatId}', query: ${JSON.stringify(inspect)} })`);
  const preview = await app.waitFor(`document.querySelector('.context-list article') && document.querySelector('.context-list').textContent`, 4000);
  check('preview shows the source and the active request', preview.includes('The tax table is empty') && preview.includes('Review keyboard support'));
  await app.evaluate(`${S}.closeOverlay()`);
  await app.evaluate(`__rout.setState((s) => {
    const chat = s.chats['${id}'].find((c) => c.id === 'pending');
    chat.status = 'done';
    chat.updated = Date.now();
    chat.messages[1] = { id: 'a', role: 'agent', text: 'Checkout buttons passed.', at: Date.now() };
  })`);
  const refreshed = JSON.parse(await ask(inspect));
  check('the next send sees the completed reply, not a stale busy flag',
    refreshed.length === 2 && refreshed[0].text.includes('Checkout buttons passed.') && !refreshed[0].text.includes('In progress'));
  await app.evaluate(`${S}.setSetting({ projectBriefs: [] })`);
  check('revoking one project works without restarting the agent', JSON.parse(await ask(inspect)).length === 1);
  await app.evaluate(`${S}.setSetting({ projectBriefs: [${JSON.stringify(folder)}] })`);

  // A long conversation used to lose the original exchange as soon as the
  // renderer wrote a 601st message. Read it again from disk, not the UI.
  await app.evaluate(`__rout.setState((s) => {
    const c = s.chats['${id}'].find((item) => item.id === 'pending');
    c.messages = [
      { id: 'first', at: 1, role: 'user', text: 'The canopy stays blue' },
      { id: 'second', at: 2, role: 'agent', text: 'Implemented in SkyRail' },
      ...Array.from({length: 321}, (_, i) => [
        { id: 'u'+i, at: i*2+3, role: 'user', text: 'Revise a caption' },
        { id: 'a'+i, at: i*2+4, role: 'agent', text: 'Caption updated' },
      ]).flat(),
    ];
    c.updated = Date.now();
  })`);
  await sleep(1150);
  const reloaded = await ask('project_brief {"query":"canopy","chat":"' + chatId + '"}');
  check('the saved history keeps a decision more than 600 messages ago',
    reloaded.includes('The canopy stays blue') && reloaded.includes('SkyRail') && !reloaded.includes('Revise a caption'));

  // The web reader is its own switch, and an agent picks it up with its next start.
  const other = path.join(work, 'other');
  mkdirSync(other, { recursive: true });
  await app.evaluate(`${S}.setSetting({ webReader: true })`);
  await sleep(500);
  await app.evaluate(`${S}.addFolderPath(${JSON.stringify(other)})`);
  const otherId = await app.waitFor(`${S}.ui.folderList.find((item) => item !== '${id}') || null`, 8000);
  await app.evaluate(`${S}.openAgent('${otherId}', 'kiro')`);
  const otherChat = await app.waitFor(`(${S}.chats['${otherId}'] || []).find((c) => c.agentId === 'kiro')?.id || null`, 8000);
  await app.evaluate(`${S}.sendPrompt('${otherId}', 'kiro', '${otherChat}', 'tools')`);
  const withWeb = await app.waitFor(`(${S}.chats['${otherId}'] || []).flatMap((c) => c.messages).find((m) => m.role === 'agent' && !m.streaming)?.text || null`, 15000, 60);
  check('with the web reader on, agents can read pages too', withWeb === 'folder_context recall project_brief read_chat propose_review review checkpoint recheck add_note shelf read_pages', withWeb);

  await app.evaluate(`${S}.sendPrompt('${otherId}', 'kiro', '${otherChat}', 'recall {"query":"tax.csv","scope":"notes"}')`);
  const separate = await app.waitFor(`(() => {
    const replies = (${S}.chats['${otherId}'] || []).flatMap((c) => c.messages).filter((m) => m.role === 'agent' && !m.streaming);
    return replies.length > 1 ? replies.at(-1).text : null;
  })()`, 15000, 60);
  check('the next folder cannot see the decision', separate.includes('No matches') && !separate.includes('Taxes come from'));

  await app.evaluate(`${S}.setSetting({ shareContext: false })`);
  await sleep(700);
  check('switching off sharing also forgets automatic project approvals',
    await app.evaluate(`${S}.ui.settings.projectBriefs.length === 0`) && JSON.parse(await ask(inspect)).length === 1);
  check('switched off, the copy of the shelf is gone', !existsSync(path.join(work, 'profile', 'hub', 'shelf.json')));
  check('no renderer errors', app.consoleLines.filter((line) => line.startsWith('[e')).length === 0, app.consoleLines.filter((line) => line.startsWith('[e')).slice(0, 2).join(' | '));
} catch (error) {
  check('run', false, String(error?.stack ?? error));
} finally {
  await app.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
  process.exitCode = results.every(Boolean) ? 0 : 1;
}
