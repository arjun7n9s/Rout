// Reads and edits the timeline inside a film's HTML. A film is an ordinary page that people, agents and this file all
// change, so an edit touches only the characters it has to: the rest keeps its formatting, comments and quirks.
import type { ClipKind, FilmClip, FilmTimeline, TimelineEdit } from '../../shared/motion';
import { JOINS, tidyShot, type CameraMove, type ShotPlan } from '../../shared/shot';
import { curveOf, readPlan, shifted, tidy, worked, type Span } from './mix';

interface Attr {
  name: string;
  value: string;
  start: number;
  end: number;
}

export interface Tag {
  name: string;
  attrs: Attr[];
  /** Where the element starts, where its opening tag ends, where its closing tag starts, and where it ends. */
  start: number;
  open: number;
  close: number;
  end: number;
  parent: Tag | null;
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

const decode = (text: string): string =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec: string, hex: string, name: string) =>
    dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : (NAMED[name.toLowerCase()] ?? whole),
  );
const encode = (text: string): string => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Every element of a page with its place in the source. Forgiving, as browsers are. */
export function parse(html: string): Tag[] {
  const tags: Tag[] = [];
  const open: Tag[] = [];
  const finish = (tag: Tag, close: number, end: number) => {
    tag.close = close;
    tag.end = end;
  };
  let at = 0;
  while (at < html.length) {
    const lt = html.indexOf('<', at);
    if (lt < 0) {
      break;
    }
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      at = end < 0 ? html.length : end + 3;
      continue;
    }
    const closing = /^<\/([a-z][^\s/>]*)[^>]*>/i.exec(html.slice(lt, lt + 200));
    if (closing) {
      const name = closing[1].toLowerCase();
      const end = lt + closing[0].length;
      const match = open.findLastIndex((tag) => tag.name === name);
      if (match >= 0) {
        for (const tag of open.splice(match)) {
          finish(tag, lt, tag.name === name ? end : lt);
        }
      }
      at = end;
      continue;
    }
    const name = /^<([a-z][^\s/>]*)/i.exec(html.slice(lt, lt + 80));
    if (!name) {
      at = html.startsWith('<!', lt) || html.startsWith('<?', lt) ? (html.indexOf('>', lt) + 1 || html.length) : lt + 1;
      continue;
    }
    const tag: Tag = { name: name[1].toLowerCase(), attrs: [], start: lt, open: 0, close: 0, end: 0, parent: open.at(-1) ?? null };
    let cursor = lt + name[0].length;
    let selfClosed = false;
    while (cursor < html.length) {
      while (/\s/.test(html[cursor] ?? '')) {
        cursor++;
      }
      if (html[cursor] === '>' || cursor >= html.length) {
        cursor++;
        break;
      }
      if (html[cursor] === '/') {
        selfClosed = html[cursor + 1] === '>';
        cursor++;
        continue;
      }
      const start = cursor;
      while (cursor < html.length && !/[\s=>/]/.test(html[cursor])) {
        cursor++;
      }
      const attr: Attr = { name: html.slice(start, cursor).toLowerCase(), value: '', start, end: cursor };
      const equals = /^\s*=\s*/.exec(html.slice(cursor, cursor + 40));
      if (equals) {
        cursor += equals[0].length;
        const quote = html[cursor];
        if (quote === '"' || quote === "'") {
          const end = html.indexOf(quote, cursor + 1);
          const stop = end < 0 ? html.length : end;
          attr.value = decode(html.slice(cursor + 1, stop));
          cursor = stop + 1;
        } else {
          const from = cursor;
          while (cursor < html.length && !/[\s>]/.test(html[cursor])) {
            cursor++;
          }
          attr.value = decode(html.slice(from, cursor));
        }
        attr.end = cursor;
      }
      if (attr.end === start) {
        cursor++;
      } else {
        tag.attrs.push(attr);
      }
    }
    tag.open = cursor;
    tags.push(tag);
    at = cursor;
    const inSvg = tag.name === 'svg' || open.some((parent) => parent.name === 'svg');
    if (VOID.has(tag.name) || (selfClosed && inSvg)) {
      finish(tag, cursor, cursor);
    } else if (RAW.has(tag.name)) {
      const rest = html.slice(cursor);
      const end = rest.search(new RegExp(`</${tag.name}\\s*>`, 'i'));
      const close = end < 0 ? html.length : cursor + end;
      at = end < 0 ? html.length : html.indexOf('>', close) + 1;
      finish(tag, close, at);
    } else {
      open.push(tag);
    }
  }
  for (const tag of open) {
    finish(tag, html.length, html.length);
  }
  return tags;
}

