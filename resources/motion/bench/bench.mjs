// The workbench page: a hidden window in a process of its own, where Rout runs small open models on the graphics card and
// draws the picture sheets agents look at. Only Rout's own code runs here. Files come and go through bench:// addresses.
import { makeEyes } from './eyes.mjs';
import { makeFlow } from './flow.mjs';
import { makeSense } from './sense.mjs';
import { makeReader } from './speech.mjs';

const file = (path) => `bench://file/${encodeURIComponent(path)}`;
const read = async (path) => {
  const answer = await fetch(file(path));
  if (!answer.ok) {
    throw new Error(`Can't read ${path}`);
  }
  return answer;
};
const picture = async (path) => {
  if (/\.svg$/i.test(path)) {
    // By way of a blob: a drawing from another address would lock the canvas it's drawn on.
    const address = URL.createObjectURL(new Blob([await (await read(path)).text()], { type: 'image/svg+xml' }));
    const image = new Image();
    image.src = address;
    await image.decode().finally(() => URL.revokeObjectURL(address));
    return image;
  }
  return createImageBitmap(await (await read(path)).blob());
};
const write = async (path, blob) => {
  const answer = await fetch(file(path), { method: 'PUT', body: blob });
  if (!answer.ok) {
    throw new Error(`Can't write ${path}`);
  }
};
const canvas = (width, height) => {
  const made = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  const g = made.getContext('2d', { willReadFrequently: false });
  g.imageSmoothingQuality = 'high';
  return [made, g];
};

// ---- models ----------------------------------------------------------------------------------------------------------
let runner = null;
const sessions = new Map();

async function ortReady(home) {
  runner ??= (async () => {
    const ort = await import(`${file(`${home}/runner/ort.jspi.bundle.min.mjs`)}`);
    ort.env.wasm.wasmPaths = { wasm: file(`${home}/runner/ort-wasm-simd-threaded.jspi.wasm`), mjs: file(`${home}/runner/ort-wasm-simd-threaded.jspi.mjs`) };
    ort.env.wasm.numThreads = typeof SharedArrayBuffer === 'undefined' ? 1 : Math.min(6, Math.max(1, Math.floor(navigator.hardwareConcurrency / 2)));
    ort.env.logLevel = 'error';
    return ort;
  })();
  return runner;
}

/** So long a model may think about one thing, on the card and without one. After that it never comes back, and nothing else here does either. */
const PATIENCE = { card: 90_000, none: 300_000 };
const inTime = (work, longest) => {
  let timer = 0;
  return Promise.race([work, new Promise((_, no) => (timer = setTimeout(() => no(new Error('stuck')), longest)))]).finally(() => clearTimeout(timer));
};

async function session(home, name, onCard = true) {
  const ort = await ortReady(home);
  if (!sessions.has(name)) {
    const making = (async () => {
      const card = onCard && (await navigator.gpu?.requestAdapter().catch(() => null));
      const longest = card ? PATIENCE.card : PATIENCE.none;
      const model = await inTime(ort.InferenceSession.create(file(`${home}/models/${name}.onnx`), { executionProviders: card ? ['webgpu'] : ['wasm'], logSeverityLevel: 3 }), longest);
      const run = model.run.bind(model);
      return Object.assign(model, { run: (...given) => inTime(run(...given), longest) });
    })();
    sessions.set(name, making);
    making.catch(() => sessions.delete(name));
  }
  return [ort, await sessions.get(name)];
}

/** A picture as numbers, three planes of side × side. */
function planes(image, side, mean, deviation, type) {
  const [, g] = canvas(side, side);
  g.drawImage(image, 0, 0, side, side);
  const { data } = g.getImageData(0, 0, side, side);
  const count = side * side;
  const values = type === 'float16' ? new Float16Array(3 * count) : new Float32Array(3 * count);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) {
      values[c * count + i] = (data[i * 4 + c] / 255 - mean[c]) / deviation[c];
    }
  }
  return values;
}

const MEAN = [0.485, 0.456, 0.406];
const DEVIATION = [0.229, 0.224, 0.225];

async function matte(home, image) {
  const [ort, model] = await session(home, 'ben2');
  const side = 1024;
  const type = model.inputMetadata[0].type;
  const made = await model.run({ [model.inputNames[0]]: new ort.Tensor(type, planes(image, side, MEAN, DEVIATION, type), [1, 3, side, side]) });
  const mask = made[model.outputNames[0]];
  const values = await mask.getData();
  const [width, height] = [mask.dims.at(-1), mask.dims.at(-2)];
  const alpha = new ImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    // Nearly nothing is nothing, nearly solid is solid: no veil over the background, no holes in the subject.
    alpha.data[i * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0, (values[i] - 0.04) / 0.9)));
  }
  mask.dispose?.();
  const [small, g] = canvas(width, height);
  g.putImageData(alpha, 0, 0);
  return small;
}

/** Soft edges still have the old background's colour in them. Take the colour from just inside the subject instead. */
function cleanEdges(image, alpha, width, height) {
  const [solid, s] = canvas(width, height);
  s.drawImage(alpha, 0, 0, width, height);
  const mask = s.getImageData(0, 0, width, height);
  for (let i = 3; i < mask.data.length; i += 4) {
    mask.data[i] = mask.data[i] > 244 ? 255 : 0;
  }
  s.putImageData(mask, 0, 0);
  s.globalCompositeOperation = 'source-in';
  s.drawImage(image, 0, 0, width, height);
  const [spread, p] = canvas(width, height);
  const reach = Math.max(2, Math.round(Math.max(width, height) / 260));
  for (const radius of [reach * 2, reach, reach / 2]) {
    p.filter = `blur(${radius}px)`;
    for (let n = 0; n < 6; n++) {
      p.drawImage(solid, 0, 0);
    }
  }
  p.filter = 'none';
  p.drawImage(solid, 0, 0);
  // Where nothing solid is near (hair, spokes), the picture's own colour stays.
  p.globalCompositeOperation = 'destination-over';
  p.drawImage(image, 0, 0, width, height);
  p.globalCompositeOperation = 'destination-in';
  p.drawImage(alpha, 0, 0, width, height);
  return spread;
}

/** The one colour a picture stands on, when its whole edge agrees about it. */
function backdrop(data, width, height) {
  const ring = Math.max(2, Math.round(Math.min(width, height) * 0.012));
  const step = Math.max(1, Math.round((width + height) / 900));
  const seen = [[], [], []];
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += y < ring || y >= height - ring ? step : Math.max(1, width - 1)) {
      for (let c = 0; c < 3; c++) {
        seen[c].push(data[(y * width + x) * 4 + c]);
      }
    }
  }
  const color = seen.map((values) => values.toSorted((a, b) => a - b)[values.length >> 1]);
  const like = seen[0].filter((_, i) => Math.hypot(seen[0][i] - color[0], seen[1][i] - color[1], seen[2][i] - color[2]) < 44).length;
  return like / seen[0].length > 0.8 ? color : null;
}

