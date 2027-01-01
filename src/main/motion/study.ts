// Watching a video the way an editor does: where every cut is, how long shots last, what moves, what is said when, and
// what the sound does at the cuts. For learning how something was made. The copy of the video stays in the film's
// private .rout folder and never becomes part of the film.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type { StyleSheet } from '../../shared/motion';
import { onBench } from './bench';
import { probe, type Film } from './films';
import { gazes, jumpsBetween, type Jump } from './gaze';
import { asLines, beatsOf, earsFor, loudness, peaks, PEAKS_PER_SECOND, sensible, transcribe, type Word } from './hear';
import { bytes, ffmpeg, locate, must, run } from './programs';
import { FPS, HEIGHT, scenes, weakness, WIDTH, type Shot, type Weak } from './scenes';
import { sketch } from './engine';
import { watcher } from './stones';

export interface Study {
  slug: string;
  title: string;
  source: string;
  /** The video, inside the film's .rout folder. */
  file: string;
  from: number;
  seconds: number;
  width: number;
  height: number;
  shots: Shot[];
  words: Word[];
  /** There is speech, in a language the ears here don't know. */
  foreign: boolean;
  /** The words are still being written down. */
  listening?: boolean;
  bpm: number;
  beats: number[];
  onBeat: number;
  lufs: number | null;
  palette: Array<{ hex: string; share: number }>;
  sheets: string[];
}

const slugOf = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'video';
const round = (value: number, places = 2): number => Math.round(value * 10 ** places) / 10 ** places;

