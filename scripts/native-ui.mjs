// Blood builds its Windows UI host from C. Keep our renderer changes on a private copy of the
// locked release. Never patch a package in the shared cache or edit the developer's workspace.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const revision = '427981f4d5a53da52eaa1f70b75170bd23c2de46'; // Blood 0.0.25
const packages = ['ui', 'ui.app', 'ui.authority', 'ui.doc', 'ui.handoff', 'ui.render_plan', 'ui.tokens'];
const directory = (name) => name.replace(/^ui\./, '');

function update(file, transform) {
  const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  const next = transform(text);
  if (text === next) throw new Error(`Unexpected Blood manifest: ${file}`);
  writeFileSync(file, next);
}

function localUI(blood, source, stage) {
  // A namespace must live entirely inside the workspace or entirely outside of it.
  for (const name of packages) {
    const info = JSON.parse(execFileSync(blood, ['pkg', 'info', name, '--json'], {
      cwd: join(source, 'shell'), encoding: 'utf8', windowsHide: true,
    }));
    if (!info.cached || info.source.commit !== revision || info.source.url !== 'https://github.com/anomalyco/blood.git') {
      throw new Error(`Review the Windows renderer patch before using another build of ${name}`);
    }
    cpSync(info.cache_path, join(stage, directory(name)), { recursive: true });
  }
  // Only the UI siblings are local. Keep the remaining dependencies on the same release.
  for (const pkg of ['ui', 'render_plan']) {
    update(join(stage, pkg, 'package.blood'), (s) => s
      .replace(/Dep \{ name: "(abi|color|gpu|motion)" \}/g, 'Dep { name: "$1", source: .Blood }')
      .replace(/^ +test_deps: .*\n/m, '')
      .replaceAll('pkg/ui/*', 'ui/*'));
  }
  update(join(stage, 'shell', 'package.blood'), (s) => s
    .replace('source: .Blood, allow_ffi: true, allow_callbacks: ["blood_ui_live_relayout_cb"]', 'allow_ffi: true')
    .replace('name: "ui.app", source: .Blood,', 'name: "ui.app",')
    .replace('name: "ui.tokens", source: .Blood', 'name: "ui.tokens"'));
  update(join(stage, 'workspace.blood'), (s) => s.replace(/members: \[([^\]]+)\]/,
    `members: [$1, ${packages.map((name) => `"${directory(name)}"`).join(', ')}]`));
  update(join(stage, 'package.lock'), (s) => s.replace(/    LockedDep \{\s*name: "([^"\n]+)"[^}]+\}\n/g, (entry, name) => {
    if (packages.includes(name)) return '';
    if (!['abi', 'color', 'gpu'].includes(name) || entry.includes('ref:')) return entry;
    // Newly direct .Blood edges additionally need the release tag. Keep both commit and hash.
    return entry.replace('      commit:', '      ref: "refs/tags/v0.0.25"\n      commit:');
  }));
}

export function withWindowSources(blood, root, build) {
  const source = join(root, 'native');
  if (process.env.ROUT_STOCK_UI === '1') return build(join(source, 'shell'));
  const home = join(root, '.native');
  const stage = mkdtempSync(join(home, 'ui-'));
  try {
    for (const member of ['workspace.blood', 'package.lock', 'shell', 'agents', 'hub', 'page', 'flow', 'revisit', 'web']) {
      cpSync(join(source, member), join(stage, member), { recursive: true });
    }
    localUI(blood, source, stage);
    execFileSync('git', ['apply', '--no-index', '--whitespace=error', join(source, 'shell/windows-render.patch')], {
      cwd: stage, windowsHide: true, env: { ...process.env, GIT_CEILING_DIRECTORIES: home },
    });
    const cwd = join(stage, 'shell');
    execFileSync(blood, ['pkg', 'fetch', '--offline'], { cwd, windowsHide: true });
    build(cwd);
  } finally {
    rmSync(stage, { recursive: true, force: true, maxRetries: 4 });
  }
}
