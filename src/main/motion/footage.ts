// Getting footage ready before it goes on the timeline: speed that changes along the way, holds, steadier hands, a look,
// another shape that follows the subject, a clean voice, and people lifted out of moving pictures.
import { mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { gradeOf, LOOKS, type Righted } from '../../shared/shot';
import { onBench } from './bench';
import { FROM_JPEG, toJpeg } from './colour';
import { probe, type Film, stamp } from './films';
import { bytes, ffmpeg, locate, run } from './programs';
import { moments, retimed, shownAt, toDraw } from './retime';
import { Plain } from './sift';
import { getStone, hasStone } from './stones';

export interface Treatment {
  /** Seconds of the source. */
  from?: number;
  to?: number;
  /** One speed, or [second of the source, speed] points with a glide between them. */
  speed?: number | Array<[number, number]>;
  reverse?: boolean;
  mirror?: boolean;
  /** Stand still on this moment for so long. */
  hold?: { at: number; seconds: number };
  steady?: boolean;
  /** Set its darkest and lightest points and take out a colour cast, before any look. Or with what its scopes show, when that is known. */
  balance?: boolean | Levels;
  /** A picture or a video it should look like: the same blacks, whites, middle and amount of colour. */
  match?: string;
  look?: string;
  shape?: string;
  /** So many times closer, on the subject or on a point given as shares of the width and height. */
  closer?: number;
  on?: [number, number];
  /** Leave the sound out (none), clean up a voice (voice), or keep nothing else (only). */
  sound?: string;
  /** One of many for a first cut: written by the graphics card where it can, and not looked at twice. */
  quick?: boolean;
}

/** What a colourist would do first. Written for ffmpeg. */
export const GRADES: Record<string, { about: string; filter: string }> = {
  warm: { about: 'late sun', filter: 'colorbalance=rs=.03:bs=-.05:rm=.04:gm=.01:bm=-.04:rh=.05:gh=.02:bh=-.07,eq=contrast=1.06:saturation=1.08' },
  cinema: { about: 'teal shadows, warm skin', filter: "curves=r='0/0 .28/.2 .7/.75 1/1':g='0/.01 .3/.3 1/.99':b='0/.07 .3/.35 .72/.64 1/.92',eq=contrast=1.05:saturation=1.05" },
  night: { about: 'day turned to night', filter: "curves=all='0/0 .5/.3 1/.82',colorbalance=rs=-.06:bs=.12:rm=-.07:bm=.1:rh=-.04:bh=.06,eq=saturation=.72" },
  noir: { about: 'hard black and white', filter: "hue=s=0,curves=all='0/0 .22/.12 .7/.82 1/1'" },
  faded: { about: 'an old print', filter: "curves=all='0/.1 .5/.51 1/.93',eq=saturation=.72,colorbalance=rs=.04:bs=.03:rh=.04:bh=-.05" },
  archive: { about: 'newsreel: brown, grain, dark corners', filter: "hue=s=0,curves=all='0/.05 .5/.54 1/.96',colorchannelmixer=rr=1.05:gg=.95:bb=.77,vignette=PI/5,format=yuv420p,noise=alls=13:allf=t" },
  vhs: { about: 'a worn tape', filter: 'eq=saturation=1.4:contrast=.95:brightness=.02,chromashift=cbh=7:crh=-7,gblur=sigma=1.1:steps=1:sigmaV=0,format=yuv420p,noise=alls=11:allf=t' },
  vivid: { about: 'clear and strong', filter: 'eq=contrast=1.1:saturation=1.28,unsharp=5:5:.5' },
  ...oneScale(),
};

/** The looks that give every lightness a colour of its own, the same as on clips. */
function oneScale(): Record<string, { about: string; filter: string }> {
  return Object.fromEntries(
    ['ember', 'gold', 'red', 'blue', 'heat', 'negative'].map((name) => {
      const grade = gradeOf({ name });
      const curve = (values: number[]): string => values.map((value, i) => `${Math.round((i / (values.length - 1)) * 1000) / 1000}/${Math.round(value * 1000) / 1000}`).join(' ');
      const grey = Array(3).fill('.2126:.7152:.0722:0').join(':');
      return [name, { about: LOOKS[name].about.toLowerCase(), filter: grade ? `format=gbrp,colorchannelmixer=${grey},curves=r='${curve(grade.r)}':g='${curve(grade.g)}':b='${curve(grade.b)}'` : 'null' }];
    }),
  );
}

const SHAPES: Record<string, [number, number]> = { wide: [1920, 1080], tall: [1080, 1920], square: [1080, 1080] };
/** More pictures than this to draw, or more frames to keep, and one would wait too long. */
const MOST_DRAWN = 1200;
const MOST_FRAMES = 2400;
/** So many are drawn before the next can begin. In between it can be stopped. */
const AT_ONCE = 60;
const BETWEEN = 'mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1';

/** The model that draws what no camera saw comes by itself the first time. */
async function canDraw(): Promise<boolean> {
  if (!hasStone('flow') && !process.env.ROUT_TEST_AGENT) {
    await getStone('flow').catch((error) => console.error('The slow motion model did not come', error));
  }
  return hasStone('flow');
}
const round = (value: number, places = 4): number => Math.round(value * 10 ** places) / 10 ** places;

/** A curve given as points, as a sum of straight pieces ffmpeg can work out for every frame. */
function pieces(points: Array<[number, number]>, variable: string): string {
  return points
    .slice(1)
    .map(([x, y], i) => {
      const [fromX, fromY] = points[i];
      const last = i === points.length - 2;
      return `gte(${variable},${round(fromX)})*${last ? '1' : `lt(${variable},${round(x)})`}*(${round(fromY)}+(${variable}-${round(fromX)})*${round((y - fromY) / Math.max(1e-6, x - fromX), 6)})`;
    })
    .join('+');
}

export interface Levels {
  /** For red, green and blue: how dark the darkest is, where the middle lies, how light the lightest is. 0 to 1. */
  low: number[];
  mid: number[];
  high: number[];
  colour: number;
  /** The mean of what has hardly a colour: that should be grey, and shows what cast the light has. */
  grey?: number[] | null;
}

/** What scopes would show, from a few small frames. */
export async function levels(path: string, from: number, seconds: number, signal?: AbortSignal): Promise<Levels> {
  const program = await locate('ffmpeg');
  if (!program) {
    throw new Error('FFmpeg is missing.');
  }
  const still = seconds < 0.2;
  const data = await bytes(program, ['-v', 'error', '-nostdin', ...(still ? [] : ['-ss', String(from), '-t', String(seconds)]), '-i', path, '-an', '-vf', `${still ? '' : `fps=${Math.min(10, 12 / seconds)},`}scale=160:90,format=rgb24`, ...(still ? ['-frames:v', '1'] : []), '-f', 'rawvideo', '-'], signal);
  if (data.length < 160 * 90 * 3) {
    throw new Error('No picture came out of that file.');
  }
  const counts = [0, 1, 2].map(() => new Uint32Array(256));
  let colour = 0;
  const plain = new Plain();
  for (let i = 0; i + 2 < data.length; i += 3) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    plain.take(r, g, b);
    counts[0][r]++;
    counts[1][g]++;
    counts[2][b]++;
    colour += Math.max(r, g, b) - Math.min(r, g, b);
  }
  const total = Math.floor(data.length / 3);
  const point = (share: number): number[] =>
    counts.map((row) => {
      let sum = 0;
      return row.findIndex((count) => (sum += count) >= total * share) / 255;
    });
  return { low: point(0.012), mid: point(0.5), high: point(0.988), colour: colour / total / 255, grey: plain.mean() };
}

