import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FolderGit2,
  Plus,
  Search,
  X,
  Lock,
  Globe,
  Loader2,
  ArrowRight,
  GitBranch,
  Github,
} from 'lucide-react';
import { GitHubRepoSummary, GitHubUser } from '../types/ide';
import { isTrustedOAuthOrigin } from '../lib/oauthOrigin';

interface GitHubLauncherProps {
  connected: boolean;
  configured: boolean;
  user: GitHubUser | null;
  onAuthChanged: () => Promise<void>;
  onOpenRepo: (owner: string, repo: string, branch?: string) => Promise<void>;
  onCreateRepo: (params: {
    name: string;
    description: string;
    isPrivate: boolean;
    starterTemplate: 'web' | 'blank';
  }) => Promise<void>;
  onOpenScratchpad: () => void;
}

type ModalMode = 'none' | 'create' | 'existing' | 'setup';

export const GitHubLauncher: React.FC<GitHubLauncherProps> = ({
  connected,
  configured,
  user,
  onAuthChanged,
  onOpenRepo,
  onCreateRepo,
  onOpenScratchpad,
}) => {
  const [modalMode, setModalMode] = useState<ModalMode>('none');
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [prefetchedAuthUrl, setPrefetchedAuthUrl] = useState<string | null>(null);

  // Create Repo form state
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [starterTemplate, setStarterTemplate] = useState<'web' | 'blank'>('web');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Existing Repo picker state
  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [repoSearch, setRepoSearch] = useState('');
  const [manualRepoInput, setManualRepoInput] = useState('');
  const [openingRepoFullName, setOpeningRepoFullName] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const prefetchAuthUrl = useCallback(async () => {
    if (connected || !configured) {
      setPrefetchedAuthUrl(null);
      return;
    }
    try {
      const response = await fetch('/api/auth/url', { credentials: 'include' });
      if (!response.ok) return;
      const data = (await response.json()) as { url?: string };
      if (data.url) {
        setPrefetchedAuthUrl(data.url);
      }
    } catch {
      // Fall back to on-demand fetch on click
    }
  }, [connected, configured]);

  useEffect(() => {
    void prefetchAuthUrl();
  }, [prefetchAuthUrl]);

  const loadRepos = async () => {
    setLoadingRepos(true);
    setActionError(null);
    try {
      const res = await fetch('/api/github/repos', { credentials: 'include' });
      const data = (await res.json()) as { repos?: GitHubRepoSummary[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to load repositories');
      setRepos(data.repos || []);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to load repositories');
    } finally {
      setLoadingRepos(false);
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setAuthError(null);
        void onAuthChanged();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setAuthError(String(event.data.error || 'GitHub authentication failed'));
        void prefetchAuthUrl();
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onAuthChanged, prefetchAuthUrl]);

  const openAuthPopup = (url: string) => {
    const popup = window.open(url, 'github_oauth_popup', 'width=600,height=720');
    if (!popup) {
      setConnecting(false);
      setAuthError('Popups were blocked. Please allow popups for this site to sign in with GitHub.');
      return;
    }

    popupRef.current = popup;
    stopPolling();
    pollTimerRef.current = window.setInterval(async () => {
      if (!popup.closed) return;
      stopPolling();
      popupRef.current = null;
      setConnecting(false);
      try {
        const statusRes = await fetch('/api/auth/status', { credentials: 'include' });
        if (statusRes.ok) {
          const status = (await statusRes.json()) as { connected: boolean };
          if (status.connected) {
            await onAuthChanged();
            return;
          }
        }
      } catch {
        // Ignore transient status error
      }
      void prefetchAuthUrl();
    }, 500);
  };

  const handleSignInWithGitHub = async () => {
    if (!configured) {
      setModalMode('setup');
      return;
    }

    setAuthError(null);
    setActionError(null);
    setConnecting(true);

    // Use pre-fetched OAuth URL synchronously so iPad/Safari does not block window.open
    if (prefetchedAuthUrl) {
      const urlToOpen = prefetchedAuthUrl;
      setPrefetchedAuthUrl(null);
      openAuthPopup(urlToOpen);
      return;
    }

    try {
      const response = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !data.url) {
        throw new Error(data.error || 'Failed to start GitHub OAuth');
      }
      openAuthPopup(data.url);
    } catch (err) {
      setConnecting(false);
      setAuthError(err instanceof Error ? err.message : 'GitHub OAuth error');
    }
  };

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
      setModalMode('none');
      setNewName('');
      setNewDesc('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create repository');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectRepo = async (owner: string, repo: string, branch?: string) => {
    const key = `${owner}/${repo}`;
    setOpeningRepoFullName(key);
    setActionError(null);
    try {
      await onOpenRepo(owner, repo, branch);
      setModalMode('none');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to open repository');
    } finally {
      setOpeningRepoFullName(null);
    }
  };

  const handleManualOpen = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualRepoInput
      .trim()
      .replace(/^https?:\/\/github\.com\//, '')
      .replace(/\.git$/, '');
    const parts = cleaned.split('/').filter(Boolean);
    if (parts.length !== 2) {
      setActionError('Enter a repository as owner/repo');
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
    typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '/auth/callback';

  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
      {/* Centered Empty Space */}
      <div className="w-full max-w-md text-center space-y-6">
        {!connected ? (
          <>
            <div className="space-y-2">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                Connect your GitHub account
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Sign in with GitHub OAuth to authorize repository read and write access, then create or open a repository.
              </p>
            </div>

            <div className="flex items-center justify-center">
              <button
                type="button"
                disabled={connecting}
                onClick={() => void handleSignInWithGitHub()}
                className="min-h-[44px] px-6 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 disabled:opacity-60 text-white dark:text-slate-900 text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap"
              >
                {connecting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Github className="w-4 h-4" />
                )}
                <span>{connecting ? 'Authorizing...' : 'Sign in with GitHub'}</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-2">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                {user ? `Welcome, ${user.name || user.login}` : 'Choose a repository'}
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Create a new repository on GitHub or choose an existing one to work on.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setActionError(null);
                  setModalMode('create');
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>New GitHub Repo</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActionError(null);
                  setModalMode('existing');
                  void loadRepos();
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <FolderGit2 className="w-4 h-4" />
                <span>Open Existing Repo</span>
              </button>
            </div>
          </>
        )}

        {authError && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {authError}
          </p>
        )}

        <div>
          <button
            type="button"
            onClick={onOpenScratchpad}
            className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline-offset-4 hover:underline transition-colors"
          >
            Or open a local scratchpad without GitHub
          </button>
        </div>
      </div>

      {/* Create New GitHub Repo Modal */}
      {modalMode === 'create' && (
        <div className="fixed inset-0 z-40 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Create GitHub Repository
              </h2>
              <button
                type="button"
                onClick={() => setModalMode('none')}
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
                  onClick={() => setModalMode('none')}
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
        </div>
      )}

      {/* Open Existing GitHub Repo Modal */}
      {modalMode === 'existing' && (
        <div className="fixed inset-0 z-40 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Open GitHub Repository
              </h2>
              <button
                type="button"
                onClick={() => setModalMode('none')}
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
                placeholder="Filter your repositories"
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
                  const isLoadingThis = openingRepoFullName === repo.fullName;
                  return (
                    <button
                      key={repo.id}
                      type="button"
                      disabled={Boolean(openingRepoFullName)}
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
                      {isLoadingThis ? (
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
              onSubmit={handleManualOpen}
              className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
            >
              <input
                type="text"
                value={manualRepoInput}
                onChange={(e) => setManualRepoInput(e.target.value)}
                placeholder="Or open by owner/repo"
                className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={Boolean(openingRepoFullName)}
                className="min-h-[36px] px-3.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
              >
                Open
              </button>
            </form>

            {actionError && (
              <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
                {actionError}
              </p>
            )}
          </div>
        </div>
      )}

      {/* OAuth Setup Instructions Modal when GITHUB_CLIENT_ID / SECRET are not set yet */}
      {modalMode === 'setup' && (
        <div className="fixed inset-0 z-40 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                GitHub OAuth Setup Required
              </h2>
              <button
                type="button"
                onClick={() => setModalMode('none')}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Add your GitHub OAuth App credentials in AI Studio under Settings &gt; Secrets to authorize repository read and write permissions.
            </p>

            <div className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs">
              <div>
                <div className="text-slate-500 dark:text-slate-400 mb-0.5">Callback URL</div>
                <code className="font-mono text-slate-900 dark:text-slate-100 break-all">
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
              <button
                type="button"
                onClick={() => {
                  setModalMode('none');
                  onOpenScratchpad();
                }}
                className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Open Local Scratchpad
              </button>
              <button
                type="button"
                onClick={() => setModalMode('none')}
                className="min-h-[38px] px-4 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
