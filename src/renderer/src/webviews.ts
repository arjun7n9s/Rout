// Live <webview> elements by id, so the sidebar and keyboard shortcuts can drive them.
import type { WebviewTag } from 'electron';

export const webviews = new Map<string, WebviewTag>();

export function webviewReady(view: WebviewTag | undefined): view is WebviewTag {
  if (!view) {
    return false;
  }
  try {
    view.getWebContentsId();
    return true;
  } catch {
    return false;
  }
}
