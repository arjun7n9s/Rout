// Lets tests import Rout's TypeScript as it is. Node runs types away by itself, but wants ".ts" on every import and
// nothing that turns into code. Electron isn't running here; what the code asks it for is where things lie.
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const electron = `
export const app = { isPackaged: false, getVersion: () => '0.0.0', getAppPath: () => ${JSON.stringify(process.cwd())}, getPath: () => ${JSON.stringify(`${tmpdir()}/rout-tests`)} };
export const [BrowserWindow, shell, net, session, protocol, nativeImage, dialog, ipcMain, safeStorage] = Array.from({ length: 9 }, () => ({}));
`;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'electron') {
      return { url: `data:text/javascript,${encodeURIComponent(electron)}`, shortCircuit: true };
    }
    // A worker the build makes of a file. No test starts one.
    if (specifier.endsWith('?nodeWorker')) {
      return { url: 'data:text/javascript,export default () => ({})', shortCircuit: true };
    }
    if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) && context.parentURL?.endsWith('.ts')) {
      return next(`${specifier}.ts`, context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith('file:') && url.endsWith('.ts')) {
      return { format: 'module', source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'transform' }), shortCircuit: true };
    }
    return next(url, context);
  },
});
