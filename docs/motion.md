# Motion

Films made by talking about them, and by hand. It's the fourth mode, Ctrl+4.

## How it goes

You write what you want, the way you'd say it to an editor sitting next to you:

> Watch the first 80 seconds of this and make me one in the same style about my app: `https://youtube.com/…`

The agent you picked goes to work, and you see what it does as it does it: the frames it looks at, the pictures it orders, the storyboard, the voice. The film is in the preview from the first scene on. Say something in between and it goes right into the work.

Then you change things.

- **In words.** "The robots are just boxes", "hit harder", "make the ending the best second of the film".
- **By pointing.** Click something in the picture and say what's wrong with it. The agent knows what "this" is.
- **By hand.** Drag clips, pull their edges, split, set volume and speed, double-click words in the picture to rewrite them. Ctrl+Z works across everything, also what the agent did. It's told what you changed and leaves it alone.
- **By choosing.** Ask for directions and it puts up two or three moving samples to pick from.

Every message has a "Go back to before this". Rout remembers what you like when you correct it (Tools, at the bottom), and starts the next film from there.

## What the agent can do

It gets these as MCP tools, whichever agent it is:

| | |
| --- | --- |
| See | `look` at any moment, strip or scene, as real frames in a second or two. `watch` a video from its link: cuts, pace, moves, words. `pace` measures its own film against the reference |
| Hear | `listen` for loudness, beats, silences and every word with its time, or for the mix itself |
| Check | `check` finds text that's cut off, covered or hard to read, missing files, scripts that break, scenes where nothing moves |
| Scenes | `scene` writes one, puts it on the timeline and shows it, in one call. The kit has cameras, type, transitions, and pins that make a painted figure nod, wave and talk |
| Pictures | `imagine` has them painted, whole sheets at once, each thing cut out clean and named. `find` searches photos, old film, icons, fonts, sounds and 3D models, `capture` takes web pages, `cutout`, `depth` |
| Footage | `footage`: ramps, freezes, looks, reframing that follows the subject, voice clean-up |
| Sound | `speak`, `music` and `sound` |
| 3D | `blender`, when you have it, and three.js |
| You | `storyboard`, `ask` with moving samples, `remember` |

When it's done, Rout checks the film itself and sends faults back before you have to find them.

## What it runs on

Rout's installer has none of the big parts in it. The Tools tab fetches each when you want it, from its makers, checked against a known hash. They run on your computer:

- [bloodmotion](https://github.com/bikinmotion/bloodmotion), written in Blood, draws the frames, checks the film and writes the video.
- BEN2 cuts subjects out, Depth Anything sees depth in photos, Whisper writes down speech, Kokoro speaks. On the graphics card where that helps.
- FFmpeg and, if you want 3D, Blender are taken from your computer.

Some things go through accounts you already have, and count against those plans:

- Pictures are painted by Codex, Antigravity or Grok Build, whichever you're signed in to.
- Some ChatGPT plans come with a sound studio. Then music, effects and voices can be recorded there. Without one, Rout plays its own.

No keys, nothing extra to pay.

## A film is a folder

They're in `Videos\Rout`, and nothing in them is a secret format:

```
index.html              the timeline: scenes, footage, sound
compositions/*.html     a scene each
assets/                 pictures, sound, fonts
renders/                finished videos
.rout/                  the chat, the history, where everything came from
```

It's the [HyperFrames](https://github.com/heygen-com/hyperframes) format: HTML whose elements have times. The preview plays it in Chromium, the engine draws the same page frame by frame. `.rout/credits.json` lists where every picture and sound is from and under which licence.

## What to know

- The film engine is brand new. If it can't draw something, `check` says so.
- The narrators that come with it speak English. Other languages need the sound studio, or your own voice: any phone recording will do.
- Lifting a moving person out of a video takes about half a minute for each second.
- [GSAP](https://gsap.com/community/standard-license/) moves things in films. It's free, also for commercial work, but its licence isn't an open source one.

## Working on it

`src/main/motion/tools.ts` has every tool with its description, which is all the agent knows about it. A tool should save the agent a detour: when you see one write its own script in the middle of a film, that's a missing tool. The guides it reads are in `resources/motion/guides`. Their examples are real scenes that play as they are; keep it that way.

```
node tests/motion-test.mjs                                        # a whole film, with a stand-in for the agent
node --import ./tests/ts-hooks.mjs tests/motion-markup-test.mjs   # also: rhythm, sound, footage
```

Set `ROUT_MOTION_TOOLS` to a folder with the tools in it, and the first one draws, checks and writes the film too.
