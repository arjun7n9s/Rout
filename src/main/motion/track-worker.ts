// Follows things through videos away from the main process: it takes some seconds of arithmetic.
import { parentPort } from 'node:worker_threads';
import { follow, type Frames } from './tracker';

parentPort?.on('message', ({ frames, start, box }: { frames: Frames; start: number; box: [number, number, number, number] }) => {
  try {
    parentPort?.postMessage({ path: follow(frames, start, box) });
  } catch (error) {
    parentPort?.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
});
