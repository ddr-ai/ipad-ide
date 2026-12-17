import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshCw,
  Terminal,
  Trash2,
  Monitor,
  Tablet,
  Smartphone,
  ChevronDown,
  ChevronUp,
  Globe,
  Code2,
  Download,
  Sparkles,
} from 'lucide-react';
import { ConsoleEntry, IdeFile, PreviewDevice } from '../types/ide';
import { buildPreviewHtml } from '../utils/bundler';
import { PythonOutputEntry, PythonRuntimeStatus } from '../utils/pythonRunner';
import { BuildOutputSummary, TerminalEntry } from '../utils/terminalClient';
import { AiApiKeys, AiProvider, AiProviderStatus } from '../utils/aiClient';
import { PythonRunnerPanel } from './PythonRunnerPanel';
import { NodeTerminalPanel } from './NodeTerminalPanel';
import { AiAssistantPanel } from './AiAssistantPanel';

export type RunnerMode = 'web' | 'terminal' | 'python' | 'ai';

interface PreviewConsoleProps {
  projectName: string;
  workspaceSessionId: string;
  files: IdeFile[];
  runNonce: number;
  runnerMode: RunnerMode;
  onChangeRunnerMode: (mode: RunnerMode) => void;
  useProductionPreview: boolean;
  onToggleProductionPreview: (enabled: boolean) => void;
  onRun: () => void;
  consoleEntries: ConsoleEntry[];
  onClearConsole: () => void;
  // Terminal / Node.js props
  terminalEntries: TerminalEntry[];
  terminalRunning: boolean;
  buildOutput: BuildOutputSummary | null;
  onRunTerminalCommand: (command: string) => void;
  onStopTerminalCommand: () => void;
  onClearTerminal: () => void;
  // Python props
  pythonEntryFile: string;
  onChangePythonEntryFile: (fileName: string) => void;
  pythonStatus: PythonRuntimeStatus;
  pythonStatusMessage: string;
  pythonOutputEntries: PythonOutputEntry[];
  pythonStdin: string;
  onChangePythonStdin: (stdin: string) => void;
  pythonLastDurationMs: number | null;
  onRunPython: () => void;
  onStopPython: () => void;
  onClearPythonOutput: () => void;
  onEvalPythonRepl: (code: string) => void;
  onInstallPythonPackage: (pkg: string) => void;
  // AI Assistant props
  activeFile: IdeFile | undefined;
  aiProvider: AiProvider;
  onChangeAiProvider: (provider: AiProvider) => void;
  aiProviderStatus: AiProviderStatus | null;
  aiApiKeys: AiApiKeys;
  onUpdateAiApiKey: (provider: AiProvider, key: string) => void;
  aiAutocompleteEnabled: boolean;
  onToggleAiAutocomplete: (enabled: boolean) => void;
  onInsertAiCodeAtCursor: (code: string) => void;
  onReplaceActiveFileWithAiCode: (code: string) => void;
  onCreateFileWithAiCode: (fileName: string, code: string) => void;
}

