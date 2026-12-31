// Line icons, brand icons (an SVG sprite) and file-type icons. All markup here is static and trusted.
import type { CSSProperties } from 'react';
import routIcon from './assets/rout-icon.png';
import { BRAND_MARKS } from './brand-marks';
import { useStore } from './store';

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
  openPanes: ['<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M12 4.5v15M6.5 12h3M8 10.5l1.5 1.5L8 13.5"/>', 15, 1.6],
  panelRight: ['<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M14.5 4.5v15"/>', 17, 1.6],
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
  arrowUp: ['<path d="M12 19V5.5M6.5 11L12 5.5l5.5 5.5"/>', 15, 2],
  gauge: ['<path d="M4.2 17.5a8.5 8.5 0 1 1 15.6 0"/><path d="M12 14.5l4-4.5"/><circle cx="12" cy="15" r="1.2"/>', 17, 1.6],
  music: ['<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>', 18, 1.6],
  eye: ['<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>', 15, 1.6],
  external: ['<path d="M14 4.5h5.5V10M19.5 4.5L12 12M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10"/>', 14, 1.7],
  explorer: ['<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2 2.2h7.4A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><path d="M12 11v5M9.5 13.5L12 16l2.5-2.5"/>', 16, 1.6],
  window: ['<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 8.5h17M6.5 6.5h.01M8.8 6.5h.01"/>', 16, 1.6],
  expand: ['<path d="M14.5 4.5h5v5M9.5 19.5h-5v-5M19.5 4.5L13.5 10.5M4.5 19.5l6-6"/>', 15, 1.7],
  collapse: ['<path d="M13.5 10.5h5M13.5 10.5v-5M10.5 13.5h-5M10.5 13.5v5M13.5 10.5l6-6M10.5 13.5l-6 6"/>', 15, 1.7],
  dock: ['<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M12.5 8.5v7M12.5 15.5l-2.6-2.6M12.5 15.5l2.6-2.6"/>', 16, 1.6],
  shelf: ['<path d="M4 13.5l2.2-7.2a1.5 1.5 0 0 1 1.4-1.1h8.8a1.5 1.5 0 0 1 1.4 1.1l2.2 7.2"/><path d="M4 13.5V18a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 18v-4.5h-4.6L14 15.7h-4l-1.4-2.2z"/>', 18, 1.6],
  copy: ['<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>', 14, 1.6],
  trash: ['<path d="M5 7h14M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M7 7l.8 11.6A1.5 1.5 0 0 0 9.3 20h5.4a1.5 1.5 0 0 0 1.5-1.4L17 7"/>', 14, 1.6],
  link: ['<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', 16, 1.7],
  lines: ['<path d="M5 6.5h14M5 10.5h14M5 14.5h9M5 18.5h6"/>', 16, 1.7],
  motion: ['<path d="M9.5 5.2c0-1 1.1-1.6 2-1.1l9 5.4a1.3 1.3 0 0 1 0 2.2l-9 5.4c-.9.5-2-.1-2-1.1z" transform="translate(-.6 1.4)"/><path d="M5.6 7.5v9M2.8 10v4"/>', 20, 1.6],
  play: ['<path d="M8 5.6c0-.9 1-1.5 1.8-1l9.4 5.9a1.2 1.2 0 0 1 0 2l-9.4 5.9c-.8.5-1.8-.1-1.8-1z" fill="currentColor"/>', 18, 1.4],
  pause: ['<path d="M8.5 5v14M15.5 5v14"/>', 18, 3.2],
  toStart: ['<path d="M6 5.5v13M18.5 6.3v11.4a.8.8 0 0 1-1.2.7L9.6 12.7a.8.8 0 0 1 0-1.4l7.7-5.7a.8.8 0 0 1 1.2.7z"/>', 16, 1.6],
  loop: ['<path d="M17 3.5l3 3-3 3"/><path d="M20 6.5H8a4 4 0 0 0-4 4v1M7 20.5l-3-3 3-3"/><path d="M4 17.5h12a4 4 0 0 0 4-4v-1"/>', 16, 1.6],
  sound: ['<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>', 17, 1.6],
  mute: ['<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>', 17, 1.6],
  undo: ['<path d="M8.5 5L4.5 9l4 4"/><path d="M4.5 9H14a5.5 5.5 0 0 1 0 11h-3"/>', 16, 1.7],
  redo: ['<path d="M15.5 5l4 4-4 4"/><path d="M19.5 9H10a5.5 5.5 0 0 0 0 11h3"/>', 16, 1.7],
  scissors: ['<circle cx="6.5" cy="7" r="2.7"/><circle cx="6.5" cy="17" r="2.7"/><path d="M8.8 8.6L20 17M8.8 15.4L20 7"/>', 16, 1.6],
  magnet: ['<path d="M6 4.5v8a6 6 0 0 0 12 0v-8h-4v8a2 2 0 0 1-4 0v-8z"/><path d="M6 8.5h4M14 8.5h4"/>', 15, 1.6],
  sliders: ['<path d="M6 4.5v6M6 14.5v5M12 4.5v3M12 11.5v8M18 4.5v8M18 16.5v3"/><circle cx="6" cy="12.5" r="1.9"/><circle cx="12" cy="9.5" r="1.9"/><circle cx="18" cy="14.5" r="1.9"/>', 16, 1.6],
  duck: ['<path d="M3.5 7.5h4.2c1.6 0 1.7 9 4.3 9s2.7-9 4.3-9h4.2"/>', 16, 1.7],
  pointer: ['<path d="M6 4.2l12.6 6.6-5.6 1.7-2.4 5.6z"/>', 16, 1.6],
  wave: ['<path d="M3.5 12h1.8M7.5 8.5v7M10.5 5.5v13M13.5 9v6M16.5 6.5v11M19 12h1.5"/>', 16, 1.7],
  clip: ['<path d="M18.8 11.2l-6.6 6.6a4.2 4.2 0 0 1-6-6l7-7a2.8 2.8 0 0 1 4 4l-6.9 6.9a1.4 1.4 0 0 1-2-2l6.2-6.2"/>', 16, 1.6],
  send: ['<path d="M12 19V5.5M6.5 11L12 5.5l5.5 5.5"/>', 17, 2.1],
  gem: ['<path d="M7.5 4.5h9l4 5.5L12 20 3.5 10z"/><path d="M3.5 10h17M9.5 10L12 20l2.5-10-2.5-5.5z"/>', 16, 1.5],
  wand: ['<path d="M5 19.5L15.5 9"/><path d="M14 4.5v3M12.5 6h3M19.5 10v3M18 11.5h3M18.5 4l.01 0"/>', 16, 1.7],
  ear: ['<path d="M7 9.5a5 5 0 0 1 10 0c0 3.5-3.5 4-3.5 7a3 3 0 0 1-5.5 1.5"/><path d="M10 10a2 2 0 0 1 4 0c0 1.5-1.5 1.7-1.5 3"/>', 16, 1.6],
  mark: ['<path d="M4 20h7M14.5 4.5l5 5L10 19H5v-5z"/>', 16, 1.6],
  cube: ['<path d="M12 3.5l7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7z"/><path d="M4.5 7.7L12 12l7.5-4.3M12 12v8.5"/>', 16, 1.5],
  cutout: ['<circle cx="12" cy="8.5" r="3.7"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0" /><path d="M2.5 6.5v-2a2 2 0 0 1 2-2h2M21.5 6.5v-2a2 2 0 0 0-2-2h-2"/>', 16, 1.5],
  fit: ['<path d="M3.5 12h17M7 8.5L3.5 12 7 15.5M17 8.5l3.5 3.5-3.5 3.5"/>', 15, 1.6],
  compare: ['<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M12 3v18M6.5 15l3-3-3-3"/>', 16, 1.6],
  brain: ['<path d="M12 5.5a3 3 0 0 0-5.5 1.2 3 3 0 0 0-2 4.6 3.2 3.2 0 0 0 1.5 5A3 3 0 0 0 12 18.5zM12 5.5a3 3 0 0 1 5.5 1.2 3 3 0 0 1 2 4.6 3.2 3.2 0 0 1-1.5 5 3 3 0 0 1-6 2.2z"/>', 16, 1.5],
  paste: ['<rect x="5.5" y="5" width="13" height="15.5" rx="2"/><path d="M9 5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1M9.5 11h5M9.5 14.5h5"/>', 15, 1.6],
  swap: ['<path d="M7.5 8h10.5M15 4.8L18.2 8 15 11.2M16.5 16H6M9 12.8L5.8 16 9 19.2"/>', 15, 1.6],
  camera: ['<path d="M4 9V6.5A2.5 2.5 0 0 1 6.5 4H9M15 4h2.5A2.5 2.5 0 0 1 20 6.5V9M20 15v2.5a2.5 2.5 0 0 1-2.5 2.5H15M9 20H6.5A2.5 2.5 0 0 1 4 17.5V15"/><circle cx="12" cy="12" r="3"/>', 16, 1.6],
  join: ['<rect x="3.5" y="6.5" width="11" height="11" rx="2.5"/><path d="M14.5 6.5H18A2.5 2.5 0 0 1 20.5 9v6a2.5 2.5 0 0 1-2.5 2.5h-6.5"/>', 14, 1.7],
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
// Marks Rout has no vector for borrow the installed app's real icon.
const BORROWED: Record<string, string> = { bob: 'bob', vector: 'vector' };

