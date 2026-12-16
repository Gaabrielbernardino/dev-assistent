import Editor, { type OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditor } from "monaco-editor";
import { useEffect, useMemo, useRef, useState } from "react";
import { ensureMonacoConfigured, languageFromPath } from "./monaco-setup";

ensureMonacoConfigured();

function readDeskTheme(): "vs-dark" | "light" {
  if (typeof document === "undefined") return "vs-dark";
  return document.documentElement.classList.contains("dark")
    ? "vs-dark"
    : "light";
}

export function CodeEditor({
  path,
  value,
  onChange,
  readOnly = false,
  active = true,
}: {
  path: string;
  value: string;
  onChange?: (next: string) => void;
  readOnly?: boolean;
  active?: boolean;
}) {
  const [theme, setTheme] = useState<"vs-dark" | "light">(() =>
    readDeskTheme(),
  );
  const language = useMemo(() => languageFromPath(path), [path]);
  const editorRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setTheme(readDeskTheme());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const ed = editorRef.current;
    if (!ed || !active) return;
    requestAnimationFrame(() => {
      ed.layout();
      ed.focus();
    });
  }, [active]);

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    editor.updateOptions({
      tabSize: 2,
      insertSpaces: true,
      detectIndentation: true,
      autoIndent: "full",
      formatOnPaste: true,
      formatOnType: true,
      bracketPairColorization: { enabled: true },
      guides: {
        indentation: true,
        bracketPairs: true,
      },
      renderWhitespace: "selection",
      smoothScrolling: true,
      cursorBlinking: "smooth",
      padding: { top: 12, bottom: 12 },
    });

    // JSON: validação nativa (erros vermelhos na gutter).
    monaco.json.jsonDefaults.setDiagnosticsOptions({
      validate: true,
      allowComments: true,
      schemas: [],
      enableSchemaRequest: false,
    });

    if (active) {
      requestAnimationFrame(() => editor.focus());
    }
  };

  return (
    <div className="desk-code-editor h-full min-h-0 w-full">
      <Editor
        path={path}
        language={language}
        theme={theme}
        value={value}
        onChange={(next) => {
          if (readOnly) return;
          onChange?.(next ?? "");
        }}
        loading={
          <p className="px-6 py-10 text-sm text-fg-muted">
            Carregando editor…
          </p>
        }
        options={{
          readOnly,
          fontSize: 12,
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
          lineHeight: 20,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          wordWrap: "on",
          wrappingIndent: "indent",
          automaticLayout: true,
          lineNumbers: "on",
          glyphMargin: true,
          folding: true,
          renderLineHighlight: "line",
          matchBrackets: "always",
          autoClosingBrackets: "languageDefined",
          autoClosingQuotes: "languageDefined",
          autoSurround: "languageDefined",
          linkedEditing: true,
          contextmenu: true,
          quickSuggestions: !readOnly,
          suggestOnTriggerCharacters: !readOnly,
          parameterHints: { enabled: !readOnly },
          hover: { enabled: "on" },
          scrollbar: {
            verticalScrollbarSize: 10,
            horizontalScrollbarSize: 10,
          },
          overviewRulerLanes: 2,
          fixedOverflowWidgets: true,
        }}
        onMount={handleMount}
      />
    </div>
  );
}