/**
 * Takes a subject off a flat, strong colour like the green Rout has things painted on: exact to the hair and without a
 * model. Null when the picture doesn't stand on one.
 */
function keyed(image, width, height) {
  const [made, g] = canvas(width, height);
  g.drawImage(image, 0, 0, width, height);
  const whole = g.getImageData(0, 0, width, height);
  const { data } = whole;
  const key = backdrop(data, width, height);
  if (!key) {
    return null;
  }
  const middle = (Math.max(...key) + Math.min(...key)) / 2;
  const strong = [0, 1, 2].filter((c) => key[c] > middle);
  const weak = [0, 1, 2].filter((c) => key[c] <= middle);
  const [s, t, u, v] = [strong[0], strong.at(-1), weak[0], weak.at(-1)];
  // How far the backdrop's own channels stand above the others: that's how much of it is in a pixel.
  const excess = (from, at) => Math.min(from[at + s], from[at + t]) - Math.max(from[at + u], from[at + v]);
  const full = excess(key, 0);
  if (full < 100) {
    return null;
  }
  const count = width * height;
  const share = new Float32Array(count);
  const far = new Uint8Array(count);
  const reach = Math.min(200, Math.max(3, Math.round(Math.max(width, height) / 320)));
  for (let i = 0; i < count; i++) {
    share[i] = excess(data, i * 4) / full;
    far[i] = share[i] > 0.6 ? 0 : 255;
  }
  // Steps to the nearest bit of backdrop. Only near it can a pixel be half of each.
  for (let i = 0; i < count; i++) {
    far[i] = Math.min(far[i], i % width ? far[i - 1] + 1 : 255, i >= width ? far[i - width] + 1 : 255);
  }
  for (let i = count - 1; i >= 0; i--) {
    far[i] = Math.min(far[i], i % width < width - 1 ? far[i + 1] + 1 : 255, i < count - width ? far[i + width] + 1 : 255);
  }
  for (let i = 0; i < count; i++) {
    const at = i * 4;
    const alpha = far[i] > reach ? 1 : 1 - Math.min(1, Math.max(0, (share[i] - 0.05) / 0.72));
    if (alpha < 0.02) {
      data.fill(0, at, at + 4);
      continue;
    }
    if (alpha < 1 && share[i] > 0) {
      // Take the backdrop's part out of the colour: as much as is really in it, whatever the edge was sharpened to.
      const own = Math.max(0.08, 1 - share[i]);
      for (let c = 0; c < 3; c++) {
        data[at + c] = (data[at + c] - (1 - own) * key[c]) / own;
      }
    }
    // The light it threw on the subject goes too. Deep inside, only green is sure to be that and not the thing's own colour.
    const near = far[i] <= reach * 3;
    const [high, low] = [Math.max(data[at + u], data[at + v]), Math.min(data[at + u], data[at + v])];
    // In dark hair and cloth a trace of it is all the colour there is, so there it's held to the middle of the others.
    const dark = near ? Math.min(1, Math.max(0, (150 - high) / 60)) : 0;
    const thrown = Math.min(data[at + s], data[at + t]) - (high - (dark * (high - low)) / 2 + (near ? 0 : full * 0.07));
    if (thrown > 0 && (near || (s === 1 && t === 1))) {
      data[at + s] -= thrown;
      if (t !== s) {
        data[at + t] -= thrown;
      }
    }
    data[at + 3] = Math.round(alpha * 255);
  }
  g.putImageData(whole, 0, 0);
  return made;
}

function boundsOf(made) {
  const scale = Math.min(1, 512 / Math.max(made.width, made.height));
  const [small, g] = canvas(made.width * scale, made.height * scale);
  g.drawImage(made, 0, 0, small.width, small.height);
  const { data } = g.getImageData(0, 0, small.width, small.height);
  let [left, top, right, bottom, area] = [small.width, small.height, 0, 0, 0];
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const alpha = data[(y * small.width + x) * 4 + 3];
      if (alpha > 12) {
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
        area += alpha / 255;
      }
    }
  }
  const pad = 2;
  return {
    share: area / (small.width * small.height),
    x: Math.max(0, Math.floor((left - pad) / scale)),
    y: Math.max(0, Math.floor((top - pad) / scale)),
    right: Math.min(made.width, Math.ceil((right + pad) / scale)),
    bottom: Math.min(made.height, Math.ceil((bottom + pad) / scale)),
  };
}

/** A sticker's edge: the silhouette, pushed out in every direction. */
function silhouette(g, made, x, y, border, color) {
  const [shape, s] = canvas(g.canvas.width, g.canvas.height);
  s.drawImage(made, x, y);
  s.globalCompositeOperation = 'source-in';
  s.fillStyle = color;
  s.fillRect(0, 0, shape.width, shape.height);
  for (let step = 0; step < 64; step++) {
    const angle = (step / 64) * Math.PI * 2;
    g.drawImage(shape, Math.cos(angle) * border, Math.sin(angle) * border);
    g.drawImage(shape, Math.cos(angle) * border * 0.55, Math.sin(angle) * border * 0.55);
  }
}

function edged(made, { color, width }) {
  const border = Math.round((width / 100) * Math.max(made.width, made.height));
  const [cut, g] = canvas(made.width + border * 2, made.height + border * 2);
  silhouette(g, made, border, border, border, color);
  g.drawImage(made, border, border);
  return cut;
}

/** Loose pieces join the thing they're nearest to, small ones first, until there are as many things as there should be. */
function gathered(parts, count) {
  const things = parts.map((part) => ({ ...part, ids: [part.id] }));
  while (things.length > Math.max(1, count)) {
    let best = { cost: Infinity };
    for (let a = 0; a < things.length; a++) {
      for (let b = a + 1; b < things.length; b++) {
        const [one, two] = [things[a], things[b]];
        const across = Math.max(0, Math.max(one.left, two.left) - Math.min(one.right, two.right));
        const down = Math.max(0, Math.max(one.top, two.top) - Math.min(one.bottom, two.bottom));
        const cost = Math.hypot(across, down) + 0.6 * Math.sqrt(Math.min(one.area, two.area));
        if (cost < best.cost) {
          best = { cost, a, b };
        }
      }
    }
    const [gone] = things.splice(best.b, 1);
    const kept = things[best.a];
    Object.assign(kept, {
      ids: [...kept.ids, ...gone.ids],
      area: kept.area + gone.area,
      left: Math.min(kept.left, gone.left),
      right: Math.max(kept.right, gone.right),
      top: Math.min(kept.top, gone.top),
      bottom: Math.max(kept.bottom, gone.bottom),
    });
  }
  return things;
}

