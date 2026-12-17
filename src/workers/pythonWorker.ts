/// <reference lib="webworker" />

interface WorkspaceFilePayload {
  name: string;
  content: string;
}

type WorkerIncomingMessage =
  | {
      type: 'run';
      id: number;
      files: WorkspaceFilePayload[];
      entryFile: string;
      stdin: string;
    }
  | {
      type: 'eval';
      id: number;
      code: string;
    }
  | {
      type: 'install';
      id: number;
      packageName: string;
    };

interface PyodideInstance {
  FS: {
    mkdirTree: (path: string) => void;
    writeFile: (path: string, data: string, opts?: { encoding: string }) => void;
    readdir: (path: string) => string[];
    stat: (path: string) => { mode: number };
    isDir: (mode: number) => boolean;
    unlink: (path: string) => void;
    rmdir: (path: string) => void;
    analyzePath: (path: string) => { exists: boolean };
  };
  runPythonAsync: (code: string) => Promise<unknown>;
  loadPackagesFromImports: (
    code: string,
    options?: {
      messageCallback?: (msg: string) => void;
      errorCallback?: (msg: string) => void;
    }
  ) => Promise<void>;
  loadPackage: (
    names: string | string[],
    options?: {
      messageCallback?: (msg: string) => void;
      errorCallback?: (msg: string) => void;
    }
  ) => Promise<void>;
  setStdout: (options: { batched: (msg: string) => void }) => void;
  setStderr: (options: { batched: (msg: string) => void }) => void;
  globals: {
    get: (name: string) => unknown;
    set: (name: string, value: unknown) => void;
  };
  pyimport: (name: string) => unknown;
}

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.4/full/';
const PYODIDE_MODULE_URL = `${PYODIDE_INDEX_URL}pyodide.mjs`;
const WORKSPACE_ROOT = '/workspace';

let pyodidePromise: Promise<PyodideInstance> | null = null;
let pyodideInstance: PyodideInstance | null = null;
let activeRequestId = 0;

function post(message: Record<string, unknown>) {
  self.postMessage(message);
}

async function getPyodide(): Promise<PyodideInstance> {
  if (pyodideInstance) return pyodideInstance;
  if (pyodidePromise) return pyodidePromise;

  pyodidePromise = (async () => {
    post({ type: 'status', status: 'loading', message: 'Loading Python WebAssembly runtime...' });
    const pyodideMod = (await import(/* @vite-ignore */ PYODIDE_MODULE_URL)) as {
      loadPyodide: (config: { indexURL: string }) => Promise<PyodideInstance>;
    };

    const py = await pyodideMod.loadPyodide({
      indexURL: PYODIDE_INDEX_URL,
    });

    py.setStdout({
      batched: (text: string) => {
        post({ type: 'stdout', id: activeRequestId, text });
      },
    });

    py.setStderr({
      batched: (text: string) => {
        post({ type: 'stderr', id: activeRequestId, text });
      },
    });

    // Bootstrap workspace directory and plot/execution helpers once
    py.FS.mkdirTree(WORKSPACE_ROOT);
    await py.runPythonAsync(`
import os, sys, io, base64, importlib, traceback

if "${WORKSPACE_ROOT}" not in sys.path:
    sys.path.insert(0, "${WORKSPACE_ROOT}")
os.chdir("${WORKSPACE_ROOT}")

__ipad_ide_plots__ = []

def __ipad_ide_capture_plots__():
    plots = []
    if "matplotlib.pyplot" in sys.modules:
        try:
            import matplotlib.pyplot as plt
            for fig_num in list(plt.get_fignums()):
                fig = plt.figure(fig_num)
                buf = io.BytesIO()
                fig.savefig(buf, format="png", dpi=144, bbox_inches="tight", facecolor="white")
                buf.seek(0)
                plots.append("data:image/png;base64," + base64.b64encode(buf.read()).decode("ascii"))
            plt.close("all")
        except Exception:
            pass
    if __ipad_ide_plots__:
        plots.extend(__ipad_ide_plots__)
        __ipad_ide_plots__.clear()
    return plots

def __ipad_ide_hook_matplotlib__():
    if "matplotlib" in sys.modules:
        try:
            import matplotlib
            matplotlib.use("Agg")
        except Exception:
            pass
    if "matplotlib.pyplot" in sys.modules:
        try:
            import matplotlib.pyplot as plt
            if not getattr(plt.show, "_ipad_ide_hooked", False):
                def _custom_show(*args, **kwargs):
                    for fig_num in list(plt.get_fignums()):
                        fig = plt.figure(fig_num)
                        buf = io.BytesIO()
                        fig.savefig(buf, format="png", dpi=144, bbox_inches="tight", facecolor="white")
                        buf.seek(0)
                        __ipad_ide_plots__.append("data:image/png;base64," + base64.b64encode(buf.read()).decode("ascii"))
                    plt.close("all")
                _custom_show._ipad_ide_hooked = True
                plt.show = _custom_show
        except Exception:
            pass
`);

    pyodideInstance = py;
    post({ type: 'status', status: 'ready', message: 'Python 3.12 (Pyodide) ready' });
    return py;
  })();

  try {
    return await pyodidePromise;
  } catch (err) {
    pyodidePromise = null;
    throw err;
  }
}

