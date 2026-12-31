// Builds the studio that films get when they have something in three dimensions: src/stage with the parts of three.js it
// needs, in one file that runs on a film's page.
import { build } from 'vite';

const made = await build({
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir: 'out/stage',
    target: 'esnext',
    copyPublicDir: false,
    modulePreload: false,
    chunkSizeWarningLimit: 1000,
    rollupOptions: { input: 'src/stage/stage.ts', preserveEntrySignatures: 'strict', output: { format: 'es', entryFileNames: 'stage.js' } },
  },
});
console.log(`out/stage/stage.js  ${(made.output[0].code.length / 1024).toFixed(0)} kB`);