/** Row by row, from left to right. */
function inReadingOrder(things) {
  const rows = [];
  for (const thing of things.toSorted((a, b) => a.top + a.bottom - b.top - b.bottom)) {
    const middle = (thing.top + thing.bottom) / 2;
    const row = rows.at(-1);
    if (row && middle < row.top + (row.bottom - row.top) * 0.75) {
      row.things.push(thing);
      row.top = Math.min(row.top, thing.top);
      row.bottom = Math.max(row.bottom, thing.bottom);
    } else {
      rows.push({ top: thing.top, bottom: thing.bottom, things: [thing] });
    }
  }
  return rows.flatMap((row) => row.things.sort((a, b) => a.left + a.right - b.left - b.right));
}

/** The things in a cut out picture, each by itself. Specks don't count, near neighbours belong together. */
function single(made, count = 0) {
  const scale = Math.min(1, 640 / Math.max(made.width, made.height));
  const [w, h] = [Math.round(made.width * scale), Math.round(made.height * scale)];
  const [, g] = canvas(w, h);
  // A little wider than it is: lines that float next to a figure stay with it.
  g.filter = 'blur(3px)';
  for (let n = 0; n < 3; n++) {
    g.drawImage(made, 0, 0, w, h);
  }
  const { data } = g.getImageData(0, 0, w, h);
  const label = new Int32Array(w * h);
  const parts = [];
  for (let start = 0; start < w * h; start++) {
    if (label[start] || data[start * 4 + 3] < 24) {
      continue;
    }
    const part = { id: parts.length + 1, area: 0, left: w, top: h, right: 0, bottom: 0 };
    const queue = [start];
    label[start] = part.id;
    while (queue.length) {
      const at = queue.pop();
      const [x, y] = [at % w, Math.floor(at / w)];
      part.area++;
      part.left = Math.min(part.left, x);
      part.right = Math.max(part.right, x + 1);
      part.top = Math.min(part.top, y);
      part.bottom = Math.max(part.bottom, y + 1);
      for (const next of [x ? at - 1 : -1, x < w - 1 ? at + 1 : -1, at - w, at + w]) {
        if (next >= 0 && next < w * h && !label[next] && data[next * 4 + 3] >= 24) {
          label[next] = part.id;
          queue.push(next);
        }
      }
    }
    parts.push(part);
  }
  const big = Math.max(...parts.map((part) => part.area), 1);
  const things = count ? gathered(parts.filter((part) => part.area > 40), count) : parts.filter((part) => part.area > big * 0.07).map((part) => ({ ...part, ids: [part.id] }));
  const taken = new Set(things.flatMap((thing) => thing.ids));
  return inReadingOrder(things).map((thing) => {
    const own = new Set(thing.ids);
    const [small, m] = canvas(w, h);
    const mask = new ImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      // A speck goes with the big thing whose box it's in.
      const inside = own.has(label[i]) || (label[i] && !taken.has(label[i]) && i % w >= thing.left && i % w < thing.right && Math.floor(i / w) >= thing.top && Math.floor(i / w) < thing.bottom);
      mask.data[i * 4 + 3] = inside ? 255 : 0;
    }
    m.putImageData(mask, 0, 0);
    const [x, y] = [Math.max(0, Math.floor(thing.left / scale)), Math.max(0, Math.floor(thing.top / scale))];
    const [width, height] = [Math.min(made.width - x, Math.ceil((thing.right - thing.left) / scale)), Math.min(made.height - y, Math.ceil((thing.bottom - thing.top) / scale))];
    const [cut, c] = canvas(width, height);
    c.drawImage(small, -x, -y, made.width, made.height);
    c.globalCompositeOperation = 'source-in';
    c.drawImage(made, -x, -y);
    return cut;
  });
}

async function cutout({ home, src, out, preview, trim = true, outline = null, empty = false, each = null, count = 0, model = true }) {
  const image = await picture(src);
  const limit = Math.min(1, 4096 / Math.max(image.width, image.height));
  const [width, height] = [Math.round(image.width * limit), Math.round(image.height * limit)];
  let made = keyed(image, width, height);
  if (!made && !model) {
    throw new Error("Cutouts isn't here yet. Ask the person to get it from the Tools panel in Motion (237 MB, once).");
  }
  made ??= cleanEdges(image, await matte(home, image), width, height);
  const bounds = boundsOf(made);
  if (bounds.share < 0.004 && !empty) {
    throw new Error('There is no clear subject in this picture.');
  }
  if (each) {
    const found = single(made, count).slice(0, 12);
    const list = [];
    for (const [i, cut] of found.entries()) {
      const path = each.replace('#', String(i + 1));
      await write(path, await (outline ? edged(cut, outline) : cut).convertToBlob({ type: 'image/webp', quality: 0.94 }));
      list.push({ path, width: cut.width, height: cut.height });
    }
    return { each: list };
  }
  const border = outline ? Math.round((outline.width / 100) * Math.max(bounds.right - bounds.x, bounds.bottom - bounds.y)) : 0;
  if (trim || border) {
    const box = trim ? bounds : { x: 0, y: 0, right: width, bottom: height };
    const [cut, g] = canvas(box.right - box.x + border * 2, box.bottom - box.y + border * 2);
    if (border) {
      silhouette(g, made, border - box.x, border - box.y, border, outline.color);
    }
    g.drawImage(made, border - box.x, border - box.y);
    made = cut;
  }
  await write(out, await made.convertToBlob({ type: 'image/webp', quality: 0.94 }));
  if (preview) {
    const scale = Math.min(1, 900 / Math.max(made.width, made.height));
    const [shown, g] = canvas(made.width * scale, made.height * scale);
    checker(g, shown.width, shown.height);
    g.drawImage(made, 0, 0, shown.width, shown.height);
    await write(preview, await shown.convertToBlob({ type: 'image/jpeg', quality: 0.86 }));
  }
  return { width: made.width, height: made.height, share: Math.round(bounds.share * 1000) / 1000 };
}

/** Where the subject of a picture is, as shares of its width and height. Null when there is none. */
async function where({ home, src }) {
  const image = await picture(src);
  const mask = await matte(home, image);
  const [small, g] = canvas(96, 96);
  g.drawImage(mask, 0, 0, 96, 96);
  const { data } = g.getImageData(0, 0, small.width, small.height);
  let [sum, x, y] = [0, 0, 0];
  for (let i = 0; i < 96 * 96; i++) {
    const alpha = data[i * 4 + 3] / 255;
    sum += alpha;
    x += alpha * (i % 96);
    y += alpha * Math.floor(i / 96);
  }
  return sum < 30 ? null : { x: (x / sum + 0.5) / 96, y: (y / sum + 0.5) / 96, share: sum / (96 * 96) };
}

function checker(g, width, height) {
  g.fillStyle = '#c8cbd2';
  g.fillRect(0, 0, width, height);
  g.fillStyle = '#a4a8b2';
  for (let y = 0; y < height; y += 16) {
    for (let x = (y / 16) % 2 ? 16 : 0; x < width; x += 32) {
      g.fillRect(x, y, 16, 16);
    }
  }
}