function clearDirectory(fs: PyodideInstance['FS'], dirPath: string) {
  if (!fs.analyzePath(dirPath).exists) return;
  for (const entry of fs.readdir(dirPath)) {
    if (entry === '.' || entry === '..') continue;
    const full = `${dirPath}/${entry}`;
    const stat = fs.stat(full);
    if (fs.isDir(stat.mode)) {
      clearDirectory(fs, full);
      fs.rmdir(full);
    } else {
      fs.unlink(full);
    }
  }
}

function normalizeSafeWorkspacePath(fileName: string): string | null {
  const cleaned = fileName.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length === 0 || parts.some((p) => p === '.' || p === '..')) return null;
  return `${WORKSPACE_ROOT}/${parts.join('/')}`;
}

function syncWorkspaceFiles(py: PyodideInstance, files: WorkspaceFilePayload[]) {
  py.FS.mkdirTree(WORKSPACE_ROOT);
  clearDirectory(py.FS, WORKSPACE_ROOT);

  for (const file of files) {
    const fullPath = normalizeSafeWorkspacePath(file.name);
    if (!fullPath) continue;
    const slashIdx = fullPath.lastIndexOf('/');
    const parentDir = fullPath.slice(0, slashIdx);
    if (parentDir && parentDir !== WORKSPACE_ROOT) {
      py.FS.mkdirTree(parentDir);
    }
    py.FS.writeFile(fullPath, file.content, { encoding: 'utf8' });
  }
}

async function emitCapturedPlots(py: PyodideInstance, reqId: number) {
  try {
    const rawPlots = (await py.runPythonAsync('__ipad_ide_capture_plots__()')) as {
      toJs?: () => string[];
      destroy?: () => void;
    };
    const list =
      rawPlots && typeof rawPlots.toJs === 'function'
        ? rawPlots.toJs()
        : Array.isArray(rawPlots)
          ? (rawPlots as string[])
          : [];
    if (rawPlots && typeof rawPlots.destroy === 'function') {
      rawPlots.destroy();
    }
    for (const dataUrl of list) {
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
        post({ type: 'plot', id: reqId, dataUrl });
      }
    }
  } catch {
    // Non-fatal if plot capture fails
  }
}

