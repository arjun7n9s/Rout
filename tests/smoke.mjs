// End-to-end smoke test of the built app: folders, agents over ACP, IDE, browser, chat drawer, look.
// Usage: node tests/smoke.mjs [ui|acp|prompt]
import { mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { checkDir, launchApp, sleep } from './electron-cdp.mjs';

const phase = process.argv[2] ?? 'ui';
const foldersRoot = path.join(checkDir, 'folders');
const demo = path.join(foldersRoot, 'rout-demo');
const notes = path.join(foldersRoot, 'notes-app');

function makeFolders() {
  // Start from clean folders: a folder's own .rout history would otherwise bring its agents back.
  rmSync(foldersRoot, { recursive: true, force: true });
  mkdirSync(path.join(demo, 'src'), { recursive: true });
  mkdirSync(path.join(notes, 'docs'), { recursive: true });
  if (!existsSync(path.join(demo, 'README.md'))) {
    writeFileSync(path.join(demo, 'README.md'), '# Rout demo\n\nA tiny project to check Rout end to end.\n\n- Agents open here with their chats\n- The IDE edits these files\n');
    writeFileSync(
      path.join(demo, 'src', 'index.ts'),
      "// Entry point\nexport function greet(name: string): string {\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet('Rout'));\n",
    );
    writeFileSync(path.join(demo, 'package.json'), JSON.stringify({ name: 'rout-demo', version: '0.0.1', type: 'module' }, null, 2));
    writeFileSync(path.join(notes, 'docs', 'ideas.md'), '# Ideas\n\n- Offline sync\n- Voice notes\n');
  }
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  · ${detail}` : ''}`);
}

