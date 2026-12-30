// The parts of Rout written in Blood (https://blood-lang.org) live in native/. Blood changes fast and breaks things
// between versions, so everyone builds with the one pinned here, downloaded once into .native/.
//   node scripts/native.mjs test     run their tests
//   node scripts/native.mjs build    build what ships with Rout into native/out/
//   node scripts/native.mjs shell    build and open the native window experiment (native/shell)
//   node scripts/native.mjs page     build and test the page reader experiment (not shipped)
//   node scripts/native.mjs fetch    only download the compiler
// BLOOD=<path to blood.exe> uses your own instead. Building needs LLVM (Clang) and the Visual Studio Build Tools with
// the C++ tools and a Windows SDK, and so do the tests of the hub and of the agents.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withWindowSources } from './native-ui.mjs';

const VERSION = '0.0.25';
const SHA256 = '5a1b0c39c73243f5371d05e60f9f9880255f1d8e3b5069a86c4c77f4bf81b914';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = path.join(root, '.native');
const toolchain = path.join(home, `blood-${VERSION}`);

async function fetchBlood() {
  if (process.env.BLOOD) {
    return process.env.BLOOD;
  }
  const blood = path.join(toolchain, 'bin', 'blood.exe');
  if (existsSync(blood)) {
    return blood;
  }
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('The pinned Blood is for 64-bit Windows. Set BLOOD to the path of your own.');
  }
  await download(`https://github.com/anomalyco/blood/releases/download/v${VERSION}/blood-${VERSION}-windows-x86_64.zip`, SHA256, toolchain);
  return blood;
}

/** Downloads a zip, checks that it's the one we know, and unpacks it into a folder. */
async function download(url, sha256, folder) {
  console.log(`Downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }
  const archive = Buffer.from(await response.arrayBuffer());
  const digest = createHash('sha256').update(archive).digest('hex');
  if (digest !== sha256) {
    throw new Error(`${url} doesn't match its checksum (got ${digest})`);
  }
  const zip = path.join(home, 'download.zip');
  const unpacked = path.join(home, 'unpacking');
  rmSync(unpacked, { recursive: true, force: true });
  mkdirSync(unpacked, { recursive: true });
  writeFileSync(zip, archive);
  // Windows' own tar reads zip files, and copes with the long names inside.
  const tar = spawnSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', unpacked], { stdio: 'inherit' });
  if (tar.status !== 0) {
    throw new Error(`Could not unpack ${url}`);
  }
  rmSync(zip);
  // Antivirus programs like to look at new files first, and Windows won't rename the folder until they're done.
  for (let tries = 1; ; tries++) {
    try {
      renameSync(unpacked, folder);
      return;
    } catch (error) {
      if (tries === 40) {
        throw error;
      }
      await new Promise((done) => setTimeout(done, 250));
    }
  }
}