/** Brings the video in, from a link or a file, and names it. */
async function bring(film: Film, source: string, range: [number, number], signal?: AbortSignal): Promise<{ folder: string; file: string; title: string; offset: number }> {
  const key = createHash('sha1').update(`${source}|${range.join('-')}`).digest('hex').slice(0, 8);
  const refs = film.own('refs');
  await mkdir(refs, { recursive: true });
  const known = (await readdir(refs)).find((name) => name.endsWith(key));
  if (known) {
    const saved = JSON.parse(await readFile(join(refs, known, 'source.json'), 'utf8').catch(() => 'null')) as { title: string; file: string; offset: number } | null;
    if (saved && existsSync(join(refs, known, saved.file))) {
      return { folder: join(refs, known), title: saved.title, file: join(refs, known, saved.file), offset: saved.offset };
    }
  }
  const finish = async (folder: string, title: string, file: string, offset: number) => {
    await writeFile(join(folder, 'source.json'), JSON.stringify({ title, file: basename(file), offset, source }));
    return { folder, title, file, offset };
  };
  if (!/^https?:\/\//i.test(source)) {
    const path = existsSync(source) ? source : film.path(source);
    if (!(await stat(path).catch(() => null))?.isFile()) {
      throw new Error(`There is no video at ${source}.`);
    }
    const folder = join(refs, `${slugOf(basename(path, extname(path)))}-${key}`);
    await mkdir(folder, { recursive: true });
    const file = join(folder, 'video.mp4');
    await ffmpeg(['-ss', String(range[0]), '-t', String(range[1] - range[0]), '-i', path, '-vf', "scale='min(1280,iw)':-2", '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file], { timeout: 600_000, signal });
    return finish(folder, basename(path), file, range[0]);
  }
  const program = await watcher();
  if (!program) {
    throw new Error('Rout can\'t open video links yet. Get "Video links" from the Tools panel in Motion, or give it the file.');
  }
  const making = join(refs, `getting-${key}`);
  await rm(making, { recursive: true, force: true });
  await mkdir(making, { recursive: true });
  const node = await locate('node');
  const ran = await run(
    program,
    [
      source, '--no-playlist', '--no-warnings', '--no-progress', '--newline', '-f', 'bv*[height<=720][vcodec^=avc1]+ba/bv*[height<=720]+ba/b[height<=720]/b',
      '--merge-output-format', 'mp4', '--download-sections', `*${range[0]}-${range[1]}`, '--force-keyframes-at-cuts',
      '--max-filesize', '600M', '--print', 'after_move:%(title)s', '-o', join(making, 'video.%(ext)s'), ...(node ? ['--js-runtimes', `node:${node}`] : []),
    ],
    { timeout: 420_000, signal },
  );
  const file = (await readdir(making)).find((name) => /^video\.(mp4|mkv|webm)$/.test(name));
  if (!file) {
    await rm(making, { recursive: true, force: true });
    const why = ran.stderr.split(/\r?\n/).filter((line) => /ERROR/.test(line)).at(-1)?.replace(/^.*ERROR:\s*/, '') ?? 'no reason given';
    throw new Error(`The video couldn't be opened from its link: ${why.slice(0, 300)}`);
  }
  const title = ran.stdout.trim().split(/\r?\n/).at(-1) || 'Video';
  const folder = join(refs, `${slugOf(title)}-${key}`);
  await rm(folder, { recursive: true, force: true });
  const { rename } = await import('node:fs/promises');
  await rename(making, folder);
  return finish(folder, title, join(folder, file), range[0]);
}

async function smallFrames(file: string, signal?: AbortSignal): Promise<Buffer> {
  const program = await locate('ffmpeg');
  if (!program) {
    throw new Error('FFmpeg is missing.');
  }
  return bytes(program, ['-v', 'error', '-nostdin', '-i', file, '-an', '-vf', `fps=${FPS},scale=${WIDTH}:${HEIGHT}:flags=area`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], signal);
}

/** What the video shows, one thing after the other, with cuts to the exact frame. */
async function shotsOf(file: string, seconds: number, signal?: AbortSignal): Promise<Shot[]> {
  const program = (await locate('ffmpeg')) ?? '';
  const [small, { stderr }] = await Promise.all([
    smallFrames(file, signal),
    must(program, ['-hide_banner', '-nostdin', '-i', file, '-an', '-vf', 'scale=160:-2,scdet=threshold=6:sc_pass=0', '-f', 'null', '-'], { timeout: 600_000, signal }),
  ]);
  const exact = [...stderr.matchAll(/lavfi\.scd\.score: ([\d.]+), lavfi\.scd\.time: ([\d.]+)/g)].map((match) => Number(match[2]));
  const shots = scenes(small, seconds);
  shots.forEach((shot, i) => {
    const cut = shot.by === 'cut' && i ? exact.filter((time) => Math.abs(time - shot.start) < 0.1).sort((one, two) => Math.abs(one - shot.start) - Math.abs(two - shot.start))[0] : undefined;
    if (cut !== undefined) {
      shot.start = round(cut);
      shots[i - 1].end = round(cut);
    }
  });
  return shots;
}

export interface Pace extends Weak {
  seconds: number;
  things: number;
  middle: number;
  longest: number;
  /** Shares of the film's length. */
  stillShare: number;
  emptyShare: number;
  /** Its hard cuts, and how long the shot after each stays. */
  cuts?: Array<{ at: number; seconds: number }>;
}

const paceOf = (shots: Shot[], weak: Weak, seconds: number): Pace => {
  const lengths = shots.map((shot) => shot.end - shot.start);
  const share = (list: Array<[number, number]>): number => round(list.reduce((sum, [from, to]) => sum + to - from, 0) / Math.max(1, seconds));
  return { ...weak, seconds: round(seconds), things: shots.length, middle: round(middle(lengths)), longest: round(Math.max(...lengths)), stillShare: share(weak.still), emptyShare: share(weak.empty), cuts: shots.slice(1).filter(({ by }) => by === 'cut').map(({ start, end }) => ({ at: round(start), seconds: round(end - start) })) };
};

const paces = new Map<string, { of: string; made: Promise<Pace> }>();

/** The film's own pace, measured on its real frames the way a reference is measured. Leaves a small film of it, cache/pace.mp4. */
export async function paceOfFilm(film: Film, signal?: AbortSignal): Promise<Pace> {
  const of = await film.fingerprint();
  const last = paces.get(film.id);
  if (last?.of === of) {
    return last.made;
  }
  const made = (async () => {
    // Both write the same file.
    await last?.made.catch(() => undefined);
    const file = await sketch(film, film.own('cache', 'pace.mp4'), signal);
    const seconds = film.timeline?.duration ?? 0;
    const small = await smallFrames(file, signal);
    return paceOf(scenes(small, seconds), weakness(small), seconds);
  })();
  paces.set(film.id, { of, made });
  made.catch(() => paces.get(film.id)?.made === made && paces.delete(film.id));
  return made;
}

/** How far the eye has to go at the film's cuts: from what it looked at last to what it wants to see first. */
export async function jumpsOf(film: Film, { cuts = [], seconds }: Pace, signal?: AbortSignal): Promise<Jump[]> {
  const some = cuts.length > 24 ? cuts.filter((_, i) => i % Math.ceil(cuts.length / 24) === 0) : cuts;
  if (!some.length) {
    return [];
  }
  // A cut is found up to a frame late, so the last frame before it lies further back. After it, what comes in has arrived a little later.
  const times = [...some.map(({ at }) => Math.max(0, at - 2.5 / FPS)), ...some.map((cut) => Math.min(seconds - 0.05, cut.at + Math.min(0.12, cut.seconds / 2)))];
  const files = await framesAt(film.own('cache', 'pace.mp4'), times, film.own('cache', 'frames'), 640, signal);
  const seen = await gazes(files.map((path, i) => ({ path, time: times[i] })));
  return seen.length === times.length ? jumpsBetween(some, seen.slice(0, some.length), seen.slice(some.length)) : [];
}

/** The pace of the last video that was watched for this film, to compare with. */
export async function paceOfReference(film: Film): Promise<(Pace & { title: string }) | null> {
  const refs = film.own('refs');
  const found = await Promise.all((await readdir(refs).catch(() => [])).map(async (name) => ({ path: join(refs, name, 'study.json'), at: (await stat(join(refs, name, 'study.json')).catch(() => null))?.mtimeMs ?? 0 })));
  const last = found.filter((one) => one.at).sort((a, b) => b.at - a.at)[0];
  if (!last) {
    return null;
  }
  const made = JSON.parse(await readFile(last.path, 'utf8')) as Study;
  const saved = join(last.path, '..', 'pace.json');
  let pace = JSON.parse(await readFile(saved, 'utf8').catch(() => 'null')) as Pace | null;
  if (!pace) {
    pace = paceOf(made.shots, weakness(await smallFrames(made.file)), made.seconds);
    await writeFile(saved, JSON.stringify(pace));
  }
  return { ...pace, title: made.title };
}

const spans = (list: Array<[number, number]>): string => list.slice(0, 10).map(([from, to]) => `${from}–${to}`).join(', ');

/** What a strict editor would say after watching with a stopwatch. The notes are only what's below the bar: the style's, if the film has one. */
export function judge(own: Pace, model: (Pace & { title: string }) | null, style?: { title: string; style?: StyleSheet }): { table: string; notes: string[] } {
  const row = (name: string, pace: Pace): string => `${name}: ${pace.things} things in ${pace.seconds} s, half of them shorter than ${pace.middle} s, longest ${pace.longest} s; nothing moves for ${Math.round(pace.stillShare * 100)}% of the time; ${Math.round(pace.emptyShare * 100)}% of the time one flat colour fills the frame.`;
  const table = [row('This film', own), model ? row(`The reference ("${model.title.slice(0, 60)}")`, model) : ''].filter(Boolean).join('\n');
  const notes: string[] = [];
  const cut = style?.style?.cut;
  const goal = cut ? cut[1] * 1.6 : model ? Math.max(1, model.middle * 1.35) : 2.1;
  // The very end may rest.
  const still = own.still.filter(([from, to]) => to - Math.max(from, 0) > 1.5 && from < own.seconds - 2.6).map(([from, to]): [number, number] => [from, Math.min(to, own.seconds - 1.6)]).filter(([from, to]) => to - from > 1.3);
  if (still.length) {
    notes.push(`Nothing moves at ${spans(still)} s. Something new has to happen there: a word lands, a thing joins, the camera goes on.`);
  }
  if (own.middle > goal && own.things > 1) {
    notes.push(`It shows a new thing only every ${own.middle} s${cut ? `; ${style.title} does it every ${cut[0]} to ${cut[1]} s` : model ? `; the reference does it every ${model.middle} s` : ''}. Split the long ones: ${own.things < own.seconds / 3 ? 'about twice as many pictures' : 'a few more pictures'}.`);
  }
  // One shot may go on, and the end may. Half a film without a cut is another film.
  const marks = [0, ...(own.cuts ?? []).map(({ at }) => at), own.seconds];
  const uncut = marks.slice(1).map((to, i): [number, number] => [marks[i], to]).filter(([from, to]) => cut && own.cuts && to - from > Math.max(4, cut[1] * 4.5) && to < own.seconds);
  if (uncut.length) {
    notes.push(`There isn't a single cut at ${spans(uncut)} s. ${style?.title} lives on them: tell that part in its manner too, with its own kind of pictures, one thought each.`);
  }
  const bare = own.empty.filter(([from]) => from < own.seconds - 1);
  if (own.emptyShare > Math.max(0.28, (model?.emptyShare ?? 0) + 0.18) && bare.length) {
    notes.push(`The frame is nearly empty at ${spans(bare)} s: something small on a flat ground. Make the thing three times as big, bring the camera close, or give it a world.`);
  }
  return { table, notes };
}

/** Frames of a video at given moments, small. */
export async function framesAt(file: string, times: number[], folder: string, width = 640, signal?: AbortSignal, clear = false): Promise<string[]> {
  await mkdir(folder, { recursive: true });
  const stamp = Date.now().toString(36);
  const paths = times.map((time, i) => join(folder, `f${stamp}-${String(i).padStart(3, '0')}-${time.toFixed(2)}.${clear ? 'png' : 'jpg'}`));
  const queue = times.map((time, i) => ({ time, path: paths[i] }));
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let one = queue.shift(); one; one = queue.shift()) {
        await ffmpeg(['-ss', String(Math.max(0, one.time)), ...(clear ? ['-c:v', 'libvpx-vp9'] : []), '-i', file, '-frames:v', '1', '-vf', `scale='min(${width},iw)':-2`, '-q:v', '3', one.path], { timeout: 60_000, signal }).catch(() => undefined);
      }
    }),
  );
  return paths;
}

