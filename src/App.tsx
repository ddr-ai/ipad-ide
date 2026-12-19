import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PanelLeft,
  Play,
  Square,
  Moon,
  Sun,
  Columns2,
  Code2,
  Eye,
  KeyRound,
  LogOut,
  X,
  Loader2,
  Check,
  MessageSquare,
  AlertCircle,
  CloudUpload,
} from 'lucide-react';
import {
  ConsoleEntry,
  IdeFile,
  IdeProject,
  ThemeMode,
  ViewMode,
  inferLanguage,
} from './types/ide';
import {
  createLocalScratchpadProject,
  createNodeScratchpadProject,
  createPythonScratchpadProject,
  createReactViteScratchpadProject,
  createStarterNodeTemplateFiles,
  createStarterPythonTemplateFiles,
  createStarterReactViteTemplateFiles,
  createStarterWebTemplateFiles,
} from './data/templates';
import { FileSidebar } from './components/FileSidebar';
import { CodeEditor } from './components/CodeEditor';
import { PreviewConsole, RunnerMode } from './components/PreviewConsole';
import { WelcomeScreen } from './components/WelcomeScreen';
import {
  GitHubModalMode,
  GitHubModals,
  StarterTemplateKind,
} from './components/GitHubModals';
import { AuthIntent, useGitHubPat } from './hooks/useGitHubPat';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { GitHubBranchMenu } from './components/GitHubBranchMenu';
import {
  PythonOutputEntry,
  PythonRuntimeStatus,
  pythonRunner,
} from './utils/pythonRunner';
import {
  BuildOutputSummary,
  TerminalEntry,
  createWorkspaceSessionId,
  terminalClient,
} from './utils/terminalClient';
import {
  AiApiKeys,
  AiProvider,
  AiProviderStatus,
  fetchAiProviderStatus,
} from './utils/aiClient';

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

