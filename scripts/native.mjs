// The parts of Rout written in Blood (https://blood-lang.org) live in native/. Blood changes fast and breaks things
// between versions, so everyone builds with the one pinned here, downloaded once into .native/.
//   node scripts/native.mjs test     run their tests
//   node scripts/native.mjs build    build what ships with Rout into native/out/
//   node scripts/native.mjs fetch    only download the compiler
// BLOOD=<path to blood.exe> uses your own instead. Building needs LLVM (Clang) and the Visual Studio Build Tools with
// the C++ tools and a Windows SDK, and so do the hub's tests.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  const url = `https://github.com/anomalyco/blood/releases/download/v${VERSION}/blood-${VERSION}-windows-x86_64.zip`;
  console.log(`Downloading Blood ${VERSION} (124 MB)`);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }
  const archive = Buffer.from(await response.arrayBuffer());
  const digest = createHash('sha256').update(archive).digest('hex');
  if (digest !== SHA256) {
    throw new Error(`Blood ${VERSION} doesn't match its checksum (got ${digest})`);
  }
  const zip = path.join(home, 'blood.zip');
  const unpacked = path.join(home, 'unpacking');
  rmSync(unpacked, { recursive: true, force: true });
  mkdirSync(unpacked, { recursive: true });
  writeFileSync(zip, archive);
  // Windows' own tar reads zip files, and copes with the long names inside.
  const tar = spawnSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', unpacked], { stdio: 'inherit' });
  if (tar.status !== 0) {
    throw new Error('Could not unpack Blood');
  }
  rmSync(zip);
  renameSync(unpacked, toolchain);
  return blood;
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

const command = process.argv[2];
const blood = await fetchBlood();
if (command === 'test') {
  for (const { name, pure } of TESTS) {
    console.log(`\n${name}`);
    run(blood, ['pkg', 'fetch'], path.join(root, 'native', name));
    run(blood, ['test', ...(pure ? ['--engine', 'vm'] : [])], path.join(root, 'native', name));
  }
} else if (command === 'build') {
  build(blood);
} else if (command !== 'fetch') {
  console.error('Usage: node scripts/native.mjs test | build | fetch');
  process.exitCode = 1;
}
