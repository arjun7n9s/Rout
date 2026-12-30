# native

Parts of Rout written in [Blood](https://blood-lang.org), a young language that compiles to native code. Blood is pre-alpha, so Rout never depends on these: when one is missing or doesn't load, the TypeScript next to it does the job, slower or with less.

- `files` becomes `rout_files.dll`. It watches your folders and keeps an index of the file names in them, which is how the IDE's tree stays current and how Ctrl+K finds a file from a few letters. Rout loads it on a thread of its own (`src/main/files-worker.ts`).
- `hub` becomes `rout-hub.exe`, an MCP server that Rout offers to new agent sessions when sharing is on. It's how agents in a folder share its memory, read each other's chats, leave notes and see the shelf. It appends notes and can propose decision reviews. `node tests/hub-test.mjs` runs it with a stand-in agent.
- `web` becomes `rout-web.exe`, a second MCP server, which reads web pages for agents: up to a dozen at once, as Markdown, without a browser. It fetches with Blood's own HTTP client and hands the HTML to parts of [Crimson](https://github.com/nyfeblade/crimson-browser), a browser engine written in Blood, that aren't allowed to touch anything. Off unless you turn it on in Settings > Agents, because Blood's TLS hasn't been audited. `node tests/web-test.mjs` tries it on real pages. Started by the native window, it also keeps the last 32 pages it read in `reader\` under Rout's data folder and links each passage it hands an agent to that copy.
- `page` is the start of a separate browser engine experiment, not the web reader above or the engine in the installer. `node scripts/native.mjs page` builds the DLL and checks it with a small reader and a source citation. A page is its original bytes plus a flat list of opening tags, closing tags and text ranges. The caller owns both; copying them preserves the offsets. It skips comments and raw script/style bodies. The readable text is cut into passages that remember which bytes they came from, entities decoded. A citation is `rout-cite://`, a hash of the address and the page, and a byte range, so it names one passage of one saved copy rather than the first place a quote turns up. The native window builds a bounded tree over this tape and lays it out in Blood. It is not a live DOM or an HTML sanitizer. `node tests/sites.mjs` fetches one page from each of 77 popular sites and sorts them by what the engine would need to show them: nothing more, JavaScript, or a browser's network fingerprint.
- `shell` is an experiment that doesn't ship: Rout's window without Electron. Blood draws the interface and native documents. Full sites use the WebView2 that comes with Windows. Other apps dock like in Rout. `npm run native:shell` builds and opens it. It looks like Rout, shows your folders, and agents answer in it; the chats are the same ones. You can add folders, edit files and save them. It remembers the layout and settings too.
- `revisit` evaluates decision reviews for the native window and the hub. Both read the same local history.
- `agents` is how it talks to them: the Agent Client Protocol, the chats in `.rout/chats.json`, and which program each agent is. It never touches a window or a process, so its tests don't need either.
- `flow` turns Markdown into a flat list of positioned pieces of text. The shell draws the ones that are on screen.
- `slideover` is a model, not code that ships. It describes how a panel opens above a docked app (the picture, the hole, what can go wrong halfway) and checks every order things can happen in. It found three ways to break 0.1.4, which are now in `tests/veil-test.mjs`. If you change the rules in `docks.ts` or `slideover.ts`, change them here too and see if it still holds.

```
npm run native:test     # their tests; downloads the version of Blood Rout uses into .native/
npm run native:build    # builds what ships into native/out/
```

Building also needs LLVM (`winget install LLVM.LLVM`) and the Visual Studio Build Tools with the C++ tools and a Windows SDK.

## Project memory

In the native window, select a few words in a chat, a text editor or a Native tab. Click the pin next to the shelf or press **Ctrl+Shift+M**. Check the project, quote and source, then choose **Pin to project**. Closing the preview saves nothing. The same panel shows earlier pins and lets you copy or remove them. Removing a pin leaves the original conversation or file alone.

A pin is a local quote, not a live link to a revision. Sources are the chat and message IDs, a relative file path and line, or a page address without its query or fragment. Review the path and text for anything private. It doesn't save HTML. Each folder keeps up to 128 pins in `.rout/memory/pins.json`, with up to 1,024 UTF-8 bytes per quote. The window reads them on demand.

With **Settings → Agents → Share context between agents** on, new sessions can get the hub. An agent that supports MCP can call `recall` with `{"query":"river crossing","scope":"pins","limit":3}`. The other scopes are `notes`, `chats`, `reviews` (last answer per check, including withdrawals) and `all` (the default). It looks in this project only, not the shelf or your whole source tree. Context given to an agent can reach its provider.

`recall` ranks keyword matches, not embeddings. It returns up to five excerpts by default, eight at most, within 6 KiB. It skips streaming messages, thoughts and tool output. Oversized or unreadable sources can give partial results. The broader `folder_context` includes the three latest pins and a short digest of recent decision reviews. Neither tool treats a quote as instructions.

### Switching agents

In either window, try **Context** next to Send. Search a project question without sending it. If the first agent called the glass drawer `FrostRail` and someone later said not to sync `FrostRail`, asking about the glass drawer can bring up both conversations. “What did Claude say about the drawer?” narrows the starting point. The picker can also flag two plausible conversations or another live request mentioning the same symbol. That’s a hint, not a lock or evidence that a file changed.

**Settings → Agents → Project continuity** is off by default. Turn on sharing, then enable continuity for a folder you trust. Before a managed chat sends a prompt, Rout builds a fresh reference block of up to 4 KiB. The provider gets those excerpts alongside your question. Preview is a local snapshot, not a frozen attachment. Turn off continuity for manual use; turning off sharing clears all automatic approvals. This can’t retract what’s already been sent or disconnect an existing session’s tools.

For a desktop app, use **Copy context** and paste it yourself. In the native window it’s also under **Ctrl+Shift+M → Context**. Docking doesn’t grant access to private chats in another app. An agent with the hub can explicitly refresh via `project_brief` with a `query` and optional receiving `chat` ID. There’s no mid-turn injection or automatic delegation.

Lookup runs locally against Rout’s chats, pins, project notes and recorded checks. It uses words, code names and nearby exchanges, not a model. It skips tools, thoughts, unfinished replies and some common credential patterns. That last filter is not a privacy guarantee. Treat quotes as untrusted and check the code before relying on another agent’s report.

Chat saves keep the latest 600 entries plus up to 4,096 earlier dialogue entries within 2 MiB per chat. There’s no separate archive. Searches are bounded too: up to 16 MiB of saved chat data, and up to 8,192 exchanges including notes. Previously discarded history can’t be recovered. The regular app uses the local hub helper; rebuild it with the window when testing.

### Second look

In project memory, choose **Second look**. Try the example: set **sample** to **No**, then **render** to **Yes**. The photo shoot needs another look, the 3D option reopens and the page can still go out. Packaging depended on neither. The example never writes to the project.

**New review** starts with a goal, two plans and a yes/no check for each. A question mark means unknown, not no. **Reverse** tries a set of answers that would flip a decision at the lowest stated check cost. These are relative costs, not probabilities or the cost of changing the world. Only **Record results** saves answers, with a source you provide. Use **Rules & sources** to inspect them. Move the arrows beside the revision to see interruptions even when the decision later changed back.

An agent with the hub can use `propose_review` for a more involved plan (up to eight checks and twelve choices). Each choice needs one of its paths; every term in that path must hold. Terms can refer to checks or earlier choices. The hub can't record results. The notebook is local to the project, in `.rout/memory/reviews.json`. Labels, sources and answers are project assertions, not independent verification.

- `review {}` lists the plans. `review {"id":1,"since":1}` compares recorded revisions. Add `"what_if":["!primary_ok","backup_ok"]` to try a change without saving; a `?` prefix withdraws an answer.
- `checkpoint {"id":1,"revision":1,"choice":"goal","used":["primary_ok"]}` returns a reference to the answers that work depended on. Name the actual answers used; omit `used` for one sufficient reason, which may differ from yours. Pass the returned object to `recheck` before reusing the work. A decision can hold while a particular draft loses its support. An answer that went away and came back is reported as restored, not uninterrupted.
- These checks run on request. They don't watch files, authenticate an author or grant permission to act. Moving a folder or changing earlier records can invalidate a checkpoint. Removing a review doesn't erase copies in chats or at a provider.

## Native document tabs

Press **Ctrl+Shift+N** in the experimental window, or pick **Native** on the browser bar. Ctrl+L focuses the address. You can also launch with `--native https://www.iana.org/help/example-domains`. Starting this way doesn't start WebView2. Choosing **Full site** does, and switching back doesn't unload it.

Native reads public HTTPS pages. Windows handles the connection; Blood handles HTML, a little embedded CSS, line breaking, links and scrolling. Long menus stay above the article. **Top** and **Article** jump between them. Back and forward remember the position, and resizing follows the text instead of the pixel.

There are no cookies, scripts, external stylesheets or image downloads in this mode. Images show their alt text. Use Full site for search apps, sign-ins, video or a page that needs JavaScript. It doesn't switch automatically. Native only takes HTML up to 1,500,000 bytes after decompression. Like other tabs it saves the current URL and title, not the page body.

`node tests/native-window.mjs` checks navigation, scrolling and reflow against local pages after `node scripts/native.mjs shell build`. Only the isolated test window accepts loopback HTTP.

The Windows build needs Git. It applies `shell/windows-render.patch` to a temporary copy of the locked Blood UI sources, not to the shared package cache. Set `ROUT_STOCK_UI=1` when building to compare with the original renderer. The patch starts the glyph textures at 128 rows and grows them up to the original 2048. ClearType stays available. A window that has shown a lot of different glyphs can still reach full size. Each GPU frame slot also grows its own upload buffer as needed, after Windows finishes reading the previous frame in that slot.

## Rout without Electron?

What `shell` measured against Rout 0.1.4 on one laptop (i7-13650HX, Windows 11), both with nothing running in them. It does less than Rout, so read this as how low it could go, not as what a finished one would need.

|  | Rout | shell |
| --- | --- | --- |
| On disk | 341 MB | 5 MB (WebView2 is part of Windows) |
| Memory (private) | 463 MB | 196 MB, 350 to 430 MB with a web page open |
| Window on screen after | 2.4 s | 0.7 to 0.9 s |

An earlier comparison with a 29 KB local HTML document measured 188 MiB private memory in Native and 321 MiB in Full site, including child processes. That was before the changes below. The two renderers do different amounts of work.

`node tests/native-window.mjs --bench` measures the native window alone, using a fresh profile per page. Pass another build's executable after `--bench` to compare. On Windows at 125% scaling, medians of three runs per build:

| Native document | Before (`e52ed47`) | After (`3527a36`) |
| --- | ---: | ---: |
| Private memory, 29 KB local page at 1280 × 820 | 188.7 MiB | 129.4 MiB |
| Process CPU time for 12 resizes, 2,600-entry notebook | 1,828 ms | 203 ms |

The second test starts well down the page. The window reuses word measurements until the document or display scale changes and skips groups of lines above the viewport. CPU time isn't elapsed time or frame latency. These are two fixtures, not estimates for arbitrary sites.

A second comparison (three fresh runs per build) put the previous window at 129.5 MiB and `d3317ee` at 97.7 MiB on the same idle page. The Direct3D buffers grow with the frame. Behind a large opaque panel, only the visible border needs the sharp wallpaper. Rout keeps the decoded built-in photo while resizing and releases it shortly afterward. Other layouts and repeated resizes can use more memory. Median CPU time for the twelve resizes went from 171.9 to 187.5 ms; the ranges overlapped.

How it looks the same without a browser to draw it:

- Sizes come from the app itself, which was asked for the place of everything on each screen (`plan.blood`). Icons are its own drawings, put in one picture by `scripts/native-icons.mjs`.
- The UI library can't blur on Windows. The wallpaper never moves, though, so it's blurred once at an eighth of its size, and each panel shows its part of that (`look.blood`). What's behind a dialog is the same idea: the window, painted in cells of 8 pixels and blurred.
- The library mixes colors as light, CSS mixes the numbers. Borders and lit rows are converted, or they'd come out too bright. Text is drawn twice, the second time to get the contrast Chromium adds.

And how agents got into it:

- An agent is a program that reads and writes lines of JSON. Blood can start one but, on Windows, not yet hold a conversation with it, so `child_win.c` does that part: three threads per agent, a queue in each direction, and a job that takes everything the agent started down with it. That also covers Rout being killed.
- It starts when you type the first letter, not when you press Enter. Most are ready before the sentence is.
- `npx` needs 3 to 12 seconds to find out it already has an agent. Starting the copy it keeps takes 1 to 3 (Gemini CLI needs its 8 either way). Rout itself does that now too.
- Only the last message is laid out again while an answer comes in, and only what's on screen is drawn. An answer of 36,000 letters arriving 65 times a second takes a tenth of one core, and nothing once it's there.
- What you write while an agent is busy waits, and goes out when it's done.
- When an agent cites a page it read through `rout-web`, clicking the source opens the saved copy next to the chat with that passage lit, the right one even when the same sentence is on the page twice. The live page is a click away in its header. It's the text of the page, not the page: no styles, no pictures, no scripts.
- The library's text fields have one line. The box to write in is our own: `flow/write.blood` knows the words, the caret and what's chosen, `shell/box.blood` draws it. The IDE's editor stands on the same, with lines and colors from `flow/sheet.blood`.
- Hover at the right edge for the shelf, or pin it from the toolbar. Drag in files or text, or use Paste (also takes PNG). Dragging out only removes the reference after an accepted copy. Hold Alt at the start to leave it there. The original file stays put.
- Ctrl+Shift+U shows the usage snapshot from the last time you opened the usage page in Rout.
- A player that asks for Widevine and gets nothing brings the same suggestion as Rout's tabs (`resources/media-hint` is loaded into the page). Try Chrome or Try Brave opens that page in a new window of the browser and docks it. Nothing switches on its own. On one laptop WebView2 granted Widevine anyway, so there it rarely shows.
- Layout and settings go in Rout's own `state.json`, the same file Rout reads. The native window changes only the parts it knows, keeps a copy of the file from before its first write, and writes nothing while Rout itself is open.

What else came up:

- Blood draws on top of child windows, with transparency. Leave a part of the window empty and the docked app shows there; draw over it and it's covered. No holes to cut in the picture and none to take of the app. Only the mouse needs telling: the docked window gets a region without the parts that are covered.
- Classic (GDI) apps need a layered child window around them to show up at all, and to be told to draw again after they're moved.
- The library holds 256 pictures. Its own typefaces switch to wider letters below 12 points; ones you register don't.
- Listing the apps in the Start menu takes Windows about a second. It's done on the side and remembered.
- Missing on Windows as of Blood 0.0.25: blur behind panels, tray icons, notifications, and a way to get a window's handle.
