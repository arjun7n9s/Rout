// What gives a film away as made in a hurry, or by a machine, as far as it can be counted. Every line says where, and what
// would be better. How far the eye has to jump, type too small for a phone, one world from start to end, a trick used three
// times, music over a voice: others look after those (study.ts, reader.ts, board.ts, desk.ts).
import type { FilmTimeline } from '../../shared/motion';
import { JOINS, type JoinKind } from '../../shared/shot';
import type { Film } from './films';
import type { ReadStill } from './reader';
import type { Spoken } from './said';
import type { Pace } from './study';

const clock = (value: number): string => String(Math.round(value * 10) / 10);

/** What a voice says when nobody thought about it. */
const WORN = [
  /in (?:today['’]s|the) (?:fast[- ]paced|digital|modern|ever[- ]changing|ever[- ]evolving) (?:world|age|era|landscape)/gi,
  /let['’]?s dive (?:right )?(?:in|into|deeper)\b|dive right in|without further ado|buckle up|look no further/gi,
  /game[- ]?changer|game[- ]?changing|cutting[- ]edge|state[- ]of[- ]the[- ]art|next[- ]level|to the next level/gi,
  /unlock(?:ing)? (?:the |your )?(?:full )?(?:power|potential|secrets?)|harness(?:ing)? the power|unleash/gi,
  /have you ever wondered|did you know|what if i told you|you won['’]?t believe|stop scrolling|imagine a world/gi,
  /in this (?:video|short|clip)\b|welcome (?:back )?to (?:my|our|the) (?:channel|video)|smash (?:that|the) like|like and subscribe/gi,
  /revolutioni[sz](?:e|es|ing)|seamless(?:ly)?|effortless(?:ly)?|elevate your|supercharge|ever[- ]evolving|a testament to|rich tapestry|embark on/gi,
  /the possibilities are endless|the sky['’]?s the limit|say goodbye to|and the best part\?|here['’]s the kicker/gi,
  /(?:it|this)(?:['’]s| is) (?:not just|more than just) (?:an? )?[\w -]{3,40}[,.;:—–-]+ ?(?:it|this)['’]?s/gi,
];

export const wornOut = (words: string): string[] => [...new Set(WORN.flatMap((pattern) => words.match(pattern) ?? []).map((one) => one.toLowerCase().replace(/\s+/g, ' ').trim()))];

const sentencesOf = (words: string): string[] => words.split(/(?<=[.!?…])\s+|\n+/).map((one) => one.trim()).filter((one) => /\p{L}/u.test(one));

/** What is wrong with a text before anybody has spoken it. Afterwards nobody says it again. */
export function aboutScript(words: string): string {
  const worn = wornOut(words);
  const long = sentencesOf(words).map((one) => one.split(/\s+/).length);
  const middle = long.reduce((sum, one) => sum + one, 0) / Math.max(1, long.length);
  return [
    worn.length ? `${worn.slice(0, 6).map((one) => `“${one}”`).join(', ')}: everybody has heard that a hundred times, and it says nothing about this. What is the thing itself, in the words you would use across a table?` : '',
    long.length > 2 && middle > 18 ? `Its sentences have ${Math.round(middle)} words in the middle. Nobody can read a voice again: 8 to 15, one thought each, and a very short one where it counts.` : '',
  ].filter(Boolean).join(' ');
}

/** Music of every advert nobody has watched. */
export const wornMusic = (brief: string): string => /\b(corporate|ukulele|inspir(?:ing|ational)|motivational|uplifting|feel[- ]good)\b/i.exec(brief)?.[1].toLowerCase() ?? '';

/** Shots that all last equally long. */
export function metronome(cuts: Array<{ at: number; seconds: number }>): string {
  let best: typeof cuts = [];
  for (let i = 0; i < cuts.length; i++) {
    const run = [cuts[i]];
    for (const next of cuts.slice(i + 1)) {
      const mean = run.reduce((sum, { seconds }) => sum + seconds, 0) / run.length;
      if (Math.abs(next.seconds - mean) > Math.max(0.07, mean * 0.06)) {
        break;
      }
      run.push(next);
    }
    best = run.length > best.length ? run : best;
  }
  // Very fast ones are a burst, and the beat carries it.
  if (best.length < 4 || best[0].seconds < 0.6) {
    return '';
  }
  const last = best[best.length - 1];
  return `From ${clock(best[0].at)} to ${clock(last.at + last.seconds)} s ${best.length} shots in a row last ${clock(best[0].seconds)} s each. That is a metronome, and one feels it before one knows it. Cut one of them to half, and let the one after it stand.`;
}

/** A voice that never breathes, and one that says everything at the same speed. */
export function aboutVoice(spoken: Spoken[]): string[] {
  const said: string[] = [];
  let [from, longest] = [0, [0, 0]];
  spoken.forEach(([, start, end], i) => {
    if (!i || start - spoken[i - 1][2] >= 0.35) {
      from = start;
    }
    longest = end - from > longest[1] - longest[0] ? [from, end] : longest;
  });
  if (longest[1] - longest[0] > 20) {
    said.push(`Nobody takes a breath between ${clock(longest[0])} and ${clock(longest[1])} s. Half a second of nothing before the sentence that matters makes people hear it: a new line there in speak, or the voice cut in two on the timeline.`);
  }
  const sentences: Spoken[][] = [[]];
  for (const word of spoken) {
    sentences[sentences.length - 1].push(word);
    if (/[.!?…]["”’)]*$/.test(word[0])) {
      sentences.push([]);
    }
  }
  const speeds = sentences.filter((one) => one.length > 3).map((one) => one.reduce((sum, [text]) => sum + text.length, 0) / Math.max(0.3, one[one.length - 1][2] - one[0][1]));
  const mean = speeds.reduce((sum, one) => sum + one, 0) / Math.max(1, speeds.length);
  const spread = Math.sqrt(speeds.reduce((sum, one) => sum + (one - mean) ** 2, 0) / Math.max(1, speeds.length)) / Math.max(1e-6, mean);
  if (speeds.length >= 5 && spread < 0.07) {
    said.push(`All ${speeds.length} sentences are spoken at the same speed, like a machine reads a list. Say in the brief which one is thrown away quickly and which one is weighed, or speak them one by one with their own speed.`);
  }
  return said;
}

/** Changes from shot to shot that want to be seen themselves. */
const LOUD = new Set<JoinKind>(['whip', 'push', 'zoom', 'flash', 'iris', 'panels', 'slash', 'burn', 'blot', 'glitch']);

export function aboutJoins(timeline: FilmTimeline | null): string {
  const seen = (timeline?.clips ?? []).filter(({ kind, hidden }) => kind !== 'audio' && !hidden).sort((a, b) => a.start - b.start);
  const joined = seen.slice(1).map((clip) => ({ at: clip.start, how: clip.shot?.join?.how }));
  const loud = joined.filter((one): one is { at: number; how: JoinKind } => Boolean(one.how && LOUD.has(one.how)));
  const twice = joined.find((one, i) => one.how && LOUD.has(one.how) && joined[i - 1]?.how && LOUD.has(joined[i - 1].how as JoinKind));
  if (loud.length > Math.max(2, joined.length * 0.25)) {
    return `${loud.length} of ${joined.length} changes want to be seen themselves (${[...new Set(loud.map(({ how }) => JOINS[how].name.toLowerCase()))].join(', ')}). That is a pack of presets. Cut plainly on a word, and keep one of them for where a chapter ends.`;
  }
  return twice ? `Two effects follow each other at ${clock(twice.at)} s. The second one takes away what the first one did: cut plainly there.` : '';
}

/** Air under every move. whooshes: when each of them lands. */
export function aboutAir(whooshes: number[], seconds: number): string {
  return whooshes.length > 3 && whooshes.length > seconds / 9 ? `${whooshes.length} whooshes in ${clock(seconds)} s: after the third one it is a cartoon. Keep them for the two or three moves that really go far, and give the others the sound of the thing itself: paper, glass, a switch, nothing.` : '';
}

/** Every line in the middle of the picture. */
export function inTheMiddle(stills: ReadStill[], width: number, height: number): string {
  const titles = new Map<string, boolean>();
  for (const { lines } of stills) {
    const [big] = lines.filter(({ size, box }) => size > height * 0.035 && box[1] < height * 0.78).sort((a, b) => b.size - a.size);
    if (big) {
      const [x, y] = [big.box[0] + big.box[2] / 2, big.box[1] + big.box[3] / 2];
      titles.set(big.text.toLowerCase(), Math.abs(x - width / 2) < width * 0.035 && Math.abs(y - height / 2) < height * 0.12);
    }
  }
  const middle = [...titles.values()].filter(Boolean).length;
  return titles.size >= 5 && middle > titles.size * 0.7 ? `${middle} of ${titles.size} big lines stand dead in the middle. That is where a slide puts them. Hang them on the thing they are about: beside it, behind it, on it, cut off by the edge of the frame.` : '';
}

/** A small line in capitals, and under it a big one: how a slide begins. least: how often it takes to say so. */
export function aboutKickers(stills: ReadStill[], width: number, least = 3): string {
  const found = new Set<string>();
  for (const { lines } of stills) {
    for (const big of lines) {
      const over = lines.find(({ text, size, box }) => {
        const letters = text.match(/\p{L}/gu) ?? [];
        const loud = letters.length > 3 && letters.filter((letter) => letter === letter.toUpperCase()).length > letters.length * 0.85;
        const gap = big.box[1] - (box[1] + box[3]);
        return loud && size < big.size * 0.5 && gap > -big.size * 0.2 && gap < big.size * 1.3 && Math.abs(box[0] - big.box[0]) < width * 0.04;
      });
      if (over) {
        found.add(`“${over.text.slice(0, 24)}” over “${big.text.slice(0, 24)}”`);
      }
    }
  }
  return found.size >= least ? `${[...found].slice(0, 4).join(', ')}: a small line in capitals with a big one under it${found.size > 2 ? `, ${found.size} times` : ''}. That is the head of a slide, and it makes everything beside it one. No line above, no line below, no bar: one line of two to five words, in another place in every scene, or none, and the name on the thing itself (studio.label).` : '';
}

/**
 * The large line that stands beside the thing, in the words of the still: what a slide has. Type that fills the frame is a
 * picture of its own, and what runs along the bottom are captions.
 */
export function headlineOf({ lines, size }: ReadStill, film: [number, number] = [1920, 1080]): string {
  const [width, height] = size ?? film;
  const beside = lines.filter(({ size: type, box: [x, y, wide] }) => type > height * 0.045 && type < height * 0.16 && y < height * 0.72 && wide < width * 0.5 && (x + wide < width * 0.56 || x > width * 0.44));
  return beside.sort((a, b) => b.size - a.size)[0]?.text ?? '';
}

/** How much of a film in which somebody speaks may have a headline in it. In good explainers it is one frame in ten. */
const HEADED = 0.34;

/** Words beside the thing, frame after frame, while a voice says them. */
export function aboutHeadlines(stills: ReadStill[], film?: [number, number]): string {
  const headed = stills.map((still) => headlineOf(still, film)).filter(Boolean);
  if (stills.length < 8 || headed.length <= stills.length * HEADED) {
    return '';
  }
  return `A headline stands beside the thing in ${headed.length} of ${stills.length} frames (${[...new Set(headed)].slice(0, 4).map((one) => `“${one.slice(0, 24)}”`).join(', ')}), and the voice says it at the same time. That is a talk with slides. In the explainers people watch to the end it is one frame in ten: keep the two or three words that add something the voice doesn't say, put a name or a number on the thing itself (studio.label, a screen, a sign, a ruler), and give the room to the thing.`;
}

/** The same while the film is still being made: which of its scenes have one. least: how many scenes have to stand. */
export function headlinesSoFar(scenes: Array<string | undefined>, own: string, least = 3): string {
  const known = scenes.filter((one): one is string => one !== undefined);
  const headed = known.filter(Boolean);
  return own && known.length >= least && headed.length > known.length * HEADED ? `“${own.slice(0, 30)}” stands beside the thing, and the voice says it too. ${headed.length} of the ${known.length} scenes that stand have such a headline: a talk with slides. Take it out here, or put it on the thing itself (studio.label, a screen, a sign), and let the thing be large.` : '';
}

/** What a page does that everybody has seen: things that bounce, come out of nothing, or smile. */
export function aboutManners(html: string): string[] {
  const script = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(([, code]) => code).join('\n');
  const page = html.replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  const bounces = script.match(/['"`](?:elastic|bounce)\b/g)?.length ?? 0;
  const nothing = script.match(/\btl\s*\.\s*from(?:To)?\([^;]{0,160}?\bscale\s*:\s*0\s*[,}]/g)?.length ?? 0;
  const faces = page.match(/\p{Emoji_Presentation}/gu) ?? [];
  return [
    bounces > 3 ? `${bounces} things bounce. One may, where it lands for a reason; the others start fast and settle (power3.out).` : '',
    nothing > 3 ? `${nothing} things come out of nothing (scale: 0). Nothing real does that. Start at 0.9 with a cut, let it fall, slide or be uncovered.` : '',
    /\.captions\([^;]*?\bmax\s*:\s*1\b/.test(script) ? 'Captions that flash one word at a time are what machines make of a talk. Two to four words that belong together, the spoken one marked.' : '',
    faces.length ? `${[...new Set(faces)].slice(0, 4).join(' ')}: an emoji is a message, not a picture. Show the thing.` : '',
  ].filter(Boolean);
}

const AIR = /whoosh|swoosh|swish/i;

/** Everything of this that shows in a film as a whole. */
export function habitsOf(film: Film, { cuts = [] }: Pace): string[] {
  const clips = film.timeline?.clips ?? [];
  const whooshes = clips.filter(({ kind, src }) => kind === 'audio' && src && AIR.test(`${film.knownSound(src).kind ?? ''} ${src}`)).map(({ start }) => start);
  return [metronome(cuts), ...aboutVoice(film.spoken), aboutJoins(film.timeline), aboutAir(whooshes, film.timeline?.duration ?? 0)].filter(Boolean);
}
