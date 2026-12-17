import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Square,
  Trash2,
  Loader2,
  Package,
  Keyboard,
  ChevronRight,
} from 'lucide-react';
import { IdeFile } from '../types/ide';
import { PythonOutputEntry, PythonRuntimeStatus } from '../utils/pythonRunner';

interface PythonRunnerPanelProps {
  pythonFiles: IdeFile[];
  entryFile: string;
  onChangeEntryFile: (fileName: string) => void;
  status: PythonRuntimeStatus;
  statusMessage: string;
  entries: PythonOutputEntry[];
  stdinText: string;
  onChangeStdin: (value: string) => void;
  lastDurationMs: number | null;
  onRunPython: () => void;
  onStopPython: () => void;
  onClearOutput: () => void;
  onEvalRepl: (code: string) => void;
  onInstallPackage: (pkg: string) => void;
}

export const PythonRunnerPanel: React.FC<PythonRunnerPanelProps> = ({
  pythonFiles,
  entryFile,
  onChangeEntryFile,
  status,
  statusMessage,
  entries,
  stdinText,
  onChangeStdin,
  lastDurationMs,
  onRunPython,
  onStopPython,
  onClearOutput,
  onEvalRepl,
  onInstallPackage,
}) => {
  const outputEndRef = useRef<HTMLDivElement>(null);
  const [replInput, setReplInput] = useState('');
  const [replHistory, setReplHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [showStdin, setShowStdin] = useState(false);
  const [showPackages, setShowPackages] = useState(false);
  const [pkgInput, setPkgInput] = useState('');

  const isBusy = status === 'loading' || status === 'running';

  useEffect(() => {
    if (outputEndRef.current) {
      outputEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [entries]);

  const handleReplSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = replInput.trim();
    if (!trimmed || isBusy) return;
    setReplHistory((prev) => [...prev.slice(-49), trimmed]);
    setHistoryIndex(-1);
    onEvalRepl(trimmed);
    setReplInput('');
  };

  const handleReplKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (replHistory.length === 0) return;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const nextIdx =
        historyIndex === -1 ? replHistory.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(nextIdx);
      setReplInput(replHistory[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIndex === -1) return;
      if (historyIndex >= replHistory.length - 1) {
        setHistoryIndex(-1);
        setReplInput('');
      } else {
        const nextIdx = historyIndex + 1;
        setHistoryIndex(nextIdx);
        setReplInput(replHistory[nextIdx]);
      }
    }
  };

  const handleInstallSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const pkg = pkgInput.trim();
    if (!pkg || isBusy) return;
    onInstallPackage(pkg);
    setPkgInput('');
  };

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-white dark:bg-slate-950">
      {/* Python Execution Sub-toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
        <div className="flex items-center gap-2 min-w-0">
          {pythonFiles.length > 0 ? (
            <select
              value={entryFile}
              onChange={(e) => onChangeEntryFile(e.target.value)}
              aria-label="Python entry file"
              className="max-w-[200px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {pythonFiles.map((f) => (
                <option key={f.id} value={f.name}>
                  {f.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              No .py files yet
            </span>
          )}

          <button
            type="button"
            onClick={() => setShowStdin((prev) => !prev)}
            className={`min-h-[30px] px-2 rounded-md inline-flex items-center gap-1 text-xs font-medium transition-colors whitespace-nowrap ${
              showStdin || stdinText.trim()
                ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
            title="Provide standard input lines for input()"
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span>Stdin</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPackages((prev) => !prev)}
            className={`min-h-[30px] px-2 rounded-md inline-flex items-center gap-1 text-xs font-medium transition-colors whitespace-nowrap ${
              showPackages
                ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
            title="Install Python packages via micropip"
          >
            <Package className="w-3.5 h-3.5" />
            <span>Packages</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {lastDurationMs !== null && !isBusy && (
            <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 px-1">
              {(lastDurationMs / 1000).toFixed(2)}s
            </span>
          )}

          {isBusy ? (
            <button
              type="button"
              onClick={onStopPython}
              className="min-h-[30px] px-2.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              title="Stop Python execution"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onRunPython}
              disabled={pythonFiles.length === 0}
              className="min-h-[30px] px-2.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              title="Run Python entry file"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Run</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClearOutput}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
            title="Clear output"
            aria-label="Clear Python output"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Stdin Box */}
      {showStdin && (
        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 space-y-1">
          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Standard Input (one line per <code className="font-mono">input()</code> call)
          </label>
          <textarea
            value={stdinText}
            onChange={(e) => onChangeStdin(e.target.value)}
            rows={2}
            placeholder={'Alice\n42'}
            className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
          />
        </div>
      )}

      {/* Collapsible Package Installer (micropip) */}
      {showPackages && (
        <form
          onSubmit={handleInstallSubmit}
          className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 flex items-center gap-2"
        >
          <input
            type="text"
            value={pkgInput}
            onChange={(e) => setPkgInput(e.target.value)}
            placeholder="Install PyPI package (e.g. requests, tabulate, pydantic)"
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            disabled={isBusy || !pkgInput.trim()}
            className="min-h-[30px] px-3 rounded-md bg-slate-900 dark:bg-slate-100 disabled:opacity-50 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
          >
            Install
          </button>
        </form>
      )}

      {/* Output & Plot Stream */}
      <div className="flex-1 min-h-0 overflow-y-auto ide-scroll px-3.5 py-3 font-mono text-xs space-y-2">
        {isBusy && (
          <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 py-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{statusMessage || 'Running Python...'}</span>
          </div>
        )}

        {entries.length === 0 && !isBusy ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 font-sans">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              In-Browser Python 3.12 (WebAssembly)
            </p>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Click Run to execute your Python project locally. Supports multi-file imports,{' '}
              <span className="font-mono">numpy</span>, <span className="font-mono">matplotlib</span>{' '}
              charts, PyPI packages via micropip, and interactive REPL commands below.
            </p>
          </div>
        ) : (
          entries.map((entry) => {
            if (entry.kind === 'plot') {
              return (
                <div
                  key={entry.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white p-2 inline-block max-w-full"
                >
                  <img
                    src={entry.text}
                    alt="Matplotlib output"
                    className="max-w-full h-auto rounded"
                  />
                </div>
              );
            }

            const tone =
              entry.kind === 'stderr'
                ? 'text-red-600 dark:text-red-400'
                : entry.kind === 'info'
                  ? 'text-blue-600 dark:text-blue-400'
                  : entry.kind === 'result'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : entry.kind === 'input'
                      ? 'text-slate-500 dark:text-slate-400'
                      : 'text-slate-900 dark:text-slate-100';

            return (
              <pre
                key={entry.id}
                className={`whitespace-pre-wrap break-words leading-relaxed ${tone}`}
              >
                {entry.text}
              </pre>
            );
          })
        )}
        <div ref={outputEndRef} />
      </div>

      {/* Interactive Python REPL Input */}
      <form
        onSubmit={handleReplSubmit}
        className="flex items-center gap-2 px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 shrink-0"
      >
        <span className="inline-flex items-center font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 select-none">
          <ChevronRight className="w-3.5 h-3.5 -mr-1" />
          <ChevronRight className="w-3.5 h-3.5 -mr-1" />
          <ChevronRight className="w-3.5 h-3.5" />
        </span>
        <input
          type="text"
          value={replInput}
          onChange={(e) => setReplInput(e.target.value)}
          onKeyDown={handleReplKeyDown}
          disabled={isBusy}
          placeholder="Evaluate Python expression or run pip install <package>"
          className="flex-1 min-w-0 bg-transparent font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
        />
      </form>
    </div>
  );
};
