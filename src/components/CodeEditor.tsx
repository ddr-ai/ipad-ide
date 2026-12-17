import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Sparkles,
  Wand2,
  X,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  AlertTriangle,
  ChevronsDownUp,
  Loader2,
  Check,
} from 'lucide-react';
import { Compartment, EditorState, Prec, StateEffect, StateField, Text } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  WidgetType,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  hoverTooltip,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view';
import {
  StreamLanguage,
  bracketMatching,
  codeFolding,
  defaultHighlightStyle,
  foldAll,
  foldGutter,
  foldKeymap,
  foldService,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
  unfoldAll,
} from '@codemirror/language';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  SearchQuery,
  findNext,
  findPrevious,
  highlightSelectionMatches,
  replaceAll,
  search,
  setSearchQuery,
} from '@codemirror/search';
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import {
  lintGutter,
  linter,
  nextDiagnostic,
  type Diagnostic as CmDiagnostic,
} from '@codemirror/lint';
import { oneDark } from '@codemirror/theme-one-dark';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { rust } from '@codemirror/lang-rust';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { php } from '@codemirror/lang-php';
import { go } from '@codemirror/lang-go';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { CompletionItemKind, DiagnosticSeverity } from 'vscode-languageserver-types';
import { IdeFile, ThemeMode } from '../types/ide';
import { lspClient } from '../lsp/lspClient';
import { AiApiKeys, AiProvider, requestAiAutocomplete } from '../utils/aiClient';

interface GhostSuggestionState {
  text: string;
  pos: number;
}

const setGhostSuggestionEffect = StateEffect.define<GhostSuggestionState | null>();

class GhostTextWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }

  eq(other: GhostTextWidget): boolean {
    return other.text === this.text;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'opacity-45 italic pointer-events-none select-none whitespace-pre';
    span.textContent = this.text;
    return span;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const ghostSuggestionField = StateField.define<GhostSuggestionState | null>({
  create() {
    return null;
  },
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setGhostSuggestionEffect)) {
        return effect.value;
      }
    }
    if (tr.docChanged || tr.selection) {
      return null;
    }
    return value;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (value): DecorationSet => {
      if (!value || !value.text) return Decoration.none;
      return Decoration.set([
        Decoration.widget({
          widget: new GhostTextWidget(value.text),
          side: 1,
        }).range(value.pos),
      ]);
    }),
});

interface CodeEditorProps {
  file: IdeFile | undefined;
  openFiles: IdeFile[];
  projectFiles: IdeFile[];
  activeFileId: string;
  theme: ThemeMode;
  jumpTarget?: { fileId: string; line: number; col: number; nonce: number } | null;
  insertSnippetRequest?: { text: string; nonce: number } | null;
  aiProvider: AiProvider;
  aiApiKeys: AiApiKeys;
  aiAutocompleteEnabled: boolean;
  onOpenAiAssistant?: () => void;
  onSelectTab: (fileId: string) => void;
  onCloseTab: (fileId: string) => void;
  onChangeContent: (fileId: string, content: string) => void;
  onNavigateToFile?: (filePath: string, line: number, col: number) => void;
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

function lspPosToCmOffset(doc: Text, pos: { line: number; character: number }): number {
  const lineNumber = Math.max(1, Math.min(pos.line + 1, doc.lines));
  const line = doc.line(lineNumber);
  return Math.max(line.from, Math.min(line.from + Math.max(0, pos.character), line.to));
}

function cmOffsetToLspPos(doc: Text, offset: number): { line: number; character: number } {
  const clamped = Math.max(0, Math.min(offset, doc.length));
  const line = doc.lineAt(clamped);
  return { line: line.number - 1, character: clamped - line.from };
}

const luaFoldService = foldService.of((state, lineStart, lineEnd) => {
  const firstLine = state.doc.sliceString(lineStart, lineEnd);
  const trimmed = firstLine.replace(/--.*$/, '').trim();
  const opensKeyword =
    !(/\bend\b\s*$/.test(trimmed)) &&
    (/\b(function|then|do)\b/.test(trimmed) || /^repeat\b/.test(trimmed));
  const opensBrace = /\{\s*$/.test(trimmed) && !/\}/.test(trimmed);

  if (!opensKeyword && !opensBrace) return null;

  let depth = 1;
  const startLineNum = state.doc.lineAt(lineStart).number;
  for (let ln = startLineNum + 1; ln <= state.doc.lines; ln++) {
    const lineObj = state.doc.line(ln);
    const body = lineObj.text.replace(/--.*$/, '').trim();
    if (!body) continue;

    if (opensBrace) {
      for (const ch of body) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
      }
      if (depth <= 0) {
        return { from: lineEnd, to: lineObj.to };
      }
    } else {
      const tokens = body.match(/\b(function|then|do|repeat|until|end)\b/g) || [];
      for (const tok of tokens) {
        if (tok === 'then' && /^elseif\b/.test(body)) continue;
        if (tok === 'function' || tok === 'then' || tok === 'do' || tok === 'repeat') {
          depth++;
        } else if (tok === 'end' || tok === 'until') {
          depth--;
        }
      }
      if (depth <= 0) {
        return { from: lineEnd, to: lineObj.to };
      }
    }
  }
  return null;
});

