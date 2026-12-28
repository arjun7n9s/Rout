# native

Parts of Rout written in [Blood](https://blood-lang.org), a young language that compiles to native code. Blood is pre-alpha, so Rout never depends on these: when one is missing or doesn't load, the TypeScript next to it does the job, slower or with less.

- `files` becomes `rout_files.dll`. It watches your folders and keeps an index of the file names in them, which is how the IDE's tree stays current and how Ctrl+K finds a file from a few letters. Rout loads it on a thread of its own (`src/main/files-worker.ts`).
- `hub` becomes `rout-hub.exe`, an MCP server that Rout hands to every agent it starts. It's how agents in a folder share its memory, read each other's chats, leave notes and see the shelf. It reads Rout's own files and only ever appends to them. `node tests/hub-test.mjs` runs it with a stand-in agent.
- `web` becomes `rout-web.exe`, a second MCP server, which reads web pages for agents: up to a dozen at once, as Markdown, without a browser. It fetches with Blood's own HTTP client and hands the HTML to parts of [Crimson](https://github.com/nyfeblade/crimson-browser), a browser engine written in Blood, that aren't allowed to touch anything. Off unless you turn it on in Settings > Agents, because Blood's TLS hasn't been audited. `node tests/web-test.mjs` tries it on real pages.
- `shell` is an experiment that doesn't ship: Rout's window without Electron. Blood's UI library draws the interface, web pages run in the WebView2 that comes with Windows, and other apps are docked like in Rout. `npm run native:shell` builds and opens it.
- `slideover` is a model, not code that ships. It describes how a panel opens above a docked app (the picture, the hole, what can go wrong halfway) and checks every order things can happen in. It found three ways to break 0.1.4, which are now in `tests/veil-test.mjs`. If you change the rules in `docks.ts` or `slideover.ts`, change them here too and see if it still holds.

```
npm run native:test     # their tests; downloads the version of Blood Rout uses into .native/
npm run native:build    # builds what ships into native/out/
```

Building also needs LLVM (`winget install LLVM.LLVM`) and the Visual Studio Build Tools with the C++ tools and a Windows SDK.

## Rout without Electron?

What `shell` measured against Rout 0.1.4 on one laptop (i7-13650HX, Windows 11), both with nothing open. It has a fraction of what Rout does, so read this as how low it could go, not as what a finished one would need.

|  | Rout | shell |
| --- | --- | --- |
| On disk | 341 MB | 2 MB (WebView2 is part of Windows) |
| Memory (private) | 463 MB | 130 MB |
| Window on screen after | 2.4 s | 0.45 s |

What it showed along the way:

- Blood draws on top of child windows, with transparency. Leave a part of the window empty and the docked app shows there; draw over it and it's covered, without holes to cut or pictures to take.
- Classic (GDI) apps need a layered child window around them to show up at all.
- Mouse clicks still go to the docked app where something is drawn over it, so panels over one are windows of their own.
- Missing on Windows as of Blood 0.0.25: blur behind panels, tray icons, notifications, and a way to get a window's handle.
