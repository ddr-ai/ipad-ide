import React from 'react';
import { ArrowDownToLine, FolderPlus, Github, Loader2 } from 'lucide-react';
import { GitHubUser } from '../types/ide';

interface WelcomeScreenProps {
  connected: boolean;
  connecting: boolean;
  user: GitHubUser | null;
  authError: string | null;
  onConnectGitHub: () => void;
  onImportRepo: () => void;
  onCreateRepo: () => void;
  onOpenScratchpad: () => void;
  onOpenOAuthSetup: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  connected,
  connecting,
  user,
  authError,
  onConnectGitHub,
  onImportRepo,
  onCreateRepo,
  onOpenScratchpad,
  onOpenOAuthSetup,
}) => {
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
              ? 'Create a new repository on GitHub or import an existing one into your project tree.'
              : 'Connect your GitHub account to create a new repository, import an existing repo, and save commits directly from the IDE.'}
          </p>
        </div>

        {!connected ? (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
            <button
              type="button"
              disabled={connecting}
              onClick={onConnectGitHub}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 disabled:opacity-60 text-white dark:text-slate-900 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {connecting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Github className="w-4 h-4" />
              )}
              <span>{connecting ? 'Connecting...' : 'Connect GitHub'}</span>
            </button>

            <button
              type="button"
              disabled={connecting}
              onClick={onImportRepo}
              className="min-h-[44px] px-5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-slate-900 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <ArrowDownToLine className="w-4 h-4" />
              <span>Import Repo</span>
            </button>
          </div>
        ) : (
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
        )}

        {authError && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {authError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <button
            type="button"
            onClick={onOpenScratchpad}
            className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline-offset-4 hover:underline transition-colors"
          >
            Or open a local scratchpad
          </button>
          {!connected && (
            <button
              type="button"
              onClick={onOpenOAuthSetup}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline-offset-4 hover:underline transition-colors"
            >
              View OAuth callback URL
            </button>
          )}
        </div>
      </div>
    </main>
  );
};
