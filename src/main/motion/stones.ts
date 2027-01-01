// What Motion works with: engines, models, programs, and accounts that can paint. Rout's installer has none of the big
// ones in it. Each is fetched when the person wants it, from a fixed address, and checked against its checksum.
import { existsSync } from 'node:fs';
import { readdir, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Stone } from '../../shared/motion';
import { codexHome } from '../agents';
import { enter, libraries } from './accounts';
import { engineReady } from './engine';
import { WHISPER_FOLDER } from './hear';
import { BLOODMOTION, download, engineFolder, locate, run, toolsHome, unpack } from './programs';

interface Part {
  url: string;
  sha256: string;
  /** Where it goes in the tools folder. */
  to: string;
  /** For a zip: it's unpacked into a folder, `to`, that then has this file in it. */
  holds?: string;
}
const part = (url: string, sha256: string, to: string, holds?: string): Part => ({ url, sha256, to, ...(holds ? { holds } : {}) });

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist';
const RUNNER: Part[] = [
  part(`${ORT}/ort.jspi.bundle.min.mjs`, 'd00754f28680c3e6a7d2cdf71f88f6d751da28b22af5aa72009ba22accb15cc4', 'runner/ort.jspi.bundle.min.mjs'),
  part(`${ORT}/ort-wasm-simd-threaded.jspi.wasm`, 'b89a3efceeb6df2ba29a66fef59f48fd7b7c22a62af54c3cfe05e63863a07fd5', 'runner/ort-wasm-simd-threaded.jspi.wasm'),
  part(`${ORT}/ort-wasm-simd-threaded.jspi.mjs`, 'eeb051cdbdb9f6edd8992cb4f81ad3c94ad01e4d8f767ffb415143e8afc41fc5', 'runner/ort-wasm-simd-threaded.jspi.mjs'),
];
const KOKORO = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231';
const MISAKI = 'https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data';
const EARS = part('https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip', 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b', WHISPER_FOLDER, 'whisper-cli.exe');
const WHISPER = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1';
const SCULTA = 'https://cdn.jsdelivr.net/npm/sculta-3d@0.6.0';
const SIGLIP = 'https://huggingface.co/Xenova/siglip-base-patch16-224/resolve/4649052661e53c7000355844105f8a1792088239';

interface Fetched {
  id: string;
  name: string;
  what: string;
  megabytes: number;
  needed?: boolean;
  parts: Part[];
}

/** What Rout can fetch by itself. */
const FETCHED: Fetched[] = [
  {
    id: 'cutout',
    name: 'Cutouts',
    what: 'Lifts a subject off its background: people, objects, even bicycle spokes. BEN2, runs on your graphics card',
    megabytes: 237,
    parts: [...RUNNER, part('https://huggingface.co/onnx-community/BEN2-ONNX/resolve/c552aa82688edce09f0ac9d2e31ad53d9d629010/onnx/model_fp16.onnx', 'dfdc25f421f32a0d1268e0f2ff2153d340e8f1d52d3dd16f5dc33c1ce85cedf1', 'models/ben2.onnx')],
  },
  {
    id: 'voice',
    name: 'Voices',
    what: 'Nine English narrators that speak offline, with the time of every word. Kokoro',
    megabytes: 121,
    parts: [
      ...RUNNER,
      // This one also says how long each sound lasts, so Rout knows when every word is spoken.
      part('https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/dd4401a9add81ac692d20e240d22ec9dda82cc29/onnx/model_quantized.onnx', 'c0c02b3299fd97c34ea92a98e6d41eaa1a739c8f77bf685aac34bd7b34c1132c', 'models/narrator.onnx'),
      part(`${MISAKI}/us_gold.json`, 'dc414872a49a28ae6c141463d502fd945f3b2fde040484fdc47d00cc4612686f', 'voice/us_gold.json'),
      part(`${MISAKI}/us_silver.json`, 'de8f67be911bb6c659187b4a65fd966b6a30e56350e0f790d763210b053ac475', 'voice/us_silver.json'),
      part(`${KOKORO}/voices/af_heart.bin`, 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b', 'voice/af_heart.bin'),
      part(`${KOKORO}/voices/af_bella.bin`, 'f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b', 'voice/af_bella.bin'),
      part(`${KOKORO}/voices/af_nicole.bin`, 'cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a', 'voice/af_nicole.bin'),
      part(`${KOKORO}/voices/am_fenrir.bin`, 'c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43', 'voice/am_fenrir.bin'),
      part(`${KOKORO}/voices/am_michael.bin`, '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1', 'voice/am_michael.bin'),
      part(`${KOKORO}/voices/am_puck.bin`, 'fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0', 'voice/am_puck.bin'),
      part(`${KOKORO}/voices/bf_emma.bin`, '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73', 'voice/bf_emma.bin'),
      part(`${KOKORO}/voices/bm_george.bin`, 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc', 'voice/bm_george.bin'),
      part(`${KOKORO}/voices/bm_fable.bin`, 'f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1', 'voice/bm_fable.bin'),
    ],
  },
  {
    id: 'ears',
    name: 'Ears',
    what: 'Writes down English speech with the time of every word, for captions and cuts. Whisper',
    megabytes: 69,
    parts: [EARS, part(`${WHISPER}/ggml-base.en-q5_1.bin`, '4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f', 'models/whisper-en.bin')],
  },
  {
    id: 'ears-all',
    name: 'Ears for every language',
    what: 'The same for a hundred languages, Hindi and Telugu too, and sharper in English',
    megabytes: 583,
    parts: [EARS, part(`${WHISPER}/ggml-large-v3-turbo-q5_0.bin`, '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2', 'models/whisper-all.bin')],
  },
  {
    id: 'depth',
    name: 'Depth',
    what: 'Sees how far away things in a photo are, so a camera can move through a still picture. Depth Anything V2',
    megabytes: 68,
    parts: [...RUNNER, part('https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_fp16.onnx', '2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04', 'models/depth.onnx')],
  },
  {
    id: 'flow',
    name: 'Slow motion',
    what: 'Draws the pictures between two frames, so a slowed down clip flows, and blurs what runs fast like a shutter does. Comes by itself when a film needs it. RIFE',
    megabytes: 41,
    parts: [...RUNNER, part('https://huggingface.co/t9749/rife-4.25-lite-onnx/resolve/8d1488a82e19fd2f2ca5b3ee1d1bfacd6787b9df/rife_v425lite.onnx', '702802d0862ab78f2d72133c6bc3768e7e89b81756f7cd51d1055a2fe3d06577', 'models/flow.onnx')],
  },
  {
    id: 'eyes',
    name: 'Eyes',
    what: 'Knows where people look first in a frame. It learned that from sixty-two people whose eyes were followed. Comes by itself when a film is looked at. MSI-Net on UEyes',
    megabytes: 54,
    parts: [...RUNNER, part('https://github.com/khawkins98/foveacast-training/releases/download/v0.2.0/foveacast-v3-1s-fp16.onnx', '4b9fdc2734e36c612a120ab7b0050ae276723160ccc625c6f554e906dd6345d5', 'models/eyes.onnx')],
  },
  {
    id: 'shapes',
    name: 'Models',
    what: 'Builds things in three dimensions for a film, from a script: devices, products, machines. Comes by itself when a film needs one. Sculta',
    megabytes: 3,
    parts: [
      part(`${SCULTA}/lib/edge.mjs`, '0f79eba526c56752499ee632ff3d18a3949c7395691748521f999bfae6779fe9', 'shapes/edge.mjs'),
      part(`${SCULTA}/wasm/sculta.wasm`, 'b8188da772454b221d22920aca8aee7d3db8b52160c7cad7db439dd3d3265457', 'shapes/sculta.wasm'),
    ],
  },
  {
    id: 'props',
    name: 'Prop house',
    what: 'The catalogue of eighty thousand 3D models people built and gave away. Each comes when a film wants it. Opens by itself the first time one is looked for. Objaverse',
    megabytes: 8,
    parts: [part('https://raw.githubusercontent.com/arjun7n9s/Rout/676b120a4b45f77dda0ed837f52f8c247ca505c8/data/props-1.gz', 'e69155d3fab78ff60f08019902f1b1fda63456cadd9067b4f6caeb5a69670bb6', 'props/props-1.gz')],
  },
  {
    id: 'sense',
    name: 'Sense for pictures',
    what: 'Knows what a picture shows, so of a hundred finds the right ones come first. Comes by itself the first time something is looked for. SigLIP',
    megabytes: 180,
    parts: [
      ...RUNNER,
      part(`${SIGLIP}/onnx/vision_model_q4f16.onnx`, 'c9eb383bddf748212d240d90ca765415137d7994c60dd8be97bdb3adad30c682', 'models/sense-sees.onnx'),
      part(`${SIGLIP}/onnx/text_model_q4f16.onnx`, '195b9dd5173188e8bd324e90d903d54e85e68a0ff29e1d4e79a7d8a0da053335', 'models/sense-reads.onnx'),
      part(`${SIGLIP}/tokenizer.json`, '4a17c975210be5ab4c36b47d8dae4eefb866dbfb1e676e394aad85dc30a3ae08', 'sense/words.json'),
    ],
  },
];

const YTDLP = part('https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp.exe', '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6', 'yt-dlp-2026.12.12.exe');

const running = new Map<string, { progress: number; stop: AbortController }>();
const failed = new Map<string, string>();
let tell: (stones: Stone[]) => void = () => undefined;

export function onStones(callback: (stones: Stone[]) => void): void {
  tell = callback;
}

const here = (one: Part): boolean => existsSync(join(toolsHome(), one.to, one.holds ?? ''));
const has = (parts: Part[]): boolean => parts.every(here);
export const hasStone = (id: string): boolean => has(FETCHED.find((one) => one.id === id)?.parts ?? [{ url: '', sha256: '', to: '?' }]);

/** The program that brings in a video by its link: Rout's own copy first, it's the newer one. */
export async function watcher(): Promise<string | null> {
  const own = join(toolsHome(), YTDLP.to);
  return existsSync(own) ? own : locate('yt-dlp');
}

let blenderPath: string | null | undefined;
export async function blender(): Promise<string | null> {
  if (blenderPath === undefined) {
    blenderPath = null;
    const folder = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Blender Foundation');
    const versions = (await readdir(folder).catch(() => [])).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    const found = versions.map((name) => join(folder, name, 'blender.exe')).find((path) => existsSync(path));
    blenderPath = found ?? (await locate('blender'));
  }
  return blenderPath;
}

export type PainterId = 'codex' | 'antigravity' | 'grok-build';

/** Agents on this computer that can make pictures with the account they're signed in to. */
export async function painters(): Promise<Array<{ id: PainterId; name: string; ready: boolean; detail: string }>> {
  const home = homedir();
  const list: Array<{ id: PainterId; name: string; command: string; with: string; signedIn: boolean }> = [
    { id: 'codex', name: 'Codex', command: 'codex', with: 'your ChatGPT plan', signedIn: existsSync(join(codexHome(), 'auth.json')) },
    { id: 'antigravity', name: 'Antigravity', command: 'agy', with: 'your Google plan', signedIn: existsSync(join(home, '.gemini')) },
    { id: 'grok-build', name: 'Grok Build', command: 'grok', with: 'your Grok plan', signedIn: existsSync(join(home, '.grok', 'auth.json')) },
  ];
  return Promise.all(
    list.map(async (one) => {
      const here = Boolean(await locate(one.command));
      return { id: one.id, name: one.name, ready: here && one.signedIn, detail: !here ? 'not installed' : one.signedIn ? `paints with ${one.with}` : 'signed out' };
    }),
  );
}

/** Some ChatGPT plans come with a sound studio: music, effects and voices, recorded on request. Codex is the door to it. */
export async function studio(): Promise<boolean> {
  const home = codexHome();
  if (!existsSync(join(home, 'auth.json')) || !(await locate('codex'))) {
    return false;
  }
  const shelves = await readdir(join(home, 'plugins', 'cache')).catch(() => [] as string[]);
  return shelves.some((shelf) => existsSync(join(home, 'plugins', 'cache', shelf, 'audiogen')));
}

export async function stones(): Promise<Stone[]> {
  const state = (id: string, ready: boolean): Pick<Stone, 'state' | 'progress'> => {
    const now = running.get(id);
    return now ? { state: 'getting', progress: now.progress } : ready ? { state: 'ready' } : { state: failed.has(id) ? 'failed' : 'missing' };
  };
  const [ffmpeg, link, three, painting, recording, shelves] = await Promise.all([locate('ffmpeg'), watcher(), blender(), painters(), studio(), libraries()]);
  const list: Stone[] = [
    {
      id: 'engine',
      name: 'Film engine',
      what: 'Draws every frame, checks the film for faults and writes the video. bloodmotion, written in Blood',
      detail: engineReady() ? `bloodmotion ${BLOODMOTION.version}` : (failed.get('engine') ?? ''),
      megabytes: BLOODMOTION.megabytes,
      needed: true,
      ...state('engine', engineReady()),
    },
    {
      id: 'ffmpeg',
      name: 'FFmpeg',
      what: 'Reads and writes every video and sound format',
      detail: ffmpeg ? 'installed' : 'Install it with "winget install Gyan.FFmpeg", then look again',
      needed: true,
      state: ffmpeg ? 'ready' : 'missing',
    },
    ...FETCHED.map((one) => ({
      id: one.id,
      name: one.name,
      what: one.what,
      detail: failed.get(one.id) ?? '',
      megabytes: one.megabytes,
      ...state(one.id, has(one.parts)),
    })),
    {
      id: 'watch',
      name: 'Video links',
      what: 'Watches a video from its link to learn how it was edited. yt-dlp',
      detail: link ? (link.startsWith(toolsHome()) ? "Rout's copy" : 'installed') : (failed.get('watch') ?? ''),
      megabytes: 18,
      ...state('watch', Boolean(link)),
    },
    {
      id: 'blender',
      name: 'Blender',
      what: 'For what the studio in Rout can\'t do: cloth, smoke, hair, things that break',
      detail: three ? (/Blender (\d+\.\d+)/.exec(three)?.[0] ?? 'installed') : 'Get it from blender.org if you want 3D',
      state: three ? 'ready' : 'missing',
    },
    ...painting.map((one) => ({
      id: `paint-${one.id}`,
      name: `Pictures by ${one.name}`,
      what: 'Makes pictures for a film with an account you already have. No key needed',
      detail: one.detail,
      state: one.ready ? ('ready' as const) : ('missing' as const),
    })),
    ...(recording
      ? [
          {
            id: 'studio',
            name: 'Sound studio',
            what: 'Records real music, effects and voices for a film. Without it Rout plays its own',
            detail: 'comes with your ChatGPT plan, by way of Codex',
            state: 'ready' as const,
          },
        ]
      : []),
    ...shelves,
  ];
  return list;
}

const announce = async (): Promise<void> => tell(await stones());

/** Hands a library the key it wants, or takes it back. */
export async function enterLibrary(id: string, value: string): Promise<void> {
  await enter(id, value);
  await announce();
}

export function stopStone(id: string): void {
  running.get(id)?.stop.abort();
}

/** Fetches one. What's there already isn't fetched again. */
export async function getStone(id: string): Promise<void> {
  if (running.has(id)) {
    return;
  }
  const home = toolsHome();
  const parts = id === 'watch' ? [YTDLP] : id === 'engine' ? [] : (FETCHED.find((one) => one.id === id)?.parts ?? null);
  if (!parts) {
    throw new Error("Rout can't fetch that by itself.");
  }
  const job = { progress: 0, stop: new AbortController() };
  running.set(id, job);
  failed.delete(id);
  let told = 0;
  const step = (share: number) => {
    job.progress = share;
    if (Date.now() - told > 250) {
      told = Date.now();
      void announce();
    }
  };
  await announce();
  try {
    if (id === 'engine') {
      const zip = join(home, 'engine.zip');
      await download(BLOODMOTION, zip, (share) => step(share * 0.94), job.stop.signal);
      await unpack(zip, engineFolder());
      await rm(zip, { force: true });
    } else {
      const wanted = parts.filter((one) => !here(one));
      // Rough shares by kind: the model is nearly all of it.
      const weight = (one: Part): number => (/\.onnx$|\.bin$/.test(one.to) && one.to.startsWith('models/') ? 20 : /\.wasm$|\.exe$/.test(one.to) ? 4 : 1);
      const total = wanted.reduce((sum, one) => sum + weight(one), 0) || 1;
      let done = 0;
      for (const one of wanted) {
        const target = join(home, one.holds ? `${one.to}.zip` : one.to);
        await download(one, target, (share) => step((done + weight(one) * share) / total), job.stop.signal);
        if (one.holds) {
          await unpack(target, join(home, one.to));
          await rm(target, { force: true });
        }
        done += weight(one);
      }
    }
  } catch (error) {
    if (!job.stop.signal.aborted) {
      failed.set(id, error instanceof Error ? error.message : String(error));
      throw error;
    }
  } finally {
    running.delete(id);
    await announce();
  }
}

export async function lookAgain(): Promise<Stone[]> {
  blenderPath = undefined;
  await Promise.all(['ffmpeg', 'ffprobe', 'yt-dlp', 'blender', 'codex', 'agy', 'grok'].map((name) => locate(name, true)));
  return stones();
}

/** Megabytes the tools take on disk. */
export async function toolsSize(): Promise<number> {
  let bytes = 0;
  const walk = async (folder: string): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
      } else {
        bytes += (await stat(path).catch(() => null))?.size ?? 0;
      }
    }
  };
  await walk(toolsHome());
  return Math.round(bytes / 1e6);
}

export async function blenderVersion(): Promise<string> {
  const path = await blender();
  return path ? ((await run(path, ['--version'], { timeout: 20_000 })).stdout.split(/\r?\n/)[0] ?? '') : '';
}
