# Rout

One window for your coding agents, your AI chats and your browsing.

I got tired of opening five agent terminals, a couple of chat tabs and a browser every time I sat down to work, then picking the same folder in each one. Rout puts it all in one place. You add a folder once, and every agent you open in it starts right there, with the chats it already had.

Windows first. It's early, expect rough edges.

## What it does

- **Agents.** The sidebar is folders → agents → chats. Each agent is its own CLI talking the [Agent Client Protocol](https://agentclientprotocol.com), one process per folder, so a folder only shows the agents you opened in it. Drag an agent from another folder into the work area to have both side by side.
- **Shared context per folder.** Rout keeps a small `.rout/` folder next to your code: notes, a log of what each agent did, and the chat history. It can also set up an `AGENTS.md` that the agents read when they start. `.rout/` is added to `.git/info/exclude` so it never ends up in your commits.
- **Picks up where you left off.** Close Rout, come back tomorrow: folders, panes and chats are restored, and agents that support it resume their own session.
- **IDE mode.** Your agents docked on the left, a Monaco editor on the right. Files an agent changes reload in the editor.
- **Browser mode.** Real tabs with Google as the search engine, an ad/tracker blocker, bookmark import from Chrome and Brave, and a button to send the page to Chrome, Brave or Edge (handy for streaming sites that need DRM).
- **Chat drawer.** A chat that works with any model on your AIML API key, plus the ChatGPT and Gemini web apps signed in with your own accounts.
- **Desktop apps tray.** The AI desktop apps you have installed, one click away in the top right.
- A glass look you can change: presets, your own wallpaper, accent colour, blur.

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
```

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

- DRM video (Netflix, Hotstar and co.) doesn't play inside Rout yet. Use the "open in" buttons.
- Desktop apps open in their own windows; docking them inside Rout is still on the list.
- A shared-memory MCP server so agents can read and write `.rout/` directly.
- An installer.

## License

MIT, see [LICENSE](LICENSE).