const between = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** A curve for each colour that takes a picture's levels to others, and how much colour to add or take. */
function toLevels(is: Levels, wanted: Levels, strength = 0.9): string {
  const curves = ['r', 'g', 'b'].map((name, c) => {
    const goal = (from: number, to: number): number => from + (to - from) * strength;
    const [x0, x1, x2] = [is.low[c], between(is.mid[c], is.low[c] + 0.03, 0.94), between(is.high[c], 0.12, 1)];
    const y0 = goal(x0, wanted.low[c]);
    const y2 = Math.max(y0 + 0.1, goal(x2, wanted.high[c]));
    // The middle may only move so far, or faces turn to wax.
    const y1 = between(goal(x1, wanted.mid[c]), y0 + (y2 - y0) * 0.06, y0 + (y2 - y0) * 0.94);
    const points = [[0, Math.max(0, y0 - x0 * ((y1 - y0) / Math.max(0.02, x1 - x0)))], [x0, y0], [x1, y1], [Math.max(x1 + 0.03, x2), y2], [1, Math.max(y2, Math.min(1, y2 + (1 - x2) * 0.6))]];
    const rising = points.filter(([x], i) => !i || x > points[i - 1][0] + 0.008);
    return `${name}='${rising.map(([x, y]) => `${round(x)}/${round(between(y, 0, 1))}`).join(' ')}'`;
  });
  return `curves=interp=pchip:${curves.join(':')},eq=saturation=${round(between(wanted.colour / Math.max(0.01, is.colour), 0.6, 1.55), 3)}`;
}

