import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  CompletionItem,
  CompletionItemKind,
  Diagnostic,
  DiagnosticSeverity,
  Hover,
  Location,
  MarkupKind,
  Position,
  Range,
  TextEdit,
} from 'vscode-languageserver-types';
import {
  formatMultiLangDocument,
  getMultiLangCompletions,
  getMultiLangDefinitions,
  getMultiLangDiagnostics,
  getMultiLangHover,
  resolveExtendedLanguage,
} from './lspMultiLang.ts';

const require = createRequire(import.meta.url);
const VIRTUAL_ROOT = '/workspace';
const LSP_TEMP_BASE = path.join(os.tmpdir(), 'ipad-ide-lsp');

async function resolveTypeScriptExe(): Promise<string> {
  const pkgPath = require.resolve('typescript/package.json');
  const getExeModulePath = path.join(path.dirname(pkgPath), 'lib', 'getExePath.js');
  const mod = (await import(getExeModulePath)) as { default: () => string };
  return mod.default();
}

export interface VirtualDocument {
  uri: string;
  relPath: string;
  fileName: string;
  languageId: string;
  version: number;
  text: string;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
}

const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const HTML_TAG_DOCS: Record<string, string> = {
  div: 'Generic flow container for grouping elements.',
  section: 'Standalone thematic section of a document.',
  header: 'Introductory content or navigational aids.',
  main: 'Dominant content of the document body.',
  footer: 'Footer for its nearest sectioning root.',
  button: 'Interactive clickable button control.',
  input: 'Interactive form control for user input.',
  form: 'Document section containing interactive form controls.',
  script: 'Embeds or references executable JavaScript.',
  style: 'Embeds CSS styling rules inside the document.',
  link: 'Links external resources such as stylesheets or manifests.',
  meta: 'Metadata that cannot be represented by other HTML elements.',
  canvas: 'Drawable bitmap region controlled via Canvas or WebGL APIs.',
  svg: 'Container for Scalable Vector Graphics.',
  h1: 'Top-level section heading.',
  p: 'Paragraph of text.',
  a: 'Hyperlink to another page, section, or resource.',
  ul: 'Unordered bulleted list.',
  li: 'List item inside a list container.',
  span: 'Generic inline container for phrasing content.',
};

const CSS_PROPERTY_DOCS: Record<string, { detail: string; values: string[] }> = {
  display: {
    detail: 'Sets whether an element is treated as a block, inline, flex, or grid container.',
    values: ['flex', 'grid', 'block', 'inline-flex', 'inline-block', 'none'],
  },
  'flex-direction': {
    detail: 'Defines the main axis direction for flex items.',
    values: ['row', 'column', 'row-reverse', 'column-reverse'],
  },
  'justify-content': {
    detail: 'Aligns flex or grid items along the main axis.',
    values: ['center', 'space-between', 'space-around', 'flex-start', 'flex-end'],
  },
  'align-items': {
    detail: 'Aligns flex or grid items along the cross axis.',
    values: ['center', 'stretch', 'flex-start', 'flex-end', 'baseline'],
  },
  'grid-template-columns': {
    detail: 'Defines line names and track sizing functions of grid columns.',
    values: ['repeat(auto-fit, minmax(220px, 1fr))', '1fr 1fr', 'auto 1fr'],
  },
  gap: {
    detail: 'Sets the gutters between rows and columns in flex or grid layouts.',
    values: ['0.5rem', '1rem', '1.5rem', '12px', '16px'],
  },
  padding: {
    detail: 'Sets the inner padding area on all four sides of an element.',
    values: ['0', '0.5rem', '1rem', '12px 16px'],
  },
  margin: {
    detail: 'Sets the outer margin area on all four sides of an element.',
    values: ['0', 'auto', '0 auto', '1rem'],
  },
  background: {
    detail: 'Sets all background style properties at once (color, image, gradient).',
    values: ['#0f172a', '#ffffff', 'transparent', 'linear-gradient(135deg, #2563eb, #0ea5e9)'],
  },
  color: {
    detail: 'Sets the foreground text color of an element.',
    values: ['#0f172a', '#f8fafc', 'inherit', 'currentColor'],
  },
  'border-radius': {
    detail: 'Rounds the corners of an element outer border edge.',
    values: ['6px', '8px', '12px', '9999px'],
  },
  'font-family': {
    detail: 'Specifies a prioritized list of font family names.',
    values: ['system-ui, sans-serif', 'monospace', 'inherit'],
  },
  'font-size': {
    detail: 'Sets the size of the font.',
    values: ['0.875rem', '1rem', '1.25rem', '14px', '16px'],
  },
  'font-weight': {
    detail: 'Sets the weight (boldness) of the font.',
    values: ['400', '500', '600', '700'],
  },
  position: {
    detail: 'Sets how an element is positioned in a document.',
    values: ['relative', 'absolute', 'fixed', 'sticky', 'static'],
  },
  transition: {
    detail: 'Shorthand for animating CSS property changes over time.',
    values: ['all 0.2s ease', 'transform 0.15s ease, opacity 0.15s ease'],
  },
  'box-shadow': {
    detail: 'Adds shadow effects around an element frame.',
    values: ['0 4px 16px rgba(15, 23, 42, 0.12)', 'none'],
  },
  overflow: {
    detail: 'Controls what happens to content that overflows an element box.',
    values: ['hidden', 'auto', 'scroll', 'visible'],
  },
};

