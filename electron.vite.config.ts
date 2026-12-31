import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  main: {
    build: {
      // The ACP SDK is ESM-only, so it is bundled into the CommonJS main process.
      externalizeDeps: { exclude: ['@agentclientprotocol/sdk'] },
    },
  },
  preload: {},
  renderer: {
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
        // The film player's own copy of the film runtime (see that file).
        '@hyperframes/core/runtime-script': resolve('src/renderer/src/motion/player/no-runtime.ts'),
      },
    },
    plugins: [react()],
    // electron-vite leaves the renderer unminified by default, which roughly doubles the editor's share of the app.
    build: { minify: true },
  },
});
