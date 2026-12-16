import React, { useEffect, useState } from 'react';
import {
  Search,
  X,
  Lock,
  Globe,
  Loader2,
  ArrowRight,
  GitBranch,
  Copy,
  Check,
} from 'lucide-react';
import { GitHubRepoSummary } from '../types/ide';

export type GitHubModalMode = 'none' | 'create' | 'import' | 'setup';

interface GitHubModalsProps {
  mode: GitHubModalMode;
  configured?: boolean;
  redirectUri?: string | null;
  onClose: () => void;
  onCreateRepo: (params: {
    name: string;
    description: string;
    isPrivate: boolean;
    starterTemplate: 'web' | 'blank';
  }) => Promise<void>;
  onImportRepo: (owner: string, repo: string, branch?: string) => Promise<void>;
  onOpenScratchpad?: () => void;
}

export const GitHubModals: React.FC<GitHubModalsProps> = ({
  mode,
  configured = true,
  redirectUri,
  onClose,
  onCreateRepo,
  onImportRepo,
  onOpenScratchpad,
}) => {
  // Create Repo form state
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [starterTemplate, setStarterTemplate] = useState<'web' | 'blank'>('web');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Import Existing Repo picker state
  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [repoSearch, setRepoSearch] = useState('');
  const [manualRepoInput, setManualRepoInput] = useState('');
  const [importingRepoFullName, setImportingRepoFullName] = useState<string | null>(null);
  const [copiedCallback, setCopiedCallback] = useState(false);

  useEffect(() => {
    setActionError(null);
    setCopiedCallback(false);
    if (mode === 'import') {
      setLoadingRepos(true);
      fetch('/api/github/repos', { credentials: 'include' })
        .then(async (res) => {
          const data = (await res.json()) as { repos?: GitHubRepoSummary[]; error?: string };
          if (!res.ok) throw new Error(data.error || 'Failed to load repositories');
          setRepos(data.repos || []);
        })
        .catch((err) => {
          setActionError(err instanceof Error ? err.message : 'Failed to load repositories');
        })
        .finally(() => {
          setLoadingRepos(false);
        });
    }
  }, [mode]);

  if (mode === 'none') return null;

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setActionError('Enter a repository name.');
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      await onCreateRepo({
        name: trimmed,
        description: newDesc.trim(),
        isPrivate,
        starterTemplate,
      });
      setNewName('');
      setNewDesc('');
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create repository');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectRepo = async (owner: string, repo: string, branch?: string) => {
    const key = `${owner}/${repo}`;
    setImportingRepoFullName(key);
    setActionError(null);
    try {
      await onImportRepo(owner, repo, branch);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to import repository');
    } finally {
      setImportingRepoFullName(null);
    }
  };

  const handleManualImport = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualRepoInput
      .trim()
      .replace(/^https?:\/\/github\.com\//, '')
      .replace(/\.git$/, '');
    const parts = cleaned.split('/').filter(Boolean);
    if (parts.length !== 2) {
      setActionError('Enter a repository as owner/repo or a GitHub URL');
      return;
    }
    void handleSelectRepo(parts[0], parts[1]);
  };

  const filteredRepos = repos.filter((r) => {
    const q = repoSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      r.fullName.toLowerCase().includes(q) ||
      r.description.toLowerCase().includes(q)
    );
  });

  const callbackUrl =
    redirectUri ||
    (typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '/auth/callback');

  const handleCopyCallback = async () => {
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopiedCallback(true);
      window.setTimeout(() => setCopiedCallback(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
      {mode === 'create' && (
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Create GitHub Repository
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Repository Name
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="my-ipad-project"
                autoFocus
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Description (optional)
              </label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Built in iPad IDE"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Visibility
                </span>
                <div className="flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsPrivate(false)}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      !isPrivate
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Public
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPrivate(true)}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      isPrivate
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Private
                  </button>
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Starter Files
                </span>
                <div className="flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setStarterTemplate('web')}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      starterTemplate === 'web'
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Web App
                  </button>
                  <button
                    type="button"
                    onClick={() => setStarterTemplate('blank')}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      starterTemplate === 'blank'
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    README
                  </button>
                </div>
              </div>
            </div>

            {actionError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {actionError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[40px] px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Create &amp; Open</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {mode === 'import' && (
        <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl flex flex-col max-h-[85vh]">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Import GitHub Repository
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="relative mb-3">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={repoSearch}
              onChange={(e) => setRepoSearch(e.target.value)}
              placeholder="Search your repositories"
              autoFocus
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto ide-scroll border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
            {loadingRepos ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading repositories...</span>
              </div>
            ) : filteredRepos.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No matching repositories found.
              </div>
            ) : (
              filteredRepos.map((repo) => {
                const isImporting = importingRepoFullName === repo.fullName;
                return (
                  <button
                    key={repo.id}
                    type="button"
                    disabled={Boolean(importingRepoFullName)}
                    onClick={() => void handleSelectRepo(repo.owner, repo.name, repo.defaultBranch)}
                    className="w-full text-left px-3.5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                        {repo.private ? (
                          <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        ) : (
                          <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate">{repo.fullName}</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <GitBranch className="w-3 h-3" />
                          {repo.defaultBranch}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{repo.private ? 'Private' : 'Public'}</span>
                        {repo.description && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{repo.description}</span>
                          </>
                        )}
                      </div>
                    </div>
                    {isImporting ? (
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
                    ) : (
                      <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleManualImport}
            className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
          >
            <input
              type="text"
              value={manualRepoInput}
              onChange={(e) => setManualRepoInput(e.target.value)}
              placeholder="Or import by owner/repo or GitHub URL"
              className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={Boolean(importingRepoFullName)}
              className="min-h-[36px] px-3.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
            >
              Import
            </button>
          </form>

          {actionError && (
            <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
              {actionError}
            </p>
          )}
        </div>
      )}

      {mode === 'setup' && (
        <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {configured ? 'GitHub OAuth Callback URL' : 'GitHub OAuth Setup Required'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {configured
              ? 'Ensure your GitHub OAuth App Authorization callback URL matches this exact URL (no trailing slash). Standard GitHub OAuth Apps allow only one callback URL at a time; use a GitHub App if you need both Development and Shared URLs registered simultaneously.'
              : 'Register a GitHub OAuth App (or GitHub App) with this exact callback URL, then add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets.'}
          </p>

          <div className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-slate-500 dark:text-slate-400">Active Callback URL</span>
                <button
                  type="button"
                  onClick={() => void handleCopyCallback()}
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                >
                  {copiedCallback ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <code className="block font-mono text-slate-900 dark:text-slate-100 break-all">
                {callbackUrl}
              </code>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400 mb-0.5">Required Secrets</div>
              <code className="font-mono text-slate-900 dark:text-slate-100">
                GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET
              </code>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            {onOpenScratchpad && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenScratchpad();
                }}
                className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Open Local Scratchpad
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-4 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
