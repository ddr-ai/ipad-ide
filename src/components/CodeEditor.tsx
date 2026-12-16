import React, { useMemo, useRef, useState } from 'react';
import { Search, Sparkles, X, ChevronDown, ChevronUp } from 'lucide-react';
import { IdeFile } from '../types/ide';

interface CodeEditorProps {
  file: IdeFile | undefined;
  openFiles: IdeFile[];
  activeFileId: string;
  onSelectTab: (fileId: string) => void;
  onCloseTab: (fileId: string) => void;
  onChangeContent: (fileId: string, content: string) => void;
}

const TOUCH_KEYS: { label: string; insert: string; cursorOffset?: number }[] = [
  { label: 'Tab', insert: '  ' },
  { label: '{', insert: '{}', cursorOffset: 1 },
  { label: '}', insert: '}' },
  { label: '(', insert: '()', cursorOffset: 1 },
  { label: ')', insert: ')' },
  { label: '[', insert: '[]', cursorOffset: 1 },
  { label: ']', insert: ']' },
  { label: '<', insert: '<' },
  { label: '>', insert: '>' },
  { label: '=', insert: ' = ' },
  { label: '=>', insert: ' => ' },
  { label: ';', insert: ';' },
  { label: '"', insert: '""', cursorOffset: 1 },
  { label: "'", insert: "''", cursorOffset: 1 },
  { label: '`', insert: '``', cursorOffset: 1 },
  { label: '/', insert: '/' },
  { label: '//', insert: '// ' },
];

const AUTO_PAIRS: Record<string, string> = {
  '{': '}',
  '(': ')',
  '[': ']',
  '"': '"',
  "'": "'",
  '`': '`',
};

