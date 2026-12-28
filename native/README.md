# native

Parts of Rout written in [Blood](https://blood-lang.org), a young language that compiles to native code. Blood is pre-alpha, so Rout never depends on these: when one is missing or doesn't load, the TypeScript next to it does the job, slower or with less.

- `files` becomes `rout_files.dll`. It watches your folders and keeps an index of the file names in them, which is how the IDE's tree stays current and how Ctrl+K finds a file from a few letters. Rout loads it on a thread of its own (`src/main/files-worker.ts`).
- `hub` becomes `rout-hub.exe`, an MCP server that Rout hands to every agent it starts. It's how agents in a folder share its memory, read each other's chats, leave notes and see the shelf. It reads Rout's own files and only ever appends to them. `node tests/hub-test.mjs` runs it with a stand-in agent.
- `slideover` is a model, not code that ships. It describes how a panel opens above a docked app (the picture, the hole, what can go wrong halfway) and checks every order things can happen in. It found three ways to break 0.1.4, which are now in `tests/veil-test.mjs`. If you change the rules in `docks.ts` or `slideover.ts`, change them here too and see if it still holds.

```
npm run native:test     # their tests; downloads the version of Blood Rout uses into .native/
npm run native:build    # builds what ships into native/out/
```

Building also needs LLVM (`winget install LLVM.LLVM`) and the Visual Studio Build Tools with the C++ tools and a Windows SDK.
