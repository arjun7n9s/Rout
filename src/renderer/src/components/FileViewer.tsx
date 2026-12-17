// The IDE's viewers for files that aren't just code: rendered Markdown, images, PDFs, video and audio, 3D models and
// CAD, CSV tables, web pages, fonts, and a hex view for anything else. Files load over rout-file://, which the main
// process serves from your folders only.
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { FolderRecord } from '@shared/types';
import { Markdown } from '../markdown';
import { Ic } from '../icons';
import { dirOf, extensionOf, fileUrl, formatBytes, joinRel, type ViewKind } from '../viewers';

const ModelView = lazy(() => import('./ModelView'));

interface ViewerProps {
  folder: FolderRecord;
  path: string;
  kind: ViewKind | 'binary';
  /** The file's text, for the kinds that are text underneath (Markdown, CSV). */
  text?: string;
  size?: number;
}

export default function FileViewer({ folder, path, kind, text = '', size }: ViewerProps) {
  const url = fileUrl(folder.path, path);
  const name = path.split('/').pop() ?? path;
  switch (kind) {
    case 'markdown':
      return <MarkdownDoc folder={folder} path={path} text={text} />;
    case 'image':
    case 'svg':
      return <ImageView key={url} url={url} />;
    case 'pdf':
      return <iframe className="pdf-view" src={url} title={name} />;
    case 'video':
      return (
        <div className="media-view">
          <video key={url} src={url} controls />
        </div>
      );
    case 'audio':
      return <AudioView url={url} name={name} />;
    case 'model':
      return (
        <Suspense fallback={<div className="viewer-note">Loading the 3D viewer…</div>}>
          <ModelView key={url} url={url} ext={extensionOf(path)} />
        </Suspense>
      );
    case 'csv':
      return <CsvView text={text} tabs={extensionOf(path) === 'tsv'} />;
    case 'html':
      // Its own scripts run, sandboxed away from Rout; relative files (styles, images) load from the folder.
      return <iframe className="html-view" sandbox="allow-scripts allow-forms" src={url} title={name} />;
    case 'font':
      return <FontView key={url} url={url} name={name} />;
    default:
      return <HexView key={url} url={url} size={size} />;
  }
}

function MarkdownDoc({ folder, path, text }: { folder: FolderRecord; path: string; text: string }) {
  const baseDir = dirOf(path);
  const resolveImage = useCallback(
    (src: string) => (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('/') ? null : fileUrl(folder.path, joinRel(baseDir, src.split(/[?#]/)[0]))),
    [folder.path, baseDir],
  );
  return (
    <div className="md-doc-wrap">
      <article className="msg-agent md-doc">
        <Markdown text={text} folderId={folder.id} baseDir={baseDir} resolveImage={resolveImage} />
      </article>
    </div>
  );
}

function ImageView({ url }: { url: string }) {
  const [fit, setFit] = useState(true);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <div className="viewer-note">This image couldn't be shown.</div>;
  }
  return (
    <div className="image-view">
      <div className={`image-stage ${fit ? 'fit' : ''}`} onClick={() => setFit(!fit)} title={fit ? 'Click for actual size' : 'Click to fit'}>
        <img
          src={url}
          alt=""
          onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
          onError={() => setFailed(true)}
        />
      </div>
      <div className="viewer-bar">
        {natural ? `${natural.width} × ${natural.height}` : ''}
        <span className="grow" />
        <button className="chip-btn" onClick={() => setFit(!fit)}>
          {fit ? 'Actual size' : 'Fit'}
        </button>
      </div>
    </div>
  );
}

function AudioView({ url, name }: { url: string; name: string }) {
  return (
    <div className="media-view">
      <div className="audio-card glass">
        <div className="audio-art">
          <Ic name="music" size={30} />
        </div>
        <b>{name}</b>
        <audio src={url} controls />
      </div>
    </div>
  );
}

/** CSV with quoted fields (commas, quotes and line breaks inside quotes). */
function parseDelimited(text: string, separator: string, maxRows: number): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length && rows.length < maxRows; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && !field) {
      quoted = true;
    } else if (char === separator) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if ((field || row.length) && rows.length < maxRows) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function CsvView({ text, tabs }: { text: string; tabs: boolean }) {
  const limit = 2000;
  const rows = useMemo(() => parseDelimited(text, tabs ? '\t' : ',', limit + 1), [text, tabs]);
  if (!rows.length) {
    return <div className="viewer-note">This file is empty.</div>;
  }
  const [header, ...body] = rows;
  const columns = Math.max(...rows.slice(0, 200).map((row) => row.length));
  return (
    <div className="csv-view">
      <table>
        <thead>
          <tr>
            <th className="row-no">#</th>
            {Array.from({ length: columns }, (_, index) => (
              <th key={index}>{header[index] ?? ''}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.slice(0, limit).map((row, rowIndex) => (
            <tr key={rowIndex}>
              <td className="row-no">{rowIndex + 1}</td>
              {Array.from({ length: columns }, (_, index) => (
                <td key={index}>{row[index] ?? ''}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {body.length > limit ? <div className="viewer-note small">Showing the first {limit} rows.</div> : null}
    </div>
  );
}

let fontCount = 0;

function FontView({ url, name }: { url: string; name: string }) {
  const [family, setFamily] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const id = `rout-preview-${++fontCount}`;
    const face = new FontFace(id, `url("${url}")`);
    face
      .load()
      .then((loaded) => {
        document.fonts.add(loaded);
        setFamily(id);
      })
      .catch(() => setFailed(true));
    return () => {
      document.fonts.delete(face);
    };
  }, [url]);
  if (failed) {
    return <div className="viewer-note">This font couldn't be loaded.</div>;
  }
  if (!family) {
    return <div className="viewer-note">Loading {name}…</div>;
  }
  return (
    <div className="font-view" style={{ fontFamily: `"${family}"` }}>
      <div className="font-name">{name}</div>
      <div className="font-glyphs">ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 !?&amp;@#$%(){}[]</div>
      {[14, 20, 28, 40, 64].map((size) => (
        <div key={size} className="font-sample" style={{ fontSize: size }}>
          <small>{size}</small>
          The quick brown fox jumps over the lazy dog
        </div>
      ))}
    </div>
  );
}

const HEX_BYTES = 64 * 1024;

function HexView({ url, size }: { url: string; size?: number }) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch(url, { headers: { Range: `bytes=0-${HEX_BYTES - 1}` } })
      .then((response) => response.arrayBuffer())
      .then((buffer) => setBytes(new Uint8Array(buffer).subarray(0, HEX_BYTES)))
      .catch(() => setFailed(true));
  }, [url]);
  const lines = useMemo(() => {
    if (!bytes) {
      return [];
    }
    const out: string[] = [];
    for (let offset = 0; offset < bytes.length; offset += 16) {
      const chunk = bytes.subarray(offset, offset + 16);
      const hex = Array.from(chunk, (byte) => byte.toString(16).padStart(2, '0')).join(' ');
      const ascii = Array.from(chunk, (byte) => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '·')).join('');
      out.push(`${offset.toString(16).padStart(8, '0')}  ${hex.padEnd(47, ' ')}  ${ascii}`);
    }
    return out;
  }, [bytes]);
  if (failed) {
    return <div className="viewer-note">This file couldn't be read.</div>;
  }
  return (
    <div className="hex-view">
      <div className="viewer-bar">
        Binary file{size ? ` · ${formatBytes(size)}` : ''}
        {size && size > HEX_BYTES ? ` · showing the first ${formatBytes(HEX_BYTES)}` : ''}
      </div>
      <pre>{lines.join('\n')}</pre>
    </div>
  );
}
