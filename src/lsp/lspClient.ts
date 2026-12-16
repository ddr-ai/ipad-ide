import type {
  CompletionItem,
  Diagnostic,
  Hover,
  Location,
  Position,
  Range,
  TextEdit,
} from 'vscode-languageserver-types';

export type { CompletionItem, Diagnostic, Hover, Location, Position, Range, TextEdit };

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string };
  notifications?: Array<{
    jsonrpc: '2.0';
    method: string;
    params?: { uri?: string; diagnostics?: Diagnostic[] };
  }>;
}

type DiagnosticsListener = (filePath: string, diagnostics: Diagnostic[]) => void;

export function toWorkspaceUri(filePath: string): string {
  const clean = filePath.replace(/^\/+/, '');
  return `file:///workspace/${clean}`;
}

export function fromWorkspaceUri(uri: string): string {
  return uri.replace(/^file:\/\/\/workspace\//, '').replace(/^\/+/, '');
}

export function mapIdeLanguageToLspId(language: string, fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.tsx')) return 'typescriptreact';
  if (lower.endsWith('.ts')) return 'typescript';
  if (lower.endsWith('.jsx')) return 'javascriptreact';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return 'javascript';
  }
  if (lower.endsWith('.json') || language === 'json') return 'json';
  if (lower.endsWith('.css') || lower.endsWith('.scss') || language === 'css') return 'css';
  if (lower.endsWith('.html') || lower.endsWith('.htm') || language === 'html') return 'html';
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || language === 'markdown') {
    return 'markdown';
  }
  if (lower.endsWith('.rs') || language === 'rust') return 'rust';
  if (
    lower.endsWith('.cpp') ||
    lower.endsWith('.cc') ||
    lower.endsWith('.cxx') ||
    lower.endsWith('.c') ||
    lower.endsWith('.h') ||
    lower.endsWith('.hpp') ||
    lower.endsWith('.hh') ||
    lower.endsWith('.hxx') ||
    language === 'cpp'
  ) {
    return 'cpp';
  }
  if (lower.endsWith('.py') || lower.endsWith('.pyw') || lower.endsWith('.pyi') || language === 'python') {
    return 'python';
  }
  if (lower.endsWith('.go') || language === 'go') return 'go';
  if (lower.endsWith('.php') || lower.endsWith('.phtml') || language === 'php') return 'php';
  if (lower.endsWith('.lua') || language === 'lua') return 'lua';
  return 'plaintext';
}

