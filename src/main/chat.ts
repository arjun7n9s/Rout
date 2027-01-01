// Rout Chat: streaming chat over the AIML API (OpenAI-compatible) with the user's own key.
import { BrowserWindow, ipcMain } from 'electron';
import { getSecret } from './secrets';
import type { AimlEvent } from '../shared/types';

const BASE_URL = 'https://api.aimlapi.com/v1';

export function registerChatIpc(getWindow: () => BrowserWindow | null): void {
  const controllers = new Map<string, AbortController>();

  ipcMain.handle('aiml:models', async () => {
    const key = getSecret('aiml');
    if (!key) {
      return { error: 'no-key', models: [] };
    }
    try {
      const response = await fetch(`${BASE_URL}/models`, { headers: { Authorization: `Bearer ${key}` } });
      if (!response.ok) {
        return { error: `The AIML API answered ${response.status}`, models: [] };
      }
      const body = (await response.json()) as { data?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
      const items = Array.isArray(body) ? body : body.data ?? [];
      const models = items
        .filter((item) => {
          const type = String(item.type ?? item.object ?? '');
          return !type || /chat|language|text|model/i.test(type);
        })
        .map((item) => String(item.id ?? item.name ?? ''))
        .filter(Boolean);
      return { error: null, models: Array.from(new Set(models)) };
    } catch (error) {
      return { error: String((error as Error).message ?? error), models: [] };
    }
  });

  ipcMain.handle('aiml:chat', async (_event, args: { requestId: string; model: string; messages: Array<{ role: string; content: string }> }) => {
    const win = getWindow();
    const send = (event: AimlEvent) => {
      if (win && !win.isDestroyed()) {
        win.webContents.send('aiml:event', event);
      }
    };
    const key = getSecret('aiml');
    if (!key) {
      send({ requestId: args.requestId, type: 'error', message: 'Add your AIML API key first (menu → Settings).' });
      return false;
    }
    const controller = new AbortController();
    controllers.set(args.requestId, controller);
    try {
      const response = await fetch(`${BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: args.model, messages: args.messages, stream: true }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const detail = (await response.text().catch(() => '')).slice(0, 400);
        send({ requestId: args.requestId, type: 'error', message: `The AIML API answered ${response.status}. ${detail}` });
        return false;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf('\n');
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf('\n');
          if (!line.startsWith('data:')) {
            continue;
          }
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') {
            continue;
          }
          try {
            const json = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
            const text = json.choices?.[0]?.delta?.content;
            if (text) {
              send({ requestId: args.requestId, type: 'chunk', text });
            }
          } catch {
            // ignore keep-alive or partial lines
          }
        }
      }
      send({ requestId: args.requestId, type: 'done' });
      return true;
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        send({ requestId: args.requestId, type: 'done' });
      } else {
        send({ requestId: args.requestId, type: 'error', message: String((error as Error).message ?? error) });
      }
      return false;
    } finally {
      controllers.delete(args.requestId);
    }
  });

  ipcMain.on('aiml:cancel', (_event, requestId: string) => {
    controllers.get(requestId)?.abort();
  });
}