const PACKAGE_JSON_KEYS: Record<string, string> = {
  name: 'Package identifier name (lowercase, URL-safe).',
  version: 'Semantic version string (e.g. 1.0.0).',
  private: 'Set to true to prevent accidental npm publish.',
  type: 'Module format ("module" for ES modules, "commonjs" for CJS).',
  scripts: 'Dictionary of runnable npm script commands.',
  dependencies: 'Runtime package dependencies.',
  devDependencies: 'Development and build-time package dependencies.',
  description: 'Short human-readable summary of the package.',
};

export function uriToRelPath(uri: string): string | null {
  let rawPath = uri;
  if (rawPath.startsWith('file://')) {
    try {
      rawPath = decodeURIComponent(new URL(rawPath).pathname);
    } catch {
      return null;
    }
  }
  rawPath = rawPath.replace(/\\/g, '/');
  if (rawPath.startsWith(`${VIRTUAL_ROOT}/`)) {
    rawPath = rawPath.slice(VIRTUAL_ROOT.length + 1);
  } else {
    rawPath = rawPath.replace(/^\/+/, '');
  }
  if (!rawPath || rawPath.includes('\0')) return null;
  const normalized = path.posix.normalize(rawPath);
  if (normalized.startsWith('..') || normalized === '.' || path.posix.isAbsolute(normalized)) {
    return null;
  }
  return normalized;
}

export function relPathToWorkspaceUri(relPath: string): string {
  return `file://${VIRTUAL_ROOT}/${relPath.replace(/^\/+/, '')}`;
}

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function offsetToPosition(text: string, offset: number): Position {
  const clamped = Math.max(0, Math.min(offset, text.length));
  const starts = computeLineStarts(text);
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (starts[mid] <= clamped) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  const line = Math.max(0, high);
  return { line, character: clamped - starts[line] };
}

function positionToOffset(text: string, pos: Position): number {
  const starts = computeLineStarts(text);
  const line = Math.max(0, Math.min(pos.line, starts.length - 1));
  const lineStart = starts[line];
  const nextLineStart = line + 1 < starts.length ? starts[line + 1] - 1 : text.length;
  return Math.max(lineStart, Math.min(lineStart + Math.max(0, pos.character), nextLineStart));
}

function fullDocumentRange(text: string): Range {
  return {
    start: { line: 0, character: 0 },
    end: offsetToPosition(text, text.length),
  };
}

function isTsOrJsPath(relPath: string, languageId: string): boolean {
  const lower = relPath.toLowerCase();
  return (
    languageId === 'javascript' ||
    languageId === 'typescript' ||
    languageId === 'javascriptreact' ||
    languageId === 'typescriptreact' ||
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.js') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.cjs')
  );
}

function normalizeTsLanguageId(relPath: string, languageId: string): string {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.tsx')) return 'typescriptreact';
  if (lower.endsWith('.ts')) return 'typescript';
  if (lower.endsWith('.jsx')) return 'javascriptreact';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return 'javascript';
  }
  return languageId;
}

class NativeTypeScriptLspBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private startPromise: Promise<boolean> | null = null;
  private stdoutBuffer = Buffer.alloc(0);
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void }
  >();
  private openDiskUris = new Set<string>();
  public readonly sessionDir: string;
  private onPublishDiagnostics?: (workspaceUri: string, diagnostics: Diagnostic[]) => void;

  constructor(
    sessionKey: string,
    onPublishDiagnostics?: (workspaceUri: string, diagnostics: Diagnostic[]) => void
  ) {
    const safeDirName = crypto.createHash('sha256').update(sessionKey).digest('hex').slice(0, 16);
    this.sessionDir = path.join(LSP_TEMP_BASE, safeDirName);
    this.onPublishDiagnostics = onPublishDiagnostics;
  }

  public setNotificationHandler(
    fn?: (workspaceUri: string, diagnostics: Diagnostic[]) => void
  ): void {
    this.onPublishDiagnostics = fn;
  }

  public relPathToDiskUri(relPath: string): string {
    const resolved = path.resolve(this.sessionDir, relPath);
    if (!resolved.startsWith(this.sessionDir + path.sep)) {
      throw new Error('Invalid workspace path');
    }
    return `file://${resolved}`;
  }

  public diskUriToWorkspaceUri(diskUri: string): string {
    let pathname = diskUri;
    if (pathname.startsWith('file://')) {
      try {
        pathname = decodeURIComponent(new URL(pathname).pathname);
      } catch {
        return diskUri;
      }
    }
    if (pathname.startsWith(this.sessionDir + '/')) {
      const rel = pathname.slice(this.sessionDir.length + 1);
      return relPathToWorkspaceUri(rel);
    }
    return diskUri;
  }

  private writeWorkspaceFileToDisk(relPath: string, text: string): string {
    const fullPath = path.resolve(this.sessionDir, relPath);
    if (!fullPath.startsWith(this.sessionDir + path.sep)) {
      throw new Error('Invalid workspace file path');
    }
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, text, 'utf8');
    return `file://${fullPath}`;
  }

  private ensureDefaultTsConfig(): void {
    fs.mkdirSync(this.sessionDir, { recursive: true });
    const tsConfigPath = path.join(this.sessionDir, 'tsconfig.json');
    if (!fs.existsSync(tsConfigPath)) {
      fs.writeFileSync(
        tsConfigPath,
        JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2022',
              module: 'ESNext',
              moduleResolution: 'bundler',
              jsx: 'react-jsx',
              allowJs: true,
              checkJs: false,
              noEmit: true,
              skipLibCheck: true,
              lib: ['ES2022', 'DOM', 'DOM.Iterable'],
            },
            include: ['**/*'],
          },
          null,
          2
        ),
        'utf8'
      );
    }
  }

  private sendFrame(payload: Record<string, unknown>): void {
    if (!this.proc || !this.proc.stdin.writable) return;
    const json = JSON.stringify(payload);
    const bytes = Buffer.byteLength(json, 'utf8');
    this.proc.stdin.write(`Content-Length: ${bytes}\r\n\r\n${json}`, 'utf8');
  }

  private handleStdoutData(chunk: Buffer): void {
    this.stdoutBuffer = Buffer.concat([this.stdoutBuffer, chunk]);

    while (true) {
      const headerEnd = this.stdoutBuffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) break;

      const headerStr = this.stdoutBuffer.subarray(0, headerEnd).toString('ascii');
      const lengthMatch = headerStr.match(/Content-Length:\s*(\d+)/i);
      if (!lengthMatch) {
        this.stdoutBuffer = this.stdoutBuffer.subarray(headerEnd + 4);
        continue;
      }

      const contentLength = Number(lengthMatch[1]);
      const messageStart = headerEnd + 4;
      const messageEnd = messageStart + contentLength;
      if (this.stdoutBuffer.length < messageEnd) break;

      const bodyStr = this.stdoutBuffer.subarray(messageStart, messageEnd).toString('utf8');
      this.stdoutBuffer = this.stdoutBuffer.subarray(messageEnd);

      try {
        const msg = JSON.parse(bodyStr) as {
          id?: number | string | null;
          method?: string;
          params?: { uri?: string; diagnostics?: Diagnostic[]; items?: unknown[] };
          result?: unknown;
          error?: { message?: string };
        };

        // Handle server-to-client requests (e.g. client/registerCapability, workspace/configuration)
        if (msg.method && msg.id !== undefined && msg.id !== null) {
          if (msg.method === 'workspace/configuration') {
            const items = Array.isArray(msg.params?.items) ? msg.params.items : [];
            this.sendFrame({
              jsonrpc: '2.0',
              id: msg.id,
              result: items.map(() => ({})),
            });
          } else {
            this.sendFrame({
              jsonrpc: '2.0',
              id: msg.id,
              result: null,
            });
          }
          continue;
        }

        if (
          msg.method === 'textDocument/publishDiagnostics' &&
          msg.params?.uri &&
          this.onPublishDiagnostics
        ) {
          this.onPublishDiagnostics(
            this.diskUriToWorkspaceUri(msg.params.uri),
            msg.params.diagnostics || []
          );
          continue;
        }

        if (typeof msg.id === 'number') {
          const waiter = this.pending.get(msg.id);
          if (waiter) {
            this.pending.delete(msg.id);
            if (msg.error) {
              waiter.reject(new Error(msg.error.message || 'TypeScript LSP error'));
            } else {
              waiter.resolve(msg.result);
            }
          }
        }
      } catch {
        // Ignore malformed frame
      }
    }
  }

  private async ensureStarted(): Promise<boolean> {
    if (this.proc && !this.proc.killed) return true;
    if (this.startPromise) return this.startPromise;

    this.startPromise = (async () => {
      try {
        this.ensureDefaultTsConfig();
        const exe = await resolveTypeScriptExe();
        const proc = spawn(exe, ['--lsp', '--stdio'], {
          cwd: this.sessionDir,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        this.proc = proc;
        this.openDiskUris.clear();

        proc.stdout.on('data', (chunk: Buffer) => this.handleStdoutData(chunk));
        proc.on('exit', () => {
          if (this.proc === proc) {
            this.proc = null;
          }
          for (const [, waiter] of this.pending) {
            waiter.reject(new Error('TypeScript LSP exited'));
          }
          this.pending.clear();
        });

        await this.sendRawRequest('initialize', {
          processId: process.pid,
          rootUri: `file://${this.sessionDir}`,
          capabilities: {
            textDocument: {
              synchronization: { dynamicRegistration: false, didSave: true },
              hover: { contentFormat: ['markdown', 'plaintext'] },
              completion: {
                completionItem: {
                  documentationFormat: ['markdown', 'plaintext'],
                  labelDetailsSupport: true,
                },
              },
              diagnostic: { dynamicRegistration: false },
              publishDiagnostics: {},
            },
          },
        });
        this.notify('initialized', {});
        return true;
      } catch {
        this.proc = null;
        return false;
      } finally {
        this.startPromise = null;
      }
    })();

    return this.startPromise;
  }

  public notify(method: string, params: unknown): void {
    this.sendFrame({ jsonrpc: '2.0', method, params });
  }

  private sendRawRequest(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`LSP timeout: ${method}`));
        }
      }, 5000);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.sendFrame({ jsonrpc: '2.0', id, method, params });
    });
  }

  public async request(method: string, params: unknown): Promise<unknown> {
    const ok = await this.ensureStarted();
    if (!ok) {
      throw new Error('TypeScript LSP server unavailable');
    }
    return this.sendRawRequest(method, params);
  }

  public async syncFiles(docs: VirtualDocument[]): Promise<void> {
    this.ensureDefaultTsConfig();
    for (const doc of docs) {
      try {
        this.writeWorkspaceFileToDisk(doc.relPath, doc.text);
      } catch {
        // Ignore invalid path
      }
    }
  }

  public async ensureOpenOrChange(doc: VirtualDocument): Promise<string> {
    const ok = await this.ensureStarted();
    if (!ok) throw new Error('TypeScript LSP unavailable');
    const diskUri = this.writeWorkspaceFileToDisk(doc.relPath, doc.text);
    if (!this.openDiskUris.has(diskUri)) {
      this.openDiskUris.add(diskUri);
      this.notify('textDocument/didOpen', {
        textDocument: {
          uri: diskUri,
          languageId: normalizeTsLanguageId(doc.relPath, doc.languageId),
          version: doc.version,
          text: doc.text,
        },
      });
    } else {
      this.notify('textDocument/didChange', {
        textDocument: {
          uri: diskUri,
          version: doc.version,
        },
        contentChanges: [{ text: doc.text }],
      });
    }
    return diskUri;
  }

  public closeFile(relPath: string): void {
    if (!this.proc) return;
    try {
      const diskUri = this.relPathToDiskUri(relPath);
      if (this.openDiskUris.has(diskUri)) {
        this.openDiskUris.delete(diskUri);
        this.notify('textDocument/didClose', { textDocument: { uri: diskUri } });
      }
    } catch {
      // ignore
    }
  }

  public dispose(): void {
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
    this.openDiskUris.clear();
    try {
      fs.rmSync(this.sessionDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

export class LspSessionEngine {
  private docs = new Map<string, VirtualDocument>();
  private tsBridge: NativeTypeScriptLspBridge;

  constructor(sessionKey: string) {
    this.tsBridge = new NativeTypeScriptLspBridge(sessionKey);
  }

  public dispose(): void {
    this.tsBridge.dispose();
    this.docs.clear();
  }

  public async syncWorkspaceFiles(
    files: Array<{ uri: string; languageId: string; text: string; version?: number }>
  ): Promise<void> {
    const incoming = new Set<string>();
    for (const f of files) {
      const relPath = uriToRelPath(f.uri);
      if (!relPath) continue;
      incoming.add(relPath);
      const existing = this.docs.get(relPath);
      const nextVersion = f.version ?? (existing ? existing.version + 1 : 1);
      if (!existing || existing.text !== f.text || existing.languageId !== f.languageId) {
        this.docs.set(relPath, {
          uri: relPathToWorkspaceUri(relPath),
          relPath,
          fileName: `${VIRTUAL_ROOT}/${relPath}`,
          languageId: f.languageId,
          version: nextVersion,
          text: f.text,
        });
      }
    }
    for (const existingKey of Array.from(this.docs.keys())) {
      if (!incoming.has(existingKey)) {
        this.tsBridge.closeFile(existingKey);
        this.docs.delete(existingKey);
      }
    }
    await this.tsBridge.syncFiles(Array.from(this.docs.values()));
  }

  public async openDocument(
    uri: string,
    languageId: string,
    version: number,
    text: string
  ): Promise<VirtualDocument | null> {
    const relPath = uriToRelPath(uri);
    if (!relPath) return null;
    const doc: VirtualDocument = {
      uri: relPathToWorkspaceUri(relPath),
      relPath,
      fileName: `${VIRTUAL_ROOT}/${relPath}`,
      languageId,
      version,
      text,
    };
    this.docs.set(relPath, doc);
    if (isTsOrJsPath(relPath, languageId)) {
      await this.tsBridge.ensureOpenOrChange(doc).catch(() => {});
    }
    return doc;
  }

  public async changeDocument(
    uri: string,
    version: number,
    text: string
  ): Promise<VirtualDocument | null> {
    const relPath = uriToRelPath(uri);
    if (!relPath) return null;
    const existing = this.docs.get(relPath);
    const doc: VirtualDocument = {
      uri: relPathToWorkspaceUri(relPath),
      relPath,
      fileName: `${VIRTUAL_ROOT}/${relPath}`,
      languageId: existing?.languageId || 'plaintext',
      version,
      text,
    };
    this.docs.set(relPath, doc);
    if (isTsOrJsPath(relPath, doc.languageId)) {
      await this.tsBridge.ensureOpenOrChange(doc).catch(() => {});
    }
    return doc;
  }

  public closeDocument(uri: string): void {
    const relPath = uriToRelPath(uri);
    if (relPath) {
      this.tsBridge.closeFile(relPath);
      this.docs.delete(relPath);
    }
  }

  public async getDiagnostics(uri: string): Promise<Diagnostic[]> {
    const relPath = uriToRelPath(uri);
    if (!relPath) return [];
    const doc = this.docs.get(relPath);
    if (!doc) return [];

    if (isTsOrJsPath(relPath, doc.languageId)) {
      try {
        const diskUri = await this.tsBridge.ensureOpenOrChange(doc);
        const result = (await this.tsBridge.request('textDocument/diagnostic', {
          textDocument: { uri: diskUri },
        })) as { items?: Diagnostic[] } | null;
        return Array.isArray(result?.items) ? result.items.slice(0, 80) : [];
      } catch {
        return [];
      }
    }
    if (doc.languageId === 'json' || relPath.endsWith('.json')) {
      return this.getJsonDiagnostics(doc);
    }
    if (doc.languageId === 'css' || relPath.endsWith('.css') || relPath.endsWith('.scss')) {
      return this.getCssDiagnostics(doc);
    }
    if (doc.languageId === 'html' || relPath.endsWith('.html') || relPath.endsWith('.htm')) {
      return this.getHtmlDiagnostics(doc);
    }
    const extLang = resolveExtendedLanguage(relPath, doc.languageId);
    if (extLang) {
      return getMultiLangDiagnostics(doc, extLang);
    }
    return [];
  }

  private getJsonDiagnostics(doc: VirtualDocument): Diagnostic[] {
    if (!doc.text.trim()) return [];
    try {
      JSON.parse(doc.text);
      return [];
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid JSON';
      const posMatch = msg.match(/position\s+(\d+)/i);
      const lineColMatch = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
      let start: Position = { line: 0, character: 0 };
      if (lineColMatch) {
        start = {
          line: Math.max(0, Number(lineColMatch[1]) - 1),
          character: Math.max(0, Number(lineColMatch[2]) - 1),
        };
      } else if (posMatch) {
        start = offsetToPosition(doc.text, Number(posMatch[1]));
      }
      const startOffset = positionToOffset(doc.text, start);
      const end = offsetToPosition(doc.text, Math.min(doc.text.length, startOffset + 1));
      return [
        {
          range: { start, end },
          severity: DiagnosticSeverity.Error,
          source: 'json-lsp',
          message: msg,
        },
      ];
    }
  }

  private getCssDiagnostics(doc: VirtualDocument): Diagnostic[] {
    const diagnostics: Diagnostic[] = [];
    const stack: number[] = [];
    let inComment = false;
    let commentStart = 0;

    for (let i = 0; i < doc.text.length; i++) {
      const ch = doc.text[i];
      const next = doc.text[i + 1];
      if (!inComment && ch === '/' && next === '*') {
        inComment = true;
        commentStart = i;
        i++;
        continue;
      }
      if (inComment && ch === '*' && next === '/') {
        inComment = false;
        i++;
        continue;
      }
      if (inComment) continue;

      if (ch === '{') {
        stack.push(i);
      } else if (ch === '}') {
        if (stack.length === 0) {
          diagnostics.push({
            range: {
              start: offsetToPosition(doc.text, i),
              end: offsetToPosition(doc.text, i + 1),
            },
            severity: DiagnosticSeverity.Error,
            source: 'css-lsp',
            message: 'Unexpected closing brace "}"',
          });
        } else {
          stack.pop();
        }
      }
    }

    if (inComment) {
      diagnostics.push({
        range: {
          start: offsetToPosition(doc.text, commentStart),
          end: offsetToPosition(doc.text, Math.min(doc.text.length, commentStart + 2)),
        },
        severity: DiagnosticSeverity.Error,
        source: 'css-lsp',
        message: 'Unclosed CSS comment "/*"',
      });
    }

    for (const unclosedOffset of stack) {
      diagnostics.push({
        range: {
          start: offsetToPosition(doc.text, unclosedOffset),
          end: offsetToPosition(doc.text, unclosedOffset + 1),
        },
        severity: DiagnosticSeverity.Error,
        source: 'css-lsp',
        message: 'Unclosed CSS rule block "{"',
      });
    }

    return diagnostics.slice(0, 50);
  }

  private getHtmlDiagnostics(doc: VirtualDocument): Diagnostic[] {
    const diagnostics: Diagnostic[] = [];
    const stack: Array<{ tag: string; offset: number; len: number }> = [];
    const stripped = doc.text.replace(/<!--[\s\S]*?-->/g, (m) => ' '.repeat(m.length));
    const tagRegex = /<\/?([a-zA-Z][a-zA-Z0-9-]*)(\s[^>]*)?\/?>/g;
    let match: RegExpExecArray | null;

    while ((match = tagRegex.exec(stripped)) !== null) {
      const full = match[0];
      const tag = match[1].toLowerCase();
      if (VOID_HTML_TAGS.has(tag) || full.endsWith('/>')) continue;

      if (full.startsWith('</')) {
        if (stack.length === 0) {
          diagnostics.push({
            range: {
              start: offsetToPosition(doc.text, match.index),
              end: offsetToPosition(doc.text, match.index + full.length),
            },
            severity: DiagnosticSeverity.Warning,
            source: 'html-lsp',
            message: `Unexpected closing tag </${tag}>`,
          });
        } else {
          const top = stack[stack.length - 1];
          if (top.tag === tag) {
            stack.pop();
          } else {
            const matchIdx = [...stack].reverse().findIndex((item) => item.tag === tag);
            if (matchIdx === -1) {
              diagnostics.push({
                range: {
                  start: offsetToPosition(doc.text, match.index),
                  end: offsetToPosition(doc.text, match.index + full.length),
                },
                severity: DiagnosticSeverity.Warning,
                source: 'html-lsp',
                message: `Closing tag </${tag}> does not match open <${top.tag}>`,
              });
            } else {
              const popCount = matchIdx + 1;
              for (let k = 0; k < popCount - 1; k++) {
                const unclosed = stack.pop()!;
                diagnostics.push({
                  range: {
                    start: offsetToPosition(doc.text, unclosed.offset),
                    end: offsetToPosition(doc.text, unclosed.offset + unclosed.len),
                  },
                  severity: DiagnosticSeverity.Warning,
                  source: 'html-lsp',
                  message: `Unclosed <${unclosed.tag}> tag`,
                });
              }
              stack.pop();
            }
          }
        }
      } else {
        stack.push({ tag, offset: match.index, len: full.length });
      }
    }

    for (const item of stack) {
      diagnostics.push({
        range: {
          start: offsetToPosition(doc.text, item.offset),
          end: offsetToPosition(doc.text, item.offset + item.len),
        },
        severity: DiagnosticSeverity.Warning,
        source: 'html-lsp',
        message: `Unclosed <${item.tag}> tag`,
      });
    }

    return diagnostics.slice(0, 50);
  }

  public async getCompletions(uri: string, position: Position): Promise<CompletionItem[]> {
    const relPath = uriToRelPath(uri);
    if (!relPath) return [];
    const doc = this.docs.get(relPath);
    if (!doc) return [];

    if (isTsOrJsPath(relPath, doc.languageId)) {
      try {
        const diskUri = await this.tsBridge.ensureOpenOrChange(doc);
        const res = (await this.tsBridge.request('textDocument/completion', {
          textDocument: { uri: diskUri },
          position,
        })) as { items?: CompletionItem[] } | CompletionItem[] | null;
        const items = Array.isArray(res) ? res : res?.items || [];
        return items.slice(0, 80);
      } catch {
        return [];
      }
    }

    if (doc.languageId === 'css' || relPath.endsWith('.css') || relPath.endsWith('.scss')) {
      const offset = positionToOffset(doc.text, position);
      const lineStart = doc.text.lastIndexOf('\n', offset - 1) + 1;
      const beforeCursor = doc.text.slice(lineStart, offset);
      const propValueMatch = beforeCursor.match(/([a-z-]+)\s*:\s*([^;]*)$/i);
      if (propValueMatch) {
        const propName = propValueMatch[1].toLowerCase();
        const propMeta = CSS_PROPERTY_DOCS[propName];
        if (propMeta) {
          return propMeta.values.map((val) => ({
            label: val,
            kind: CompletionItemKind.Value,
            detail: `${propName} value`,
          }));
        }
      }
      return Object.entries(CSS_PROPERTY_DOCS).map(([prop, meta]) => ({
        label: prop,
        kind: CompletionItemKind.Property,
        detail: meta.detail,
        insertText: `${prop}: `,
      }));
    }

    if (doc.languageId === 'html' || relPath.endsWith('.html') || relPath.endsWith('.htm')) {
      const offset = positionToOffset(doc.text, position);
      const before = doc.text.slice(Math.max(0, offset - 60), offset);
      if (/<[a-zA-Z0-9-]+\s+[^>]*$/.test(before)) {
        const attrs = ['class', 'id', 'type', 'href', 'src', 'alt', 'placeholder', 'role', 'aria-label', 'rel', 'defer'];
        return attrs.map((attr) => ({
          label: attr,
          kind: CompletionItemKind.Property,
          insertText: `${attr}=""`,
          detail: 'HTML attribute',
        }));
      }
      return Object.entries(HTML_TAG_DOCS).map(([tag, desc]) => ({
        label: tag,
        kind: CompletionItemKind.Keyword,
        detail: desc,
        insertText: VOID_HTML_TAGS.has(tag) ? `<${tag} />` : `<${tag}></${tag}>`,
      }));
    }

    if (relPath.endsWith('package.json')) {
      return Object.entries(PACKAGE_JSON_KEYS).map(([key, docText]) => ({
        label: `"${key}"`,
        kind: CompletionItemKind.Property,
        detail: docText,
      }));
    }

    const extLang = resolveExtendedLanguage(relPath, doc.languageId);
    if (extLang) {
      return getMultiLangCompletions(
        doc,
        Array.from(this.docs.values()),
        extLang,
        position
      );
    }

    return [];
  }

  public async getHover(uri: string, position: Position): Promise<Hover | null> {
    const relPath = uriToRelPath(uri);
    if (!relPath) return null;
    const doc = this.docs.get(relPath);
    if (!doc) return null;

    if (isTsOrJsPath(relPath, doc.languageId)) {
      try {
        const diskUri = await this.tsBridge.ensureOpenOrChange(doc);
        const res = (await this.tsBridge.request('textDocument/hover', {
          textDocument: { uri: diskUri },
          position,
        })) as Hover | null;
        return res || null;
      } catch {
        return null;
      }
    }

    const offset = positionToOffset(doc.text, position);
    const wordMatch = extractWordAtOffset(doc.text, offset);
    if (!wordMatch) return null;
    const lowerWord = wordMatch.word.toLowerCase();

    if (doc.languageId === 'css' || relPath.endsWith('.css')) {
      const cssDoc = CSS_PROPERTY_DOCS[lowerWord];
      if (cssDoc) {
        return {
          contents: {
            kind: MarkupKind.Markdown,
            value: `**${lowerWord}**\n\n${cssDoc.detail}`,
          },
          range: wordMatch.range,
        };
      }
    }

    if (doc.languageId === 'html' || relPath.endsWith('.html')) {
      const tagDoc = HTML_TAG_DOCS[lowerWord];
      if (tagDoc) {
        return {
          contents: {
            kind: MarkupKind.Markdown,
            value: `**&lt;${lowerWord}&gt;**\n\n${tagDoc}`,
          },
          range: wordMatch.range,
        };
      }
    }

    if (relPath.endsWith('package.json')) {
      const keyDoc = PACKAGE_JSON_KEYS[wordMatch.word];
      if (keyDoc) {
        return {
          contents: {
            kind: MarkupKind.Markdown,
            value: `**"${wordMatch.word}"**\n\n${keyDoc}`,
          },
          range: wordMatch.range,
        };
      }
    }

    const extLang = resolveExtendedLanguage(relPath, doc.languageId);
    if (extLang) {
      return getMultiLangHover(
        doc,
        Array.from(this.docs.values()),
        extLang,
        position
      );
    }

    return null;
  }

  public async getDefinitions(uri: string, position: Position): Promise<Location[]> {
    const relPath = uriToRelPath(uri);
    if (!relPath) return [];
    const doc = this.docs.get(relPath);
    if (!doc) return [];

    const extLang = resolveExtendedLanguage(relPath, doc.languageId);
    if (extLang) {
      return getMultiLangDefinitions(
        doc,
        Array.from(this.docs.values()),
        extLang,
        position
      );
    }

    if (!isTsOrJsPath(relPath, doc.languageId)) return [];

    try {
      const diskUri = await this.tsBridge.ensureOpenOrChange(doc);
      const res = (await this.tsBridge.request('textDocument/definition', {
        textDocument: { uri: diskUri },
        position,
      })) as Location[] | Location | null;
      if (!res) return [];
      const arr = Array.isArray(res) ? res : [res];
      return arr
        .map((loc) => ({
          uri: this.tsBridge.diskUriToWorkspaceUri(loc.uri),
          range: loc.range,
        }))
        .filter((loc) => loc.uri.startsWith(`file://${VIRTUAL_ROOT}/`));
    } catch {
      return [];
    }
  }

  public async formatDocument(uri: string, tabSize = 2): Promise<TextEdit[]> {
    const relPath = uriToRelPath(uri);
    if (!relPath) return [];
    const doc = this.docs.get(relPath);
    if (!doc) return [];

    const extLang = resolveExtendedLanguage(relPath, doc.languageId);
    if (extLang) {
      return formatMultiLangDocument(doc, extLang, tabSize);
    }

    if (isTsOrJsPath(relPath, doc.languageId)) {
      try {
        const diskUri = await this.tsBridge.ensureOpenOrChange(doc);
        const edits = (await this.tsBridge.request('textDocument/formatting', {
          textDocument: { uri: diskUri },
          options: { tabSize, insertSpaces: true },
        })) as TextEdit[] | null;
        return Array.isArray(edits) ? edits : [];
      } catch {
        return [];
      }
    }

    if (doc.languageId === 'json' || relPath.endsWith('.json')) {
      try {
        const formatted = JSON.stringify(JSON.parse(doc.text), null, tabSize);
        return [{ range: fullDocumentRange(doc.text), newText: formatted }];
      } catch {
        return [];
      }
    }

    const lines = doc.text.replace(/\r\n/g, '\n').split('\n');
    let indent = 0;
    const formattedLines: string[] = [];
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        formattedLines.push('');
        continue;
      }
      if (/^[}\])]/.test(trimmed) || /^<\//.test(trimmed)) {
        indent = Math.max(0, indent - 1);
      }
      formattedLines.push(' '.repeat(indent * tabSize) + trimmed);
      if (
        /[{[(]$/.test(trimmed) ||
        (/^<([a-zA-Z0-9-]+)[^>]*>$/.test(trimmed) &&
          !/\/>$/.test(trimmed) &&
          !/^<(meta|link|br|hr|img|input|!DOCTYPE)/i.test(trimmed) &&
          !trimmed.includes('</'))
      ) {
        indent += 1;
      }
    }
    return [{ range: fullDocumentRange(doc.text), newText: formattedLines.join('\n') }];
  }

  public setPublishDiagnosticsHook(
    fn?: (workspaceUri: string, diagnostics: Diagnostic[]) => void
  ): void {
    this.tsBridge.setNotificationHandler(fn);
  }
}

function extractWordAtOffset(
  text: string,
  offset: number
): { word: string; range: Range } | null {
  const isWordChar = (ch: string) => /[a-zA-Z0-9_-]/.test(ch);
  let start = offset;
  let end = offset;
  while (start > 0 && isWordChar(text[start - 1])) start--;
  while (end < text.length && isWordChar(text[end])) end++;
  if (start === end) return null;
  return {
    word: text.slice(start, end),
    range: {
      start: offsetToPosition(text, start),
      end: offsetToPosition(text, end),
    },
  };
}

const MAX_LSP_SESSIONS = 100;
const LSP_SESSION_TTL_MS = 60 * 60 * 1000;

interface ManagedLspSession {
  engine: LspSessionEngine;
  lastActive: number;
}

const globalLspStore = globalThis as typeof globalThis & {
  __lspSessions?: Map<string, ManagedLspSession>;
};

const lspSessions = (globalLspStore.__lspSessions ??= new Map());

export function getOrCreateLspSession(sessionKey: string): LspSessionEngine {
  const now = Date.now();
  for (const [key, entry] of lspSessions.entries()) {
    if (now - entry.lastActive > LSP_SESSION_TTL_MS) {
      entry.engine.dispose();
      lspSessions.delete(key);
    }
  }
  while (lspSessions.size >= MAX_LSP_SESSIONS) {
    const oldestKey = lspSessions.keys().next().value;
    if (!oldestKey) break;
    lspSessions.get(oldestKey)?.engine.dispose();
    lspSessions.delete(oldestKey);
  }

  let existing = lspSessions.get(sessionKey);
  if (!existing) {
    existing = { engine: new LspSessionEngine(sessionKey), lastActive: now };
    lspSessions.set(sessionKey, existing);
  } else {
    existing.lastActive = now;
  }
  return existing.engine;
}

export function disposeLspSession(sessionKey: string): void {
  const existing = lspSessions.get(sessionKey);
  if (existing) {
    existing.engine.dispose();
    lspSessions.delete(sessionKey);
  }
}

export async function handleLspMessage(
  engine: LspSessionEngine,
  message: JsonRpcRequest,
  emitNotification?: (note: JsonRpcNotification) => void
): Promise<JsonRpcResponse | null> {
  const hasId = message.id !== undefined && message.id !== null;
  const params = (message.params || {}) as Record<string, unknown>;

  if (emitNotification) {
    engine.setPublishDiagnosticsHook((workspaceUri, diagnostics) => {
      emitNotification({
        jsonrpc: '2.0',
        method: 'textDocument/publishDiagnostics',
        params: { uri: workspaceUri, diagnostics },
      });
    });
  }

  const respond = (result: unknown): JsonRpcResponse | null =>
    hasId ? { jsonrpc: '2.0', id: message.id!, result } : null;

  const respondError = (code: number, msg: string): JsonRpcResponse | null =>
    hasId ? { jsonrpc: '2.0', id: message.id!, error: { code, message: msg } } : null;

  try {
    switch (message.method) {
      case 'initialize': {
        return respond({
          serverInfo: {
            name: 'ipad-ide-lsp',
            version: '1.0.0',
          },
          capabilities: {
            textDocumentSync: 1,
            completionProvider: {
              resolveProvider: false,
              triggerCharacters: ['.', '"', "'", '/', '<', ':'],
            },
            hoverProvider: true,
            definitionProvider: true,
            documentFormattingProvider: true,
            diagnosticProvider: {
              interFileDependencies: true,
              workspaceDiagnostics: false,
            },
          },
        });
      }

      case 'initialized':
      case 'shutdown': {
        return respond(null);
      }

      case 'workspace/syncFiles': {
        const files = Array.isArray(params['files'])
          ? (params['files'] as Array<{
              uri: string;
              languageId: string;
              text: string;
              version?: number;
            }>)
          : [];
        await engine.syncWorkspaceFiles(files);
        return respond({ ok: true, count: files.length });
      }

      case 'textDocument/didOpen': {
        const td = (params['textDocument'] || {}) as {
          uri?: string;
          languageId?: string;
          version?: number;
          text?: string;
        };
        if (typeof td.uri === 'string' && typeof td.text === 'string') {
          const doc = await engine.openDocument(
            td.uri,
            typeof td.languageId === 'string' ? td.languageId : 'plaintext',
            typeof td.version === 'number' ? td.version : 1,
            td.text
          );
          if (doc && emitNotification) {
            const diags = await engine.getDiagnostics(doc.uri);
            emitNotification({
              jsonrpc: '2.0',
              method: 'textDocument/publishDiagnostics',
              params: {
                uri: doc.uri,
                version: doc.version,
                diagnostics: diags,
              },
            });
          }
        }
        return respond(null);
      }

      case 'textDocument/didChange': {
        const td = (params['textDocument'] || {}) as { uri?: string; version?: number };
        const changes = Array.isArray(params['contentChanges'])
          ? (params['contentChanges'] as Array<{ text?: string }>)
          : [];
        const latestText = changes.length > 0 ? changes[changes.length - 1]?.text : undefined;
        if (typeof td.uri === 'string' && typeof latestText === 'string') {
          const doc = await engine.changeDocument(
            td.uri,
            typeof td.version === 'number' ? td.version : 1,
            latestText
          );
          if (doc && emitNotification) {
            const diags = await engine.getDiagnostics(doc.uri);
            emitNotification({
              jsonrpc: '2.0',
              method: 'textDocument/publishDiagnostics',
              params: {
                uri: doc.uri,
                version: doc.version,
                diagnostics: diags,
              },
            });
          }
        }
        return respond(null);
      }

      case 'textDocument/didClose': {
        const td = (params['textDocument'] || {}) as { uri?: string };
        if (typeof td.uri === 'string') {
          engine.closeDocument(td.uri);
        }
        return respond(null);
      }

      case 'textDocument/diagnostic': {
        const td = (params['textDocument'] || {}) as { uri?: string };
        const items = typeof td.uri === 'string' ? await engine.getDiagnostics(td.uri) : [];
        return respond({ kind: 'full', items });
      }

      case 'textDocument/completion': {
        const td = (params['textDocument'] || {}) as { uri?: string };
        const pos = (params['position'] || {}) as Position;
        if (
          typeof td.uri !== 'string' ||
          typeof pos.line !== 'number' ||
          typeof pos.character !== 'number'
        ) {
          return respond({ isIncomplete: false, items: [] });
        }
        const items = await engine.getCompletions(td.uri, pos);
        return respond({ isIncomplete: false, items });
      }

      case 'textDocument/hover': {
        const td = (params['textDocument'] || {}) as { uri?: string };
        const pos = (params['position'] || {}) as Position;
        if (
          typeof td.uri !== 'string' ||
          typeof pos.line !== 'number' ||
          typeof pos.character !== 'number'
        ) {
          return respond(null);
        }
        return respond(await engine.getHover(td.uri, pos));
      }

      case 'textDocument/definition': {
        const td = (params['textDocument'] || {}) as { uri?: string };
        const pos = (params['position'] || {}) as Position;
        if (
          typeof td.uri !== 'string' ||
          typeof pos.line !== 'number' ||
          typeof pos.character !== 'number'
        ) {
          return respond([]);
        }
        return respond(await engine.getDefinitions(td.uri, pos));
      }

      case 'textDocument/formatting': {
        const td = (params['textDocument'] || {}) as { uri?: string };
        const opts = (params['options'] || {}) as { tabSize?: number };
        if (typeof td.uri !== 'string') {
          return respond([]);
        }
        return respond(
          await engine.formatDocument(
            td.uri,
            typeof opts.tabSize === 'number' ? opts.tabSize : 2
          )
        );
      }

      default:
        return respondError(-32601, `Method not found: ${message.method}`);
    }
  } catch (err) {
    return respondError(
      -32603,
      err instanceof Error ? err.message : 'Internal LSP server error'
    );
  }
}
