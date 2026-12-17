/// <reference types="vite/client" />
import type { RoutApi } from '../../preload';

declare global {
  interface Window {
    rout: RoutApi;
  }

  /** What occt-import-js (OpenCascade compiled to WebAssembly) gives back for a CAD file. */
  interface OcctResult {
    success: boolean;
    meshes: Array<{
      name?: string;
      color?: [number, number, number];
      attributes: { position: { array: number[] }; normal?: { array: number[] } };
      index: { array: number[] };
    }>;
  }

  interface OcctModule {
    ReadStepFile(content: Uint8Array, params: unknown): OcctResult;
    ReadIgesFile(content: Uint8Array, params: unknown): OcctResult;
    ReadBrepFile(content: Uint8Array, params: unknown): OcctResult;
  }
}

export {};
