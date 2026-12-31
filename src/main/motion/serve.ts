// Films run in the window at rout-film://<film>/, sealed off: their scripts are written by agents, so they get their own
// files and nothing else. No network, no other folder, no way to the rest of Rout.
import { net, protocol } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CRAFT_HOST, posterOf, previewPage, roomRoot } from './craft';
import { fontPack } from './engine';
import { motionResources, type Films } from './films';
import { peaks } from './hear';

export const FILM_SCHEME = {
  scheme: 'rout-film',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
};

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

const POLICY = [
  "default-src rout-film: data: blob: 'unsafe-inline'",
  "script-src rout-film: 'unsafe-inline' 'unsafe-eval' blob: data:",
  "connect-src rout-film: data: blob:",
  "frame-src rout-film: data: blob:",
  "form-action 'none'",
].join('; ');

/** The styles for the fonts films can use by name, so the preview has the letters the finished film will have. */
function fontStyles(text: string): string {
  const pack = fontPack();
  if (!pack) {
    return '';
  }
  const names = JSON.parse(readFileSync(join(pack, 'names.json'), 'utf8')) as Record<string, string>;
  const lower = text.toLowerCase();
  let css = '';
  for (const [name, folder] of Object.entries(names)) {
    const faces = join(pack, folder, 'faces.css');
    // A film that brings its own file for a name keeps it.
    if (!lower.includes(name) || new RegExp(`font-family:\\s*["']?${name}["']?\\s*;[^}]*src:`).test(lower) || !existsSync(faces)) {
      continue;
    }
    const title = name.replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
    css += readFileSync(faces, 'utf8').replaceAll('$NAME', title).replace(/url\("([^"]+)"\)/g, `url("/__rout/fonts/${folder}/$1")`);
  }
  return css;
}

export function serveFilms(films: Films): void {
  protocol.handle(FILM_SCHEME.scheme, async (request) => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' };
    const missing = () => new Response('Not found', { status: 404, headers });
    try {
      const url = new URL(request.url);
      let rel = decodeURIComponent(url.pathname.replace(/^\/+/, '')) || 'index.html';
      if (url.hostname === CRAFT_HOST) {
        return (await ofCraft(rel, url, headers)) ?? missing();
      }
      const root = films.rootOf(url.hostname);
      if (!root) {
        return missing();
      }
      if (rel.startsWith('__rout/')) {
        return await ownFile(rel.slice(7), url, films, headers);
      }
      // /@<state>/... is the film as it was then: its words from history, its media from the folder.
      const film = films.get(url.hostname);
      const state = /^@([0-9a-f]+)\//.exec(rel);
      if (state) {
        rel = rel.slice(state[0].length) || 'index.html';
      }
      const path = film ? film.path(rel) : join(root, rel);
      if (!film && !rel.startsWith('.rout/')) {
        return missing();
      }
      const type = TYPES[extname(path).toLowerCase()];
      const text = state && film ? await film.past(state[1], rel) : null;
      if (type?.startsWith('text/html')) {
        const html = text ?? (await readFile(path, 'utf8'));
        const words = rel === 'index.html' && film ? html + (await sceneWords(film.root, film.timeline?.clips.map((clip) => clip.src ?? '') ?? [])) : html;
        return new Response(readable(rel === 'index.html' ? dress(html, fontStyles(words)) : html), { headers: { ...headers, 'Content-Type': type, 'Content-Security-Policy': POLICY } });
      }
      if (text !== null) {
        return new Response(text, { headers: { ...headers, 'Content-Type': type ?? 'text/plain; charset=utf-8' } });
      }
      const range = request.headers.get('range');
      const file = await net.fetch(pathToFileURL(path).toString(), range ? { headers: { range } } : undefined);
      const answer = new Headers(file.headers);
      Object.entries({ ...headers, ...(type ? { 'Content-Type': type } : {}) }).forEach(([name, value]) => answer.set(name, value));
      return new Response(file.body, { status: file.status, statusText: file.statusText, headers: answer });
    } catch {
      return missing();
    }
  });
}

/** Rout's techniques, playing: a page for each, and the few files they all use. */
async function ofCraft(rel: string, url: URL, headers: Record<string, string>): Promise<Response | null> {
  if (rel === '__rout/technique') {
    const html = await previewPage(url.searchParams.get('id') ?? '');
    return html ? new Response(readable(dressed(html, fontStyles(html))), { headers: { ...headers, 'Content-Type': TYPES['.html'], 'Content-Security-Policy': POLICY } }) : null;
  }
  if (rel === '__rout/poster') {
    const picture = await posterOf(url.searchParams.get('id') ?? '');
    return picture ? new Response(new Uint8Array(picture), { headers: { ...headers, 'Content-Type': 'image/webp', 'Cache-Control': 'max-age=600' } }) : null;
  }
  const font = /^__rout\/fonts\/([a-z0-9-]+\/[a-z0-9]+\.woff2)$/.exec(rel);
  const pack = fontPack();
  const path = font && pack ? join(pack, font[1]) : /^(stock|assets)\/[\w./-]+$/.test(rel) && !rel.includes('..') ? join(roomRoot(), rel) : null;
  if (!path || !existsSync(path)) {
    return null;
  }
  const file = await net.fetch(pathToFileURL(path).toString());
  const type = font ? 'font/woff2' : (TYPES[extname(path).toLowerCase()] ?? file.headers.get('Content-Type') ?? 'application/octet-stream');
  return new Response(file.body, { status: file.status, headers: { ...headers, 'Content-Type': type } });
}

async function sceneWords(root: string, sources: string[]): Promise<string> {
  const pages = sources.filter((src) => /\.html?$/i.test(src)).map((src) => readFile(join(root, src), 'utf8').catch(() => ''));
  return (await Promise.all(pages)).join('\n');
}

/** Sealed off as it is, a page may not draw even its own pictures on a canvas unless it asks for them this way. */
function readable(html: string): string {
  return html.replace(/<(img|video)(?=\s)(?![^>]*\bcrossorigin\b)/gi, '<$1 crossorigin');
}

/** Adds what the preview needs in front of a film's own scripts: the player's half, fonts, and pointing at things. */
function dress(html: string, fonts: string): string {
  return dressed(html, fonts, '<script src="/__rout/runtime.js"></script><script src="/__rout/preview.js"></script>');
}

function dressed(html: string, fonts: string, more = ''): string {
  const extras = `<style>${fonts}</style>${more}`;
  const head = /<head[^>]*>/i.exec(html);
  const at = head ? head.index + head[0].length : (/<html[^>]*>/i.exec(html)?.[0].length ?? 0);
  return html.slice(0, at) + extras + html.slice(at);
}

async function ownFile(name: string, url: URL, films: Films, headers: Record<string, string>): Promise<Response> {
  if (name === 'runtime.js' || name === 'preview.js') {
    return new Response(await readFile(join(motionResources(), name)), { headers: { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' } });
  }
  const font = /^fonts\/([a-z0-9-]+\/[a-z0-9]+\.woff2)$/.exec(name);
  const pack = fontPack();
  if (font && pack) {
    return new Response(await readFile(join(pack, font[1])), { headers: { ...headers, 'Content-Type': 'font/woff2', 'Cache-Control': 'max-age=86400' } });
  }
  if (name === 'peaks') {
    const film = films.must(url.hostname);
    return Response.json(await peaks(film.path(url.searchParams.get('src') ?? ''), film.own('cache')), { headers });
  }
  return new Response('Not found', { status: 404, headers });
}
