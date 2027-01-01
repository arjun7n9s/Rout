// Libraries that want to know who asks. An account there is free and gives a key. Rout keeps it like every secret and sends
// it to that library and to nobody else.
import { net } from 'electron';
import type { Stone } from '../../shared/motion';
import { getSecret, setSecret } from '../secrets';
import { AGENT } from './web';

type LibraryId = 'pixabay' | 'pexels' | 'openverse';
interface Library {
  name: string;
  what: string;
  wants: NonNullable<Stone['wants']>;
}

const LIBRARIES: Record<LibraryId, Library> = {
  pixabay: {
    name: 'Pixabay',
    what: 'Millions of photos and 4K videos of how the world looks today. An account is free; the key stands on the page this opens',
    wants: { what: 'key', where: 'https://pixabay.com/api/docs/#api_search_images' },
  },
  pexels: {
    name: 'Pexels',
    what: 'More of the same, a little more beautiful. Free too, when they are giving out keys',
    wants: { what: 'key', where: 'https://www.pexels.com/api/key/' },
  },
  openverse: {
    name: 'Openverse',
    what: 'Eight hundred million free pictures and sounds. Without an account it answers ten questions a day. Rout signs you up with your email address; the library sends a link to click',
    wants: { what: 'email', where: 'https://docs.openverse.org/api/reference/authentication_and_throttling.html' },
  },
};

const place = (id: LibraryId): string => `library-${id}`;
export const keyFor = (id: 'pixabay' | 'pexels'): string | null => getSecret(place(id));

interface Client {
  client_id: string;
  client_secret: string;
  email: string;
  verified?: boolean;
}
const client = (): Client | null => {
  const kept = getSecret(place('openverse'));
  return kept ? (JSON.parse(kept) as Client) : null;
};
const OPENVERSE = 'https://api.openverse.org/v1';
let pass: { token: string; until: number } | null = null;

/** What Openverse wants to see with a question, when there is an account. Without one it answers a few questions anyway. */
export async function openverseToken(): Promise<string | null> {
  const own = client();
  if (!own) {
    return null;
  }
  if (!pass || pass.until < Date.now()) {
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: own.client_id, client_secret: own.client_secret }).toString();
    const answer = await net.fetch(`${OPENVERSE}/auth_tokens/token/`, { method: 'POST', body, headers: { 'User-Agent': AGENT, 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(12_000) }).catch(() => null);
    if (!answer?.ok) {
      return null;
    }
    const { access_token: token, expires_in: seconds } = (await answer.json()) as { access_token: string; expires_in: number };
    pass = { token, until: Date.now() + (seconds - 60) * 1000 };
  }
  return pass.token;
}

/** Whether the link in the mail has been clicked. Asked until it has. */
async function confirmed(): Promise<boolean> {
  const own = client();
  if (!own || own.verified) {
    return Boolean(own?.verified);
  }
  const token = await openverseToken();
  const answer = token && (await net.fetch(`${OPENVERSE}/rate_limit/`, { headers: { 'User-Agent': AGENT, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) }).catch(() => null));
  const verified = Boolean(answer && answer.ok && ((await answer.json()) as { verified?: boolean }).verified);
  if (verified) {
    setSecret(place('openverse'), JSON.stringify({ ...own, verified }));
  }
  return verified;
}

/** The libraries for the Tools panel. */
export async function libraries(): Promise<Stone[]> {
  const open = client();
  const ready: Record<LibraryId, boolean> = { pixabay: Boolean(keyFor('pixabay')), pexels: Boolean(keyFor('pexels')), openverse: await confirmed().catch(() => false) };
  return (Object.entries(LIBRARIES) as Array<[LibraryId, Library]>).map(([id, { name, what, wants }]) => ({
    id: `library-${id}`,
    name,
    what,
    wants,
    detail: id === 'openverse' && open && !ready.openverse ? `Click the link in the mail that came to ${open.email}, then look again` : ready[id] ? 'open to this computer' : '',
    state: ready[id] ? 'ready' : 'missing',
  }));
}

const said = async (answer: Response): Promise<string> => ((await answer.text().catch(() => '')) || `it answered ${answer.status}`).replace(/[{}"[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);

/** Keeps a key, after the library has said that it is one. An empty one is forgotten. */
export async function enter(stone: string, value: string): Promise<void> {
  const id = stone.replace(/^library-/, '') as LibraryId;
  const library = LIBRARIES[id];
  const given = value.trim();
  if (!library) {
    throw new Error('Rout knows no such library.');
  }
  if (!given) {
    setSecret(place(id), '');
    pass = null;
    return;
  }
  if (id === 'openverse') {
    if (!/^\S+@\S+\.\S+$/.test(given)) {
      throw new Error('That is not an email address.');
    }
    // Every name is there only once, among all who ever signed up.
    const name = `Rout on a desktop ${Math.random().toString(36).slice(2, 10)}`;
    const answer = await net.fetch(`${OPENVERSE}/auth_tokens/register/`, { method: 'POST', body: JSON.stringify({ name, description: 'Rout (https://github.com/arjun7n9s/Rout) is an open-source desktop app. Its video editor looks for openly licensed pictures and sounds for the films of one person, and keeps the credits.', email: given }), headers: { 'User-Agent': AGENT, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000) });
    if (!answer.ok) {
      throw new Error(`Openverse didn't sign you up: ${await said(answer)}`);
    }
    const { client_id, client_secret } = (await answer.json()) as Client;
    pass = null;
    setSecret(place(id), JSON.stringify({ client_id, client_secret, email: given } satisfies Client));
    return;
  }
  const test = id === 'pixabay' ? await net.fetch(`https://pixabay.com/api/?key=${encodeURIComponent(given)}&q=sky&per_page=3`, { headers: { 'User-Agent': AGENT } }) : await net.fetch('https://api.pexels.com/v1/search?query=sky&per_page=1', { headers: { 'User-Agent': AGENT, Authorization: given } });
  if (!test.ok) {
    throw new Error(`${library.name} doesn't know that key: ${await said(test)}`);
  }
  setSecret(place(id), given);
}
