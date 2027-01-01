// Draws the strips that come with the techniques: five moments of each side by side, so that an agent who looks one up sees
// at once what it does. Motion's tools have to be on this computer.
// Usage: npm run build, then node scripts/craft-strips.mjs [id ...]   without an id: every technique that has none yet
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { appRoot, checkDir, launchApp, sleep } from '../tests/electron-cdp.mjs';

const craft = path.join(appRoot, 'resources', 'motion', 'craft');
const strips = path.join(craft, 'strips');
mkdirSync(strips, { recursive: true });
const asked = process.argv.slice(2);
const wanted = asked.length
  ? asked
  : readdirSync(craft).filter((name) => name.endsWith('.html')).map((name) => name.slice(0, -5)).filter((id) => !existsSync(path.join(strips, `${id}.webp`)));
if (!wanted.length) {
  console.log('Every technique has its strip.');
  process.exit(0);
}

const profile = path.join('craft-strips', 'profile');
const installed = path.join(process.env.APPDATA ?? '', 'Rout', 'motion', 'tools');
process.env.ROUT_TEST_AGENT = path.join(appRoot, 'tests', 'fixtures', 'test-agent.mjs');
process.env.ROUT_FILMS = path.join(checkDir, 'craft-strips', 'films');
process.env.ROUT_MOTION_TOOLS ||= installed;
if (!readdirSync(process.env.ROUT_MOTION_TOOLS, { recursive: true }).some((file) => file.endsWith('bloodmotion.exe'))) {
  console.error(`There is no film engine in ${process.env.ROUT_MOTION_TOOLS}. Get it in Motion (Tools), or say with ROUT_MOTION_TOOLS where it is.`);
  process.exit(1);
}
// The app draws what has no strip.
wanted.forEach((id) => rmSync(path.join(strips, `${id}.webp`), { force: true }));
const app = await launchApp({ port: 9397, profile });
try {
  await app.waitFor("document.querySelector('.app') !== null && !!window.rout.motion", 25000);
  const id = await app.evaluate("window.rout.motion.create({ name: 'Strips', width: 1920, height: 1080 }).then(({ film }) => film.id)");
  await app.evaluate(`window.rout.motion.agent('${id}', 'kiro')`);
  const made = path.join(app.userData, 'motion', 'craft-room', '.rout', 'strips');
  for (const name of wanted) {
    const began = Date.now();
    await app.evaluate(`window.rout.motion.send('${id}', ${JSON.stringify(`craft ${JSON.stringify({ name: [name] })}`)}, [], false)`);
    let strip;
    while (!strip && Date.now() - began < 180000) {
      await sleep(250);
      strip = existsSync(made) ? readdirSync(made).find((file) => file.replace(/-[0-9a-f]{10}\.webp$/, '') === name) : undefined;
    }
    await app.waitFor(`window.rout.motion.open('${id}').then(({ director }) => director.state === 'idle')`, 60000);
    if (strip) {
      copyFileSync(path.join(made, strip), path.join(strips, `${name}.webp`));
    }
    console.log(`${strip ? 'ok  ' : 'FAIL'} ${name}${strip ? `  ${Math.round(statSync(path.join(strips, `${name}.webp`)).size / 1024)} KB` : ''}  ${Math.round((Date.now() - began) / 1000)} s`);
  }
} finally {
  await app.close();
}
