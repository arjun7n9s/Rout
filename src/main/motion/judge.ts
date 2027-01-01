// What a picture shows, judged by looking at it. Libraries find by words somebody wrote under a picture; a small model that
// has seen four hundred million pictures with their captions says which of the finds really show what a shot needs.
import { onBench } from './bench';
import { getStone, hasStone } from './stones';

export interface Verdict {
  /** How sure it is that this is what was asked for, 0 to 1. */
  sure: number;
  /** An earlier picture that is the same one. */
  twin?: number;
  /** How much it looks like the picture to match, by what is in it and by its colours, 0 to 1. */
  like?: number;
}

let coming: Promise<unknown> | null = null;

/** It comes by itself the first time something is looked for. Until it's here, finds stay in the order they came. */
export async function canJudge(wait = false): Promise<boolean> {
  if (hasStone('sense')) {
    return true;
  }
  if (process.env.ROUT_TEST_AGENT) {
    return false;
  }
  coming ??= getStone('sense').catch((error) => {
    coming = null;
    console.error('The sense for pictures did not come', error);
  });
  if (wait) {
    await coming;
  }
  return hasStone('sense');
}

/**
 * Says of each picture how well a description fits it. Null for what can't be opened. plain: the thing itself in a few words.
 * The longer a description, the less any picture is all of it, so what is at least that thing isn't doubted.
 */
export async function judged(files: string[], shows: string, { like, plain = shows }: { like?: string; plain?: string } = {}): Promise<Array<Verdict | null>> {
  const made = await onBench<Array<{ sure: number[]; twin?: number; like?: number } | null>>('sense', { files, texts: [shows, `a photo of ${shows}`, plain], ...(like ? { like } : {}) });
  return made.map((one) => one && { sure: Math.max((one.sure[0] + one.sure[1]) / 2, one.sure[2] * 0.5), ...(one.twin === undefined ? {} : { twin: one.twin }), ...(one.like === undefined ? {} : { like: one.like }) });
}

/** Under this nothing in a picture speaks for what was asked for. */
export const DOUBTFUL = 0.06;

/**
 * The finds in the order of what they show. Where they stood before counts a little: libraries know things a picture doesn't
 * say, like which bridge it is. What is there twice goes, and what shows something else goes when there is enough without it.
 */
export function inOrder<T>(finds: T[], verdicts: Array<Verdict | null>, count: number): Array<{ find: T; sure?: number }> {
  const rated = finds.map((find, i) => {
    const verdict = verdicts[i];
    const place = 1 - i / Math.max(1, finds.length);
    return { find, twin: verdict?.twin !== undefined, sure: verdict?.sure, score: verdict ? Math.log10(Math.max(1e-4, verdict.sure)) + 0.5 * place + 1.5 * (verdict.like ?? 0) : -3.5 + 0.5 * place };
  });
  const single = rated.filter(({ twin }) => !twin).sort((a, b) => b.score - a.score);
  const good = single.filter(({ sure }) => sure !== undefined && sure >= DOUBTFUL);
  return (good.length >= Math.min(count, 4) ? good : single).slice(0, count).map(({ find, sure }) => ({ find, ...(sure === undefined ? {} : { sure }) }));
}