function getLanguageExtension(file: IdeFile) {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.tsx')) return javascript({ jsx: true, typescript: true });
  if (lower.endsWith('.ts')) return javascript({ jsx: false, typescript: true });
  if (lower.endsWith('.jsx')) return javascript({ jsx: true, typescript: false });
  if (
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.cjs') ||
    file.language === 'javascript'
  ) {
    return javascript({ jsx: true, typescript: false });
  }
  if (lower.endsWith('.html') || lower.endsWith('.htm') || file.language === 'html') {
    return html();
  }
  if (lower.endsWith('.css') || lower.endsWith('.scss') || file.language === 'css') {
    return css();
  }
  if (lower.endsWith('.json') || file.language === 'json') {
    return json();
  }
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || file.language === 'markdown') {
    return markdown();
  }
  if (lower.endsWith('.rs') || file.language === 'rust') {
    return rust();
  }
  if (
    lower.endsWith('.cpp') ||
    lower.endsWith('.cc') ||
    lower.endsWith('.cxx') ||
    lower.endsWith('.c') ||
    lower.endsWith('.h') ||
    lower.endsWith('.hpp') ||
    lower.endsWith('.hh') ||
    lower.endsWith('.hxx') ||
    file.language === 'cpp'
  ) {
    return cpp();
  }
  if (
    lower.endsWith('.py') ||
    lower.endsWith('.pyw') ||
    lower.endsWith('.pyi') ||
    file.language === 'python'
  ) {
    return python();
  }
  if (lower.endsWith('.go') || file.language === 'go') {
    return go();
  }
  if (lower.endsWith('.php') || lower.endsWith('.phtml') || file.language === 'php') {
    return php();
  }
  if (lower.endsWith('.lua') || file.language === 'lua') {
    return [StreamLanguage.define(lua), luaFoldService];
  }
  return [];
}

function mapLspCompletionType(kind?: number): string {
  switch (kind) {
    case CompletionItemKind.Function:
      return 'function';
    case CompletionItemKind.Method:
      return 'method';
    case CompletionItemKind.Property:
    case CompletionItemKind.Field:
      return 'property';
    case CompletionItemKind.Variable:
      return 'variable';
    case CompletionItemKind.Constant:
      return 'constant';
    case CompletionItemKind.Class:
    case CompletionItemKind.Struct:
      return 'class';
    case CompletionItemKind.Interface:
      return 'interface';
    case CompletionItemKind.Enum:
      return 'enum';
    case CompletionItemKind.Module:
      return 'namespace';
    case CompletionItemKind.Keyword:
      return 'keyword';
    default:
      return 'text';
  }
}

