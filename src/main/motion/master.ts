// Writing the finished film: the engine draws it, and its sound leaves at the level the big platforms play at.
import { rename, rm } from 'node:fs/promises';
import { exportFilm, type Exported } from './engine';
import { loudness } from './hear';
import { ffmpeg } from './programs';

/** How loud films leave, in LUFS. */
export const LEVEL = -14;

/** Brings the sound of a video to -14 LUFS, peaks held under -1 dB. The picture isn't touched. */
async function level(path: string, signal?: AbortSignal): Promise<void> {
  const { lufs } = await loudness(path);
  // No sound, or a film that means to be quiet: a room tone isn't turned into a roar.
  if (lufs === null || lufs < -32 || Math.abs(lufs - LEVEL) < 0.6) {
    return;
  }
  const out = `${path}.sound.mp4`;
  try {
    await ffmpeg(
      ['-i', path, '-map', '0', '-c:v', 'copy', '-af', `volume=${(LEVEL - lufs).toFixed(2)}dB,alimiter=limit=0.86:attack=4:release=60:level=disabled`, '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', out],
      { timeout: 300_000, signal },
    );
    await rename(out, path);
  } finally {
    await rm(out, { force: true });
  }
}

export async function writeFilm(...args: Parameters<typeof exportFilm>): Promise<Exported> {
  const made = await exportFilm(...args);
  const [, options, , signal] = args;
  if (options.quality !== 'draft') {
    // A film that is a little quiet is still a film.
    await level(made.path, signal).catch((error) => console.error('Could not level the sound', error));
  }
  return made;
}
