// Agent replies as Markdown (GitHub flavour: headings, nested lists, tables, task lists, code). Only React elements
// are rendered; raw HTML in a reply stays text. Links stay inside Rout: web pages open in a browser tab, files open in
// the IDE, and files outside your folders are shown in Explorer (never run).
import { isValidElement, memo, useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { useStore } from './store';

const PLUGINS = [remarkGfm, remarkBreaks];

/** Keeps the kinds of links Rout knows how to open; anything else (javascript:, data:) loses its target. */
function safeUrl(url: string): string {
  const value = url.trim();
  if (/^(https?:|mailto:|file:)/i.test(value) || /^[a-z]:[\\/]/i.test(value)) {
    return value;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    return '';
  }
  return value;
}

function fileUrlToPath(url: string): string {
  try {
    const parsed = new URL(url);
    const path = decodeURIComponent(parsed.pathname);
    if (parsed.host) {
      return `\\\\${parsed.host}${path}`;
    }
    return /^\/[a-z]:/i.test(path) ? path.slice(1) : path;
  } catch {
    return '';
  }
}

/** Backslashes, no #fragment or :line:column suffix, and no . or .. segments. */
function normalizePath(raw: string): string {
  const path = raw
    .replace(/\//g, '\\')
    .replace(/#.*$/, '')
    .replace(/(\.[\w-]+):\d+(:\d+)?$/, '$1');
  const unc = path.startsWith('\\\\');
  const trailing = /\\$/.test(path);
  const parts: string[] = [];
  for (const part of path.split('\\')) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..') {
      if (parts.length > 1) {
        parts.pop();
      }
      continue;
    }
    parts.push(part);
  }
  return `${unc ? '\\\\' : ''}${parts.join('\\')}${trailing ? '\\' : ''}`;
}

function insideFolder(path: string, root: string): boolean {
  const base = `${root.replace(/[\\/]+$/, '')}\\`.toLowerCase();
  return path.toLowerCase().startsWith(base);
}

/** Opens a link from an agent reply or a Markdown file, relative links resolved against `baseDir` in the folder. */
export function openLink(href: string, folderId?: string, baseDir = ''): void {
  const state = useStore.getState();
  if (/^https?:/i.test(href)) {
    // Rout's own browser, or the default one (Settings › Browser).
    if (state.ui.settings.openLinksIn === 'system') {
      window.rout.openExternal(href).catch(() => undefined);
    } else {
      state.newTab(href);
    }
    return;
  }
  if (/^mailto:/i.test(href)) {
    window.rout.openExternal(href).catch(() => undefined);
    return;
  }
  let raw = '';
  if (/^file:/i.test(href)) {
    raw = fileUrlToPath(href);
  } else if (/^[a-z]:[\\/]/i.test(href)) {
    raw = href;
  } else if (href && !href.startsWith('#')) {
    const folder = state.ui.folders.find((item) => item.id === folderId);
    if (!folder) {
      return;
    }
    raw = baseDir ? `${folder.path}\\${baseDir.replace(/\//g, '\\')}\\${href}` : `${folder.path}\\${href}`;
  }
  if (!raw) {
    return;
  }
  const path = normalizePath(raw);
  const owner = state.ui.folders
    .filter((folder) => insideFolder(path, folder.path))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (owner && !path.endsWith('\\')) {
    const rel = path.slice(owner.path.replace(/[\\/]+$/, '').length + 1).replace(/\\/g, '/');
    state.openFile(owner.id, rel);
    return;
  }
  window.rout
    .showItem(path.replace(/\\+$/, ''))
    .then((found: boolean) => {
      if (!found) {
        state.showToast(`Couldn't find ${path}`);
      }
    })
    .catch(() => undefined);
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(textOf).join('');
  }
  if (isValidElement(node)) {
    return textOf((node.props as { children?: ReactNode }).children);
  }
  return '';
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const className = isValidElement(children) ? ((children.props as { className?: string }).className ?? '') : '';
  const language = /language-([\w+#.-]+)/.exec(className)?.[1] ?? '';
  const copy = () => {
    navigator.clipboard
      .writeText(textOf(children).replace(/\n$/, ''))
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      })
      .catch(() => undefined);
  };
  return (
    <div className="md-code">
      <div className="md-code-bar">
        <span>{language || 'code'}</span>
        <button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

function componentsFor(folderId?: string, baseDir?: string, resolveImage?: (src: string) => string | null): Components {
  return {
    a: ({ href, children }) => (
      <a
        href={href || undefined}
        title={href}
        onClick={(event) => {
          event.preventDefault();
          if (href) {
            openLink(href, folderId, baseDir);
          }
        }}
      >
        {children}
      </a>
    ),
    pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
    table: ({ children }) => (
      <div className="md-table">
        <table>{children}</table>
      </div>
    ),
    img: ({ src, alt }) => {
      const url = typeof src !== 'string' || !src ? null : /^https?:/i.test(src) ? src : (resolveImage?.(src) ?? null);
      return url ? <img src={url} alt={alt ?? ''} loading="lazy" /> : <span className="md-img">{alt || 'image'}</span>;
    },
  };
}

interface MarkdownProps {
  text: string;
  folderId?: string;
  /** A Markdown file's own directory in the folder: its relative links and images are resolved from there. */
  baseDir?: string;
  /** Turns a relative image path into something the page can load (files inside your folders). */
  resolveImage?: (src: string) => string | null;
}

function MarkdownView({ text, folderId, baseDir, resolveImage }: MarkdownProps) {
  const components = useMemo(() => componentsFor(folderId, baseDir, resolveImage), [folderId, baseDir, resolveImage]);
  return (
    <ReactMarkdown remarkPlugins={PLUGINS} components={components} urlTransform={safeUrl}>
      {text}
    </ReactMarkdown>
  );
}

export const Markdown = memo(MarkdownView);
