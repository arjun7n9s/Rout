// Reading a storyboard like an editor who has seen too many slide shows. Only numbers and words: the agent draws the
// conclusions.
import type { BoardShot, StyleSheet } from '../../shared/motion';
import { aboutWorlds } from './worlds';

const FLAT = /^(big |large |bold |the |a |an |animated |kinetic )*(title|text|headline|typography|type|words?|caption|logo|icons?|background|gradient|shapes?|card|cards|slide|bullet)/i;
const DULL = /fade|slides? (in|up)|appears?|comes? in|shows? up/i;
/** Families of techniques that make something to look at. The others move a camera over a picture, or cut. */
const MAKES = new Set(['type', 'paper', 'data', 'studio', 'people', 'showing', 'screens', 'shapes', 'light', 'old', 'energy', 'time']);
const MADE = new Set(['before-after', 'callout', 'panels', 'type-portal', 'multiplane', 'stick-to-it', 'locked-on', 'the-one', 'who-knows-whom', 'dial', 'found-you', 'tv-in-the-room', 'colour-chapters', 'in-its-place']);
const LOOSE = new Set('the and that with from into over this one its his her their what which through whole film every shot runs until then all along same comes back again always never more less goes down each'.split(' '));

export interface Plan {
  shots: BoardShot[];
  /** What makes this film unlike any other about the same thing. */
  idea?: string;
  /** What runs through all of it and changes. */
  thread?: string;
  /** The ideas that weren't good enough. The first one that comes is the one everybody has. */
  dropped?: string[];
  /** Whether somebody speaks in it. */
  spoken?: boolean;
  /** The style it's cut in, by its title. */
  style?: string;
  /** The person wants it drawn. */
  drawn?: boolean;
}

/** What a style asks for: its numbers, and the techniques it is made of. */
export interface Manner extends StyleSheet {
  title: string;
  techniques: string[];
}

const clock = (value: number): string => String(Math.round(value * 100) / 100);
const stems = (text: string): string[] => (text.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []).filter((word) => !LOOSE.has(word)).map((word) => word.slice(0, 5));

/** Does this shot show something made for the film, or a picture with a move on it? */
export function shows(shot: BoardShot, families: Map<string, string>): boolean {
  return Boolean(shot.technique && (MADE.has(shot.technique) || MAKES.has(families.get(shot.technique) ?? '')));
}

/** Shots in a row that are equally near, and films that never come close. Cutting from near to far is half of what makes a cut a cut. */
function distances(shots: BoardShot[], nth: (shot: BoardShot) => string): string[] {
  const sized = shots.filter((shot) => shot.size);
  if (sized.length < shots.length * 0.7) {
    return ['How near is each shot (size)? wide shows where we are, medium one thing and what is around it, close one thing that fills the frame, detail a part of it: an eye, one button, three words.'];
  }
  const weak: string[] = [];
  const wide = sized.filter((shot) => shot.size === 'wide');
  if (wide.length > sized.length * 0.4) {
    weak.push(`${wide.length} of ${shots.length} shots are wide. Most people see this on a phone, where a whole window, desk or room is a pattern. Wide says where we are, two or three times in a film. Tell the rest close and in details.`);
  }
  if (!sized.some((shot) => shot.size === 'detail')) {
    weak.push('No shot goes all the way in. What is the smallest thing that says it all here? Show it as large as the frame, once at least (detail).');
  }
  // In somebody's room the camera may stand: he moves, and what is on the board changes.
  const stands = (shot?: BoardShot): boolean => shot?.world === 'room';
  const run = shots.findIndex((shot, i) => shot.size && !(stands(shot) && stands(shots[i + 1])) && shot.size === shots[i + 1]?.size && shot.size === shots[i + 2]?.size);
  if (run >= 0) {
    weak.push(`From ${nth(shots[run])} on, three shots in a row are ${shots[run].size}. Jump: from the whole to a detail, from a detail to the whole.`);
  }
  return weak;
}

/** Whether a plan is really cut the way its style is. */
function unlike(shots: BoardShot[], { title, cut, techniques }: Manner): string[] {
  const weak: string[] = [];
  const long = shots.map((shot) => shot.to - shot.from).sort((a, b) => a - b);
  const middle = long[Math.floor(long.length / 2)];
  if (cut && middle > cut[1] * 1.4) {
    weak.push(`${title} lives on shots of ${clock(cut[0])} to ${clock(cut[1])} s, and yours are ${clock(middle)} s in the middle. More pictures, each shorter; one or two may stay long because the others don't.`);
  } else if (cut && middle < cut[0] * 0.55) {
    weak.push(`${title} takes its time: shots of ${clock(cut[0])} to ${clock(cut[1])} s. Yours are ${clock(middle)} s in the middle. Fewer, and let them stand.`);
  }
  const own = new Set(shots.flatMap((shot) => (shot.technique && techniques.includes(shot.technique) ? [shot.technique] : [])));
  if (own.size < Math.min(2, techniques.length)) {
    weak.push(`Hardly anything of what makes ${title} is in it. Its techniques: ${techniques.join(', ')}. Two of them at least, where they say something.`);
  }
  return weak;
}

