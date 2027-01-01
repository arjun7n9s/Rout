// The techniques Motion brings along: every one is whole, and people find them in their own words.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-craft-test.mjs
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fitting, GROUPS, hints, techniques } from '../src/main/motion/craft.ts';

const FOLDER = 'resources/motion/craft';
const all = await techniques();
const known = new Set(all.map((one) => one.id));
let failed = 0;
function check(name, run) {
  try {
    run();
    console.log(`PASS  ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}  · ${error.message.split('\n')[0]}`);
  }
}

check(`${all.length} techniques, each with a name of its own`, () => assert.equal(known.size, all.length));

check('each says what it feels like, what for and how', () => {
  const bare = all.filter((one) => !one.title || !(one.group in GROUPS) || !one.feels || !one.how || (!one.use && one.group !== 'feeling'));
  assert.deepEqual(bare.map((one) => one.id), []);
});

check('they only name each other', () => {
  const lost = all.flatMap((one) => one.with.filter((friend) => !known.has(friend)).map((friend) => `${one.id} → ${friend}`));
  assert.deepEqual(lost, []);
});

check('scenes are whole: their name, a timeline, moments to see, a poster, their pictures', () => {
  const wrong = [];
  for (const one of all.filter(({ moves }) => moves)) {
    const code = readFileSync(`${FOLDER}/${one.id}.html`, 'utf8');
    const say = (what) => wrong.push(`${one.id}: ${what}`);
    if (!code.includes(`data-composition-id="${one.id}"`) || !code.includes(`__timelines['${one.id}']`)) say('goes by another name');
    if (!one.see.length || one.see.some((time) => time > one.seconds)) say('shows moments it does not have');
    if (!existsSync(`${FOLDER}/posters/${one.id}.webp`)) say('no poster');
    if (!existsSync(`${FOLDER}/strips/${one.id}.webp`)) say('no strip, node scripts/craft-strips.mjs draws it');
    // The film engine draws frame by frame: nothing may depend on chance, the clock or the internet.
    if (/Math\.random|Date\.now|new Date|setTimeout|setInterval|requestAnimationFrame/.test(code)) say('does not follow from the time');
    if (/(?:src|href)="https?:|url\(['"]?https?:/.test(code)) say('loads from the internet');
    for (const [, file] of code.matchAll(/stock\/([\w-]+\.\w+)/g)) {
      if (!existsSync(`${FOLDER}/stock/${file}`)) say(`${file} is missing`);
    }
  }
  assert.deepEqual(wrong, []);
});

check('every example picture is used and credited', () => {
  // The phone and the laptop are the kit's own: studio.device() knows them.
  const code = [...readdirSync(FOLDER).filter((name) => name.endsWith('.html')).map((name) => `${FOLDER}/${name}`), 'resources/motion/starter/assets/vendor/kit.js'].map((path) => readFileSync(path, 'utf8')).join('');
  const credits = readFileSync('resources/motion/CREDITS.md', 'utf8');
  const spare = readdirSync(`${FOLDER}/stock`).filter((name) => !code.includes(name) || !credits.includes(name.replace(/(-cut|-depth)?\.\w+$/, '')));
  assert.deepEqual(spare, []);
});

