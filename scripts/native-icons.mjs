// Draws Rout's icons (src/renderer/src/icons.tsx and brand-marks.ts) into one picture for the native window, so both
// look the same and there's one place to change them.
//   npm run build && node scripts/native-icons.mjs
// Writes native/shell/assets/icons.png, tiles of 96 x 96 in rows of 10, and icons.txt, their names in order.
// Line icons are white and get their color from the window. A name starting with "ic-" is a brand mark.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { appRoot, launchApp } from '../tests/electron-cdp.mjs';

const TILE = 96;
const COLUMNS = 10;
const assets = path.join(appRoot, 'native', 'shell', 'assets');

const source = readFileSync(path.join(appRoot, 'src', 'renderer', 'src', 'icons.tsx'), 'utf8');
const tables = source.slice(source.indexOf('const P = {'), source.indexOf('export type IconName')).replace(/: Record<[^=]+(?= = )/, '');
const { LINE } = new Function(`${tables}; return { LINE };`)();
const line = Object.entries(LINE).map(([name, [paths, , width]]) => ({
  name,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" color="#fff">${paths}</svg>`,
}));

const app = await launchApp({ fresh: true, profile: 'native-icons' });
try {
  await app.waitFor("document.querySelector('symbol') !== null", 20000);
  const marks = await app.evaluate(`[...document.querySelectorAll('symbol')].map((mark) => ({ name: mark.id, markup: mark.innerHTML }))`);
  const defs = await app.evaluate("document.querySelector('defs')?.outerHTML ?? ''");
  const all = [
    ...line,
    ...marks.map(({ name, markup }) => ({
      name,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${TILE}" height="${TILE}" viewBox="0 0 24 24" color="#fff">${defs}${markup}</svg>`,
    })),
  ];
  const picture = await app.evaluate(`(async () => {
    const all = ${JSON.stringify(all)};
    const canvas = document.createElement('canvas');
    canvas.width = ${TILE * COLUMNS};
    canvas.height = ${TILE} * Math.ceil(all.length / ${COLUMNS});
    const pen = canvas.getContext('2d');
    const failed = [];
    for (const [index, { name, svg }] of all.entries()) {
      // A picture inside the drawing (Rout's own icon) has to be spelled out: an SVG used as an image loads nothing.
      let markup = svg;
      for (const [, url] of svg.matchAll(/href="((?!data:|#)[^"]+)"/g)) {
        const blob = await (await fetch(url)).blob();
        const data = await new Promise((done) => { const reader = new FileReader(); reader.onload = () => done(reader.result); reader.readAsDataURL(blob); });
        markup = markup.replace(url, data);
      }
      const image = new Image();
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
      try { await image.decode(); } catch { failed.push(name); continue; }
      pen.drawImage(image, (index % ${COLUMNS}) * ${TILE}, Math.floor(index / ${COLUMNS}) * ${TILE}, ${TILE}, ${TILE});
    }
    return { data: canvas.toDataURL('image/png'), failed };
  })()`);
  if (picture.failed.length) {
    throw new Error(`These didn't draw: ${picture.failed.join(', ')}`);
  }
  mkdirSync(assets, { recursive: true });
  writeFileSync(path.join(assets, 'icons.png'), Buffer.from(picture.data.split(',')[1], 'base64'));
  writeFileSync(path.join(assets, 'icons.txt'), `${all.map(({ name }) => name).join('\n')}\n`);
  console.log(`${all.length} icons`);
} finally {
  await app.close?.();
}