/**
 * A plan with one shot for a whole paragraph is a list of paragraphs. Then it isn't drawn at all, and the phrases are handed
 * back with their times. Nothing when there are enough, or nobody speaks.
 */
export function tooFew(shots: BoardShot[], phrases: Array<{ text: string; start: number; end: number }>): string {
  const end = Math.max(0, ...shots.map(({ to }) => to));
  const wanted = Math.max(Math.ceil(end / 4), Math.ceil(phrases.length * 0.55));
  if (end < 15 || phrases.length < 6 || shots.length >= wanted) {
    return '';
  }
  return `Not drawn. ${shots.length} shots for ${clock(end)} s is one picture for every paragraph, and nobody looks at one picture for ${clock(end / shots.length)} s. These are the phrases that are spoken; each wants something of its own to see, and two may share a shot where one movement carries both. So ${wanted} to ${Math.max(wanted + 4, Math.ceil(phrases.length * 0.95))} shots:\n${phrases.map(({ text, start, end: stop }) => `- ${clock(start)}–${clock(stop)} ${text}`).join('\n')}\nSeveral shots in a row may stand in the same place with the same thing in it, which then does something new, or is seen from nearer.`;
}

export function objections({ shots, idea, thread, dropped = [], spoken, drawn }: Plan, pace: number | null, families: Map<string, string>, manner?: Manner): string[] {
  const weak: string[] = [];
  const end = Math.max(...shots.map((shot) => shot.to));
  const nth = (shot: BoardShot): string => `shot ${shots.indexOf(shot) + 1} (${clock(shot.from)}–${clock(shot.to)} s)`;
  const upside = shots.filter((shot) => shot.to <= shot.from);
  if (upside.length) {
    return [`These end before they start: ${upside.map(nth).join(', ')}.`];
  }
  const whole = end >= 12 && shots.length >= 5;
  if (whole && !idea) {
    weak.push('What is the idea? One sentence (idea) that makes somebody say "wait, what?", not the topic. Without it this is a list of shots.');
  }
  if (whole && idea && dropped.length < 3) {
    weak.push('Which ideas did you drop (dropped)? At least three, one line each, as different as they can be: a thing, a person, a joke, a rule turned round. If the one you kept was the first that came, it is the one everybody has. Look again.');
  }
  if (whole && !thread) {
    weak.push('What runs through all of it and changes (thread)? A height that falls, a pile that grows, a light that moves on, an object that comes back in another state. It is on screen or in the ear from the first shots to the last, and it holds the film together.');
  } else if (whole && thread) {
    const wanted = new Set(stems(thread));
    const seen = shots.filter((shot) => stems(`${shot.see} ${shot.sound ?? ''} ${shot.arrives ?? ''}`).some((word) => wanted.has(word)));
    if (seen.length < Math.max(3, shots.length / 4)) {
      weak.push(`The thread ("${thread}") is in ${seen.length} of ${shots.length} shots. Say in see where it is and how far it has got, from the first shots to the last.`);
    }
  }
  if (whole) {
    weak.push(...aboutWorlds(shots, nth, { spoken: spoken || shots.filter((shot) => shot.words).length > shots.length / 2, drawn: drawn ?? manner?.drawn }));
  }
  const peak = shots.filter((shot) => shot.peak);
  if (whole && (!peak.length || peak.length > 2)) {
    weak.push(peak.length ? 'Not every shot can be the peak. Keep one, two at most.' : 'Which shot will they tell a friend about? Mark it (peak), make it bigger than the rest, and give it half of the work.');
  }
  if (whole) {
    weak.push(...distances(shots, nth), ...(manner ? unlike(shots, manner) : []));
  }
  // Nobody speaks, and most have the sound off anyway: then the frame has to say it.
  const written = shots.filter((shot) => /[“"‘][^”"’]{2,}[”"’]/.test(shot.see) || families.get(shot.technique ?? '') === 'type');
  if (whole && !spoken && !shots.some((shot) => shot.words) && written.length < 3) {
    weak.push('Nobody speaks, and hardly anything is written. What does somebody with the sound off take from it? Say it in three to six short lines of big type, two or three words each, in a place of their own: write them into see, in quotes.');
  }
  // A photo with a word on it is a slide, however good the photo is.
  const made = shots.filter((shot) => shows(shot, families));
  if (whole && made.length < shots.length * 0.34) {
    weak.push(`Only ${made.length} of ${shots.length} shots show something: drawn, counted, compared, built, taken apart. The others are a picture with a move and maybe a word on it, and that is a slide show with good photos. Where does the voice explain what nobody sees? Show it happening there. At least every third shot.`);
  }
  const gap = shots.slice(1).find((shot, i) => shot.from - shots[i].to > 0.3);
  if (gap) {
    weak.push(`Nothing is planned just before ${nth(gap)}.`);
  }
  const most = pace ? Math.max(1.8, pace * 1.9) : manner?.cut ? Math.max(1.8, manner.cut[1] * 2.4) : 2.8;
  const long = shots.filter((shot) => shot.to - shot.from > most && shot.to < end - 0.1 && !shot.peak);
  if (long.length) {
    weak.push(`Too long for one picture: ${long.slice(0, 6).map(nth).join(', ')}. ${pace ? `In the reference something new comes every ${pace} s. ` : ''}Split them: a second picture, a closer look, something that joins.`);
  }
  // Type, shapes, charts and screens carry a shot when there is craft in them. Otherwise they are a slide.
  const flat = shots.filter((shot) => FLAT.test(shot.see.trim()) && !shot.technique);
  if (flat.length > Math.max(1, shots.length * 0.2)) {
    weak.push(`${flat.slice(0, 5).map(nth).join(', ')} show${flat.length === 1 ? 's' : ''} type or shapes and no idea how. Name the technique that makes it worth watching (craft), or show a thing instead: what does that sentence look like if a child draws it?`);
  }
  if (FLAT.test(shots[0].see.trim()) && !shots[0].technique) {
    weak.push('The first frame is a title. Start with something that asks a question.');
  }
  // Something new to look at: a picture, or a technique that makes one out of type, data, a screen, a place.
  const pictures = new Set(shots.flatMap((shot) => shot.pictures ?? []).map((name) => name.toLowerCase()));
  const without = new Set(shots.flatMap((shot) => (shot.technique && !shot.pictures?.length ? [shot.technique] : [])));
  const wanted = Math.max(3, Math.round(end / 2.8));
  if (pictures.size + without.size < wanted) {
    weak.push(`There are only ${pictures.size + without.size} different things to look at; ${clock(end)} seconds carry about ${wanted}. Use what is there first: their footage, their screens, real photos, old film, a map, the numbers. Paint what can't be found.`);
  }
  const bare = shots.filter((shot) => !shot.pictures?.length && !shot.technique);
  if (bare.length > shots.length / 3) {
    weak.push(`${bare.length} of ${shots.length} shots name neither a picture nor a technique.`);
  }
  const uses = new Map<string, number>();
  shots.forEach((shot) => shot.technique && uses.set(shot.technique, (uses.get(shot.technique) ?? 0) + 1));
  const often = [...uses].filter(([name, count]) => count > (/^(slow-push|captions|cutaway|coverage|highlight|screen-zoom|handheld|lower-third)$/.test(name) ? Math.max(3, shots.length / 3) : 2));
  if (often.length) {
    weak.push(`${often.map(([name, count]) => `${name} ${count} times`).join(', ')}: a trick is one the first time. Find another way for some of them.`);
  }
  const same = shots.slice(1).filter((shot, i) => shot.arrives && shots[i].arrives && shot.arrives.toLowerCase().slice(0, 14) === (shots[i].arrives ?? '').toLowerCase().slice(0, 14));
  if (same.length) {
    weak.push(`${same.slice(0, 4).map(nth).join(', ')} arrive${same.length === 1 ? 's' : ''} just like the one before.`);
  }
  const dull = shots.filter((shot) => DULL.test(shot.arrives ?? ''));
  if (dull.length > 1) {
    weak.push(`${dull.slice(0, 5).map(nth).join(', ')} fade, slide or just appear. Let something bring them: a hit, a hand, the camera, the thing before.`);
  }
  const heard = shots.filter((shot) => shot.sound);
  if (heard.length < shots.length / 3) {
    weak.push('Most shots have no sound of their own. What would you hear if it were real?');
  } else if (whole && heard.length > 6) {
    const kinds = new Map<string, number>();
    heard.forEach(({ sound = '' }) => kinds.set(sound.toLowerCase().trim(), (kinds.get(sound.toLowerCase().trim()) ?? 0) + 1));
    const [most, times] = [...kinds].sort((a, b) => b[1] - a[1])[0];
    if (times > heard.length / 2) {
      weak.push(`"${most}" is the sound of ${times} shots. That is the background. What does each of them sound like, and where does the music do something: gone, dull, stopped, back (mix)?`);
    }
  }
  return weak;
}
