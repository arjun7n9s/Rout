// Rout's end of the sound worker.
import type { Worker } from 'node:worker_threads';
import type { Score, Track } from './compose';
import type { SoundJob } from './sound-worker';
import createSoundWorker from './sound-worker?nodeWorker';

export interface Made {
  wav: Uint8Array;
  seconds: number;
  lands?: number;
  bpm?: number;
  beats?: number[];
  bars?: number[];
  missed?: Array<{ moment: number; bar: number }>;
  score?: Score;
}

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (made: Made) => void; reject: (error: Error) => void }>();

function ask(job: Omit<Extract<SoundJob, { kind: 'effect' }>, 'id'> | Omit<Extract<SoundJob, { kind: 'track' }>, 'id'> | Omit<Extract<SoundJob, { kind: 'score' }>, 'id'>): Promise<Made> {
  if (!worker) {
    const made = createSoundWorker({});
    made.on('message', (answer: Made & { id: number; error?: string }) => {
      const one = waiting.get(answer.id);
      waiting.delete(answer.id);
      if (answer.error) {
        one?.reject(new Error(answer.error));
      } else {
        one?.resolve(answer);
      }
    });
    made.on('error', (error) => {
      waiting.forEach((one) => one.reject(error instanceof Error ? error : new Error(String(error))));
      waiting.clear();
      worker = null;
    });
    made.unref();
    worker = made;
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker?.postMessage({ ...job, id });
  });
}

export const makeEffect = (name: string, options: { seconds?: number; power?: number; pitch?: number; seed?: number }): Promise<Made> => ask({ kind: 'effect', name, options });
export const makeTrack = (track: Track): Promise<Made> => ask({ kind: 'track', track });
export const playScore = (score: Score, seconds?: number): Promise<Made> => ask({ kind: 'score', score, seconds });
