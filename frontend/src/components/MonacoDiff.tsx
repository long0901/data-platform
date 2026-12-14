"use client";

import { DiffEditor, loader } from "@monaco-editor/react";
import { RefreshCw } from "lucide-react";
import { useTheme } from "@/lib/context/ThemeContext";

// Point Monaco loader to self-hosted assets under /monaco/vs for isolated runtime environment
loader.config({ paths: { vs: "/monaco/vs" } });

export interface MonacoDiffProps {
  original: string;
  modified: string;
  onChange?: (v: string) => void;
  language?: string;
  height?: number | string;
}

export default function MonacoDiff({
  original,
  modified,
  onChange,
  language = "yaml",
  height = "100%",
}: MonacoDiffProps) {
  const { theme } = useTheme();
  return (
    <DiffEditor
      height={height}
      language={language}
      theme={theme === "dark" ? "vs-dark" : "vs"}
      original={original}
      modified={modified}
      loading={
        <div className="flex h-full w-full items-center justify-center gap-2 bg-bg text-xs text-text-secondary">
          <RefreshCw size={15} className="animate-spin text-primary" />
          <span>Loading diff comparison...</span>
        </div>
      }
      options={{
        readOnly: !onChange,
        originalEditable: false,
        minimap: { enabled: false },
        fontSize: 13,
        wordWrap: "off",
        diffWordWrap: "off",
        scrollBeyondLastLine: false,
        automaticLayout: true,
        renderSideBySide: true,
        useInlineViewWhenSpaceIsLimited: true,
        renderOverviewRuler: false,
        overviewRulerBorder: false,
        scrollbar: {
          verticalScrollbarSize: 8,
          horizontalScrollbarSize: 8,
        },
      }}
      onMount={(editor) => {
        if (onChange) {
          const modifiedEditor = editor.getModifiedEditor();
          modifiedEditor.onDidChangeModelContent(() => {
            onChange(modifiedEditor.getValue());
          });
        }
      }}
    />
  );
}
