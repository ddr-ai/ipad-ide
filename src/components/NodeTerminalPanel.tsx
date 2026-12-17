import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  Trash2,
  Loader2,
  Download,
  Eye,
  FolderArchive,
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
} from 'lucide-react';
import { IdeFile } from '../types/ide';
import { BuildOutputSummary, TerminalEntry } from '../utils/terminalClient';

interface NodeTerminalPanelProps {
  projectName: string;
  sessionId: string;
  files: IdeFile[];
  entries: TerminalEntry[];
  running: boolean;
  buildOutput: BuildOutputSummary | null;
  onRunCommand: (command: string) => void;
  onStopCommand: () => void;
  onClearTerminal: () => void;
  onPreviewProductionBuild: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const NodeTerminalPanel: React.FC<NodeTerminalPanelProps> = ({
  projectName,
  sessionId,
  files,
  entries,
  running,
  buildOutput,
  onRunCommand,
  onStopCommand,
  onClearTerminal,
  onPreviewProductionBuild,
}) => {
  const endRef = useRef<HTMLDivElement>(null);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [distExpanded, setDistExpanded] = useState(true);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [entries]);

  const quickCommands = useMemo(() => {
    const pkgFile = files.find((f) => f.name === 'package.json' && f.loaded);
    const cmds: Array<{ label: string; command: string }> = [];

    if (pkgFile) {
      cmds.push({ label: 'npm install', command: 'npm install' });
      try {
        const parsed = JSON.parse(pkgFile.content) as { scripts?: Record<string, string> };
        if (parsed.scripts?.['build']) {
          cmds.push({ label: 'npm run build', command: 'npm run build' });
          cmds.push({ label: 'Install & Build', command: 'npm install && npm run build' });
        }
        if (parsed.scripts?.['start']) {
          cmds.push({ label: 'npm start', command: 'npm start' });
        }
      } catch {
        // Ignore malformed package.json
      }
    }

    const entryJs =
      files.find((f) => f.name === 'index.js' || f.name === 'index.mjs' || f.name === 'server.js') ??
      files.find((f) => f.name.endsWith('.js') || f.name.endsWith('.mjs'));
    if (entryJs) {
      cmds.push({ label: `node ${entryJs.name}`, command: `node ${entryJs.name}` });
    }

    cmds.push({ label: 'ls', command: 'ls' });
    return cmds.slice(0, 5);
  }, [files]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = input.trim();
    if (!cmd || running) return;
    if (cmd === 'clear') {
      onClearTerminal();
      setInput('');
      return;
    }
    setHistory((prev) => [...prev.slice(-49), cmd]);
    setHistoryIdx(-1);
    onRunCommand(cmd);
    setInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (history.length === 0) return;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const nextIdx = historyIdx === -1 ? history.length - 1 : Math.max(0, historyIdx - 1);
      setHistoryIdx(nextIdx);
      setInput(history[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx === -1) return;
      if (historyIdx >= history.length - 1) {
        setHistoryIdx(-1);
        setInput('');
      } else {
        const nextIdx = historyIdx + 1;
        setHistoryIdx(nextIdx);
        setInput(history[nextIdx]);
      }
    }
  };

  const downloadHref = `/api/workspace/${encodeURIComponent(sessionId)}/download-dist?name=${encodeURIComponent(projectName)}`;

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-white dark:bg-slate-950">
      {/* Quick Command Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
        <div className="flex items-center gap-1.5 overflow-x-auto ide-scroll min-w-0">
          {quickCommands.map((qc) => (
            <button
              key={qc.label}
              type="button"
              disabled={running}
              onClick={() => onRunCommand(qc.command)}
              className="min-h-[30px] px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-mono text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-2.5 h-2.5 text-blue-600 dark:text-blue-400 fill-current" />
              <span>{qc.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {running && (
            <button
              type="button"
              onClick={onStopCommand}
              className="min-h-[30px] px-2.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Stop</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClearTerminal}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
            title="Clear terminal"
            aria-label="Clear terminal"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Terminal Output Stream */}
      <div className="flex-1 min-h-0 overflow-y-auto ide-scroll px-3.5 py-3 font-mono text-xs bg-slate-950 text-slate-100 space-y-1">
        {entries.length === 0 && !running ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 font-sans">
            <p className="text-sm font-medium text-slate-200">
              Node.js &amp; Vite Build Terminal
            </p>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-400">
              Run <span className="font-mono text-slate-200">npm install</span>,{' '}
              <span className="font-mono text-slate-200">npm run build</span>, or{' '}
              <span className="font-mono text-slate-200">node index.js</span> in your project
              workspace. Built production bundles in{' '}
              <span className="font-mono text-slate-200">dist/</span> can be previewed live or
              downloaded as a ready-to-deploy zip.
            </p>
          </div>
        ) : (
          entries.map((entry) => {
            const cls =
              entry.kind === 'cmd'
                ? 'text-blue-400 font-semibold pt-1.5'
                : entry.kind === 'stderr'
                  ? 'text-rose-400'
                  : entry.kind === 'info'
                    ? 'text-emerald-400'
                    : 'text-slate-200';
            return (
              <pre key={entry.id} className={`whitespace-pre-wrap break-words leading-relaxed ${cls}`}>
                {entry.text}
              </pre>
            );
          })
        )}

        {running && (
          <div className="flex items-center gap-2 text-blue-400 pt-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>Running command...</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Production Build (dist/) Ready-to-Deploy Drawer */}
      {buildOutput?.exists && (
        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              onClick={() => setDistExpanded((prev) => !prev)}
              className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-100"
            >
              <FolderArchive className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                Production <code className="font-mono">{buildOutput.outputDir}/</code> ready
              </span>
              <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {buildOutput.totalFiles} files · {formatBytes(buildOutput.totalBytes)}
              </span>
              {distExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>

            <div className="flex items-center gap-1.5">
              {buildOutput.hasIndexHtml && (
                <button
                  type="button"
                  onClick={onPreviewProductionBuild}
                  className="min-h-[30px] px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Preview Build</span>
                </button>
              )}
              <a
                href={downloadHref}
                download
                className="min-h-[30px] px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download {buildOutput.outputDir}.zip</span>
              </a>
            </div>
          </div>

          {distExpanded && (
            <div className="max-h-28 overflow-y-auto ide-scroll border-t border-slate-200 dark:border-slate-800 px-3 py-1.5 space-y-0.5 font-mono text-[11px]">
              {buildOutput.files.map((artifact) => (
                <div
                  key={artifact.path}
                  className="flex items-center justify-between gap-3 text-slate-600 dark:text-slate-300"
                >
                  <span className="truncate">
                    {buildOutput.outputDir}/{artifact.path}
                  </span>
                  <span className="tabular-nums text-slate-400 shrink-0">
                    {formatBytes(artifact.size)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Interactive Command Input */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 px-3 py-2 border-t border-slate-800 bg-slate-900 shrink-0"
      >
        <span className="font-mono text-xs text-emerald-400 select-none shrink-0">
          /workspace $
        </span>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={running}
          placeholder="npm install && npm run build"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="flex-1 min-w-0 bg-transparent font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={running || !input.trim()}
          className="p-1.5 rounded-md text-slate-400 hover:text-white disabled:opacity-40 transition-colors"
          aria-label="Run terminal command"
        >
          <CornerDownLeft className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};
