// What Rout knows about: modes, agents, desktop apps, essentials and looks.
import type { AgentId, SearchEngine } from '@shared/types';
import katanaWallpaper from './assets/wallpaper-katana.jpg';
import roninWallpaper from './assets/wallpaper-ronin.jpg';
import lapisWallpaper from './assets/wallpaper-lapis.jpg';
import kintsugiWallpaper from './assets/wallpaper-kintsugi.jpg';
import sakuraWallpaper from './assets/wallpaper-sakura.jpg';
import obsidianWallpaper from './assets/wallpaper-obsidian.jpg';
import amethystWallpaper from './assets/wallpaper-amethyst.jpg';

export type Mode = 'agents' | 'ide' | 'browser';

// Bottom-bar modes. Add more here later; each one swaps the sidebar list and the main area.
export const MODES: Array<{ id: Mode; name: string; newLabel: string; placeholder: string; key: string }> = [
  { id: 'agents', name: 'Agents', newLabel: 'New agent', placeholder: 'Search chats or ask…', key: '1' },
  { id: 'ide', name: 'IDE', newLabel: 'New file', placeholder: 'Go to file…', key: '2' },
  { id: 'browser', name: 'Browser', newLabel: 'New tab', placeholder: 'Search or type a URL', key: '3' },
];
export const MODE = Object.fromEntries(MODES.map((mode) => [mode.id, mode])) as Record<Mode, (typeof MODES)[number]>;

export interface AgentMeta {
  id: AgentId;
  name: string;
  product: string;
  icon: string;
}

// Order = default pane order. Everything here talks ACP through the agent's own CLI.
export const AGENTS: AgentMeta[] = [
  { id: 'claude-code', name: 'Claude', product: 'Claude Code', icon: 'claude' },
  { id: 'codex', name: 'Codex', product: 'Codex CLI', icon: 'codex' },
  { id: 'antigravity', name: 'Antigravity', product: 'Antigravity CLI', icon: 'antigravity' },
  { id: 'grok-build', name: 'Grok Build', product: 'Grok Build CLI', icon: 'grok' },
  { id: 'kiro', name: 'Kiro', product: 'Kiro CLI', icon: 'kiro' },
  { id: 'hermes', name: 'Hermes', product: 'Hermes Agent', icon: 'hermes' },
  { id: 'bob', name: 'IBM Bob', product: 'Bob Shell', icon: 'bob' },
  { id: 'gemini', name: 'Gemini CLI', product: 'Gemini CLI · API key', icon: 'geminicli' },
];
export const AGENT = Object.fromEntries(AGENTS.map((agent) => [agent.id, agent])) as Record<AgentId, AgentMeta>;

export interface AppMeta {
  id: string;
  name: string;
  icon: string;
  match: RegExp;
}

// Desktop apps for the tray, matched against Windows' Start apps list.
export const APPS: AppMeta[] = [
  { id: 'chatgpt', name: 'ChatGPT', icon: 'openai', match: /^ChatGPT$/i },
  { id: 'claude', name: 'Claude', icon: 'claude', match: /^Claude$/i },
  { id: 'gemini', name: 'Gemini', icon: 'gemini', match: /^Gemini$/i },
  { id: 'grok-bot', name: 'Grok Bot', icon: 'grokbot', match: /^Grok( Bot)?$/i },
  { id: 'cursor', name: 'Cursor', icon: 'cursor', match: /^Cursor$/i },
  { id: 'kiro', name: 'Kiro', icon: 'kiro', match: /^Kiro$/i },
  { id: 'antigravity', name: 'Antigravity', icon: 'antigravity', match: /^(Google )?Antigravity( IDE)?$/i },
  { id: 'bob', name: 'IBM Bob', icon: 'bob', match: /^(IBM )?Bob$/i },
  { id: 'vector', name: 'Vector', icon: 'vector', match: /^Vector$/i },
];

// Each agent's desktop app, for the Terminal / Desktop switch on its pane.
export const AGENT_DESKTOP: Partial<Record<AgentId, string>> = {
  'claude-code': 'claude',
  codex: 'chatgpt',
  antigravity: 'antigravity',
  kiro: 'kiro',
  'grok-build': 'cursor',
  bob: 'bob',
  gemini: 'gemini',
};

// Editor-style apps open each folder in a window of its own, so every folder's pane can have one.
// The rest have a single window, which moves to whichever pane asks for it.
export const EDITOR_APPS = new Set(['kiro', 'cursor', 'antigravity', 'bob']);

export type ChatTab = 'aiml' | 'chatgpt' | 'gemini';