function formatCodeSnippet(content: string, language: IdeFile['language']): string {
  if (language === 'json') {
    try {
      return JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      return content;
    }
  }

  // Lightweight indentation normalizer for JS/CSS/HTML
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let indent = 0;
  const formatted: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      formatted.push('');
      continue;
    }
    if (/^[}\])]/.test(trimmed) || /^<\//.test(trimmed)) {
      indent = Math.max(0, indent - 1);
    }
    formatted.push('  '.repeat(indent) + trimmed);
    if (
      /[{[(]$/.test(trimmed) ||
      (/^<([a-zA-Z0-9-]+)[^>]*>$/.test(trimmed) &&
        !/\/>$/.test(trimmed) &&
        !/^<(meta|link|br|hr|img|input|!DOCTYPE)/i.test(trimmed) &&
        !trimmed.includes('</'))
    ) {
      indent += 1;
    }
  }
  return formatted.join('\n');
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  file,
  openFiles,
  activeFileId,
  onSelectTab,
  onCloseTab,
  onChangeContent,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1 });
  const [showFind, setShowFind] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');

  const lineCount = useMemo(() => {
    if (!file) return 1;
    return Math.max(1, file.content.split('\n').length);
  }, [file]);

  const matchCount = useMemo(() => {
    if (!file || !findText) return 0;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = file.content.match(new RegExp(escaped, 'gi'));
    return matches ? matches.length : 0;
  }, [file, findText]);

  const syncScroll = () => {
    if (textareaRef.current && gutterRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const updateCursorPosition = () => {
    const el = textareaRef.current;
    if (!el) return;
    const pos = el.selectionStart || 0;
    const before = el.value.slice(0, pos);
    const lines = before.split('\n');
    setCursorInfo({
      line: lines.length,
      col: lines[lines.length - 1].length + 1,
    });
  };

  const insertAtCursor = (text: string, cursorOffset?: number) => {
    if (!file) return;
    const el = textareaRef.current;
    if (!el) return;

    const start = el.selectionStart;
    const end = el.selectionEnd;
    const nextContent = file.content.slice(0, start) + text + file.content.slice(end);
    onChangeContent(file.id, nextContent);

    const targetPos = start + (cursorOffset ?? text.length);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(targetPos, targetPos);
      updateCursorPosition();
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!file) return;
    const el = e.currentTarget;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setShowFind(true);
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      insertAtCursor('  ');
      return;
    }

    if (e.key === 'Enter') {
      const start = el.selectionStart;
      const lineStart = file.content.lastIndexOf('\n', start - 1) + 1;
      const currentLine = file.content.slice(lineStart, start);
      const leadingSpaces = currentLine.match(/^\s*/)?.[0] ?? '';
      const extraIndent = /[{[(]$/.test(currentLine.trim()) ? '  ' : '';
      e.preventDefault();
      insertAtCursor('\n' + leadingSpaces + extraIndent);
      return;
    }

    if (AUTO_PAIRS[e.key] && el.selectionStart === el.selectionEnd) {
      e.preventDefault();
      insertAtCursor(e.key + AUTO_PAIRS[e.key], 1);
    }
  };

  const handleFindNext = (direction: 1 | -1) => {
    if (!file || !findText || !textareaRef.current) return;
    const el = textareaRef.current;
    const hay = file.content.toLowerCase();
    const needle = findText.toLowerCase();
    const from = direction === 1 ? el.selectionEnd : Math.max(0, el.selectionStart - 1);

    let idx =
      direction === 1
        ? hay.indexOf(needle, from)
        : hay.lastIndexOf(needle, from);

    if (idx === -1) {
      idx = direction === 1 ? hay.indexOf(needle, 0) : hay.lastIndexOf(needle);
    }

    if (idx !== -1) {
      el.focus();
      el.setSelectionRange(idx, idx + findText.length);
    }
  };

  const handleReplaceAll = () => {
    if (!file || !findText) return;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const updated = file.content.replace(new RegExp(escaped, 'g'), replaceText);
    onChangeContent(file.id, updated);
  };

  const handleFormat = () => {
    if (!file) return;
    onChangeContent(file.id, formatCodeSnippet(file.content, file.language));
  };

  if (!file) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Select or create a file to start editing.
      </div>
    );
  }

  if (!file.loaded) {
    return (
      <div className="flex-1 flex items-center justify-center bg-white dark:bg-slate-950 text-xs text-slate-500">
        Loading {file.name}...
      </div>
    );
  }

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-white dark:bg-slate-950">
      {/* File Tabs + Editor Utility Controls */}
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-2">
        <div className="flex items-center overflow-x-auto ide-scroll min-w-0">
          {openFiles.map((tab) => {
            const active = tab.id === activeFileId;
            return (
              <div
                key={tab.id}
                className={`group flex items-center gap-2 px-3 min-h-[40px] border-r border-slate-200 dark:border-slate-800 text-xs transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-medium'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className="py-2 whitespace-nowrap shrink-0"
                >
                  {tab.name}
                </button>
                {openFiles.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onCloseTab(tab.id)}
                    className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label={`Close ${tab.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 pl-2 shrink-0">
          <span className="hidden sm:inline text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 px-2">
            Ln {cursorInfo.line}, Col {cursorInfo.col}
          </span>
          <button
            type="button"
            onClick={() => setShowFind((prev) => !prev)}
            className={`min-h-[32px] px-2.5 rounded-md inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showFind
                ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
            title="Find & Replace"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Find</span>
          </button>
          <button
            type="button"
            onClick={handleFormat}
            className="min-h-[32px] px-2.5 rounded-md inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            title="Format indentation"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Format</span>
          </button>
        </div>
      </div>

      {/* Collapsible Find & Replace Bar */}
      {showFind && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
          <input
            type="text"
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            placeholder="Find"
            className="w-40 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <input
            type="text"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Replace"
            className="w-40 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {matchCount} matches
          </span>
          <button
            type="button"
            onClick={() => handleFindNext(-1)}
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
            aria-label="Previous match"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleFindNext(1)}
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
            aria-label="Next match"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleReplaceAll}
            className="px-2.5 py-1.5 rounded-md text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap"
          >
            Replace All
          </button>
          <button
            type="button"
            onClick={() => setShowFind(false)}
            className="ml-auto p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label="Close find bar"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Line-Numbered Editor Surface */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-12 shrink-0 py-4 pr-3 text-right select-none overflow-hidden bg-slate-50/70 dark:bg-slate-900/40 border-r border-slate-200 dark:border-slate-800 font-mono text-[13px] leading-6 tabular-nums text-slate-400 dark:text-slate-600"
        >
          {Array.from({ length: lineCount }, (_, index) => (
            <div key={index + 1}>{index + 1}</div>
          ))}
        </div>
        <textarea
          ref={textareaRef}
          value={file.content}
          onChange={(e) => {
            onChangeContent(file.id, e.target.value);
            updateCursorPosition();
          }}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          onClick={updateCursorPosition}
          onKeyUp={updateCursorPosition}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          aria-label={`Code editor for ${file.name}`}
          className="code-editor flex-1 min-w-0 h-full resize-none border-0 p-4 bg-transparent text-slate-900 dark:text-slate-100 font-mono text-[13px] leading-6 focus:outline-none ide-scroll whitespace-pre overflow-auto"
        />
      </div>

      {/* iPad Touch Symbol Accessory Bar */}
      <div
        className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 flex items-center gap-1.5 overflow-x-auto ide-scroll shrink-0"
        role="toolbar"
        aria-label="Quick code symbols"
      >
        {TOUCH_KEYS.map((keyItem) => (
          <button
            key={keyItem.label}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertAtCursor(keyItem.insert, keyItem.cursorOffset)}
            className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-95 transition-transform whitespace-nowrap shrink-0"
          >
            {keyItem.label}
          </button>
        ))}
      </div>
    </div>
  );
};