const app = await launchApp({ fresh: phase !== 'resume', profile: 'userdata' });
const S = '__rout.getState()';
try {
  await app.waitFor("document.querySelector('.app') !== null", 20000);
  check('window renders', true);

  if (phase === 'resume') {
    // Second launch on the same profile: folders, agents and chats come back.
    await app.waitFor(`${S}.ui.folderList.length >= 1 && Object.keys(${S}.loaded).length >= 1`, 15000);
    const state = await app.evaluate(`(() => { const s = ${S}; return { folders: s.ui.folderList.length, open: s.ui.open, chats: Object.fromEntries(Object.entries(s.chats).map(([k, v]) => [k, v.length])), catchup: Object.keys(s.catchup).length }; })()`);
    check('folders restored after restart', state.folders === 2, JSON.stringify(state));
    check('the side panel starts closed again', (await app.evaluate(`${S}.ui.tools.open`)) === false);
    check('catch-up cards ready for resumed chats', state.catchup >= 1, `catchup=${state.catchup}`);
    await app.shot('app-10-after-restart.png');
  } else {
    await app.shot('app-01-first-run.png');
    // The side panel (library, plugins, docked apps) starts closed; the top bar button and Ctrl+Shift+B toggle it.
    const panelClosed = await app.evaluate(`${S}.ui.tools.open === false && document.querySelector('.region-tools') === null && document.getElementById('tools-btn') !== null`);
    await app.evaluate("document.getElementById('tools-btn').click()");
    const panelOpened = await app.waitFor("document.querySelector('.region-tools') !== null && document.getElementById('tools-btn').classList.contains('on')", 3000).catch(() => false);
    await app.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'B', ctrlKey: true, shiftKey: true, bubbles: true }))");
    const panelHidden = await app.waitFor(`document.querySelector('.region-tools') === null && !${S}.ui.compact`, 3000).catch(() => false);
    check('side panel starts closed, and its button and Ctrl+Shift+B toggle it', panelClosed && panelOpened && panelHidden, JSON.stringify({ panelClosed, panelOpened, panelHidden }));
    makeFolders();
    await app.evaluate(`${S}.addFolderPath(${JSON.stringify(demo)})`);
    await app.evaluate(`${S}.addFolderPath(${JSON.stringify(notes)})`);
    const folderCount = await app.waitFor("document.querySelectorAll('.folder-row').length", 8000);
    check('two folders listed', folderCount === 2, `rows=${folderCount}`);
    check('.rout memory created', existsSync(path.join(demo, '.rout', 'memory', 'brief.md')));

    const ids = await app.evaluate(`${S}.ui.folderList`);
    const [demoId, notesId] = ids;
    await app.waitFor(`${S}.availability !== null`, 20000);
    const availability = await app.evaluate(`${S}.availability`);
    check('agent availability detected', Object.keys(availability).length === 8, Object.entries(availability).map(([id, info]) => `${id}:${info.available ? 'yes' : 'no'}`).join(' '));

    // Picker for the demo folder.
    await app.evaluate(`${S}.selectFolder(${JSON.stringify(demoId)})`);
    await app.evaluate("document.getElementById('new-btn').click()");
    await app.waitFor("document.querySelector('.popover.picker') !== null", 4000);
    await app.shot('app-02-picker.png');
    await app.evaluate(`${S}.closeOverlay()`);

    // Open agents: Codex + Claude in the demo folder, Grok Build + Kiro in notes.
    await app.evaluate(`${S}.openAgent(${JSON.stringify(demoId)}, 'codex')`);
    await app.evaluate(`${S}.openAgent(${JSON.stringify(demoId)}, 'claude-code')`);
    await app.evaluate(`${S}.openAgent(${JSON.stringify(notesId)}, 'grok-build')`);
    await app.evaluate(`${S}.openAgent(${JSON.stringify(notesId)}, 'kiro')`);
    await app.evaluate(`${S}.selectFolder(${JSON.stringify(demoId)})`);
    const panes = await app.waitFor("document.querySelectorAll('.region-agents .pane').length", 5000);
    check('demo folder shows only its 2 agents', panes === 2, `panes=${panes}`);
    await app.evaluate(`${S}.selectFolder(${JSON.stringify(notesId)})`);
    const notesPanes = await app.waitFor("document.querySelectorAll('.region-agents .pane').length", 5000);
    const notesTitles = await app.evaluate("[...document.querySelectorAll('.region-agents .pane .pane-title')].map((e) => e.textContent).join(',')");
    check('notes folder shows only its agents', notesPanes === 2 && !/Codex/.test(notesTitles), notesTitles);

    // Pin the demo folder's Codex beside the notes panes (drag & drop equivalent).
    await app.evaluate(`${S}.dropOnPanes({ folderId: ${JSON.stringify(demoId)}, agentId: 'codex' }, 0)`);
    const pinned = await app.waitFor("document.querySelectorAll('.region-agents .pane').length === 3 && document.querySelector('.chip.pin') !== null", 4000);
    check('another folder’s agent can be pinned beside', pinned);

    // Agent replies render as Markdown, and file links open in the IDE.
    await app.evaluate(`${S}.selectFolder(${JSON.stringify(demoId)})`);
    const sample = [
      '## Workspace rules',
      '',
      `Per [README.md](file:///${demo.replace(/\\/g, '/')}/README.md) and [the docs](https://example.com/docs):`,
      '',
      '- Every folder follows the convention:',
      '  - `_archive` for superseded versions',
      '  - `_scripts` for generators',
      '- **Important**: keep it simple',
      '',
      '---',
      '',
      '| Folder | Use |',
      '| --- | --- |',
      '| src | code |',
      '',
      '```ts',
      'const answer = 42;',
      '```',
      '',
      '- [x] done',
      '- [ ] next',
    ].join('\n');
    await app.evaluate(
      `__rout.setState((s) => { const id = s.ui.current[${JSON.stringify(demoId + '|codex')}]; const chat = s.chats[${JSON.stringify(demoId)}].find((c) => c.id === id); chat.messages.push({ id: 'md-sample', role: 'agent', text: ${JSON.stringify(sample)}, at: Date.now() }); })`,
    );
    const rendered = await app.waitFor(
      `(() => { const pane = [...document.querySelectorAll('.region-agents .pane')].find((p) => p.querySelector('.pane-title')?.textContent === 'Codex' && !p.querySelector('.chip.pin')); const m = pane && [...pane.querySelectorAll('.msg-agent')].pop(); if (!m || !m.querySelector('h2')) return null; return { h2: !!m.querySelector('h2'), nested: !!m.querySelector('ul ul'), hr: !!m.querySelector('hr'), table: !!m.querySelector('.md-table table'), code: !!m.querySelector('.md-code pre code'), tasks: m.querySelectorAll('.task-list-item input[type=checkbox]').length, fileLink: !!m.querySelector('a[title^="file:"]'), raw: m.textContent.includes('](') }; })()`,
      5000,
    ).catch(() => null);
    check(
      'agent reply renders as Markdown',
      rendered && rendered.h2 && rendered.nested && rendered.hr && rendered.table && rendered.code && rendered.tasks === 2 && rendered.fileLink && !rendered.raw,
      JSON.stringify(rendered),
    );
    await app.shot('app-03b-markdown.png');
    await app.evaluate(`(() => { const pane = [...document.querySelectorAll('.region-agents .pane')].find((p) => p.querySelector('.pane-title')?.textContent === 'Codex' && !p.querySelector('.chip.pin')); [...pane.querySelectorAll('.msg-agent a')].find((a) => a.title.startsWith('file:')).click(); })()`);
    const opened = await app.waitFor(`${S}.ui.mode === 'ide' && ${S}.ui.ide.activeFile && ${S}.ui.ide.activeFile.endsWith(':README.md') ? ${S}.ui.ide.activeFile : null`, 4000).catch(() => null);
    check('a file link in a reply opens the file in the IDE', Boolean(opened), String(opened));
    await app.evaluate(`${S}.setMode('agents')`);
    const switches = await app.evaluate("[...document.querySelectorAll('.region-agents .pane')].map((p) => (p.querySelector('.pane-title')?.textContent ?? '') + ':' + (p.querySelector('.mode-switch') ? 'switch' : 'none')).join(',')");
    check('agent panes offer Terminal / Desktop', /Codex:switch/.test(switches) && /Claude:switch/.test(switches), switches);
    await app.evaluate(`${S}.selectFolder(${JSON.stringify(notesId)})`);

    if (phase === 'acp' || phase === 'prompt') {
      const expected = phase === 'acp' ? 6 : 4;
      if (phase === 'acp') {
        await app.evaluate(`${S}.openAgent(${JSON.stringify(notesId)}, 'antigravity')`);
        await app.evaluate(`${S}.openAgent(${JSON.stringify(notesId)}, 'hermes')`);
      }
      // Wait for the ACP handshakes (initialize) of the warmed agents.
      const deadline = Date.now() + 200000;
      let statuses = {};
      while (Date.now() < deadline) {
        statuses = await app.evaluate(`${S}.agentStatus`);
        const settled = Object.values(statuses).filter((value) => value.status !== 'starting').length;
        if (Object.keys(statuses).length >= expected && settled >= expected) {
          break;
        }
        await sleep(2000);
      }
      for (const [key, value] of Object.entries(statuses)) {
        check(`ACP handshake ${key.split('|')[1]}`, value.status === 'ready', `${value.status}${value.detail ? ` · ${value.detail}` : ''}`);
      }
    }
    await app.shot('app-03-two-folders-pinned.png');

    if (phase === 'prompt') {
      await app.evaluate(`${S}.selectFolder(${JSON.stringify(demoId)})`);
      const chatId = await app.evaluate(`${S}.ui.current[${JSON.stringify(demoId + '|codex')}]`);
      await app.evaluate(`${S}.sendPrompt(${JSON.stringify(demoId)}, 'codex', ${JSON.stringify(chatId)}, 'Reply with exactly the words: ROUT OK. Do not run any tools.')`);
      const outcome = await app.waitFor(
        `(() => { const s = ${S}; const c = s.chats[${JSON.stringify(demoId)}].find((x) => x.id === ${JSON.stringify(chatId)}); if (s.auth[${JSON.stringify(chatId)}]) return 'auth'; if (s.errors[${JSON.stringify(chatId)}]) return 'error: ' + s.errors[${JSON.stringify(chatId)}].message; return c && (c.status === 'done' || c.status === 'idle') && c.messages.length > 1 ? 'done' : null; })()`,
        180000,
        1000,
      );
      const reply = await app.evaluate(`${S}.chats[${JSON.stringify(demoId)}].find((x) => x.id === ${JSON.stringify(chatId)}).messages.filter((m) => m.role === 'agent').map((m) => m.text).join(' ')`);
      check('Codex answered a real prompt over ACP', outcome === 'done' && /ROUT OK/i.test(reply), `${outcome} · ${reply.slice(0, 120)}`);
      await sleep(1500);
      await app.shot('app-04-codex-reply.png');
      const saved = existsSync(path.join(demo, '.rout', 'chats.json')) ? JSON.parse(readFileSync(path.join(demo, '.rout', 'chats.json'), 'utf8')) : [];
      check('chat saved to <folder>\\.rout\\chats.json', saved.some((chat) => chat.id === chatId && chat.messages.length >= 2), `${saved.length} chats on disk`);
      const log = existsSync(path.join(demo, '.rout', 'memory', 'log.md')) ? readFileSync(path.join(demo, '.rout', 'memory', 'log.md'), 'utf8') : '';
      check('turn logged to .rout/memory/log.md', /Codex/.test(log));
    }

    // IDE mode with Monaco.
    await app.evaluate(`${S}.selectFolder(${JSON.stringify(demoId)})`);
    await app.evaluate(`${S}.setMode('ide')`);
    await app.evaluate(`${S}.openFile(${JSON.stringify(demoId)}, 'src/index.ts')`);
    const monaco = await app.waitFor("document.querySelector('.monaco-editor .view-lines') !== null && document.querySelector('.monaco-editor .view-lines').textContent.includes('greet')", 20000);
    check('IDE opens a file in Monaco', monaco);
    const docked = await app.evaluate("document.querySelectorAll('.dock .dock-tab').length");
    check('agents docked left in IDE', docked === 2, `dock tabs=${docked}`);
    await app.shot('app-05-ide.png');

    // Browser mode with a real page.
    await app.evaluate(`${S}.setMode('browser')`);
    await app.waitFor(`${S}.ui.browser.tabs.length >= 1`, 4000);
    const title = await app.waitFor(`(() => { const s = ${S}; const t = s.ui.browser.tabs.find((x) => x.id === s.ui.browser.active); return t && t.title && t.title !== 'Google' ? t.title : (t && s.tabState[t.id] && !s.tabState[t.id].loading && s.tabState[t.id].webContentsId ? t.title : null); })()`, 30000, 500).catch(() => null);
    check('browser tab loads Google', Boolean(title), String(title));
    await sleep(1500);
    await app.shot('app-06-browser.png');

    // Chat drawer: Rout Chat (no key yet) and ChatGPT web.
    await app.evaluate(`${S}.setMode('agents')`);
    await app.evaluate(`${S}.toggleDrawer('aiml')`);
    await sleep(500);
    await app.shot('app-07-rout-chat.png');
    await app.evaluate(`${S}.toggleDrawer('chatgpt')`);
    await sleep(6000);
    await app.shot('app-08-chatgpt.png');
    await app.evaluate(`${S}.toggleDrawer()`);

    // Look: theme panel + a preset.
    await app.evaluate("document.getElementById('theme-btn').click()");
    await app.waitFor("document.querySelector('.theme-panel') !== null", 3000);
    await app.shot('app-09-theme.png');
    for (const preset of ['ronin', 'lapis', 'kintsugi', 'sakura', 'obsidian', 'amethyst']) {
      await app.evaluate(`${S}.setPreset('${preset}')`);
      await sleep(450);
      await app.shot(`app-09-theme-${preset}.png`);
    }
    await app.evaluate(`${S}.setPreset('katana'); ${S}.closeOverlay()`);
    await sleep(800);

    // Usage & accounts: from the top bar, one card per account, whatever is signed in on this PC.
    await app.evaluate("document.getElementById('usage-btn').click()");
    const usageCards = await app.waitFor("document.querySelectorAll('.usage-card:not(.skeleton)').length || null", 20000).catch(() => 0);
    check('usage page opens with a card per account', usageCards === 6, `cards=${usageCards}`);
    await app.shot('app-09c-usage.png');
    await app.evaluate(`${S}.closeOverlay()`);

    // Settings: from the gear at the bottom of the sidebar; every section renders, and settings take effect.
    await app.evaluate("document.getElementById('settings-btn').click()");
    await app.waitFor("document.querySelector('.settings-panel') !== null", 4000);
    const sections = await app.evaluate("[...document.querySelectorAll('.set-nav [data-section]')].map((b) => b.dataset.section)");
    let renderedSections = 0;
    for (const section of sections) {
      await app.evaluate(`document.querySelector('.set-nav [data-section="${section}"]').click()`);
      const shown = await app.waitFor("document.querySelector('.set-body .set-group') !== null", 2000).catch(() => false);
      renderedSections += shown ? 1 : 0;
    }
    check('settings open from the sidebar and every section renders', sections.length === 9 && renderedSections === 9, `${renderedSections}/${sections.length}`);
    await app.evaluate("document.querySelector('.set-nav [data-section=\"browser\"]').click()");
    await app.evaluate("[...document.querySelectorAll('.seg button')].find((b) => b.textContent === 'DuckDuckGo').click()");
    await app.evaluate(`${S}.closeOverlay()`);
    await app.evaluate(`${S}.newTab()`);
    const engineTab = await app.evaluate(`(() => { const s = ${S}; return s.ui.browser.tabs.find((t) => t.id === s.ui.browser.active); })()`);
    check('the search engine setting is used for new tabs', /duckduckgo\.com/.test(engineTab?.url ?? ''), engineTab?.url);
    await app.evaluate(`${S}.closeTab(${JSON.stringify(engineTab?.id)})`);
    await app.evaluate(`${S}.setSetting({ searchEngine: 'google' })`);
    const ratio = await app.evaluate('window.devicePixelRatio');
    await app.evaluate(`${S}.setSetting({ zoom: 1.1 })`);
    const zoomed = await app.waitFor(`window.devicePixelRatio > ${ratio} + 0.05 ? window.devicePixelRatio : null`, 3000).catch(() => null);
    check('interface size changes the zoom', Boolean(zoomed), `${ratio} → ${zoomed}`);
    await app.evaluate(`${S}.setSetting({ zoom: 1 })`);
    await app.waitFor(`Math.abs(window.devicePixelRatio - ${ratio}) < 0.01`, 3000).catch(() => undefined);
    await app.evaluate(`${S}.setMode('agents')`);
    // Left open on purpose: the next launch (smoke.mjs resume) should still start with it closed.
    await app.evaluate(`${S}.openTools('library')`);
  }

  const errors = app.consoleLines.filter((line) => /^\[(error|exception)\]/.test(line));
  check('no renderer errors', errors.length === 0, errors.slice(0, 5).join(' | '));
} catch (error) {
  check('smoke run', false, String(error?.stack ?? error));
  try {
    await app.shot('app-failure.png');
  } catch {
    // ignore
  }
} finally {
  await app.evaluate(`${S}.flushAll()`).catch(() => undefined);
  await sleep(500);
  await app.close();
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log('Main-process log tail:\n' + app.logs.join('').split(/\r?\n/).slice(-25).join('\n'));
    console.log('Console:\n' + app.consoleLines.slice(-25).join('\n'));
  }
}
