import React, { useState } from 'react';
import {
  ArrowDownToLine,
  Eye,
  EyeOff,
  FolderPlus,
  KeyRound,
  Loader2,
  LogOut,
} from 'lucide-react';
import { GitHubUser } from '../types/ide';

interface WelcomeScreenProps {
  connected: boolean;
  connecting: boolean;
  user: GitHubUser | null;
  authError: string | null;
  onSavePatToken: (token: string, remember: boolean) => Promise<boolean>;
  onDisconnectGitHub: () => void;
  onImportRepo: () => void;
  onCreateRepo: () => void;
  onOpenReactViteScratchpad: () => void;
  onOpenNodeScratchpad: () => void;
  onOpenScratchpad: () => void;
  onOpenPythonScratchpad: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  connected,
  connecting,
  user,
  authError,
  onSavePatToken,
  onDisconnectGitHub,
  onImportRepo,
  onCreateRepo,
  onOpenReactViteScratchpad,
  onOpenNodeScratchpad,
  onOpenScratchpad,
  onOpenPythonScratchpad,
}) => {
  const [patInput, setPatInput] = useState('');
  const [showPat, setShowPat] = useState(false);
  const [rememberToken, setRememberToken] = useState(true);

  const handleSubmitPat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patInput.trim() || connecting) return;
    const ok = await onSavePatToken(patInput, rememberToken);
    if (ok) {
      setPatInput('');
      setShowPat(false);
    }
  };

  return (
    <main className="flex-1 min-w-0 min-h-0 flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
      <div className="w-full max-w-lg text-center space-y-6">
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            {connected && user
              ? `Welcome to iPad IDE, ${user.name || user.login}`
              : 'Welcome to iPad IDE'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {connected
              ? 'Create or import a GitHub repository, or start a local workspace with Node.js, React/Vite builds, and Python.'
              : 'Enter a GitHub Personal Access Token to import, create, and push repositories, or open a local workspace.'}
          </p>
        </div>

        {!connected ? (
          <form
            onSubmit={handleSubmitPat}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-left space-y-3 shadow-xs"
          >
            <label
              htmlFor="welcome-github-pat"
              className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              <KeyRound className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>GitHub Personal Access Token</span>
            </label>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <input
                  id="welcome-github-pat"
                  type={showPat ? 'text' : 'password'}
                  value={patInput}
                  onChange={(e) => setPatInput(e.target.value)}
                  placeholder="ghp_... or github_pat_..."
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full min-h-[42px] pl-3 pr-10 py-2 font-mono text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPat((prev) => !prev)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label={showPat ? 'Hide token' : 'Show token'}
                >
                  {showPat ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={connecting || !patInput.trim()}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                {connecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{connecting ? 'Saving...' : 'Save Token'}</span>
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberToken}
                onChange={(e) => setRememberToken(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
              />
              <span>Remember token on this device (encrypted HttpOnly cookie)</span>
            </label>

            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {rememberToken
                ? 'Your token is encrypted and stored in a secure HttpOnly cookie so you stay signed in across reloads until you clear it.'
                : 'Kept only in browser memory for this tab session and cleared on refresh.'}{' '}
              Needs classic <code className="font-mono">repo</code> scope or fine-grained Contents
              access.
            </p>

            {authError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {authError}
              </p>
            )}
          </form>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
              <button
                type="button"
                onClick={onImportRepo}
                className="min-h-[44px] px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <ArrowDownToLine className="w-4 h-4" />
                <span>Import Repo</span>
              </button>

              <button
                type="button"
                onClick={onCreateRepo}
                className="min-h-[44px] px-5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Create Repo</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onDisconnectGitHub}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 inline-flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Clear saved token (@{user?.login})</span>
            </button>
          </div>
        )}

        <div className="pt-1 space-y-2">
          <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
            Start a local workspace
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
            <button
              type="button"
              onClick={onOpenReactViteScratchpad}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 underline-offset-4 hover:underline transition-colors"
            >
              React + Vite
            </button>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={onOpenNodeScratchpad}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 underline-offset-4 hover:underline transition-colors"
            >
              Node.js
            </button>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={onOpenPythonScratchpad}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 underline-offset-4 hover:underline transition-colors"
            >
              Python
            </button>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={onOpenScratchpad}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 underline-offset-4 hover:underline transition-colors"
            >
              Web HTML/JS
            </button>
          </div>
        </div>
      </div>
    </main>
  );
};
