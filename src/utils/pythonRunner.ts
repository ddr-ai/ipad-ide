import { IdeFile } from '../types/ide';

export type PythonRuntimeStatus = 'idle' | 'loading' | 'ready' | 'running' | 'error';

export interface PythonOutputEntry {
  id: string;
  kind: 'stdout' | 'stderr' | 'info' | 'result' | 'input' | 'plot';
  text: string;
  timestamp: string;
}

interface WorkerOutboundMessage {
  type: 'status' | 'stdout' | 'stderr' | 'info' | 'result' | 'plot' | 'done';
  id?: number;
  status?: PythonRuntimeStatus;
  message?: string;
  text?: string;
  dataUrl?: string;
  ok?: boolean;
  durationMs?: number;
}

type RunnerCallbacks = {
  onStatus?: (status: PythonRuntimeStatus, message: string) => void;
  onOutput?: (entry: PythonOutputEntry) => void;
  onDone?: (ok: boolean, durationMs: number) => void;
};

function formatNow(): string {
  return new Date().toTimeString().slice(0, 8);
}

function makeEntry(kind: PythonOutputEntry['kind'], text: string): PythonOutputEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    text,
    timestamp: formatNow(),
  };
}

class PythonRunner {
  private worker: Worker | null = null;
  private nextId = 1;
  private activeId = 0;
  private callbacks: RunnerCallbacks = {};

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;

    const worker = new Worker(new URL('../workers/pythonWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'status' && msg.status) {
        this.callbacks.onStatus?.(msg.status, msg.message || '');
        return;
      }

      if (msg.id !== undefined && msg.id !== this.activeId) {
        return;
      }

      if (msg.type === 'stdout' && typeof msg.text === 'string') {
        this.callbacks.onOutput?.(makeEntry('stdout', msg.text));
      } else if (msg.type === 'stderr' && typeof msg.text === 'string') {
        this.callbacks.onOutput?.(makeEntry('stderr', msg.text));
      } else if (msg.type === 'info' && typeof msg.text === 'string') {
        this.callbacks.onOutput?.(makeEntry('info', msg.text));
      } else if (msg.type === 'result' && typeof msg.text === 'string') {
        this.callbacks.onOutput?.(makeEntry('result', msg.text));
      } else if (msg.type === 'plot' && typeof msg.dataUrl === 'string') {
        this.callbacks.onOutput?.(makeEntry('plot', msg.dataUrl));
      } else if (msg.type === 'done') {
        this.callbacks.onDone?.(Boolean(msg.ok), msg.durationMs ?? 0);
      }
    };

    worker.onerror = (err) => {
      const message = err.message || 'Python runtime worker encountered an error.';
      this.callbacks.onOutput?.(makeEntry('stderr', message));
      this.callbacks.onStatus?.('error', message);
      this.callbacks.onDone?.(false, 0);
      this.terminate();
    };

    this.worker = worker;
    return worker;
  }

  public setCallbacks(callbacks: RunnerCallbacks) {
    this.callbacks = callbacks;
  }

  public runProject(files: IdeFile[], entryFile: string, stdin: string) {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    this.activeId = id;

    const payloadFiles = files
      .filter((f) => f.loaded)
      .map((f) => ({ name: f.name, content: f.content }));

    worker.postMessage({
      type: 'run',
      id,
      files: payloadFiles,
      entryFile,
      stdin,
    });
  }

  public evalRepl(code: string) {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    this.activeId = id;

    this.callbacks.onOutput?.(makeEntry('input', `>>> ${code}`));
    worker.postMessage({
      type: 'eval',
      id,
      code,
    });
  }

  public installPackage(packageName: string) {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    this.activeId = id;

    worker.postMessage({
      type: 'install',
      id,
      packageName,
    });
  }

  public stop() {
    if (!this.worker) return;
    this.terminate();
    this.callbacks.onOutput?.(makeEntry('info', 'Execution stopped.'));
    this.callbacks.onStatus?.('idle', 'Runtime stopped (will reload on next run)');
    this.callbacks.onDone?.(false, 0);
  }

  public terminate() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.activeId = 0;
  }
}

export const pythonRunner = new PythonRunner();