function makeTerminalEntry(kind: TerminalEntry['kind'], text: string): TerminalEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    text,
  };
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
  const [runnerMode, setRunnerMode] = useState<RunnerMode>('web');
  const [useProductionPreview, setUseProductionPreview] = useState(false);

  // Node.js Workspace & Terminal state
  const [workspaceSessionId, setWorkspaceSessionId] = useState<string>(() =>
    createWorkspaceSessionId()
  );
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>([]);
  const [terminalRunning, setTerminalRunning] = useState(false);
  const [buildOutput, setBuildOutput] = useState<BuildOutputSummary | null>(null);

  // In-browser Python (Pyodide) state
  const [pythonEntryFile, setPythonEntryFile] = useState<string>('main.py');
  const [pythonStatus, setPythonStatus] = useState<PythonRuntimeStatus>('idle');
  const [pythonStatusMessage, setPythonStatusMessage] = useState<string>('');
  const [pythonOutputEntries, setPythonOutputEntries] = useState<PythonOutputEntry[]>([]);
  const [pythonStdin, setPythonStdin] = useState<string>('');
  const [pythonLastDurationMs, setPythonLastDurationMs] = useState<number | null>(null);

  const [githubModalMode, setGithubModalMode] = useState<GitHubModalMode>('none');
  const pendingAuthIntentRef = useRef<AuthIntent>(null);

  // Save & Auto-Sync (Commit & Push) state
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [commitMessage, setCommitMessage] = useState('Update from iPad IDE');
  const [saving, setSaving] = useState(false);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccessNotice, setSaveSuccessNotice] = useState<string | null>(null);
  const [saveErrorToast, setSaveErrorToast] = useState<string | null>(null);
  const autoSyncTimerRef = useRef<number | null>(null);
  const lastAutoSyncSignatureRef = useRef<string>('');
  const [jumpTarget, setJumpTarget] = useState<{
    fileId: string;
    line: number;
    col: number;
    nonce: number;
  } | null>(null);

  // AI Assistant (Gemini AI & Mistral AI) state — user-entered keys kept in memory only
  const [aiProvider, setAiProvider] = useState<AiProvider>('gemini');
  const [aiProviderStatus, setAiProviderStatus] = useState<AiProviderStatus | null>(null);
  const [aiApiKeys, setAiApiKeys] = useState<AiApiKeys>({ gemini: '', mistral: '' });
  const [aiAutocompleteEnabled, setAiAutocompleteEnabled] = useState<boolean>(true);
  const [insertSnippetRequest, setInsertSnippetRequest] = useState<{
    text: string;
    nonce: number;
  } | null>(null);

  const handleUpdateAiApiKey = useCallback((provider: AiProvider, key: string) => {
    setAiApiKeys((prev) => ({ ...prev, [provider]: key.trim() }));
  }, []);

  const handlePostConnectIntent = useCallback((intent: AuthIntent) => {
    if (intent === 'create') {
      setGithubModalMode('create');
    } else if (intent === 'import') {
      setGithubModalMode('import');
    } else {
      setGithubModalMode('none');
    }
  }, []);

  const {
    connected,
    user,
    connecting,
    authError,
    setAuthError,
    getAuthHeaders,
    connectWithToken,
    disconnectGitHub,
  } = useGitHubPat(handlePostConnectIntent);

  const resetWorkspaceSession = useCallback(() => {
    setWorkspaceSessionId((prev) => {
      void fetch(`/api/workspace/${encodeURIComponent(prev)}`, { method: 'DELETE' }).catch(
        () => {}
      );
      return createWorkspaceSessionId();
    });
    setTerminalEntries([]);
    setTerminalRunning(false);
    setBuildOutput(null);
    setUseProductionPreview(false);
  }, []);

  const requestGitHubAction = (intent: AuthIntent) => {
    if (!connected) {
      pendingAuthIntentRef.current = intent;
      setAuthError(null);
      setGithubModalMode('token');
      return;
    }
    if (intent === 'create') {
      setGithubModalMode('create');
    } else if (intent === 'import') {
      setGithubModalMode('import');
    }
  };

  const handleConnectToken = async (rawToken: string, remember = true): Promise<boolean> => {
    const intent = pendingAuthIntentRef.current;
    const ok = await connectWithToken(rawToken, intent, remember);
    if (ok) {
      pendingAuthIntentRef.current = null;
      if (!intent) {
        setGithubModalMode('none');
      }
    }
    return ok;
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

  // Wire Pyodide Web Worker callbacks and clean up on unmount
  useEffect(() => {
    pythonRunner.setCallbacks({
      onStatus: (status, message) => {
        setPythonStatus(status);
        setPythonStatusMessage(message);
      },
      onOutput: (entry) => {
        setPythonOutputEntries((prev) => [...prev.slice(-299), entry]);
      },
      onDone: (_ok, durationMs) => {
        setPythonLastDurationMs(durationMs);
      },
    });
    return () => {
      pythonRunner.terminate();
    };
  }, []);

  // Load server-side AI provider availability (Gemini AI & Mistral AI)
  useEffect(() => {
    void fetchAiProviderStatus()
      .then((status) => {
        setAiProviderStatus(status);
        if (!status.gemini.configured && status.mistral.configured) {
          setAiProvider('mistral');
        }
      })
      .catch(() => {
        // Non-fatal if offline
      });
  }, []);

  const activeFile = useMemo(() => {
    if (!activeProject) return undefined;
    return (
      activeProject.files.find((f) => f.id === activeProject.activeFileId) ??
      activeProject.files[0]
    );
  }, [activeProject]);

  // Keep pythonEntryFile synced to a valid .py file in the active project
  useEffect(() => {
    if (!activeProject) return;
    const pyFiles = activeProject.files.filter(
      (f) => f.language === 'python' || f.name.toLowerCase().endsWith('.py')
    );
    if (pyFiles.length === 0) return;

    const currentValid = pyFiles.some((f) => f.name === pythonEntryFile);
    if (!currentValid) {
      const preferred =
        pyFiles.find((f) => f.name === 'main.py') ??
        pyFiles.find((f) => f.name === 'app.py') ??
        pyFiles[0];
      setPythonEntryFile(preferred.name);
    }
  }, [activeProject, pythonEntryFile]);

  const handleRunTerminalCommand = useCallback(
    (command: string) => {
      if (!activeProject || terminalRunning) return;
      const trimmed = command.trim();
      if (!trimmed) return;

      setRunnerMode('terminal');
      if (viewMode === 'editor') {
        setViewMode('split');
      }
      setTerminalRunning(true);
      setTerminalEntries((prev) => [
        ...prev.slice(-299),
        makeTerminalEntry('cmd', `$ ${trimmed}`),
      ]);

      void terminalClient.exec(workspaceSessionId, trimmed, activeProject.files, {
        onChunk: (stream, text) => {
          setTerminalEntries((prev) => [
            ...prev.slice(-299),
            makeTerminalEntry(stream, text),
          ]);
        },
        onExit: ({ exitCode, buildOutput: nextBuild, files: diskFiles }) => {
          setTerminalRunning(false);
          setBuildOutput(nextBuild);
          if (nextBuild.exists) {
            setRunNonce((n) => n + 1);
          }

          // Merge any files created or modified by terminal commands (e.g. npm install updating package.json, touch, etc.)
          if (diskFiles.length > 0) {
            setActiveProject((prev) => {
              if (!prev) return prev;
              const now = Date.now();
              const byName = new Map(prev.files.map((f) => [f.name, f]));
              let changed = false;

              const updatedFiles = prev.files.map((f) => {
                const onDisk = diskFiles.find((d) => d.name === f.name);
                if (onDisk && f.loaded && onDisk.content !== f.content) {
                  changed = true;
                  return { ...f, content: onDisk.content, updatedAt: now };
                }
                return f;
              });

              for (const d of diskFiles) {
                if (!byName.has(d.name)) {
                  changed = true;
                  updatedFiles.push({
                    id: `f-term-${now}-${Math.random().toString(36).slice(2, 6)}`,
                    name: d.name,
                    language: inferLanguage(d.name),
                    content: d.content,
                    loaded: true,
                    isNew: true,
                    updatedAt: now,
                  });
                }
              }

              return changed ? { ...prev, files: updatedFiles, updatedAt: now } : prev;
            });
          }

          if (exitCode === 0 && nextBuild.exists) {
            setTerminalEntries((prev) => [
              ...prev.slice(-299),
              makeTerminalEntry(
                'info',
                `Build ready in ${nextBuild.outputDir}/ (${nextBuild.totalFiles} files). Use "Preview Build" or "Download ${nextBuild.outputDir}.zip" below.`
              ),
            ]);
          } else if (exitCode !== 0) {
            setTerminalEntries((prev) => [
              ...prev.slice(-299),
              makeTerminalEntry('stderr', `Exited with code ${exitCode}`),
            ]);
          }
        },
        onError: (msg) => {
          setTerminalRunning(false);
          setTerminalEntries((prev) => [
            ...prev.slice(-299),
            makeTerminalEntry('stderr', msg),
          ]);
        },
      });
    },
    [activeProject, terminalRunning, viewMode, workspaceSessionId]
  );

  const handleStopTerminalCommand = useCallback(() => {
    void terminalClient.kill(workspaceSessionId);
  }, [workspaceSessionId]);

  const handleRunPython = useCallback(() => {
    if (!activeProject) return;
    const pyFiles = activeProject.files.filter(
      (f) => f.language === 'python' || f.name.toLowerCase().endsWith('.py')
    );
    const resolvedEntry =
      pyFiles.find((f) => f.name === pythonEntryFile)?.name ??
      (activeFile && (activeFile.language === 'python' || activeFile.name.endsWith('.py'))
        ? activeFile.name
        : undefined) ??
      pyFiles.find((f) => f.name === 'main.py')?.name ??
      pyFiles.find((f) => f.name === 'app.py')?.name ??
      pyFiles[0]?.name ??
      'main.py';

    setRunnerMode('python');
    setPythonEntryFile(resolvedEntry);
    setPythonOutputEntries([]);
    setPythonLastDurationMs(null);
    if (viewMode === 'editor') {
      setViewMode('split');
    }
    pythonRunner.runProject(activeProject.files, resolvedEntry, pythonStdin);
  }, [activeProject, activeFile, pythonEntryFile, pythonStdin, viewMode]);

  const handleStopPython = useCallback(() => {
    pythonRunner.stop();
  }, []);

  const handleEvalPythonRepl = useCallback((code: string) => {
    setRunnerMode('python');
    pythonRunner.evalRepl(code);
  }, []);

  const handleInstallPythonPackage = useCallback((pkg: string) => {
    setRunnerMode('python');
    pythonRunner.installPackage(pkg);
  }, []);

  const handleRun = useCallback(() => {
    if (runnerMode === 'python') {
      handleRunPython();
      return;
    }
    if (runnerMode === 'ai' && activeProject) {
      const hasPkg = activeProject.files.some((f) => f.name === 'package.json');
      const isPy = activeFile && (activeFile.language === 'python' || activeFile.name.endsWith('.py'));
      if (isPy) {
        handleRunPython();
        return;
      }
      if (hasPkg) {
        setRunnerMode('terminal');
      } else {
        setRunnerMode('web');
      }
    }
    if (runnerMode === 'terminal' && activeProject) {
      const pkgFile = activeProject.files.find((f) => f.name === 'package.json' && f.loaded);
      if (pkgFile) {
        try {
          const parsed = JSON.parse(pkgFile.content) as { scripts?: Record<string, string> };
          if (parsed.scripts?.['build']) {
            handleRunTerminalCommand('npm run build');
            return;
          }
          if (parsed.scripts?.['start']) {
            handleRunTerminalCommand('npm start');
            return;
          }
        } catch {
          // fallback below
        }
      }
      const entryJs =
        activeProject.files.find((f) => f.name === 'index.js' || f.name === 'index.mjs') ??
        activeProject.files.find((f) => f.name.endsWith('.js') || f.name.endsWith('.mjs'));
      handleRunTerminalCommand(entryJs ? `node ${entryJs.name}` : 'ls');
      return;
    }
    setConsoleEntries([]);
    setRunNonce((n) => n + 1);
    if (viewMode === 'editor') {
      setViewMode('split');
    }
  }, [runnerMode, handleRunPython, activeProject, activeFile, handleRunTerminalCommand, viewMode]);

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

  const buildAutoCommitMessage = useCallback(() => {
    const names = [
      ...pendingChanges.upserts.map((f) => f.name),
      ...pendingChanges.deletes,
    ];
    if (names.length === 1) {
      return `Update ${names[0]}`;
    }
    if (names.length <= 3) {
      return `Update ${names.join(', ')}`;
    }
    return `Update ${names.length} files from iPad IDE`;
  }, [pendingChanges]);

  const pushChangesToGitHub = useCallback(
    async (options?: {
      customMessage?: string;
      targetBranch?: string;
      silent?: boolean;
    }): Promise<boolean> => {
      if (!activeProject?.github || pendingChanges.total === 0 || saving) return false;

      const { owner, repo } = activeProject.github;
      const branch = options?.targetBranch || activeProject.github.branch;
      const upsertsSnapshot = pendingChanges.upserts.map((f) => ({
        path: f.name,
        content: f.content,
      }));
      const deletesSnapshot = [...pendingChanges.deletes];
      const pushedContentByPath = new Map(upsertsSnapshot.map((u) => [u.path, u.content]));
      const pushedDeletesSet = new Set(deletesSnapshot);

      setSaving(true);
      setSaveError(null);
      if (!options?.silent) setSaveErrorToast(null);
      try {
        const message =
          (options?.customMessage ?? buildAutoCommitMessage()).trim() || 'Update from iPad IDE';
        const res = await fetch(
          `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commit`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...getAuthHeaders(),
            },
            body: JSON.stringify({
              branch,
              message,
              upserts: upsertsSnapshot,
              deletes: deletesSnapshot,
            }),
          }
        );

        const data = (await res.json()) as {
          ok?: boolean;
          commitSha?: string;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to commit and push changes');
        }

        // Only mark the exact pushed file snapshots as synced so concurrent edits stay queued
        setActiveProject((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            deletedPaths: prev.deletedPaths.filter((p) => !pushedDeletesSet.has(p)),
            files: prev.files.map((f) => {
              const pushedContent = pushedContentByPath.get(f.name);
              if (pushedContent !== undefined) {
                return {
                  ...f,
                  isNew: false,
                  originalContent: pushedContent,
                };
              }
              return f;
            }),
          };
        });
        setSaveModalOpen(false);
        const shortSha = data.commitSha ? ` · ${data.commitSha.slice(0, 7)}` : '';
        setSaveSuccessNotice(`Synced to ${owner}/${repo} (${branch})${shortSha}`);
        window.setTimeout(() => setSaveSuccessNotice(null), 4000);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Sync failed';
        setSaveError(msg);
        setSaveErrorToast(msg);
        window.setTimeout(() => setSaveErrorToast(null), 6000);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [activeProject, buildAutoCommitMessage, getAuthHeaders, pendingChanges, saving]
  );

  // Debounced Auto-Sync: automatically commits & pushes edits to the active GitHub branch
  const pendingSignature = useMemo(() => {
    if (!activeProject?.github || pendingChanges.total === 0) return '';
    const uSig = pendingChanges.upserts.map((f) => `${f.name}:${f.updatedAt}:${f.content.length}`).join('|');
    const dSig = pendingChanges.deletes.join('|');
    return `${activeProject.github.fullName}@${activeProject.github.branch}::${uSig}::${dSig}`;
  }, [activeProject?.github, pendingChanges]);

  useEffect(() => {
    if (autoSyncTimerRef.current !== null) {
      window.clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = null;
    }

    if (!autoSyncEnabled || !activeProject?.github || pendingChanges.total === 0 || saving || saveModalOpen) {
      return;
    }

    // Avoid infinite retry loop if the exact same change signature just failed
    if (pendingSignature && pendingSignature === lastAutoSyncSignatureRef.current) {
      return;
    }

    autoSyncTimerRef.current = window.setTimeout(() => {
      lastAutoSyncSignatureRef.current = pendingSignature;
      void pushChangesToGitHub({ silent: true });
    }, 2500);

    return () => {
      if (autoSyncTimerRef.current !== null) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
    };
  }, [
    autoSyncEnabled,
    activeProject?.github,
    pendingChanges.total,
    pendingSignature,
    pushChangesToGitHub,
    saveModalOpen,
    saving,
  ]);

  // Global Cmd/Ctrl+Enter to run, Cmd/Ctrl+S to immediately Commit & Push (or Run in local workspace)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeProject) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        handleRun();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (activeProject.github) {
          if (pendingChanges.total > 0) {
            void pushChangesToGitHub();
          }
        } else {
          handleRun();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProject, handleRun, pendingChanges.total, pushChangesToGitHub]);

  const fetchFileContent = useCallback(
    async (owner: string, repo: string, branch: string, filePath: string): Promise<string> => {
      const res = await fetch(
        `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/file?path=${encodeURIComponent(filePath)}&ref=${encodeURIComponent(branch)}`,
        { headers: getAuthHeaders() }
      );
      if (!res.ok) {
        throw new Error(`Failed to fetch ${filePath}`);
      }
      const data = (await res.json()) as { content: string };
      return data.content;
    },
    [getAuthHeaders]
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
      { headers: getAuthHeaders() }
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
      'package.json',
      'vite.config.ts',
      'vite.config.js',
      'index.html',
      'src/App.tsx',
      'src/App.jsx',
      'src/main.tsx',
      'src/main.jsx',
      'index.js',
      'styles.css',
      'style.css',
      'app.js',
      'main.py',
      'app.py',
      'requirements.txt',
      'README.md',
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

    // Preload up to 16 key project files so npm/vite builds have full source files on disk
    const preloadTargets = files.slice(0, 16);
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
      files.find((f) => f.name === 'src/App.tsx' || f.name === 'src/App.jsx') ??
      files.find((f) => f.name === 'index.js') ??
      files.find((f) => f.name === 'index.html') ??
      files.find((f) => f.name === 'main.py' || f.name === 'app.py') ??
      files.find((f) => f.name === 'package.json') ??
      files.find((f) => f.name === 'README.md') ??
      files[0];

    const initialTabs = files
      .filter((f) => priorityNames.has(f.name))
      .slice(0, 4)
      .map((f) => f.id);

    if (initialFile && !initialTabs.includes(initialFile.id)) {
      initialTabs.unshift(initialFile.id);
    }

    const hasPackageJson = files.some((f) => f.name === 'package.json');
    const hasHtml = files.some((f) => f.language === 'html');
    const firstPy =
      files.find((f) => f.name === 'main.py') ??
      files.find((f) => f.name === 'app.py') ??
      files.find((f) => f.language === 'python');

    resetWorkspaceSession();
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
    setPythonOutputEntries([]);
    setPythonLastDurationMs(null);
    if (hasPackageJson) {
      setRunnerMode('terminal');
    } else if (firstPy && !hasHtml) {
      setRunnerMode('python');
      setPythonEntryFile(firstPy.name);
    } else {
      setRunnerMode('web');
    }
    setRunNonce((n) => n + 1);
  };

  const handleCreateRepo = async (params: {
    name: string;
    description: string;
    isPrivate: boolean;
    starterTemplate: StarterTemplateKind;
  }) => {
    const templateFiles =
      params.starterTemplate === 'react-vite'
        ? createStarterReactViteTemplateFiles(params.name)
        : params.starterTemplate === 'node'
          ? createStarterNodeTemplateFiles(params.name)
          : params.starterTemplate === 'web'
            ? createStarterWebTemplateFiles(params.name)
            : params.starterTemplate === 'python'
              ? createStarterPythonTemplateFiles(params.name)
              : [];

    const res = await fetch('/api/github/repos', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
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

  const handleDisconnect = () => {
    disconnectGitHub();
    if (activeProject?.github) {
      resetWorkspaceSession();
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
    const lang = inferLanguage(name);
    if (lang === 'python') {
      setRunnerMode('python');
      setPythonEntryFile(name);
    }
    setActiveProject((prev) => {
      if (!prev) return prev;
      if (prev.files.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
        return prev;
      }
      const now = Date.now();
      const newFile: IdeFile = {
        id: `f-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        language: lang,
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
    await pushChangesToGitHub({ customMessage: commitMessage });
  };

  const handleCreateAndPushBranch = useCallback(
    async (newBranch: string, sourceBranch: string) => {
      if (!activeProject?.github) return;
      const { owner, repo, branch: currentBranch } = activeProject.github;

      const res = await fetch(
        `/api/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          body: JSON.stringify({ newBranch, sourceBranch }),
        }
      );
      const data = (await res.json()) as { ok?: boolean; branch?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create branch on GitHub');
      }

      const createdBranch = data.branch || newBranch;

      // If cloning from the current branch, stay on the current workspace and push any local updates straight to the new branch
      if (sourceBranch === currentBranch) {
        setActiveProject((prev) =>
          prev && prev.github
            ? { ...prev, github: { ...prev.github, branch: createdBranch } }
            : prev
        );
        if (pendingChanges.total > 0) {
          await pushChangesToGitHub({
            targetBranch: createdBranch,
            customMessage: buildAutoCommitMessage(),
          });
        } else {
          setSaveSuccessNotice(`Created & synced branch ${createdBranch} on ${owner}/${repo}`);
          window.setTimeout(() => setSaveSuccessNotice(null), 4000);
        }
      } else {
        // Cloning a different branch: switch workspace to the new branch on GitHub
        await handleImportRepo(owner, repo, createdBranch);
        setSaveSuccessNotice(`Created & synced branch ${createdBranch} from ${sourceBranch}`);
        window.setTimeout(() => setSaveSuccessNotice(null), 4000);
      }
    },
    [activeProject, buildAutoCommitMessage, getAuthHeaders, pendingChanges.total, pushChangesToGitHub]
  );

  const handleSwitchBranch = useCallback(
    async (targetBranch: string) => {
      if (!activeProject?.github) return;
      const { owner, repo } = activeProject.github;
      if (pendingChanges.total > 0) {
        const pushed = await pushChangesToGitHub();
        if (!pushed) {
          throw new Error('Could not sync current branch changes before switching.');
        }
      }
      await handleImportRepo(owner, repo, targetBranch);
      setSaveSuccessNotice(`Switched to ${owner}/${repo} (${targetBranch})`);
      window.setTimeout(() => setSaveSuccessNotice(null), 3500);
    },
    [activeProject, pendingChanges.total, pushChangesToGitHub]
  );

  const handlePullLatest = useCallback(async () => {
    if (!activeProject?.github) return;
    const { owner, repo, branch } = activeProject.github;
    if (pendingChanges.total > 0) {
      await pushChangesToGitHub();
    }
    await handleImportRepo(owner, repo, branch);
    setSaveSuccessNotice(`Pulled latest from ${owner}/${repo} (${branch})`);
    window.setTimeout(() => setSaveSuccessNotice(null), 3500);
  }, [activeProject, pendingChanges.total, pushChangesToGitHub]);

  const handleOpenAiAssistant = useCallback(() => {
    setRunnerMode('ai');
    if (viewMode === 'editor') {
      setViewMode('split');
    }
  }, [viewMode]);

  const handleInsertAiCodeAtCursor = useCallback((code: string) => {
    setInsertSnippetRequest({ text: code, nonce: Date.now() });
    if (viewMode === 'preview') {
      setViewMode('split');
    }
  }, [viewMode]);

  const handleReplaceActiveFileWithAiCode = useCallback(
    (code: string) => {
      if (!activeFile) return;
      handleChangeContent(activeFile.id, code);
      if (viewMode === 'preview') {
        setViewMode('split');
      }
    },
    [activeFile, viewMode]
  );

  const handleCreateFileWithAiCode = useCallback(
    (name: string, content: string) => {
      const cleaned = name.trim().replace(/^\/+/, '');
      if (!cleaned) return;
      const lang = inferLanguage(cleaned);
      setActiveProject((prev) => {
        if (!prev) return prev;
        const now = Date.now();
        const existing = prev.files.find(
          (f) => f.name.toLowerCase() === cleaned.toLowerCase()
        );
        if (existing) {
          return {
            ...prev,
            activeFileId: existing.id,
            openFileIds: prev.openFileIds.includes(existing.id)
              ? prev.openFileIds
              : [...prev.openFileIds, existing.id],
            files: prev.files.map((f) =>
              f.id === existing.id
                ? {
                    ...f,
                    content,
                    loaded: true,
                    isNew: f.originalContent === undefined ? true : f.isNew,
                    updatedAt: now,
                  }
                : f
            ),
            updatedAt: now,
          };
        }
        const newFile: IdeFile = {
          id: `f-ai-${now}-${Math.random().toString(36).slice(2, 6)}`,
          name: cleaned,
          language: lang,
          content,
          loaded: true,
          isNew: true,
          updatedAt: now,
        };
        return {
          ...prev,
          files: [...prev.files, newFile],
          openFileIds: [...prev.openFileIds, newFile.id],
          activeFileId: newFile.id,
          deletedPaths: prev.deletedPaths.filter((p) => p !== cleaned),
          updatedAt: now,
        };
      });
      if (viewMode === 'preview') {
        setViewMode('split');
      }
    },
    [viewMode]
  );

  const isTopRunBusy =
    (runnerMode === 'python' && (pythonStatus === 'loading' || pythonStatus === 'running')) ||
    (runnerMode === 'terminal' && terminalRunning);

  const handleTopStop = () => {
    if (runnerMode === 'python') {
      handleStopPython();
    } else if (runnerMode === 'terminal') {
      handleStopTerminalCommand();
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
                {activeProject.github && (
                  <GitHubBranchMenu
                    owner={activeProject.github.owner}
                    repo={activeProject.github.repo}
                    currentBranch={activeProject.github.branch}
                    pendingCount={pendingChanges.total}
                    saving={saving}
                    autoSyncEnabled={autoSyncEnabled}
                    onToggleAutoSync={setAutoSyncEnabled}
                    getAuthHeaders={getAuthHeaders}
                    onSwitchBranch={handleSwitchBranch}
                    onCreateAndPushBranch={handleCreateAndPushBranch}
                    onPullLatest={handlePullLatest}
                  />
                )}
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
              <span className="hidden sm:inline">Output</span>
            </button>
          </div>
        )}

        {/* Right Actions: GitHub PAT, Save (Commit & Push), Install PWA, Theme, Run */}
        <div className="flex items-center gap-2 shrink-0">
          {!connected ? (
            <button
              type="button"
              disabled={connecting}
              onClick={() => requestGitHubAction(null)}
              className="min-h-[38px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 disabled:opacity-60 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              {connecting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <KeyRound className="w-3.5 h-3.5" />
              )}
              <span>{connecting ? 'Verifying...' : 'GitHub PAT'}</span>
            </button>
          ) : (
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              {user && <span className="font-medium">@{user.login}</span>}
              <button
                type="button"
                onClick={handleDisconnect}
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                title="Clear GitHub PAT from browser memory"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            </div>
          )}

          {activeProject?.github && (
            <div className="inline-flex items-center shrink-0">
              <button
                type="button"
                disabled={pendingChanges.total === 0 || saving}
                onClick={() => void pushChangesToGitHub()}
                className="min-h-[38px] px-3.5 rounded-l-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                title={
                  pendingChanges.total > 0
                    ? `Push ${pendingChanges.total} change(s) to ${activeProject.github.fullName} (${activeProject.github.branch})`
                    : `All changes synced to ${activeProject.github.fullName} (${activeProject.github.branch})`
                }
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : pendingChanges.total === 0 ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5" />
                )}
                <span>
                  {saving ? 'Syncing...' : pendingChanges.total === 0 ? 'Synced' : 'Save & Push'}
                </span>
                {pendingChanges.total > 0 && !saving && (
                  <span className="font-mono tabular-nums">{pendingChanges.total}</span>
                )}
              </button>
              <button
                type="button"
                disabled={pendingChanges.total === 0 || saving}
                onClick={() => {
                  setSaveError(null);
                  setCommitMessage(buildAutoCommitMessage());
                  setSaveModalOpen(true);
                }}
                className="min-h-[38px] px-2 rounded-r-lg border-l border-emerald-700/50 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:border-slate-300 dark:disabled:border-slate-700 disabled:text-slate-400 dark:disabled:text-slate-500 text-white inline-flex items-center justify-center transition-colors shrink-0"
                title="Commit & push with custom commit message"
                aria-label="Commit with custom message"
              >
                <MessageSquare className="w-3.5 h-3.5" />
              </button>
            </div>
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

          {activeProject &&
            (isTopRunBusy ? (
              <button
                type="button"
                onClick={handleTopStop}
                className="min-h-[38px] px-3.5 sm:px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRun}
                className="min-h-[38px] px-3.5 sm:px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run</span>
              </button>
            ))}
        </div>
      </header>

      {/* Main IDE Layout: Project Tree Sidebar + Welcome Screen OR Active Editor/Output */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {sidebarOpen && (
          <div className="absolute md:static inset-y-0 left-0 z-20 h-full shadow-lg md:shadow-none">
            <FileSidebar
              project={activeProject}
              onRequestImportRepo={() => requestGitHubAction('import')}
              onRequestCreateRepo={() => requestGitHubAction('create')}
              onSelectFile={handleSelectFile}
              onCreateFile={handleCreateFile}
              onRenameFile={handleRenameFile}
              onDeleteFile={handleDeleteFile}
              onExportProject={handleExportProject}
              onCloseProject={() => {
                resetWorkspaceSession();
                setActiveProject(null);
              }}
            />
          </div>
        )}

        {!activeProject ? (
          <WelcomeScreen
            connected={connected}
            connecting={connecting}
            user={user}
            authError={authError}
            onSavePatToken={(pat, remember) => connectWithToken(pat, null, remember)}
            onDisconnectGitHub={handleDisconnect}
            onImportRepo={() => requestGitHubAction('import')}
            onCreateRepo={() => requestGitHubAction('create')}
            onOpenReactViteScratchpad={() => {
              resetWorkspaceSession();
              setActiveProject(createReactViteScratchpadProject());
              setRunnerMode('terminal');
            }}
            onOpenNodeScratchpad={() => {
              resetWorkspaceSession();
              setActiveProject(createNodeScratchpadProject());
              setRunnerMode('terminal');
            }}
            onOpenScratchpad={() => {
              resetWorkspaceSession();
              setActiveProject(createLocalScratchpadProject());
              setRunnerMode('web');
              setConsoleEntries([]);
              setRunNonce((n) => n + 1);
            }}
            onOpenPythonScratchpad={() => {
              resetWorkspaceSession();
              setActiveProject(createPythonScratchpadProject());
              setRunnerMode('python');
              setPythonEntryFile('main.py');
              setPythonOutputEntries([]);
              setPythonLastDurationMs(null);
            }}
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
                insertSnippetRequest={insertSnippetRequest}
                aiProvider={aiProvider}
                aiApiKeys={aiApiKeys}
                aiAutocompleteEnabled={aiAutocompleteEnabled}
                onOpenAiAssistant={handleOpenAiAssistant}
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
                projectName={activeProject.name}
                workspaceSessionId={workspaceSessionId}
                files={activeProject.files}
                runNonce={runNonce}
                runnerMode={runnerMode}
                onChangeRunnerMode={setRunnerMode}
                useProductionPreview={useProductionPreview}
                onToggleProductionPreview={setUseProductionPreview}
                onRun={handleRun}
                consoleEntries={consoleEntries}
                onClearConsole={() => setConsoleEntries([])}
                terminalEntries={terminalEntries}
                terminalRunning={terminalRunning}
                buildOutput={buildOutput}
                onRunTerminalCommand={handleRunTerminalCommand}
                onStopTerminalCommand={handleStopTerminalCommand}
                onClearTerminal={() => setTerminalEntries([])}
                pythonEntryFile={pythonEntryFile}
                onChangePythonEntryFile={setPythonEntryFile}
                pythonStatus={pythonStatus}
                pythonStatusMessage={pythonStatusMessage}
                pythonOutputEntries={pythonOutputEntries}
                pythonStdin={pythonStdin}
                onChangePythonStdin={setPythonStdin}
                pythonLastDurationMs={pythonLastDurationMs}
                onRunPython={handleRunPython}
                onStopPython={handleStopPython}
                onClearPythonOutput={() => {
                  setPythonOutputEntries([]);
                  setPythonLastDurationMs(null);
                }}
                onEvalPythonRepl={handleEvalPythonRepl}
                onInstallPythonPackage={handleInstallPythonPackage}
                activeFile={activeFile}
                aiProvider={aiProvider}
                onChangeAiProvider={setAiProvider}
                aiProviderStatus={aiProviderStatus}
                aiApiKeys={aiApiKeys}
                onUpdateAiApiKey={handleUpdateAiApiKey}
                aiAutocompleteEnabled={aiAutocompleteEnabled}
                onToggleAiAutocomplete={setAiAutocompleteEnabled}
                onInsertAiCodeAtCursor={handleInsertAiCodeAtCursor}
                onReplaceActiveFileWithAiCode={handleReplaceActiveFileWithAiCode}
                onCreateFileWithAiCode={handleCreateFileWithAiCode}
              />
            )}
          </main>
        )}
      </div>

      {/* GitHub PAT / Create / Import Modals */}
      <GitHubModals
        mode={githubModalMode}
        connecting={connecting}
        authError={authError}
        getAuthHeaders={getAuthHeaders}
        onClose={() => {
          pendingAuthIntentRef.current = null;
          setGithubModalMode('none');
        }}
        onConnectToken={handleConnectToken}
        onCreateRepo={handleCreateRepo}
        onImportRepo={handleImportRepo}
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

      {/* Save Confirmation / Error Toasts */}
      {saveSuccessNotice && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950 px-3.5 py-2.5 text-xs font-medium text-emerald-900 dark:text-emerald-100 shadow-lg"
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>{saveSuccessNotice}</span>
        </div>
      )}

      {saveErrorToast && !saveModalOpen && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-50 max-w-md flex items-center gap-2 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950 px-3.5 py-2.5 text-xs font-medium text-red-900 dark:text-red-100 shadow-lg"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{saveErrorToast}</span>
          <button
            type="button"
            onClick={() => setSaveErrorToast(null)}
            className="p-0.5 text-red-600 dark:text-red-400"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}

export default App;
