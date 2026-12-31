// Pictures made to order, by an agent that can: Codex paints with a ChatGPT plan, Antigravity with a Google plan, Grok
// Build with a Grok plan. Whichever agent directs the film, the painting goes to one that is signed in.
import { copyFile, mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { errand } from './errand';
import { painters, type PainterId } from './stones';

export interface Painted {
  path: string;
  by: string;
}

type Block = { type?: string; data?: string; mimeType?: string; uri?: string; content?: Block };

const EXTENSION: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };

/** Has one picture made and puts it in `out` (without its extension). */
export async function paint(
  want: { prompt: string; shape?: 'square' | 'wide' | 'tall'; like?: string[]; by?: PainterId },
  out: string,
  signal?: AbortSignal,
): Promise<Painted> {
  const list = (await painters()).filter((one) => one.ready);
  const first = list.find((one) => one.id === want.by) ?? list[0];
  if (!first) {
    throw new Error('No agent on this computer can make pictures right now. Sign in to Codex, Antigravity or Grok Build, or find a photo instead.');
  }
  const started = Date.now();
  let shown: { data?: string; type?: string; path?: string } | null = null;
  const take = (block: Block | undefined): void => {
    const inner = block?.content ?? block;
    if (inner?.type === 'image') {
      const uri = inner.uri?.startsWith('file:') ? fileURLToPath(inner.uri) : inner.uri;
      shown = { data: inner.data, type: inner.mimeType, path: uri && isAbsolute(uri) ? uri : undefined };
    }
  };
  const models = (want.like ?? []).slice(0, 4).map((path, i): [string, string] => [path, `reference-${i + 1}${extname(path)}`]);
  const shape = { square: 'square, 1:1', wide: 'landscape, 3:2 or wider', tall: 'portrait, 2:3 or taller' }[want.shape ?? 'square'];
  return errand(
    {
      agent: first.id,
      bring: models,
      ask: [
        ...models.map(([, name]) => `Look at ${name} in this folder first and use it as a reference.`),
        `Use your built-in image generation tool to make exactly one picture, then save it in the current folder as picture.png. Don't write code to draw it, don't make variants, and don't say more than one line.\n\nShape: ${shape}.\n\nThe picture:\n${want.prompt}`,
      ],
      onUpdate: (update) => {
        if (update.sessionUpdate === 'agent_message_chunk') {
          take(update.content as Block);
        } else if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
          ((update.content ?? []) as Block[]).forEach(take);
        }
      },
      signal,
    },
    async (room, words) => {
      // The file it saved, else the picture it showed, else where it keeps its own.
      const files = await Promise.all((await readdir(room)).filter((name) => /^(?!reference-).*\.(png|jpe?g|webp)$/i.test(name)).map(async (name) => ({ path: join(room, name), at: (await stat(join(room, name))).mtimeMs })));
      const saved = files.filter((file) => file.at >= started - 2000).sort((a, b) => b.at - a.at)[0]?.path;
      const seen = shown as { data?: string; type?: string; path?: string } | null;
      const from = saved ?? (seen?.path && (await stat(seen.path).catch(() => null)) ? resolve(seen.path) : null);
      await mkdir(dirname(out), { recursive: true });
      if (from) {
        const path = `${out}${extname(from).toLowerCase()}`;
        await copyFile(from, path);
        return { path, by: first.name };
      }
      if (seen?.data) {
        const path = `${out}${EXTENSION[seen.type ?? ''] ?? '.png'}`;
        await writeFile(path, Buffer.from(seen.data, 'base64'));
        return { path, by: first.name };
      }
      throw new Error(`${first.name} made no picture. It said: ${words.slice(-300) || 'nothing'}`);
    },
  );
}
