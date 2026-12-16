// Line icons, brand icons (an SVG sprite) and file-type icons. All markup here is static and trusted.
import type { CSSProperties } from 'react';

const P = {
  bot: '<rect x="4.5" y="8" width="15" height="11" rx="3.2"/><path d="M12 4.5V8M9.3 13.2h.01M14.7 13.2h.01M9.8 16.3h4.4"/>',
  code: '<path d="M8.5 7L3.5 12l5 5M15.5 7l5 5-5 5"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.5 3.5 5.3 3.5 8.5s-1.1 6-3.5 8.5c-2.4-2.5-3.5-5.3-3.5-8.5s1.1-6 3.5-8.5z"/>',
  folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2 2.2h7.4A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>',
  folderOpen: '<path d="M3 17V7.5A2.5 2.5 0 0 1 5.5 5h3.6l2 2.2h7.4A2.5 2.5 0 0 1 21 9.7v.6"/><path d="M3 17l2.1-5.6A2 2 0 0 1 7 10h13.2a1 1 0 0 1 .95 1.3l-1.9 6.3A2 2 0 0 1 17.3 19H4.8A1.8 1.8 0 0 1 3 17z"/>',
  file: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/><path d="M14 3.5V8h4"/>',
};

const LINE: Record<string, [string, number, number]> = {
  plus: ['<path d="M12 5v14M5 12h14"/>', 18, 1.8],
  close: ['<path d="M6 6l12 12M18 6L6 18"/>', 14, 1.8],
  folder: [P.folder, 17, 1.6],
  folderOpen: [P.folderOpen, 17, 1.6],
  folderSm: [P.folder, 13, 1.8],
  folderOpenSm: [P.folderOpen, 14, 1.7],
  file: [P.file, 14, 1.6],
  sparkles: ['<path d="M10 4.5l1.7 4.6 4.6 1.7-4.6 1.7L10 17.1l-1.7-4.6-4.6-1.7 4.6-1.7z"/><path d="M18.5 3v4.5M16.25 5.25h4.5"/>', 18, 1.6],
  puzzle: ['<path d="M10 4.5a2 2 0 0 1 4 0V6h3a1 1 0 0 1 1 1v3h1.5a2 2 0 0 1 0 4H18v3a1 1 0 0 1-1 1h-3v-1.5a2 2 0 0 0-4 0V18H7a1 1 0 0 1-1-1v-3h1.5a2 2 0 0 0 0-4H6V7a1 1 0 0 1 1-1h3z"/>', 17, 1.6],
  library: ['<path d="M5 4.5v15M9.5 4.5v15M14 5.2l4.6 14"/>', 17, 1.6],
  chevronDown: ['<path d="M6 9l6 6 6-6"/>', 15, 1.8],
  dots: ['<circle cx="5.5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18.5" cy="12" r="1"/>', 18, 2],
  sidebar: ['<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>', 17, 1.6],
  back: ['<path d="M19 12H5M11 6l-6 6 6 6"/>', 17, 1.6],
  forward: ['<path d="M5 12h14M13 6l6 6-6 6"/>', 17, 1.6],
  reload: ['<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4.2h-4.2"/>', 17, 1.6],
  search: ['<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>', 16, 1.6],
  bot: [P.bot, 16, 1.6],
  botLg: [P.bot, 20, 1.6],
  code: [P.code, 16, 1.6],
  codeLg: [P.code, 19, 1.6],
  globe: [P.globe, 16, 1.6],
  globeLg: [P.globe, 18, 1.6],
  mic: ['<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>', 16, 1.6],
  chat: ['<path d="M4 5.5h16v10.5h-9l-4.5 3.5V16H4z"/>', 16, 1.6],
  palette: ['<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.1-.8-1.5-.8-2.5 0-1 .8-1.8 1.8-1.8H17a3.5 3.5 0 0 0 3.5-3.5c0-4.2-3.8-7.5-8.5-7.5z"/><circle cx="7.8" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="7.8" r="1"/>', 16, 1.6],
  minus: ['<path d="M6 12h12"/>', 14, 1.8],
  max: ['<rect x="5" y="5" width="14" height="14" rx="3"/>', 14, 1.7],
  restore: ['<rect x="5" y="8" width="11" height="11" rx="2.5"/><path d="M9 5h7.5A2.5 2.5 0 0 1 19 7.5V15"/>', 14, 1.7],
  pin: ['<path d="M14.5 3.5l6 6-3.5 1.5-3.5 3.5.8 4-1.8 1.8-9-9L5.3 9.5l4 .8 3.5-3.5z"/><path d="M7.5 16.5L3.5 20.5"/>', 12, 1.7],
  lock: ['<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>', 12, 1.8],
  shield: ['<path d="M12 3.5l7 2.6v5.2c0 4.5-2.9 7.6-7 9.2-4.1-1.6-7-4.7-7-9.2V6.1z"/>', 13, 1.8],
  film: ['<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M3.5 9.5h17M3.5 14.5h17M8 5v14M16 5v14"/>', 13, 1.6],
  image: ['<rect x="4" y="5" width="16" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M5 17l4.5-4.5 3.5 3.5 2.5-2.5L20 18"/>', 16, 1.6],
  help: ['<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1.1.9-1.1 1.6v.4M12 16.6h.01"/>', 16, 1.6],
  arrowOut: ['<path d="M14 4.5h5.5V10M19.5 4.5L11 13M17 14.5v4a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4"/>', 14, 1.7],
  gear: ['<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>', 16, 1.5],
  terminal: ['<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M7.5 9.5l3 2.5-3 2.5M12.5 15h4"/>', 16, 1.6],
  bookmark: ['<path d="M7 4.5h10a.5.5 0 0 1 .5.5v15l-5.5-3.6L6.5 20V5a.5.5 0 0 1 .5-.5z"/>', 16, 1.6],
  download: ['<path d="M12 4.5v10M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>', 16, 1.7],
  save: ['<path d="M5.5 4.5h10l3 3v11a1 1 0 0 1-1 1h-12a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1z"/><path d="M8 4.5v5h7v-5M8 19.5v-5h8v5"/>', 16, 1.6],
  check: ['<path d="M5 12.5l4.5 4.5L19 7.5"/>', 14, 2],
  key: ['<circle cx="8" cy="14" r="3.5"/><path d="M10.5 11.5L19 3M15.5 6.5l2.5 2.5M13.5 8.5l2 2"/>', 16, 1.6],
  explorer: ['<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2 2.2h7.4A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><path d="M12 11v5M9.5 13.5L12 16l2.5-2.5"/>', 16, 1.6],
  window: ['<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 8.5h17M6.5 6.5h.01M8.8 6.5h.01"/>', 16, 1.6],
  expand: ['<path d="M14.5 4.5h5v5M9.5 19.5h-5v-5M19.5 4.5L13.5 10.5M4.5 19.5l6-6"/>', 15, 1.7],
  collapse: ['<path d="M13.5 10.5h5M13.5 10.5v-5M10.5 13.5h-5M10.5 13.5v5M13.5 10.5l6-6M10.5 13.5l-6 6"/>', 15, 1.7],
  dock: ['<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M12.5 8.5v7M12.5 15.5l-2.6-2.6M12.5 15.5l2.6-2.6"/>', 16, 1.6],
};