export const PreviewConsole: React.FC<PreviewConsoleProps> = ({
  projectName,
  workspaceSessionId,
  files,
  runNonce,
  runnerMode,
  onChangeRunnerMode,
  useProductionPreview,
  onToggleProductionPreview,
  onRun,
  consoleEntries,
  onClearConsole,
  terminalEntries,
  terminalRunning,
  buildOutput,
  onRunTerminalCommand,
  onStopTerminalCommand,
  onClearTerminal,
  pythonEntryFile,
  onChangePythonEntryFile,
  pythonStatus,
  pythonStatusMessage,
  pythonOutputEntries,
  pythonStdin,
  onChangePythonStdin,
  pythonLastDurationMs,
  onRunPython,
  onStopPython,
  onClearPythonOutput,
  onEvalPythonRepl,
  onInstallPythonPackage,
  activeFile,
  aiProvider,
  onChangeAiProvider,
  aiProviderStatus,
  aiApiKeys,
  onUpdateAiApiKey,
  aiAutocompleteEnabled,
  onToggleAiAutocomplete,
  onInsertAiCodeAtCursor,
  onReplaceActiveFileWithAiCode,
  onCreateFileWithAiCode,
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const consoleEndRef = useRef<HTMLDivElement>(null);
  const [device, setDevice] = useState<PreviewDevice>('full');
  const [consoleOpen, setConsoleOpen] = useState(true);
  const [evalInput, setEvalInput] = useState('');

  const srcDoc = useMemo(() => buildPreviewHtml(files, runNonce), [files, runNonce]);
  const pythonFiles = useMemo(
    () => files.filter((f) => f.language === 'python' || f.name.toLowerCase().endsWith('.py')),
    [files]
  );

  const canShowDistPreview = Boolean(buildOutput?.exists && buildOutput.hasIndexHtml);
  const showingDistPreview = useProductionPreview && canShowDistPreview;
  const distPreviewUrl = `/api/workspace/${encodeURIComponent(workspaceSessionId)}/preview/index.html?v=${runNonce}`;

  useEffect(() => {
    if (consoleOpen && consoleEndRef.current) {
      consoleEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [consoleEntries, consoleOpen]);

  const handleEvalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = evalInput.trim();
    if (!code || !iframeRef.current?.contentWindow) return;
    iframeRef.current.contentWindow.postMessage(
      { source: 'ipad-ide-eval', code },
      '*'
    );
    setEvalInput('');
  };

  const frameWidthClass =
    device === 'mobile'
      ? 'w-[375px] max-w-full shadow-sm border border-slate-200 dark:border-slate-800 rounded-xl'
      : device === 'ipad'
        ? 'w-[768px] max-w-full shadow-sm border border-slate-200 dark:border-slate-800 rounded-xl'
        : 'w-full h-full';

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-slate-100 dark:bg-slate-900/60 border-l border-slate-200 dark:border-slate-800">
      {/* Top Runner / Preview Toolbar */}
      <div className="flex items-center justify-between gap-2 px-3 min-h-[40px] border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70">
        {/* Runtime Mode Switcher */}
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => onChangeRunnerMode('web')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              runnerMode === 'web'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Preview</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeRunnerMode('terminal')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              runnerMode === 'terminal'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>Terminal</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeRunnerMode('python')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              runnerMode === 'python'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Python</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeRunnerMode('ai')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              runnerMode === 'ai'
                ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI</span>
          </button>
        </div>

        {runnerMode === 'web' && (
          <div className="flex items-center gap-2 min-w-0">
            {canShowDistPreview && (
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => onToggleProductionPreview(true)}
                  className={`px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    showingDistPreview
                      ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  dist/
                </button>
                <button
                  type="button"
                  onClick={() => onToggleProductionPreview(false)}
                  className={`px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    !showingDistPreview
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Static
                </button>
              </div>
            )}

            <div className="hidden xl:flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setDevice('full')}
                className={`px-2 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                  device === 'full'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
                aria-label="Full viewport"
              >
                <Monitor className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDevice('ipad')}
                className={`px-2 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                  device === 'ipad'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
                aria-label="iPad viewport"
              >
                <Tablet className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDevice('mobile')}
                className={`px-2 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                  device === 'mobile'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
                aria-label="Mobile viewport"
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
            </div>

            {showingDistPreview && (
              <a
                href={`/api/workspace/${encodeURIComponent(workspaceSessionId)}/download-dist?name=${encodeURIComponent(projectName)}`}
                download
                className="min-h-[30px] px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                title="Download production dist.zip"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden md:inline">dist.zip</span>
              </a>
            )}

            <button
              type="button"
              onClick={onRun}
              className="min-h-[30px] px-2 rounded-md inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              title="Reload preview"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {runnerMode === 'terminal' ? (
        <NodeTerminalPanel
          projectName={projectName}
          sessionId={workspaceSessionId}
          files={files}
          entries={terminalEntries}
          running={terminalRunning}
          buildOutput={buildOutput}
          onRunCommand={onRunTerminalCommand}
          onStopCommand={onStopTerminalCommand}
          onClearTerminal={onClearTerminal}
          onPreviewProductionBuild={() => {
            onToggleProductionPreview(true);
            onChangeRunnerMode('web');
          }}
        />
      ) : runnerMode === 'python' ? (
        <PythonRunnerPanel
          pythonFiles={pythonFiles}
          entryFile={pythonEntryFile}
          onChangeEntryFile={onChangePythonEntryFile}
          status={pythonStatus}
          statusMessage={pythonStatusMessage}
          entries={pythonOutputEntries}
          stdinText={pythonStdin}
          onChangeStdin={onChangePythonStdin}
          lastDurationMs={pythonLastDurationMs}
          onRunPython={onRunPython}
          onStopPython={onStopPython}
          onClearOutput={onClearPythonOutput}
          onEvalRepl={onEvalPythonRepl}
          onInstallPackage={onInstallPythonPackage}
        />
      ) : runnerMode === 'ai' ? (
        <AiAssistantPanel
          activeFile={activeFile}
          projectFiles={files}
          provider={aiProvider}
          onChangeProvider={onChangeAiProvider}
          providerStatus={aiProviderStatus}
          aiApiKeys={aiApiKeys}
          onUpdateAiApiKey={onUpdateAiApiKey}
          autocompleteEnabled={aiAutocompleteEnabled}
          onToggleAutocomplete={onToggleAiAutocomplete}
          onInsertAtCursor={onInsertAiCodeAtCursor}
          onReplaceActiveFile={onReplaceActiveFileWithAiCode}
          onCreateFileWithContent={onCreateFileWithAiCode}
        />
      ) : (
        <>
          {/* Sandboxed Live Preview Canvas (either compiled dist/ or static HTML/CSS/JS) */}
          <div
            className="flex-1 min-h-0 flex items-center justify-center overflow-auto p-0 data-[framed=true]:p-4"
            data-framed={device !== 'full'}
          >
            {showingDistPreview ? (
              <iframe
                ref={iframeRef}
                key={`dist-${runNonce}`}
                title="Production Build Preview"
                src={distPreviewUrl}
                sandbox="allow-scripts allow-forms allow-modals"
                className={`bg-white h-full ${frameWidthClass}`}
              />
            ) : (
              <iframe
                ref={iframeRef}
                key={`static-${runNonce}`}
                title="Live Preview"
                srcDoc={srcDoc}
                sandbox="allow-scripts allow-modals"
                className={`bg-white h-full ${frameWidthClass}`}
              />
            )}
          </div>

          {/* Integrated Console Drawer (for static HTML/CSS/JS preview) */}
          {!showingDistPreview && (
            <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex flex-col shrink-0">
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70">
                <button
                  type="button"
                  onClick={() => setConsoleOpen((prev) => !prev)}
                  className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
                >
                  <Terminal className="w-3.5 h-3.5 text-slate-500" />
                  <span>Console</span>
                  <span className="font-mono tabular-nums text-slate-400">
                    {consoleEntries.length}
                  </span>
                  {consoleOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onClearConsole}
                  className="p-1.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  title="Clear console"
                  aria-label="Clear console"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {consoleOpen && (
                <>
                  <div className="h-36 overflow-y-auto ide-scroll px-3 py-2 space-y-1 font-mono text-xs">
                    {consoleEntries.length === 0 ? (
                      <div className="text-slate-400 dark:text-slate-500 py-2">
                        Console output from your preview will appear here.
                      </div>
                    ) : (
                      consoleEntries.map((entry) => {
                        const levelStyles =
                          entry.level === 'error'
                            ? 'text-red-600 dark:text-red-400'
                            : entry.level === 'warn'
                              ? 'text-amber-600 dark:text-amber-400'
                              : entry.level === 'info'
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-slate-700 dark:text-slate-300';

                        return (
                          <div
                            key={entry.id}
                            className="flex items-start gap-2.5 py-0.5 border-b border-slate-100 dark:border-slate-900 last:border-0"
                          >
                            <span className="tabular-nums text-[11px] text-slate-400 shrink-0">
                              {entry.timestamp}
                            </span>
                            <span className={`font-semibold text-[11px] w-10 shrink-0 ${levelStyles}`}>
                              {entry.level.toUpperCase()}
                            </span>
                            <pre className={`whitespace-pre-wrap break-words flex-1 ${levelStyles}`}>
                              {entry.message}
                            </pre>
                          </div>
                        );
                      })
                    )}
                    <div ref={consoleEndRef} />
                  </div>

                  <form
                    onSubmit={handleEvalSubmit}
                    className="flex items-center gap-2 px-3 py-1.5 border-t border-slate-200 dark:border-slate-800"
                  >
                    <span className="font-mono text-xs text-slate-400 select-none">&gt;</span>
                    <input
                      type="text"
                      value={evalInput}
                      onChange={(e) => setEvalInput(e.target.value)}
                      placeholder="Evaluate JavaScript in preview"
                      className="flex-1 bg-transparent font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                    />
                  </form>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
