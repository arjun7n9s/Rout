// Somebody else reads the plan before anything of it is built. Here a better idea costs one line, later it costs the evening.
import type { AgentId } from '../../shared/types';
import type { BoardShot } from '../../shared/motion';
import { styleOf, techniques } from './craft';
import { errand } from './errand';
import type { Film } from './films';
import { planOf } from './worlds';

export interface Opinion {
  holds: boolean;
  why: string;
  shots: Array<{ shot: number; weak: string; instead: string; technique?: string }>;
  surprise: string;
  wrong: string;
}

const clock = (value: number): string => String(Math.round(value * 100) / 100);

/** A plan the way one reads it aloud: when, what one hears, what one sees. */
export const planInWords = (plan: BoardShot[]): string =>
  plan.map((shot, i) => `${i + 1}. ${clock(shot.from)}–${clock(shot.to)} s${shot.world ? `, ${shot.world}` : ''}${shot.size ? `, ${shot.size}` : ''}${shot.peak ? ', the peak' : ''}: ${shot.words ? `“${shot.words}” ` : ''}One sees: ${shot.see}${shot.things?.length ? ` [${shot.things.join(', ')}]` : ''}${shot.technique ? ` (${shot.technique})` : ''}`).join('\n');

export function readOpinion(answer: string, shots: number, known: Set<string>): Opinion {
  let data: Partial<Opinion>;
  try {
    data = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)) as Partial<Opinion>;
  } catch {
    throw new Error("What came back wasn't about the plan.");
  }
  const list = (Array.isArray(data.shots) ? data.shots : []).filter((one) => one && one.weak && one.instead && Number(one.shot) >= 1 && Number(one.shot) <= shots);
  return {
    holds: data.holds !== false,
    why: String(data.why ?? '').slice(0, 300),
    shots: list.slice(0, 6).map((one) => ({ shot: Math.round(Number(one.shot)), weak: String(one.weak).slice(0, 300), instead: String(one.instead).slice(0, 500), ...(one.technique && known.has(String(one.technique)) ? { technique: String(one.technique) } : {}) })),
    surprise: String(data.surprise ?? '').slice(0, 400),
    wrong: String(data.wrong ?? '').slice(0, 300),
  };
}

/** What they say, as lines for the one who made the plan. */
export const opinionInWords = ({ holds, why, shots, surprise, wrong }: Opinion): string[] =>
  [
    !holds && why ? `They would go on: ${why}` : '',
    ...shots.map(({ shot, weak, instead, technique }) => `Shot ${shot}: ${weak.replace(/\.?$/, '.')} Instead: ${instead.replace(/\.?$/, '.')}${technique ? ` (craft: ${technique})` : ''}`),
    surprise ? `What nobody would expect: ${surprise}` : '',
    wrong && !/^(no|none|nothing|-)\b/i.test(wrong) ? `Wrong: ${wrong}` : '',
  ].filter(Boolean);

export async function secondOpinion(film: Film, { agent, wish, idea, thread }: { agent: AgentId; wish: string; idea?: string; thread?: string }, signal?: AbortSignal): Promise<Opinion> {
  const [plan, style, all] = await Promise.all([planOf(film), styleOf(film), techniques()]);
  const list = all.filter((one) => one.moves || one.group === 'showing').map((one) => `${one.id}: ${one.title}`).join('; ');
  const ask = `You direct short films, and people send them to each other. A colleague shows you the plan of one before anything of it is built. Now a better idea costs one line. Later it costs the evening.

It was ordered with these words: “${wish.slice(0, 1200)}”
${idea ? `The idea: ${idea}\n` : ''}${thread ? `What runs through it: ${thread}\n` : ''}${style?.style ? `Its manner: “${style.title}”: ${style.how} Its pictures: ${style.style.pictures}. What you suggest stays in it.\n` : ''}
The plan, shot by shot, with what is spoken:
${planInWords(plan)}

Anything can be built for it, without a camera: things in three dimensions in real light, large or in crowds, cut open, taken apart, made of glass; a host with hands and eyes who acts to the voice; things that wake up and have a face; rooms, skies, screens that live, maps that become towns; real photos and old film; and the change from one of these into another.

Read it as the one who will see it: on a phone, the thumb ready, no interest in the subject. Then say what you would change now:
- Which three to five shots are the weakest pictures? They only show the word that is being said. They could stand in any film about this. They are the same picture as the one before with another thing in it. One thing stands in an empty room. Nobody would feel anything. For each: what would one see instead? So concrete that somebody can build it, and nearer, larger, funnier, stranger, or more like it really feels. One action, not three.
- The first second: is it a picture with a question in it?
- What is in it that nobody would expect? If nothing is, what would be, and in which shot?
- Is something about the subject wrong?
Keep the words of the voice and the times as they are. Don't praise, don't ask for more text in the picture.

Answer with JSON and nothing else: {"holds":false,"why":"one sentence: where the thumb moves, or what holds it","shots":[{"shot":4,"weak":"…","instead":"what one sees instead","technique":"an id from the list, if one of them does it"}],"surprise":"shot and what happens, or empty","wrong":"what, and what is right, or empty"}. Use no tools.

Techniques there are: ${list}`;
  return errand({ agent, ask: [ask], effort: 'medium', signal }, async (_room, answer) => readOpinion(answer, plan.length, new Set(all.map((one) => one.id))));
}