async function handleRun(msg: Extract<WorkerIncomingMessage, { type: 'run' }>) {
  activeRequestId = msg.id;
  const startedAt = performance.now();

  try {
    const py = await getPyodide();
    post({ type: 'status', status: 'running', message: `Running ${msg.entryFile}...` });

    syncWorkspaceFiles(py, msg.files);

    const entryTarget =
      msg.files.find((f) => f.name === msg.entryFile) ??
      msg.files.find((f) => f.name.endsWith('.py'));

    if (!entryTarget) {
      post({
        type: 'stderr',
        id: msg.id,
        text: 'No Python (.py) file found in the current project.',
      });
      post({
        type: 'done',
        id: msg.id,
        ok: false,
        durationMs: Math.round(performance.now() - startedAt),
      });
      return;
    }

    // Auto-load Pyodide-bundled packages referenced across workspace Python files
    const combinedPythonSource = msg.files
      .filter((f) => f.name.toLowerCase().endsWith('.py'))
      .map((f) => f.content)
      .join('\n\n');

    if (combinedPythonSource.trim()) {
      try {
        await py.loadPackagesFromImports(combinedPythonSource, {
          messageCallback: (info: string) => {
            if (info.startsWith('Loading ')) {
              post({ type: 'info', id: msg.id, text: info });
            }
          },
        });
      } catch {
        // Let Python raise standard ModuleNotFoundError if a package isn't built-in
      }
    }

    const entryFullPath = normalizeSafeWorkspacePath(entryTarget.name);
    if (!entryFullPath) {
      throw new Error(`Invalid entry file path: ${entryTarget.name}`);
    }

    // Clear stale local modules from sys.modules, set stdin, and run entry file cleanly
    py.globals.set('__ipad_ide_entry_path__', entryFullPath);
    py.globals.set('__ipad_ide_stdin__', msg.stdin || '');

    await py.runPythonAsync(`
import os, sys, io, importlib, runpy, builtins

os.chdir("${WORKSPACE_ROOT}")
if "${WORKSPACE_ROOT}" not in sys.path:
    sys.path.insert(0, "${WORKSPACE_ROOT}")

# Evict previously imported workspace modules so edits are picked up immediately
for _mod_name, _mod in list(sys.modules.items()):
    _mod_file = getattr(_mod, "__file__", None)
    if isinstance(_mod_file, str) and _mod_file.startswith("${WORKSPACE_ROOT}"):
        del sys.modules[_mod_name]

importlib.invalidate_caches()
__ipad_ide_plots__.clear()

# Prepare matplotlib Agg backend if loaded
if "matplotlib" in sys.modules:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    __ipad_ide_hook_matplotlib__()

# Configure stdin from Stdin panel
_stdin_buffer = io.StringIO(__ipad_ide_stdin__)
sys.stdin = _stdin_buffer

def _ipad_ide_input(prompt=""):
    if prompt:
        print(prompt, end="", flush=True)
    line = sys.stdin.readline()
    if line == "":
        raise EOFError("input() called with no Stdin input provided. Add input lines in the Stdin box above and run again.")
    return line.rstrip("\\r\\n")

builtins.input = _ipad_ide_input

# Reset user REPL namespace to the executed script globals
__ipad_ide_namespace__ = {
    "__name__": "__main__",
    "__file__": __ipad_ide_entry_path__,
    "__package__": None,
}

with open(__ipad_ide_entry_path__, "r", encoding="utf-8") as _f:
    _source_code = _f.read()

_compiled = compile(_source_code, __ipad_ide_entry_path__, "exec")
exec(_compiled, __ipad_ide_namespace__)
__ipad_ide_hook_matplotlib__()
`);

    await emitCapturedPlots(py, msg.id);

    post({
      type: 'done',
      id: msg.id,
      ok: true,
      durationMs: Math.round(performance.now() - startedAt),
    });
    post({ type: 'status', status: 'ready', message: 'Python 3.12 (Pyodide) ready' });
  } catch (err) {
    const errText = err instanceof Error ? err.message : String(err);
    post({ type: 'stderr', id: msg.id, text: errText });
    post({
      type: 'done',
      id: msg.id,
      ok: false,
      durationMs: Math.round(performance.now() - startedAt),
    });
    post({ type: 'status', status: 'ready', message: 'Python 3.12 (Pyodide) ready' });
  }
}