function run(blood, args, cwd, env = {}) {
  const result = spawnSync(blood, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
  if (result.status !== 0) {
    throw new Error(`blood ${args.join(' ')} failed in ${path.relative(root, cwd)}`);
  }
}

/** What there is to test. Packages that need nothing from the computer are run by Blood itself, no C compiler needed. */
const TESTS = [
  { name: 'slideover', pure: true },
  { name: 'files', pure: true },
  { name: 'hub', pure: false },
  // The workspace covers agents, flow, page, web and the shell in one run.
  { name: 'agents', pure: false },
  // Nothing to test without a screen, but it should keep compiling.
  { name: 'shell', check: true },
];

/**
 * Microsoft's C runtime, which what Blood builds needs and Windows doesn't come with. Microsoft lets apps ship this
 * copy, from the Build Tools' "Redist" folder, next to their own files.
 */
function runtimeDll() {
  const vswhere = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  const found = spawnSync(vswhere, ['-products', '*', '-latest', '-property', 'installationPath'], { encoding: 'utf8' });
  const redist = path.join((found.stdout ?? '').trim(), 'VC', 'Redist', 'MSVC');
  const versions = existsSync(redist) ? readdirSync(redist).filter((name) => /^\d+\.\d+/.test(name)).sort().reverse() : [];
  for (const version of versions) {
    const x64 = path.join(redist, version, 'x64');
    const crt = existsSync(x64) ? readdirSync(x64).find((name) => /^Microsoft\.VC\d+\.CRT$/.test(name)) : null;
    if (crt) {
      return path.join(x64, crt, 'vcruntime140.dll');
    }
  }
  throw new Error("Couldn't find vcruntime140.dll in the Visual Studio Build Tools");
}

function build(blood) {
  const out = path.join(root, 'native', 'out');
  mkdirSync(out, { recursive: true });
  // Any 64-bit processor, not just ones as new as this one.
  const env = { BLOOD_CPU: 'x86-64' };
  const products = [
    { name: 'files', args: ['build', 'files', '--emit', 'cdylib', '-o', path.join(out, 'rout_files.dll')] },
    { name: 'hub', args: ['build', 'hub.main', '-o', path.join(out, 'rout-hub.exe')] },
    { name: 'web', args: ['build', 'web.main', '-o', path.join(out, 'rout-web.exe')] },
  ];
  for (const { name, args } of products) {
    run(blood, ['pkg', 'fetch'], path.join(root, 'native', name));
    run(blood, args, path.join(root, 'native', name), env);
  }
  copyFileSync(runtimeDll(), path.join(out, 'vcruntime140.dll'));
  for (const name of readdirSync(out)) {
    console.log(`${String(Math.round(statSync(path.join(out, name)).size / 1024)).padStart(6)} KB  native/out/${name}`);
  }
}

// Microsoft's WebView2 SDK: a header to build with and a small loader. The browser itself comes with Windows.
const WEBVIEW2 = { version: '1.0.4443.33', sha256: 'a570cb0767db31c525040c4f889aa32cedbd71ff92d5fc2e0e98b85f9530d44b' };

async function buildShell(blood) {
  const source = path.join(root, 'native', 'shell');
  const out = path.join(home, 'shell');
  const sdk = path.join(home, `webview2-${WEBVIEW2.version}`);
  if (!existsSync(sdk)) {
    const url = `https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${WEBVIEW2.version}/microsoft.web.webview2.${WEBVIEW2.version}.nupkg`;
    await download(url, WEBVIEW2.sha256, sdk);
  }
  mkdirSync(path.join(source, 'vendor'), { recursive: true });
  mkdirSync(out, { recursive: true });
  copyFileSync(path.join(sdk, 'build', 'native', 'include', 'WebView2.h'), path.join(source, 'vendor', 'WebView2.h'));
  run(blood, ['pkg', 'fetch'], source);
  withWindowSources(blood, root, (cwd) => {
    run(blood, ['build', 'shell.main', '-o', path.join(out, 'rout-native.exe')], cwd, { BLOOD_CPU: 'x86-64' });
  });
  copyFileSync(path.join(sdk, 'build', 'native', 'x64', 'WebView2Loader.dll'), path.join(out, 'WebView2Loader.dll'));
  // Its icons are drawn by scripts/native-icons.mjs; the wallpapers and the wordmark are the app's own.
  const assets = path.join(out, 'assets');
  const shared = path.join(root, 'src', 'renderer', 'src', 'assets');
  mkdirSync(assets, { recursive: true });
  for (const name of readdirSync(path.join(source, 'assets'))) {
    copyFileSync(path.join(source, 'assets', name), path.join(assets, name));
  }
  for (const name of readdirSync(shared).filter((file) => file.startsWith('wallpaper-'))) {
    copyFileSync(path.join(shared, name), path.join(assets, name));
  }
  copyFileSync(path.join(shared, 'rout-wordmark.png'), path.join(assets, 'wordmark.png'));
  // The same watcher Rout's own tabs use, for a page that wants Widevine.
  copyFileSync(path.join(root, 'resources', 'media-hint', 'watch.js'), path.join(assets, 'media-hint.js'));
  copyFileSync(runtimeDll(), path.join(out, 'vcruntime140.dll'));
  // Keep the citation protocol in sync even after a clean checkout.
  run(blood, ['build', 'web.main', '-o', path.join(out, 'rout-web.exe')], path.join(root, 'native', 'web'), { BLOOD_CPU: 'x86-64' });
  // Build the hub too: the window and the agent must agree on the pin format,
  // even on a fresh checkout or if native/out is from an earlier release.
  const hub = path.join(root, 'native', 'hub');
  run(blood, ['pkg', 'fetch'], hub);
  run(blood, ['build', 'hub.main', '-o', path.join(out, 'rout-hub.exe')], hub, { BLOOD_CPU: 'x86-64' });
  return path.join(out, 'rout-native.exe');
}

const command = process.argv[2];
const blood = await fetchBlood();
if (command === 'test') {
  for (const { name, pure, check } of TESTS) {
    console.log(`\n${name}`);
    run(blood, ['pkg', 'fetch'], path.join(root, 'native', name));
    run(blood, check ? ['check'] : ['test', ...(pure ? ['--engine', 'vm'] : [])], path.join(root, 'native', name));
  }
} else if (command === 'build') {
  build(blood);
} else if (command === 'page') {
  const folder = path.join(root, 'native', 'page');
  const out = path.join(home, 'page');
  mkdirSync(out, { recursive: true });
  run(blood, ['pkg', 'fetch'], folder);
  run(blood, ['test', '-k', 'page.', '--engine', 'vm'], folder);
  run(blood, ['build', 'page', '--emit', 'cdylib', '-o', path.join(out, 'rout_page.dll')], folder, { BLOOD_CPU: 'x86-64' });
  copyFileSync(runtimeDll(), path.join(out, 'vcruntime140.dll'));
  run(process.execPath, [path.join(root, 'tests', 'page-test.mjs'), out], root);
} else if (command === 'shell') {
  const program = await buildShell(blood);
  if (process.argv[3] !== 'build') {
    spawn(program, [], { cwd: path.dirname(program), detached: true, stdio: 'ignore' }).unref();
  }
} else if (command !== 'fetch') {
  console.error('Usage: node scripts/native.mjs test | build | page | shell | fetch');
  process.exitCode = 1;
}
