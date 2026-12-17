import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Send,
  Loader2,
  Copy,
  Check,
  CornerDownLeft,
  FileCode2,
  FilePlus2,
  Trash2,
  Wand2,
  Wrench,
  BookOpen,
  Code2,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';
import { IdeFile } from '../types/ide';
import {
  AiApiKeys,
  AiGenerateMode,
  AiProvider,
  AiProviderStatus,
  requestAiGenerate,
} from '../utils/aiClient';

interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  provider?: AiProvider;
  model?: string;
  error?: boolean;
}

interface ParsedSegment {
  type: 'text' | 'code';
  content: string;
  language?: string;
  suggestedFileName?: string;
}

interface AiAssistantPanelProps {
  activeFile: IdeFile | undefined;
  projectFiles: IdeFile[];
  provider: AiProvider;
  onChangeProvider: (provider: AiProvider) => void;
  providerStatus: AiProviderStatus | null;
  aiApiKeys: AiApiKeys;
  onUpdateAiApiKey: (provider: AiProvider, key: string) => void;
  autocompleteEnabled: boolean;
  onToggleAutocomplete: (enabled: boolean) => void;
  onInsertAtCursor: (code: string) => void;
  onReplaceActiveFile: (code: string) => void;
  onCreateFileWithContent: (fileName: string, code: string) => void;
}