export const attr = (tag: Tag, name: string): string | null => tag.attrs.find((item) => item.name === name)?.value ?? null;

const number = (value: string | null, fallback: number): number => {
  const parsed = value === null || value.trim() === '' ? NaN : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
export const seconds = (value: number): string => String(Math.round(Math.max(0, value) * 1000) / 1000);

/** The element that is the film: it carries the size and the length. */
export function rootOf(tags: Tag[]): Tag | null {
  return tags.find((tag) => attr(tag, 'data-composition-id') !== null) ?? null;
}

export function clipKind(tag: Tag): ClipKind {
  if (attr(tag, 'data-composition-src') !== null) {
    return 'scene';
  }
  return tag.name === 'video' || tag.name === 'audio' ? tag.name : tag.name === 'img' ? 'image' : 'graphic';
}

export const pretty = (text: string): string => {
  const words = text.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Clip';
};

function clipTags(tags: Tag[], root: Tag): Tag[] {
  const found: Tag[] = [];
  for (const tag of tags) {
    if (tag === root || attr(tag, 'data-start') === null) {
      continue;
    }
    // Inside another clip it belongs to that clip; outside the film it doesn't count.
    let parent = tag.parent;
    while (parent && parent !== root && !found.includes(parent)) {
      parent = parent.parent;
    }
    if (parent === root) {
      found.push(tag);
    }
  }
  return found;
}

/** What the mixing desk does with a clip, and what is heard of it. */
function soundOf(tag: Tag): Partial<FilmClip> {
  const mix = readPlan(attr(tag, 'data-rout-mix'));
  const curve = curveOf(attr(tag, 'data-automation'));
  const [fadeIn, fadeOut] = ['data-fade-in', 'data-fade-out'].map((name) => number(attr(tag, name), 0));
  return { ...(mix ? { mix } : {}), ...(curve.length ? { curve } : {}), ...(fadeIn > 0 ? { fadeIn } : {}), ...(fadeOut > 0 ? { fadeOut } : {}) };
}

/** What was set on a clip for its camera, its colours, and how it comes in. */
function shotOf(tag: Tag): ShotPlan | null {
  try {
    const plan = JSON.parse(attr(tag, 'data-shot') ?? 'null') as ShotPlan | null;
    return plan && typeof plan === 'object' ? tidyShot(plan) : null;
  } catch {
    return null;
  }
}

const written = (plan: ShotPlan): string | null => {
  const tidied = tidyShot(plan);
  return tidied && JSON.stringify(tidied);
};

/** Seconds of a file the page doesn't give a length for: a scene's own length, a song's. */
export type LengthOf = (src: string, kind: ClipKind) => number | null;

export function readTimeline(html: string, lengthOf: LengthOf = () => null): FilmTimeline | null {
  const tags = parse(html);
  const root = rootOf(tags);
  if (!root) {
    return null;
  }
  const scripts = tags.filter((tag) => tag.name === 'script' && attr(tag, 'src') === null).map((tag) => html.slice(tag.open, tag.close)).join('\n');
  const rows = clipTags(tags, root).map((tag, index) => {
    const kind = clipKind(tag);
    const src = attr(tag, 'data-composition-src') ?? attr(tag, 'src') ?? undefined;
    const id = attr(tag, 'id') ?? attr(tag, 'data-composition-id') ?? `${kind}-${index + 1}`;
    const rate = Math.min(10, Math.max(0.1, number(attr(tag, 'data-playback-rate'), 1)));
    const from = number(attr(tag, kind === 'scene' ? 'data-playback-start' : 'data-media-start'), 0);
    const whole = src ? lengthOf(src, kind) : null;
    const duration = number(attr(tag, 'data-duration'), whole !== null ? Math.max(0, whole - from) / rate : kind === 'image' ? 3 : 0);
    // A script that names the clip animates it on the film's clock, so its time can't change by itself.
    const shot = kind === 'audio' ? null : shotOf(tag);
    const animated = kind !== 'scene' && kind !== 'audio' && new RegExp(`#${id.replace(/[^\w-]/g, '\\$&')}(?![\\w-])`).test(scripts);
    const clip: FilmClip = {
      id,
      name: attr(tag, 'data-label') ?? pretty(attr(tag, 'id') ?? src?.split('/').pop() ?? id),
      kind,
      start: 0,
      duration,
      lane: Math.trunc(number(attr(tag, 'data-track-index'), 0)),
      ...(src ? { src } : {}),
      from,
      rate,
      volume: tag.name === 'video' && attr(tag, 'data-has-audio') !== 'true' ? 0 : number(attr(tag, 'data-volume'), 1),
      ...(kind === 'audio' || kind === 'video' ? soundOf(tag) : {}),
      hidden: attr(tag, 'data-hidden') !== null && attr(tag, 'data-hidden') !== 'false',
      movable: attr(tag, 'id') !== null && kind !== 'graphic' && !animated,
      ...(shot ? { shot } : {}),
    };
    return { clip, start: attr(tag, 'data-start') ?? '0' };
  });
  // "intro + 0.5" starts half a second after the clip called intro ends.
  const settle = (row: (typeof rows)[number], seen: string[]): number => {
    const plain = Number(row.start);
    if (row.start.trim() !== '' && Number.isFinite(plain)) {
      return Math.max(0, plain);
    }
    const [, id, sign, by] = /^\s*([\w-]+?)\s*(?:\s([+-])\s*([\d.]+))?\s*$/.exec(row.start) ?? [];
    const other = rows.find((item) => item.clip.id === id);
    if (!other || seen.includes(id)) {
      return 0;
    }
    return Math.max(0, settle(other, [...seen, id]) + other.clip.duration + (sign === '-' ? -1 : 1) * Number(by ?? 0));
  };
  for (const row of rows) {
    row.clip.start = Math.round(settle(row, [row.clip.id]) * 1000) / 1000;
  }
  const clips = rows.map((row) => row.clip);
  const last = Math.max(0, ...clips.map((clip) => clip.start + clip.duration));
  return {
    width: number(attr(root, 'data-width'), 1920),
    height: number(attr(root, 'data-height'), 1080),
    duration: number(attr(root, 'data-duration'), last),
    clips,
  };
}

/** Changes attributes of one element. Null takes one away. */
function setAttrs(html: string, tag: Tag, changes: Record<string, string | null>): string {
  const cuts: Array<{ start: number; end: number; text: string }> = [];
  let extra = '';
  for (const [name, value] of Object.entries(changes)) {
    const old = tag.attrs.find((item) => item.name === name);
    if (value === null) {
      if (old) {
        cuts.push({ start: old.start - (/\s/.test(html[old.start - 1]) ? 1 : 0), end: old.end, text: '' });
      }
    } else if (old) {
      cuts.push({ start: old.start, end: old.end, text: `${name}="${encode(value)}"` });
    } else {
      extra += ` ${name}="${encode(value)}"`;
    }
  }
  if (extra) {
    const last = tag.attrs.at(-1)?.end ?? tag.start + 1 + tag.name.length;
    cuts.push({ start: last, end: last, text: extra });
  }
  return cuts.sort((a, b) => b.start - a.start || b.end - a.end).reduce((text, cut) => text.slice(0, cut.start) + cut.text + text.slice(cut.end), html);
}

function find(html: string, id: string): Tag {
  const tags = parse(html);
  const root = rootOf(tags);
  const tag = root && clipTags(tags, root).find((item) => attr(item, 'id') === id);
  if (!tag) {
    throw new Error(`Nothing on the timeline is called "${id}".`);
  }
  return tag;
}

export function kindOfFile(src: string): ClipKind | null {
  if (/\.html?$/i.test(src)) {
    return 'scene';
  }
  if (/\.(mp4|webm|mov|m4v|mkv)$/i.test(src)) {
    return 'video';
  }
  if (/\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(src)) {
    return 'audio';
  }
  return /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(src) ? 'image' : null;
}

function freeId(html: string, wanted: string): string {
  const used = new Set(parse(html).map((tag) => attr(tag, 'id')));
  const base = wanted.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^(\d)/, 'c$1') || 'clip';
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    if (!used.has(id)) {
      return id;
    }
  }
}

