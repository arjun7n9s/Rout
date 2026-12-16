// Reads what is being dragged from the sidebar (an agent or one of its chats).
import type { DragEvent } from 'react';
import { useStore, type DragItem } from './store';

export function readDropItem(event: DragEvent): DragItem | null {
  const raw = event.dataTransfer.getData('text/rout-item');
  if (raw) {
    try {
      return JSON.parse(raw) as DragItem;
    } catch {
      return null;
    }
  }
  return useStore.getState().drag;
}
