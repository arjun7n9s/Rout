// occt-import-js ships no types: the one function the 3D viewer uses (OcctModule is declared in env.d.ts).
declare module 'occt-import-js' {
  export default function occtimportjs(options?: { wasmBinary?: ArrayBuffer | Uint8Array; locateFile?: (name: string) => string }): Promise<OcctModule>;
}
