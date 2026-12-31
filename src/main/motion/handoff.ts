// A film for another editing program: the picture cut where its scenes begin, the sound on tracks of its own (voice, music,
// effects, place) with every level and curve in it, and a timeline that puts them together. It is written the way
// OpenTimelineIO says. DaVinci Resolve opens it from 18.5 on, Premiere Pro from 25.
import { existsSync } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { FilmClip } from '../../shared/motion';
import { type Role, seats } from './desk';
import { type Exported, exportFilm, type Quality, writeSound } from './engine';
import type { Film } from './films';
import { loudness, mixdown, samples, shares } from './hear';
import { LEVEL } from './master';
import { ffmpeg } from './programs';

/** A piece of a track: a file from its first frame on, for so many frames. */
export interface Piece {
  name: string;
  path: string;
  frames: number;
}

export interface Lane {
  name: string;
  kind: 'Video' | 'Audio';
  pieces: Piece[];
}

/** The picture cut where another scene begins, in whole frames. What lies over a scene doesn't cut it. */
export function scenesCut(clips: FilmClip[], seconds: number, fps: number): Array<{ name: string; from: number; to: number }> {
  const last = Math.round(seconds * fps);
  const seen = clips.filter((clip) => clip.kind !== 'audio' && clip.kind !== 'graphic' && !clip.hidden).sort((a, b) => a.start - b.start);
  const cuts = [...new Set([0, ...seen.map((clip) => Math.round(clip.start * fps))])].filter((frame) => frame < last).sort((a, b) => a - b);
  return cuts.map((from, i) => {
    const to = cuts[i + 1] ?? last;
    // The newest one that is there names the piece.
    const own = seen.findLast((clip) => Math.round(clip.start * fps) <= from && (clip.start + clip.duration) * fps > from + 0.5);
    return { name: own?.name || own?.id || 'black', from, to };
  });
}

const time = (frames: number, fps: number): object => ({ OTIO_SCHEMA: 'RationalTime.1', rate: fps, value: frames });
const range = (frames: number, fps: number): object => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: time(0, fps), duration: time(frames, fps) });

/** The timeline as a file. Programs differ in how they want to be told where a file is. */
export function timelineFile(name: string, lanes: Lane[], fps: number, where: (path: string) => string): string {
  const bare = { metadata: {}, effects: [], markers: [] };
  const track = ({ name: called, kind, pieces }: Lane): object => ({
    OTIO_SCHEMA: 'Track.1',
    ...bare,
    name: called,
    kind,
    source_range: null,
    children: pieces.map((piece) => ({
      OTIO_SCHEMA: 'Clip.2',
      ...bare,
      name: piece.name,
      enabled: true,
      source_range: range(piece.frames, fps),
      active_media_reference_key: 'DEFAULT_MEDIA',
      media_references: {
        DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', metadata: {}, name: piece.name, available_range: range(piece.frames, fps), available_image_bounds: null, target_url: where(piece.path) },
      },
    })),
  });
  return `${JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', metadata: {}, name, global_start_time: null, tracks: { OTIO_SCHEMA: 'Stack.1', ...bare, name: 'tracks', source_range: null, children: lanes.map(track) } }, null, 2)}\n`;
}

const TRACKS: Array<[Role, string]> = [['voice', 'Voice'], ['music', 'Music'], ['effect', 'Effects'], ['place', 'Place']];