/** The lowest lane at or above `from` that is free for the whole of the clip. */
function freeLane(clips: FilmClip[], from: number, start: number, end: number): number {
  for (let lane = from; ; lane++) {
    if (clips.every((clip) => clip.lane !== lane || clip.start >= end - 0.001 || clip.start + clip.duration <= start + 0.001)) {
      return lane;
    }
  }
}

function addClip(html: string, edit: Extract<TimelineEdit, { op: 'add' }>, lengthOf: LengthOf, sounds: (src: string) => boolean): string {
  const kind = kindOfFile(edit.src);
  const film = readTimeline(html, lengthOf);
  const root = rootOf(parse(html));
  if (!kind || !film || !root) {
    throw new Error(kind ? 'This page has no film in it.' : `Don't know how to put "${edit.src}" on the timeline.`);
  }
  const name = edit.src.split('/').pop() ?? edit.src;
  // A scene's place on the timeline, its page and its animation all go by one name.
  const id = kind === 'scene' ? name.replace(/\.html?$/i, '') : freeId(html, edit.id ?? name);
  if (kind === 'scene' && film.clips.some((clip) => clip.id === id)) {
    throw new Error(`The scene "${id}" is on the timeline already.`);
  }
  const from = edit.from ?? 0;
  const duration = edit.duration ?? Math.max(0.1, (lengthOf(edit.src, kind) ?? 3 + from) - from);
  const lanes = film.clips.filter((clip) => (kind === 'audio') === (clip.kind === 'audio')).map((clip) => clip.lane);
  const lowest = lanes.length ? Math.min(...lanes) : kind === 'audio' ? Math.max(9, ...film.clips.map((clip) => clip.lane + 1)) : 0;
  const lane = edit.lane ?? freeLane(film.clips, lowest, edit.start, edit.start + duration);
  const times = `${edit.name ? `data-label="${encode(edit.name)}" ` : ''}data-start="${seconds(edit.start)}" data-duration="${seconds(duration)}" data-track-index="${lane}"`;
  const start = from ? ` data-media-start="${seconds(from)}"` : '';
  const fill = `position:absolute;left:0;top:0;width:${film.width}px;height:${film.height}px;object-fit:cover`;
  const src = encode(edit.src);
  const markup = {
    scene: `<div id="${id}" data-composition-id="${id}" data-composition-src="${src}" ${times} data-width="${film.width}" data-height="${film.height}"></div>`,
    video: `<video id="${id}" class="clip" src="${src}" ${times}${start} playsinline ${sounds(edit.src) ? `data-has-audio="true" data-volume="${edit.volume ?? 1}"` : 'muted'} style="${fill}"></video>`,
    image: `<img id="${id}" class="clip" src="${src}" ${times} style="${fill}">`,
    audio: `<audio id="${id}" src="${src}" ${times}${start} data-volume="${edit.volume ?? 1}"></audio>`,
    graphic: '',
  }[kind];
  const before = html.slice(0, root.close).replace(/\s*$/, '');
  return `${before}\n  ${markup}\n${html.slice(root.close)}`;
}

