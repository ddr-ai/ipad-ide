// @ts-ignore
import { loadPyodide } from 'pyodide';
let pyodide: any = null;
async function ensure() {
  if (!pyodide) {
    // @ts-ignore
    pyodide = await loadPyodide({ indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.2/full/' });
  }
  return pyodide;
}
self.onmessage = async (e: any) => {
  if (e.data.type === 'exec') {
    try {
      const py = await ensure();
      self.postMessage({ type: 'status', state: 'running' });
      await py.loadPackagesFromImports(e.data.code);
      const out = py.runPython(e.data.code);
      self.postMessage({ type: 'result', value: String(out ?? '') });
    } catch (err: any) {
      self.postMessage({ type: 'error', message: String(err) });
    }
  }
};