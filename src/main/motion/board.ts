// Reading a storyboard like an editor who has seen too many slide shows. Only numbers and words: the agent draws the
// conclusions.
import type { BoardShot } from '../../shared/motion';

const FLAT = /^(big |large |bold |the |a |an |animated |kinetic )*(title|text|headline|typography|type|words?|caption|logo|icons?|background|gradient|shapes?|card|cards|slide|bullet)/i;
const DULL = /fade|slides? (in|up)|appears?|comes? in|shows? up/i;

const clock = (value: number): string => String(Math.round(value * 100) / 100);

export function objections(shots: BoardShot[], pace: number | null): string[] {
  const weak: string[] = [];
  const end = Math.max(...shots.map((shot) => shot.to));
  const nth = (shot: BoardShot): string => `shot ${shots.indexOf(shot) + 1} (${clock(shot.from)}–${clock(shot.to)} s)`;
  const upside = shots.filter((shot) => shot.to <= shot.from);
  if (upside.length) {
    return [`These end before they start: ${upside.map(nth).join(', ')}.`];
  }
  const gap = shots.slice(1).find((shot, i) => shot.from - shots[i].to > 0.3);
  if (gap) {
    weak.push(`Nothing is planned just before ${nth(gap)}.`);
  }
  const most = pace ? Math.max(1.8, pace * 1.9) : 2.8;
  const long = shots.filter((shot) => shot.to - shot.from > most && shot.to < end - 0.1);
  if (long.length) {
    weak.push(`Too long for one picture: ${long.slice(0, 6).map(nth).join(', ')}. ${pace ? `In the reference something new comes every ${pace} s. ` : ''}Split them: a second picture, a closer look, something that joins.`);
  }
  const flat = shots.filter((shot) => FLAT.test(shot.see.trim()));
  if (flat.length > Math.max(1, shots.length * 0.2)) {
    weak.push(`${flat.slice(0, 5).map(nth).join(', ')} show${flat.length === 1 ? 's' : ''} type or shapes, not a thing. What does that sentence look like if a child draws it?`);
  }
  if (FLAT.test(shots[0].see.trim())) {
    weak.push('The first frame is a title. Start with a picture that asks a question.');
  }
  const pictures = new Set(shots.flatMap((shot) => shot.pictures ?? []).map((name) => name.toLowerCase()));
  const wanted = Math.max(3, Math.round(end / 2.6));
  if (pictures.size < wanted) {
    weak.push(`It needs only ${pictures.size} different picture${pictures.size === 1 ? '' : 's'}; ${clock(end)} seconds carry about ${wanted}. Things drawn with code look like code: paint, find or photograph them. Several poses or objects fit on one sheet.`);
  }
  const bare = shots.filter((shot) => !shot.pictures?.length);
  if (bare.length > shots.length / 2) {
    weak.push(`${bare.length} of ${shots.length} shots name no picture at all.`);
  }
  const same = shots.slice(1).filter((shot, i) => shot.arrives && shots[i].arrives && shot.arrives.toLowerCase().slice(0, 14) === (shots[i].arrives ?? '').toLowerCase().slice(0, 14));
  if (same.length) {
    weak.push(`${same.slice(0, 4).map(nth).join(', ')} arrive${same.length === 1 ? 's' : ''} just like the one before.`);
  }
  const dull = shots.filter((shot) => DULL.test(shot.arrives ?? ''));
  if (dull.length > 1) {
    weak.push(`${dull.slice(0, 5).map(nth).join(', ')} fade, slide or just appear. Let something bring them: a hit, a hand, the camera, the thing before.`);
  }
  const silent = shots.filter((shot) => shot.sound).length;
  if (silent < shots.length / 3) {
    weak.push('Most shots have no sound of their own. What would you hear if it were real?');
  }
  return weak;
}
