// Real recordings: music, effects and voices from the sound studio some ChatGPT plans come with. Codex is the way in. It
// can make a recording but not fetch it, so it hands the link to Rout, which can.
import { net } from 'electron';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { errand } from './errand';
import { samples } from './hear';
import { ToolServer } from './mcp';

export interface Take {
  kind: 'music' | 'effect' | 'voice';
  /** What it should sound like. For a voice: who speaks, and how. */
  brief: string;
  /** Not for voices: they take as long as the words do. */
  seconds: number;
  /** What the voice says. */
  words?: string;
  /** The person agreed to a new voice being kept in their account. Languages other than English need one. */
  newVoice?: boolean;
}

/** The words as the studio wants them: a line for each sentence with its time, at the speed people talk. */
export function rowsOf(words: string): Array<{ start: number; end: number; text: string }> {
  let at = 0.2;
  return (words.replace(/\s+/g, ' ').match(/[^.!?…]+(?:[.!?…]+["')\]]*|$)/g) ?? [words])
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .map((text) => {
      const start = at;
      const end = start + Math.max(0.7, text.split(' ').length / 2.7 + (text.match(/[,;:]/g)?.length ?? 0) * 0.15);
      at = end + 0.25;
      return { start: Math.round(start * 10) / 10, end: Math.round(end * 10) / 10, text };
    });
}

function job(take: Take): string {
  const rows = rowsOf(take.words ?? '');
  const seconds = Math.round(Math.min(170, take.kind === 'voice' ? (rows.at(-1)?.end ?? 0) + 1.2 : take.seconds) * 10) / 10;
  if (take.kind !== 'voice') {
    return `generate_audio with seconds ${seconds} and this description, as it is: """${take.brief.trim()}${take.kind === 'music' ? ' Instrumental, no voices.' : ''}"""`;
  }
  const cast = take.newVoice
    ? 'Make one new voice for it with create_voice. The person has agreed to that one voice being saved in their account.'
    : 'Choose the voice yourself from the VoiceCaster library, by its profile: no previews, no auditions, and no new voice saved.';
  return `Speech, dry and close, no music, no room. Who speaks and how: """${take.brief.trim()}""" ${cast} Then extend_audio with it, seconds ${seconds}, and exactly this transcript, its times included: ${JSON.stringify(rows)}`;
}

/** Has one thing recorded and saves it as a WAV file. Takes a minute or three. */
export async function record(take: Take, out: string, signal?: AbortSignal): Promise<void> {
  let done = false;
  const server = new ToolServer(
    [
      {
        name: 'hand_over',
        about: 'Gives the finished recording to the film it was made for.',
        takes: { link: { type: 'string', description: 'The download link of its WAV file: _meta["openai/downloadUrl"] of the resource_link' } },
        needs: ['link'],
        run: async ({ link }) => {
          const address = new URL(String(link));
          if (address.protocol !== 'https:') {
            throw new Error('That is not a download link.');
          }
          const answer = await net.fetch(address.toString(), { signal });
          const data = answer.ok ? Buffer.from(await answer.arrayBuffer()) : null;
          if (!data || data.toString('latin1', 0, 4) !== 'RIFF') {
            throw new Error(answer.ok ? 'That was not a WAV file. Hand over the link of the WAV.' : `The link didn't work (${answer.status}). Ask for the result once more and hand over the new link.`);
          }
          await mkdir(dirname(out), { recursive: true });
          await writeFile(out, data);
          if ((await samples(out, 4000)).every((value) => Math.abs(value) < 0.02)) {
            throw new Error('There is nothing to hear in it. Make it once more and hand that over.');
          }
          done = true;
          return { text: 'It has arrived. You are done.' };
        },
      },
    ],
    'The recording goes here when it is finished.',
  );
  try {
    await errand(
      {
        agent: 'codex',
        ask: [
          `Make one recording with your Sound tool and hand it over. Nothing besides: no files, no commands, no player, and no second take unless the first one failed or is sent back. It is checked by ear where it goes, so you don't need to review it.\n\n1. ${job(take)}\n2. When it is finished, call hand_over with the download link of its WAV file (_meta["openai/downloadUrl"] of the resource_link). Pass it from result to tool; never write it out.\n3. Answer with one line: done, or what went wrong.`,
        ],
        servers: [server.describe()],
        signal,
      },
      async (_room, words) => {
        if (!done) {
          throw new Error(`Nothing was recorded. Codex said: ${words.replace(/https?:\/\/\S+/g, '').slice(-300) || 'nothing'}`);
        }
      },
    );
  } finally {
    server.close();
  }
}
