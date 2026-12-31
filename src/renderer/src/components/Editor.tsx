// The IDE editor: Monaco (the editor inside VS Code), one model per open file, Ctrl+S saves to disk.
import { useEffect, useRef } from 'react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import CssWorker from 'monaco-editor/language/css/css.worker?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === 'json') {
      return new JsonWorker();
    }
    if (label === 'css' || label === 'scss' || label === 'less') {
      return new CssWorker();
    }
    if (label === 'html' || label === 'handlebars' || label === 'razor') {
      return new HtmlWorker();
    }
    if (label === 'typescript' || label === 'javascript') {
      return new TsWorker();
    }
    return new EditorWorker();
  },
};

// A file is checked by itself, without the project around it, and then everything it imports counts as missing. So only
// what is wrong within the file gets underlined.
for (const language of [monaco.typescript.typescriptDefaults, monaco.typescript.javascriptDefaults]) {
  language.setDiagnosticsOptions({ noSemanticValidation: true });
}

const models = new Map<string, monaco.editor.ITextModel>();
const viewStates = new Map<string, monaco.editor.ICodeEditorViewState | null>();
const savedVersions = new Map<string, number>();
const loadedText = new Map<string, string>();

function defineTheme(accent: string): void {
  const hex = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#7ce3c3';
  monaco.editor.defineTheme('rout', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: hex.slice(1) },
      { token: 'comment', foreground: '7f8c88', fontStyle: 'italic' },
      { token: 'string', foreground: 'f3c98b' },
    ],
    colors: {
      'editor.background': '#00000000',
      'editorGutter.background': '#00000000',
      'editor.lineHighlightBackground': '#ffffff0a',
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': '#ffffff38',
      'editorLineNumber.activeForeground': '#ffffffb0',
      'editorCursor.foreground': hex,
      'editor.selectionBackground': `${hex}40`,
      'minimap.background': '#00000018',
      // Left out, it's drawn black beside the minimap.
      'editorOverviewRuler.background': '#00000000',
      'editorOverviewRuler.border': '#00000000',
      'scrollbarSlider.background': '#ffffff1c',
      'scrollbarSlider.hoverBackground': '#ffffff30',
      'editorWidget.background': '#0c1614f0',
      'editorSuggestWidget.background': '#0c1614f5',
      'editorHoverWidget.background': '#0c1614f5',
      'input.background': '#00000040',
      focusBorder: `${hex}80`,
    },
  });
}

/** Free the models of files that are no longer open. */
export function disposeClosedModels(openKeys: Set<string>): void {
  for (const [key, model] of models) {
    if (!openKeys.has(key)) {
      model.dispose();
      models.delete(key);
      viewStates.delete(key);
      savedVersions.delete(key);
      loadedText.delete(key);
    }
  }
}

interface EditorProps {
  fileKey: string;
  fullPath: string;
  text: string;
  version: number;
  readOnly: boolean;
  dirty: boolean;
  accent: string;
  onDirty: (key: string, dirty: boolean) => void;
  onSave: (key: string, text: string) => Promise<boolean>;
}

export default function CodeEditor({ fileKey, fullPath, text, version, readOnly, dirty, accent, onDirty, onSave }: EditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const keyRef = useRef(fileKey);
  const saveRef = useRef(onSave);
  const dirtyRef = useRef(onDirty);
  saveRef.current = onSave;
  dirtyRef.current = onDirty;

  useEffect(() => {
    defineTheme(accent);
    const editor = monaco.editor.create(hostRef.current as HTMLDivElement, {
      automaticLayout: true,
      theme: 'rout',
      fontFamily: '"Cascadia Code", "Cascadia Mono", Consolas, monospace',
      fontSize: 13,
      lineHeight: 21,
      minimap: { enabled: true, scale: 1, renderCharacters: false },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      cursorBlinking: 'smooth',
      padding: { top: 10, bottom: 10 },
      renderLineHighlight: 'all',
      bracketPairColorization: { enabled: true },
      stickyScroll: { enabled: true },
      tabSize: 2,
      model: null,
    });
    editorRef.current = editor;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const model = editor.getModel();
      if (!model) {
        return;
      }
      const key = keyRef.current;
      const versionAtSave = model.getAlternativeVersionId();
      void saveRef.current(key, model.getValue()).then((ok) => {
        if (ok) {
          savedVersions.set(key, versionAtSave);
          dirtyRef.current(key, model.getAlternativeVersionId() !== versionAtSave);
        }
      });
    });
    const subscription = editor.onDidChangeModelContent(() => {
      const model = editor.getModel();
      if (model) {
        const key = keyRef.current;
        dirtyRef.current(key, model.getAlternativeVersionId() !== savedVersions.get(key));
      }
    });
    return () => {
      viewStates.set(keyRef.current, editor.saveViewState());
      subscription.dispose();
      editor.setModel(null);
      editor.dispose();
      editorRef.current = null;
    };
  }, []);

  useEffect(() => {
    defineTheme(accent);
    monaco.editor.setTheme('rout');
  }, [accent]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    if (keyRef.current !== fileKey && editor.getModel()) {
      viewStates.set(keyRef.current, editor.saveViewState());
    }
    keyRef.current = fileKey;
    let model = models.get(fileKey);
    if (!model || model.isDisposed()) {
      const uri = monaco.Uri.file(fullPath);
      model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(text, undefined, uri);
      models.set(fileKey, model);
      savedVersions.set(fileKey, model.getAlternativeVersionId());
      loadedText.set(fileKey, text);
    }
    editor.setModel(model);
    const state = viewStates.get(fileKey);
    if (state) {
      editor.restoreViewState(state);
    }
    editor.updateOptions({ readOnly });
    editor.focus();
  }, [fileKey]);

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly });
  }, [readOnly]);

  // The file changed on disk (an agent edited it, or it was saved): update the editor unless you have unsaved edits.
  useEffect(() => {
    const model = models.get(fileKey);
    if (!model || model.isDisposed() || loadedText.get(fileKey) === text) {
      return;
    }
    loadedText.set(fileKey, text);
    if (model.getValue() === text) {
      savedVersions.set(fileKey, model.getAlternativeVersionId());
      dirtyRef.current(fileKey, false);
      return;
    }
    if (dirty) {
      return;
    }
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text }], () => null);
    savedVersions.set(fileKey, model.getAlternativeVersionId());
    dirtyRef.current(fileKey, false);
  }, [version, text]);

  return <div className="monaco-host" ref={hostRef} />;
}
