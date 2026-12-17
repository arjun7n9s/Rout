// OpenCascade (occt-import-js) runs here, off the page: reading a big STEP file takes seconds, and its bindings use
// eval, which Rout's page doesn't allow. The page sends the WebAssembly once, then CAD files to read.
import occtimportjs from 'occt-import-js';

interface Request {
  id: number;
  ext: string;
  data: Uint8Array;
  wasm?: Uint8Array;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage(message: unknown): void;
};

let reader: Promise<OcctModule> | null = null;

scope.onmessage = async (event) => {
  const { id, ext, data, wasm } = event.data;
  try {
    if (!reader) {
      if (!wasm) {
        throw new Error('The CAD reader is missing');
      }
      reader = occtimportjs({ wasmBinary: wasm });
    }
    const occt = await reader;
    const result = ext === 'step' || ext === 'stp' ? occt.ReadStepFile(data, null) : ext === 'iges' || ext === 'igs' ? occt.ReadIgesFile(data, null) : occt.ReadBrepFile(data, null);
    scope.postMessage({ id, result });
  } catch (error) {
    scope.postMessage({ id, error: String((error as Error)?.message ?? error) });
  }
};