function getThemeExtensions(theme: ThemeMode) {
  const baseChrome = EditorView.theme(
    {
      '&': {
        height: '100%',
        fontSize: '13px',
        fontFamily: 'var(--font-mono)',
      },
      '.cm-scroller': {
        overflow: 'auto',
        fontFamily: 'var(--font-mono)',
        lineHeight: '1.6',
      },
      '.cm-content': {
        padding: '12px 0',
      },
      '.cm-gutters': {
        borderRight: theme === 'dark' ? '1px solid #1e293b' : '1px solid #e2e8f0',
        backgroundColor: theme === 'dark' ? '#090f1d' : '#f8fafc',
        color: theme === 'dark' ? '#475569' : '#94a3b8',
      },
      '.cm-activeLineGutter': {
        backgroundColor: theme === 'dark' ? '#131d33' : '#e2e8f0',
      },
      '.cm-activeLine': {
        backgroundColor: theme === 'dark' ? 'rgba(30, 41, 59, 0.4)' : 'rgba(241, 245, 249, 0.8)',
      },
      '&.cm-focused': {
        outline: 'none',
      },
      '.cm-tooltip': {
        border: theme === 'dark' ? '1px solid #334155' : '1px solid #cbd5e1',
        backgroundColor: theme === 'dark' ? '#0f172a' : '#ffffff',
        color: theme === 'dark' ? '#e2e8f0' : '#0f172a',
        borderRadius: '8px',
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.25)',
      },
    },
    { dark: theme === 'dark' }
  );

  if (theme === 'dark') {
    return [
      oneDark,
      baseChrome,
      EditorView.theme(
        {
          '&': { backgroundColor: '#020617', color: '#e2e8f0' },
        },
        { dark: true }
      ),
    ];
  }

  return [
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    baseChrome,
    EditorView.theme(
      {
        '&': { backgroundColor: '#ffffff', color: '#0f172a' },
      },
      { dark: false }
    ),
  ];
}

