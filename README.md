<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/wordmark.png">
    <img alt="Rout" src="docs/wordmark-ink.png" width="420">
  </picture>
</p>

One window for your coding agents, your AI chats, your browsing and the desktop apps you live in.

I got tired of opening five agent terminals, a couple of chat tabs and a browser every time I sat down to work, then picking the same folder in each one. Rout puts it all in one place. You add a folder once, and every agent you open in it starts right there, with the chats it already had.

Windows first. It's early, expect rough edges.

## Download

<a href="https://github.com/arjun7n9s/Rout/releases/latest"><img src="build/icon.png" width="56" align="left" alt="Rout icon"></a>

**[Download Rout for Windows](https://github.com/arjun7n9s/Rout/releases/latest)**<br>
Windows 10 or 11, 64-bit. Versions are 0.x for now: an early preview.

<br clear="left">

Rout keeps itself up to date. It checks for a new release every few hours, downloads it in the background and installs it when you restart (or the next time you quit).

The installer isn't code-signed yet, so Windows SmartScreen may say it doesn't recognise the app. Click **More info**, then **Run anyway**.

## What it does

- **Agents.** The sidebar is folders → agents → chats. Each agent is its own CLI talking the [Agent Client Protocol](https://agentclientprotocol.com), one process per folder, so a folder only shows the agents you opened in it. Drag an agent from another folder into the work area to have both side by side.
- **Shared context per folder.** Rout keeps a small `.rout/` folder next to your code: notes, a log of what each agent did, and the chat history. With sharing on, agents that support MCP can look up a decision or an earlier reply with `recall` and leave notes for each other. Rout can also set up an `AGENTS.md` for the folder. `.rout/` is added to `.git/info/exclude` so it never ends up in your commits.
- **Project continuity** (in source builds). Type a question in another agent’s chat and click **Context**. Rout looks for related exchanges, later corrections and work still in progress. Turn on **Settings → Agents → Project continuity** for that folder to include excerpts with each prompt. They can reach the agent’s provider. You still pick who does what.
- **Picks up where you left off.** Close Rout, come back tomorrow: folders, panes and chats are restored, and agents that support it resume their own session.
- **IDE mode.** Your agents docked on the left, a Monaco editor on the right. Files an agent changes reload in the editor. Markdown, images, PDFs, video, audio, CSV, fonts and 3D / CAD models (STL, OBJ, glTF, 3MF, STEP, IGES) open in a viewer, with a Preview / Code switch where both make sense. Anything else shows as hex.
- **Browser mode.** Real tabs with Google as the search engine, an ad/tracker blocker and bookmark import from Chrome and Brave. Each tab can switch between Rout's own engine and a real Chrome, Brave or Edge window docked right there, with your own profile, extensions and DRM, so streaming sites work too. The page comes along when you switch.
- **Motion** (in source builds). Make a video by talking about it. Say what you want, drop in footage, or paste a link to a video whose style you like. The agent you pick watches it, writes the script, digs up photos and old film (or has pictures painted), gets a voice and a score, and edits. It can explain how something works, too: what the voice says stands there as a thing in 3D, is opened, weighed, raced or cut in two, and something new comes with every phrase. Pick a style from fifteen that play on the first page, or leave it to the agent. When a film needs somebody to tell it, it draws one: a host with big hands who sits on a sofa, gets a blackboard and acts to every word. It brings 145 editing techniques along that you can browse and drop in yourself, and a studio with eighty thousand free models to build scenes from. For a film about a web app it opens the app, uses it and films that. Any other program you show it once, and it films you doing it, with a camera that follows your clicks. Drop in the raw clips of a trip and it lays a first cut on the beat in under a minute. The film plays in the preview while it's being made. Press E and a light shows where people look first. Point at something and say "slower", or take over: cut, bend the speed, move the camera, grade and join clips yourself, live in the picture, and it works on from there. More in [docs/motion.md](docs/motion.md).
- **Chat drawer.** A chat that works with any model on your AIML API key, plus the ChatGPT and Gemini web apps signed in with your own accounts.
- **Desktop apps, docked.** Click an app in the tray (ChatGPT, Claude, Cursor...) and its actual window opens inside Rout's side panel (the button next to the tray, or Ctrl+Shift+B, shows and hides it). Any other open window can be docked the same way. Agent panes have a Terminal / Desktop switch too: the chat with the agent's CLI, or the agent's own desktop app docked in the pane (Kiro, Cursor, Antigravity and Bob open the pane's folder).
- **Looks.** Glass over marble wallpapers (Katana, Ronin, Lapis, Kintsugi, Sakura, Obsidian, Amethyst) and a few gradients. Your own wallpaper, accent colour and blur work too.
- **Settings** (the gear at the bottom of the sidebar, or Ctrl+,): what docked apps do when Rout closes, start with Windows, notifications when an agent finishes or needs you, search engine, interface size and more.

## Agents

Anything that speaks ACP is easy to add. These work out of the box if you have them installed:

| Agent | Started with |
| --- | --- |
| Claude Code | `npx @agentclientprotocol/claude-agent-acp` |
| Codex | `npx @agentclientprotocol/codex-acp` |
| Grok Build | `grok agent stdio` |
| Kiro | `kiro-cli acp` |
| Hermes | `hermes acp` |
| Antigravity | `agy acp` (needs a CLI recent enough to have ACP) |
| IBM Bob | `npx @ibm/bob acp` |
| Gemini CLI | `npx @google/gemini-cli --acp` (with `GEMINI_API_KEY`) |

You sign in to each agent the usual way (Rout opens a terminal for it when needed). Rout never sees those credentials.

The tray knows about ChatGPT, Claude, Gemini, Grok, Cursor, Kiro, Antigravity, IBM Bob and Vector, and shows whichever of them are installed.

## How docking works

A docked app really lives inside Rout's window: Rout makes the app's own window a child of its window (and swaps its frame styles for child ones). It leaves the taskbar and Alt+Tab, moves with Rout without any lag, gets clipped to its slot, and clicking into it keeps Rout the active window. When its tab isn't showing it's parked out of view; when you pop it out, undock it or quit Rout, it gets its original styles back and is a normal window again.

Docked windows share Rout's keyboard input, and Windows never hands focus to a child window by itself, so Rout does it: whatever you click (a docked app or Rout's own UI) is what you type into.