/** How far away everything in a photo is: white is near. For moving a camera through a still picture. */
async function depth({ home, src, out }) {
  const image = await picture(src);
  const [ort, model] = await session(home, 'depth');
  const side = 518;
  const type = model.inputMetadata[0].type;
  const made = await model.run({ [model.inputNames[0]]: new ort.Tensor(type, planes(image, side, MEAN, DEVIATION, type), [1, 3, side, side]) });
  const far = made[model.outputNames[0]];
  const values = Float32Array.from(await far.getData());
  const [width, height] = [far.dims.at(-1), far.dims.at(-2)];
  const sorted = values.toSorted();
  const [low, high] = [sorted[Math.floor(sorted.length * 0.01)], sorted[Math.floor(sorted.length * 0.99)]];
  const gray = new ImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const value = Math.round(255 * Math.min(1, Math.max(0, (values[i] - low) / (high - low || 1))));
    gray.data.set([value, value, value, 255], i * 4);
  }
  const [small, s] = canvas(width, height);
  s.putImageData(gray, 0, 0);
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const [full, g] = canvas(image.width * scale, image.height * scale);
  g.filter = 'blur(1.2px)';
  g.drawImage(small, 0, 0, full.width, full.height);
  await write(out, await full.convertToBlob({ type: 'image/webp', quality: 0.9 }));
  return { width: full.width, height: full.height };
}

/** A picture small, soft and as plain numbers: for telling what moved from what only shimmers. */
function softened(image, w, h, spread) {
  const [, g] = canvas(w, h);
  g.filter = `blur(${spread}px)`;
  g.drawImage(image, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

/** Everything that hangs together with a sure find, over the places that are only likely. */
function spreading(sure, likely, w, h) {
  const seen = new Uint8Array(w * h);
  const parts = [];
  for (let start = 0; start < w * h; start++) {
    if (!sure[start] || seen[start]) {
      continue;
    }
    const part = [start];
    seen[start] = 1;
    for (let i = 0; i < part.length; i++) {
      const [x, y] = [part[i] % w, Math.floor(part[i] / w)];
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1], [x - 1, y - 1], [x + 1, y + 1], [x - 1, y + 1], [x + 1, y - 1]]) {
        const next = ny * w + nx;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[next] && likely[next]) {
          seen[next] = 1;
          part.push(next);
        }
      }
    }
    parts.push(part);
  }
  return parts;
}

/**
 * Holds the set still. first is a painted shot, src the same shot painted again with the actor moved: out gets the second
 * one where something really moved, and the very same pixels as the first everywhere else, so nothing flickers when one
 * follows the other. Says how much of the picture that was.
 */
async function hold({ first, src, out }) {
  const [base, next] = await Promise.all([picture(first), picture(src)]);
  const scale = 480 / Math.max(base.width, base.height);
  const [w, h] = [Math.round(base.width * scale), Math.round(base.height * scale)];
  const [a, b] = [softened(base, w, h, 1.1), softened(next, w, h, 1.1)];
  const apart = (at, dx = 0, dy = 0) => {
    const [x, y] = [Math.min(w - 1, Math.max(0, (at % w) + dx)), Math.min(h - 1, Math.max(0, Math.floor(at / w) + dy))];
    const other = (y * w + x) * 4;
    return Math.max(Math.abs(a[at * 4] - b[other]), Math.abs(a[at * 4 + 1] - b[other + 1]), Math.abs(a[at * 4 + 2] - b[other + 2]));
  };
  const [sure, likely] = [new Uint8Array(w * h), new Uint8Array(w * h)];
  for (let i = 0; i < w * h; i++) {
    const change = apart(i);
    sure[i] = change > 24 ? 1 : 0;
    likely[i] = change > 8 ? 1 : 0;
  }
  // However small: a spark that went out has to go out. Only what is a mere shimmer has to be plain to see.
  const parts = spreading(sure, likely, w, h).filter((part) => part.length > w * h * 0.0004 || (part.length > 2 && part.some((at) => apart(at) > 36)));
  const largest = Math.max(1, ...parts.map((part) => part.length));
  // A thing that only slipped by a pixel or two between the paintings hasn't moved.
  const moved = parts.filter((part) => {
    if (part.length > largest * 0.3) {
      return true;
    }
    const some = part.filter((_, i) => i % Math.ceil(part.length / 300) === 0);
    const off = (dx, dy) => some.reduce((sum, at) => sum + apart(at, dx, dy), 0);
    const slipped = Math.min(...[-2, -1, 0, 1, 2].flatMap((dx) => [-2, -1, 0, 1, 2].map((dy) => (dx || dy ? off(dx, dy) : Infinity))));
    return slipped > off(0, 0) * 0.6;
  });
  const [mask, m] = canvas(w, h);
  const shape = m.createImageData(w, h);
  moved.flat().forEach((at) => shape.data.set([255, 255, 255, 255], at * 4));
  m.putImageData(shape, 0, 0);
  const share = moved.reduce((sum, part) => sum + part.length, 0) / (w * h);
  // Grown a little, holes closed, and soft at the edge.
  const [soft, s] = canvas(w, h);
  for (let i = 0; i < 24; i++) {
    const turn = (i / 24) * Math.PI * 2;
    s.drawImage(mask, Math.cos(turn) * 4, Math.sin(turn) * 4);
    s.drawImage(mask, Math.cos(turn) * 2, Math.sin(turn) * 2);
  }
  s.drawImage(mask, 0, 0);
  const [actor, g] = canvas(base.width, base.height);
  g.filter = `blur(${2 / scale}px)`;
  g.drawImage(soft, 0, 0, base.width, base.height);
  g.filter = 'none';
  g.globalCompositeOperation = 'source-in';
  g.drawImage(next, 0, 0, base.width, base.height);
  const [whole, all] = canvas(base.width, base.height);
  all.drawImage(base, 0, 0);
  all.drawImage(actor, 0, 0);
  await write(out, await whole.convertToBlob({ type: 'image/png' }));
  return { moved: Math.round(share * 1000) / 1000, width: base.width, height: base.height };
}

/** How well a shot in another light still lies on the first: the share of its edges that were there before. */
async function lies({ first, src, out }) {
  const [base, next] = await Promise.all([picture(first), picture(src)]);
  const [w, h] = [480, Math.round((480 * base.height) / base.width)];
  const edges = (image) => {
    const data = softened(image, w, h, 0.6);
    const light = Float32Array.from({ length: w * h }, (_, i) => Math.sqrt(0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]));
    return light.map((value, i) => (i % w === w - 1 || i >= w * (h - 1) ? 0 : Math.hypot(light[i + 1] - value, light[i + w] - value)));
  };
  const [a, b] = [edges(base), edges(next)];
  let [found, all] = [0, 0];
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const at = y * w + x;
      if (b[at] < 1.1) {
        continue;
      }
      all++;
      let near = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          near = Math.max(near, a[at + dy * w + dx]);
        }
      }
      found += near > 0.45 ? 1 : 0;
    }
  }
  const [whole, g] = canvas(base.width, base.height);
  g.drawImage(next, 0, 0, base.width, base.height);
  await write(out, await whole.convertToBlob({ type: 'image/png' }));
  return { same: all ? Math.round((found / all) * 100) / 100 : 1, width: base.width, height: base.height };
}

