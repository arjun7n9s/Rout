// The fonts films can use by name. They come with the film engine; the preview and the darkroom get the same ones, so
// letters look the same everywhere.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { engineFolder } from './programs';

export function fontPack(): string | null {
  const folder = join(engineFolder(), 'fonts');
  return existsSync(folder) ? folder : null;
}

/** The styles for the ones a text names. Their files are asked for at /__rout/fonts/. */
export function fontStyles(text: string): string {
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

/** The file behind an address like __rout/fonts/inter/0.woff2, or null. */
export function fontFile(address: string): string | null {
  const [, file] = /^__rout\/fonts\/([a-z0-9-]+\/[a-z0-9]+\.woff2)$/.exec(address) ?? [];
  const pack = fontPack();
  return file && pack ? join(pack, file) : null;
}