class LspClient {
  private ws: WebSocket | null = null;
  private wsConnecting: Promise<boolean> | null = null;
  private wsFailed = false;
  private initialized = false;
  private nextId = 1;
  private sessionId = `lsp-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  private versions = new Map<string, number>();
  private pending = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void }
  >();
  private diagnosticListeners = new Set<DiagnosticsListener>();

  public onDiagnostics(listener: DiagnosticsListener): () => void {
    this.diagnosticListeners.add(listener);
    return () => {
      this.diagnosticListeners.delete(listener);
    };
  }

  private emitDiagnostics(uri: string, diagnostics: Diagnostic[]) {
    const filePath = fromWorkspaceUri(uri);
    for (const listener of this.diagnosticListeners) {
      listener(filePath, diagnostics);
    }
  }

  private async ensureWsConnected(): Promise<boolean> {
    if (typeof window === 'undefined' || this.wsFailed || typeof WebSocket === 'undefined') {
      return false;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return true;
    }
    if (this.wsConnecting) {
      return this.wsConnecting;
    }

    this.wsConnecting = new Promise<boolean>((resolve) => {
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}/api/lsp`);
        const timeout = window.setTimeout(() => {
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
          window.clearTimeout(timeout);
          this.ws = ws;
          this.wsConnecting = null;
          this.initialized = false;
          resolve(true);
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data)) as {
              id?: number | null;
              method?: string;
              params?: { uri?: string; diagnostics?: Diagnostic[] };
              result?: unknown;
              error?: { message?: string };
            };

            if (msg.method === 'textDocument/publishDiagnostics' && msg.params?.uri) {
              this.emitDiagnostics(msg.params.uri, msg.params.diagnostics || []);
              return;
            }

            if (typeof msg.id === 'number') {
              const entry = this.pending.get(msg.id);
              if (entry) {
                this.pending.delete(msg.id);
                if (msg.error) {
                  entry.reject(new Error(msg.error.message || 'LSP error'));
                } else {
                  entry.resolve(msg.result);
                }
              }
            }
          } catch {
            // ignore malformed JSON-RPC frame
          }
        };

        ws.onerror = () => {
          window.clearTimeout(timeout);
          this.wsFailed = true;
          this.ws = null;
          this.wsConnecting = null;
          resolve(false);
        };

        ws.onclose = () => {
          this.ws = null;
          this.initialized = false;
          for (const [, entry] of this.pending) {
            entry.reject(new Error('LSP WebSocket closed'));
          }
          this.pending.clear();
        };
      } catch {
        this.wsFailed = true;
        this.wsConnecting = null;
        resolve(false);
      }
    });

    return this.wsConnecting;
  }

  private async sendRaw(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    const payload = { jsonrpc: '2.0' as const, id, method, params };

    const useWs = await this.ensureWsConnected();
    if (useWs && this.ws && this.ws.readyState === WebSocket.OPEN) {
      return new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => {
          if (this.pending.has(id)) {
            this.pending.delete(id);
            reject(new Error(`LSP request timed out: ${method}`));
          }
        }, 6000);
        this.pending.set(id, {
          resolve: (val) => {
            window.clearTimeout(timer);
            resolve(val);
          },
          reject: (err) => {
            window.clearTimeout(timer);
            reject(err);
          },
        });
        this.ws!.send(JSON.stringify(payload));
      });
    }

    const res = await fetch('/api/lsp', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-LSP-Session': this.sessionId,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      throw new Error(`LSP HTTP ${res.status}`);
    }

    const data = (await res.json()) as JsonRpcResponse;
    if (Array.isArray(data.notifications)) {
      for (const note of data.notifications) {
        if (note.method === 'textDocument/publishDiagnostics' && note.params?.uri) {
          this.emitDiagnostics(note.params.uri, note.params.diagnostics || []);
        }
      }
    }
    if (data.error) {
      throw new Error(data.error.message || 'LSP error');
    }
    return data.result;
  }

  public async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    try {
      await this.sendRaw('initialize', {
        processId: null,
        rootUri: 'file:///workspace',
        capabilities: {
          textDocument: {
            hover: { contentFormat: ['markdown', 'plaintext'] },
            completion: { completionItem: { snippetSupport: false } },
            publishDiagnostics: {},
          },
        },
      });
      await this.sendRaw('initialized', {});
    } catch {
      this.initialized = false;
    }
  }

  public async syncWorkspace(
    files: Array<{ name: string; language: string; content: string; loaded?: boolean }>
  ): Promise<void> {
    await this.ensureInitialized();
    const payloadFiles = files
      .filter((f) => f.loaded !== false)
      .map((f) => {
        const nextVer = (this.versions.get(f.name) ?? 0) + 1;
        this.versions.set(f.name, nextVer);
        return {
          uri: toWorkspaceUri(f.name),
          languageId: mapIdeLanguageToLspId(f.language, f.name),
          version: nextVer,
          text: f.content,
        };
      });
    await this.sendRaw('workspace/syncFiles', { files: payloadFiles });
  }

  public async didOpen(fileName: string, language: string, text: string): Promise<void> {
    await this.ensureInitialized();
    const nextVer = (this.versions.get(fileName) ?? 0) + 1;
    this.versions.set(fileName, nextVer);
    await this.sendRaw('textDocument/didOpen', {
      textDocument: {
        uri: toWorkspaceUri(fileName),
        languageId: mapIdeLanguageToLspId(language, fileName),
        version: nextVer,
        text,
      },
    });
  }

  public async didChange(fileName: string, text: string): Promise<void> {
    await this.ensureInitialized();
    const nextVer = (this.versions.get(fileName) ?? 0) + 1;
    this.versions.set(fileName, nextVer);
    await this.sendRaw('textDocument/didChange', {
      textDocument: {
        uri: toWorkspaceUri(fileName),
        version: nextVer,
      },
      contentChanges: [{ text }],
    });
  }

  public async getDiagnostics(fileName: string): Promise<Diagnostic[]> {
    await this.ensureInitialized();
    const res = (await this.sendRaw('textDocument/diagnostic', {
      textDocument: { uri: toWorkspaceUri(fileName) },
    })) as { items?: Diagnostic[] } | null;
    return res?.items || [];
  }

  public async getCompletions(
    fileName: string,
    line: number,
    character: number
  ): Promise<CompletionItem[]> {
    await this.ensureInitialized();
    const res = (await this.sendRaw('textDocument/completion', {
      textDocument: { uri: toWorkspaceUri(fileName) },
      position: { line, character },
    })) as { items?: CompletionItem[] } | CompletionItem[] | null;
    if (Array.isArray(res)) return res;
    return res?.items || [];
  }

  public async getHover(
    fileName: string,
    line: number,
    character: number
  ): Promise<Hover | null> {
    await this.ensureInitialized();
    const res = (await this.sendRaw('textDocument/hover', {
      textDocument: { uri: toWorkspaceUri(fileName) },
      position: { line, character },
    })) as Hover | null;
    return res || null;
  }

  public async getDefinitions(
    fileName: string,
    line: number,
    character: number
  ): Promise<Location[]> {
    await this.ensureInitialized();
    const res = (await this.sendRaw('textDocument/definition', {
      textDocument: { uri: toWorkspaceUri(fileName) },
      position: { line, character },
    })) as Location[] | Location | null;
    if (!res) return [];
    return Array.isArray(res) ? res : [res];
  }

  public async formatDocument(fileName: string, tabSize = 2): Promise<TextEdit[]> {
    await this.ensureInitialized();
    const res = (await this.sendRaw('textDocument/formatting', {
      textDocument: { uri: toWorkspaceUri(fileName) },
      options: { tabSize, insertSpaces: true },
    })) as TextEdit[] | null;
    return Array.isArray(res) ? res : [];
  }
}

export const lspClient = new LspClient();
