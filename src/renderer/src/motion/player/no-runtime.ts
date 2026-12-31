// The player can bring the film runtime along (900 KB). Rout's films carry their own, so that copy stays out of the app:
// electron.vite.config.ts points the player's import here.
export function getHyperframeRuntimeScript(): string {
  throw new Error('This film came without its runtime.');
}
