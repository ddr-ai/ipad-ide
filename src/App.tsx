import { useEffect, useMemo, useState } from 'react';
import { PanelLeft, Play, Moon, Sun, Columns2, Code2, Eye } from 'lucide-react';
import {
  ConsoleEntry,
  IdeFile,
  IdeProject,
  ThemeMode,
  ViewMode,
  inferLanguage,
} from './types/ide';
import { createStarterProjects } from './data/templates';
import { FileSidebar } from './components/FileSidebar';
import { CodeEditor } from './components/CodeEditor';
import { PreviewConsole } from './components/PreviewConsole';

const STORAGE_PROJECTS_KEY = 'ipad-ide:projects:v1';
const STORAGE_ACTIVE_PROJECT_KEY = 'ipad-ide:active-project:v1';
const STORAGE_THEME_KEY = 'ipad-ide:theme:v1';

function loadInitialProjects(): IdeProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_PROJECTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback to starter projects
  }
  return createStarterProjects();
}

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
  const [projects, setProjects] = useState<IdeProject[]>(loadInitialProjects);
  const [activeProjectId, setActiveProjectId] = useState<string>(() => {
    const stored = localStorage.getItem(STORAGE_ACTIVE_PROJECT_KEY);
    return stored || projects[0].id;
  });
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'editor' : 'split'
  );
  const [runNonce, setRunNonce] = useState(1);
  const [consoleEntries, setConsoleEntries] = useState<ConsoleEntry[]>([]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );

  const activeFile = useMemo(
    () =>
      activeProject.files.find((f) => f.id === activeProject.activeFileId) ??
      activeProject.files[0],
    [activeProject]
  );

  const openFiles = useMemo(() => {
    const byId = new Map(activeProject.files.map((f) => [f.id, f]));
    const resolved = activeProject.openFileIds
      .map((id) => byId.get(id))
      .filter((f): f is IdeFile => Boolean(f));
    if (resolved.length === 0 && activeFile) return [activeFile];
    return resolved;
  }, [activeProject, activeFile]);

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // Ignore storage error
    }
  }, [theme]);

  // Persist projects and active project ID
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(projects));
      localStorage.setItem(STORAGE_ACTIVE_PROJECT_KEY, activeProject.id);
    } catch {
      // Ignore quota errors
    }
  }, [projects, activeProject.id]);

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

  // Global Cmd/Ctrl+Enter or Cmd/Ctrl+S to run preview
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's')) {
        e.preventDefault();
        handleRun();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleRun = () => {
    setConsoleEntries([]);
    setRunNonce((n) => n + 1);
    if (viewMode === 'editor') {
      setViewMode('split');
    }
  };

  const updateActiveProject = (updater: (project: IdeProject) => IdeProject) => {
    setProjects((prev) =>
      prev.map((project) => (project.id === activeProject.id ? updater(project) : project))
    );
  };

  const handleSelectProject = (projectId: string) => {
    setActiveProjectId(projectId);
    setConsoleEntries([]);
    setRunNonce((n) => n + 1);
  };

  const handleCreateProject = (name: string) => {
    const now = Date.now();
    const idPrefix = `p-${now}`;
    const htmlId = `${idPrefix}-html`;
    const cssId = `${idPrefix}-css`;
    const jsId = `${idPrefix}-js`;

    const newProject: IdeProject = {
      id: idPrefix,
      name,
      activeFileId: htmlId,
      openFileIds: [htmlId, cssId, jsId],
      updatedAt: now,
      files: [
        {
          id: htmlId,
          name: 'index.html',
          language: 'html',
          updatedAt: now,
          content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${name}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="container">
    <h1>${name}</h1>
    <p>Edit index.html, styles.css, and app.js to start building.</p>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
        },
        {
          id: cssId,
          name: 'styles.css',
          language: 'css',
          updatedAt: now,
          content: `body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  margin: 0;
  padding: 32px;
  background: #ffffff;
  color: #0f172a;
}

.container {
  max-width: 640px;
  margin: 0 auto;
}`,
        },
        {
          id: jsId,
          name: 'app.js',
          language: 'javascript',
          updatedAt: now,
          content: `console.log('${name} ready');`,
        },
      ],
    };

    setProjects((prev) => [newProject, ...prev]);
    setActiveProjectId(newProject.id);
    setConsoleEntries([]);
    setRunNonce((n) => n + 1);
  };

  const handleDeleteProject = (projectId: string) => {
    if (projects.length <= 1) return;
    const remaining = projects.filter((p) => p.id !== projectId);
    setProjects(remaining);
    if (activeProject.id === projectId) {
      setActiveProjectId(remaining[0].id);
    }
  };

  const handleSelectFile = (fileId: string) => {
    updateActiveProject((project) => ({
      ...project,
      activeFileId: fileId,
      openFileIds: project.openFileIds.includes(fileId)
        ? project.openFileIds
        : [...project.openFileIds, fileId],
    }));
    if (viewMode === 'preview') {
      setViewMode('split');
    }
  };

  const handleCloseTab = (fileId: string) => {
    updateActiveProject((project) => {
      if (project.openFileIds.length <= 1) return project;
      const nextOpen = project.openFileIds.filter((id) => id !== fileId);
      const nextActive =
        project.activeFileId === fileId ? nextOpen[nextOpen.length - 1] : project.activeFileId;
      return {
        ...project,
        openFileIds: nextOpen,
        activeFileId: nextActive,
      };
    });
  };

  const handleCreateFile = (name: string) => {
    if (activeProject.files.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
      return;
    }
    const now = Date.now();
    const newFile: IdeFile = {
      id: `f-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      language: inferLanguage(name),
      content: '',
      updatedAt: now,
    };
    updateActiveProject((project) => ({
      ...project,
      files: [...project.files, newFile],
      openFileIds: [...project.openFileIds, newFile.id],
      activeFileId: newFile.id,
      updatedAt: now,
    }));
  };

  const handleRenameFile = (fileId: string, newName: string) => {
    updateActiveProject((project) => ({
      ...project,
      files: project.files.map((f) =>
        f.id === fileId
          ? { ...f, name: newName, language: inferLanguage(newName), updatedAt: Date.now() }
          : f
      ),
    }));
  };

  const handleDeleteFile = (fileId: string) => {
    if (activeProject.files.length <= 1) return;
    updateActiveProject((project) => {
      const nextFiles = project.files.filter((f) => f.id !== fileId);
      const nextOpen = project.openFileIds.filter((id) => id !== fileId);
      const nextActive =
        project.activeFileId === fileId
          ? nextOpen[0] ?? nextFiles[0].id
          : project.activeFileId;
      return {
        ...project,
        files: nextFiles,
        openFileIds: nextOpen.length > 0 ? nextOpen : [nextFiles[0].id],
        activeFileId: nextActive,
      };
    });
  };

  const handleChangeContent = (fileId: string, content: string) => {
    updateActiveProject((project) => ({
      ...project,
      updatedAt: Date.now(),
      files: project.files.map((f) =>
        f.id === fileId ? { ...f, content, updatedAt: Date.now() } : f
      ),
    }));
  };

  const handleExportProject = () => {
    const payload = JSON.stringify(activeProject, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleResetWorkspace = () => {
    const starters = createStarterProjects();
    setProjects(starters);
    setActiveProjectId(starters[0].id);
    setConsoleEntries([]);
    setRunNonce((n) => n + 1);
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Workspace Top Bar */}
      <header className="h-13 shrink-0 px-3 sm:px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((prev) => !prev)}
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Toggle sidebar"
            title="Toggle sidebar"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 min-w-0 text-sm">
            <span className="font-semibold tracking-tight whitespace-nowrap shrink-0">
              iPad IDE
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              /
            </span>
            <span className="text-slate-600 dark:text-slate-300 truncate font-medium">
              {activeProject.name}
            </span>
          </div>
        </div>

        {/* View Mode Switcher */}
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

        {/* Theme & Run Action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleRun}
            className="min-h-[38px] px-3.5 sm:px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Run</span>
          </button>
        </div>
      </header>

      {/* Main IDE Workspace */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {sidebarOpen && (
          <div className="absolute md:static inset-y-0 left-0 z-20 h-full shadow-lg md:shadow-none">
            <FileSidebar
              projects={projects}
              activeProject={activeProject}
              onSelectProject={handleSelectProject}
              onCreateProject={handleCreateProject}
              onDeleteProject={handleDeleteProject}
              onSelectFile={handleSelectFile}
              onCreateFile={handleCreateFile}
              onRenameFile={handleRenameFile}
              onDeleteFile={handleDeleteFile}
              onExportProject={handleExportProject}
              onResetWorkspace={handleResetWorkspace}
            />
          </div>
        )}

        <main className="flex-1 min-w-0 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {viewMode !== 'preview' && (
            <CodeEditor
              file={activeFile}
              openFiles={openFiles}
              activeFileId={activeProject.activeFileId}
              onSelectTab={handleSelectFile}
              onCloseTab={handleCloseTab}
              onChangeContent={handleChangeContent}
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
      </div>
    </div>
  );
}

export default App;
