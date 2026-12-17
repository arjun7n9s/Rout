// Which viewer the IDE uses for a file, from its extension. Text files without one open in the code editor.

export type ViewKind = 'markdown' | 'image' | 'svg' | 'pdf' | 'video' | 'audio' | 'model' | 'csv' | 'html' | 'font';

const KINDS: Record<string, ViewKind> = {
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  bmp: 'image',
  ico: 'image',
  avif: 'image',
  apng: 'image',
  svg: 'svg',
  pdf: 'pdf',
  mp4: 'video',
  webm: 'video',
  mov: 'video',
  m4v: 'video',
  ogv: 'video',
  mp3: 'audio',
  wav: 'audio',
  ogg: 'audio',
  oga: 'audio',
  flac: 'audio',
  m4a: 'audio',
  aac: 'audio',
  opus: 'audio',
  stl: 'model',
  obj: 'model',
  ply: 'model',
  glb: 'model',
  gltf: 'model',
  '3mf': 'model',
  fbx: 'model',
  step: 'model',
  stp: 'model',
  iges: 'model',
  igs: 'model',
  brep: 'model',
  brp: 'model',
  csv: 'csv',
  tsv: 'csv',
  html: 'html',
  htm: 'html',
  ttf: 'font',
  otf: 'font',
  woff: 'font',
  woff2: 'font',
};

export function extensionOf(path: string): string {
  const name = path.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function viewKind(path: string): ViewKind | null {
  return KINDS[extensionOf(path)] ?? null;
}

/** Kinds that are text underneath: they have both a preview and the code editor. */
export function hasCodeView(kind: ViewKind | null): boolean {
  return kind === 'markdown' || kind === 'svg' || kind === 'csv' || kind === 'html';
}

/** What a file shows first: a preview for documents and data, the code for pages you'd be editing. */
export function defaultView(kind: ViewKind | null): 'preview' | 'code' {
  return kind && kind !== 'html' ? 'preview' : 'code';
}

/** A file inside one of your folders, as Rout's page can load it (served by the main process, folders only). */
export function fileUrl(root: string, rel: string): string {
  return `rout-file://folder/${encodeURIComponent(root)}/${rel.split('/').map(encodeURIComponent).join('/')}`;
}

/** Resolves a relative path against a directory inside the folder ('' is the folder itself). */
export function joinRel(dir: string, path: string): string {
  const parts = dir ? dir.split('/') : [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..') {
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join('/');
}

export function dirOf(rel: string): string {
  const index = rel.lastIndexOf('/');
  return index >= 0 ? rel.slice(0, index) : '';
}

export function formatBytes(size: number): string {
  if (size < 1024) {
    return `${size} B`;
  }
  const units = ['KB', 'MB', 'GB'];
  let value = size / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}
