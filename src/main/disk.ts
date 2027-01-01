// Files from the disk over Rout's own addresses. To wind a video, a player asks for a part of its file, and it only believes
// it got one when the answer says so. What Electron answers for a file doesn't: it sends the part and calls it the whole.
import { net } from 'electron';
import { stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

/** The first and the last byte somebody wants, or nothing when they want it all. */
export function partOf(range: string | null, size: number): [number, number] | 'none' | null {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(range?.trim() ?? '') ?? [];
  if (!first && !last) {
    return null;
  }
  // "-500" are the last 500 bytes.
  const from = first ? Number(first) : Math.max(0, size - Number(last));
  const to = first && last ? Math.min(size - 1, Number(last)) : size - 1;
  return from > to ? 'none' : [from, to];
}

export async function fromDisk(path: string, request: Request): Promise<Response> {
  const { size } = await stat(path);
  const part = partOf(request.headers.get('range'), size);
  if (part === 'none') {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  const file = await net.fetch(pathToFileURL(path).toString(), part ? { headers: { range: `bytes=${part[0]}-${part[1]}` } } : undefined);
  const headers = new Headers(file.headers);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Length', String(part ? part[1] - part[0] + 1 : size));
  if (part) {
    headers.set('Content-Range', `bytes ${part[0]}-${part[1]}/${size}`);
  }
  return new Response(file.body, { status: part ? 206 : file.status, headers });
}
