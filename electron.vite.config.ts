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
      alias: { '@shared': resolve('src/shared') },
    },
    plugins: [react()],
  },
});