/**
 * What a colourist does before anything else: black where it's darkest, white where it's lightest, a little more light in the
 * middle when that is dark. One curve for all colours, so that the sea stays blue. A cast is only taken out as far as it shows
 * in what should be grey.
 */
export function righted({ low, mid, high, colour, grey }: Levels): Righted {
  const [x0, x2] = [between(Math.min(...low), 0, 0.16), between(Math.max(...high), 0.4, 1)];
  const y0 = x0 > 0.02 ? x0 * 0.55 + 0.006 : x0;
  // Fog may stay fog: it gets a third more contrast at most.
  const gain = Math.min(1.34, (Math.max(x2, 0.955) - y0) / Math.max(0.2, x2 - x0));
  const y2 = Math.min(0.975, y0 + (x2 - x0) * gain);
  const middle = between(mid[0] * 0.2126 + mid[1] * 0.7152 + mid[2] * 0.0722, x0 + 0.05, x2 - 0.05);
  // Deeper blacks shouldn't make the whole picture darker: its middle stays where it was, unless it was too light.
  const straight = Math.max(y0 + (middle - x0) * ((y2 - y0) / (x2 - x0)), Math.min(middle, 0.42));
  const y1 = between(straight + between((0.42 - straight) * 0.4, -0.035, 0.065), y0 + 0.02, y2 - 0.02);
  const points = [[0, 0], ...(x0 > 0.02 ? [[x0, y0]] : []), [middle, y1], [Math.max(middle + 0.04, x2), y2], [1, 1]].filter(([x], i, all) => !i || x > all[i - 1][0] + 0.008);
  const even = grey ? grey.reduce((sum, value) => sum + value, 0) / 3 : 0;
  return {
    curve: points.map(([x, y]) => [round(x), round(between(y, 0, 1))]),
    gains: (grey ?? [1, 1, 1]).map((value) => (grey ? round(1 + between(even / Math.max(0.05, value) - 1, -0.09, 0.09) * 0.55) : 1)),
    colour: colour < 0.12 ? 1.12 : colour > 0.42 ? 0.93 : 1.03,
  };
}

/** The same, for ffmpeg. */
export function setRight(is: Levels): string {
  const { curve, gains, colour } = righted(is);
  const mixer = gains.some((value) => Math.abs(value - 1) > 0.008) ? [`colorchannelmixer=rr=${gains[0]}:gg=${gains[1]}:bb=${gains[2]}`] : [];
  return [...mixer, `curves=interp=pchip:all='${curve.map(([x, y]) => `${x}/${y}`).join(' ')}'`, `eq=saturation=${colour}`].join(',');
}

