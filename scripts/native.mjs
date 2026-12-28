// The parts of Rout written in Blood (https://blood-lang.org) live in native/. Blood changes fast and breaks things
// between versions, so everyone builds with the one pinned here, downloaded once into .native/.
//   node scripts/native.mjs test     run their tests
//   node scripts/native.mjs fetch    only download the compiler
// BLOOD=<path to blood.exe> uses your own instead.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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

function run(blood, args, cwd) {
  const result = spawnSync(blood, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`blood ${args.join(' ')} failed in ${path.relative(root, cwd)}`);
  }
}

/** The packages with tests that need nothing from the computer: Blood runs those itself, no C compiler needed. */
const PURE = ['slideover'];

const command = process.argv[2];
const blood = await fetchBlood();
if (command === 'test') {
  for (const name of PURE) {
    console.log(`\n${name}`);
    run(blood, ['test', '--engine', 'vm'], path.join(root, 'native', name));
  }
} else if (command !== 'fetch') {
  console.error('Usage: node scripts/native.mjs test | fetch');
  process.exitCode = 1;
}