export const ESSENTIALS: Array<{ tab: ChatTab; icon: string; title: string }> = [
  { tab: 'aiml', icon: 'rout', title: 'Rout Chat' },
  { tab: 'chatgpt', icon: 'openai', title: 'ChatGPT' },
  { tab: 'gemini', icon: 'gemini', title: 'Gemini' },
];

export const CHAT_SITES: Record<'chatgpt' | 'gemini', { url: string; name: string }> = {
  chatgpt: { url: 'https://chatgpt.com/', name: 'ChatGPT' },
  gemini: { url: 'https://gemini.google.com/app', name: 'Gemini' },
};

// Quick model families for Rout Chat; each picks the best match from the models your AIML key offers.
export const MODEL_FAMILIES: Array<{ name: string; patterns: RegExp[] }> = [
  { name: 'GPT', patterns: [/^(openai\/)?gpt-5(\.\d)?(-chat)?(-latest)?$/i, /^(openai\/)?gpt-4o$/i, /gpt-5/i, /gpt-4o/i, /gpt/i] },
  { name: 'Gemini', patterns: [/gemini-2\.5-pro/i, /gemini.*pro/i, /gemini/i] },
  { name: 'Claude', patterns: [/claude.*sonnet/i, /claude.*opus/i, /claude/i] },
  { name: 'Grok', patterns: [/grok-4/i, /grok/i] },
  { name: 'DeepSeek', patterns: [/deepseek-chat/i, /deepseek/i] },
  { name: 'Llama', patterns: [/llama-?3\.3/i, /llama/i] },
];

export function pickModel(models: string[], family: string): string | null {
  const entry = MODEL_FAMILIES.find((item) => item.name === family);
  if (!entry) {
    return null;
  }
  for (const pattern of entry.patterns) {
    const found = models.find((model) => pattern.test(model));
    if (found) {
      return found;
    }
  }
  return null;
}

export const WALLPAPERS: Record<string, { name: string; css: string }> = {
  katana: { name: 'Katana', css: `url("${katanaWallpaper}")` },
  ronin: { name: 'Ronin', css: `url("${roninWallpaper}")` },
  lapis: { name: 'Lapis', css: `url("${lapisWallpaper}")` },
  kintsugi: { name: 'Kintsugi', css: `url("${kintsugiWallpaper}")` },
  sakura: { name: 'Sakura', css: `url("${sakuraWallpaper}")` },
  obsidian: { name: 'Obsidian', css: `url("${obsidianWallpaper}")` },
  amethyst: { name: 'Amethyst', css: `url("${amethystWallpaper}")` },
  zen: {
    name: 'Zen',
    css: 'radial-gradient(1200px 900px at 0% 0%, #8a2326 0%, transparent 65%), radial-gradient(1100px 900px at 100% 0%, #4d5e66 0%, transparent 60%), radial-gradient(1000px 800px at 25% 100%, #7c2025 0%, transparent 60%), linear-gradient(120deg, #5b1c22 0%, #3c4a52 100%)',
  },
  plum: {
    name: 'Plum',
    css: 'radial-gradient(1100px 760px at 12% 8%, #5a2840 0%, transparent 60%), radial-gradient(900px 700px at 88% 92%, #401b30 0%, transparent 62%), radial-gradient(700px 520px at 70% 18%, #2e1522 0%, transparent 70%), linear-gradient(160deg, #26141d 0%, #150c12 100%)',
  },
  graphite: {
    name: 'Graphite',
    css: 'radial-gradient(1000px 700px at 18% 0%, #2e3035 0%, transparent 60%), radial-gradient(800px 600px at 90% 100%, #212327 0%, transparent 60%), linear-gradient(180deg, #17181b 0%, #0d0e10 100%)',
  },
  aurora: {
    name: 'Aurora',
    css: 'radial-gradient(900px 640px at 8% 18%, rgba(56, 120, 255, .6) 0%, transparent 60%), radial-gradient(820px 620px at 82% 26%, rgba(150, 80, 255, .55) 0%, transparent 60%), radial-gradient(1000px 700px at 50% 108%, rgba(20, 190, 170, .5) 0%, transparent 60%), linear-gradient(180deg, #0b1022 0%, #060912 100%)',
  },
};

export interface Theme {
  preset: string;
  wallpaper: string;
  tint: string;
  glass: number;
  blur: number;
  edge: string;
  accent: string;
  text: string;
  dim: number;
}

