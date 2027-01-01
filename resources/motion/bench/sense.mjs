// Knows what is in a picture: how well each of a few descriptions fits it. That is how the best of a hundred finds gets to
// the top, and how the moment with the dog is found in an hour of film. SigLIP learned it from pictures and their captions.

const SIDE = 224;
const LONGEST = 64;
/** Learned with the model: what makes of a likeness how sure it is. */
const [SCALE, SHIFT] = [117.33, -12.932];
const [END, UNKNOWN] = [1, 2];

/** Words as the numbers the model knows them by: of all ways to cut a line into known pieces, the likeliest. */
function makeSpeller(vocabulary) {
  const known = new Map(vocabulary.map(([piece, score], id) => [piece, { id, score }]));
  const longest = vocabulary.reduce((most, [piece]) => Math.max(most, piece.length), 0);
  return (text) => {
    const line = `▁${text.normalize('NFKC').toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').join('▁')}`;
    const best = [{ score: 0, from: 0, id: 0 }];
    for (let end = 1; end <= line.length; end++) {
      best[end] = { score: best[end - 1].score - 30, from: end - 1, id: UNKNOWN };
      for (let from = Math.max(0, end - longest); from < end; from++) {
        const piece = known.get(line.slice(from, end));
        if (piece && best[from].score + piece.score > best[end].score) {
          best[end] = { score: best[from].score + piece.score, from, id: piece.id };
        }
      }
    }
    const ids = [];
    for (let at = line.length; at > 0; at = best[at].from) ids.unshift(best[at].id);
    return [...ids.slice(0, LONGEST - 1), ...Array(LONGEST).fill(END)].slice(0, LONGEST);
  };
}

export function makeSense({ session, read, picture, canvas }) {
  let speller = null;
  const length = (values) => Math.hypot(...values) || 1;
  const even = (values) => {
    const size = length(values);
    return Float32Array.from(values, (value) => Number(value) / size);
  };

  async function reads(home, texts) {
    speller ??= read(`${home}/sense/words.json`).then(async (answer) => makeSpeller((await answer.json()).model.vocab));
    const spell = await speller;
    const [ort, model] = await session(home, 'sense-reads');
    const made = [];
    for (const text of texts) {
      const ids = BigInt64Array.from(spell(text), BigInt);
      const out = (await model.run({ [model.inputNames[0]]: new ort.Tensor('int64', ids, [1, LONGEST]) })).pooler_output;
      made.push(even(await out.getData()));
      out.dispose?.();
    }
    return made;
  }

  async function sees(home, path) {
    const image = await picture(path);
    const [, g] = canvas(SIDE, SIDE);
    // See-through pictures stand on light grey, like in a catalogue.
    g.fillStyle = '#dcdcdc';
    g.fillRect(0, 0, SIDE, SIDE);
    g.drawImage(image, 0, 0, SIDE, SIDE);
    const { data } = g.getImageData(0, 0, SIDE, SIDE);
    const [ort, model] = await session(home, 'sense-sees');
    const type = model.inputMetadata[0].type;
    const count = SIDE * SIDE;
    const values = type === 'float16' ? new Float16Array(3 * count) : new Float32Array(3 * count);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < 3; c++) values[c * count + i] = data[i * 4 + c] / 127.5 - 1;
    }
    const out = (await model.run({ [model.inputNames[0]]: new ort.Tensor(type, values, [1, 3, SIDE, SIDE]) })).pooler_output;
    const made = even(await out.getData());
    out.dispose?.();
    return made;
  }

  const alike = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);

  /** The colours of a picture: how light, and which way they lean, in its dark, middle and light parts. OKLab. */
  async function colours(path) {
    const image = await picture(path);
    const side = 24;
    const [, g] = canvas(side, side);
    g.fillStyle = '#dcdcdc';
    g.fillRect(0, 0, side, side);
    g.drawImage(image, 0, 0, side, side);
    const { data } = g.getImageData(0, 0, side, side);
    const dots = Array.from({ length: side * side }, (_, i) => {
      const [red, green, blue] = [0, 1, 2].map((c) => (data[i * 4 + c] / 255) ** 2.2);
      const [l, m, s] = [0.4122 * red + 0.5363 * green + 0.0514 * blue, 0.2119 * red + 0.6807 * green + 0.1074 * blue, 0.0883 * red + 0.2817 * green + 0.63 * blue].map(Math.cbrt);
      return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
    }).sort((a, b) => a[0] - b[0]);
    return [0, 1, 2, 3].flatMap((part) => {
      const some = dots.slice((part * dots.length) / 4, ((part + 1) * dots.length) / 4);
      return [0, 1, 2].map((c) => some.reduce((sum, dot) => sum + dot[c] * (c ? 2 : 1), 0) / some.length);
    });
  }

  /**
   * For every file: how sure it is of each text, 0 to 1, how near they are before that, and which earlier file is the same
   * picture. like: a picture they should go with. Then also how much each looks like it, by what it shows and by its colours.
   */
  return async ({ home, files, texts, like }) => {
    const meanings = await reads(home, texts);
    const wanted = like ? [await sees(home, like), await colours(like)] : null;
    const seen = [];
    const list = [];
    for (const path of files) {
      const one = await sees(home, path).catch(() => null);
      if (!one) {
        list.push(null);
        seen.push(null);
        continue;
      }
      const near = meanings.map((meaning) => alike(one, meaning));
      const twin = seen.findIndex((other) => other && alike(one, other) > 0.965);
      const match = wanted && (await colours(path).then((own) => {
        const apart = Math.hypot(...own.map((value, i) => value - wanted[1][i])) / Math.sqrt(own.length);
        return 0.35 * Math.min(1, Math.max(0, (alike(one, wanted[0]) - 0.5) / 0.4)) + 0.65 * Math.exp(-((apart / 0.11) ** 2));
      }));
      list.push({ sure: near.map((value) => 1 / (1 + Math.exp(-(value * SCALE + SHIFT)))), near, ...(twin < 0 ? {} : { twin }), ...(wanted ? { like: match } : {}) });
      seen.push(one);
    }
    return list;
  };
}
