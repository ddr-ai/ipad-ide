import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

const WORKSPACE_BASE_DIR = path.join(os.tmpdir(), 'ipad-ide-workspaces');
const VALID_SESSION_ID = /^[a-zA-Z0-9_-]{8,64}$/;
const MAX_SESSIONS = 40;
const SESSION_TTL_MS = 60 * 60 * 1000;
const COMMAND_TIMEOUT_MS = 180_000;

const IGNORED_SYNC_DIRS = new Set([
  'node_modules',
  '.npm-cache',
  '.git',
  'dist',
  'build',
  '.vite',
]);

const ALLOWED_TOOL_BINARIES = new Set(['node', 'npm', 'npx', 'tsx', 'tsc', 'vite']);

export interface SyncFileInput {
  name: string;
  content: string;
}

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

interface WorkspaceSession {
  id: string;
  dir: string;
  lastActive: number;
  activeProcess: ChildProcessWithoutNullStreams | null;
}

const globalWorkspaceStore = globalThis as typeof globalThis & {
  __ideWorkspaces?: Map<string, WorkspaceSession>;
};

const sessions = (globalWorkspaceStore.__ideWorkspaces ??= new Map());

export function isValidWorkspaceSessionId(sessionId: string): boolean {
  return VALID_SESSION_ID.test(sessionId);
}

export function resolvePathInsideDir(baseDir: string, relativePath: string): string | null {
  const cleaned = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (cleaned.includes('\0')) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, cleaned || '.');
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(resolvedBase + path.sep)
  ) {
    return null;
  }
  return resolvedTarget;
}

function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [key, session] of sessions.entries()) {
    if (now - session.lastActive > SESSION_TTL_MS) {
      disposeWorkspaceSession(key);
    }
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    disposeWorkspaceSession(oldestKey);
  }
}

export function getOrCreateWorkspaceSession(sessionId: string): WorkspaceSession {
  if (!isValidWorkspaceSessionId(sessionId)) {
    throw new Error('Invalid workspace session ID');
  }
  cleanupExpiredSessions();

  const existing = sessions.get(sessionId);
  if (existing) {
    existing.lastActive = Date.now();
    fs.mkdirSync(existing.dir, { recursive: true });
    return existing;
  }

  const hash = crypto.createHash('sha256').update(sessionId).digest('hex').slice(0, 20);
  const dir = path.join(WORKSPACE_BASE_DIR, hash);
  fs.mkdirSync(dir, { recursive: true });

  const session: WorkspaceSession = {
    id: sessionId,
    dir,
    lastActive: Date.now(),
    activeProcess: null,
  };
  sessions.set(sessionId, session);
  return session;
}