// ---- voice -----------------------------------------------------------------------------------------------------------
let reader = null;
let letters = null;
const voices = new Map();
const RATE = 24000;

async function voice(home, name) {
  const load = async (one) => {
    if (!voices.has(one)) {
      voices.set(one, new Float32Array(await (await read(`${home}/voice/${one}.bin`)).arrayBuffer()));
    }
    return voices.get(one);
  };
  // "am_fenrir+am_michael" is a voice between the two.
  const parts = await Promise.all(name.split('+').map(load));
  return parts.length === 1 ? parts[0] : parts[0].map((value, i) => parts.reduce((sum, part) => sum + part[i], 0) / parts.length || value);
}

/** Pieces the voice can say in one breath: sentences, and long ones at a comma. */
function breaths(text) {
  const found = [];
  for (const line of text.split(/\n+/).map((item) => item.trim()).filter(Boolean)) {
    for (const sentence of line.match(/[^.!?…]+(?:[.!?…]+["')\]]*|$)(?:\s+|$)/g) ?? [line]) {
      const words = sentence.trim();
      if (words.length <= 260) {
        found.push(words);
      } else {
        let part = '';
        for (const piece of words.split(/(?<=[,;:—])\s+/)) {
          if (part && part.length + piece.length > 240) {
            found.push(part);
            part = '';
          }
          part += (part ? ' ' : '') + piece;
        }
        found.push(part);
      }
    }
    found.push('\n');
  }
  found.pop();
  return found;
}

async function speak({ home, text, name = 'af_heart', speed = 1, out }) {
  const [ort, model] = await session(home, 'narrator', false);
  letters ??= await (await fetch('letters.json')).json();
  reader ??= makeReader(await (await read(`${home}/voice/us_gold.json`)).json(), await (await read(`${home}/voice/us_silver.json`)).json());
  const styles = await voice(home, name);
  const pieces = [];
  const unknown = new Set();
  const [lines, words] = [[], []];
  let length = Math.round(RATE * 0.06);
  for (const breath of breaths(text)) {
    if (breath === '\n') {
      length += Math.round(RATE * 0.32);
      continue;
    }
    const said = reader(breath);
    said.unknown.forEach((word) => unknown.add(word));
    // Which sounds of the line the voice knows, and where in the line each of them stands.
    const known = Array.from(said.sounds.matchAll(/./gsu)).flatMap(({ 0: sound, index }) => (letters[sound] === undefined ? [] : [{ id: letters[sound], index }])).slice(0, 500);
    const ids = known.map(({ id }) => id);
    if (!ids.length) {
      continue;
    }
    const style = styles.slice(Math.min(509, ids.length) * 256, Math.min(509, ids.length) * 256 + 256);
    const made = await model.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from([0, ...ids, 0], BigInt), [1, ids.length + 2]),
      style: new ort.Tensor('float32', style, [1, 256]),
      speed: new ort.Tensor('float32', Float32Array.of(speed), [1]),
    });
    const wave = made.waveform.data;
    // How long each sound lasts, in steps of a fortieth of a second. The first and the last are the quiet round the line.
    // The voice speaks whole steps, one at least, but tells what it had in mind before it rounded.
    const steps = Array.from(made.durations.data, (step) => Math.max(1, Math.round(Number(step))));
    const begins = steps.map((_, i) => steps.slice(0, i).reduce((sum, step) => sum + step, 0) / 40);
    // In fluent speech the first consonant of a word is heard in the gap before it already: back to where it starts.
    const level = (at) => Math.sqrt(wave.subarray(Math.round(at * RATE), Math.round(at * RATE) + 120).reduce((sum, value) => sum + value * value, 0) / 120);
    const quiet = 0.025 * Array.from({ length: Math.floor(wave.length / 1200) }, (_, i) => level(i / 20)).sort((a, b) => a - b).at(-3);
    const heardFrom = (i) => {
      const earliest = i < 2 ? Math.max(0, begins[i] - 0.1) : said.sounds[known[i - 2].index] === ' ' ? begins[i - 1] : begins[i];
      let at = begins[i];
      while (at - 0.005 >= earliest && level(at - 0.005) > quiet) {
        at -= 0.005;
      }
      return at;
    };
    let first = 0;
    let last = wave.length;
    while (first < last && Math.abs(wave[first]) < 0.006) {
      first++;
    }
    while (last > first && Math.abs(wave[last - 1]) < 0.004) {
      last--;
    }
    first = Math.max(0, first - 480);
    last = Math.min(wave.length, last + 1700);
    const take = wave.slice(first, last);
    for (let i = 0; i < 240; i++) {
      take[i] *= i / 240;
      take[take.length - 1 - i] *= i / 240;
    }
    lines.push({ text: breath, start: length / RATE, end: (length + take.length) / RATE });
    const moment = (time) => Math.round((length / RATE + Math.min(take.length / RATE, Math.max(0, time - first / RATE))) * 1000) / 1000;
    for (const { text: word, from, to } of said.words) {
      const inside = known.flatMap(({ index }, i) => (index >= from && index < to ? [i + 1] : []));
      if (inside.length) words.push({ text: word, start: moment(heardFrom(inside[0])), end: moment(begins[inside.at(-1) + 1] ?? begins.at(-1)) });
    }
    pieces.push([length, take]);
    length += take.length + Math.round(RATE * (/[.!?…]["')\]]*$/.test(breath) ? 0.2 : 0.09));
  }
  if (!pieces.length) {
    throw new Error('There is nothing to say.');
  }
  const [at, tail] = pieces.at(-1);
  const all = new Float32Array(at + tail.length + Math.round(RATE * 0.08));
  let power = 0;
  let count = 0;
  for (const [start, take] of pieces) {
    all.set(take, start);
    for (const value of take) {
      if (Math.abs(value) > 0.01) {
        power += value * value;
        count++;
      }
    }
  }
  // Even loudness from take to take, with the peaks rounded rather than cut.
  const gain = 0.13 / Math.sqrt(power / Math.max(1, count));
  const pcm = new Int16Array(all.length);
  for (let i = 0; i < all.length; i++) {
    const value = all[i] * gain;
    pcm[i] = Math.round(32767 * (Math.abs(value) > 0.7 ? Math.sign(value) * (0.7 + 0.25 * Math.tanh((Math.abs(value) - 0.7) / 0.25)) : value));
  }
  await write(out, new Blob([wavHeader(pcm.length, RATE), pcm]));
  return { seconds: all.length / RATE, unknown: [...unknown], lines, words };
}

function wavHeader(samples, rate) {
  const head = new DataView(new ArrayBuffer(44));
  const text = (at, word) => [...word].forEach((letter, i) => head.setUint8(at + i, letter.charCodeAt(0)));
  text(0, 'RIFF');
  head.setUint32(4, 36 + samples * 2, true);
  text(8, 'WAVEfmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, rate, true);
  head.setUint32(28, rate * 2, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  text(36, 'data');
  head.setUint32(40, samples * 2, true);
  return head.buffer;
}

// ---- things in three dimensions ---------------------------------------------------------------------------------------
/** An address whose folders are folders, so that a model finds the pictures beside it. */
const beside = (path) => `bench://file/${path.replaceAll('\\', '/').split('/').map(encodeURIComponent).join('/')}`;

/** What a script builds, or what the maker of shapes says about a topic. */
function shaped(home, ask) {
  const worker = new Worker('shape.mjs', { type: 'module' });
  return new Promise((done, fail) => {
    const late = setTimeout(() => fail(new Error('It is not done after 25 seconds. Make it simpler: fewer cuts, fewer segments.')), 25_000);
    worker.onmessage = ({ data }) => (clearTimeout(late), data.error ? fail(new Error(data.error)) : done(data));
    worker.onerror = (event) => (clearTimeout(late), fail(new Error(event.message || 'The shapes could not be made.')));
    worker.postMessage({ lib: beside(`${home}/shapes/edge.mjs`), wasm: beside(`${home}/shapes/sculta.wasm`), ...ask });
  }).finally(() => worker.terminate());
}
const about = ({ home, topic }) => shaped(home, { topic });

/** A thing in a studio that nobody has done anything to. */
const AT_REST = { parts: [], screens: [], apart: 0, hidden: false, paint: [], cut: null, burst: null, gone: 0, play: null, each: null, marks: [], way: null, field: null };

/** Builds a model when there's a script for it, walks round it with a camera, and says what it has for parts. */
async function model({ home, stage, code, src, out, pieces = 0, paint = null }) {
  const made = code ? await shaped(home, { code }) : null;
  if (made) {
    await write(src, new Blob([made.glb]));
  }
  const { open } = await import(beside(stage));
  const still = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1, glow: 1 };
  const spec = { kind: 'model', src: beside(src), words: '', font: '', size: 1, round: 0, thick: 0, gloss: 0.4, deep: 0, bevel: 0, stuff: '', color: '', axis: '', set: [0, 0, 0], flat: false, pieces, paints: [paint ?? { name: 'own', color: '', colors: [], lines: '', thick: 2, axis: 'y' }] };
  const light = { key: 1, rim: 1, fill: 1, wall: 0, warm: 0, turn: 0, exposure: 1, contrast: 1.06, bloom: 0, grain: 0, edge: 0, fog: 0, skyTurn: 0, skyShown: 0 };
  let camera = {};
  const studio = await open({ things: [spec], pictures: [], look: 'soft', floor: 'matte', back: '#e4e7ec', at: () => ({ camera, light: { ...light, turn: camera.turn }, things: [{ ...AT_REST, pose: still }], dust: [] }) });
  const { size, middle } = studio.box(0, []);
  const names = studio.parts[0];
  const [width, gap] = [1500, 8];
  const [w, h] = [Math.floor((width - gap * 3) / 2), 420];
  const [sheet, g] = canvas(width, (h + 24 + gap) * 2 + gap);
  g.fillStyle = '#15171c';
  g.fillRect(0, 0, sheet.width, sheet.height);
  const page = document.createElement('canvas');
  [['from the front right, with its parts', 32, 20], ['from the front', 0, 5], ['from its left', -90, 5], ['from behind', 205, 28]].forEach(([label, turn, tilt], i) => {
    const [round, high] = [(turn * Math.PI) / 180, (tilt * Math.PI) / 180];
    const wide = Math.abs(Math.cos(round)) * size[0] + Math.abs(Math.sin(round)) * size[2];
    const tall = size[1] * Math.cos(high) + Math.max(size[0], size[2]) * Math.sin(high);
    // The first one has names on both sides.
    const far = Math.max((wide * 50 * h) / 24 / w / (i ? 0.72 : 0.46), (tall * 50) / 24 / 0.72) + Math.max(size[0], size[2]) / 2;
    camera = { x: middle[0] + far * Math.sin(round) * Math.cos(high), y: middle[1] + far * Math.sin(high), z: middle[2] + far * Math.cos(round) * Math.cos(high), tx: middle[0], ty: middle[1], tz: middle[2], lens: 50, roll: 0, focus: 0, blur: 0, turn };
    studio.draw(page, 0, w, h, 24, 0);
    const [x, y] = [gap + (i % 2) * (w + gap), gap + Math.floor(i / 2) * (h + 24 + gap)];
    g.drawImage(page, x, y);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = FACE;
    g.fillStyle = '#e8eaf0';
    g.fillText(label, x + 3, y + h + 13);
    if (i === 0) {
      const spots = names.slice(0, 26).map((name) => ({ name, ...studio.where(0, w / h, 0, [name], [0, 0, 0]) }));
      for (const left of [true, false]) {
        const column = spots.filter((spot) => spot.x < 0.5 === left).sort((a, b) => a.y - b.y);
        const step = Math.min(30, (h - 24) / Math.max(1, column.length));
        let low = 0;
        column.forEach((spot, n) => {
          const [px, py] = [spot.x * w, spot.y * h];
          const line = Math.max(low, Math.min(h - 14 - (column.length - 1 - n) * step, Math.max(14, py)));
          low = line + step;
          const at = left ? 12 : w - 12;
          g.font = '600 14px "Segoe UI", sans-serif';
          const reach = g.measureText(spot.name).width + 6;
          g.strokeStyle = 'rgba(214, 38, 92, .75)';
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(x + (left ? at + reach : at - reach), y + line);
          g.lineTo(x + px, y + py);
          g.stroke();
          g.fillStyle = '#d6265c';
          g.beginPath();
          g.arc(x + px, y + py, 3, 0, 7);
          g.fill();
          g.fillStyle = '#14161a';
          g.textAlign = left ? 'left' : 'right';
          g.fillText(spot.name, x + at, y + line);
        });
      }
    }
  });
  await write(out, await sheet.convertToBlob({ type: 'image/jpeg', quality: 0.88 }));
  const round = (values) => values.map((value) => Math.round(value * 100) / 100);
  return { size: round(size), parts: names.map((name) => ({ name, size: round(studio.box(0, [name]).size), middle: round(studio.box(0, [name]).middle) })), notes: made?.notes ?? '', tris: made?.parts.reduce((sum, { tris }) => sum + tris, 0) ?? 0, clips: studio.clips[0].map(({ name, seconds }) => ({ name, seconds: Math.round(seconds * 10) / 10 })), left: studio.left[0] };
}

/** A picture of a model with nothing behind it, seen from one side and painted in one way: a drawing of anything there is. */
async function portrait({ stage, src, out, turn = 30, tilt = 12, paint = null, size = 1600, lens = 70, wobble = 0, without = [] }) {
  const { open } = await import(beside(stage));
  const still = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1, glow: 1 };
  const spec = { kind: 'model', src: beside(src), words: '', font: '', size: 1, round: 0, thick: 0, gloss: 0.4, deep: 0, bevel: 0, stuff: '', color: '', axis: '', set: [0, 0, 0], flat: false, without, paints: [paint ?? { name: 'own', color: '', colors: [], lines: '', thick: 2, axis: 'y' }] };
  const light = { key: 1, rim: 1, fill: 1, wall: 0, warm: 0, turn: 0, exposure: 1, contrast: 1.06, bloom: 0, grain: 0, edge: 0, fog: 0, skyTurn: 0, skyShown: 0 };
  const [round, high] = [(turn * Math.PI) / 180, (tilt * Math.PI) / 180];
  let camera = {};
  const studio = await open({ things: [spec], pictures: [], look: 'soft', floor: 'none', back: null, wobble, at: () => ({ camera, light: { ...light, turn }, things: [{ ...AT_REST, pose: still }], dust: [] }) });
  const { size: [wide, tall, deep], middle } = studio.box(0, []);
  // So far off that it fits whichever way it is turned.
  const far = (Math.hypot(wide, tall, deep) * lens) / 24 / 0.94 + Math.hypot(wide, deep) / 2;
  camera = { x: middle[0] + far * Math.sin(round) * Math.cos(high), y: middle[1] + far * Math.sin(high), z: middle[2] + far * Math.cos(round) * Math.cos(high), tx: middle[0], ty: middle[1], tz: middle[2], lens, roll: 0, focus: 0, blur: 0 };
  const page = document.createElement('canvas');
  studio.draw(page, 0, size, size, 48, 0);
  const [made, g] = canvas(size, size);
  g.drawImage(page, 0, 0);
  const { data } = g.getImageData(0, 0, size, size);
  let [left, top, right, low] = [size, size, 0, 0];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[(y * size + x) * 4 + 3] > 8) [left, top, right, low] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(low, y)];
    }
  }
  if (right <= left) throw new Error('There is nothing to be seen of it from there.');
  const edge = 6;
  const [w, h] = [Math.min(size, right - left + 1 + edge * 2), Math.min(size, low - top + 1 + edge * 2)];
  const [cut, pen] = canvas(w, h);
  pen.drawImage(made, edge - left, edge - top);
  await write(out, await cut.convertToBlob({ type: 'image/png' }));
  return { width: w, height: h };
}

