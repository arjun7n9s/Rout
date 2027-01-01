// The usage page: limits, quotas and credits of the accounts your agents and chats use, read where each tool keeps
// its sign-in, plus who is signed in where. Tokens never leave this process; the page only gets numbers, names and
// plans. The limit endpoints are the ones the tools' own /usage and /status commands use.
import { app, ipcMain, net, session } from 'electron';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { UsageAccount, UsageReport } from '../shared/types';
import { codexHome } from './agents';
import { WEB_PARTITION } from './browser';
import { getSecret } from './secrets';

const home = homedir();

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

async function getJson(url: string, headers: Record<string, string>, body?: unknown): Promise<{ status: number; data: any }> {
  try {
    const response = await net.fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Accept: 'application/json', 'User-Agent': `Rout/${app.getVersion()}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    });
    const text = await response.text();
    try {
      return { status: response.status, data: JSON.parse(text) };
    } catch {
      return { status: response.status, data: null };
    }
  } catch {
    return { status: 0, data: null };
  }
}

function jwtClaims(token: string | undefined): Record<string, any> | null {
  try {
    return token ? JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) : null;
  } catch {
    return null;
  }
}

/** ISO strings, epoch seconds or epoch milliseconds, as epoch milliseconds. */
function toTime(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 1e12 ? value : value * 1000;
  }
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function percent(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : 0;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

const STALE = 'Signed in. The limits show after it refreshes its sign-in: use it once.';

// ---------------------------------------------------------------------------------------------------- Claude

function claudePlan(subscription?: string, tier?: string): string | undefined {
  if (!subscription) {
    return undefined;
  }
  const multiple = /(\d+)x/i.exec(tier ?? '')?.[1];
  return subscription === 'max' && multiple ? `Max ${multiple}×` : capitalize(subscription);
}

async function claude(): Promise<UsageAccount> {
  const account: UsageAccount = {
    id: 'claude',
    name: 'Claude',
    icon: 'claude',
    covers: 'Claude Code, the Claude app and claude.ai share these limits',
    signedIn: false,
    windows: [],
    dashboard: 'https://claude.ai/settings/usage',
    signIn: 'terminal',
  };
  const credentials = await readJson<{ claudeAiOauth?: { accessToken?: string; expiresAt?: number; subscriptionType?: string; rateLimitTier?: string } }>(
    join(home, '.claude', '.credentials.json'),
  );
  const oauth = credentials?.claudeAiOauth;
  if (!oauth?.accessToken) {
    return account;
  }
  account.signedIn = true;
  account.signOut = true;
  const profile = await readJson<{ oauthAccount?: { emailAddress?: string; displayName?: string } }>(join(home, '.claude.json'));
  account.email = profile?.oauthAccount?.emailAddress;
  account.plan = claudePlan(oauth.subscriptionType, oauth.rateLimitTier);
  if (oauth.expiresAt && oauth.expiresAt < Date.now()) {
    account.note = STALE;
    return account;
  }
  const { status, data } = await getJson('https://api.anthropic.com/api/oauth/usage', {
    Authorization: `Bearer ${oauth.accessToken}`,
    'anthropic-beta': 'oauth-2025-04-20',
  });
  if (status !== 200 || !data) {
    account.note = status === 401 ? STALE : status === 429 ? 'Asked too often: try again in a minute.' : "Couldn't read the limits just now.";
    return account;
  }
  const windows: Array<[string, string]> = [
    ['five_hour', '5-hour'],
    ['seven_day', 'Weekly'],
    ['seven_day_opus', 'Weekly · Opus'],
    ['seven_day_sonnet', 'Weekly · Sonnet'],
  ];
  for (const [key, label] of windows) {
    const window = data[key];
    if (window && typeof window.utilization === 'number') {
      account.windows.push({ label, usedPercent: percent(window.utilization), resetsAt: toTime(window.resets_at) });
    }
  }
  return account;
}

// ---------------------------------------------------------------------------------------------------- Codex

function windowLabel(seconds: number | undefined): string {
  if (!seconds) {
    return 'Limit';
  }
  if (Math.abs(seconds - 604800) < 3600) {
    return 'Weekly';
  }
  const hours = Math.round(seconds / 3600);
  return hours >= 24 ? `${Math.round(hours / 24)}-day` : `${hours}-hour`;
}

async function codex(): Promise<UsageAccount> {
  const account: UsageAccount = {
    id: 'codex',
    name: 'Codex',
    icon: 'codex',
    covers: 'Codex limits of your ChatGPT plan, for the CLI and the Codex app',
    signedIn: false,
    windows: [],
    dashboard: 'https://chatgpt.com/codex/settings/usage',
    signIn: 'terminal',
  };
  const auth = await readJson<{ OPENAI_API_KEY?: string | null; tokens?: { access_token?: string; id_token?: string; account_id?: string } }>(
    join(codexHome(), 'auth.json'),
  );
  if (!auth?.tokens?.access_token) {
    if (auth?.OPENAI_API_KEY) {
      account.signedIn = true;
      account.signOut = true;
      account.plan = 'API key';
      account.note = 'Codex uses an API key: paid per use, so there are no plan limits.';
    }
    return account;
  }
  account.signedIn = true;
  account.signOut = true;
  const claims = jwtClaims(auth.tokens.id_token);
  account.email = typeof claims?.email === 'string' ? claims.email : undefined;
  const claimedPlan = claims?.['https://api.openai.com/auth']?.chatgpt_plan_type;
  account.plan = typeof claimedPlan === 'string' ? capitalize(claimedPlan) : undefined;
  const { status, data } = await getJson('https://chatgpt.com/backend-api/wham/usage', {
    Authorization: `Bearer ${auth.tokens.access_token}`,
    ...(auth.tokens.account_id ? { 'ChatGPT-Account-Id': auth.tokens.account_id } : {}),
  });
  if (status !== 200 || !data) {
    account.note = status === 401 || status === 403 ? STALE : "Couldn't read the limits just now.";
    return account;
  }
  if (typeof data.plan_type === 'string') {
    account.plan = capitalize(data.plan_type);
  }
  for (const key of ['primary_window', 'secondary_window']) {
    const window = data.rate_limit?.[key];
    if (window && window.used_percent !== undefined) {
      const resetsAt = toTime(window.reset_at) ?? (typeof window.reset_after_seconds === 'number' ? Date.now() + window.reset_after_seconds * 1000 : null);
      account.windows.push({ label: windowLabel(window.limit_window_seconds), usedPercent: percent(window.used_percent), resetsAt });
    }
  }
  const credits = data.credits;
  if (credits?.has_credits && !credits.unlimited && credits.balance !== undefined && Number.isFinite(Number(credits.balance))) {
    account.balance = { amount: Number(credits.balance), currency: 'credits' };
  }
  return account;
}

// ---------------------------------------------------------------------------------------------------- Gemini CLI

const CODE_ASSIST = 'https://cloudcode-pa.googleapis.com/v1internal';

async function gemini(): Promise<UsageAccount> {
  const account: UsageAccount = {
    id: 'gemini',
    name: 'Gemini CLI',
    icon: 'geminicli',
    covers: 'Gemini CLI signed in with Google (Google AI Pro raises the daily limits)',
    signedIn: false,
    windows: [],
    signIn: 'terminal',
  };
  const credentials = await readJson<{ access_token?: string; refresh_token?: string; expiry_date?: number }>(join(home, '.gemini', 'oauth_creds.json'));
  if (!credentials?.access_token && !credentials?.refresh_token) {
    if (process.env.GEMINI_API_KEY) {
      account.signedIn = true;
      account.plan = 'API key';
      account.note = 'Rout runs Gemini CLI with your GEMINI_API_KEY: paid per use in Google AI Studio.';
      account.dashboard = 'https://aistudio.google.com/usage';
    }
    return account;
  }
  account.signedIn = true;
  account.signOut = true;
  const accounts = await readJson<{ active?: string }>(join(home, '.gemini', 'google_accounts.json'));
  account.email = accounts?.active ?? undefined;
  const expiry = toTime(credentials.expiry_date);
  if (!credentials.access_token || (expiry && expiry < Date.now())) {
    account.note = STALE;
    return account;
  }
  const headers = { Authorization: `Bearer ${credentials.access_token}` };
  const assist = await getJson(`${CODE_ASSIST}:loadCodeAssist`, headers, { metadata: { ideType: 'IDE_UNSPECIFIED', platform: 'PLATFORM_UNSPECIFIED', pluginType: 'GEMINI' } });
  if (assist.status !== 200 || !assist.data) {
    account.note = assist.status === 401 ? STALE : "Couldn't read the quota just now.";
    return account;
  }
  const tier = assist.data.currentTier?.name;
  if (typeof tier === 'string') {
    account.plan = tier;
  }
  const project = typeof assist.data.cloudaicompanionProject === 'string' ? assist.data.cloudaicompanionProject : assist.data.cloudaicompanionProject?.id;
  if (!project) {
    return account;
  }
  const quota = await getJson(`${CODE_ASSIST}:retrieveUserQuota`, headers, { project });
  const buckets: Array<{ modelId?: string; remainingFraction?: number; resetTime?: string }> = quota.data?.buckets ?? [];
  account.windows = buckets
    .filter((bucket) => bucket.modelId && !bucket.modelId.endsWith('_vertex') && typeof bucket.remainingFraction === 'number')
    .map((bucket) => ({ label: `Daily · ${bucket.modelId}`, usedPercent: percent(100 - (bucket.remainingFraction as number) * 100), resetsAt: toTime(bucket.resetTime) }))
    .sort((a, b) => b.usedPercent - a.usedPercent)
    .slice(0, 3);
  return account;
}

// ---------------------------------------------------------------------------------------------------- AIML API

async function aiml(): Promise<UsageAccount> {
  const account: UsageAccount = {
    id: 'aiml',
    name: 'AIML API',
    icon: 'rout',
    covers: 'Rout Chat: GPT, Claude, Gemini, Grok and more on one key',
    signedIn: false,
    windows: [],
    signIn: 'key',
  };
  const key = getSecret('aiml');
  if (!key) {
    return account;
  }
  account.signedIn = true;
  account.signOut = true;
  account.plan = 'Pay as you go';
  const { status, data } = await getJson('https://api.aimlapi.com/v2/billing', { Authorization: `Bearer ${key}` });
  if (status === 200 && data && data.current_balance !== undefined) {
    account.balance = { amount: Number(data.current_balance), currency: String(data.currency ?? 'USD') };
  } else {
    account.note = status === 401 ? 'The key was refused: add it again.' : "Couldn't read the balance just now.";
  }
  return account;
}

// ---------------------------------------------------------------------------------------------------- Web sign-ins

async function chatgptWeb(): Promise<UsageAccount> {
  const account: UsageAccount = {
    id: 'chatgpt-web',
    name: 'ChatGPT',
    icon: 'openai',
    covers: 'The ChatGPT web app in the chat drawer',
    signedIn: false,
    windows: [],
    signIn: 'web',
    dashboard: 'https://chatgpt.com/#settings',
  };
  const web = session.fromPartition(WEB_PARTITION);
  const cookies = await web.cookies.get({ domain: 'chatgpt.com' });
  if (!cookies.some((cookie) => cookie.name.startsWith('__Secure-next-auth.session-token'))) {
    return account;
  }
  account.signedIn = true;
  account.signOut = true;
  try {
    const response = await web.fetch('https://chatgpt.com/api/auth/session', { signal: AbortSignal.timeout(10000) });
    const data = (await response.json()) as { user?: { email?: string; name?: string } };
    account.email = data.user?.email;
  } catch {
    // signed in; the address just couldn't be read
  }
  return account;
}

async function googleWeb(): Promise<UsageAccount> {
  const account: UsageAccount = {
    id: 'google-web',
    name: 'Gemini',
    icon: 'gemini',
    covers: 'Gemini in the chat drawer, and Google in Rout’s browser',
    signedIn: false,
    windows: [],
    signIn: 'web',
    dashboard: 'https://gemini.google.com/',
  };
  const cookies = await session.fromPartition(WEB_PARTITION).cookies.get({ domain: 'google.com' });
  if (cookies.some((cookie) => cookie.name === '__Secure-1PSID' || cookie.name === 'SID')) {
    account.signedIn = true;
    account.signOut = true;
  }
  return account;
}

// ---------------------------------------------------------------------------------------------------- Signing out

function run(command: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('cmd.exe', ['/d', '/s', '/c', command], { windowsHide: true, timeout: 30000 }, (error, _stdout, stderr) => {
      resolve(error ? (String(stderr).trim().split('\n').pop() || error.message).slice(0, 200) : null);
    });
  });
}

/** Signs an account out the way its own tool does. Returns an error to show, or null. */
async function signOut(id: string): Promise<string | null> {
  const web = session.fromPartition(WEB_PARTITION);
  switch (id) {
    case 'claude':
      return run('claude auth logout');
    case 'codex':
      return run('codex logout');
    case 'gemini':
      // Gemini CLI has no logout command: its sign-in is these two files.
      await fs.rm(join(home, '.gemini', 'oauth_creds.json'), { force: true });
      await fs.rm(join(home, '.gemini', 'google_accounts.json'), { force: true });
      return null;
    case 'chatgpt-web':
      for (const origin of ['https://chatgpt.com', 'https://auth.openai.com', 'https://openai.com']) {
        await web.clearStorageData({ origin, storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers'] });
      }
      return null;
    case 'google-web':
      for (const origin of ['https://google.com', 'https://accounts.google.com', 'https://gemini.google.com', 'https://www.google.com']) {
        await web.clearStorageData({ origin, storages: ['cookies', 'localstorage'] });
      }
      return null;
    default:
      return 'Sign out of it in its own app';
  }
}

// ---------------------------------------------------------------------------------------------------- The report

let cached: { report: UsageReport; at: number } | null = null;

let revision = 0;
let pending = Promise.resolve();

async function report(force: boolean): Promise<UsageReport> {
  // Tests can show the page with a fixed report (tests/fixtures/usage-report.json).
  if (process.env.ROUT_TEST === '1' && process.env.ROUT_USAGE_FIXTURE) {
    const fixture = await readJson<UsageReport>(process.env.ROUT_USAGE_FIXTURE);
    if (fixture) {
      for (const account of fixture.accounts) {
        for (const window of account.windows as Array<UsageReport['accounts'][number]['windows'][number] & { resetsInMinutes?: number }>) {
          if (window.resetsInMinutes !== undefined) {
            window.resetsAt = Date.now() + window.resetsInMinutes * 60000;
          }
        }
      }
      return { ...fixture, updatedAt: Date.now() };
    }
  }
  // The limit endpoints don't like being asked often: answers are reused for half a minute.
  if (cached && !force && Date.now() - cached.at < 30000) {
    return cached.report;
  }
  const accounts = await Promise.all(
    [claude, codex, gemini, aiml, chatgptWeb, googleWeb].map((read) =>
      read().catch(
        (): UsageAccount => ({ id: read.name, name: read.name, icon: 'rout', covers: '', signedIn: false, windows: [], note: "Couldn't be read" }),
      ),
    ),
  );
  const result: UsageReport = { accounts, updatedAt: Date.now() };
  return result;
}

// Pass just the figures and public service information to the native window.
// Project nested objects too: adding a field to a report must not save it here.
function share(report: UsageReport | null): Promise<void> {
  const target = join(app.getPath('userData'), 'usage.json');
  pending = pending.then(async () => {
    if (!report) {
      await Promise.all([target, `${target}.tmp`].map((path) => fs.rm(path, { force: true })));
      return;
    }
    const accounts = report.accounts.map(({ id, name, icon, covers, signedIn, plan, windows, balance, dashboard, signIn }) => ({
      id, name, icon, covers, signedIn, plan, dashboard, signIn,
      windows: windows.map(({ label, usedPercent, resetsAt }) => ({ label, usedPercent, resetsAt })),
      balance: balance && { amount: balance.amount, currency: balance.currency },
    }));
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    await fs.writeFile(`${target}.tmp`, JSON.stringify({ accounts, updatedAt: report.updatedAt }));
    await fs.rename(`${target}.tmp`, target);
  }).catch(() => {
    // A read-only profile shouldn't break the live usage page.
  });
  return pending;
}

export function registerUsageIpc(): void {
  ipcMain.handle('usage:report', async (_event, force?: boolean) => {
    const before = revision;
    const result = await report(Boolean(force));
    if (before === revision && result !== cached?.report) {
      cached = { report: result, at: Date.now() };
      void share(result);
    }
    return result;
  });
  ipcMain.handle('usage:sign-out', async (_event, id: string) => {
    const error = await signOut(String(id));
    revision++;
    cached = null;
    await share(null);
    return error;
  });
}
