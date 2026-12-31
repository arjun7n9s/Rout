// Goes through one clip away from the main process: FFmpeg reads it small and quick, sift.ts looks at every frame.
import { spawn } from 'node:child_process';
import { parentPort } from 'node:worker_threads';
import { FRAME, Looker, RATE, SIZE } from './sift';

parentPort?.once('message', ({ program, path, hide }: { program: string; path: string; hide: boolean }) => {
  const looker = new Looker();
  const child = spawn(program, ['-v', 'error', '-nostdin', '-i', path, '-an', '-sn', '-vf', `fps=${RATE},scale=${SIZE.width}:${SIZE.height}:flags=area:out_range=pc,format=yuv420p`, '-f', 'rawvideo', '-'], { windowsHide: hide, stdio: ['ignore', 'pipe', 'pipe'] });
  const frame = Buffer.alloc(FRAME);
  let filled = 0;
  let frames = 0;
  let words = '';
  child.stdout.on('data', (data: Buffer) => {
    for (let at = 0; at < data.length; ) {
      const much = Math.min(FRAME - filled, data.length - at);
      data.copy(frame, filled, at, at + much);
      filled += much;
      at += much;
      if (filled === FRAME) {
        looker.take(frame);
        filled = 0;
        frames++;
      }
    }
  });
  child.stderr.on('data', (data: Buffer) => {
    words = (words + data.toString('utf8')).slice(-300);
  });
  child.once('error', (error) => parentPort?.postMessage({ error: error.message }));
  child.once('close', () => parentPort?.postMessage(frames > 1 ? { survey: looker.done() } : { error: words || 'It has no moving picture.' }));
});
