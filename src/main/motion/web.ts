// Asking free libraries for what they have: how Rout introduces itself, and what a find is.
import { app, net } from 'electron';

export interface Bare {
  title: string;
  /** A small picture of it. */
  thumb?: string;
  /** Where it is, or a way to get there. */
  url: string;
  page: string;
  credit: string;
  detail: string;
  /** Hints for the file's name and for searching. */
  name: string;
  /** Pixels on its longer side, where the library says. */
  pixels?: number;
}

export const AGENT = `Rout/${app.getVersion()} (https://github.com/arjun7n9s/Rout)`;

/** Libraries that have had enough of us for a while, and until when. */
const resting = new Map<string, number>();

export async function json<T>(url: string, { timeout = 14_000, headers = {} }: { timeout?: number; headers?: Record<string, string> } = {}): Promise<T> {
  const { hostname } = new URL(url);
  const until = resting.get(hostname) ?? 0;
  if (until > Date.now()) {
    throw new Error(`no more for now, again at ${new Date(until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`);
  }
  const answer = await net.fetch(url, { headers: { 'User-Agent': AGENT, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!answer.ok) {
    const wait = Number(answer.headers.get('retry-after'));
    if (answer.status === 429 && wait > 30) {
      resting.set(hostname, Date.now() + wait * 1000);
    }
    throw new Error(answer.status === 429 ? 'that was too often' : answer.status === 401 || answer.status === 403 ? "it doesn't let us in" : `it answered ${answer.status}`);
  }
  return (await answer.json()) as T;
}

export const plain = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();
export const short = (text: string, limit = 70): string => (text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text);
export const query = (values: Record<string, string | number>): string => new URLSearchParams(Object.entries(values).map(([name, value]) => [name, String(value)])).toString();