const ASKED = [
  ['show how our revenue grew over the years', ['bars', 'line-chart', 'rolling-number', 'timeline-walk']],
  ['make this feel like an old memory', ['old-film', 'vhs', 'photo-in-depth', 'warm-memory']],
  ['put my name behind me', ['type-behind']],
  ['zoom into the button when I click', ['screen-zoom']],
  ['show the route from Hyderabad to Tokyo', ['map-route']],
  ['make a reel with captions', ['captions']],
  ['compare before and after', ['before-after']],
  ['slow motion when he jumps then fast again', ['speed-ramp']],
  ['label that follows the car', ['callout', 'stick-to-it', 'track-it', 'labels-that-follow']],
  ['open the laptop and show my app on it', ['device-wakes']],
  ['take the phone apart so people see what is inside', ['taken-apart']],
  ['my logo in chrome at the end', ['logo-in-metal']],
  ['our sales went off the charts on Tuesday', ['off-the-chart']],
  ['switch to dark mode', ['day-to-night']],
  ['all your tools flow into one app', ['flows-into-one', 'all-in-one']],
  ['somebody talks to it and it writes it down', ['it-listens']],
  ['cut the screen in half like with a sword', ['slash']],
  ['way too many apps and windows open, total mess', ['window-swarm']],
  ['pull that card out of the screenshot so one can read it', ['lifted-out']],
  ['the error window that copies itself like in windows xp', ['window-trails']],
  ['all the windows snap into one tidy app', ['into-place']],
  ['parts of my app float out of the screen in 3d', ['screen-in-layers', 'taken-apart', 'panes-in-space']],
  ['the word should lie on the road like paint', ['in-the-room']],
  ['the picture shatters like glass', ['shatter']],
  ['burning glow around the title, like heat', ['heat-glow']],
  ['stretch the pixels out to the edge of the frame', ['pixel-stretch']],
  ['small words and one big word while he talks', ['big-and-small', 'word-by-word']],
  ['old photos and phone clips have to look like one film, orange and black', ['one-scale', 'match-shots']],
  ['the photo comes in as tiles', ['in-blocks']],
  ['show who is connected with whom', ['who-knows-whom']],
  ['play the clip on an old television in a dark room', ['tv-in-the-room']],
  ['nobody sees the person, she gets lost in the background', ['hidden', 'flatten', 'difference', 'the-one']],
  ['too much going on, make the background boring', ['flatten', 'value-first']],
];
for (const [question, right] of ASKED) {
  const found = (await fitting(question, { count: 3 })).map(({ one }) => one.id);
  check(`"${question}" → ${found[0]}`, () => assert.ok(found.some((id) => right.includes(id)), `found ${found.join(', ')}`));
}

check('a style says everything one needs to cut a film in it', () => {
  const styles = all.filter((one) => one.group === 'style');
  assert.ok(styles.length >= 12);
  const bare = styles.filter(({ moves, style, with: techniques, sound }) => !moves || !sound || techniques.length < 5 || !style?.cut || style.cut[0] >= style.cut[1] || !style.pace || !style.type || !style.colours || !style.pictures || !style.order);
  assert.deepEqual(bare.map((one) => one.id), []);
});
const WISHES = [
  ['a brand film out of old archive footage from the public domain', 'archive-serif'],
  ['an ad where I talk to the camera and tell people to sign up for my course', 'straight-to-you'],
  ['explain an idea with simple shapes like a visual essay', 'show-it'],
  ['a podcast clip in the style of vox, on paper', 'paper-and-marker'],
  ['a rapid tiktok edit about how fast life goes', 'fast-life'],
  ['a cartoon character who explains something in his room with a chalkboard', 'from-the-sofa'],
  ['a true story about a company, like a business documentary', 'dark-documentary'],
  ['a founder story, minimal, like apple', 'type-does-it'],
];
for (const [wish, right] of WISHES) {
  const found = (await fitting(wish, { count: 3, group: 'style' })).map(({ one }) => one.id);
  check(`"${wish}" → ${found[0]}`, () => assert.equal(found[0], right));
}
const whole = await hints('make me a 30 second brand film out of old archive footage, serious, with a serif');
check('a wish for a whole film brings up styles, and a style never answers for one moment', async () => {
  assert.match(whole, /archive-serif/);
});
const moment = (await fitting('a brand film out of old archive footage', { count: 9 })).filter(({ one }) => one.group === 'style');
check('and looking for a move finds moves', () => assert.deepEqual(moment, []));

const offered = await hints('make it hit harder when the door slams');
check('a wish brings up what fits, thanks bring up nothing', () => {
  assert.match(offered, /slam|impact|shake/);
});
const several = await hints("1. way too many windows open, a total mess. 2. then everything stops and it gets cut in half like with a katana. 3. big words, your agents, your browser, your code. 4. the logo at the end in metal");
check('somebody who wants four things gets something for each', () => {
  assert.match(several, /window-swarm/);
  assert.match(several, /slash/);
  assert.match(several, /logo-in-metal/);
});
const quiet = await hints('thanks, looks good');
check('and nobody is bothered after a thank you', () => assert.equal(quiet, ''));

process.exitCode = failed ? 1 : 0;