/**
 * A brand icon. With `app`, that app's real icon (exactly as Windows shows it) is used once it has loaded; until then,
 * and for apps that aren't installed, the brand mark from the sprite.
 */
export function Brand({ name, className = 'agent-icon', title, app }: { name: string; className?: string; title?: string; app?: string }) {
  const real = useStore((s) => s.realIcons[app ?? BORROWED[name] ?? '']);
  return (
    <svg className={className || undefined} viewBox="0 0 24 24" aria-hidden={title ? undefined : true}>
      {title ? <title>{title}</title> : null}
      {real ? <image href={real} width="24" height="24" /> : <use href={`#ic-${name}`} width="24" height="24" />}
    </svg>
  );
}

function buildSprite(): string {
  const marks = Object.entries(BRAND_MARKS)
    .map(([name, markup]) => `<symbol id="ic-${name}" viewBox="0 0 24 24">${markup}</symbol>`)
    .join('');
  // Chrome and Edge only show up when they're installed, so their real icons are used; these are stand-ins until
  // those load. Vector's real icon is used the same way.
  return `
    <defs>
      <linearGradient id="g-edge" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0b57b0"/><stop offset=".55" stop-color="#1d9bd8"/><stop offset="1" stop-color="#4fd18b"/></linearGradient>
    </defs>
    ${marks}
    <symbol id="ic-vector" viewBox="0 0 24 24"><rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="#1d1f24"/><path d="M7.4 7.6l4.6 9 4.6-9" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></symbol>
    <symbol id="ic-chrome" viewBox="0 0 24 24"><path d="M12 12L2.9 6.75A10.5 10.5 0 0 1 21.1 6.75z" fill="#ea4335"/><path d="M12 12L21.1 6.75A10.5 10.5 0 0 1 12 22.5z" fill="#fbbc04"/><path d="M12 12L12 22.5A10.5 10.5 0 0 1 2.9 6.75z" fill="#34a853"/><circle cx="12" cy="12" r="5" fill="#fff"/><circle cx="12" cy="12" r="3.9" fill="#4285f4"/></symbol>
    <symbol id="ic-edge" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.3" fill="url(#g-edge)"/><path d="M6.6 14.2c0-3.4 2.7-5.9 6.1-5.9 2.9 0 5.3 1.7 5.3 4 0 1.4-1.1 2.3-2.6 2.3H9.6c.3 2.2 2.4 3.6 4.9 3.6 1.7 0 3.1-.5 4.2-1.3" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/></symbol>
    <symbol id="ic-rout" viewBox="0 0 24 24"><image href="${routIcon}" x="0" y="0" width="24" height="24"/></symbol>`;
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
export function AppIcon({ icon, className = '', app }: { icon: string; className?: string; app?: string }) {
  if (icon === 'window') {
    return <Ic name="window" className={className || 'ic'} />;
  }
  return <Brand name={icon} className={className} app={app} />;
}