export type IconName = keyof typeof LINE;

export function Ic({ name, size, className, style }: { name: IconName; size?: number; className?: string; style?: CSSProperties }) {
  const [paths, defaultSize, width] = LINE[name] ?? LINE.file;
  const finalSize = size ?? defaultSize;
  return (
    <svg
      className={className ?? 'ic'}
      width={finalSize}
      height={finalSize}
      style={style}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: paths }}
    />
  );
}

export function StopGlyph() {
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
      <rect width="8" height="8" rx="1.5" fill="currentColor" />
    </svg>
  );
}

/** A brand icon from the sprite (claude, codex, chatgpt, gemini, rout, ...). */
export function Brand({ name, className = 'agent-icon', title }: { name: string; className?: string; title?: string }) {
  return (
    <svg className={className || undefined} viewBox="0 0 24 24" aria-hidden={title ? undefined : true}>
      {title ? <title>{title}</title> : null}
      <use href={`#ic-${name}`} width="24" height="24" />
    </svg>
  );
}

function buildSprite(): string {
  const rays: string[] = [];
  for (let i = 0; i < 12; i++) {
    const angle = ((i * 30 + 8) * Math.PI) / 180;
    const outer = i % 2 ? 8.4 : 10.3;
    rays.push(
      `<line x1="${(12 + 2.3 * Math.cos(angle)).toFixed(2)}" y1="${(12 + 2.3 * Math.sin(angle)).toFixed(2)}" x2="${(12 + outer * Math.cos(angle)).toFixed(2)}" y2="${(12 + outer * Math.sin(angle)).toFixed(2)}"/>`,
    );
  }
  const atom = (scale: number) =>
    [0, 60, 120]
      .map((angle) => `<ellipse cx="12" cy="12" rx="${(8.8 * scale).toFixed(2)}" ry="${(3.5 * scale).toFixed(2)}" transform="rotate(${angle} 12 12)"/>`)
      .join('');
  return `
    <defs>
      <linearGradient id="g-gemini" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f8cff"/><stop offset=".55" stop-color="#9b72ff"/><stop offset="1" stop-color="#f08bd3"/></linearGradient>
      <linearGradient id="g-anti" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#4f8cff"/><stop offset=".5" stop-color="#9b6bff"/><stop offset="1" stop-color="#ff6fb1"/></linearGradient>
      <linearGradient id="g-hermes" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef4f8"/><stop offset="1" stop-color="#93b6cc"/></linearGradient>
      <linearGradient id="g-rout" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7ce3c3"/><stop offset=".6" stop-color="#3fb98d"/><stop offset="1" stop-color="#f3b24a"/></linearGradient>
      <linearGradient id="g-brave" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff7a3d"/><stop offset="1" stop-color="#f1460f"/></linearGradient>
      <linearGradient id="g-edge" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0b57b0"/><stop offset=".55" stop-color="#1d9bd8"/><stop offset="1" stop-color="#4fd18b"/></linearGradient>
    </defs>
    <symbol id="ic-claude" viewBox="0 0 24 24"><g stroke="#d97757" stroke-width="2.2" stroke-linecap="round">${rays.join('')}</g></symbol>
    <symbol id="ic-codex" viewBox="0 0 24 24"><g fill="none" stroke="#f1f3f2" stroke-width="1.5">${atom(1)}</g><circle cx="12" cy="12" r="1.6" fill="#f1f3f2"/></symbol>
    <symbol id="ic-chatgpt" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#10a37f"/><g fill="none" stroke="#fff" stroke-width="1.3">${atom(0.72)}</g></symbol>
    <symbol id="ic-hermes" viewBox="0 0 24 24">
      <g fill="none" stroke="url(#g-hermes)" stroke-width="1.5" stroke-linecap="round">
        <path d="M9 10.6C7 8.8 4.6 8 2 8.2"/><path d="M9 12.2c-1.8-1.4-4-1.8-6-1.5"/><path d="M9 13.8c-1.4-1-3-1.2-4.6-.8"/>
        <path d="M15 10.6c2-1.8 4.4-2.6 7-2.4"/><path d="M15 12.2c1.8-1.4 4-1.8 6-1.5"/><path d="M15 13.8c1.4-1 3-1.2 4.6-.8"/>
      </g>
      <path d="M9 9.2h6v4.4a3 3 0 0 1-6 0z" fill="#6f98b3"/>
      <path d="M10.4 12h3.2" stroke="#0d1b24" stroke-width="1.2" stroke-linecap="round"/>
    </symbol>
    <symbol id="ic-antigravity" viewBox="0 0 24 24"><path d="M6.6 8.4a3.6 3.6 0 1 0 0 7.2c2.6 0 3.6-2 5.4-3.6s2.8-3.6 5.4-3.6a3.6 3.6 0 1 1 0 7.2c-2.6 0-3.6-2-5.4-3.6S9.2 8.4 6.6 8.4z" fill="none" stroke="url(#g-anti)" stroke-width="2.3"/></symbol>
    <symbol id="ic-gemini" viewBox="0 0 24 24"><path d="M12 2c.7 5.3 4.7 9.3 10 10-5.3.7-9.3 4.7-10 10-.7-5.3-4.7-9.3-10-10 5.3-.7 9.3-4.7 10-10z" fill="url(#g-gemini)"/></symbol>
    <symbol id="ic-grok" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="#f1f1f1" stroke-width="1.8"/><path d="M6.5 17.5l11-11" stroke="#f1f1f1" stroke-width="1.8" stroke-linecap="round"/></symbol>
    <symbol id="ic-grokbot" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="6" fill="#33343a"/><circle cx="12" cy="12" r="5.6" fill="none" stroke="#f1f1f1" stroke-width="1.5"/><path d="M8 16l8-8" stroke="#f1f1f1" stroke-width="1.5" stroke-linecap="round"/></symbol>
    <symbol id="ic-kiro" viewBox="0 0 24 24"><path d="M5.5 20.5V11a6.5 6.5 0 0 1 13 0v9.5l-2.2-1.6-2.1 1.6-2.2-1.6-2.2 1.6-2.1-1.6z" fill="#9b6bff"/><ellipse cx="9.8" cy="11.2" rx="1.1" ry="1.6" fill="#fff"/><ellipse cx="14.2" cy="11.2" rx="1.1" ry="1.6" fill="#fff"/></symbol>
    <symbol id="ic-bob" viewBox="0 0 24 24"><rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="#4589ff"/><path d="M9 6.5v11M9 12.2c.6-1.3 1.8-2 3.2-2 2 0 3.5 1.5 3.5 3.6s-1.5 3.7-3.5 3.7c-1.4 0-2.6-.7-3.2-2" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/></symbol>
    <symbol id="ic-vector" viewBox="0 0 24 24"><rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="#ff7a3d"/><path d="M7.2 7.5l4.8 9.5 4.8-9.5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></symbol>
    <symbol id="ic-chrome" viewBox="0 0 24 24"><path d="M12 12L2.9 6.75A10.5 10.5 0 0 1 21.1 6.75z" fill="#ea4335"/><path d="M12 12L21.1 6.75A10.5 10.5 0 0 1 12 22.5z" fill="#fbbc04"/><path d="M12 12L12 22.5A10.5 10.5 0 0 1 2.9 6.75z" fill="#34a853"/><circle cx="12" cy="12" r="5" fill="#fff"/><circle cx="12" cy="12" r="3.9" fill="#4285f4"/></symbol>
    <symbol id="ic-brave" viewBox="0 0 24 24"><path d="M12 2.2l6.6 2.1 1.6 3.5-.9 4.7-3 6.3L12 21.8l-4.3-3-3-6.3-.9-4.7 1.6-3.5z" fill="url(#g-brave)"/><path d="M8.2 9.6l2.4.6L12 9l1.4 1.2 2.4-.6-1.2 3.1-1.3.5.9 1.9L12 16.6l-2.2-1.5.9-1.9-1.3-.5z" fill="#fff"/></symbol>
    <symbol id="ic-edge" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.3" fill="url(#g-edge)"/><path d="M6.6 14.2c0-3.4 2.7-5.9 6.1-5.9 2.9 0 5.3 1.7 5.3 4 0 1.4-1.1 2.3-2.6 2.3H9.6c.3 2.2 2.4 3.6 4.9 3.6 1.7 0 3.1-.5 4.2-1.3" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/></symbol>
    <symbol id="ic-cursor" viewBox="0 0 24 24"><rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="#17181c"/><path d="M12 5.6l5.6 3.2v6.4L12 18.4l-5.6-3.2V8.8z" fill="none" stroke="#e9e9ee" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 12l5.6-3.2M12 12v6.4M12 12L6.4 8.8" stroke="#e9e9ee" stroke-width="1.1"/></symbol>
    <symbol id="ic-rout" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="url(#g-rout)"/><path d="M8.5 16.5v-9h4a2.6 2.6 0 0 1 0 5.2h-4m4 0l3.5 3.8" fill="none" stroke="#06231b" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></symbol>`;
}

const SPRITE = buildSprite();

export function Sprite() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: SPRITE }}
    />
  );
}

export function extOf(path: string): string {
  const name = path.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function FileIcon({ path }: { path: string }) {
  const ext = extOf(path);
  return (
    <span className={`fi fi-${ext}`}>
      <Ic name="file" />
    </span>
  );
}

/** A favicon from the page, or a coloured letter tile when there is none. */
export function Favicon({ url, icon, size }: { url: string; icon?: string; size?: number }) {
  const style: CSSProperties = size ? { width: size, height: size } : {};
  if (icon) {
    return <img className="fav fav-img" src={icon} style={style} alt="" draggable={false} />;
  }
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    host = url;
  }
  let hash = 0;
  for (const char of host) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  const hue = hash % 360;
  return (
    <span className="fav" style={{ ...style, background: `hsl(${hue} 45% 38%)` }}>
      {(host[0] ?? '?').toUpperCase()}
    </span>
  );
}

/** An app's brand icon, or a plain window glyph for windows Rout knows nothing about. */
export function AppIcon({ icon, className = '' }: { icon: string; className?: string }) {
  if (icon === 'window') {
    return <Ic name="window" className={className || 'ic'} />;
  }
  return <Brand name={icon} className={className} />;
}
