# Rout

One window for your coding agents, your AI chats and your browsing.

I got tired of opening five agent terminals, a couple of chat tabs and a browser every time I sat down to work, then picking the same folder in each one. Rout puts it all in one place. You add a folder once, and every agent you open in it starts right there, with the chats it already had.

Windows first. It's early, expect rough edges.

## What it does

- **Agents.** The sidebar is folders → agents → chats. Each agent is its own CLI talking the [Agent Client Protocol](https://agentclientprotocol.com), one process per folder, so a folder only shows the agents you opened in it. Drag an agent from another folder into the work area to have both side by side.
- **Shared context per folder.** Rout keeps a small `.rout/` folder next to your code: notes, a log of what each agent did, and the chat history. It can also set up an `AGENTS.md` that the agents read when they start. `.rout/` is added to `.git/info/exclude` so it never ends up in your commits.
- **Picks up where you left off.** Close Rout, come back tomorrow: folders, panes and chats are restored, and agents that support it resume their own session.
- **IDE mode.** Your agents docked on the left, a Monaco editor on the right. Files an agent changes reload in the editor.
- **Browser mode.** Real tabs with Google as the search engine, an ad/tracker blocker and bookmark import from Chrome and Brave. "Open in" puts the page in a real Chrome, Brave or Edge window docked right there as a tab, with your own profile, extensions and DRM, so streaming sites work too.
- **Chat drawer.** A chat that works with any model on your AIML API key, plus the ChatGPT and Gemini web apps signed in with your own accounts.
- **Desktop apps, docked.** Click an app in the tray (ChatGPT, Claude, Cursor...) and its actual window opens inside Rout's side panel. Any other open window can be docked the same way.
- **Looks.** Glass over marble wallpapers (Katana, Ronin, Lapis, Kintsugi, Sakura, Obsidian, Amethyst) and a few gradients. Your own wallpaper, accent colour and blur work too.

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

Rout doesn't embed other apps or re-parent their windows (a crash on our side would take your window down with it). It keeps the app's own window lined up with a slot in Rout's layout: moved there with the invisible resize border accounted for, stacked just above Rout, hidden while its tab isn't showing, and handed back as a normal window when you pop it out or quit. Drag a docked window out by its title bar and it pops free. If Rout ever crashes, the next start brings back anything it had hidden. It's the same idea tiling window managers on Windows use.

## Running it

Windows 10/11 and Node 22 or newer.

```
npm install
npm run build
npm start
```

`npm run dev` for hot reload, `npm run typecheck` for TypeScript.

There's a smoke test that starts the built app off-screen with a throwaway profile and goes through the main flows:

```
node tests/smoke.mjs        # UI
node tests/smoke.mjs acp    # also starts the agents (handshake only, no prompts)
node tests/dock-test.mjs    # docks a throwaway window and checks it lines up (add `chrome` to try a real Chrome window)
```

The marble wallpapers come from `scripts/wallpapers.py` (numpy, scipy, pillow) if you want to tweak or add one.

## Where your data goes

- `%APPDATA%\Rout`: window and UI state, the chat API key (encrypted with Electron's safeStorage, i.e. your Windows account) and a custom wallpaper if you set one.
- `<folder>\.rout\`: that folder's chats and notes. Safe to delete.

Nothing is sent anywhere except to the agents, sites and APIs you use.

## Code layout

```
src/main       Electron main process: window, folders, agent host, browser session
src/preload    the small API the UI gets (the renderer has no Node access)
src/renderer   React UI
src/shared     types used on both sides
tests          smoke tests
```

## Not done yet

- DRM video (Netflix, Hotstar and co.) doesn't play in Rout's own tabs. "Open in" Edge or Chrome docks a real browser that plays it.
- Docked windows are real windows layered over Rout, so they step aside while a Rout menu or dialog is open.
- A shared-memory MCP server so agents can read and write `.rout/` directly.
- An installer.

## License

MIT, see [LICENSE](LICENSE).