// ---- sheets ----------------------------------------------------------------------------------------------------------
const FACE = '600 15px "Segoe UI", sans-serif';

/** Where people look, in the order they do it: rings with numbers, the larger the longer. */
function looked(g, spots, left, top, width, height) {
  const at = ({ x, y }) => [left + (x / 100) * width, top + (y / 100) * height];
  const size = ({ share }) => Math.max(width * 0.022, width * 0.085 * Math.sqrt(share));
  const pen = (thick, color, dash = []) => Object.assign(g, { lineWidth: thick, strokeStyle: color }).setLineDash(dash);
  spots.slice(1).forEach((spot, i) => {
    for (const [thick, color] of [[4, 'rgba(0,0,0,.55)'], [2, '#ffe14a']]) {
      pen(thick, color, [7, 6]);
      g.beginPath();
      g.moveTo(...at(spots[i]));
      g.lineTo(...at(spot));
      g.stroke();
    }
  });
  spots.forEach((spot, i) => {
    const [x, y] = at(spot);
    g.beginPath();
    g.arc(x, y, size(spot), 0, Math.PI * 2);
    g.fillStyle = 'rgba(255, 225, 74, .2)';
    g.fill();
    for (const [thick, color] of [[5, 'rgba(0,0,0,.6)'], [2.5, '#ffe14a']]) {
      pen(thick, color);
      g.stroke();
    }
    g.font = '700 15px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.lineWidth = 4;
    g.strokeStyle = '#000';
    g.strokeText(String(i + 1), x, y + 1);
    g.fillStyle = '#fff';
    g.fillText(String(i + 1), x, y + 1);
    g.textAlign = 'left';
  });
}