const watching = new Map<string, Promise<Study>>();

/** Watches a video and writes down how it's made. Asked twice at once, it's watched once. */
export function study(film: Film, source: string, range: [number, number], signal?: AbortSignal): Promise<Study> {
  const key = `${film.id}|${source}|${range.join('-')}`;
  let going = watching.get(key);
  if (!going) {
    going = watch(film, source, range, signal).finally(() => watching.delete(key));
    watching.set(key, going);
  }
  return going;
}

const listening = new Set<string>();

/** Writes the words down after the pictures are done: good ears need minutes, and the look can be learned without them. */
function hearLater(folder: string, file: string): void {
  if (listening.has(folder)) {
    return;
  }
  listening.add(folder);
  void transcribe(file, join(folder, 'cache'), 'auto')
    .catch(() => [] as Word[])
    .then(async (heard) => {
      const speech = sensible(heard);
      const made = JSON.parse(await readFile(join(folder, 'study.json'), 'utf8')) as Study;
      Object.assign(made, { words: speech.words, foreign: speech.foreign, listening: false });
      await writeFile(join(folder, 'study.json'), JSON.stringify(made));
      await writeFile(join(folder, 'study.md'), describe(made));
    })
    .catch((error: unknown) => console.error('Could not write down the words', error))
    .finally(() => listening.delete(folder));
}

