// Things in three dimensions for a studio (kit.stage): built from a script an agent writes, or found somewhere. Rout has
// them pictured from four sides with the names of their parts, so that whoever films them knows what there is to move.
import { app } from 'electron';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { onBench } from './bench';
import type { Film } from './films';
import { getStone, hasStone } from './stones';

export interface Shaped {
  rel: string;
  /** All sizes and places are for a thing whose longest side is 1. Its foot is at 0, 0, 0. */
  size: number[];
  parts: Array<{ name: string; size: number[]; middle: number[] }>;
  notes: string;
  tris: number;
  /** Movements it came with, and what of it was only the ground it was shown on. */
  clips: Array<{ name: string; seconds: number }>;
  left: string[];
}

/** How a thing is painted, as kit.stage says it. */
export interface Painted {
  name: string;
  color?: string;
  colors?: string[];
  lines?: string;
  thick?: number;
}

const stage = (): string => join(app.getAppPath(), 'out', 'stage', 'stage.js');
const scriptOf = (film: Film, name: string): string => film.own('models', `${name}.sculta`);

/** The maker of shapes is three megabytes, so Rout gets it when the first model is wanted. */
async function maker(): Promise<void> {
  if (!hasStone('shapes')) {
    await getStone('shapes');
  }
}

/** The script a model of this film was built from. */
export const scriptFor = (film: Film, name: string): Promise<string> => readFile(scriptOf(film, name), 'utf8').catch(() => '');

export async function build(film: Film, name: string, script: string, picture: string): Promise<Shaped> {
  await maker();
  const rel = `assets/${name}.glb`;
  await mkdir(dirname(film.path(rel)), { recursive: true });
  const made = await onBench<Omit<Shaped, 'rel'>>('model', { stage: stage(), code: script, src: film.path(rel), out: picture });
  await mkdir(dirname(scriptOf(film, name)), { recursive: true });
  await writeFile(scriptOf(film, name), `${script.trim()}\n`);
  await film.credit(rel, 'Built for this film', '');
  return { rel, ...made };
}

const painted = ({ name, color = '', colors = [], lines = '', thick = 2.4 }: Painted): Required<Painted> & { axis: string } => ({ name, color, colors, lines: lines || { ink: '#1b1d22', blueprint: '#e8f3ff' }[name] || '', thick, axis: 'y' });

/** A model that is there already, from outside or from Blender. pieces: taken apart where nothing holds it together. */
export async function show(film: Film, rel: string, picture: string, { pieces = 0 } = {}): Promise<Shaped> {
  if (!/\.(glb|gltf)$/i.test(rel) || !existsSync(film.path(rel))) {
    throw new Error(`${rel || 'That'} is not a model in this film. A model is a .glb or a .gltf file.`);
  }
  return { rel, ...(await onBench<Omit<Shaped, 'rel'>>('model', { stage: stage(), src: film.path(rel), out: picture, pieces })) };
}

/** A drawing of a model for a page without a studio: seen from one side, painted one way, with nothing behind it. */
export async function portray(film: Film, rel: string, name: string, how: { paint?: Painted; turn?: number; tilt?: number; wobble?: number; without?: string[] }): Promise<{ rel: string; width: number; height: number }> {
  if (!/\.(glb|gltf)$/i.test(rel) || !existsSync(film.path(rel))) {
    throw new Error(`${rel || 'That'} is not a model in this film.`);
  }
  const out = film.freeName(`${name}.png`);
  await mkdir(dirname(film.path(out)), { recursive: true });
  const size = await onBench<{ width: number; height: number }>('portrait', { stage: stage(), src: film.path(rel), out: film.path(out), turn: how.turn, tilt: how.tilt, wobble: how.wobble, without: how.without, paint: how.paint && painted(how.paint) });
  const from = film.assets.find((one) => one.path === rel)?.credit;
  await film.credit(out, from ? `Drawn from ${from}` : 'Drawn from a model of this film', '');
  return { rel: out, ...size };
}

/** More about the language of the scripts. */
export async function languageOf(topic: string): Promise<string> {
  await maker();
  return (await onBench<{ words: string }>('about', { topic })).words;
}

export function shapedInWords({ rel, size, parts, notes, tris, clips, left }: Shaped): string {
  const by = (values: number[]): string => values.map((value) => Math.round(value * 100) / 100).join(' × ');
  const name = basename(rel).replace(/\.\w+$/, '').replace(/[^a-z\d]+(\w)/gi, (_, letter: string) => letter.toUpperCase());
  return [
    `${rel}: ${by(size)} wide, high and deep when its longest side is 1${tris ? `, ${tris} triangles` : ''}. In a studio: const ${name} = studio.model('${rel}', { size: 2 });`,
    parts.length > 1 ? `Parts: ${parts.slice(0, 40).map((part) => `${part.name} (${by(part.size)}, middle at ${part.middle.join(', ')})`).join('; ')}${parts.length > 40 ? ` and ${parts.length - 40} more` : ''}.` : 'It is in one piece. pieces: 12 takes it apart where nothing holds it together; look at it that way with pieces.',
    clips?.length ? `It can move by itself: ${clips.slice(0, 12).map(({ name: clip, seconds }) => `"${clip}" (${seconds} s)`).join(', ')}. ${name}.play(0, '${clips[0].name}');` : '',
    left?.length ? `The ground it was shown on was left out (${left.join(', ')}). ground: true keeps it.` : '',
    notes && `Weigh this: ${notes}`,
  ].filter(Boolean).join('\n');
}