/** Pictures side by side in one small file, without words: what a technique does, kept for the next time. */
async function row({ files, width = 320, height = 180, out }) {
  const [made, g] = canvas(width * files.length, height);
  g.imageSmoothingQuality = 'high';
  await Promise.all(files.map(async (file, i) => g.drawImage(await picture(file), i * width, 0, width, height)));
  await write(out, await made.convertToBlob({ type: 'image/webp', quality: 0.7 }));
}

/** Pictures side by side with a line of words under each. */
async function sheet({ cells, columns, width = 1500, ratio = 16 / 9, out, title, contain = false }) {
  const across = Math.min(cells.length, columns ?? Math.min(4, Math.ceil(Math.sqrt(cells.length * 1.2))));
  const gap = 8;
  const w = Math.floor((width - gap * (across + 1)) / across);
  const h = Math.round(w / ratio);
  const words = 24;
  const top = title ? 34 : gap;
  const rows = Math.ceil(cells.length / across);
  const [made, g] = canvas(width, top + rows * (h + words + gap));
  g.fillStyle = '#15171c';
  g.fillRect(0, 0, made.width, made.height);
  g.textBaseline = 'middle';
  if (title) {
    g.font = '700 17px "Segoe UI", sans-serif';
    g.fillStyle = '#fff';
    g.fillText(title, gap + 2, 18, width - gap * 2);
  }
  g.font = FACE;
  await Promise.all(
    cells.map(async (cell, index) => {
      const x = gap + (index % across) * (w + gap);
      const y = top + Math.floor(index / across) * (h + words + gap);
      const image = await picture(cell.src).catch(() => null);
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      g.fillStyle = '#24272e';
      g.fillRect(x, y, w, h);
      if (cell.checker) {
        g.translate(x, y);
        checker(g, w, h);
        g.translate(-x, -y);
      }
      if (image && cell.part) {
        // One of several pictures in a file: left, top, width and height in percent of it.
        const [px, py, pw, ph] = cell.part.map((value, i) => (value / 100) * (i % 2 ? image.height : image.width));
        g.drawImage(image, px, py, pw, ph, x, y, w, h);
      } else if (image) {
        const scale = (contain || cell.checker ? Math.min : Math.max)(w / image.width, h / image.height);
        const [left, high] = [x + (w - image.width * scale) / 2, y + (h - image.height * scale) / 2];
        g.drawImage(image, left, high, image.width * scale, image.height * scale);
        for (const box of cell.boxes ?? (cell.box ? [cell.box] : [])) {
          // Left, top, width and height in percent of the picture.
          const [bx, by, bw, bh] = box.map((value, i) => ((value / 100) * (i % 2 ? image.height : image.width)) * scale);
          for (const [size, color] of [[5, '#000'], [2.5, '#ff2f6d']]) {
            g.lineWidth = size;
            g.strokeStyle = color;
            g.strokeRect(left + bx, high + by, bw, bh);
          }
        }
        if (cell.eyes) looked(g, cell.eyes, left, high, image.width * scale, image.height * scale);
      }
      g.restore();
      g.fillStyle = cell.tone ?? '#e8eaf0';
      g.font = FACE;
      g.fillText(cell.label ?? '', x + 3, y + h + words / 2 + 1, w - 6);
    }),
  );
  await write(out, await made.convertToBlob({ type: 'image/jpeg', quality: 0.86 }));
  return { width: made.width, height: made.height };
}

