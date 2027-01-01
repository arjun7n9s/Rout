// Where people look in the first second of a picture. A small model learned it from sixty-two people whose eyes were
// followed over websites, posters and apps (UEyes), on top of what others had learned from photographs (MSI-Net).

const [WIDE, HIGH] = [320, 240];
/** It answers a little too far up and to the left, by the same amount everywhere. Measured with words and dots at known places. */
const OFF = [0.012, 0.045];
/** Two spots closer than this are one look, as a share of the picture's width. */
const NEAR = 0.11;

export function makeEyes({ session, picture, canvas }) {
  async function seen(home, path) {
    const image = await picture(path);
    const scale = Math.min(WIDE / image.width, HIGH / image.height);
    const [width, height] = [Math.round(image.width * scale), Math.round(image.height * scale)];
    const [left, top] = [Math.floor((WIDE - width) / 2), Math.floor((HIGH - height) / 2)];
    const [, g] = canvas(WIDE, HIGH);
    g.fillStyle = '#000';
    g.fillRect(0, 0, WIDE, HIGH);
    g.drawImage(image, left, top, width, height);
    const { data } = g.getImageData(0, 0, WIDE, HIGH);
    const [ort, model] = await session(home, 'eyes');
    const type = model.inputMetadata[0].type;
    const count = WIDE * HIGH;
    const values = type === 'float16' ? new Float16Array(3 * count) : new Float32Array(3 * count);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < 3; c++) values[c * count + i] = data[i * 4 + c];
    }
    const made = (await model.run({ [model.inputNames[0]]: new ort.Tensor(type, values, [1, 3, HIGH, WIDE]) }))[model.outputNames[0]];
    const all = await made.getData();
    made.dispose?.();
    // Only the picture, moved to where it belongs.
    const map = new Float32Array(width * height);
    const [dx, dy] = [Math.round(OFF[0] * width), Math.round(OFF[1] * height)];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const [fromX, fromY] = [Math.max(0, x - dx), Math.max(0, y - dy)];
        map[y * width + x] = Math.max(0, Number(all[(top + fromY) * WIDE + left + fromX]) - 0.02);
      }
    }
    return { map, width, height };
  }

  /** The spots eyes go to, the strongest first: where (in percent) and with how much of all the looking. */
  function spots({ map, width, height }) {
    const rest = map.slice();
    const total = map.reduce((sum, value) => sum + value, 0) || 1;
    const reach = NEAR * width;
    const found = [];
    for (let n = 0; n < 5; n++) {
      let best = 0;
      for (let i = 1; i < rest.length; i++) if (rest[i] > rest[best]) best = i;
      const power = rest[best];
      if (power < 0.16) break;
      const [cx, cy] = [best % width, Math.floor(best / width)];
      let [sum, sx, sy] = [0, 0, 0];
      for (let y = Math.max(0, Math.floor(cy - reach)); y < Math.min(height, cy + reach); y++) {
        for (let x = Math.max(0, Math.floor(cx - reach)); x < Math.min(width, cx + reach); x++) {
          if (Math.hypot(x - cx, y - cy) > reach) continue;
          const value = rest[y * width + x];
          sum += value;
          sx += value * x;
          sy += value * y;
          rest[y * width + x] = 0;
        }
      }
      if (sum / total < 0.05) continue;
      found.push({ x: Math.round((sx / sum / width) * 1000) / 10, y: Math.round((sy / sum / height) * 1000) / 10, share: Math.round((sum / total) * 100) / 100, power: Math.round(power * 100) / 100 });
    }
    return found.sort((a, b) => b.share - a.share);
  }

  /** The map itself, small enough to send along: 32 across, 0 to 255. */
  function small({ map, width, height }) {
    const across = 32;
    const down = Math.max(1, Math.round((across * height) / width));
    const cells = new Float32Array(across * down);
    const hits = new Float32Array(across * down);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = Math.min(down - 1, Math.floor((y * down) / height)) * across + Math.min(across - 1, Math.floor((x * across) / width));
        cells[i] += map[y * width + x];
        hits[i]++;
      }
    }
    const most = Math.max(1e-6, ...cells.map((value, i) => value / Math.max(1, hits[i])));
    return { across, down, cells: Array.from(cells, (value, i) => Math.round((255 * value) / Math.max(1, hits[i]) / most)) };
  }

  return async ({ home, files }) => {
    const list = [];
    for (const path of files) {
      const one = await seen(home, path);
      list.push({ spots: spots(one), map: small(one) });
    }
    return list;
  };
}