Two honest caveats:

- Rout turns off Chromium's DirectComposition for its own window (GPU acceleration stays on). Without that, classic Win32 apps would be invisible once docked; Chromium-based ones show either way.
- If Rout itself crashed, Windows would close the docked windows with it (Chrome restores its tabs). A normal quit always hands them back first.

## Running it

Windows 10/11 and Node 22 or newer.

```
npm install
npm run build
npm start
```

`npm run dev` for hot reload, `npm run typecheck` for TypeScript, `npm run dist` to build the installer into `dist/`.

To try a build next to the Rout you use every day, give it a profile of its own: `dist\win-unpacked\Rout.exe --profile=D:\rout-test`.

There's a smoke test that starts the built app off-screen with a throwaway profile and goes through the main flows:

```
node tests/smoke.mjs        # UI
node tests/smoke.mjs acp    # also starts the agents (handshake only, no prompts)
node tests/dock-test.mjs    # embeds a test window and checks it (add `chrome` to try a real Chrome window)
node tests/dock-visual.mjs  # same, but puts Rout on screen for ~2 s and saves a screenshot
node tests/packaged.mjs     # starts the build from `npm run dist` and checks it
node tests/console-test.mjs # agents' tools must never open a console window
node tests/quit-test.mjs    # docked apps kept or closed when Rout quits, per Settings
node tests/motion-test.mjs  # a film from the first message to the video, with a stand-in for the agent
node tests/bench-test.mjs   # the workbench behind it, asked for several things at once
```

The marble wallpapers come from `scripts/wallpapers.py` (numpy, scipy, pillow) if you want to tweak or add one.

## Where your data goes

- `%APPDATA%\Rout`: window and UI state, the chat API key (encrypted with Electron's safeStorage, i.e. your Windows account) and a custom wallpaper if you set one.
- `<folder>\.rout\`: that folder's chats and notes. Safe to delete.
- `Videos\Rout`: your films, one folder each. The tools Motion fetches are in `%APPDATA%\Rout\motion`.

Nothing is sent anywhere except to the agents, sites and APIs you use.

## Code layout

```
src/main       Electron main process: window, folders, agent host, browser session
src/main/motion  films: the agent's tools, the film engine, models, sound
src/preload    the small API the UI gets (the renderer has no Node access)
src/renderer   React UI
src/shared     types used on both sides
resources/motion  what films start with, and the guides agents read
tests          smoke tests
```

## Not done yet

- If a player asks for Widevine and this tab can’t supply it, Rout suggests trying the page in Chrome or Brave. It never switches browsers for you. Playback quality is still up to the site.
- Docked apps are native windows inside Rout's window, so they step aside while a Rout dialog is open (menus, the sidebar and the chat drawer float over them).
- Code signing for the installer.

## License

MIT, see [LICENSE](LICENSE).

Brand icons come from [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT). The 3D viewer reads STEP and IGES files with [occt-import-js](https://github.com/kovacsv/occt-import-js), Open CASCADE compiled to WebAssembly (LGPL-2.1). It ships as its own file, and its license texts are in the app's `resources/licenses` folder.
