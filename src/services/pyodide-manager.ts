export class PyodideManager {
  worker: Worker | null = null;
  start() {
    if (!this.worker) this.worker = new Worker(new URL('../workers/pyodide.worker.ts', import.meta.url), { type: 'module' });
    return this.worker;
  }
  reset() { this.worker?.terminate(); this.worker = null; }
  exec(code: string) {
    const w = this.start();
    w.postMessage({ type: 'exec', code });
    return w;
  }
}
export const pyodideManager = new PyodideManager();