export const PRESETS: Record<string, Omit<Theme, 'preset'>> = {
  katana: { wallpaper: 'katana', tint: '6, 26, 24', glass: 0.56, blur: 24, edge: '255, 255, 255', accent: '#7ce3c3', text: '#eef5f2', dim: 0.1 },
  ronin: { wallpaper: 'ronin', tint: '24, 5, 8', glass: 0.6, blur: 24, edge: '255, 232, 228', accent: '#f0bd57', text: '#f8eeec', dim: 0.12 },
  lapis: { wallpaper: 'lapis', tint: '5, 10, 32', glass: 0.58, blur: 24, edge: '225, 232, 255', accent: '#e8be5a', text: '#eef2ff', dim: 0.1 },
  kintsugi: { wallpaper: 'kintsugi', tint: '12, 12, 14', glass: 0.6, blur: 22, edge: '255, 250, 240', accent: '#f5b335', text: '#f4f1ea', dim: 0.06 },
  sakura: { wallpaper: 'sakura', tint: '30, 9, 22', glass: 0.58, blur: 24, edge: '255, 226, 238', accent: '#f6a8c8', text: '#fbeff4', dim: 0.08 },
  obsidian: { wallpaper: 'obsidian', tint: '9, 8, 16', glass: 0.6, blur: 26, edge: '228, 230, 255', accent: '#a6e3ff', text: '#eff0f8', dim: 0.04 },
  amethyst: { wallpaper: 'amethyst', tint: '18, 9, 32', glass: 0.56, blur: 26, edge: '240, 230, 255', accent: '#ffd9a0', text: '#f5f0ff', dim: 0.08 },
  zen: { wallpaper: 'zen', tint: '12, 10, 22', glass: 0.86, blur: 18, edge: '255, 255, 255', accent: '#f08a7e', text: '#ecebf2', dim: 0 },
  plum: { wallpaper: 'plum', tint: '40, 20, 30', glass: 0.68, blur: 20, edge: '255, 205, 222', accent: '#f2a7c3', text: '#f6eaee', dim: 0 },
  graphite: { wallpaper: 'graphite', tint: '24, 24, 27', glass: 0.74, blur: 18, edge: '255, 255, 255', accent: '#8ab4ff', text: '#ececef', dim: 0 },
  aurora: { wallpaper: 'aurora', tint: '14, 16, 36', glass: 0.52, blur: 28, edge: '220, 225, 255', accent: '#b39dff', text: '#eef0ff', dim: 0 },
};
export const PRESET_NAMES: Record<string, string> = {
  katana: 'Katana',
  ronin: 'Ronin',
  lapis: 'Lapis',
  kintsugi: 'Kintsugi',
  sakura: 'Sakura',
  obsidian: 'Obsidian',
  amethyst: 'Amethyst',
  zen: 'Zen',
  plum: 'Plum',
  graphite: 'Graphite',
  aurora: 'Aurora',
  custom: 'Custom',
};
export const ACCENTS = ['#7ce3c3', '#ffffff', '#f08a7e', '#f2a7c3', '#f3b24a', '#e8be5a', '#8ab4ff', '#a6e3ff', '#b39dff'];

export const SEARCH_ENGINES: Record<SearchEngine, { name: string; home: string; search: string }> = {
  google: { name: 'Google', home: 'https://www.google.com/', search: 'https://www.google.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', home: 'https://duckduckgo.com/', search: 'https://duckduckgo.com/?q=' },
  bing: { name: 'Bing', home: 'https://www.bing.com/', search: 'https://www.bing.com/search?q=' },
  brave: { name: 'Brave Search', home: 'https://search.brave.com/', search: 'https://search.brave.com/search?q=' },
};

export const START_PAGE = SEARCH_ENGINES.google.home;

export function searchUrl(query: string, engine: SearchEngine = 'google'): string {
  return `${SEARCH_ENGINES[engine].search}${encodeURIComponent(query)}`;
}

export function looksLikeUrl(text: string): boolean {
  const value = text.trim();
  if (/^https?:\/\//i.test(value) || /^about:blank$/i.test(value)) {
    return true;
  }
  if (/\s/.test(value)) {
    return false;
  }
  return /^(localhost(:\d+)?|[\w-]+(\.[\w-]+)+)(:\d+)?(\/.*)?$/i.test(value);
}

export function normalizeUrl(text: string): string {
  const value = text.trim();
  if (/^https?:\/\//i.test(value) || /^about:blank$/i.test(value)) {
    return value;
  }
  return /^localhost/i.test(value) ? `http://${value}` : `https://${value}`;
}

// Sites that need hardware DRM; stock Chromium inside Rout can't play them yet, so they get a hand-off.
export const DRM_HOSTS = ['jiohotstar.com', 'hotstar.com', 'zee5.com', 'netflix.com', 'primevideo.com', 'sonyliv.com', 'disneyplus.com', 'hulu.com', 'max.com'];

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isDrmSite(url: string): boolean {
  const host = hostOf(url);
  return DRM_HOSTS.some((drm) => host === drm || host.endsWith(`.${drm}`));
}
