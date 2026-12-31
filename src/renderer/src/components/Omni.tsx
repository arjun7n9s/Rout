// Results under the sidebar search box. Each mode searches its own things.
import { useEffect, useState, type ReactNode } from 'react';
import { AGENT, SEARCH_ENGINES, looksLikeUrl } from '../catalog';
import { Brand, Favicon, FileIcon, Ic } from '../icons';
import { ago, fileKey, folderById, listedFolders, useStore } from '../store';
import { SHAPES, useMotion } from '../motion/store';

interface OmniItem {
  id: string;
  icon: ReactNode;
  label: string;
  hint?: string;
  run: (alt: boolean) => void;
}

let latestItems: OmniItem[] = [];

export function runOmni(index: number, alt = false): void {
  const item = latestItems[index];
  const state = useStore.getState();
  if (!item) {
    return;
  }
  item.run(alt);
  state.setOmni('', false);
  (document.getElementById('omni') as HTMLInputElement | null)?.blur();
}

function askRoutChat(query: string) {
  const state = useStore.getState();
  if (!state.ui.chat.open || state.ui.chat.tab !== 'aiml') {
    state.toggleDrawer('aiml');
  }
  state.sendAiml(query);
}

export function OmniResults() {
  const ui = useStore((s) => s.ui);
  const chats = useStore((s) => s.chats);
  const query = useStore((s) => s.omni);
  const [files, setFiles] = useState<{ folderId: string; paths: string[] }>({ folderId: '', paths: [] });
  const q = query.trim().toLowerCase();
  const activeFolder = folderById({ ui }, ui.active ?? ui.folderList[0]);

  useEffect(() => {
    if (ui.mode !== 'ide' || !activeFolder || !q) {
      setFiles({ folderId: '', paths: [] });
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      window.rout.folders
        .find(activeFolder.path, q)
        .then((paths: string[]) => {
          if (!cancelled) {
            setFiles({ folderId: activeFolder.id, paths });
          }
        })
        .catch(() => undefined);
    }, 140);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [ui.mode, activeFolder?.id, activeFolder?.path, q]);

  const films = useMotion((s) => s.films);
  const store = useStore.getState();
  const engine = useStore((s) => SEARCH_ENGINES[s.ui.settings.searchEngine] ?? SEARCH_ENGINES.google).name;
  const items: OmniItem[] = [];

  if (ui.mode === 'agents') {
    const all = listedFolders({ ui }).flatMap((folder) => (chats[folder.id] ?? []).map((chat) => ({ folder, chat })));
    const matches = all
      .filter(({ chat }) => !q || chat.title.toLowerCase().includes(q) || chat.sub.toLowerCase().includes(q))
      .sort((a, b) => b.chat.updated - a.chat.updated)
      .slice(0, q ? 8 : 6);
    if (q) {
      items.push({
        id: 'ask',
        icon: <Brand name="rout" className="" />,
        label: `Ask Rout Chat: “${query.trim()}”`,
        hint: `${ui.chat.model || 'AIML API'} · Alt+Enter searches Google`,
        run: (alt) => (alt ? store.navigate(query, true) : askRoutChat(query.trim())),
      });
    }
    for (const { folder, chat } of matches) {
      items.push({
        id: `chat-${chat.id}`,
        icon: <Brand name={AGENT[chat.agentId].icon} className="" />,
        label: chat.title,
        hint: `${AGENT[chat.agentId].name} · ${folder.name} · ${ago(chat.updated)}`,
        run: () => {
          if (!(ui.open[folder.id] ?? []).includes(chat.agentId)) {
            store.openAgent(folder.id, chat.agentId);
          }
          store.openChat(folder.id, chat.agentId, chat.id);
        },
      });
    }
    if (q) {
      items.push({
        id: 'google',
        icon: <Ic name="search" />,
        label: `Search ${engine} for “${query.trim()}”`,
        hint: 'Opens in the Rout browser',
        run: () => store.navigate(query, true),
      });
    } else {
      items.push({ id: 'add-folder', icon: <Ic name="folder" />, label: 'Add a folder', hint: 'Ctrl+O', run: () => void store.addFolder() });
    }
  } else if (ui.mode === 'motion') {
    for (const film of films.filter((one) => !q || one.name.toLowerCase().includes(q)).slice(0, 8)) {
      items.push({ id: `film-${film.id}`, icon: <Ic name="motion" size={18} />, label: film.name, hint: film.path, run: () => void useMotion.getState().open(film.id) });
    }
    if (q) {
      items.push({ id: 'film-new', icon: <Ic name="sparkles" size={18} />, label: `Make a film: “${query.trim()}”`, hint: '16:9, with the agent you used last', run: () => void useMotion.getState().make(query.trim(), [], SHAPES[0], null) });
    }
  } else if (ui.mode === 'ide') {
    if (q && activeFolder) {
      for (const path of files.folderId === activeFolder.id ? files.paths.slice(0, 12) : []) {
        items.push({
          id: `file-${path}`,
          icon: <FileIcon path={path} />,
          label: path.split('/').pop() ?? path,
          hint: `${activeFolder.name} / ${path}`,
          run: () => store.openFile(activeFolder.id, path),
        });
      }
      if (!items.length) {
        items.push({ id: 'none', icon: <Ic name="search" />, label: files.folderId ? 'No matching files' : 'Searching…', hint: activeFolder.name, run: () => undefined });
      }
    } else {
      for (const file of ui.ide.openFiles.slice(0, 10)) {
        const folder = folderById({ ui }, file.folderId);
        items.push({
          id: `open-${fileKey(file.folderId, file.path)}`,
          icon: <FileIcon path={file.path} />,
          label: file.path.split('/').pop() ?? file.path,
          hint: `${folder?.name ?? ''} / ${file.path}`,
          run: () => store.setActiveFile(fileKey(file.folderId, file.path)),
        });
      }
      if (!items.length) {
        items.push({ id: 'hint', icon: <Ic name="search" />, label: 'Type a file name', hint: activeFolder ? `Searches ${activeFolder.name}` : 'Add a folder first', run: () => undefined });
      }
    }
  } else {
    if (q) {
      const isUrl = looksLikeUrl(query);
      items.push({
        id: 'go',
        icon: isUrl ? <Ic name="globe" /> : <Ic name="search" />,
        label: isUrl ? `Go to ${query.trim()}` : `Search ${engine} for “${query.trim()}”`,
        hint: 'Enter · Alt+Enter opens a new tab',
        run: (alt) => store.navigate(query, alt),
      });
      for (const tab of ui.browser.tabs.filter((item) => item.title.toLowerCase().includes(q) || item.url.toLowerCase().includes(q)).slice(0, 4)) {
        items.push({ id: `tab-${tab.id}`, icon: <Favicon url={tab.url} icon={tab.favicon} />, label: tab.title, hint: 'Switch to tab', run: () => store.selectTab(tab.id) });
      }
      const marks = ui.browser.bookmarks
        .flatMap((group) => group.items)
        .filter((item) => item.title.toLowerCase().includes(q) || item.url.toLowerCase().includes(q))
        .slice(0, 6);
      for (const mark of marks) {
        items.push({ id: `bm-${mark.url}`, icon: <Favicon url={mark.url} />, label: mark.title, hint: mark.url, run: (alt) => store.navigate(mark.url, alt) });
      }
    } else {
      items.push({ id: 'hint', icon: <Ic name="globe" />, label: `Search ${engine} or type a URL`, hint: 'Change the search engine in Settings › Browser', run: () => undefined });
    }
  }

  latestItems = items;

  return (
    <div className="omni-drop glass-strong" onMouseDown={(event) => event.preventDefault()}>
      {items.map((item, index) => (
        <button key={item.id} className={`pop-item ${index === 0 ? 'sel' : ''}`} onClick={() => runOmni(index)}>
          {item.icon}
          <span>
            <b>{item.label}</b>
            {item.hint ? <small>{item.hint}</small> : null}
          </span>
        </button>
      ))}
    </div>
  );
}
