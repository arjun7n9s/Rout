// What a film is made of: things one could touch, the real thing, or drawn lines and type. Left alone, every machine that
// makes films draws: thin lines on an empty ground, small type, a headline top left. It is quick to write, and nobody watches
// it. This counts the seconds, in the plan and in the film, and says what stands on the table instead.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { BoardShot, FilmTimeline, World } from '../../shared/motion';
import type { Film } from './films';
import { attr, parse, type Tag } from './markup';

/** Where a shot can be, as the storyboard is told. */
export const WORLDS: Record<World, string> = {
  room: 'somewhere with somebody in it: a host who tells it, acts, points, on a sofa, at a blackboard, on a roof',
  lab: 'a dark studio in three dimensions: one thing, large, that opens, turns, shines',
  table: 'a bright studio in one flat colour: balls, blocks, people, keys, coins, a track',
  place: 'the real thing: footage, a photo, old film, or a model under a real sky',
  screen: 'a real interface, near',
  paper: 'clippings, cards and tape on a board',
  burst: 'the whole frame in the loud colour with one cut-out face or thing in it',
  line: 'drawn: a curve, a map, a diagram, a chart',
  word: 'type as the picture, as large as the frame',
};
const STUDIO = new Set<World>(['room', 'lab', 'table']);
const DRAWN = new Set<World>(['line', 'word']);
/** Nobody needs these twice. */
const ONCE = new Set<World>(['burst', 'word', 'place', 'line']);

export const isStudio = (world?: World): boolean => Boolean(world && STUDIO.has(world));

const clock = (value: number): string => String(Math.round(value * 10) / 10);
const lasting = (shots: BoardShot[]): number => shots.reduce((sum, shot) => sum + Math.max(0, shot.to - shot.from), 0);

/** What a plan is made of, and what that means. drawn: the style of the film is a drawn one, so that is how it should be. */
export function aboutWorlds(shots: BoardShot[], nth: (shot: BoardShot) => string, { spoken = false, drawn: meant = false } = {}): string[] {
  const placed = shots.filter(({ world }) => world);
  if (placed.length < shots.length * 0.8) {
    return [`In which world is each shot (world)? ${Object.entries(WORLDS).map(([name, about]) => `${name}: ${about}`).join('. ')}. And what stands in it that one could touch (things): "jet engine, cut open", "two balls on a track". Guide blend says how much of each.`];
  }
  const weak: string[] = [];
  const all = lasting(shots);
  const of = (one: (world?: World) => boolean): BoardShot[] => shots.filter(({ world }) => one(world));
  const drawn = of((world) => Boolean(world && DRAWN.has(world)));
  if (!meant && lasting(drawn) > all * 0.34) {
    weak.push(
      `${clock(lasting(drawn))} of ${clock(all)} s are drawn lines and type (${drawn.slice(0, 6).map(nth).join(', ')}${drawn.length > 6 ? ' …' : ''}). Lines on an empty ground are a slide, whoever draws them; in films people watch to the end they are a quarter at most. What would you put on a table to show it? Glass balls for areas that meet, a track for a race, blocks or coins for amounts, a row of people, the machine itself cut open, the earth with its satellites. Make those shots lab or table, and say their things.`,
    );
  }
  const [studio, real] = [lasting(of(isStudio)), lasting(of((world) => world === 'place' || world === 'paper' || world === 'screen'))];
  if (!meant && spoken && all >= 15 && studio < all * 0.3 && real < all * 0.5) {
    weak.push(`Only ${clock(studio)} of ${clock(all)} s are in the studio. Somebody explains something here: a thing one sees from all sides, that opens, moves, hits another one, does that better than any drawing. Half of the film is a good measure (guide blend).`);
  }
  // One thing in the dark with nothing round it looks expensive for ten seconds. After that it is cold, and every machine does it.
  const dark = lasting(of((world) => world === 'lab'));
  if (!meant && all >= 20 && dark > all * 0.45) {
    weak.push(`${clock(dark)} of ${clock(all)} s are one thing in an empty dark studio (lab). A third is the most people stand: after ten seconds it is cold, and nobody knows where they are. Where does the rest happen? In a room with somebody in it who tells it, draws it, is wrong about it (room: studio.host, studio.board, studio.shape('room'), guide 3d), on a table in one loud flat colour (table), outside under a real sky (place).`);
  }
  const worlds = new Map<World, number>();
  placed.forEach(({ world }) => worlds.set(world as World, (worlds.get(world as World) ?? 0) + 1));
  if (!meant && all >= 20 && worlds.size < 2) {
    weak.push(`All of it is ${[...worlds.keys()][0]}. Leave it once, on purpose, where attention sinks, a little after the middle: another ground, another light, another kind of thing. Then come back.`);
  }
  if (worlds.size > 5) {
    weak.push(`${worlds.size} worlds are a mess: ${[...worlds.keys()].join(', ')}. One is home, a second has a chapter of its own, one or two more come as proof or as a shock.`);
  }
  const alone = [...worlds].filter(([world, times]) => times === 1 && !ONCE.has(world) && shots.length >= 8).map(([world]) => world);
  if (alone.length) {
    weak.push(`${alone.join(' and ')} come${alone.length === 1 ? 's' : ''} only once. That looks like an accident. Give it a chapter of two or three shots, or none.`);
  }
  const bare = shots.filter(({ world, things, pictures }) => world && !DRAWN.has(world) && !things?.length && !pictures?.length);
  if (bare.length > shots.length * 0.25) {
    weak.push(`What stands in ${bare.slice(0, 6).map(nth).join(', ')}? Name it (things), as you would order it: "stopwatch", "GPS satellite", "sixteen people, one of them red".`);
  }
  return weak;
}