export function disposeWorkspaceSession(sessionId: string): void {
  const existing = sessions.get(sessionId);
  if (!existing) return;
  if (existing.activeProcess && !existing.activeProcess.killed) {
    try {
      existing.activeProcess.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
  sessions.delete(sessionId);
  try {
    fs.rmSync(existing.dir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

export function killWorkspaceProcess(sessionId: string): boolean {
  const session = sessions.get(sessionId);
  if (!session?.activeProcess || session.activeProcess.killed) return false;
  const proc = session.activeProcess;
  try {
    proc.kill('SIGTERM');
    setTimeout(() => {
      if (!proc.killed) {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }, 1500);
    return true;
  } catch {
    return false;
  }
}

function walkSourceFiles(
  baseDir: string,
  currentDir: string,
  out: Set<string>,
  maxFiles = 400
): void {
  if (out.size >= maxFiles) return;
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (out.size >= maxFiles) break;
    if (IGNORED_SYNC_DIRS.has(entry.name)) continue;
    const full = path.join(currentDir, entry.name);
    const rel = path.relative(baseDir, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      walkSourceFiles(baseDir, full, out, maxFiles);
    } else if (entry.isFile()) {
      out.add(rel);
    }
  }
}

export function syncWorkspaceFilesToDisk(
  sessionId: string,
  files: SyncFileInput[]
): WorkspaceSession {
  const session = getOrCreateWorkspaceSession(sessionId);
  const incomingPaths = new Set<string>();

  for (const f of files) {
    if (!f || typeof f.name !== 'string' || typeof f.content !== 'string') continue;
    const cleanRel = f.name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanRel) continue;
    const topSegment = cleanRel.split('/')[0];
    if (IGNORED_SYNC_DIRS.has(topSegment)) continue;

    const target = resolvePathInsideDir(session.dir, cleanRel);
    if (!target || target === session.dir) continue;

    incomingPaths.add(cleanRel);
    fs.mkdirSync(path.dirname(target), { recursive: true });

    // Only write when changed so Vite/tsc timestamps remain fast
    let unchanged = false;
    if (fs.existsSync(target)) {
      try {
        unchanged = fs.readFileSync(target, 'utf8') === f.content;
      } catch {
        unchanged = false;
      }
    }
    if (!unchanged) {
      fs.writeFileSync(target, f.content, 'utf8');
    }
  }

  // Remove stale source files deleted in IDE (preserving node_modules, dist, build, cache)
  const existingOnDisk = new Set<string>();
  walkSourceFiles(session.dir, session.dir, existingOnDisk);
  for (const rel of existingOnDisk) {
    if (incomingPaths.has(rel)) continue;
    // Keep package-lock.json generated by npm install
    if (rel === 'package-lock.json') continue;
    const full = resolvePathInsideDir(session.dir, rel);
    if (full && full !== session.dir) {
      try {
        fs.unlinkSync(full);
      } catch {
        // ignore
      }
    }
  }

  return session;
}

export function readWorkspaceSourceFiles(sessionId: string): SyncFileInput[] {
  const session = getOrCreateWorkspaceSession(sessionId);
  const paths = new Set<string>();
  walkSourceFiles(session.dir, session.dir, paths, 200);

  const results: SyncFileInput[] = [];
  for (const rel of Array.from(paths).sort()) {
    if (rel === 'package-lock.json') continue;
    const full = resolvePathInsideDir(session.dir, rel);
    if (!full) continue;
    try {
      const stat = fs.statSync(full);
      if (stat.size > 300_000) continue;
      const content = fs.readFileSync(full, 'utf8');
      results.push({ name: rel, content });
    } catch {
      // ignore unreadable or binary files
    }
  }
  return results;
}

function findBuildOutputDir(sessionDir: string): string | null {
  for (const candidate of ['dist', 'build']) {
    const full = resolvePathInsideDir(sessionDir, candidate);
    if (full && fs.existsSync(full) && fs.statSync(full).isDirectory()) {
      return candidate;
    }
  }
  return null;
}

function walkBuildFiles(
  distRoot: string,
  currentDir: string,
  out: BuildArtifactFile[],
  maxFiles = 500
): void {
  if (out.length >= maxFiles) return;
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (out.length >= maxFiles) break;
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      walkBuildFiles(distRoot, full, out, maxFiles);
    } else if (entry.isFile()) {
      const stat = fs.statSync(full);
      out.push({
        path: path.relative(distRoot, full).replace(/\\/g, '/'),
        size: stat.size,
      });
    }
  }
}

export function inspectBuildOutput(sessionId: string): BuildOutputSummary {
  const session = getOrCreateWorkspaceSession(sessionId);
  const outputDir = findBuildOutputDir(session.dir);
  if (!outputDir) {
    return {
      exists: false,
      outputDir: 'dist',
      hasIndexHtml: false,
      totalFiles: 0,
      totalBytes: 0,
      files: [],
    };
  }

  const distRoot = resolvePathInsideDir(session.dir, outputDir);
  if (!distRoot) {
    return {
      exists: false,
      outputDir: 'dist',
      hasIndexHtml: false,
      totalFiles: 0,
      totalBytes: 0,
      files: [],
    };
  }

  const files: BuildArtifactFile[] = [];
  walkBuildFiles(distRoot, distRoot, files);
  files.sort((a, b) => a.path.localeCompare(b.path));
  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
  const hasIndexHtml = files.some((f) => f.path === 'index.html');

  return {
    exists: files.length > 0,
    outputDir,
    hasIndexHtml,
    totalFiles: files.length,
    totalBytes,
    files,
  };
}

export function resolveDistArtifactPath(
  sessionId: string,
  requestedRelPath: string
): { fullPath: string; outputDir: string } | null {
  const session = getOrCreateWorkspaceSession(sessionId);
  const outputDir = findBuildOutputDir(session.dir);
  if (!outputDir) return null;
  const distRoot = resolvePathInsideDir(session.dir, outputDir);
  if (!distRoot) return null;

  const cleanReq = requestedRelPath.replace(/^\/+/, '') || 'index.html';
  let resolved = resolvePathInsideDir(distRoot, cleanReq);
  if (!resolved || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    // SPA fallback to dist/index.html for non-asset routes
    if (!path.extname(cleanReq)) {
      resolved = resolvePathInsideDir(distRoot, 'index.html');
    } else {
      return null;
    }
  }
  if (!resolved || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return null;
  }
  return { fullPath: resolved, outputDir };
}

/**
 * Builds a standard PKZIP archive buffer of the production dist/build directory
 * using Node's built-in zlib (deflateRawSync + crc32) with zero external packages.
 */
export function createDistZipBuffer(
  sessionId: string
): { buffer: Buffer; outputDir: string; fileCount: number } | null {
  const session = getOrCreateWorkspaceSession(sessionId);
  const outputDir = findBuildOutputDir(session.dir);
  if (!outputDir) return null;
  const distRoot = resolvePathInsideDir(session.dir, outputDir);
  if (!distRoot) return null;

  const files: BuildArtifactFile[] = [];
  walkBuildFiles(distRoot, distRoot, files);
  if (files.length === 0) return null;

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const item of files) {
    const fullPath = resolvePathInsideDir(distRoot, item.path);
    if (!fullPath) continue;
    const raw = fs.readFileSync(fullPath);
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const crc = zlib.crc32(raw) >>> 0;
    const nameBuf = Buffer.from(item.path, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8); // Deflate compression
    localHeader.writeUInt16LE(0, 10); // Mod time
    localHeader.writeUInt16LE(0, 12); // Mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // Extra length

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10); // Deflate
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return {
    buffer: Buffer.concat([...localParts, centralDirBuf, eocd]),
    outputDir,
    fileCount: files.length,
  };
}

/**
 * Safely splits a command line into chained segments (separated by `&&`) and tokens
 * without invoking a system shell.
 */
function parseCommandSegments(input: string): string[][] {
  const segments: string[][] = [];
  let currentTokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (quote) {
      if (ch === '\\' && quote === '"' && next !== undefined) {
        current += next;
        i++;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (ch === '&' && next === '&') {
      if (current) {
        currentTokens.push(current);
        current = '';
      }
      if (currentTokens.length > 0) {
        segments.push(currentTokens);
        currentTokens = [];
      }
      i++;
      continue;
    }

    if (/\s/.test(ch)) {
      if (current) {
        currentTokens.push(current);
        current = '';
      }
      continue;
    }

    // Disallow shell redirection/subshell metacharacters outside quotes
    if ([';', '|', '`', '$', '>', '<'].includes(ch)) {
      throw new Error(
        `Shell operator "${ch}" is not supported. Use direct commands or chain with "&&" (e.g. npm install && npm run build).`
      );
    }

    current += ch;
  }

  if (quote) {
    throw new Error('Unclosed quote in command.');
  }
  if (current) currentTokens.push(current);
  if (currentTokens.length > 0) segments.push(currentTokens);

  return segments;
}

function buildSanitizedEnv(sessionDir: string): NodeJS.ProcessEnv {
  const localBin = path.join(sessionDir, 'node_modules', '.bin');
  const systemPath = process.env['PATH'] || '/usr/local/bin:/usr/bin:/bin';
  return {
    PATH: `${localBin}:${systemPath}`,
    HOME: sessionDir,
    TMPDIR: sessionDir,
    TERM: 'xterm',
    CI: 'true',
    FORCE_COLOR: '0',
    npm_config_cache: path.join(sessionDir, '.npm-cache'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
  };
}

function runBuiltinCommand(
  cmd: string,
  args: string[],
  sessionDir: string,
  emit: (stream: 'stdout' | 'stderr', text: string) => void
): number | null {
  switch (cmd) {
    case 'help': {
      emit(
        'stdout',
        [
          'Available Node.js & Workspace Commands:',
          '  npm install [pkg]        Install dependencies into workspace',
          '  npm run <script>         Run a package.json script (e.g. npm run build)',
          '  node <file.js>           Run a Node.js script',
          '  npx <tool> [args]        Run local/npx tools (e.g. npx vite build, npx tsc --noEmit)',
          '  vite / tsc / tsx         Run Vite, TypeScript compiler, or tsx directly',
          '  ls [dir], cat <file>     Inspect workspace or dist/ files',
          '  mkdir, touch, cp, mv, rm Manage files inside /workspace',
          '  pwd, echo, clear         Basic utilities',
          '',
          'Tip: Chain commands with && (e.g. npm install && npm run build).',
        ].join('\n') + '\n'
      );
      return 0;
    }

    case 'pwd': {
      emit('stdout', '/workspace\n');
      return 0;
    }

    case 'echo': {
      emit('stdout', `${args.join(' ')}\n`);
      return 0;
    }

    case 'ls': {
      const targetArg = args.find((a) => !a.startsWith('-')) || '.';
      const target = resolvePathInsideDir(sessionDir, targetArg);
      if (!target || !fs.existsSync(target)) {
        emit('stderr', `ls: cannot access '${targetArg}': No such file or directory\n`);
        return 1;
      }
      const stat = fs.statSync(target);
      if (!stat.isDirectory()) {
        emit('stdout', `${targetArg} (${stat.size} B)\n`);
        return 0;
      }
      const entries = fs
        .readdirSync(target, { withFileTypes: true })
        .filter((e) => e.name !== '.npm-cache')
        .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
      if (entries.length === 0) {
        emit('stdout', '(empty directory)\n');
        return 0;
      }
      const lines = entries.map((e) => {
        if (e.isDirectory()) return `${e.name}/`;
        try {
          const s = fs.statSync(path.join(target, e.name));
          return `${e.name}  (${s.size} B)`;
        } catch {
          return e.name;
        }
      });
      emit('stdout', lines.join('\n') + '\n');
      return 0;
    }

    case 'cat': {
      const targetArg = args[0];
      if (!targetArg) {
        emit('stderr', 'cat: missing file operand\n');
        return 1;
      }
      const target = resolvePathInsideDir(sessionDir, targetArg);
      if (!target || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        emit('stderr', `cat: ${targetArg}: No such file\n`);
        return 1;
      }
      const content = fs.readFileSync(target, 'utf8');
      emit('stdout', content.endsWith('\n') ? content : `${content}\n`);
      return 0;
    }

    case 'mkdir': {
      const paths = args.filter((a) => !a.startsWith('-'));
      if (paths.length === 0) {
        emit('stderr', 'mkdir: missing operand\n');
        return 1;
      }
      for (const p of paths) {
        const target = resolvePathInsideDir(sessionDir, p);
        if (!target || target === sessionDir) {
          emit('stderr', `mkdir: invalid path '${p}'\n`);
          return 1;
        }
        fs.mkdirSync(target, { recursive: true });
      }
      return 0;
    }

    case 'touch': {
      const paths = args.filter((a) => !a.startsWith('-'));
      if (paths.length === 0) {
        emit('stderr', 'touch: missing file operand\n');
        return 1;
      }
      for (const p of paths) {
        const target = resolvePathInsideDir(sessionDir, p);
        if (!target || target === sessionDir) {
          emit('stderr', `touch: invalid path '${p}'\n`);
          return 1;
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        if (!fs.existsSync(target)) {
          fs.writeFileSync(target, '', 'utf8');
        }
      }
      return 0;
    }

    case 'rm': {
      const paths = args.filter((a) => !a.startsWith('-'));
      if (paths.length === 0) {
        emit('stderr', 'rm: missing operand\n');
        return 1;
      }
      for (const p of paths) {
        const target = resolvePathInsideDir(sessionDir, p);
        if (!target || target === sessionDir) {
          emit('stderr', `rm: cannot remove '${p}'\n`);
          return 1;
        }
        fs.rmSync(target, { recursive: true, force: true });
      }
      return 0;
    }

    case 'cp':
    case 'mv': {
      const paths = args.filter((a) => !a.startsWith('-'));
      if (paths.length !== 2) {
        emit('stderr', `${cmd}: expected <source> <destination>\n`);
        return 1;
      }
      const src = resolvePathInsideDir(sessionDir, paths[0]);
      const dst = resolvePathInsideDir(sessionDir, paths[1]);
      if (!src || !dst || src === sessionDir || dst === sessionDir || !fs.existsSync(src)) {
        emit('stderr', `${cmd}: invalid source or destination path\n`);
        return 1;
      }
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      if (cmd === 'cp') {
        fs.cpSync(src, dst, { recursive: true });
      } else {
        fs.renameSync(src, dst);
      }
      return 0;
    }

    default:
      return null;
  }
}

function resolveExecutable(cmd: string, sessionDir: string): string {
  const localCandidate = path.join(sessionDir, 'node_modules', '.bin', cmd);
  if (fs.existsSync(localCandidate)) {
    return localCandidate;
  }
  const hostBinCandidate = path.resolve('node_modules', '.bin', cmd);
  if (fs.existsSync(hostBinCandidate)) {
    return hostBinCandidate;
  }
  return cmd;
}

function validateArgsNoHostTraversal(args: string[]): void {
  for (const arg of args) {
    if (arg.startsWith('/') && !arg.startsWith('/workspace')) {
      throw new Error(`Absolute paths outside /workspace are not permitted: "${arg}"`);
    }
    if (arg.includes('..')) {
      throw new Error(`Parent directory traversal ("..") is not permitted: "${arg}"`);
    }
  }
}

export async function runTerminalCommand(
  sessionId: string,
  commandLine: string,
  emit: (stream: 'stdout' | 'stderr', text: string) => void
): Promise<{ exitCode: number; buildOutput: BuildOutputSummary; files: SyncFileInput[] }> {
  const session = getOrCreateWorkspaceSession(sessionId);
  if (session.activeProcess && !session.activeProcess.killed) {
    emit('stderr', 'A command is already running. Click Stop before starting a new command.\n');
    return {
      exitCode: 1,
      buildOutput: inspectBuildOutput(sessionId),
      files: readWorkspaceSourceFiles(sessionId),
    };
  }

  let segments: string[][];
  try {
    segments = parseCommandSegments(commandLine.trim());
  } catch (err) {
    emit('stderr', `${err instanceof Error ? err.message : 'Invalid command'}\n`);
    return {
      exitCode: 1,
      buildOutput: inspectBuildOutput(sessionId),
      files: readWorkspaceSourceFiles(sessionId),
    };
  }

  if (segments.length === 0) {
    return {
      exitCode: 0,
      buildOutput: inspectBuildOutput(sessionId),
      files: readWorkspaceSourceFiles(sessionId),
    };
  }

  let lastExitCode = 0;

  for (const tokens of segments) {
    const [rawCmd, ...args] = tokens;
    const cmd = rawCmd.trim();
    if (!cmd) continue;

    const builtinCode = runBuiltinCommand(cmd, args, session.dir, emit);
    if (builtinCode !== null) {
      lastExitCode = builtinCode;
      if (builtinCode !== 0) break;
      continue;
    }

    if (!ALLOWED_TOOL_BINARIES.has(cmd)) {
      emit(
        'stderr',
        `Command "${cmd}" is not available. Type "help" to see supported Node.js & workspace commands.\n`
      );
      lastExitCode = 127;
      break;
    }

    try {
      validateArgsNoHostTraversal(args);
    } catch (err) {
      emit('stderr', `${err instanceof Error ? err.message : 'Invalid argument'}\n`);
      lastExitCode = 1;
      break;
    }

    const executable = resolveExecutable(cmd, session.dir);

    lastExitCode = await new Promise<number>((resolve) => {
      const child = spawn(executable, args, {
        cwd: session.dir,
        env: buildSanitizedEnv(session.dir),
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      session.activeProcess = child;

      const timer = setTimeout(() => {
        if (!child.killed) {
          emit('stderr', '\nCommand timed out after 180 seconds.\n');
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }
      }, COMMAND_TIMEOUT_MS);

      child.stdout.on('data', (chunk: Buffer) => {
        emit('stdout', chunk.toString('utf8'));
      });

      child.stderr.on('data', (chunk: Buffer) => {
        emit('stderr', chunk.toString('utf8'));
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        if (session.activeProcess === child) session.activeProcess = null;
        emit('stderr', `Failed to start ${cmd}: ${err.message}\n`);
        resolve(1);
      });

      child.on('close', (code, signal) => {
        clearTimeout(timer);
        if (session.activeProcess === child) session.activeProcess = null;
        if (signal) {
          emit('stderr', `\nProcess terminated (${signal})\n`);
          resolve(130);
        } else {
          resolve(code ?? 0);
        }
      });
    });

    if (lastExitCode !== 0) break;
  }

  return {
    exitCode: lastExitCode,
    buildOutput: inspectBuildOutput(sessionId),
    files: readWorkspaceSourceFiles(sessionId),
  };
}