function parseAssistantSegments(text: string): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  const fenceRegex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(text)) !== null) {
    const before = text.slice(lastIndex, match.index);
    let suggestedFileName: string | undefined;

    if (before.trim()) {
      const fileHintMatch = before.match(/(?:^|\n)\s*(?:File|Path):\s*`?([^\s`]+)`?\s*$/i);
      if (fileHintMatch) {
        suggestedFileName = fileHintMatch[1].replace(/^\/+/, '');
      }
      segments.push({ type: 'text', content: before.trim() });
    }

    segments.push({
      type: 'code',
      language: match[1] || 'text',
      content: match[2].replace(/\n$/, ''),
      suggestedFileName,
    });

    lastIndex = match.index + match[0].length;
  }

  const trailing = text.slice(lastIndex).trim();
  if (trailing) {
    segments.push({ type: 'text', content: trailing });
  }

  return segments.length > 0 ? segments : [{ type: 'text', content: text }];
}

function guessExtensionForLang(lang?: string): string {
  switch ((lang || '').toLowerCase()) {
    case 'tsx':
      return 'tsx';
    case 'ts':
    case 'typescript':
      return 'ts';
    case 'jsx':
      return 'jsx';
    case 'js':
    case 'javascript':
      return 'js';
    case 'py':
    case 'python':
      return 'py';
    case 'html':
      return 'html';
    case 'css':
      return 'css';
    case 'json':
      return 'json';
    case 'rs':
    case 'rust':
      return 'rs';
    case 'go':
      return 'go';
    case 'cpp':
    case 'c++':
      return 'cpp';
    default:
      return 'txt';
  }
}

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({
  activeFile,
  projectFiles,
  provider,
  onChangeProvider,
  providerStatus,
  aiApiKeys,
  onUpdateAiApiKey,
  autocompleteEnabled,
  onToggleAutocomplete,
  onInsertAtCursor,
  onReplaceActiveFile,
  onCreateFileWithContent,
}) => {
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [promptInput, setPromptInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [appliedId, setAppliedId] = useState<string | null>(null);
  const [newFilePromptKey, setNewFilePromptKey] = useState<string | null>(null);
  const [newFileNameDraft, setNewFileNameDraft] = useState('');
  const [keysOpen, setKeysOpen] = useState(false);
  const [geminiDraft, setGeminiDraft] = useState(aiApiKeys.gemini);
  const [mistralDraft, setMistralDraft] = useState(aiApiKeys.mistral);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showMistralKey, setShowMistralKey] = useState(false);
  const [savedNotice, setSavedNotice] = useState<AiProvider | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const activeProviderReady = useMemo(() => {
    const hasLocalKey = Boolean(aiApiKeys[provider].trim());
    if (hasLocalKey) return true;
    if (!providerStatus) return true;
    return provider === 'gemini'
      ? providerStatus.gemini.configured
      : providerStatus.mistral.configured;
  }, [aiApiKeys, provider, providerStatus]);

  useEffect(() => {
    if (!activeProviderReady) {
      setKeysOpen(true);
    }
  }, [activeProviderReady]);

  const handleSaveKey = (targetProvider: AiProvider, e: React.FormEvent) => {
    e.preventDefault();
    const raw = targetProvider === 'gemini' ? geminiDraft : mistralDraft;
    onUpdateAiApiKey(targetProvider, raw.trim());
    setSavedNotice(targetProvider);
    window.setTimeout(() => {
      setSavedNotice((prev) => (prev === targetProvider ? null : prev));
    }, 2000);
  };

  const handleClearKey = (targetProvider: AiProvider) => {
    if (targetProvider === 'gemini') {
      setGeminiDraft('');
    } else {
      setMistralDraft('');
    }
    onUpdateAiApiKey(targetProvider, '');
  };

  const sendRequest = async (prompt: string, mode: AiGenerateMode = 'generate') => {
    const trimmed = prompt.trim();
    if (!trimmed || loading) return;

    const userMsg: AiChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: trimmed,
    };

    const historyPayload = messages
      .filter((m) => !m.error)
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setPromptInput('');
    setLoading(true);

    try {
      const result = await requestAiGenerate({
        provider,
        prompt: trimmed,
        mode,
        apiKey: aiApiKeys[provider],
        activeFile:
          activeFile && activeFile.loaded
            ? {
                name: activeFile.name,
                language: activeFile.language,
                content: activeFile.content,
              }
            : undefined,
        projectFiles: projectFiles.map((f) => ({
          name: f.name,
          language: f.language,
        })),
        history: historyPayload,
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: result.text,
          provider: result.provider,
          model: result.model,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'AI request failed',
          provider,
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendRequest(promptInput, 'generate');
  };

  const handleCopy = (key: string, code: string) => {
    void navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedId(key);
    window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1500);
  };

  const flashApplied = (key: string) => {
    setAppliedId(key);
    window.setTimeout(() => setAppliedId((prev) => (prev === key ? null : prev)), 1500);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-slate-950">
      {/* Provider & Autocomplete Controls */}
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <div
            className="flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800"
            role="group"
            aria-label="AI provider"
          >
            <button
              type="button"
              onClick={() => onChangeProvider('gemini')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                provider === 'gemini'
                  ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Gemini AI
            </button>
            <button
              type="button"
              onClick={() => onChangeProvider('mistral')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                provider === 'mistral'
                  ? 'bg-white dark:bg-slate-950 text-amber-700 dark:text-amber-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Mistral AI
            </button>
          </div>

          <button
            type="button"
            onClick={() => onToggleAutocomplete(!autocompleteEnabled)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
              autocompleteEnabled
                ? 'border-blue-500/40 bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Toggle inline AI code autocomplete while typing (Alt+/ to trigger manually)"
          >
            Autocomplete: {autocompleteEnabled ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            onClick={() => setKeysOpen((prev) => !prev)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              keysOpen || !activeProviderReady
                ? 'border-amber-500/50 bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Enter Gemini AI or Mistral AI API keys in IDE memory"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>API Keys</span>
          </button>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => setMessages([])}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            title="Clear conversation"
            aria-label="Clear conversation"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Collapsible In-IDE API Keys Panel (Session Memory Only) */}
      {keysOpen && (
        <div className="px-3 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 space-y-3 shrink-0">
          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            Enter your Gemini AI and/or Mistral AI API keys below. Keys are kept only in browser
            memory for this tab session, cleared on reload, and sent via the IDE backend proxy.
          </p>

          {/* Gemini AI Key Row */}
          <form
            onSubmit={(e) => handleSaveKey('gemini', e)}
            className="space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="ide-gemini-key"
                className="font-medium text-slate-700 dark:text-slate-200"
              >
                Gemini AI Key
              </label>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {aiApiKeys.gemini
                  ? 'Saved in session memory'
                  : providerStatus?.gemini.configured
                    ? 'Server default ready'
                    : 'Not set'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <input
                  id="ide-gemini-key"
                  type={showGeminiKey ? 'text' : 'password'}
                  value={geminiDraft}
                  onChange={(e) => setGeminiDraft(e.target.value)}
                  placeholder="AIza..."
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full pl-2.5 pr-8 py-1.5 font-mono text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowGeminiKey((v) => !v)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label={showGeminiKey ? 'Hide Gemini key' : 'Show Gemini key'}
                >
                  {showGeminiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={!geminiDraft.trim()}
                className="min-h-[32px] px-3 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              >
                {savedNotice === 'gemini' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Saved</span>
                  </>
                ) : (
                  <span>Save</span>
                )}
              </button>
              {aiApiKeys.gemini && (
                <button
                  type="button"
                  onClick={() => handleClearKey('gemini')}
                  className="min-h-[32px] px-2.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Clear
                </button>
              )}
            </div>
          </form>

          {/* Mistral AI Key Row */}
          <form
            onSubmit={(e) => handleSaveKey('mistral', e)}
            className="space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="ide-mistral-key"
                className="font-medium text-slate-700 dark:text-slate-200"
              >
                Mistral AI Key
              </label>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {aiApiKeys.mistral
                  ? 'Saved in session memory'
                  : providerStatus?.mistral.configured
                    ? 'Server default ready'
                    : 'Not set'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <input
                  id="ide-mistral-key"
                  type={showMistralKey ? 'text' : 'password'}
                  value={mistralDraft}
                  onChange={(e) => setMistralDraft(e.target.value)}
                  placeholder="Enter Mistral API key..."
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full pl-2.5 pr-8 py-1.5 font-mono text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowMistralKey((v) => !v)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label={showMistralKey ? 'Hide Mistral key' : 'Show Mistral key'}
                >
                  {showMistralKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={!mistralDraft.trim()}
                className="min-h-[32px] px-3 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              >
                {savedNotice === 'mistral' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Saved</span>
                  </>
                ) : (
                  <span>Save</span>
                )}
              </button>
              {aiApiKeys.mistral && (
                <button
                  type="button"
                  onClick={() => handleClearKey('mistral')}
                  className="min-h-[32px] px-2.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Clear
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Quick Actions for Active File */}
      {activeFile && (
        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto ide-scroll shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() =>
              void sendRequest(
                `Refactor ${activeFile.name} to be cleaner, more idiomatic, and well-typed.`,
                'refactor'
              )
            }
            className="min-h-[30px] px-2.5 rounded-md border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Wand2 className="w-3.5 h-3.5 text-blue-500" />
            <span>Refactor {activeFile.name.split('/').pop()}</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() =>
              void sendRequest(
                `Find and fix any bugs, edge cases, or syntax issues in ${activeFile.name}.`,
                'fix'
              )
            }
            className="min-h-[30px] px-2.5 rounded-md border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Wrench className="w-3.5 h-3.5 text-amber-500" />
            <span>Fix Bugs</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() =>
              void sendRequest(`Explain how ${activeFile.name} works step by step.`, 'explain')
            }
            className="min-h-[30px] px-2.5 rounded-md border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-500" />
            <span>Explain</span>
          </button>
        </div>
      )}

      {/* Conversation & Generated Code Feed */}
      <div className="flex-1 min-h-0 overflow-y-auto ide-scroll p-3 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 max-w-sm mx-auto space-y-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-500/15 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                AI Code Assistant
              </h3>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Generate components, functions, tests, or full files with{' '}
                {provider === 'gemini' ? 'Gemini AI' : 'Mistral AI'}. Use{' '}
                <span className="font-mono text-slate-700 dark:text-slate-200">Alt+/</span> or the
                editor <strong>AI Complete</strong> button for inline ghost-text autocomplete.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5 pt-1">
              {[
                'Create a responsive navbar component',
                'Add form validation with error messages',
                'Write unit tests for the active file',
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => void sendRequest(suggestion, 'generate')}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[88%] rounded-xl bg-blue-600 text-white px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap">
                    {msg.text}
                  </div>
                </div>
              );
            }

            if (msg.error) {
              return (
                <div
                  key={msg.id}
                  className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
                >
                  {msg.text}
                </div>
              );
            }

            const segments = parseAssistantSegments(msg.text);

            return (
              <div
                key={msg.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="w-3 h-3 text-blue-500" />
                    {msg.provider === 'mistral' ? 'Mistral AI' : 'Gemini AI'}
                  </span>
                  {msg.model && <span className="font-mono text-[10px]">{msg.model}</span>}
                </div>

                {segments.map((seg, idx) => {
                  const segKey = `${msg.id}-${idx}`;
                  if (seg.type === 'text') {
                    return (
                      <p
                        key={segKey}
                        className="text-xs leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-wrap"
                      >
                        {seg.content}
                      </p>
                    );
                  }

                  const isCreatingFile = newFilePromptKey === segKey;
                  const defaultNewName =
                    seg.suggestedFileName ||
                    `generated.${guessExtensionForLang(seg.language)}`;

                  return (
                    <div
                      key={segKey}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 overflow-hidden"
                    >
                      <div className="px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          <Code2 className="w-3 h-3" />
                          {seg.suggestedFileName || seg.language || 'code'}
                        </span>
                        <div className="flex items-center gap-1">
                          {activeFile && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onInsertAtCursor(seg.content);
                                  flashApplied(`${segKey}-ins`);
                                }}
                                className="px-2 py-1 rounded text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                                title="Insert at cursor in active file"
                              >
                                {appliedId === `${segKey}-ins` ? (
                                  <Check className="w-3 h-3 text-emerald-500" />
                                ) : (
                                  <CornerDownLeft className="w-3 h-3" />
                                )}
                                <span>Insert</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onReplaceActiveFile(seg.content);
                                  flashApplied(`${segKey}-rep`);
                                }}
                                className="px-2 py-1 rounded text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/15 inline-flex items-center gap-1 whitespace-nowrap"
                                title={`Replace contents of ${activeFile.name}`}
                              >
                                {appliedId === `${segKey}-rep` ? (
                                  <Check className="w-3 h-3 text-emerald-500" />
                                ) : (
                                  <FileCode2 className="w-3 h-3" />
                                )}
                                <span>Replace</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setNewFilePromptKey(isCreatingFile ? null : segKey);
                              setNewFileNameDraft(defaultNewName);
                            }}
                            className="px-2 py-1 rounded text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                            title="Create a new project file with this code"
                          >
                            <FilePlus2 className="w-3 h-3" />
                            <span>New File</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(segKey, seg.content)}
                            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            aria-label="Copy code"
                            title="Copy code"
                          >
                            {copiedId === segKey ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {isCreatingFile && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const cleaned = newFileNameDraft.trim().replace(/^\/+/, '');
                            if (!cleaned) return;
                            onCreateFileWithContent(cleaned, seg.content);
                            setNewFilePromptKey(null);
                          }}
                          className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex items-center gap-2"
                        >
                          <input
                            type="text"
                            value={newFileNameDraft}
                            onChange={(e) => setNewFileNameDraft(e.target.value)}
                            placeholder="path/to/file.tsx"
                            autoFocus
                            className="flex-1 min-w-0 px-2 py-1 font-mono text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <button
                            type="submit"
                            className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
                          >
                            Create
                          </button>
                        </form>
                      )}

                      <pre className="p-3 overflow-x-auto ide-scroll font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                        <code>{seg.content}</code>
                      </pre>
                    </div>
                  );
                })}
              </div>
            );
          })
        )}

        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
            <span>
              Generating with {provider === 'gemini' ? 'Gemini AI' : 'Mistral AI'}...
            </span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Prompt Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 flex items-end gap-2 shrink-0"
      >
        <textarea
          value={promptInput}
          onChange={(e) => setPromptInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendRequest(promptInput, 'generate');
            }
          }}
          rows={2}
          placeholder={
            activeFile
              ? `Ask ${provider === 'gemini' ? 'Gemini' : 'Mistral'} to generate or update code for ${activeFile.name}...`
              : `Ask ${provider === 'gemini' ? 'Gemini' : 'Mistral'} to generate code...`
          }
          className="flex-1 resize-none px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          type="submit"
          disabled={loading || !promptInput.trim()}
          className="min-h-[40px] px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Send className="w-3.5 h-3.5" />
          )}
          <span>Generate</span>
        </button>
      </form>
    </div>
  );
};
