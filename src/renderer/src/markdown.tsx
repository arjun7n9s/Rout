// A small, safe Markdown renderer for agent replies: React elements only, never raw HTML.
import { Fragment, memo, type ReactNode } from 'react';

function openLink(url: string): void {
  if (/^https?:\/\//i.test(url)) {
    window.rout.openExternal(url).catch(() => undefined);
  }
}

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\((https?:\/\/[^)\s]+)\))|(https?:\/\/[^\s)]+)/g;
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) {
      out.push(text.slice(last, start));
    }
    const token = match[0];
    const key = `${keyBase}-${index++}`;
    if (match[1]) {
      out.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (match[2] || match[3]) {
      out.push(<b key={key}>{token.slice(2, -2)}</b>);
    } else if (match[4]) {
      out.push(<i key={key}>{token.slice(1, -1)}</i>);
    } else if (match[5]) {
      const label = token.slice(1, token.indexOf(']'));
      const url = match[6];
      out.push(
        <a key={key} href={url} onClick={(event) => {
          event.preventDefault();
          openLink(url);
        }}>
          {label}
        </a>,
      );
    } else if (match[7]) {
      out.push(
        <a key={key} href={token} onClick={(event) => {
          event.preventDefault();
          openLink(token);
        }}>
          {token}
        </a>,
      );
    }
    last = start + token.length;
  }
  if (last < text.length) {
    out.push(text.slice(last));
  }
  return out;
}

function MarkdownView({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let key = 0;

  const flushParagraph = () => {
    if (paragraph.length) {
      const content = paragraph.join('\n');
      blocks.push(<p key={`p${key++}`}>{inline(content, `p${key}`)}</p>);
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      const items = list.items.map((item, itemIndex) => <li key={itemIndex}>{inline(item, `l${key}-${itemIndex}`)}</li>);
      blocks.push(list.ordered ? <ol key={`l${key++}`}>{items}</ol> : <ul key={`l${key++}`}>{items}</ul>);
      list = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*```(\S*)/);
    if (fence) {
      flushParagraph();
      flushList();
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        code.push(lines[i]);
        i += 1;
      }
      blocks.push(
        <pre key={`c${key++}`}>
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push(<h4 key={`h${key++}`}>{inline(heading[2], `h${key}`)}</h4>);
      continue;
    }
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push((bullet ?? numbered)![1]);
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushParagraph();
      flushList();
      blocks.push(<blockquote key={`q${key++}`}>{inline(line.replace(/^\s*>\s?/, ''), `q${key}`)}</blockquote>);
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    if (list && /^\s{2,}\S/.test(line)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
  return <Fragment>{blocks}</Fragment>;
}

export const Markdown = memo(MarkdownView);