async function handleInstall(msg: Extract<WorkerIncomingMessage, { type: 'install' }>) {
  activeRequestId = msg.id;
  const pkg = msg.packageName.trim();
  if (!pkg) {
    post({ type: 'done', id: msg.id, ok: false, durationMs: 0 });
    return;
  }

  const startedAt = performance.now();
  try {
    const py = await getPyodide();
    post({ type: 'status', status: 'running', message: `Installing ${pkg}...` });
    post({ type: 'info', id: msg.id, text: `Installing "${pkg}" via micropip...` });

    await py.loadPackage('micropip');
    py.globals.set('__ipad_ide_pkg_name__', pkg);
    await py.runPythonAsync(`
import micropip
await micropip.install(__ipad_ide_pkg_name__)
`);

    post({
      type: 'info',
      id: msg.id,
      text: `Installed "${pkg}" successfully.`,
    });
    post({
      type: 'done',
      id: msg.id,
      ok: true,
      durationMs: Math.round(performance.now() - startedAt),
    });
    post({ type: 'status', status: 'ready', message: 'Python 3.12 (Pyodide) ready' });
  } catch (err) {
    post({
      type: 'stderr',
      id: msg.id,
      text: err instanceof Error ? err.message : String(err),
    });
    post({
      type: 'done',
      id: msg.id,
      ok: false,
      durationMs: Math.round(performance.now() - startedAt),
    });
    post({ type: 'status', status: 'ready', message: 'Python 3.12 (Pyodide) ready' });
  }
}

async function handleEval(msg: Extract<WorkerIncomingMessage, { type: 'eval' }>) {
  activeRequestId = msg.id;
  const code = msg.code.trim();
  if (!code) {
    post({ type: 'done', id: msg.id, ok: true, durationMs: 0 });
    return;
  }

  // Convenience support for "pip install <pkg>" directly inside the REPL
  const pipMatch = code.match(/^!?pip\s+install\s+(.+)$/i);
  if (pipMatch) {
    await handleInstall({
      type: 'install',
      id: msg.id,
      packageName: pipMatch[1].trim(),
    });
    return;
  }

  const startedAt = performance.now();
  try {
    const py = await getPyodide();
    post({ type: 'status', status: 'running', message: 'Evaluating expression...' });

    try {
      await py.loadPackagesFromImports(code);
    } catch {
      // Ignore if not a known built-in package
    }

    py.globals.set('__ipad_ide_repl_code__', code);
    const resultRepr = (await py.runPythonAsync(`
if "__ipad_ide_namespace__" not in globals():
    __ipad_ide_namespace__ = {"__name__": "__main__"}

__ipad_ide_repl_result__ = None
try:
    _expr = compile(__ipad_ide_repl_code__, "<repl>", "eval")
    _val = eval(_expr, __ipad_ide_namespace__)
    if _val is not None:
        __ipad_ide_repl_result__ = repr(_val)
except SyntaxError:
    _stmt = compile(__ipad_ide_repl_code__, "<repl>", "exec")
    exec(_stmt, __ipad_ide_namespace__)

__ipad_ide_hook_matplotlib__()
__ipad_ide_repl_result__
`)) as string | null | undefined;

    if (typeof resultRepr === 'string') {
      post({ type: 'result', id: msg.id, text: resultRepr });
    }

    await emitCapturedPlots(py, msg.id);

    post({
      type: 'done',
      id: msg.id,
      ok: true,
      durationMs: Math.round(performance.now() - startedAt),
    });
    post({ type: 'status', status: 'ready', message: 'Python 3.12 (Pyodide) ready' });
  } catch (err) {
    post({
      type: 'stderr',
      id: msg.id,
      text: err instanceof Error ? err.message : String(err),
    });
    post({
      type: 'done',
      id: msg.id,
      ok: false,
      durationMs: Math.round(performance.now() - startedAt),
    });
    post({ type: 'status', status: 'ready', message: 'Python 3.12 (Pyodide) ready' });
  }
}

self.onmessage = (event: MessageEvent<WorkerIncomingMessage>) => {
  const msg = event.data;
  if (!msg) return;
  if (msg.type === 'run') {
    void handleRun(msg);
  } else if (msg.type === 'eval') {
    void handleEval(msg);
  } else if (msg.type === 'install') {
    void handleInstall(msg);
  }
};
