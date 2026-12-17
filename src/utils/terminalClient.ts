import { IdeFile } from '../types/ide';

export interface BuildArtifactFile {
  path: string;
  size: number;
}

export interface BuildOutputSummary {
  exists: boolean;
  outputDir: string;
  hasIndexHtml: boolean;
  totalFiles: number;
  totalBytes: number;
  files: BuildArtifactFile[];
}

export interface TerminalEntry {
  id: string;
  kind: 'cmd' | 'stdout' | 'stderr' | 'info';
  text: string;
}

export interface SyncedDiskFile {
  name: string;
  content: string;
}

interface ExecCallbacks {
  onChunk: (stream: 'stdout' | 'stderr', text: string) => void;
  onExit: (result: {
    exitCode: number;
    buildOutput: BuildOutputSummary;
    files: SyncedDiskFile[];
  }) => void;
  onError: (message: string) => void;
}

export function createWorkspaceSessionId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `ws_${rand.slice(0, 24)}`;
}

class TerminalClient {
  private ws: WebSocket | null = null;
  private wsConnecting: Promise<boolean> | null = null;
  private wsFailed = false;
  private activeCallbacks: ExecCallbacks | null = null;

  private async ensureWs(): Promise<boolean> {
    if (typeof window === 'undefined' || this.wsFailed || typeof WebSocket === 'undefined') {
      return false;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return true;
    }
    if (this.wsConnecting) return this.wsConnecting;

    this.wsConnecting = new Promise<boolean>((resolve) => {
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}/api/terminal`);
        const timer = window.setTimeout(() => {
          if (ws.readyState !== WebSocket.OPEN) {
            this.wsFailed = true;
            try {
              ws.close();
            } catch {
              // ignore
            }
            this.wsConnecting = null;
            resolve(false);
          }
        }, 2500);

        ws.onopen = () => {
          window.clearTimeout(timer);
          this.ws = ws;
          this.wsConnecting = null;
          resolve(true);
        };

        ws.onmessage = (event) => {
          const cb = this.activeCallbacks;
          if (!cb) return;
          try {
            const msg = JSON.parse(String(event.data)) as {
              type?: string;
              text?: string;
              exitCode?: number;
              buildOutput?: BuildOutputSummary;
              files?: SyncedDiskFile[];
            };
            if (msg.type === 'stdout' && typeof msg.text === 'string') {
              cb.onChunk('stdout', msg.text);
            } else if (msg.type === 'stderr' && typeof msg.text === 'string') {
              cb.onChunk('stderr', msg.text);
            } else if (msg.type === 'exit') {
              this.activeCallbacks = null;
              cb.onExit({
                exitCode: msg.exitCode ?? 0,
                buildOutput: msg.buildOutput ?? {
                  exists: false,
                  outputDir: 'dist',
                  hasIndexHtml: false,
                  totalFiles: 0,
                  totalBytes: 0,
                  files: [],
                },
                files: Array.isArray(msg.files) ? msg.files : [],
              });
            } else if (msg.type === 'error') {
              this.activeCallbacks = null;
              cb.onError(msg.text || 'Terminal error');
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onerror = () => {
          window.clearTimeout(timer);
          this.wsFailed = true;
          this.ws = null;
          this.wsConnecting = null;
          resolve(false);
        };

        ws.onclose = () => {
          this.ws = null;
          if (this.activeCallbacks) {
            const cb = this.activeCallbacks;
            this.activeCallbacks = null;
            cb.onError('Terminal connection closed.');
          }
        };
      } catch {
        this.wsFailed = true;
        this.wsConnecting = null;
        resolve(false);
      }
    });

    return this.wsConnecting;
  }

  public async exec(
    sessionId: string,
    command: string,
    files: IdeFile[],
    callbacks: ExecCallbacks
  ): Promise<void> {
    const syncFiles = files
      .filter((f) => f.loaded)
      .map((f) => ({ name: f.name, content: f.content }));

    const wsOk = await this.ensureWs();
    if (wsOk && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.activeCallbacks = callbacks;
      this.ws.send(
        JSON.stringify({
          type: 'exec',
          sessionId,
          command,
          files: syncFiles,
        })
      );
      return;
    }

    // HTTP fallback
    try {
      const res = await fetch(`/api/workspace/${encodeURIComponent(sessionId)}/exec`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, files: syncFiles }),
      });
      const data = (await res.json()) as {
        exitCode?: number;
        chunks?: Array<{ stream: 'stdout' | 'stderr'; text: string }>;
        buildOutput?: BuildOutputSummary;
        files?: SyncedDiskFile[];
        error?: string;
      };
      if (!res.ok) {
        callbacks.onError(data.error || `Command failed (HTTP ${res.status})`);
        return;
      }
      if (Array.isArray(data.chunks)) {
        for (const c of data.chunks) {
          callbacks.onChunk(c.stream, c.text);
        }
      }
      callbacks.onExit({
        exitCode: data.exitCode ?? 0,
        buildOutput: data.buildOutput ?? {
          exists: false,
          outputDir: 'dist',
          hasIndexHtml: false,
          totalFiles: 0,
          totalBytes: 0,
          files: [],
        },
        files: Array.isArray(data.files) ? data.files : [],
      });
    } catch (err) {
      callbacks.onError(err instanceof Error ? err.message : 'Terminal request failed');
    }
  }

  public async kill(sessionId: string): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'kill', sessionId }));
      return;
    }
    try {
      await fetch(`/api/workspace/${encodeURIComponent(sessionId)}/kill`, {
        method: 'POST',
      });
    } catch {
      // ignore
    }
  }
}

export const terminalClient = new TerminalClient();