/** Writes the folder. The pieces are nearly as good as what the engine draws; the sound together is as loud as the finished film. */
export async function handOff(film: Film, { quality = 'high', fps = film.rate, resolution }: { quality?: Quality; fps?: number; resolution?: string }, onProgress: (share: number) => void, signal?: AbortSignal): Promise<Exported> {
  const seconds = film.timeline?.duration ?? 0;
  if (!film.timeline?.clips.length || !seconds) {
    throw new Error('There is nothing on the timeline yet.');
  }
  const stem = film.name.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').trim().slice(0, 60) || 'film';
  let rel = `renders/${stem} for editing`;
  for (let n = 2; existsSync(film.path(rel)); n++) {
    rel = `renders/${stem} for editing ${n}`;
  }
  const folder = film.path(rel);
  await mkdir(join(folder, 'picture'), { recursive: true });
  let whole: Exported | null = null;
  try {
    whole = await exportFilm(film, { quality, name: `${stem} whole`, fps, resolution }, (share) => onProgress(share * 0.7), signal);
    const cut = scenesCut(film.timeline.clips, seconds, fps);
    const picture: Piece[] = [];
    for (const [i, { name, from, to }] of cut.entries()) {
      const path = join(folder, 'picture', `${String(i + 1).padStart(2, '0')} ${name.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').trim()}.mp4`);
      await ffmpeg(['-i', whole.path, '-an', '-vf', `trim=start_frame=${from}:end_frame=${to},setpts=PTS-STARTPTS`, '-c:v', 'libx264', '-preset', 'fast', '-crf', '12', '-g', '12', '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', path], { timeout: 600_000, signal });
      picture.push({ name, path, frames: to - from });
      onProgress(0.7 + (0.18 * (i + 1)) / cut.length);
    }
    const lanes: Lane[] = [{ name: 'Picture', kind: 'Video', pieces: picture }];
    const parts = new Map((await seats(film, signal)).map(({ clip, role }) => [clip.id, role]));
    const mix = parts.size ? await mixdown(film, film.own('cache', 'mix.wav'), signal) : null;
    const lufs = mix ? (await loudness(mix)).lufs : null;
    const gain = lufs === null || lufs < -32 ? 1 : 10 ** ((LEVEL - lufs) / 20);
    const tracks: Array<{ name: string; raw: string }> = [];
    for (const [i, [role, name]] of TRACKS.entries()) {
      if (mix && [...parts.values()].includes(role)) {
        await mkdir(join(folder, 'sound'), { recursive: true });
        const raw = await writeSound(film, join(folder, 'sound', `${role}.raw.wav`), (clip) => parts.get(clip.id) === role, signal);
        tracks.push({ name, raw });
      }
      onProgress(0.88 + (0.1 * (i + 1)) / TRACKS.length);
    }
    const levels = mix && tracks.length ? shares(await Promise.all(tracks.map(({ raw }) => samples(raw, 16000))), await samples(mix, 16000)) : [];
    for (const [i, { name, raw }] of tracks.entries()) {
      const path = join(folder, 'sound', `${name}.wav`);
      await ffmpeg(['-i', raw, '-af', `volume=${(levels[i] * gain).toFixed(5)},apad,atrim=0:${seconds}`, '-ar', '48000', '-c:a', 'pcm_s24le', path], { signal });
      await rm(raw, { force: true });
      lanes.push({ name, kind: 'Audio', pieces: [{ name, path, frames: Math.round(seconds * fps) }] });
    }
    // Resolve wants a path as Windows writes it, Premiere an address.
    await writeFile(join(folder, `${stem}.otio`), timelineFile(film.name, lanes, fps, (path) => path));
    await writeFile(join(folder, `${stem} (Premiere).otio`), timelineFile(film.name, lanes, fps, (path) => pathToFileURL(path).toString()));
    await writeFile(
      join(folder, 'Read me.txt'),
      [`${film.name}, ${seconds.toFixed(1)} seconds at ${fps} frames a second`, '', `DaVinci Resolve 18.5 or newer: File > Import > Timeline, and take "${stem}.otio".`, `Premiere Pro 25 or newer: File > Import, and take "${stem} (Premiere).otio".`, 'Any other program: put the pieces in picture one after the other, and lay the files in sound under them from the start.', '', 'The timelines say where the files are on this computer. If you move the folder, the program asks for it once.', ''].join('\r\n'),
    );
    onProgress(1);
    const sizes = await Promise.all([...picture, ...lanes.slice(1).flatMap(({ pieces }) => pieces)].map(({ path }) => stat(path).then((info) => info.size)));
    return { path: folder, rel, seconds, bytes: sizes.reduce((sum, size) => sum + size, 0) };
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  } finally {
    if (whole) {
      await rm(whole.path, { force: true });
    }
  }
}