async function watch(film: Film, source: string, range: [number, number], signal?: AbortSignal): Promise<Study> {
  const { folder, file, title, offset } = await bring(film, source, range, signal);
  const saved = join(folder, 'study.json');
  const before = JSON.parse(await readFile(saved, 'utf8').catch(() => 'null')) as Study | null;
  if (before && before.sheets.every((sheet) => existsSync(sheet))) {
    // Words that were on their way when Rout closed, or that there were no ears for.
    if ((before.listening && !listening.has(folder)) || (!before.words.length && before.foreign && earsFor('hi'))) {
      hearLater(folder, file);
      return { ...before, listening: true };
    }
    return before;
  }
  const info = await probe(file);
  if (!info?.duration) {
    throw new Error('That file has no video Rout can read.');
  }
  const seconds = info.duration;
  const cache = join(folder, 'cache');
  const [shots, beat, level] = await Promise.all([
    shotsOf(file, seconds, signal),
    info.sound ? beatsOf(file, cache) : { bpm: 0, beats: [], hits: [], steady: 0 },
    info.sound ? loudness(file) : null,
  ]);
  // Every shot once, long ones twice: how they start and what they turn into.
  const wanted = shots.flatMap((shot, i) => {
    const length = shot.end - shot.start;
    return length > 2.6 ? [{ i, time: shot.start + 0.35 }, { i, time: shot.end - 0.35 }] : [{ i, time: shot.start + length * 0.6 }];
  });
  const step = Math.max(1, wanted.length / 72);
  const chosen = Array.from({ length: Math.min(72, wanted.length) }, (_, n) => wanted[Math.floor(n * step)]);
  const frames = await framesAt(file, chosen.map((one) => one.time), join(folder, 'frames'), 480, signal);
  const sheets: string[] = [];
  const tall = info.height > info.width;
  const perSheet = tall ? 18 : 24;
  for (let n = 0; n < chosen.length; n += perSheet) {
    const out = join(folder, `shots-${sheets.length + 1}.jpg`);
    const cells = chosen.slice(n, n + perSheet).map((one, k) => ({
      src: frames[n + k],
      label: `${one.i + 1} · ${(shots[one.i].start + offset).toFixed(2)}–${(shots[one.i].end + offset).toFixed(2)} (${(shots[one.i].end - shots[one.i].start).toFixed(1)}s)`,
    }));
    await onBench('sheet', { cells, columns: tall ? 6 : 4, width: 1560, ratio: info.width / info.height, out, title: `${title.slice(0, 80)} · shots ${n + 1}–${n + cells.length}` });
    sheets.push(out);
  }
  const cuts = shots.slice(1).map((shot) => shot.start);
  const near = cuts.filter((cut) => beat.beats.some((time) => Math.abs(time - cut) < 0.07)).length;
  const hears = info.sound && Boolean(earsFor('auto'));
  const made: Study = {
    slug: basename(folder),
    title,
    source,
    file,
    from: offset,
    seconds: round(seconds),
    width: info.width,
    height: info.height,
    shots,
    words: [],
    foreign: false,
    listening: hears,
    bpm: beat.bpm,
    beats: beat.beats,
    onBeat: cuts.length ? round(near / cuts.length) : 0,
    lufs: level?.lufs ?? null,
    palette: await onBench<Study['palette']>('palette', { srcs: frames.slice(0, 40).filter((path) => existsSync(path)) }),
    sheets,
  };
  await writeFile(saved, JSON.stringify(made));
  await writeFile(join(folder, 'study.md'), describe(made));
  if (hears) {
    hearLater(folder, file);
  }
  return made;
}