/** Where the subject is over time, as shares of the width and height. */
async function follow(path: string, from: number, seconds: number, folder: string, crop = 'null', signal?: AbortSignal): Promise<Array<[number, number, number]>> {
  const count = Math.min(28, Math.max(3, Math.round(seconds * 2)));
  await mkdir(folder, { recursive: true });
  await ffmpeg(['-ss', String(from), '-t', String(seconds), '-i', path, '-vf', `${crop},fps=${count / seconds},scale=640:-2`, '-q:v', '3', join(folder, 'w%03d.jpg')], { signal, timeout: 300_000 });
  const names = (await readdir(folder)).filter((name) => /^w\d+\.jpg$/.test(name)).sort();
  const places: Array<[number, number, number]> = [];
  for (const [i, name] of names.entries()) {
    if (signal?.aborted) {
      throw new Error('Stopped.');
    }
    const place = await onBench<{ x: number; y: number } | null>('where', { src: join(folder, name) });
    const last = places.at(-1);
    places.push([((i + 0.5) / names.length) * seconds, place?.x ?? last?.[1] ?? 0.5, place?.y ?? last?.[2] ?? 0.45]);
  }
  // A camera operator doesn't twitch.
  return places.map(([time], i) => {
    const near = places.slice(Math.max(0, i - 2), i + 3);
    const mean = (n: 1 | 2): number => near.reduce((sum, one) => sum + one[n], 0) / near.length;
    return [time, mean(1), mean(2)];
  });
}

/** Old films come with black bars inside the picture. The picture without them, or null when there are none. */
async function withoutBars(path: string, from: number, seconds: number, width: number, height: number, signal?: AbortSignal): Promise<{ crop: string; width: number; height: number } | null> {
  const program = await locate('ffmpeg');
  if (!program) {
    return null;
  }
  const { stderr } = await run(program, ['-hide_banner', '-nostdin', '-ss', String(from + seconds * 0.1), '-t', String(Math.min(8, seconds * 0.8)), '-i', path, '-an', '-vf', 'fps=4,cropdetect=limit=26:round=2:reset=0', '-f', 'null', '-'], { timeout: 60_000, signal });
  const last = [...stderr.matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)].at(-1);
  if (!last) {
    return null;
  }
  const [wide, high, x, y] = last.slice(1).map(Number);
  // Less than a bar is only a dark edge; more than half would be a dark picture.
  const gone = 1 - (wide * high) / (width * height);
  return gone > 0.05 && gone < 0.5 ? { crop: `crop=${wide - 4}:${high - 4}:${x + 2}:${y + 2}`, width: wide - 4, height: high - 4 } : null;
}