/** Takes an element out of its line and puts it, as it is, in front of or behind another. */
function carried(html: string, tag: Tag, beside: Tag, side: 'before' | 'after'): string {
  const lineOf = (one: Tag): number => /\n[ \t]*$/.exec(html.slice(0, one.start))?.index ?? one.start;
  const from = lineOf(tag);
  const piece = html.slice(from, tag.end);
  const to = side === 'after' ? beside.end : lineOf(beside);
  return to > from ? html.slice(0, from) + html.slice(tag.end, to) + piece + html.slice(to) : html.slice(0, to) + piece + html.slice(to, from) + html.slice(tag.end);
}

/** On the timeline a higher lane lies on top. In a page, what comes later does. So a clip that got another lane goes to where that is true. */
function stacked(html: string, id: string): string {
  const tags = parse(html);
  const root = rootOf(tags);
  const pictures = root ? clipTags(tags, root).filter((tag) => clipKind(tag) !== 'audio') : [];
  const own = pictures.find((tag) => attr(tag, 'id') === id);
  if (!own) {
    return html;
  }
  const lane = (tag: Tag): number => Math.trunc(number(attr(tag, 'data-track-index'), 0));
  const under = pictures.findLast((tag) => lane(tag) < lane(own));
  const over = pictures.find((tag) => lane(tag) > lane(own));
  if (under && under.start > own.start) {
    return carried(html, own, under, 'after');
  }
  return over && over.start < own.start && (!under || under.start < over.start) ? carried(html, own, over, 'before') : html;
}

