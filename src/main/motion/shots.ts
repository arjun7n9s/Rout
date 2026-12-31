// Painted shots. The whole frame is one painting, set, actor and light together, so everything in it stands in the same
// light. Then the same shot is painted again with only the actor moved, only the light changed, or from another camera:
// stop-motion acting, lamps that can be switched, and enough angles to cut, all out of still pictures.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname } from 'node:path';
import { onBench } from './bench';
import type { Film } from './films';
import { paint } from './paint';
import { hasStone, type PainterId } from './stones';

export interface Again {
  name: string;
  /** What is different: how the actor stands now, which light is on, where the camera is. */
  change: string;
  /** Other poses of the same shot it lies between, by name, or pictures of the film. */
  like: string[];
}

export interface ShotOrder {
  name: string;
  prompt: string;
  /** A picture the film has already, instead of painting the first one. */
  from?: string;
  shape?: 'square' | 'wide' | 'tall';
  like: string[];
  poses: Again[];
  lights: Again[];
  angles: Again[];
}

export interface Painting {
  kind: 'shot' | 'pose' | 'light' | 'angle';
  name: string;
  /** From the film's folder, or null when it wasn't made. */
  rel: string | null;
  note: string;
}

/** How every picture of this film is painted. Said once, it goes under each order. */
export const lookOf = (film: Film): Promise<string> => readFile(film.own('look.md'), 'utf8').then((words) => words.trim()).catch(() => '');
export async function keepLook(film: Film, words: string): Promise<void> {
  await mkdir(film.own(), { recursive: true });
  await writeFile(film.own('look.md'), `${words.trim()}\n`);
}

const WHOLE = 'It is one single frame of a film, filled from edge to edge, as large as the image tool allows. No border, no watermark, and no writing that isn\'t asked for above.';
const frame = (prompt: string, look: string): string => [prompt, look, WHOLE].filter(Boolean).join('\n\n');
const pose = (change: string, between: number): string =>
  `reference-1 is a frame of a shot. Paint the next frame of the same shot, as if an animator had moved only the actor between two exposures: the same camera, framing and lens, the same set, light and colours, and every other thing on exactly the same spot, pixel for pixel.${between ? ` The other reference${between > 1 ? 's show' : ' shows'} the same actor in ${between > 1 ? 'other poses' : 'another pose'} of this shot.` : ''}\n\nWhat is different now: ${change}`;
const light = (change: string): string =>
  `reference-1 is a frame of a shot. Paint the same frame once more. Nobody and nothing has moved, not by a pixel: the same camera, framing, set, actor and pose. Only the light is different: ${change}\n\nWhat no light reaches is black.`;
const angle = (view: string): string =>
  `reference-1 is a frame of a film. Paint the same moment as a second camera sees it: the same people with the same faces and clothes, the same things, materials and colours, and the same light, still coming from the same places in the room. This camera: ${view}\n\n${WHOLE}`;

/** So many at a time, the others wait their turn. */
function lanes(count: number): <T>(work: () => Promise<T>) => Promise<T> {
  const waiting: Array<() => void> = [];
  let busy = 0;
  return async (work) => {
    if (busy >= count) {
      await new Promise<void>((go) => waiting.push(go));
    } else {
      busy++;
    }
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) {
        next();
      } else {
        busy--;
      }
    }
  };
}

export type InLane = ReturnType<typeof lanes>;
export const paintingLanes = (): InLane => lanes(4);

