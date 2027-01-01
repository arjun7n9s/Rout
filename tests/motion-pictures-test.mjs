// How Rout asks free picture libraries, against answers they have really given. Nothing goes over the net here.
// Usage: node --import ./tests/ts-hooks.mjs tests/motion-pictures-test.mjs
import { net } from 'electron';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commons, encyclopedia, nature, openverse, pexels, pixabay, wellcome } from '../src/main/motion/pictures.ts';

const asked = [];
/** Answers by the first rule whose pattern is in the address. An array is used up one by one. */
function answers(rules) {
  asked.length = 0;
  net.fetch = async (url, how = {}) => {
    asked.push({ url, headers: how.headers ?? {} });
    const rule = rules.find(([pattern]) => url.includes(pattern));
    assert.ok(rule, `Nobody was to ask ${url}`);
    const body = Array.isArray(rule[1]) ? (rule[1].length > 1 ? rule[1].shift() : rule[1][0]) : rule[1];
    return body instanceof Response ? body : new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  };
}
const info = (width, more = {}) => [{ url: `https://upload.wikimedia.org/a/${width}.jpg`, thumburl: `https://upload.wikimedia.org/thumb/a/480px-${width}.jpg`, descriptionurl: 'https://commons.wikimedia.org/wiki/File:X', width, height: Math.round(width * 0.7), size: 9, mime: 'image/jpeg', extmetadata: { Artist: { value: '<a href="x">Ann&amp;Ben</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } }, ...more }];

answers([['commons', [{ error: { code: 'cirrussearch-too-busy-error' } }, { query: { pages: { 7: { index: 2, title: 'File:Small.jpg', imageinfo: info(400) }, 8: { index: 1, title: 'File:Jet engine.jpg', imageinfo: info(4000) } } } }]]]);
const [engine, ...rest] = await commons('jet engine', 'bitmap', 5);
assert.equal(asked.length, 2);
assert.equal(rest.length, 0);
assert.deepEqual([engine.title, engine.credit, engine.pixels], ['Jet engine', 'Ann&Ben, CC BY-SA 4.0, via Wikimedia Commons', 4000]);
assert.match(engine.url, /\/3840px-4000\.jpg$/);
console.log('PASS  a library that is busy is asked again');

answers([
  ['gsrsearch=jet', { query: { pages: { 1: { index: 2, title: 'Turbofan', pageimage: 'Fan_blade.jpg' }, 2: { index: 1, title: 'Jet engine', pageimage: 'Engine.jpg' }, 3: { index: 3, title: 'Jet' } } } }],
  ['commons.wikimedia', { query: { pages: { 5: { title: 'File:Fan blade.jpg', imageinfo: info(1500) }, 6: { title: 'File:Engine.jpg', imageinfo: info(3000) } } } }],
  ['generator=images', { query: { pages: { '-1': { title: 'File:Diagram.png', imagerepository: 'shared', imageinfo: info(1200, { mime: 'image/png' }) }, 9: { title: 'File:Poster.jpg', imagerepository: 'local', imageinfo: info(900) }, '-2': { title: 'File:Icon.svg', imagerepository: 'shared', imageinfo: info(900, { mime: 'image/svg+xml' }) } } } }],
]);
assert.deepEqual((await encyclopedia('jet engine', 9)).map(({ title }) => title), ['Engine', 'Fan blade', 'Diagram']);
assert.ok(asked.some(({ url }) => url.includes('titles=Jet+engine')));
console.log('PASS  the encyclopedia shows the best article first, and nothing that is not free');

answers([['openverse', new Response('{}', { status: 429, headers: { 'retry-after': '18115' } })]]);
await assert.rejects(openverse('plane', 'images', 5), /too often/);
await assert.rejects(openverse('plane', 'images', 5), /no more for now, again at \d\d:\d\d/);
assert.equal(asked.length, 1);
console.log('PASS  a library that has had enough is left alone');

answers([['/taxa', { results: [{ id: 42069, name: 'Vulpes vulpes', preferred_common_name: 'Red Fox' }] }], ['/observations', { results: [{ uri: 'https://www.inaturalist.org/observations/1', user: { login: 'ann', name: '' }, photos: [{ url: 'https://x/photos/1/square.jpg', license_code: 'cc-by', original_dimensions: { width: 2048, height: 1365 } }] }] }]]);
const [fox] = await nature('red fox', 3);
assert.deepEqual([fox.credit, fox.thumb, fox.url, fox.pixels], ['ann, CC BY 4.0, via iNaturalist', 'https://x/photos/1/medium.jpg', 'https://x/photos/1/original.jpg', 2048]);
answers([['/taxa', { results: [{ id: 1, name: 'Micromalthus debilis', preferred_common_name: 'Telephone-pole Beetle' }] }]]);
assert.deepEqual(await nature('telephone', 3), []);
console.log('PASS  nature is asked for what lives');

answers([['wellcome', { results: [{ thumbnail: { url: 'https://iiif.wellcomecollection.org/image/V1/info.json', license: { id: 'pdm', label: '' } }, source: { id: 'w1', title: 'The human ear. Engraving', contributors: [{ agent: { label: 'Ann' } }] } }] }]]);
const [ear] = await wellcome('human ear', 3);
assert.deepEqual([ear.url, ear.credit], ['https://iiif.wellcomecollection.org/image/V1/full/max/0/default.jpg', 'Ann, Public domain, via Wellcome Collection']);
console.log('PASS  old engravings come at their full size');

answers([]);
assert.deepEqual(await pixabay('plane', 'photo', 5, false), []);
assert.deepEqual(await pexels('plane', 'video', 5, false), []);
const home = join(tmpdir(), 'rout-tests');
mkdirSync(home, { recursive: true });
writeFileSync(join(home, 'secrets.json'), JSON.stringify({ 'library-pixabay': 'raw:K1', 'library-pexels': 'raw:K2' }));
answers([
  ['pixabay.com/api/videos', { hits: [{ pageURL: 'p', tags: 'plane, sky, wing', user: 'Cem', duration: 12, videos: { large: { url: '', width: 0, height: 0 }, medium: { url: 'm.mp4', width: 2560, height: 1440, thumbnail: 'm.jpg' } } }] }],
  ['api.pexels.com', { videos: [{ url: 'https://www.pexels.com/video/plane-wing-at-dusk-123/', width: 3840, height: 2160, image: 'i.jpg', duration: 9, user: { name: 'Dora' }, video_files: [{ link: 'hd.mp4', width: 1920, height: 1080, file_type: 'video/mp4' }, { link: '4k.mp4', width: 3840, height: 2160, file_type: 'video/mp4' }, { link: '8k.mp4', width: 7680, height: 4320, file_type: 'video/mp4' }] }] }],
]);
const [wing] = await pixabay('plane', 'video', 5, false);
assert.deepEqual([wing.url, wing.credit, wing.name, wing.pixels], ['m.mp4', 'Cem, via Pixabay', 'plane sky', 2560]);
const [dusk] = await pexels('plane', 'video', 5, false);
assert.deepEqual([dusk.url, dusk.title, dusk.detail], ['4k.mp4', 'plane wing at dusk', '9 s · 3840×2160 · Pexels licence']);
assert.equal(asked[1].headers.Authorization, 'K2');
assert.ok(!asked[1].url.includes('K2'));
rmSync(join(home, 'secrets.json'));
console.log('PASS  with a key the two stock libraries open, and without one they stay quiet');
