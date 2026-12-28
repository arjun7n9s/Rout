# Contributing

Thanks for looking. Rout is young and things still move around, so:

- For anything bigger than a small fix, open an issue first so we can talk about it.
- Keep pull requests focused, one fix or feature each.
- Before pushing: `npm run typecheck` and `npm run build`. If you touched the UI, `node tests/smoke.mjs` should still pass.
- Match the style around you: TypeScript, 2 spaces, single quotes, descriptive names. No new dependencies without a reason.

## What makes a change worth it?

Pick a task someone does every day and compare it with how they do it without Rout. Does it take fewer steps? Does their work stay in front of them? That's the bar for the whole workspace, not just the browser.

Leave room for the long shots, too. If an idea could let someone do something they can't do today, even a small chance is worth a small experiment. Try it on a real task before promising it.

## Adding an agent

1. Add how to start it to `LAUNCH` in `src/main/agents.ts`. It has to speak ACP over stdio.
2. Add it to `AGENTS` in `src/renderer/src/catalog.ts` and give it a mark in `src/renderer/src/brand-marks.ts` (Lobe Icons has most AI brands). Desktop apps don't need one: Rout shows their real icon.
3. Open it in a folder and check that it says Ready, answers, and resumes after a restart.

## Docking

Window embedding lives in `src/main/dock.ts` (and the Win32 calls in `src/main/win32.ts`); the UI side that measures slots is `src/renderer/src/docks.ts`. Be careful with other people's windows: remember their original styles, and always give them back. `node tests/dock-test.mjs` should pass, and `node tests/dock-visual.mjs` shows you what it looks like.

## Releases

Versions stay 0.x while things settle: minor for features, patch for fixes. To ship one, bump `version` in `package.json`, commit, and push a matching annotated tag. Its first line is the title and the rest becomes the release notes:

```
git tag -a v0.1.2 -m "Rout 0.1.2" -m "- Docked windows keep focus after Alt+Tab"
git push origin v0.1.2
```

The release workflow builds the installer and publishes the GitHub release. Installed copies pick it up on their own. `npm run dist` and `node tests/packaged.mjs` check a build locally first.

## Reporting bugs

Say what you did, what you expected and what happened. For agent problems, the "Show log" button on the error card has the agent's own output, which usually explains it.
