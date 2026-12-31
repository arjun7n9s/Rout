// Makes sounds away from the main process: a minute of music takes a few seconds of arithmetic.
import { parentPort } from 'node:worker_threads';
import { brief, compose, effect, play, type Score, type Track } from './compose';
import { master, wav } from './synth';

export type SoundJob =
  | { id: number; kind: 'effect'; name: string; options: { seconds?: number; power?: number; pitch?: number; seed?: number } }
  | { id: number; kind: 'track'; track: Track }
  | { id: number; kind: 'score'; score: Score; seconds?: number };

parentPort?.on('message', (job: SoundJob) => {
  try {
    if (job.kind === 'effect') {
      const { sound, lands } = effect(job.name, job.options);
      parentPort?.postMessage({ id: job.id, wav: wav(sound), lands, seconds: sound.left.length / 48_000 });
    } else if (job.kind === 'track') {
      const { sound, score, ...about } = compose(job.track);
      parentPort?.postMessage({ id: job.id, wav: wav(sound), score: brief(score), seconds: sound.left.length / 48_000, ...about });
    } else {
      const sound = master(play(job.score, { seconds: job.seconds }));
      const bar = 240 / job.score.bpm;
      const count = job.score.sections.reduce((sum, section) => sum + section.bars, 0);
      parentPort?.postMessage({ id: job.id, wav: wav(sound), bpm: job.score.bpm, seconds: sound.left.length / 48_000, bars: Array.from({ length: count + 1 }, (_, n) => Math.round(n * bar * 1000) / 1000) });
    }
  } catch (error) {
    parentPort?.postMessage({ id: job.id, error: error instanceof Error ? error.message : String(error) });
  }
});
