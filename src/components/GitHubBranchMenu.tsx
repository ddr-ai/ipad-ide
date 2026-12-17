import React, { useEffect, useRef, useState } from 'react';
import {
  GitBranch,
  ChevronDown,
  Plus,
  RefreshCw,
  Check,
  Loader2,
  CloudUpload,
} from 'lucide-react';

interface GitHubBranchMenuProps {
  owner: string;
  repo: string;
  currentBranch: string;
  pendingCount: number;
  saving: boolean;
  autoSyncEnabled: boolean;
  onToggleAutoSync: (enabled: boolean) => void;
  getAuthHeaders: () => Record<string, string>;
  onSwitchBranch: (branch: string) => Promise<void>;
  onCreateAndPushBranch: (newBranch: string, sourceBranch: string) => Promise<void>;
  onPullLatest: () => Promise<void>;
}

export const GitHubBranchMenu: React.FC<GitHubBranchMenuProps> = ({
  owner,
  repo,
  currentBranch,
  pendingCount,
  saving,
  autoSyncEnabled,
  onToggleAutoSync,
  getAuthHeaders,
  onSwitchBranch,
  onCreateAndPushBranch,
  onPullLatest,
}) => {
  const [open, setOpen] = useState(false);
  const [branches, setBranches] = useState<string[]>([currentBranch]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const [sourceBranch, setSourceBranch] = useState(currentBranch);
  const [creating, setCreating] = useState(false);
  const [switchingTo, setSwitchingTo] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSourceBranch(currentBranch);
    setBranches((prev) => (prev.includes(currentBranch) ? prev : [currentBranch, ...prev]));
  }, [currentBranch, owner, repo]);

  useEffect(() => {
    if (!open) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutsideClick);
    return () => window.removeEventListener('mousedown', onOutsideClick);
  }, [open]);

  const fetchBranches = async () => {
    setLoadingBranches(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`,
        { headers: getAuthHeaders() }
      );
      const data = (await res.json()) as {
        branches?: Array<{ name: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Failed to load branches');
      const list = (data.branches || []).map((b) => b.name);
      setBranches(list.length > 0 ? list : [currentBranch]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load branches');
    } finally {
      setLoadingBranches(false);
    }
  };

  const handleToggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      setError(null);
      void fetchBranches();
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newBranchName.trim();
    if (!trimmed || creating || saving) return;

    const chosenSource = branches.length <= 1 ? branches[0] || currentBranch : sourceBranch || currentBranch;
    setCreating(true);
    setError(null);
    try {
      await onCreateAndPushBranch(trimmed, chosenSource);
      setBranches((prev) => (prev.includes(trimmed) ? prev : [trimmed, ...prev]));
      setNewBranchName('');
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create branch');
    } finally {
      setCreating(false);
    }
  };

  const handleSelectBranch = async (branch: string) => {
    if (branch === currentBranch || switchingTo || creating || saving) {
      setOpen(false);
      return;
    }
    setSwitchingTo(branch);
    setError(null);
    try {
      await onSwitchBranch(branch);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch branch');
    } finally {
      setSwitchingTo(null);
    }
  };

  const handlePull = async () => {
    if (pulling || saving || creating) return;
    setPulling(true);
    setError(null);
    try {
      await onPullLatest();
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to pull latest from GitHub');
    } finally {
      setPulling(false);
    }
  };

  const busy = creating || Boolean(switchingTo) || pulling || saving;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={handleToggleOpen}
        className="min-h-[30px] px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-xs font-mono text-slate-700 dark:text-slate-200 transition-colors max-w-[160px]"
        title={`Branch: ${currentBranch} — switch or create & sync branches on GitHub`}
      >
        <GitBranch className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
        <span className="truncate">{currentBranch}</span>
        <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1.5 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-3 space-y-3">
          {/* Auto-Sync & Pull Controls */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onToggleAutoSync(!autoSyncEnabled)}
              className={`px-2.5 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                autoSyncEnabled
                  ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
              title="Automatically commit and push edits to GitHub"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              <span>Auto-Sync: {autoSyncEnabled ? 'On' : 'Off'}</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePull()}
              className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-50"
              title="Pull latest files from GitHub for this branch"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pulling ? 'animate-spin' : ''}`} />
              <span>Pull</span>
            </button>
          </div>

          {/* Create & Push New Branch */}
          <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Create &amp; push new branch
              </span>
              {branches.length <= 1 && (
                <span className="font-mono text-slate-400">from {branches[0] || currentBranch}</span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                placeholder="feature/my-update"
                disabled={busy}
                className="flex-1 min-w-0 px-2.5 py-1.5 font-mono text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={busy || !newBranchName.trim()}
                className="min-h-[30px] px-2.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                {creating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Create</span>
              </button>
            </div>

            {branches.length > 1 && (
              <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Clone from:</span>
                <select
                  aria-label="Clone source branch"
                  value={sourceBranch}
                  onChange={(e) => setSourceBranch(e.target.value)}
                  disabled={busy}
                  className="flex-1 min-w-0 px-2 py-1 font-mono text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {branches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {pendingCount > 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {pendingCount} unsynced change{pendingCount === 1 ? '' : 's'} will be pushed to the
                new branch automatically.
              </p>
            )}
          </form>

          {/* Switch Remote Branches */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-medium">Remote branches ({branches.length})</span>
              {loadingBranches && <Loader2 className="w-3 h-3 animate-spin" />}
            </div>

            <div className="max-h-40 overflow-y-auto ide-scroll space-y-0.5">
              {branches.map((branchName) => {
                const isCurrent = branchName === currentBranch;
                const isSwitching = switchingTo === branchName;
                return (
                  <button
                    key={branchName}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSelectBranch(branchName)}
                    className={`w-full px-2.5 py-1.5 rounded-md text-left font-mono text-xs flex items-center justify-between gap-2 transition-colors ${
                      isCurrent
                        ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <GitBranch className="w-3 h-3 shrink-0" />
                      <span className="truncate">{branchName}</span>
                    </span>
                    {isSwitching ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : isCurrent ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
