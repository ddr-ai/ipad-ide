import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  PanelLeft,
  Play,
  Moon,
  Sun,
  Columns2,
  Code2,
  Eye,
  Save,
  Github,
  LogOut,
  X,
  Loader2,
  Check,
} from 'lucide-react';
import {
  ConsoleEntry,
  IdeFile,
  IdeProject,
  ThemeMode,
  ViewMode,
  inferLanguage,
} from './types/ide';
import { createLocalScratchpadProject, createStarterWebTemplateFiles } from './data/templates';
import { FileSidebar } from './components/FileSidebar';
import { CodeEditor } from './components/CodeEditor';
import { PreviewConsole } from './components/PreviewConsole';
import { WelcomeScreen } from './components/WelcomeScreen';
import { GitHubModalMode, GitHubModals } from './components/GitHubModals';
import { AuthIntent, useGitHubOAuth } from './hooks/useGitHubOAuth';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

const STORAGE_THEME_KEY = 'ipad-ide:theme:v1';

function loadInitialTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem(STORAGE_THEME_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Ignore storage error
  }
  return 'dark';
}

function formatTime(): string {
  const now = new Date();
  return now.toTimeString().slice(0, 8);
}

export function App() {
  const [activeProject, setActiveProject] = useState<IdeProject | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'editor' : 'split'
  );
  const [runNonce, setRunNonce] = useState(1);
  const [consoleEntries, setConsoleEntries] = useState<ConsoleEntry[]>([]);

  const [githubModalMode, setGithubModalMode] = useState<GitHubModalMode>('none');

  // Save (Commit & Push) modal state
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [commitMessage, setCommitMessage] = useState('Update from iPad IDE');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccessNotice, setSaveSuccessNotice] = useState<string | null>(null);
  const [jumpTarget, setJumpTarget] = useState<{
    fileId: string;
    line: number;
    col: number;
    nonce: number;
  } | null>(null);

  const handlePostConnectIntent = useCallback((intent: AuthIntent) => {
    if (intent === 'create') {
      setGithubModalMode('create');
    } else if (intent === 'import') {
      setGithubModalMode('import');
    }
  }, []);

  const {
    connected,
    configured,
    redirectUri,
    user,
    connecting,
    authError,
    connectGitHub,
    disconnectGitHub,
  } = useGitHubOAuth(handlePostConnectIntent);

  const requestGitHubAction = async (intent: AuthIntent) => {
    if (!connected) {
      const outcome = await connectGitHub(intent);
      if (outcome === 'needs_setup') {
        setGithubModalMode('setup');
      }
      return;
    }
    if (intent === 'create') {
      setGithubModalMode('create');
    } else if (intent === 'import') {
      setGithubModalMode('import');
    }
  };

  // Sync theme class on <html> and browser theme-color meta tag
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0f172a' : '#ffffff');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // Ignore storage error
    }
  }, [theme]);

  // Listen for console messages from sandboxed preview iframe
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data && event.data.source === 'ipad-ide-console') {
        const entry: ConsoleEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          level: event.data.level || 'log',
          message: String(event.data.message ?? ''),
          timestamp: formatTime(),
        };
        setConsoleEntries((prev) => [...prev.slice(-199), entry]);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const handleRun = useCallback(() => {
    setConsoleEntries([]);
    setRunNonce((n) => n + 1);
    if (viewMode === 'editor') {
      setViewMode('split');
    }
  }, [viewMode]);

  const activeFile = useMemo(() => {
    if (!activeProject) return undefined;
    return (
      activeProject.files.find((f) => f.id === activeProject.activeFileId) ??
      activeProject.files[0]
    );
  }, [activeProject]);

  const openFiles = useMemo(() => {
    if (!activeProject) return [];
    const byId = new Map(activeProject.files.map((f) => [f.id, f]));
    const resolved = activeProject.openFileIds
      .map((id) => byId.get(id))
      .filter((f): f is IdeFile => Boolean(f));
    if (resolved.length === 0 && activeFile) return [activeFile];
    return resolved;
  }, [activeProject, activeFile]);

  const pendingChanges = useMemo(() => {
    if (!activeProject?.github) {
      return { upserts: [] as IdeFile[], deletes: [] as string[], total: 0 };
    }
    const upserts = activeProject.files.filter(
      (f) =>
        Boolean(f.isNew) ||
        (f.loaded && f.originalContent !== undefined && f.content !== f.originalContent)
    );
    const deletes = activeProject.deletedPaths;
    return {
      upserts,
      deletes,
      total: upserts.length + deletes.length,
    };
  }, [activeProject]);

  // Global Cmd/Ctrl+Enter to run preview, Cmd/Ctrl+S to open Save & Push (or Run in scratchpad)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeProject) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        handleRun();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (activeProject.github && pendingChanges.total > 0) {
          setSaveError(null);
          setSaveModalOpen(true);
        } else {
          handleRun();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProject, handleRun, pendingChanges.total]);

  const fetchFileContent = useCallback(
    async (owner: string, repo: string, branch: string, filePath: string): Promise<string> => {
      const res = await fetch(
        `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/file?path=${encodeURIComponent(filePath)}&ref=${encodeURIComponent(branch)}`,
        { credentials: 'include' }
      );
      if (!res.ok) {
        throw new Error(`Failed to fetch ${filePath}`);
      }
      const data = (await res.json()) as { content: string };
      return data.content;
    },
    []
  );

  // Lazy-load active file content if not yet fetched from GitHub
  useEffect(() => {
    if (!activeProject?.github || !activeFile || activeFile.loaded) return;
    const { owner, repo, branch } = activeProject.github;
    let cancelled = false;

    void fetchFileContent(owner, repo, branch, activeFile.name)
      .then((content) => {
        if (cancelled) return;
        setActiveProject((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            files: prev.files.map((f) =>
              f.id === activeFile.id
                ? { ...f, content, originalContent: content, loaded: true }
                : f
            ),
          };
        });
      })
      .catch(() => {
        if (cancelled) return;
        setActiveProject((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            files: prev.files.map((f) =>
              f.id === activeFile.id
                ? { ...f, content: '', originalContent: '', loaded: true }
                : f
            ),
          };
        });
      });

    return () => {
      cancelled = true;
    };
  }, [activeProject?.github, activeFile, fetchFileContent]);

  const handleImportRepo = async (owner: string, repo: string, branch?: string) => {
    const query = branch ? `?branch=${encodeURIComponent(branch)}` : '';
    const treeRes = await fetch(
      `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tree${query}`,
      { credentials: 'include' }
    );
    const treeData = (await treeRes.json()) as {
      owner: string;
      repo: string;
      fullName: string;
      branch: string;
      htmlUrl?: string;
      private?: boolean;
      empty: boolean;
      entries: Array<{ path: string; sha: string; size: number }>;
      error?: string;
    };

    if (!treeRes.ok) {
      throw new Error(treeData.error || 'Failed to import repository');
    }

    const now = Date.now();
    const entries = treeData.entries || [];

    const priorityNames = new Set([
      'index.html',
      'styles.css',
      'style.css',
      'app.js',
      'script.js',
      'main.js',
      'README.md',
      'package.json',
    ]);
    const sortedEntries = [...entries].sort((a, b) => {
      const aPrio = priorityNames.has(a.path) ? 0 : 1;
      const bPrio = priorityNames.has(b.path) ? 0 : 1;
      if (aPrio !== bPrio) return aPrio - bPrio;
      return a.path.localeCompare(b.path);
    });

    const files: IdeFile[] = sortedEntries.map((entry, idx) => ({
      id: `gh-${idx}-${entry.sha.slice(0, 8)}`,
      name: entry.path,
      language: inferLanguage(entry.path),
      content: '',
      loaded: false,
      updatedAt: now,
    }));

    const preloadTargets = files.slice(0, 6);
    await Promise.all(
      preloadTargets.map(async (target) => {
        try {
          const content = await fetchFileContent(
            treeData.owner,
            treeData.repo,
            treeData.branch,
            target.name
          );
          target.content = content;
          target.originalContent = content;
          target.loaded = true;
        } catch {
          target.content = '';
          target.originalContent = '';
          target.loaded = true;
        }
      })
    );

    const initialFile =
      files.find((f) => f.name === 'index.html') ??
      files.find((f) => f.name === 'app.js') ??
      files.find((f) => f.name === 'README.md') ??
      files[0];

    const initialTabs = files
      .filter((f) => priorityNames.has(f.name))
      .slice(0, 4)
      .map((f) => f.id);

    if (initialFile && !initialTabs.includes(initialFile.id)) {
      initialTabs.unshift(initialFile.id);
    }

    setActiveProject({
      id: `github-${treeData.fullName}`,
      name: treeData.repo,
      files,
      deletedPaths: [],
      activeFileId: initialFile ? initialFile.id : '',
      openFileIds: initialTabs,
      github: {
        owner: treeData.owner,
        repo: treeData.repo,
        fullName: treeData.fullName,
        branch: treeData.branch,
        htmlUrl: treeData.htmlUrl,
        private: treeData.private,
      },
      updatedAt: now,
    });
    setConsoleEntries([]);
    setRunNonce((n) => n + 1);
  };

  const handleCreateRepo = async (params: {
    name: string;
    description: string;
    isPrivate: boolean;
    starterTemplate: 'web' | 'blank';
  }) => {
    const templateFiles =
      params.starterTemplate === 'web' ? createStarterWebTemplateFiles(params.name) : [];

    const res = await fetch('/api/github/repos', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: params.name,
        description: params.description,
        isPrivate: params.isPrivate,
        templateFiles,
      }),
    });

    const data = (await res.json()) as {
      repo?: { owner: string; name: string; defaultBranch: string };
      error?: string;
    };

    if (!res.ok || !data.repo) {
      throw new Error(data.error || 'Failed to create repository');
    }

    await handleImportRepo(data.repo.owner, data.repo.name, data.repo.defaultBranch);
  };

  const handleDisconnect = async () => {
    await disconnectGitHub();
    if (activeProject?.github) {
      setActiveProject(null);
    }
  };

  const handleSelectFile = (fileId: string) => {
    setActiveProject((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        activeFileId: fileId,
        openFileIds: prev.openFileIds.includes(fileId)
          ? prev.openFileIds
          : [...prev.openFileIds, fileId],
      };
    });
    if (viewMode === 'preview') {
      setViewMode('split');
    }
  };

  const handleCloseTab = (fileId: string) => {
    setActiveProject((prev) => {
      if (!prev || prev.openFileIds.length <= 1) return prev;
      const nextOpen = prev.openFileIds.filter((id) => id !== fileId);
      const nextActive =
        prev.activeFileId === fileId ? nextOpen[nextOpen.length - 1] : prev.activeFileId;
      return {
        ...prev,
        openFileIds: nextOpen,
        activeFileId: nextActive,
      };
    });
  };

  const handleCreateFile = (name: string) => {
    setActiveProject((prev) => {
      if (!prev) return prev;
      if (prev.files.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
        return prev;
      }
      const now = Date.now();
      const newFile: IdeFile = {
        id: `f-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        language: inferLanguage(name),
        content: '',
        loaded: true,
        isNew: true,
        updatedAt: now,
      };
      return {
        ...prev,
        files: [...prev.files, newFile],
        openFileIds: [...prev.openFileIds, newFile.id],
        activeFileId: newFile.id,
        deletedPaths: prev.deletedPaths.filter((p) => p !== name),
        updatedAt: now,
      };
    });
  };

  const handleRenameFile = (fileId: string, newName: string) => {
    setActiveProject((prev) => {
      if (!prev) return prev;
      const target = prev.files.find((f) => f.id === fileId);
      if (!target || target.name === newName) return prev;

      const deletedPaths =
        !target.isNew && !prev.deletedPaths.includes(target.name)
          ? [...prev.deletedPaths, target.name]
          : prev.deletedPaths;

      return {
        ...prev,
        deletedPaths,
        files: prev.files.map((f) =>
          f.id === fileId
            ? {
                ...f,
                name: newName,
                language: inferLanguage(newName),
                isNew: true,
                updatedAt: Date.now(),
              }
            : f
        ),
      };
    });
  };

  const handleDeleteFile = (fileId: string) => {
    setActiveProject((prev) => {
      if (!prev || prev.files.length <= 1) return prev;
      const target = prev.files.find((f) => f.id === fileId);
      const nextFiles = prev.files.filter((f) => f.id !== fileId);
      const nextOpen = prev.openFileIds.filter((id) => id !== fileId);
      const nextActive =
        prev.activeFileId === fileId
          ? nextOpen[0] ?? nextFiles[0].id
          : prev.activeFileId;

      const deletedPaths =
        target && !target.isNew && !prev.deletedPaths.includes(target.name)
          ? [...prev.deletedPaths, target.name]
          : prev.deletedPaths;

      return {
        ...prev,
        files: nextFiles,
        deletedPaths,
        openFileIds: nextOpen.length > 0 ? nextOpen : [nextFiles[0].id],
        activeFileId: nextActive,
      };
    });
  };

  const handleChangeContent = (fileId: string, content: string) => {
    setActiveProject((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        updatedAt: Date.now(),
        files: prev.files.map((f) =>
          f.id === fileId ? { ...f, content, updatedAt: Date.now() } : f
        ),
      };
    });
  };

  const handleExportProject = () => {
    if (!activeProject) return;
    const payload = JSON.stringify(activeProject, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveAndPush = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject?.github || pendingChanges.total === 0) return;

    setSaving(true);
    setSaveError(null);
    try {
      const { owner, repo, branch } = activeProject.github;
      const res = await fetch(
        `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commit`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            branch,
            message: commitMessage.trim() || 'Update from iPad IDE',
            upserts: pendingChanges.upserts.map((f) => ({ path: f.name, content: f.content })),
            deletes: pendingChanges.deletes,
          }),
        }
      );

      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to commit and push changes');
      }

      setActiveProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          deletedPaths: [],
          files: prev.files.map((f) => ({
            ...f,
            isNew: false,
            originalContent: f.loaded ? f.content : f.originalContent,
          })),
        };
      });
      setSaveModalOpen(false);
      setSaveSuccessNotice(`Committed and pushed to ${owner}/${repo} (${branch})`);
      window.setTimeout(() => setSaveSuccessNotice(null), 4000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-dvh w-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top IDE Bar */}
      <header className="h-13 shrink-0 px-3 sm:px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((prev) => !prev)}
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Toggle project tree"
            title="Toggle project tree"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 min-w-0 text-sm">
            <button
              type="button"
              onClick={() => setActiveProject(null)}
              className="font-semibold tracking-tight whitespace-nowrap shrink-0 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            >
              iPad IDE
            </button>
            {activeProject && (
              <>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  /
                </span>
                <span className="text-slate-600 dark:text-slate-300 truncate font-medium">
                  {activeProject.github ? activeProject.github.fullName : activeProject.name}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Center View Switcher (shown when a project is open) */}
        {activeProject && (
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('editor')}
              className={`min-h-[32px] px-2.5 sm:px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'editor'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Editor</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`min-h-[32px] px-2.5 sm:px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'split'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Split</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              className={`min-h-[32px] px-2.5 sm:px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'preview'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Preview</span>
            </button>
          </div>
        )}

        {/* Right Actions: Connect GitHub, Save (Commit & Push), Install PWA, Theme, Run */}
        <div className="flex items-center gap-2 shrink-0">
          {!connected ? (
            <button
              type="button"
              disabled={connecting}
              onClick={() => void requestGitHubAction(null)}
              className="min-h-[38px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 disabled:opacity-60 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              {connecting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Github className="w-3.5 h-3.5" />
              )}
              <span>{connecting ? 'Connecting...' : 'Connect GitHub'}</span>
            </button>
          ) : (
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              {user && <span className="font-medium">@{user.login}</span>}
              <button
                type="button"
                onClick={() => void handleDisconnect()}
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                title="Disconnect GitHub"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            </div>
          )}

          {activeProject?.github && (
            <button
              type="button"
              disabled={pendingChanges.total === 0}
              onClick={() => {
                setSaveError(null);
                setSaveModalOpen(true);
              }}
              className="min-h-[38px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              title="Commit and push all changes to GitHub"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save</span>
              {pendingChanges.total > 0 && (
                <span className="font-mono tabular-nums">{pendingChanges.total}</span>
              )}
            </button>
          )}

          <PWAInstallButton />

          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {activeProject && (
            <button
              type="button"
              onClick={handleRun}
              className="min-h-[38px] px-3.5 sm:px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Run</span>
            </button>
          )}
        </div>
      </header>

      {/* Main IDE Layout: Project Tree Sidebar + Welcome Screen OR Active Editor/Preview */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {sidebarOpen && (
          <div className="absolute md:static inset-y-0 left-0 z-20 h-full shadow-lg md:shadow-none">
            <FileSidebar
              project={activeProject}
              onRequestImportRepo={() => void requestGitHubAction('import')}
              onRequestCreateRepo={() => void requestGitHubAction('create')}
              onSelectFile={handleSelectFile}
              onCreateFile={handleCreateFile}
              onRenameFile={handleRenameFile}
              onDeleteFile={handleDeleteFile}
              onExportProject={handleExportProject}
              onCloseProject={() => setActiveProject(null)}
            />
          </div>
        )}

        {!activeProject ? (
          <WelcomeScreen
            connected={connected}
            connecting={connecting}
            user={user}
            authError={authError}
            onConnectGitHub={() => void requestGitHubAction(null)}
            onImportRepo={() => void requestGitHubAction('import')}
            onCreateRepo={() => void requestGitHubAction('create')}
            onOpenScratchpad={() => {
              setActiveProject(createLocalScratchpadProject());
              setConsoleEntries([]);
              setRunNonce((n) => n + 1);
            }}
            onOpenOAuthSetup={() => setGithubModalMode('setup')}
          />
        ) : (
          <main className="flex-1 min-w-0 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {viewMode !== 'preview' && (
              <CodeEditor
                file={activeFile}
                openFiles={openFiles}
                projectFiles={activeProject.files}
                activeFileId={activeProject.activeFileId}
                theme={theme}
                jumpTarget={jumpTarget}
                onSelectTab={handleSelectFile}
                onCloseTab={handleCloseTab}
                onChangeContent={handleChangeContent}
                onNavigateToFile={(filePath, line, col) => {
                  const target = activeProject.files.find((f) => f.name === filePath);
                  if (!target) return;
                  handleSelectFile(target.id);
                  setJumpTarget({ fileId: target.id, line, col, nonce: Date.now() });
                }}
              />
            )}

            {viewMode !== 'editor' && (
              <PreviewConsole
                files={activeProject.files}
                runNonce={runNonce}
                onRun={handleRun}
                consoleEntries={consoleEntries}
                onClearConsole={() => setConsoleEntries([])}
              />
            )}
          </main>
        )}
      </div>

      {/* GitHub Create / Import / Setup Modals */}
      <GitHubModals
        mode={githubModalMode}
        configured={configured}
        redirectUri={redirectUri}
        onClose={() => setGithubModalMode('none')}
        onCreateRepo={handleCreateRepo}
        onImportRepo={handleImportRepo}
        onOpenScratchpad={() => {
          setActiveProject(createLocalScratchpadProject());
          setConsoleEntries([]);
          setRunNonce((n) => n + 1);
        }}
      />

      {/* Save (Commit & Push) Confirmation Modal */}
      {saveModalOpen && activeProject?.github && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Save &amp; Push to {activeProject.github.branch}
              </h2>
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAndPush} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Commit Message
                </label>
                <input
                  type="text"
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  autoFocus
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="max-h-36 overflow-y-auto ide-scroll rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 space-y-1 text-xs font-mono">
                {pendingChanges.upserts.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300"
                  >
                    <span className="truncate">{f.name}</span>
                    <span className="text-amber-600 dark:text-amber-400 shrink-0">
                      {f.isNew ? 'ADDED' : 'MODIFIED'}
                    </span>
                  </div>
                ))}
                {pendingChanges.deletes.map((delPath) => (
                  <div
                    key={delPath}
                    className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300"
                  >
                    <span className="truncate">{delPath}</span>
                    <span className="text-red-600 dark:text-red-400 shrink-0">DELETED</span>
                  </div>
                ))}
              </div>

              {saveError && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {saveError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSaveModalOpen(false)}
                  className="min-h-[40px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[40px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Commit &amp; Push</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Save Confirmation Toast */}
      {saveSuccessNotice && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950 px-3.5 py-2.5 text-xs font-medium text-emerald-900 dark:text-emerald-100 shadow-lg"
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>{saveSuccessNotice}</span>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}

export default App;