/** Paints a shot with everything that belongs to it. onPainting starts a step in the chat and gives back its end. */
export async function paintShot(
  film: Film,
  order: ShotOrder,
  { by, look, inLane, signal, onPainting }: { by?: PainterId; look: string; inLane: InLane; signal: AbortSignal; onPainting: (title: string) => (painting: Painting, by: string) => Promise<void> },
): Promise<Painting[]> {
  const made: Painting[] = [];
  const spoken = (name: string): string => name.replace(/[-_]+/g, ' ');
  const work = async (kind: Painting['kind'], name: string, title: string, prompt: string, like: string[], finish: (raw: string) => Promise<{ rel: string; note: string }>): Promise<string | null> =>
    inLane(async () => {
      if (signal.aborted) {
        return null;
      }
      const end = onPainting(title);
      const painting: Painting = { kind, name, rel: null, note: '' };
      let painter = '';
      try {
        const raw = await paint({ prompt, shape: order.shape ?? 'wide', like, by }, film.own('sheets', `${name.replace(/[^\w-]+/g, '-')}-${Date.now().toString(36)}`), signal);
        painter = raw.by;
        Object.assign(painting, await finish(raw.path));
        await rm(raw.path, { force: true });
        await film.credit(painting.rel as string, `Made for this film with ${raw.by}`, '');
      } catch (error) {
        painting.note = error instanceof Error ? error.message : String(error);
      }
      made.push(painting);
      await end(painting, painter);
      return painting.rel;
    });
  /** How far away everything is: what lamps, smoke and focus go by. */
  const measured = async (rel: string): Promise<void> => {
    if (hasStone('depth')) {
      await onBench('depth', { src: film.path(rel), out: film.path(rel.replace(/\.\w+$/, '-depth.webp')) }).catch((error) => console.error('Could not measure the depth', error));
    }
  };
  const place = async (raw: string, name: string): Promise<string> => {
    const rel = film.freeName(`${name}${extname(raw)}`);
    await mkdir(dirname(film.path(rel)), { recursive: true });
    await rename(raw, film.path(rel));
    return rel;
  };

  const first = order.from ?? (await work('shot', order.name, `Painting ${spoken(order.name)}`, frame(order.prompt, look), order.like, async (raw) => {
    const rel = await place(raw, order.name);
    await measured(rel);
    return { rel, note: '' };
  }));
  if (!first) {
    return made;
  }
  const base = film.path(first);
  const known = new Map<string, Promise<string | null>>();
  const reference = async (like: string[]): Promise<string[]> => {
    const paths = await Promise.all(like.map((one) => known.get(one) ?? Promise.resolve(one)));
    return [base, ...paths.filter((rel): rel is string => Boolean(rel)).map((rel) => film.path(rel))].slice(0, 4);
  };
  for (const { name, change, like } of order.poses) {
    known.set(name, (async () => {
      const references = await reference(like.filter((one) => one !== name));
      return work('pose', name, `Moving the actor: ${spoken(name)}`, pose(change, references.length - 1), references, async (raw) => {
        const rel = film.freeName(`${name}.png`);
        const { moved } = await onBench<{ moved: number }>('hold', { first: base, src: raw, out: film.path(rel) });
        const share = Math.round(moved * 100);
        return { rel, note: moved > 0.62 ? `${share}% of the picture changed: that is hardly the same shot any more, look at it` : moved < 0.004 ? 'hardly anything moved: say more clearly what is different' : `${share}% moved` };
      });
    })());
  }
  for (const { name, change } of order.lights) {
    known.set(name, work('light', name, `Changing the light: ${spoken(name)}`, light(change), [base], async (raw) => {
      const rel = film.freeName(`${name}.png`);
      const { same } = await onBench<{ same: number }>('lies', { first: base, src: raw, out: film.path(rel) });
      return { rel, note: same < 0.72 ? 'things moved between the two, so a slow change of light would show double edges: cut to it, or have it painted again' : '' };
    }));
  }
  for (const { name, change } of order.angles) {
    known.set(name, work('angle', name, `Another camera: ${spoken(name)}`, angle(change), [base], async (raw) => {
      const rel = await place(raw, name);
      await measured(rel);
      return { rel, note: '' };
    }));
  }
  await Promise.all(known.values());
  return made;
}

/** What the agent hears: the files, and the box they go into. */
export function shotInWords(order: ShotOrder, made: Painting[]): string {
  const first = order.from ?? made.find((one) => one.kind === 'shot')?.rel;
  if (!first) {
    return `${order.name} wasn't painted: ${made[0]?.note || 'stopped'}`;
  }
  const own = made.filter((one) => (one.kind === 'pose' || one.kind === 'light') && one.rel);
  const depth = first.replace(/\.\w+$/, '-depth.webp');
  const pictures = [first, ...own.map((one) => one.rel as string), ...(hasStone('depth') ? [depth] : [])];
  const lines = [`${order.name}: <div id="…" class="kit-shot">${pictures.map((rel) => `<img src="${rel}">`).join('')}</div>`];
  const say = (kind: Painting['kind'], title: string): void => {
    const list = made.filter((one) => one.kind === kind);
    if (list.length) {
      lines.push(`  ${title}: ${list.map((one) => (one.rel ? `${one.rel.replace(/^assets\/|\.\w+$/g, '')}${one.note ? ` (${one.note})` : ''}` : `${one.name} wasn't painted (${one.note})`)).join(', ')}`);
    }
  };
  say('pose', 'poses');
  say('light', 'lights');
  const angles = made.filter((one) => one.kind === 'angle');
  if (angles.length) {
    lines.push(`  other cameras, each a shot of its own: ${angles.map((one) => (one.rel ? one.rel : `${one.name} wasn't painted (${one.note})`)).join(', ')}`);
  }
  return lines.join('\n');
}