function formatFallbackSnippet(content: string, language: IdeFile['language']): string {
  if (language === 'json') {
    try {
      return JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      return content;
    }
  }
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
  projectFiles,
  activeFileId,
  theme,
  jumpTarget,
  insertSnippetRequest,
  aiProvider,
  aiApiKeys,
  aiAutocompleteEnabled,
  onOpenAiAssistant,
  onSelectTab,
  onCloseTab,
  onChangeContent,
  onNavigateToFile,
}) => {
  const editorHostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const langCompartmentRef = useRef(new Compartment());
  const themeCompartmentRef = useRef(new Compartment());
  const findInputRef = useRef<HTMLInputElement>(null);

  const fileRef = useRef<IdeFile | undefined>(file);
  fileRef.current = file;
  const themeRef = useRef<ThemeMode>(theme);
  themeRef.current = theme;
  const aiProviderRef = useRef<AiProvider>(aiProvider);
  aiProviderRef.current = aiProvider;
  const aiApiKeysRef = useRef<AiApiKeys>(aiApiKeys);
  aiApiKeysRef.current = aiApiKeys;
  const aiAutocompleteEnabledRef = useRef<boolean>(aiAutocompleteEnabled);
  aiAutocompleteEnabledRef.current = aiAutocompleteEnabled;
  const onChangeContentRef = useRef(onChangeContent);
  onChangeContentRef.current = onChangeContent;
  const onNavigateRef = useRef(onNavigateToFile);
  onNavigateRef.current = onNavigateToFile;
  const applyingExternalRef = useRef(false);
  const lspDebounceRef = useRef<number | null>(null);
  const aiDebounceRef = useRef<number | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const hasFile = Boolean(file);

  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1 });
  const [diagCounts, setDiagCounts] = useState({ errors: 0, warnings: 0 });
  const [showFind, setShowFind] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [foldedAll, setFoldedAll] = useState(false);
  const [aiCompleting, setAiCompleting] = useState(false);
  const [hasGhostSuggestion, setHasGhostSuggestion] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  const triggerAiComplete = useCallback(async (explicit: boolean) => {
    const view = viewRef.current;
    const currentFile = fileRef.current;
    if (!view || !currentFile || !currentFile.loaded) return;

    const sel = view.state.selection.main;
    if (!sel.empty) return;
    const pos = sel.head;
    const docText = view.state.doc.toString();
    const prefix = docText.slice(0, pos);
    const suffix = docText.slice(pos);

    if (!explicit && prefix.trim().length < 6) return;

    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
    }
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setAiCompleting(true);
    if (explicit) setAiNotice(null);

    try {
      const activeProvider = aiProviderRef.current;
      const result = await requestAiAutocomplete(
        {
          provider: activeProvider,
          fileName: currentFile.name,
          language: currentFile.language,
          prefix,
          suffix,
          apiKey: aiApiKeysRef.current[activeProvider],
        },
        controller.signal
      );

      if (controller.signal.aborted) return;
      const latestView = viewRef.current;
      if (!latestView || fileRef.current?.id !== currentFile.id) return;
      if (latestView.state.selection.main.head !== pos) return;

      if (result.completion) {
        latestView.dispatch({
          effects: setGhostSuggestionEffect.of({ text: result.completion, pos }),
        });
        setHasGhostSuggestion(true);
      } else if (explicit) {
        setAiNotice('No completion suggested at cursor.');
        window.setTimeout(() => setAiNotice(null), 2500);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (explicit) {
        setAiNotice(err instanceof Error ? err.message : 'AI autocomplete failed');
        window.setTimeout(() => setAiNotice(null), 4000);
      }
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
      }
      setAiCompleting(false);
    }
  }, []);

  const triggerAiCompleteRef = useRef(triggerAiComplete);
  triggerAiCompleteRef.current = triggerAiComplete;

  const acceptGhostSuggestion = useCallback((): boolean => {
    const view = viewRef.current;
    if (!view) return false;
    const ghost = view.state.field(ghostSuggestionField, false);
    if (!ghost || !ghost.text) return false;
    view.dispatch({
      changes: { from: ghost.pos, to: ghost.pos, insert: ghost.text },
      selection: { anchor: ghost.pos + ghost.text.length },
      effects: setGhostSuggestionEffect.of(null),
    });
    setHasGhostSuggestion(false);
    view.focus();
    return true;
  }, []);

  const dismissGhostSuggestion = useCallback((): boolean => {
    const view = viewRef.current;
    if (!view) return false;
    const ghost = view.state.field(ghostSuggestionField, false);
    if (!ghost) return false;
    view.dispatch({ effects: setGhostSuggestionEffect.of(null) });
    setHasGhostSuggestion(false);
    return true;
  }, []);

  const matchCount = useMemo(() => {
    if (!file || !findText) return 0;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = file.content.match(new RegExp(escaped, 'gi'));
    return matches ? matches.length : 0;
  }, [file, findText]);

  // Keep server LSP virtual workspace synced with loaded project files
  const workspaceSyncSignature = useMemo(
    () =>
      projectFiles
        .filter((f) => f.loaded)
        .map((f) => `${f.name}:${f.updatedAt}`)
        .join('|'),
    [projectFiles]
  );

  useEffect(() => {
    const loadedFiles = projectFiles.filter((f) => f.loaded);
    if (loadedFiles.length === 0) return;
    void lspClient.syncWorkspace(loadedFiles).catch(() => {
      // Non-fatal if offline
    });
  }, [workspaceSyncSignature, projectFiles]);

  // Create CodeMirror EditorView once editor host mounts
  useEffect(() => {
    const host = editorHostRef.current;
    if (!host) return;

    const lspCompletionSource = async (
      context: CompletionContext
    ): Promise<CompletionResult | null> => {
      const currentFile = fileRef.current;
      if (!currentFile || !currentFile.loaded) return null;

      const word = context.matchBefore(/[\w$!-]+/);
      if (!word && !context.explicit) {
        const prevChar = context.state.sliceDoc(
          Math.max(0, context.pos - 1),
          context.pos
        );
        if (!['.', '"', "'", '/', '<', ':', '#'].includes(prevChar)) {
          return null;
        }
      }

      try {
        const pos = cmOffsetToLspPos(context.state.doc, context.pos);
        await lspClient.didChange(currentFile.name, context.state.doc.toString());
        const items = await lspClient.getCompletions(
          currentFile.name,
          pos.line,
          pos.character
        );
        if (items.length === 0) return null;

        const options: Completion[] = items.map((item) => ({
          label: item.label,
          type: mapLspCompletionType(item.kind),
          detail: item.detail,
          info:
            typeof item.documentation === 'string'
              ? item.documentation
              : item.documentation?.value,
          apply: item.insertText || item.label,
        }));

        return {
          from: word ? word.from : context.pos,
          options,
          validFor: /^[\w$!-]*$/,
        };
      } catch {
        return null;
      }
    };

    const lspHover = hoverTooltip(async (view, pos) => {
      const currentFile = fileRef.current;
      if (!currentFile || !currentFile.loaded) return null;
      try {
        const lspPos = cmOffsetToLspPos(view.state.doc, pos);
        const hover = await lspClient.getHover(
          currentFile.name,
          lspPos.line,
          lspPos.character
        );
        if (!hover) return null;

        let rawText = '';
        if (typeof hover.contents === 'string') {
          rawText = hover.contents;
        } else if ('value' in hover.contents) {
          rawText = hover.contents.value;
        } else if (Array.isArray(hover.contents)) {
          rawText = hover.contents
            .map((c) => (typeof c === 'string' ? c : c.value))
            .join('\n\n');
        }
        if (!rawText.trim()) return null;

        const from = hover.range
          ? lspPosToCmOffset(view.state.doc, hover.range.start)
          : pos;
        const to = hover.range
          ? lspPosToCmOffset(view.state.doc, hover.range.end)
          : pos;

        return {
          pos: from,
          end: to,
          above: true,
          create() {
            const dom = document.createElement('div');
            dom.className = 'p-2.5 max-w-md text-xs font-mono whitespace-pre-wrap leading-relaxed';
            dom.textContent = rawText.replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
            return { dom };
          },
        };
      } catch {
        return null;
      }
    });

    const lspLinter = linter(
      async (view): Promise<CmDiagnostic[]> => {
        const currentFile = fileRef.current;
        if (!currentFile || !currentFile.loaded) return [];
        const text = view.state.doc.toString();
        try {
          await lspClient.didOpen(currentFile.name, currentFile.language, text);
          const items = await lspClient.getDiagnostics(currentFile.name);
          // Avoid applying stale diagnostics if file switched while awaiting
          if (fileRef.current?.id !== currentFile.id) return [];

          let errors = 0;
          let warnings = 0;
          const mapped: CmDiagnostic[] = items.map((d) => {
            const severity: CmDiagnostic['severity'] =
              d.severity === DiagnosticSeverity.Error
                ? 'error'
                : d.severity === DiagnosticSeverity.Warning
                  ? 'warning'
                  : 'info';
            if (severity === 'error') errors++;
            else if (severity === 'warning') warnings++;

            const from = lspPosToCmOffset(view.state.doc, d.range.start);
            const to = Math.max(
              from,
              lspPosToCmOffset(view.state.doc, d.range.end)
            );
            return {
              from,
              to: to === from && from < view.state.doc.length ? from + 1 : to,
              severity,
              source: d.source,
              message:
                typeof d.message === 'string'
                  ? d.message
                  : d.message.value,
            };
          });
          setDiagCounts({ errors, warnings });
          return mapped;
        } catch {
          setDiagCounts({ errors: 0, warnings: 0 });
          return [];
        }
      },
      { delay: 320 }
    );

    const goToDefinitionAtPos = async (view: EditorView, pos: number) => {
      const currentFile = fileRef.current;
      if (!currentFile || !currentFile.loaded) return;
      try {
        const lspPos = cmOffsetToLspPos(view.state.doc, pos);
        const locs = await lspClient.getDefinitions(
          currentFile.name,
          lspPos.line,
          lspPos.character
        );
        if (locs.length === 0) return;
        const first = locs[0];
        const targetPath = first.uri
          .replace(/^file:\/\/\/workspace\//, '')
          .replace(/^\/+/, '');
        const targetLine = first.range.start.line + 1;
        const targetCol = first.range.start.character + 1;

        if (targetPath === currentFile.name) {
          const offset = lspPosToCmOffset(view.state.doc, first.range.start);
          view.dispatch({
            selection: { anchor: offset },
            effects: EditorView.scrollIntoView(offset, { y: 'center' }),
          });
        } else if (onNavigateRef.current) {
          onNavigateRef.current(targetPath, targetLine, targetCol);
        }
      } catch {
        // Ignore definition lookup failures
      }
    };

    const aiGhostKeymap = Prec.highest(
      keymap.of([
        {
          key: 'Tab',
          run: (view) => {
            const ghost = view.state.field(ghostSuggestionField, false);
            if (!ghost || !ghost.text) return false;
            view.dispatch({
              changes: { from: ghost.pos, to: ghost.pos, insert: ghost.text },
              selection: { anchor: ghost.pos + ghost.text.length },
              effects: setGhostSuggestionEffect.of(null),
            });
            setHasGhostSuggestion(false);
            return true;
          },
        },
        {
          key: 'Escape',
          run: (view) => {
            const ghost = view.state.field(ghostSuggestionField, false);
            if (!ghost) return false;
            view.dispatch({ effects: setGhostSuggestionEffect.of(null) });
            setHasGhostSuggestion(false);
            return true;
          },
        },
        {
          key: 'Alt-/',
          run: () => {
            void triggerAiCompleteRef.current(true);
            return true;
          },
        },
        {
          key: 'Alt-Space',
          run: () => {
            void triggerAiCompleteRef.current(true);
            return true;
          },
        },
      ])
    );

    const customKeymap = keymap.of([
      {
        key: 'Mod-f',
        run: () => {
          setShowFind(true);
          requestAnimationFrame(() => findInputRef.current?.focus());
          return true;
        },
      },
      {
        key: 'F12',
        run: (view) => {
          void goToDefinitionAtPos(view, view.state.selection.main.head);
          return true;
        },
      },
    ]);

    const initialDoc = fileRef.current?.loaded ? fileRef.current.content : '';

    const state = EditorState.create({
      doc: initialDoc,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        codeFolding(),
        foldGutter({
          openText: '▾',
          closedText: '▸',
        }),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        indentUnit.of('  '),
        bracketMatching(),
        closeBrackets(),
        autocompletion({
          override: [lspCompletionSource],
          activateOnTyping: true,
        }),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: false }),
        lintGutter(),
        lspLinter,
        lspHover,
        ghostSuggestionField,
        aiGhostKeymap,
        customKeymap,
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...completionKeymap,
          indentWithTab,
        ]),
        langCompartmentRef.current.of(
          fileRef.current ? getLanguageExtension(fileRef.current) : []
        ),
        themeCompartmentRef.current.of(getThemeExtensions(themeRef.current)),
        EditorView.domEventHandlers({
          mousedown(event, view) {
            if ((event.metaKey || event.ctrlKey) && event.button === 0) {
              const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (pos !== null) {
                void goToDefinitionAtPos(view, pos);
              }
            }
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet || update.docChanged) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            setCursorInfo({
              line: line.number,
              col: head - line.from + 1,
            });
            const ghost = update.state.field(ghostSuggestionField, false);
            setHasGhostSuggestion(Boolean(ghost && ghost.text));
          }
          if (update.docChanged && !applyingExternalRef.current) {
            const currentFile = fileRef.current;
            if (currentFile) {
              const nextText = update.state.doc.toString();
              onChangeContentRef.current(currentFile.id, nextText);
              if (lspDebounceRef.current !== null) {
                window.clearTimeout(lspDebounceRef.current);
              }
              lspDebounceRef.current = window.setTimeout(() => {
                void lspClient.didChange(currentFile.name, nextText).catch(() => {});
              }, 180);

              if (aiDebounceRef.current !== null) {
                window.clearTimeout(aiDebounceRef.current);
              }
              if (aiAutocompleteEnabledRef.current) {
                aiDebounceRef.current = window.setTimeout(() => {
                  void triggerAiCompleteRef.current(false);
                }, 950);
              }
            }
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    return () => {
      if (lspDebounceRef.current !== null) {
        window.clearTimeout(lspDebounceRef.current);
      }
      if (aiDebounceRef.current !== null) {
        window.clearTimeout(aiDebounceRef.current);
      }
      if (aiAbortRef.current) {
        aiAbortRef.current.abort();
      }
      view.destroy();
      viewRef.current = null;
    };
  }, [hasFile]);

  // Reconfigure theme compartment when light/dark toggles
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(getThemeExtensions(theme)),
    });
  }, [theme]);

  // Sync active file content & language extension when switching tabs or loading content
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !file || !file.loaded) return;

    view.dispatch({
      effects: langCompartmentRef.current.reconfigure(getLanguageExtension(file)),
    });

    const currentText = view.state.doc.toString();
    if (currentText !== file.content) {
      applyingExternalRef.current = true;
      view.dispatch({
        changes: { from: 0, to: currentText.length, insert: file.content },
        selection: { anchor: 0 },
      });
      applyingExternalRef.current = false;
      setCursorInfo({ line: 1, col: 1 });
      setFoldedAll(false);
    }

    void lspClient.didOpen(file.name, file.language, file.content).catch(() => {});
  }, [file?.id, file?.loaded, file?.name, file?.language, file?.content]);

  // Handle cross-file Go-to-Definition cursor jumps
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpTarget || !file || file.id !== jumpTarget.fileId || !file.loaded) {
      return;
    }
    const offset = lspPosToCmOffset(view.state.doc, {
      line: Math.max(0, jumpTarget.line - 1),
      character: Math.max(0, jumpTarget.col - 1),
    });
    view.dispatch({
      selection: { anchor: offset },
      effects: EditorView.scrollIntoView(offset, { y: 'center' }),
    });
    view.focus();
  }, [jumpTarget, file?.id, file?.loaded]);

  // Sync Find/Replace query state with CodeMirror search extension
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const query = new SearchQuery({
      search: findText,
      replace: replaceText,
      caseSensitive: false,
      literal: true,
    });
    view.dispatch({ effects: setSearchQuery.of(query) });
  }, [findText, replaceText, file?.id]);

  // Insert AI-generated snippet at cursor when requested from AI Assistant Panel
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !insertSnippetRequest || !file?.loaded) return;
    const sel = view.state.selection.main;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: insertSnippetRequest.text },
      selection: { anchor: sel.from + insertSnippetRequest.text.length },
      effects: setGhostSuggestionEffect.of(null),
    });
    setHasGhostSuggestion(false);
    view.focus();
  }, [insertSnippetRequest, file?.loaded]);

  const insertAtCursor = useCallback((text: string, cursorOffset?: number) => {
    const view = viewRef.current;
    if (!view) return;
    const sel = view.state.selection.main;
    const targetPos = sel.from + (cursorOffset ?? text.length);
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: text },
      selection: { anchor: targetPos },
    });
    view.focus();
  }, []);

  const handleFindNext = (direction: 1 | -1) => {
    const view = viewRef.current;
    if (!view || !findText) return;
    if (direction === 1) findNext(view);
    else findPrevious(view);
  };

  const handleReplaceAll = () => {
    const view = viewRef.current;
    if (!view || !findText) return;
    replaceAll(view);
  };

  const handleFormat = async () => {
    const view = viewRef.current;
    if (!file || !view) return;
    try {
      const edits = await lspClient.formatDocument(file.name, 2);
      if (edits.length > 0) {
        const cmChanges = edits
          .map((edit) => ({
            from: lspPosToCmOffset(view.state.doc, edit.range.start),
            to: lspPosToCmOffset(view.state.doc, edit.range.end),
            insert: edit.newText,
          }))
          .sort((a, b) => b.from - a.from);
        view.dispatch({ changes: cmChanges });
        return;
      }
    } catch {
      // Fall back to local formatting
    }
    const formatted = formatFallbackSnippet(view.state.doc.toString(), file.language);
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: formatted },
    });
  };

  const handleToggleFoldAll = () => {
    const view = viewRef.current;
    if (!view) return;
    if (foldedAll) {
      unfoldAll(view);
      setFoldedAll(false);
    } else {
      foldAll(view);
      setFoldedAll(true);
    }
  };

  const handleJumpNextDiagnostic = () => {
    const view = viewRef.current;
    if (!view) return;
    nextDiagnostic(view);
    view.focus();
  };

  if (!file) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Select or create a file to start editing.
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

        <div className="flex items-center gap-1 pl-2 shrink-0">
          {(diagCounts.errors > 0 || diagCounts.warnings > 0) && (
            <button
              type="button"
              onClick={handleJumpNextDiagnostic}
              className="min-h-[30px] px-2 rounded-md inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              title="Jump to next diagnostic"
            >
              {diagCounts.errors > 0 && (
                <span className="inline-flex items-center gap-0.5 text-red-600 dark:text-red-400">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {diagCounts.errors}
                </span>
              )}
              {diagCounts.warnings > 0 && (
                <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {diagCounts.warnings}
                </span>
              )}
            </button>
          )}
          <span className="hidden sm:inline text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 px-2">
            Ln {cursorInfo.line}, Col {cursorInfo.col}
          </span>
          <button
            type="button"
            onClick={handleToggleFoldAll}
            className="min-h-[32px] px-2 rounded-md inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            title={foldedAll ? 'Unfold all blocks' : 'Fold all blocks'}
          >
            <ChevronsDownUp className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{foldedAll ? 'Unfold' : 'Fold'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowFind((prev) => {
                const next = !prev;
                if (next) requestAnimationFrame(() => findInputRef.current?.focus());
                return next;
              });
            }}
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
            disabled={aiCompleting}
            onClick={() => void triggerAiComplete(true)}
            className="min-h-[32px] px-2.5 rounded-md inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/15 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            title={`Trigger ${aiProvider === 'mistral' ? 'Mistral' : 'Gemini'} AI autocomplete (Alt+/)`}
          >
            {aiCompleting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wand2 className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">AI Complete</span>
          </button>
          {onOpenAiAssistant && (
            <button
              type="button"
              onClick={onOpenAiAssistant}
              className="min-h-[32px] px-2.5 rounded-md inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              title="Open AI Code Assistant"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-500" />
              <span className="hidden lg:inline">AI</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleFormat()}
            className="min-h-[32px] px-2.5 rounded-md inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            title="Format document via Language Server"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Format</span>
          </button>
        </div>
      </div>

      {aiNotice && (
        <div className="px-3 py-1.5 border-b border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
          <span className="truncate">{aiNotice}</span>
          <button
            type="button"
            onClick={() => setAiNotice(null)}
            className="p-0.5 text-amber-600 dark:text-amber-400"
            aria-label="Dismiss AI notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Collapsible Find & Replace Bar */}
      {showFind && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
          <input
            ref={findInputRef}
            type="text"
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleFindNext(e.shiftKey ? -1 : 1);
              }
            }}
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

      {/* CodeMirror 6 Editor Surface */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        {!file.loaded && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/90 dark:bg-slate-950/90 text-xs text-slate-500">
            Loading {file.name}...
          </div>
        )}
        <div
          ref={editorHostRef}
          aria-label={`Code editor for ${file.name}`}
          className="h-full w-full overflow-hidden"
        />
      </div>

      {/* iPad Touch Symbol Accessory Bar */}
      <div
        className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 flex items-center gap-1.5 overflow-x-auto ide-scroll shrink-0"
        role="toolbar"
        aria-label="Quick code symbols"
      >
        {hasGhostSuggestion && (
          <>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => acceptGhostSuggestion()}
              className="min-h-[40px] px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Accept AI (Tab)</span>
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => dismissGhostSuggestion()}
              className="min-h-[40px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium whitespace-nowrap shrink-0"
            >
              Dismiss
            </button>
          </>
        )}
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