/** Changes what is set on a clip. The kit plays it, and has to be asked to at the end of the page. */
function withShot(html: string, id: string, change: (plan: ShotPlan) => ShotPlan): string {
  const tag = find(html, id);
  const plan = written(change(shotOf(tag) ?? {}));
  const next = setAttrs(html, tag, { 'data-shot': plan });
  if (!plan || /\bkit\.shots\(/.test(next)) {
    return next;
  }
  const kit = /\bkit\.js\b/.test(next) ? '' : '<script src="assets/vendor/kit.js"></script>\n';
  const end = next.search(/<\/body\s*>/i);
  const at = end < 0 ? next.length : end;
  return `${next.slice(0, at)}${kit}<script>window.kit.shots();</script>\n${next.slice(at)}`;
}

/** Shorter than this nobody sees that it's more than a cut. */
const SHORTEST = 0.12;

/** Has a clip come in over the one before. For that both go on a little beyond the cut. A plain cut puts them back to it. */
function joined(html: string, edit: Extract<TimelineEdit, { op: 'join' }>, clip: FilmClip, lengthOf: LengthOf): string {
  const before = (readTimeline(html, lengthOf)?.clips ?? [])
    .filter((one) => one.id !== clip.id && one.lane === clip.lane && one.kind !== 'audio' && one.start < clip.start - 0.001 && one.start + one.duration > clip.start - 0.05)
    .sort((a, b) => b.start - a.start)[0];
  if (!before) {
    throw new Error(`Nothing ends where "${clip.name}" begins. Two clips have to touch before one can become the other.`);
  }
  if (!before.movable) {
    throw new Error(`"${before.name}" is animated by the film's own script. Ask for this in words.`);
  }
  const over = Math.max(0, before.start + before.duration - clip.start);
  const cut = clip.start + over / 2;
  let [tail, head] = [0, 0];
  if (edit.how) {
    if (!(edit.how in JOINS)) {
      throw new Error(`There is no "${edit.how as string}". There is ${Object.keys(JOINS).join(', ')}.`);
    }
    // What the files have beyond the cut. A still picture has as much as one wants.
    const whole = before.src ? lengthOf(before.src, before.kind) : null;
    const left = before.kind === 'image' ? Infinity : whole === null ? 0 : (whole - before.from) / before.rate - (cut - before.start);
    const right = clip.kind === 'image' ? Infinity : clip.from / clip.rate + cut - clip.start;
    const wanted = Math.min(edit.seconds ?? (over > SHORTEST ? over : JOINS[edit.how].seconds), (cut - before.start) * 1.6, (clip.start + clip.duration - cut) * 1.6);
    tail = Math.max(0, Math.min(left, wanted / 2));
    head = Math.max(0, Math.min(right, wanted - tail));
    tail = Math.max(0, Math.min(left, wanted - head));
    if (tail + head < SHORTEST) {
      throw new Error(`Neither "${before.name}" nor "${clip.name}" has anything left beyond the cut. Pull one of them a bit shorter there, then they can go into each other.`);
    }
  }
  const [end, start, seconds_] = [cut + tail, cut - head, tail + head];
  const inPoint = clip.kind === 'scene' ? 'data-playback-start' : 'data-media-start';
  const sounds = (one: FilmClip): boolean => one.kind === 'video' && one.volume > 0;
  let next = setAttrs(html, find(html, before.id), {
    'data-duration': seconds(end - before.start),
    ...planned(before, 0, end - before.start),
    ...(sounds(before) ? { 'data-fade-out': seconds(Math.max(0.1, seconds_)) } : {}),
  });
  next = setAttrs(next, find(next, clip.id), {
    'data-start': seconds(start),
    'data-duration': seconds(clip.start + clip.duration - start),
    ...(clip.kind === 'image' ? {} : { [inPoint]: seconds(clip.from + (start - clip.start) * clip.rate) }),
    ...planned(clip, start - clip.start, clip.start + clip.duration - start),
    ...(sounds(clip) ? { 'data-fade-in': seconds(Math.max(0.1, seconds_)) } : {}),
  });
  // Whoever comes in has to lie on top.
  const [a, b] = [find(next, before.id), find(next, clip.id)];
  next = b.start < a.start ? carried(next, b, a, 'after') : next;
  return withShot(next, clip.id, ({ join: _join, ...plan }) => ({ ...plan, ...(edit.how ? { join: { how: edit.how, ...(edit.dir ? { dir: edit.dir } : {}) } } : {}) }));
}

/** What the desk was told to do with a clip, after its beginning moved or its end did. */
function planned(clip: FilmClip, by: number, length: number): Record<string, string | null> {
  const plan = clip.mix && shifted(clip.mix, by, length);
  return clip.mix ? { 'data-rout-mix': plan ? JSON.stringify(plan) : null, ...(plan ? {} : { 'data-automation': null, 'data-fx-chain': null }) } : {};
}

/** Works out again what every sound with a plan does. Who speaks when may have changed, and the music makes room for that. */
export function remix(html: string, lengthOf: LengthOf, speech: (src: string) => Span[]): string {
  const clips = readTimeline(html, lengthOf)?.clips ?? [];
  const spoken = clips
    .filter((clip) => clip.src && !clip.hidden && clip.volume > 0 && (clip.kind === 'audio' || clip.kind === 'video') && (clip.mix?.role ?? 'voice') === 'voice')
    .flatMap((clip) =>
      speech(clip.src as string).flatMap(([start, end]): Span[] => {
        const [from, to] = [Math.max(start, clip.from), Math.min(end, clip.from + clip.duration * clip.rate)];
        return to > from ? [[clip.start + (from - clip.from) / clip.rate, clip.start + (to - clip.from) / clip.rate]] : [];
      }),
    );
  return clips.reduce((page, clip) => {
    if (!clip.mix) {
      return page;
    }
    const near = spoken.filter(([start, end]) => end > clip.start && start < clip.start + clip.duration).map(([start, end]): Span => [start - clip.start, end - clip.start]);
    const { automation, chain } = worked(clip.mix, clip.duration, near);
    return setAttrs(page, find(page, clip.id), { 'data-automation': automation, 'data-fx-chain': chain });
  }, html);
}

/** A page with the sound of a film and no picture, to write it by itself. `heard` picks who is in it. */
export function onlySound(html: string, heard: (clip: FilmClip) => boolean): string {
  const root = rootOf(parse(html));
  const film = readTimeline(html);
  if (!root || !film) {
    throw new Error('index.html has no film in it.');
  }
  const name = attr(root, 'data-composition-id') ?? 'main';
  const KEPT = ['data-track-index', 'data-media-start', 'data-playback-rate', 'data-volume', 'data-fade-in', 'data-fade-out', 'data-automation', 'data-fx-chain', 'loop'];
  const clips = film.clips.filter((clip) => (clip.kind === 'audio' || clip.kind === 'video') && clip.src && !clip.hidden && clip.volume > 0 && heard(clip));
  const lines = clips.map((clip) => {
    const tag = find(html, clip.id);
    const kept = KEPT.flatMap((key) => {
      const value = attr(tag, key);
      return value === null ? [] : [value === '' ? key : `${key}="${encode(value)}"`];
    });
    return `  <audio id="${encode(clip.id)}" src="${encode(clip.src as string)}" data-start="${seconds(clip.start)}" data-duration="${seconds(clip.duration)}" ${kept.join(' ')}></audio>`;
  });
  return `<!doctype html>
<html><head><meta charset="utf-8"><script src="assets/vendor/gsap.min.js"></script></head><body>
<div id="root" data-composition-id="${encode(name)}" data-start="0" data-duration="${film.duration}" data-width="64" data-height="36">
${lines.join('\n')}
</div>
<script>window.__timelines = window.__timelines || {}; window.__timelines[${JSON.stringify(name)}] = gsap.timeline({ paused: true });</script>
</body></html>`;
}

/** The same way of the camera, for a clip that begins later in it. */
const going = (move: CameraMove, long: number, later: number): CameraMove => ({ ...move, at: (move.at ?? 0) - later, for: move.for ?? long - (move.at ?? 0) });

const contentEnd = (film: FilmTimeline | null): number => Math.max(0, ...(film?.clips ?? []).map((clip) => clip.start + clip.duration));

/** One change to the timeline. Throws, in words for a person, when it can't be made. */
export function applyEdit(html: string, edit: TimelineEdit, lengthOf: LengthOf = () => null, sounds: (src: string) => boolean = () => true): string {
  const before = readTimeline(html, lengthOf);
  const clip = 'id' in edit && edit.op !== 'add' ? before?.clips.find((item) => item.id === edit.id) : undefined;
  let next = html;
  if (edit.op === 'film') {
    const root = rootOf(parse(html));
    if (!root) {
      throw new Error('This page has no film in it.');
    }
    return setAttrs(html, root, {
      ...(edit.duration ? { 'data-duration': seconds(edit.duration) } : {}),
      ...(edit.width ? { 'data-width': String(Math.round(edit.width)) } : {}),
      ...(edit.height ? { 'data-height': String(Math.round(edit.height)) } : {}),
    });
  }
  if (edit.op === 'add') {
    next = addClip(html, edit, lengthOf, sounds);
    const made = readTimeline(next, lengthOf)?.clips.find((one) => !before?.clips.some((old) => old.id === one.id));
    next = made && made.kind !== 'audio' ? stacked(next, made.id) : next;
  } else {
    const tag = find(html, edit.id);
    if (!clip) {
      throw new Error(`Nothing on the timeline is called "${edit.id}".`);
    }
    if (!clip.movable && edit.op !== 'set' && edit.op !== 'remove' && !(edit.op === 'shot' && !edit.move)) {
      throw new Error(`"${clip.name}" is animated by the film's own script. Moving it means moving its animation as well: ask for that in words.`);
    }
    const inPoint = clip.kind === 'scene' ? 'data-playback-start' : 'data-media-start';
    if (edit.op === 'move') {
      next = setAttrs(html, tag, {
        ...(edit.start !== undefined ? { 'data-start': seconds(edit.start) } : {}),
        ...(edit.lane !== undefined ? { 'data-track-index': String(Math.max(0, Math.trunc(edit.lane))) } : {}),
      });
      next = edit.lane !== undefined && clip.kind !== 'audio' ? stacked(next, edit.id) : next;
    } else if (edit.op === 'trim') {
      const start = Math.max(0, edit.start ?? clip.start);
      const duration = Math.max(0.05, edit.duration ?? clip.start + clip.duration - start);
      const from = clip.from + (start - clip.start) * clip.rate;
      if (from < -0.001 && clip.kind !== 'image') {
        throw new Error(`"${clip.name}" has nothing before that point.`);
      }
      const moved = Math.abs(from - clip.from) > 0.0005 && clip.kind !== 'image';
      next = setAttrs(html, tag, { 'data-start': seconds(start), 'data-duration': seconds(duration), ...(moved ? { [inPoint]: seconds(from) } : {}), ...planned(clip, start - clip.start, duration) });
    } else if (edit.op === 'split') {
      const first = edit.at - clip.start;
      if (clip.kind === 'scene') {
        throw new Error("A scene is one animation, so it can't be cut in two. Trim it, or ask for two scenes.");
      }
      if (first < 0.05 || clip.duration - first < 0.05) {
        throw new Error('There is nothing to split there.');
      }
      const second = setAttrs(html.slice(tag.start, tag.end), parse(html.slice(tag.start, tag.end))[0], {
        id: freeId(html, edit.id),
        'data-start': seconds(edit.at),
        'data-duration': seconds(clip.duration - first),
        ...(clip.kind === 'image' ? {} : { [inPoint]: seconds(clip.from + first * clip.rate) }),
        ...planned(clip, first, clip.duration - first),
        'data-fade-in': null,
        // The camera goes on where it was. How the first part came in is that one's own.
        ...(clip.shot ? { 'data-shot': written({ ...clip.shot, join: undefined, ...(clip.shot.move ? { move: going(clip.shot.move, clip.duration, first) } : {}) }) } : {}),
      });
      const indent = /[^\n]*$/.exec(html.slice(0, tag.start))?.[0].match(/^\s*/)?.[0] ?? '';
      next = setAttrs(`${html.slice(0, tag.end)}\n${indent}${second}${html.slice(tag.end)}`, tag, { 'data-duration': seconds(first), ...planned(clip, 0, first), 'data-fade-out': null, ...(clip.shot?.move ? { 'data-shot': written({ ...clip.shot, move: going(clip.shot.move, clip.duration, 0) }) } : {}) });
    } else if (edit.op === 'remove') {
      const line = /\n[ \t]*$/.exec(html.slice(0, tag.start));
      next = html.slice(0, line ? line.index : tag.start) + html.slice(tag.end);
    } else if (edit.op === 'shot') {
      if (clip.kind === 'audio') {
        throw new Error(`"${clip.name}" is only heard. There is no picture to set anything on.`);
      }
      next = withShot(html, edit.id, (plan) => ({
        ...plan,
        ...(edit.move !== undefined ? { move: edit.move ?? undefined } : {}),
        ...(edit.look !== undefined ? { look: edit.look ?? undefined } : {}),
      }));
    } else if (edit.op === 'join') {
      if (clip.kind === 'audio') {
        throw new Error('Sounds go into each other with fades.');
      }
      next = joined(html, edit, clip, lengthOf);
    } else if (edit.op === 'swap') {
      next = setAttrs(html, tag, {
        src: edit.src,
        [inPoint]: seconds(edit.from),
        'data-playback-rate': null,
        ...(edit.duration ? { 'data-duration': seconds(edit.duration), ...planned(clip, 0, edit.duration) } : {}),
        // What had a sound of its own keeps how loud it was, for a file that has one again.
        ...(tag.name === 'video' ? (sounds(edit.src) ? { 'data-has-audio': 'true', muted: null } : { 'data-has-audio': null, muted: '' }) : {}),
      });
    } else if (edit.op === 'sound') {
      const plan = edit.plan && tidy(edit.plan);
      next = setAttrs(html, tag, { 'data-rout-mix': plan ? JSON.stringify(plan) : null, ...(plan ? {} : { 'data-automation': null, 'data-fx-chain': null }) });
    } else {
      next = setAttrs(html, tag, {
        ...(edit.volume !== undefined ? { 'data-volume': String(Math.round(Math.min(3.98, Math.max(0, edit.volume)) * 100) / 100) } : {}),
        ...(edit.volume !== undefined && tag.name === 'video' && edit.volume > 0 ? { 'data-has-audio': 'true', muted: null } : {}),
        ...(edit.rate !== undefined
          ? { 'data-playback-rate': seconds(edit.rate), 'data-duration': seconds((clip.duration * clip.rate) / Math.min(10, Math.max(0.1, edit.rate))) }
          : {}),
        ...(edit.hidden !== undefined ? { 'data-hidden': edit.hidden ? 'true' : null } : {}),
        ...(edit.name !== undefined ? { 'data-label': edit.name.trim() || null } : {}),
        ...(edit.fadeIn !== undefined ? { 'data-fade-in': edit.fadeIn > 0 ? seconds(edit.fadeIn) : null } : {}),
        ...(edit.fadeOut !== undefined ? { 'data-fade-out': edit.fadeOut > 0 ? seconds(edit.fadeOut) : null } : {}),
      });
    }
  }
  // The film is as long as what's in it, unless someone wanted it otherwise.
  const after = readTimeline(next, lengthOf);
  const end = contentEnd(after);
  const root = rootOf(parse(next));
  const followed = before && (!before.clips.length || Math.abs(before.duration - contentEnd(before)) < 0.05);
  if (after && root && end > 0 && (end > after.duration + 0.0005 || (followed && end < after.duration - 0.0005))) {
    next = setAttrs(next, root, { 'data-duration': seconds(end) });
  }
  return next;
}

/** The film's page with one scene on it and nothing else: to try a scene before it's in the film. */
export function onlyScene(html: string, src: string, length: number): string {
  const root = rootOf(parse(html));
  if (!root) {
    throw new Error('index.html has no film in it.');
  }
  const id = (src.split('/').pop() ?? src).replace(/\.html?$/i, '');
  const film = attr(root, 'data-composition-id') ?? 'main';
  const size = ['data-width', 'data-height'].map((name) => `${name}="${attr(root, name) ?? ''}"`).join(' ');
  const host = `<div id="${encode(id)}" data-composition-id="${encode(id)}" data-composition-src="${encode(src)}" data-start="0" data-duration="${seconds(length)}" data-track-index="0" ${size}></div>`;
  // The film's own script moves things that aren't here now.
  const rest = html.slice(root.close).replace(/<script(?![^>]*\ssrc\s*=)[^>]*>[\s\S]*?<\/script>/gi, '');
  const script = `<script>window.__timelines = window.__timelines || {}; window.__timelines[${JSON.stringify(film)}] = gsap.timeline({ paused: true });</script>`;
  const alone = `${html.slice(0, root.open)}\n  ${host}\n${rest.replace(/<\/body>/i, `${script}\n</body>`)}`;
  return setAttrs(alone, rootOf(parse(alone)) as Tag, { 'data-duration': seconds(length) });
}

/** The words a page shows, to say what a scene is about without drawing it. */
export function wordsIn(html: string, limit = 160): string {
  const tags = parse(html);
  let text = '';
  let at = 0;
  for (const tag of tags) {
    if (RAW.has(tag.name)) {
      text += html.slice(at, tag.start);
      at = Math.max(at, tag.end);
    }
  }
  text += html.slice(at);
  const words = decode(text.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  return words.length > limit ? `${words.slice(0, limit - 1).trimEnd()}…` : words;
}

/** Replaces the text of an element that holds nothing but text. Null when it holds more, or isn't there. */
export function setText(html: string, id: string, text: string): string | null {
  const tag = parse(html).find((item) => attr(item, 'id') === id);
  if (!tag || VOID.has(tag.name) || html.slice(tag.open, tag.close).includes('<')) {
    return null;
  }
  return html.slice(0, tag.open) + text.replace(/&/g, '&amp;').replace(/</g, '&lt;') + html.slice(tag.close);
}