/** A closer look at a stretch: frames in a row over the sound, the words and the cuts. */
export async function closeUp(film: Film, made: Study, from: number, to: number, count: number, signal?: AbortSignal): Promise<string> {
  const [start, end] = [Math.max(0, from - made.from), Math.min(made.seconds, to - made.from)];
  if (end - start < 0.05) {
    throw new Error(`That stretch isn't in what was watched (${made.from}–${round(made.from + made.seconds)} s).`);
  }
  const folder = film.own('refs', made.slug);
  const times = Array.from({ length: count }, (_, i) => start + ((i + 0.5) * (end - start)) / count);
  const frames = await framesAt(made.file, times, join(folder, 'frames'), 480, signal);
  const out = join(folder, `strip-${from.toFixed(1)}-${to.toFixed(1)}-${count}.jpg`);
  await onBench('strip', {
    frames: frames.map((src, i) => ({ src, time: times[i] + made.from })),
    from: start + made.from,
    to: end + made.from,
    // The strip counts in the video's own time.
    peaks: [...new Array(Math.round(made.from * PEAKS_PER_SECOND)).fill(0), ...(await peaks(made.file, join(folder, 'cache')).catch(() => []))],
    perSecond: PEAKS_PER_SECOND,
    words: made.words.map((word) => ({ ...word, start: word.start + made.from, end: word.end + made.from })),
    cuts: made.shots.slice(1).map((shot) => shot.start + made.from),
    beats: made.beats.map((time) => time + made.from),
    out,
  });
  return out;
}

