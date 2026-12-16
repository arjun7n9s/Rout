/// <reference types="vite/client" />
import type { RoutApi } from '../../preload';

declare global {
  interface Window {
    rout: RoutApi;
  }
}

export {};