/** A stretch of time to look at: frames on top, the sound under them, the words where they are said, cuts and beats as lines. */
async function strip({ frames, from, to, peaks = [], perSecond = 50, words = [], cuts = [], beats = [], out, width = 1600 }) {
  const count = frames.length;
  const w = width / Math.max(1, count);
  const h = count ? Math.round((w * 9) / 16) : 0;
  const [top, wave, text] = [22, peaks.length ? 96 : 0, words.length ? 46 : 0];
  const [made, g] = canvas(width, top + h + wave + text + 6);
  const x = (time) => ((time - from) / (to - from)) * width;
  g.fillStyle = '#15171c';
  g.fillRect(0, 0, made.width, made.height);
  g.textBaseline = 'middle';
  g.font = '600 12px "Segoe UI", sans-serif';
  const images = await Promise.all(frames.map((frame) => picture(frame.src).catch(() => null)));
  images.forEach((image, i) => {
    if (image) {
      const scale = Math.max(w / image.width, h / image.height);
      g.drawImage(image, (image.width - w / scale) / 2, (image.height - h / scale) / 2, w / scale, h / scale, i * w, top, w - 1, h);
    }
    g.fillStyle = '#cfd3dc';
    g.fillText(`${frames[i].time.toFixed(2)}s`, i * w + 4, top / 2 + 1);
  });
  const middle = top + h + wave / 2 + 2;
  if (wave) {
    g.fillStyle = '#1d2027';
    g.fillRect(0, top + h, width, wave);
    g.fillStyle = '#58c7a5';
    for (let px = 0; px < width; px += 2) {
      const a = Math.floor((from + (px / width) * (to - from)) * perSecond);
      const b = Math.max(a + 1, Math.floor((from + ((px + 2) / width) * (to - from)) * perSecond));
      const loud = Math.max(0, ...peaks.slice(Math.max(0, a), b));
      const tall = Math.max(1, (loud / 255) * (wave / 2 - 6));
      g.fillRect(px, middle - tall, 1.4, tall * 2);
    }
  }
  const line = (time, color, thick, start, end) => {
    if (time >= from && time <= to) {
      g.fillStyle = color;
      g.fillRect(x(time) - thick / 2, start, thick, end - start);
    }
  };
  beats.forEach((time) => line(time, '#8f7cff', 1.5, top + h, top + h + 9));
  cuts.forEach((time) => line(time, '#ffd83d', 2, top, top + h + wave));
  words.forEach((word, i) => {
    if (word.end < from || word.start > to) {
      return;
    }
    const y = top + h + wave + 12 + (i % 2) * 20;
    line(word.start, '#5a6070', 1, top + h, y);
    g.fillStyle = '#fff';
    g.fillText(word.text, x(word.start) + 2, y);
  });
  await write(out, await made.convertToBlob({ type: 'image/jpeg', quality: 0.86 }));
  return { width: made.width, height: made.height };
}

/** A still with the part someone means outlined. */
async function mark({ src, box, label, out, width = 1280 }) {
  const image = await picture(src);
  const scale = width / image.width;
  const [made, g] = canvas(width, image.height * scale);
  g.drawImage(image, 0, 0, made.width, made.height);
  const [x, y, w, h] = [box.x * scale, box.y * scale, box.width * scale, box.height * scale];
  g.lineWidth = 4;
  g.strokeStyle = '#000';
  g.strokeRect(x - 5, y - 5, w + 10, h + 10);
  g.lineWidth = 2.5;
  g.strokeStyle = '#ff2f6d';
  g.strokeRect(x - 5, y - 5, w + 10, h + 10);
  if (label) {
    g.font = '700 16px "Segoe UI", sans-serif';
    const wide = g.measureText(label).width + 14;
    const top = y > 34 ? y - 31 : y + h + 7;
    g.fillStyle = '#ff2f6d';
    g.fillRect(x - 6, top, wide, 24);
    g.fillStyle = '#fff';
    g.textBaseline = 'middle';
    g.fillText(label, x + 1, top + 12);
  }
  await write(out, await made.convertToBlob({ type: 'image/jpeg', quality: 0.88 }));
  return { width: made.width, height: made.height };
}

/** The colours a picture is made of, biggest first. */
async function palette({ srcs, count = 6 }) {
  const bins = new Map();
  for (const src of srcs) {
    const image = await picture(src);
    const [, g] = canvas(64, 36);
    g.drawImage(image, 0, 0, 64, 36);
    const { data } = g.getImageData(0, 0, 64, 36);
    for (let i = 0; i < data.length; i += 4) {
      const key = ((data[i] >> 5) << 10) | ((data[i + 1] >> 5) << 5) | (data[i + 2] >> 5);
      const bin = bins.get(key) ?? [0, 0, 0, 0];
      bin[0]++;
      bin[1] += data[i];
      bin[2] += data[i + 1];
      bin[3] += data[i + 2];
      bins.set(key, bin);
    }
  }
  const total = [...bins.values()].reduce((sum, bin) => sum + bin[0], 0);
  const chosen = [];
  for (const [n, r, gr, b] of [...bins.values()].sort((one, two) => two[0] - one[0])) {
    const color = [r / n, gr / n, b / n];
    const near = chosen.find((item) => Math.hypot(...item.color.map((value, i) => value - color[i])) < 60);
    if (near) {
      near.n += n;
    } else if (chosen.length < count) {
      chosen.push({ color, n });
    }
  }
  return chosen
    .sort((one, two) => two.n - one.n)
    .map(({ color, n }) => ({ hex: `#${color.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`, share: Math.round((n / total) * 100) / 100 }));
}

async function card() {
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  return adapter ? `${adapter.info.vendor} ${adapter.info.architecture}`.trim() : null;
}

const { flow } = makeFlow({ ortReady, file, picture, write, canvas });

const eyes = makeEyes({ session, picture, canvas });
const sense = makeSense({ session, read, picture, canvas });

const jobs = { cutout, where, depth, hold, lies, speak, model, portrait, about, sheet, row, strip, mark, palette, card, flow, eyes, sense };

// The graphics card does one thing at a time: two models that think at once wait for each other forever. Drawing sheets
// doesn't wait for it.
const heavy = new Set(['cutout', 'where', 'depth', 'speak', 'model', 'flow', 'eyes', 'sense']);
let last = Promise.resolve();

window.bench = async (name, args) => {
  try {
    if (!heavy.has(name)) {
      return { result: await jobs[name](args) };
    }
    const next = last.then(() => jobs[name](args));
    last = next.catch(() => undefined);
    return { result: await next };
  } catch (error) {
    return { error: String(error?.message ?? error).slice(0, 600) };
  }
};