const middle = (values: number[]): number => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** What an editor would say about it, in numbers. */
export function describe(made: Study): string {
  const lengths = made.shots.map((shot) => shot.end - shot.start);
  const opening = made.shots.filter((shot) => shot.start < 10);
  const calm = made.shots.filter((shot) => shot.motion < 0.12).length;
  const moves = made.shots.filter((shot, i) => i && shot.by === 'move');
  const cuts = made.shots.length - 1 - moves.length;
  const spoken = made.words.length;
  const pace = spoken > 5 ? Math.round((spoken / Math.max(1, (made.words.at(-1) as Word).end - made.words[0].start)) * 60) : 0;
  // How long after a word starts does the picture cut?
  const lags = made.shots.slice(1).flatMap((shot) => {
    const word = made.words.find((one) => Math.abs(one.start - shot.start) < 0.3);
    return word ? [shot.start - word.start] : [];
  });
  const lines = [
    `"${made.title}" · ${made.width}×${made.height} · watched ${round(made.from)}–${round(made.from + made.seconds)} s`,
    `Pace: ${made.shots.length} things shown, ${round(lengths.reduce((sum, one) => sum + one, 0) / lengths.length)} s each on average, half are shorter than ${round(middle(lengths))} s, longest ${round(Math.max(...lengths))} s. First 10 s: ${opening.length}.`,
    `From one to the next: ${cuts} hard cut${cuts === 1 ? '' : 's'}, ${moves.length} by moving (camera or objects), taking about ${round(middle(moves.map((shot) => shot.took)))} s.${moves.length > cuts ? ' This film travels rather than cuts: look closer at how.' : ''}`,
    `Movement inside: ${calm} of ${made.shots.length} are nearly still.`,
    made.bpm ? `Beat: about ${made.bpm} bpm; ${Math.round(made.onBeat * 100)}% of the changes are on a beat.` : 'Beat: none that holds.',
    made.listening ? "Speech: it's being written down right now. Look at the pictures first; in two or three minutes ask with the same source again and the words are there, each with the shot it belongs to." : pace ? `Speech: ${pace} words a minute. ${lags.length > 3 ? `Changes come ${Math.abs(middle(lags)) < 0.04 ? 'exactly with' : `${Math.round(Math.abs(middle(lags)) * 1000)} ms ${middle(lags) > 0 ? 'after' : 'before'}`} the word they belong to (${lags.length} of ${made.shots.length - 1} are near a word's start).` : ''}` : made.foreign ? 'Speech: there is some, but not in English. With "Ears for every language" (Tools panel) Rout can write it down.' : 'Speech: none heard, or Ears isn\'t installed.',
    made.lufs !== null ? `Loudness: ${made.lufs} LUFS.` : '',
    `Colours: ${made.palette.map((color) => `${color.hex} ${Math.round(color.share * 100)}%`).join(', ')}`,
    '',
    'One by one (start–end, length, how it comes in, movement: 0 still, 1 lively, 3 wild):',
    ...made.shots.slice(0, 90).map((shot, i) => {
      const said = made.words.filter((word) => word.start >= shot.start - 0.05 && word.start < shot.end - 0.05).map((word) => word.text).join(' ');
      return `${i + 1}. ${(shot.start + made.from).toFixed(2)}–${(shot.end + made.from).toFixed(2)} (${(shot.end - shot.start).toFixed(2)} s, ${i ? (shot.by === 'cut' ? 'cut' : `moves in over ${shot.took} s`) : 'opens'}, ${shot.motion})${said ? ` "${said}"` : ''}`;
    }),
    made.shots.length > 90 ? `… and ${made.shots.length - 90} more` : '',
    spoken && made.shots.length < 4 ? `\nSaid:\n${asLines(made.words)}` : '',
  ];
  return lines.filter((line, i) => line || i === 6).join('\n');
}