/** What a scene is made of, as its page has it. */
export type Made = 'studio' | 'picture' | 'drawn';

const STAGE = /class\s*=\s*["'][^"']*\bkit-stage\b/;
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line']);
/** '#map' on a screen, a card or a device, or made solid. */
const LAID = /\b(?:card|screen|device|solid)\b[^;]{0,300}?['"`]#([a-z][\w-]*)['"`]/gi;
/** What is drawn on a blackboard in there, or comes off it. */
const BOARD = /(\w+)\s*=\s*\w+\.board\(/g;
const WEIGHS: Record<string, number> = { shape: 2, line: 1 };

/**
 * How much a page puts into its studio, and how many shapes it draws itself beside it. What lies on a screen in there is in
 * there. A box counts little, a model much: whoever wants to get around a studio puts one box into it.
 */
export function standsIn(html: string): { things: number; drawn: number } {
  const tags = parse(html);
  const script = tags.flatMap(({ name, open, close }) => (name === 'script' ? [html.slice(open, close)] : [])).join('\n');
  const boards = [...script.matchAll(BOARD)].map(([, name]) => name);
  const chalk = boards.length ? [...script.matchAll(new RegExp(`\\b(?:${boards.join('|')})\\.(?:draw|lift)\\([^;]{0,200}?['"\`]#([a-z][\\w-]*)['"\`]`, 'gi'))] : [];
  const laid = new Set([...script.matchAll(LAID), ...chalk].map(([, id]) => id));
  const lies = (tag: Tag | null): boolean => Boolean(tag && (laid.has(attr(tag, 'id') ?? '') || lies(tag.parent)));
  return {
    things: [...script.matchAll(/\.(model|shape|card|solid|device|clock|globe|field|line|host|board|alive)\(/g)].reduce((sum, [, kind]) => sum + (WEIGHS[kind] ?? 10), 0),
    drawn: tags.filter((tag) => SHAPES.has(tag.name) && !lies(tag)).length,
  };
}

/** A studio as an alibi: next to nothing in it, and the picture drawn over it. */
function pretends(html: string): boolean {
  const { things, drawn } = standsIn(html);
  return STAGE.test(html) && things < 10 && drawn >= 8 && drawn > things * 4;
}

export function madeOf(html: string): Made {
  if (STAGE.test(html) && !pretends(html)) {
    return 'studio';
  }
  return /class\s*=\s*["'][^"']*\bkit-shot\b/.test(html) || /(?:assets|stock)\/(?!vendor\/)[^"'`)\s]+\.(?:jpe?g|png|webp|avif|gif|mp4|webm|mov|m4v)\b/i.test(html) ? 'picture' : 'drawn';
}

/** Seconds of a film in which one sees a studio, a picture, or only something drawn. What lies over something else doesn't count. */
export function sharesOf(timeline: FilmTimeline | null, pages: Map<string, string>): Record<Made, number> {
  const shares = { studio: 0, picture: 0, drawn: 0 };
  const shown = (timeline?.clips ?? []).filter(({ kind, hidden }) => kind !== 'audio' && !hidden).map((clip) => ({ from: clip.start, to: clip.start + clip.duration, made: clip.kind === 'scene' || clip.kind === 'graphic' ? madeOf(pages.get(clip.src ?? '') ?? '') : ('picture' as const) }));
  const step = 0.1;
  for (let at = step / 2; at < (timeline?.duration ?? 0); at += step) {
    const there = new Set(shown.filter(({ from, to }) => at >= from && at < to).map(({ made }) => made));
    const best = (['studio', 'picture', 'drawn'] as const).find((one) => there.has(one));
    if (best) {
      shares[best] += step;
    }
  }
  return shares;
}

/** The shares in words, and whether too much of it is drawn. */
export function aboutShares({ studio, picture, drawn }: Record<Made, number>, { spoken = false, drawn: meant = false } = {}): { line: string; note: string } {
  const all = studio + picture + drawn;
  const line = all ? `Made of: studio ${clock(studio)} s, pictures ${clock(picture)} s, drawn ${clock(drawn)} s.` : '';
  const much = !meant && all >= 12 && drawn > all * 0.4;
  return {
    line,
    note: much ? `${clock(drawn)} of ${clock(all)} s are drawn: lines, shapes and type on a plain ground. That is a slide show, however well it is drawn.${spoken ? ' The voice talks about things, and one sees diagrams of them.' : ''} Build the scenes that matter most again as things in the studio (guide 3d: shapes, models, cuts, fields of dots), from the peak outwards, until no more than a third is drawn.` : '',
  };
}

/**
 * Whether a drawn scene may go into the film at all: not where the plan has a studio, and not when more than a third of the
 * film would be drawn. Said before it is written: once seven such scenes stand, nobody tears them down again.
 */
export function refused(html: string, span: { start: number; seconds: number }, plan: BoardShot[], drawnAlready: number, length: number): string {
  if (madeOf(html) !== 'drawn' || !plan.length) {
    return '';
  }
  const under = plan.filter(({ from, to }) => Math.min(to, span.start + span.seconds) - Math.max(from, span.start) > Math.min(to - from, span.seconds) * 0.5);
  const studio = under.filter(({ world }) => isStudio(world));
  const begin = studio.length ? `\n\n${beginnings(studio, plan)}` : '';
  const how = 'What you have drawn isn\'t lost: give it an id and lay it on something. studio.card(\'#map\', { size: 3, flat: true }) is a map on a table, studio.device(\'phone\', { screen: \'#app\' }) a phone with it, and everything in it goes on moving there. studio.solid(\'#pin\') gives it a thickness, studio.clock has hands that turn. In a studio everything is a thing one could touch: find kind 3d has eighty thousand, studio.shape has balls, blocks, people, coins and keys at once, studio.line and studio.field are signals, waves and paths, studio.globe is the earth, labels stick to parts. Guide 3d has all of it, and scene with from starts from one that moves already: inside-it, connected, who-is-first, how-big, on-the-scales, air-moves.';
  if (studio.length && lasting(studio) >= lasting(under) * 0.4) {
    const things = [...new Set(studio.flatMap((shot) => shot.things ?? []))].slice(0, 5);
    const what = pretends(html) ? `this has a studio with hardly anything in it and ${standsIn(html).drawn} shapes drawn over that: it is a drawing` : 'this is a drawing: lines and type on an empty ground are a slide, however well they are drawn';
    return `Not written. Your storyboard has this in the studio${things.length ? ` with ${things.join(', ')}` : ''}, and ${what}. ${how} ${IN_SO_MANY_WORDS}${begin}`;
  }
  const much = drawnAlready + span.seconds;
  if (length >= 15 && much > length * 0.36) {
    return `Not written. With it ${clock(much)} of ${clock(length)} s would be drawn lines and type, and a third is the most people sit through. Make this one a thing. ${how} ${IN_SO_MANY_WORDS}${begin}`;
  }
  return '';
}

const IN_SO_MANY_WORDS = 'Only if the person asked for a drawn or flat film in so many words, say drawn: true in the storyboard.';

/** A scene that isn't what the storyboard says it is. */
export function astray(made: Made, start: number, seconds: number, plan: BoardShot[]): string {
  const under = plan.filter(({ from, to }) => Math.min(to, start + seconds) - Math.max(from, start) > Math.min(to - from, seconds) * 0.5);
  const wanted = under.filter(({ world }) => (made !== 'studio' && isStudio(world)) || (made === 'drawn' && (world === 'place' || world === 'screen')));
  if (!wanted.length || lasting(wanted) < lasting(under) * 0.4) {
    return '';
  }
  const things = [...new Set(wanted.flatMap((shot) => shot.things ?? []))].slice(0, 5);
  return `The storyboard has this ${isStudio(wanted[0].world) ? 'in the studio' : `as ${wanted[0].world}`}${things.length ? ` with ${things.join(', ')}` : ''}, and here it is ${made === 'drawn' ? 'drawn' : 'a picture'}. Build it as planned${isStudio(wanted[0].world) ? ': <div class="kit-shot kit-stage">, kit.stage, models from find, shapes that are there at once (guide 3d). A canvas or an svg you draw on yourself is a slide, however much is in it' : ''}.`;
}

/** A thing in the dark with no floor to stand on, no wall behind it, no sky over it, and nobody there. */
export function adrift(html: string): boolean {
  if (madeOf(html) !== 'studio') {
    return false;
  }
  const script = parse(html).flatMap(({ name, open, close }) => (name === 'script' ? [html.slice(open, close)] : [])).join('\n');
  const somewhere = /\bsky\s*:|\bground\s*:|\.(?:host|board|alive|field|globe)\(|\.shape\(\s*['"`](?:room|sofa|desk|table|shelf|rug|chair)\b|look\s*:\s*['"`](?:soft|sun)/;
  return !somewhere.test(script);
}

/** How much of a film floats in the dark, in words, when it is too much. */
export function aboutAdrift(scenes: Array<{ name: string; seconds: number; html: string }>): string {
  const all = scenes.reduce((sum, { seconds }) => sum + seconds, 0);
  const off = scenes.filter(({ html }) => adrift(html));
  const much = off.reduce((sum, { seconds }) => sum + seconds, 0);
  return all >= 20 && off.length >= 2 && much > all * 0.5
    ? `${clock(much)} of ${clock(all)} s are things that float in an empty dark room (${off.map(({ name }) => name).join(', ')}). It is clean, and cold: one doesn't know where one is, and there is nobody. Give at least every second of them a place: studio.shape('room', { walls, floor, window }) round it with floor: 'none', a table or a rug under it, a real sky: and ground:, a bright flat colour (look: 'soft'), or somebody who holds it, points at it, is surprised by it (studio.host).`
    : '';
}

export const shortName = (thing: string): string => (/[a-z][\w-]*/i.exec(thing.split(/[,(]/)[0].trim().split(/\s+/).at(-1) ?? '')?.[0] ?? 'thing').toLowerCase().replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

/** The first lines of a studio shot with its own things in it, so that nobody starts with an empty page and draws. */
export function beginnings(shots: BoardShot[], plan = shots): string {
  const first = (['room', 'lab', 'table'] as const).flatMap((world) => shots.flatMap((shot) => (shot.world === world ? [{ shot, i: plan.indexOf(shot) }] : [])).slice(0, 1));
  return first
    .map(({ shot, i }) => {
      if (shot.world === 'room') {
        return [
          `Shot ${i + 1} (room) begins like this:`,
          `<div id="s${i + 1}-room" class="kit-shot kit-stage"></div>`,
          `const room = kit.stage(tl, '#s${i + 1}-room', { look: 'lamp', floor: 'none', back: '#0d0907', paint: 'comic', lines: '#0a0807', brush: 6, turn: -5, tilt: 4, far: 3.8, y: 0.95, lens: 40 });`,
          "room.shape('room', { window: 'none' });",
          "const sofa = room.shape('sofa', { x: 1.1, ry: -12 });",
          'const sam = room.host({ sits: sofa });',
          'const board = room.board({ x: -1.15, z: -0.5, ry: 12 });   // board.draw(at(\'satellite\'), \'#sat\'): an svg of this scene, in chalk',
          'sam.talks({ about: board });   // he acts to every word of this scene; sam.pose(at(\'here\'), \'point\', { to: board }) is what you want from him',
        ].join('\n');
      }
      const room = shot.world === 'lab' ? "look: 'dark', floor: 'gloss', back: '#0a0f1e', turn: -24, tilt: 8, far: 4, y: 0.7" : "look: 'soft', floor: 'matte', back: '#2f5bff', turn: -18, tilt: 12, far: 5, y: 0.8";
      const things = (shot.things?.length ? shot.things : ['ball']).slice(0, 3).map((thing, k) => {
        const name = `${shortName(thing)}${k || /^(room|kit|tl|at)$/.test(shortName(thing)) ? k + 1 : ''}`;
        const file = thing.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
        return `const ${name} = room.model('assets/${file}.glb', { size: 1.4, x: ${k * 1.6} });   // find kind 3d, get. Or room.shape('ball', { size: 1, color })`;
      });
      return [`Shot ${i + 1} (${shot.world}) begins like this:`, `<div id="s${i + 1}-room" class="kit-shot kit-stage"></div>`, `const room = kit.stage(tl, '#s${i + 1}-room', { ${room} });`, ...things, 'room.to(0, { turn: 14, far: \'*=0.85\', seconds: 3, ease: \'power2.out\' });'].join('\n');
    })
    .join('\n\n');
}

/** The plan as it was last drawn. */
export const planOf = (film: Film): Promise<BoardShot[]> => readFile(film.own('board.json'), 'utf8').then((text) => JSON.parse(text) as BoardShot[], () => []);

/** Every scene of the film that isn't what the plan says it is. */
export async function strays(film: Film): Promise<string[]> {
  const plan = await planOf(film);
  if (!plan.length) {
    return [];
  }
  const scenes = (film.timeline?.clips ?? []).filter(({ kind, src, hidden }) => kind === 'scene' && src && !hidden);
  const found = await Promise.all(scenes.map(async ({ src, start, duration }) => {
    const off = astray(madeOf(await readFile(film.path(src as string), 'utf8').catch(() => '')), start, duration, plan);
    return off ? `${src}: ${off}` : '';
  }));
  return found.filter(Boolean);
}

/** How many seconds of the film are scenes that are only drawn, without one of them. */
export async function drawnSeconds(film: Film, without: string): Promise<number> {
  const scenes = (film.timeline?.clips ?? []).filter(({ kind, src, hidden }) => kind === 'scene' && src && src !== without && !hidden);
  const made = await Promise.all(scenes.map(async ({ src, duration }) => (madeOf(await readFile(film.path(src as string), 'utf8').catch(() => '')) === 'drawn' ? duration : 0)));
  return made.reduce((sum, seconds) => sum + seconds, 0);
}

/** The person wanted a drawn film, in so many words. */
export const wantedDrawn = (film: Film): boolean => existsSync(film.own('drawn'));

/** What the film on the timeline is made of. */
export async function sharesIn(film: Film, drawn = wantedDrawn(film)): Promise<{ line: string; note: string }> {
  const sources = [...new Set((film.timeline?.clips ?? []).flatMap(({ src }) => (src && /\.html$/i.test(src) ? [src] : [])))];
  const pages = new Map(await Promise.all(sources.map(async (src): Promise<[string, string]> => [src, await readFile(film.path(src), 'utf8').catch(() => '')])));
  const { line, note } = aboutShares(sharesOf(film.timeline, pages), { spoken: film.spoken.length > 0, drawn });
  const scenes = (film.timeline?.clips ?? []).filter(({ kind, src, hidden }) => kind === 'scene' && src && !hidden);
  return { line, note: note || aboutAdrift(scenes.map(({ id, duration, src }) => ({ name: id, seconds: duration, html: pages.get(src as string) ?? '' }))) };
}