let found: Promise<string[]> | null = null;
/** The quickest way to write a good video here. Every maker of graphics cards has one of its own, and it has to be tried. */
function quickest(): Promise<string[]> {
  found ??= (async () => {
    const program = await locate('ffmpeg');
    const ways = [
      ['-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'hq', '-rc', 'vbr', '-cq', '20', '-b:v', '0', '-bf', '0'],
      ['-c:v', 'h264_amf', '-rc', 'cqp', '-qp_i', '18', '-qp_p', '20'],
      ['-c:v', 'h264_qsv', '-global_quality', '20', '-look_ahead', '0'],
    ];
    for (const way of program ? ways : []) {
      const tried = await run(program as string, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=320x240:r=30:d=0.2', ...way, '-pix_fmt', 'yuv420p', '-f', 'null', '-'], { timeout: 15_000 }).catch(() => null);
      if (tried?.code === 0) {
        return way;
      }
    }
    return ['-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast'];
  })();
  return found;
}

export async function treat(film: Film, path: string, out: string, how: Treatment, signal?: AbortSignal): Promise<{ seconds: number; notes: string[] }> {
  const whole = await probe(path);
  if (!whole?.duration || (how.sound === 'only' && !whole.sound)) {
    throw new Error(how.sound === 'only' ? 'That clip is silent.' : 'That file has no moving picture or sound.');
  }
  // Only what is heard: then it's a sound file like any other.
  const info = how.sound === 'only' ? { ...whole, width: 0, height: 0 } : whole;
  const from = Math.max(0, how.from ?? 0);
  const to = Math.min(info.duration, how.to ?? info.duration);
  const length = to - from;
  if (length < 0.05) {
    throw new Error(`It is ${round(info.duration, 2)} s long: from has to be before to, inside it.`);
  }
  const notes: string[] = [];
  // As many frames a second as it was filmed with. The film follows its footage, not the other way round.
  const rate = shownAt(info.rate);
  const chain: string[] = ['setpts=PTS-STARTPTS'];
  const sound: string[] = ['asetpts=PTS-STARTPTS'];
  const work = film.own('cache', `treat-${stamp()}`);
  await mkdir(work, { recursive: true });
  const input = ['-ss', String(from), '-t', String(length), '-i', path];
  let seconds = length;
  let quiet = !info.sound || how.sound === 'none';
  let drawn: string[] | null = null;
  try {
    let picture = { width: info.width, height: info.height };
    const bars = info.width && !how.quick ? await withoutBars(path, from, length, info.width, info.height, signal) : null;
    if (bars) {
      chain.push(bars.crop);
      picture = bars;
      notes.push('Its black bars are cut off.');
    }
    if (how.steady) {
      // The careful way takes two passes and isn't in every ffmpeg.
      const program = await locate('ffmpeg');
      const careful = program && /vidstabdetect/.test((await run(program, ['-hide_banner', '-filters'], { timeout: 20_000 })).stdout);
      if (careful) {
        // It draws into the frames it gets, and the decoder still needs those for the next ones. So it gets copies.
        const own = `${bars ? `${bars.crop},` : ''}${how.quick ? `fps=${rate},` : ''}copy`;
        await ffmpeg([...input, '-an', '-vf', `${own},vidstabdetect=shakiness=${how.quick ? '5:accuracy=9:stepsize=8' : '7:accuracy=13'}:result=moves.trf`, '-f', 'null', '-'], { cwd: work, signal, timeout: 1_800_000 });
        chain.push(...(how.quick ? [`fps=${rate}`] : []), 'copy', `vidstabtransform=input=moves.trf:smoothing=24:optzoom=1:interpol=${how.quick ? 'bilinear' : 'bicubic'}`, 'unsharp=5:5:.35');
      } else {
        chain.push('deshake=rx=32:ry=32');
      }
    }
    const closer = between(how.closer ?? 1, 1, 4);
    const shape = how.shape ? SHAPES[how.shape] : undefined;
    if (info.width && (shape || closer > 1)) {
      const down = Math.min(1, 1920 / Math.max(picture.width, picture.height));
      const [width, height] = shape ?? [picture.width, picture.height].map((size) => Math.round((size * down) / 2) * 2);
      const scale = Math.max(width / picture.width, height / picture.height) * closer;
      const [wide, high] = [picture.width * scale, picture.height * scale];
      const places: Array<[number, number, number]> = how.on ? [[0, how.on[0], how.on[1]]] : wide - width > 8 || high - height > 8 ? await follow(path, from, length, work, bars?.crop, signal) : [];
      chain.push(`scale=${Math.ceil(wide / 2) * 2}:${Math.ceil(high / 2) * 2}:flags=lanczos`);
      if (places.length) {
        const track = (n: 1 | 2, size: number, frame: number): Array<[number, number]> => {
          const at = places.map((place): [number, number] => [place[0], Math.min(size - frame, Math.max(0, place[n] * size - frame / 2))]);
          return [[0, at[0][1]], ...at, [length + 1, (at.at(-1) as [number, number])[1]]];
        };
        chain.push(`crop=${width}:${height}:x='${pieces(track(1, wide, width), 't')}':y='${pieces(track(2, high, height), 't')}'`);
        notes.push(how.on ? `It is ${closer} times closer.` : 'The frame follows the subject.');
      } else {
        chain.push(`crop=${width}:${height}`);
      }
    }
    if (how.mirror) {
      chain.push('hflip');
    }
    if (how.balance || how.match) {
      const is = typeof how.balance === 'object' ? how.balance : await levels(path, from, length, signal);
      const model = how.match ? await probe(how.match) : null;
      chain.push(how.match ? toLevels(is, await levels(how.match, 0, model?.duration ?? 0, signal)) : setRight(is));
      notes.push(how.match ? 'Its blacks, whites and colours are those of the other one now.' : 'Blacks, whites and colour cast are set right.');
    }
    if (how.look) {
      const grade = GRADES[how.look];
      if (!grade) {
        throw new Error(`Looks: ${Object.keys(GRADES).join(', ')}.`);
      }
      chain.push(grade.filter);
    }
    if (how.reverse) {
      if (length > 20) {
        throw new Error('Backwards works for up to 20 seconds. Give from and to.');
      }
      chain.push('reverse', 'setpts=PTS-STARTPTS');
      sound.push('areverse');
    }
    /** Pictures for a clip that runs at other speeds. What lies between two frames is drawn; where that can't be, FFmpeg's own way has to do. */
    const inTime = async (curve: Array<[number, number]>, otherwise: string[]): Promise<void> => {
      const own = info.rate > 62 ? info.rate : rate;
      const last = Math.max(0, Math.floor(length * own + 0.001) - 1);
      const plan = [true, false].map((fine) => moments(curve, { rate, own, last, fine })).find((one) => toDraw(one) <= MOST_DRAWN);
      if (info.width && plan && toDraw(plan) && last < MOST_FRAMES && plan.length < MOST_FRAMES && (await canDraw())) {
        const folder = join(work, 'flow');
        await mkdir(folder, { recursive: true });
        await ffmpeg([...input, '-an', '-vf', [...chain, `fps=${own}`, toJpeg(info.matrix)].join(','), '-q:v', '2', join(folder, 'f%05d.jpg')], { cwd: work, signal, timeout: 900_000 });
        const end = (await readdir(folder)).length - 1;
        const here = folder.split(sep).join('/');
        try {
          for (let first = 0; first < plan.length; first += AT_ONCE) {
            if (signal?.aborted) {
              throw new Error('Stopped.');
            }
            await onBench('flow', { folder: here, out: here, first, plan: plan.slice(first, first + AT_ONCE).map((seen) => seen.map((moment) => Math.min(moment, end))) });
          }
          drawn = ['-framerate', String(rate), '-i', join(folder, 'o%05d.jpg')];
          chain.splice(0, chain.length, FROM_JPEG);
          return;
        } catch (error) {
          if (signal?.aborted) {
            throw error;
          }
          console.error('The pictures in between could not be drawn', error);
        }
      }
      chain.push(...otherwise);
    };
    if (typeof how.speed === 'number' && Math.abs(how.speed - 1) > 0.001) {
      const speed = Math.min(16, Math.max(0.1, how.speed));
      seconds = length / speed;
      const plain = `setpts=PTS/${speed}`;
      if (info.rate * speed < rate * 0.97) {
        await inTime([[0, 0], [length, seconds]], [plain, ...(length <= 15 ? [`minterpolate=fps=${rate}:${BETWEEN}`] : [])]);
      } else {
        chain.push(plain);
      }
      for (let left = speed; Math.abs(left - 1) > 0.001; ) {
        const part = Math.min(2, Math.max(0.5, left));
        sound.push(`atempo=${part}`);
        left /= part;
      }
    } else if (Array.isArray(how.speed) && how.speed.length) {
      const points = how.speed.map(([time, speed]): [number, number] => [Number(time) - from, Number(speed)]).sort((a, b) => a[0] - b[0]);
      if (points.some(([time, speed]) => !Number.isFinite(time) || !(speed > 0))) {
        throw new Error('speed is one number, or a list of [second of the source, speed], like [[0,1],[2,1],[2.6,6],[4,0.3]].');
      }
      const curve = retimed(points, length);
      seconds = (curve.at(-1) as [number, number])[1];
      const slow = Math.min(...points.map(([, speed]) => speed)) * info.rate < rate * 0.97 && length <= 15;
      // Several moments of the fast parts in one picture: what a shutter does.
      await inTime(curve, [`setpts='(${pieces(curve, 'T')})/TB'`, ...(slow ? [`minterpolate=fps=${rate * 2}:${BETWEEN}`, "tmix=frames=2:weights='1 1'"] : [`fps=${rate * 4}`, "tmix=frames=4:weights='1 1 1 1'"])]);
      quiet = true;
      notes.push(`Moments of the source land at ${points.filter(([time]) => time >= 0 && time <= length).map(([time]) => `${round(time + from, 2)} → ${round((curve.findLast(([at]) => at <= time + 1e-6) ?? [0, 0])[1], 2)} s`).join(', ')}.${info.sound ? ' It is silent now: a voice can\'t follow a ramp.' : ''}`);
    }
    if (how.hold && Number.isFinite(how.hold.at) && how.hold.seconds > 0) {
      const at = Math.max(0, how.hold.at - from);
      const stay = Math.min(30, how.hold.seconds);
      chain.push(`fps=${rate}`, `loop=loop=${Math.round(stay * rate)}:size=1:start=${Math.round(at * rate)}`, `setpts=N/${rate}/TB`);
      seconds += stay;
      quiet = true;
    }
    if (how.sound === 'voice' && !quiet) {
      sound.push('highpass=f=80', 'afftdn=nf=-26', 'equalizer=f=250:t=q:w=1:g=-2', 'equalizer=f=3600:t=q:w=1.1:g=2.5', 'acompressor=threshold=-20dB:ratio=2.6:attack=8:release=130', 'loudnorm=I=-16:TP=-1.5:LRA=9');
    }
    chain.push(`fps=${rate}`, 'pad=ceil(iw/2)*2:ceil(ih/2)*2');
    await mkdir(dirname(out), { recursive: true });
    const write = (way: string[]) => {
      const colours = drawn ? ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'] : [];
      const video = info.width ? ['-vf', chain.join(','), ...way, '-pix_fmt', 'yuv420p', ...colours, '-g', '15', '-movflags', '+faststart'] : ['-vn'];
      const from = drawn ? [...drawn, ...(quiet ? [] : [...input, '-map', '0:v:0', '-map', '1:a:0'])] : input;
      return ffmpeg([...from, ...video, ...(quiet ? ['-an'] : ['-af', sound.join(','), '-c:a', info.width ? 'aac' : 'pcm_s16le', '-ar', '48000']), ...(how.hold ? [] : ['-t', String(round(seconds, 3))]), out], { cwd: work, signal, timeout: 1_800_000 });
    };
    const careful = ['-c:v', 'libx264', '-crf', /noise/.test(chain.join()) ? '24' : '17', '-preset', how.quick ? 'veryfast' : 'fast'];
    // The graphics card writes a few videos at a time and turns the next one down.
    await (how.quick ? write(await quickest()).catch((error: Error) => (signal?.aborted ? Promise.reject(error) : write(careful))) : write(careful));
    return { seconds: (await probe(out))?.duration ?? seconds, notes };
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Lifts whoever is in a clip off the background, frame by frame. A transparent video. */
export async function liftMoving(film: Film, path: string, out: string, from: number, to: number, signal?: AbortSignal): Promise<{ frames: number; width: number; height: number }> {
  const info = await probe(path);
  if (!info?.width || !info.duration) {
    throw new Error('That file has no moving picture.');
  }
  const length = Math.min(info.duration, to) - from;
  if (length <= 0 || length > 8) {
    throw new Error('People can be lifted out of up to 8 seconds at a time. Give from and to.');
  }
  const work = film.own('cache', `lift-${stamp()}`);
  await mkdir(work, { recursive: true });
  try {
    await ffmpeg(['-ss', String(from), '-t', String(length), '-i', path, '-vf', "fps=30,scale='min(1920,iw)':-2", '-q:v', '2', join(work, 'f%05d.jpg')], { signal, timeout: 300_000 });
    const names = (await readdir(work)).filter((name) => /^f\d+\.jpg$/.test(name)).sort();
    let [width, height] = [0, 0];
    for (const name of names) {
      if (signal?.aborted) {
        throw new Error('Stopped.');
      }
      const made = await onBench<{ width: number; height: number }>('cutout', { src: join(work, name), out: join(work, name.replace(/^f(\d+)\.jpg$/, 'c$1.webp')), trim: false, empty: true });
      [width, height] = [made.width, made.height];
    }
    await mkdir(dirname(out), { recursive: true });
    await ffmpeg(['-framerate', '30', '-i', join(work, 'c%05d.webp'), '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-crf', '20', '-b:v', '0', '-g', '15', '-row-mt', '1', out], { signal, timeout: 1_800_000 });
    return { frames: names.length, width, height };
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}
