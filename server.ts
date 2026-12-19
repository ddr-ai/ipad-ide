import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type Request, type Response } from 'express';
import { WebSocketServer } from 'ws';
import {
  disposeLspSession,
  getOrCreateLspSession,
  handleLspMessage,
  type JsonRpcNotification,
  type JsonRpcRequest,
} from './server/lspEngine.ts';
import {
  createDistZipBuffer,
  disposeWorkspaceSession,
  inspectBuildOutput,
  isValidWorkspaceSessionId,
  killWorkspaceProcess,
  resolveDistArtifactPath,
  runTerminalCommand,
  syncWorkspaceFilesToDisk,
  type SyncFileInput,
} from './server/workspaceRunner.ts';
import {
  getAiProviderStatus,
  runAiAutocomplete,
  runAiGenerate,
  type AiGenerateMode,
  type AiProvider,
} from './server/aiService.ts';

const GITHUB_API_BASE = 'https://api.github.com';
const VALID_GITHUB_SEGMENT = /^[a-zA-Z0-9._-]+$/;
const PAT_COOKIE_NAME = 'ipad_ide_gh_pat';
const PAT_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

// Derive AES-256-GCM key from SESSION_SECRET or ephemeral per-process fallback
const PAT_COOKIE_KEY = crypto
  .createHash('sha256')
  .update(process.env['SESSION_SECRET'] || crypto.randomBytes(32).toString('hex'))
  .digest();

const app = express();
app.set('trust proxy', 1);
app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));

function isValidPatFormat(token: string): boolean {
  return Boolean(token && token.length <= 300 && !/[\r\n]/.test(token));
}

function encryptPatCookieValue(token: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', PAT_COOKIE_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptPatCookieValue(rawValue: unknown): string | null {
  if (typeof rawValue !== 'string' || !rawValue) return null;
  const parts = rawValue.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const authTag = Buffer.from(parts[1], 'base64url');
    const ciphertext = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || authTag.length !== 16) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', PAT_COOKIE_KEY, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return isValidPatFormat(decrypted) ? decrypted : null;
  } catch {
    return null;
  }
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  const firstProto = Array.isArray(proto) ? proto[0] : proto;
  return Boolean(req.secure || firstProto?.split(',')[0]?.trim() === 'https');
}

function buildPatCookieHeader(req: Request, value: string, maxAgeSeconds: number): string {
  const https = isHttpsRequest(req);
  const parts = [
    `${PAT_COOKIE_NAME}=${value}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  return parts.join('; ');
}

function setPatCookie(req: Request, res: Response, token: string): void {
  const encrypted = encryptPatCookieValue(token);
  res.setHeader('Set-Cookie', buildPatCookieHeader(req, encrypted, PAT_COOKIE_MAX_AGE_SECONDS));
}

function clearPatCookie(req: Request, res: Response): void {
  res.setHeader('Set-Cookie', buildPatCookieHeader(req, '', 0));
}

function isAllowedRequestOrigin(req: Request | http.IncomingMessage): boolean {
  const originHeader = req.headers.origin;
  const customHeader = req.headers['x-requested-with'];
  const hasCustomHeader = customHeader === 'ipad-ide';
  const rawCookie = req.headers.cookie || '';
  const hasPatCookie = rawCookie.includes(`${PAT_COOKIE_NAME}=`);

  if (!originHeader) {
    return hasPatCookie ? hasCustomHeader : true;
  }

  const allowedOrigins = new Set<string>();
  const appUrl = process.env['APP_URL'];
  if (appUrl) {
    try {
      allowedOrigins.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }

  const forwardedHost = req.headers['x-forwarded-host'];
  const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.headers.host;
  if (host) {
    allowedOrigins.add(`https://${host}`);
    allowedOrigins.add(`http://${host}`);
  }

  return allowedOrigins.has(originHeader);
}

function resolveGitHubToken(req: Request): { token: string; source: 'header' | 'cookie' | 'env' } | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const headerToken = auth.slice(7).trim();
    if (isValidPatFormat(headerToken)) {
      return { token: headerToken, source: 'header' };
    }
  }

  const cookieToken = decryptPatCookieValue(req.cookies?.[PAT_COOKIE_NAME]);
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }

  const envToken = (process.env['GITHUB_PAT'] || '').trim();
  if (isValidPatFormat(envToken)) {
    return { token: envToken, source: 'env' };
  }

  return null;
}

function extractBearerToken(req: Request, res: Response): string | null {
  const resolved = resolveGitHubToken(req);
  if (!resolved) {
    res.status(401).json({ error: 'GitHub Personal Access Token required' });
    return null;
  }
  return resolved.token;
}

function validateSafeRelativePath(filePath: string): boolean {
  if (!filePath || filePath.startsWith('/') || filePath.includes('\\')) return false;
  const segments = filePath.split('/');
  return segments.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
}

function encodeBranchPath(branch: string): string {
  return branch
    .split('/')
    .filter((seg) => seg.length > 0)
    .map(encodeURIComponent)
    .join('/');
}

async function readGitHubErrorMessage(res: globalThis.Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string };
    if (typeof data.message === 'string' && data.message.trim()) {
      return `${fallback}: ${data.message}`;
    }
  } catch {
    // ignore JSON parse failure
  }
  return `${fallback} (${res.status})`;
}

async function githubFetch(
  token: string,
  apiPath: string,
  init: RequestInit = {}
): Promise<globalThis.Response> {
  return fetch(`${GITHUB_API_BASE}${apiPath}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'ipad-ide-app',
      ...(init.headers || {}),
    },
  });
}

// 1a. Restore saved GitHub PAT session from encrypted HttpOnly cookie or server secret
app.get('/api/github/session', async (req, res) => {
  const resolved = resolveGitHubToken(req);
  if (!resolved) {
    res.json({ connected: false, user: null, persisted: false, source: 'none' });
    return;
  }

  try {
    const userRes = await githubFetch(resolved.token, '/user');
    if (!userRes.ok) {
      if (resolved.source === 'cookie') {
        clearPatCookie(req, res);
      }
      res.json({ connected: false, user: null, persisted: false, source: 'none' });
      return;
    }
    const user = (await userRes.json()) as {
      login: string;
      name: string | null;
      avatar_url: string;
    };
    res.json({
      connected: true,
      persisted: resolved.source === 'cookie' || resolved.source === 'env',
      source: resolved.source,
      user: {
        login: user.login,
        name: user.name,
        avatarUrl: user.avatar_url,
      },
    });
  } catch {
    res.json({ connected: false, user: null, persisted: false, source: 'none' });
  }
});

// 1b. Verify GitHub Personal Access Token and optionally persist in an encrypted HttpOnly cookie
app.post('/api/github/verify', async (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const token = extractBearerToken(req, res);
  if (!token) return;

  const body = (req.body || {}) as { remember?: boolean };
  const remember = body.remember !== false;

  try {
    const userRes = await githubFetch(token, '/user');
    if (!userRes.ok) {
      res.status(401).json({
        error:
          userRes.status === 401
            ? 'GitHub rejected this token. Check that it has not expired and includes repo access.'
            : `GitHub verification failed (${userRes.status})`,
      });
      return;
    }
    const user = (await userRes.json()) as {
      login: string;
      name: string | null;
      avatar_url: string;
    };

    if (remember) {
      setPatCookie(req, res, token);
    } else {
      clearPatCookie(req, res);
    }

    res.json({
      persisted: remember,
      user: {
        login: user.login,
        name: user.name,
        avatarUrl: user.avatar_url,
      },
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to reach GitHub API',
    });
  }
});

// 1c. Clear stored GitHub PAT cookie
app.post('/api/github/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  clearPatCookie(req, res);
  res.json({ ok: true });
});

// 2. List repositories for PAT owner
app.get('/api/github/repos', async (req, res) => {
  const token = extractBearerToken(req, res);
  if (!token) return;

  try {
    const ghRes = await githubFetch(
      token,
      '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member'
    );
    const data = (await ghRes.json()) as unknown;
    if (!ghRes.ok) {
      res.status(ghRes.status).json({ error: 'Failed to load GitHub repositories', details: data });
      return;
    }
    const repos = Array.isArray(data)
      ? data.map((r: Record<string, unknown>) => ({
          id: r['id'],
          name: r['name'],
          fullName: r['full_name'],
          owner: (r['owner'] as Record<string, unknown> | undefined)?.['login'],
          private: Boolean(r['private']),
          description: r['description'] || '',
          defaultBranch: r['default_branch'] || 'main',
          updatedAt: r['updated_at'],
          htmlUrl: r['html_url'],
        }))
      : [];
    res.json({ repos });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'GitHub request failed' });
  }
});

// 3. Create a new GitHub repository
app.post('/api/github/repos', async (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const token = extractBearerToken(req, res);
  if (!token) return;

  const body = (req.body || {}) as {
    name?: string;
    description?: string;
    isPrivate?: boolean;
    templateFiles?: Array<{ path: string; content: string }>;
  };

  const repoName = typeof body.name === 'string' ? body.name.trim() : '';
  if (!repoName || !VALID_GITHUB_SEGMENT.test(repoName)) {
    res.status(400).json({ error: 'Invalid repository name' });
    return;
  }

  try {
    const createRes = await githubFetch(token, '/user/repos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: repoName,
        description: typeof body.description === 'string' ? body.description.trim() : '',
        private: Boolean(body.isPrivate),
        auto_init: true,
      }),
    });

    const created = (await createRes.json()) as Record<string, unknown>;
    if (!createRes.ok) {
      res.status(createRes.status).json({
        error: String(created['message'] || 'Failed to create repository'),
      });
      return;
    }

    const ownerObj = created['owner'] as Record<string, unknown> | undefined;
    const owner = String(ownerObj?.['login'] || '');
    const defaultBranch = String(created['default_branch'] || 'main');

    if (Array.isArray(body.templateFiles) && body.templateFiles.length > 0 && owner) {
      const validFiles = body.templateFiles.filter(
        (f) => typeof f.path === 'string' && typeof f.content === 'string' && validateSafeRelativePath(f.path)
      );
      if (validFiles.length > 0) {
        await commitFilesToBranch(
          token,
          owner,
          repoName,
          defaultBranch,
          'Initialize starter files from iPad IDE',
          validFiles,
          []
        );
      }
    }

    res.status(201).json({
      repo: {
        id: created['id'],
        name: created['name'],
        fullName: created['full_name'],
        owner,
        private: Boolean(created['private']),
        description: created['description'] || '',
        defaultBranch,
        htmlUrl: created['html_url'],
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create repo' });
  }
});

// 3b. List branches for a repository
app.get('/api/github/repos/:owner/:repo/branches', async (req, res) => {
  const token = extractBearerToken(req, res);
  if (!token) return;

  const { owner, repo } = req.params;
  if (!VALID_GITHUB_SEGMENT.test(owner) || !VALID_GITHUB_SEGMENT.test(repo)) {
    res.status(400).json({ error: 'Invalid owner or repository name' });
    return;
  }

  try {
    const branchesRes = await githubFetch(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`
    );
    if (!branchesRes.ok) {
      const errMsg = await readGitHubErrorMessage(branchesRes, 'Failed to load branches');
      res.status(branchesRes.status).json({ error: errMsg });
      return;
    }
    const data = (await branchesRes.json()) as Array<{ name?: string; protected?: boolean }>;
    const branches = Array.isArray(data)
      ? data
          .filter((b) => typeof b.name === 'string' && b.name.length > 0)
          .map((b) => ({ name: b.name as string, protected: Boolean(b.protected) }))
      : [];
    res.json({ branches });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load branches' });
  }
});

function isValidGitBranchName(branch: string): boolean {
  if (!branch || branch.length > 200) return false;
  if (branch.startsWith('/') || branch.endsWith('/') || branch.startsWith('.') || branch.endsWith('.')) {
    return false;
  }
  if (branch.endsWith('.lock') || branch.includes('..') || branch.includes('//') || branch.includes('@{')) {
    return false;
  }
  if (/[\s~^:?*[\]\\]/.test(branch) || /[\x00-\x1f\x7f]/.test(branch)) {
    return false;
  }
  return true;
}

// 3c. Create a new branch from an existing source branch (or repo default branch)
app.post('/api/github/repos/:owner/:repo/branches', async (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const token = extractBearerToken(req, res);
  if (!token) return;

  const { owner, repo } = req.params;
  if (!VALID_GITHUB_SEGMENT.test(owner) || !VALID_GITHUB_SEGMENT.test(repo)) {
    res.status(400).json({ error: 'Invalid owner or repository name' });
    return;
  }

  const body = (req.body || {}) as {
    newBranch?: string;
    sourceBranch?: string;
  };

  const newBranch = typeof body.newBranch === 'string' ? body.newBranch.trim() : '';
  if (!isValidGitBranchName(newBranch)) {
    res.status(400).json({
      error:
        'Invalid branch name. Avoid spaces, "..", or special characters like ~ ^ : ? * [ \\',
    });
    return;
  }

  try {
    let sourceBranch = typeof body.sourceBranch === 'string' ? body.sourceBranch.trim() : '';
    if (!sourceBranch) {
      const repoRes = await githubFetch(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
      );
      if (!repoRes.ok) {
        const errMsg = await readGitHubErrorMessage(repoRes, 'Repository not found');
        res.status(repoRes.status).json({ error: errMsg });
        return;
      }
      const repoMeta = (await repoRes.json()) as { default_branch?: string };
      sourceBranch = repoMeta.default_branch || 'main';
    }

    if (!isValidGitBranchName(sourceBranch)) {
      res.status(400).json({ error: 'Invalid source branch name' });
      return;
    }

    const refRes = await githubFetch(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeBranchPath(sourceBranch)}`
    );
    if (!refRes.ok) {
      const errMsg = await readGitHubErrorMessage(
        refRes,
        `Could not read source branch "${sourceBranch}"`
      );
      res.status(refRes.status).json({ error: errMsg });
      return;
    }

    const refData = (await refRes.json()) as { object?: { sha?: string } };
    const sourceSha = refData.object?.sha;
    if (!sourceSha) {
      res.status(400).json({ error: `Source branch "${sourceBranch}" has no commits to clone.` });
      return;
    }

    const createRes = await githubFetch(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref: `refs/heads/${newBranch}`,
          sha: sourceSha,
        }),
      }
    );

    if (!createRes.ok) {
      const errMsg = await readGitHubErrorMessage(
        createRes,
        `Failed to create branch "${newBranch}"`
      );
      res.status(createRes.status).json({ error: errMsg });
      return;
    }

    res.status(201).json({
      ok: true,
      branch: newBranch,
      sourceBranch,
      sha: sourceSha,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create branch' });
  }
});

// 4. Fetch repository file tree
app.get('/api/github/repos/:owner/:repo/tree', async (req, res) => {
  const token = extractBearerToken(req, res);
  if (!token) return;

  const { owner, repo } = req.params;
  if (!VALID_GITHUB_SEGMENT.test(owner) || !VALID_GITHUB_SEGMENT.test(repo)) {
    res.status(400).json({ error: 'Invalid owner or repository name' });
    return;
  }

  try {
    const repoRes = await githubFetch(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
    );
    if (!repoRes.ok) {
      res.status(repoRes.status).json({ error: 'Repository not found' });
      return;
    }
    const repoMeta = (await repoRes.json()) as {
      default_branch?: string;
      full_name?: string;
      html_url?: string;
      private?: boolean;
    };
    const branch =
      typeof req.query['branch'] === 'string' && req.query['branch'].trim()
        ? req.query['branch'].trim()
        : repoMeta.default_branch || 'main';

    const refRes = await githubFetch(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeBranchPath(branch)}`
    );

    if (refRes.status === 404 || refRes.status === 409) {
      res.json({
        owner,
        repo,
        fullName: repoMeta.full_name || `${owner}/${repo}`,
        branch,
        empty: true,
        entries: [],
      });
      return;
    }

    if (!refRes.ok) {
      res.status(refRes.status).json({ error: 'Failed to read repository branch' });
      return;
    }

    const refData = (await refRes.json()) as { object?: { sha?: string } };
    const commitSha = refData.object?.sha;
    if (!commitSha) {
      res.json({ owner, repo, fullName: `${owner}/${repo}`, branch, empty: true, entries: [] });
      return;
    }

    const treeRes = await githubFetch(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(commitSha)}?recursive=1`
    );
    if (!treeRes.ok) {
      res.status(treeRes.status).json({ error: 'Failed to fetch repository tree' });
      return;
    }

    const treeData = (await treeRes.json()) as {
      tree?: Array<{ path: string; type: string; sha: string; size?: number }>;
    };

    const blobs = (treeData.tree || [])
      .filter(
        (item) =>
          item.type === 'blob' &&
          (item.size ?? 0) <= 500_000 &&
          validateSafeRelativePath(item.path)
      )
      .slice(0, 250);

    res.json({
      owner,
      repo,
      fullName: repoMeta.full_name || `${owner}/${repo}`,
      htmlUrl: repoMeta.html_url,
      private: Boolean(repoMeta.private),
      branch,
      commitSha,
      empty: blobs.length === 0,
      entries: blobs.map((b) => ({ path: b.path, sha: b.sha, size: b.size ?? 0 })),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load tree' });
  }
});

// 5. Fetch individual file content from a repository
app.get('/api/github/repos/:owner/:repo/file', async (req, res) => {
  const token = extractBearerToken(req, res);
  if (!token) return;

  const { owner, repo } = req.params;
  const filePath = typeof req.query['path'] === 'string' ? req.query['path'] : '';
  const ref = typeof req.query['ref'] === 'string' ? req.query['ref'] : 'main';

  if (
    !VALID_GITHUB_SEGMENT.test(owner) ||
    !VALID_GITHUB_SEGMENT.test(repo) ||
    !validateSafeRelativePath(filePath)
  ) {
    res.status(400).json({ error: 'Invalid repository or file path' });
    return;
  }

  try {
    const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
    const fileRes = await githubFetch(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`
    );
    if (!fileRes.ok) {
      res.status(fileRes.status).json({ error: 'Failed to load file content' });
      return;
    }
    const fileData = (await fileRes.json()) as {
      content?: string;
      encoding?: string;
      sha?: string;
      size?: number;
    };

    const content =
      fileData.encoding === 'base64' && typeof fileData.content === 'string'
        ? Buffer.from(fileData.content.replace(/\n/g, ''), 'base64').toString('utf8')
        : '';

    res.json({
      path: filePath,
      sha: fileData.sha,
      content,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to read file' });
  }
});

async function commitFilesToBranch(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  message: string,
  upserts: Array<{ path: string; content: string }>,
  deletes: string[]
): Promise<{ commitSha: string }> {
  const refRes = await githubFetch(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeBranchPath(branch)}`
  );

  if (refRes.status === 404 || refRes.status === 409) {
    if (upserts.length === 0) {
      throw new Error('Cannot commit empty file set to an uninitialized repository');
    }
    const first = upserts[0];
    const encodedPath = first.path.split('/').map(encodeURIComponent).join('/');
    const initRes = await githubFetch(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          content: Buffer.from(first.content, 'utf8').toString('base64'),
          branch,
        }),
      }
    );
    if (!initRes.ok) {
      throw new Error(await readGitHubErrorMessage(initRes, 'Failed to initialize repository branch'));
    }
    if (upserts.length === 1) {
      const initData = (await initRes.json()) as { commit?: { sha?: string } };
      return { commitSha: initData.commit?.sha || '' };
    }
    return commitFilesToBranch(token, owner, repo, branch, message, upserts.slice(1), deletes);
  }

  if (!refRes.ok) {
    throw new Error(await readGitHubErrorMessage(refRes, `Failed to resolve branch "${branch}"`));
  }

  const refData = (await refRes.json()) as { object?: { sha?: string } };
  const parentCommitSha = refData.object?.sha;
  if (!parentCommitSha) {
    throw new Error('Branch has no commit SHA');
  }

  const commitRes = await githubFetch(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits/${encodeURIComponent(parentCommitSha)}`
  );
  if (!commitRes.ok) {
    throw new Error('Failed to read base commit');
  }
  const commitData = (await commitRes.json()) as { tree?: { sha?: string } };
  const baseTreeSha = commitData.tree?.sha;
  if (!baseTreeSha) {
    throw new Error('Base commit has no tree SHA');
  }

  const treeItems: Array<{
    path: string;
    mode: string;
    type: string;
    sha: string | null;
  }> = [];

  for (const file of upserts) {
    const blobRes = await githubFetch(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: Buffer.from(file.content, 'utf8').toString('base64'),
          encoding: 'base64',
        }),
      }
    );
    if (!blobRes.ok) {
      throw new Error(`Failed to upload blob for ${file.path}`);
    }
    const blobData = (await blobRes.json()) as { sha: string };
    treeItems.push({
      path: file.path,
      mode: '100644',
      type: 'blob',
      sha: blobData.sha,
    });
  }

  for (const delPath of deletes) {
    treeItems.push({
      path: delPath,
      mode: '100644',
      type: 'blob',
      sha: null,
    });
  }

  const newTreeRes = await githubFetch(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeItems,
      }),
    }
  );
  if (!newTreeRes.ok) {
    throw new Error('Failed to create Git tree');
  }
  const newTreeData = (await newTreeRes.json()) as { sha: string };

  const newCommitRes = await githubFetch(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        tree: newTreeData.sha,
        parents: [parentCommitSha],
      }),
    }
  );
  if (!newCommitRes.ok) {
    throw new Error('Failed to create commit');
  }
  const newCommitData = (await newCommitRes.json()) as { sha: string };

  const updateRefRes = await githubFetch(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs/heads/${encodeBranchPath(branch)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sha: newCommitData.sha,
      }),
    }
  );
  if (!updateRefRes.ok) {
    throw new Error(
      await readGitHubErrorMessage(updateRefRes, `Failed to push commit to branch "${branch}"`)
    );
  }

  return { commitSha: newCommitData.sha };
}

// 6. Commit and push modified/added/deleted files to GitHub
app.post('/api/github/repos/:owner/:repo/commit', async (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const token = extractBearerToken(req, res);
  if (!token) return;

  const { owner, repo } = req.params;
  if (!VALID_GITHUB_SEGMENT.test(owner) || !VALID_GITHUB_SEGMENT.test(repo)) {
    res.status(400).json({ error: 'Invalid owner or repository name' });
    return;
  }

  const body = (req.body || {}) as {
    branch?: string;
    message?: string;
    upserts?: Array<{ path: string; content: string }>;
    deletes?: string[];
  };

  const branch = typeof body.branch === 'string' && body.branch.trim() ? body.branch.trim() : 'main';
  const message =
    typeof body.message === 'string' && body.message.trim()
      ? body.message.trim()
      : 'Update files from iPad IDE';

  const upserts = Array.isArray(body.upserts)
    ? body.upserts.filter(
        (f) => typeof f.path === 'string' && typeof f.content === 'string' && validateSafeRelativePath(f.path)
      )
    : [];
  const deletes = Array.isArray(body.deletes)
    ? body.deletes.filter((p) => typeof p === 'string' && validateSafeRelativePath(p))
    : [];

  if (upserts.length === 0 && deletes.length === 0) {
    res.status(400).json({ error: 'No changes to commit' });
    return;
  }

  try {
    const result = await commitFilesToBranch(token, owner, repo, branch, message, upserts, deletes);
    res.json({ ok: true, commitSha: result.commitSha });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Commit failed' });
  }
});

// 7. Node.js Workspace Sync, Terminal Fallback, Production dist/ Preview & ZIP Download
app.post('/api/workspace/:sessionId/sync', (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const { sessionId } = req.params;
  if (!isValidWorkspaceSessionId(sessionId)) {
    res.status(400).json({ error: 'Invalid workspace session' });
    return;
  }
  const body = (req.body || {}) as { files?: SyncFileInput[] };
  const files = Array.isArray(body.files) ? body.files : [];
  try {
    syncWorkspaceFilesToDisk(sessionId, files);
    const buildOutput = inspectBuildOutput(sessionId);
    res.json({ ok: true, buildOutput });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Workspace sync failed' });
  }
});

app.get('/api/workspace/:sessionId/dist', (req, res) => {
  const { sessionId } = req.params;
  if (!isValidWorkspaceSessionId(sessionId)) {
    res.status(400).json({ error: 'Invalid workspace session' });
    return;
  }
  try {
    res.json(inspectBuildOutput(sessionId));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect dist/' });
  }
});

app.get('/api/workspace/:sessionId/download-dist', (req, res) => {
  const { sessionId } = req.params;
  if (!isValidWorkspaceSessionId(sessionId)) {
    res.status(400).json({ error: 'Invalid workspace session' });
    return;
  }
  try {
    const archive = createDistZipBuffer(sessionId);
    if (!archive) {
      res.status(404).json({ error: 'No production build folder (dist/) found yet. Run npm run build first.' });
      return;
    }
    const rawName = typeof req.query['name'] === 'string' ? req.query['name'] : 'production';
    const safeName = rawName.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').slice(0, 48) || 'production';
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}-${archive.outputDir}.zip"`
    );
    res.send(archive.buffer);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to package dist/' });
  }
});

app.post('/api/workspace/:sessionId/exec', async (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const { sessionId } = req.params;
  if (!isValidWorkspaceSessionId(sessionId)) {
    res.status(400).json({ error: 'Invalid workspace session' });
    return;
  }
  const body = (req.body || {}) as { command?: string; files?: SyncFileInput[] };
  if (typeof body.command !== 'string' || !body.command.trim()) {
    res.status(400).json({ error: 'Command is required' });
    return;
  }
  try {
    if (Array.isArray(body.files)) {
      syncWorkspaceFilesToDisk(sessionId, body.files);
    }
    const chunks: Array<{ stream: 'stdout' | 'stderr'; text: string }> = [];
    const result = await runTerminalCommand(sessionId, body.command, (stream, text) => {
      chunks.push({ stream, text });
    });
    res.json({
      exitCode: result.exitCode,
      chunks,
      buildOutput: result.buildOutput,
      files: result.files,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Command execution failed' });
  }
});

app.post('/api/workspace/:sessionId/kill', (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const { sessionId } = req.params;
  if (!isValidWorkspaceSessionId(sessionId)) {
    res.status(400).json({ error: 'Invalid workspace session' });
    return;
  }
  res.json({ killed: killWorkspaceProcess(sessionId) });
});

app.delete('/api/workspace/:sessionId', (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const { sessionId } = req.params;
  if (!isValidWorkspaceSessionId(sessionId)) {
    res.status(400).json({ error: 'Invalid workspace session' });
    return;
  }
  disposeWorkspaceSession(sessionId);
  res.json({ ok: true });
});

// Serve built production dist/ folder live for previewing compiled React/Vite apps
app.get(/^\/api\/workspace\/([a-zA-Z0-9_-]{8,64})\/preview(?:\/(.*))?$/, (req, res) => {
  const sessionId = req.params[0];
  const relAsset = req.params[1] || 'index.html';
  if (!isValidWorkspaceSessionId(sessionId)) {
    res.status(400).send('Invalid workspace session');
    return;
  }
  const resolved = resolveDistArtifactPath(sessionId, relAsset);
  if (!resolved) {
    res
      .status(404)
      .type('text/plain')
      .send('Production build output not found. Run "npm run build" in the terminal first.');
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');

  // Rewrite root-relative Vite asset paths inside preview HTML only so builds with default base="/" render seamlessly
  if (path.basename(resolved.fullPath).toLowerCase() === 'index.html') {
    const baseHref = `/api/workspace/${encodeURIComponent(sessionId)}/preview/`;
    let html = fs.readFileSync(resolved.fullPath, 'utf8');
    html = html
      .replace(/(src|href)="\/(?!\/)/g, `$1="${baseHref}`)
      .replace(/(src|href)='\/(?!\/)/g, `$1='${baseHref}`);
    res.type('html').send(html);
    return;
  }

  res.sendFile(resolved.fullPath);
});

// 8. Language Server Protocol (HTTP JSON-RPC 2.0 fallback & diagnostics)
app.post('/api/lsp', async (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sessionHeader = req.headers['x-lsp-session'];
  const sessionKey =
    typeof sessionHeader === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(sessionHeader)
      ? sessionHeader
      : 'default-http-lsp';

  const body = req.body as JsonRpcRequest | JsonRpcRequest[] | undefined;
  if (!body || typeof body !== 'object') {
    res.status(400).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC request' },
    });
    return;
  }

  const engine = getOrCreateLspSession(sessionKey);
  const notifications: JsonRpcNotification[] = [];

  if (Array.isArray(body)) {
    const rawResponses = await Promise.all(
      body.map((item) =>
        handleLspMessage(engine, item, (note) => notifications.push(note))
      )
    );
    const responses = rawResponses.filter((r) => r !== null);
    res.json({ responses, notifications });
    return;
  }

  const response = await handleLspMessage(engine, body, (note) => notifications.push(note));
  res.json({
    ...(response || { jsonrpc: '2.0', id: body.id ?? null, result: null }),
    notifications,
  });
});

// 9. AI Assistant Proxy Routes (Gemini AI & Mistral AI)
function extractOptionalHeaderKey(req: Request, headerName: string): string | undefined {
  const raw = req.headers[headerName];
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 300 || /[\r\n]/.test(trimmed)) return undefined;
  return trimmed;
}

app.get('/api/ai/status', (_req, res) => {
  res.json({ providers: getAiProviderStatus() });
});

app.post('/api/ai/complete', async (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const body = (req.body || {}) as {
    provider?: string;
    fileName?: string;
    language?: string;
    prefix?: string;
    suffix?: string;
  };

  const provider: AiProvider = body.provider === 'mistral' ? 'mistral' : 'gemini';
  const fileName = typeof body.fileName === 'string' ? body.fileName.slice(0, 200) : 'untitled.ts';
  const language = typeof body.language === 'string' ? body.language.slice(0, 40) : 'typescript';
  const prefix = typeof body.prefix === 'string' ? body.prefix : '';
  const suffix = typeof body.suffix === 'string' ? body.suffix : '';
  const apiKeyOverride = extractOptionalHeaderKey(
    req,
    provider === 'mistral' ? 'x-mistral-api-key' : 'x-gemini-api-key'
  );

  if (!prefix.trim() && !suffix.trim()) {
    res.json({ completion: '', provider });
    return;
  }

  try {
    const result = await runAiAutocomplete({
      provider,
      fileName,
      language,
      prefix,
      suffix,
      apiKeyOverride,
    });
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'AI autocomplete failed',
    });
  }
});

app.post('/api/ai/generate', async (req, res) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const body = (req.body || {}) as {
    provider?: string;
    prompt?: string;
    mode?: string;
    activeFile?: { name?: string; language?: string; content?: string };
    projectFiles?: Array<{ name?: string; language?: string }>;
    history?: Array<{ role?: string; text?: string }>;
  };

  const provider: AiProvider = body.provider === 'mistral' ? 'mistral' : 'gemini';
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 8000) : '';
  if (!prompt) {
    res.status(400).json({ error: 'Prompt is required' });
    return;
  }

  const apiKeyOverride = extractOptionalHeaderKey(
    req,
    provider === 'mistral' ? 'x-mistral-api-key' : 'x-gemini-api-key'
  );

  const allowedModes: AiGenerateMode[] = ['generate', 'refactor', 'fix', 'explain'];
  const mode: AiGenerateMode =
    typeof body.mode === 'string' && allowedModes.includes(body.mode as AiGenerateMode)
      ? (body.mode as AiGenerateMode)
      : 'generate';

  const activeFile =
    body.activeFile &&
    typeof body.activeFile.name === 'string' &&
    typeof body.activeFile.content === 'string'
      ? {
          name: body.activeFile.name.slice(0, 200),
          language:
            typeof body.activeFile.language === 'string'
              ? body.activeFile.language.slice(0, 40)
              : 'plaintext',
          content: body.activeFile.content.slice(0, 20_000),
        }
      : undefined;

  const projectFiles = Array.isArray(body.projectFiles)
    ? body.projectFiles
        .filter((f) => f && typeof f.name === 'string')
        .slice(0, 40)
        .map((f) => ({
          name: String(f.name).slice(0, 200),
          language: typeof f.language === 'string' ? f.language.slice(0, 40) : 'plaintext',
        }))
    : undefined;

  const history = Array.isArray(body.history)
    ? body.history
        .filter(
          (m) =>
            m &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.text === 'string'
        )
        .slice(-8)
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          text: String(m.text).slice(0, 3000),
        }))
    : undefined;

  try {
    const result = await runAiGenerate({
      provider,
      prompt,
      mode,
      apiKeyOverride,
      activeFile,
      projectFiles,
      history,
    });
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'AI generation failed',
    });
  }
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const lspWss = new WebSocketServer({ noServer: true });
  const termWss = new WebSocketServer({ noServer: true });

  lspWss.on('connection', (ws) => {
    const sessionKey = `ws-${crypto.randomUUID()}`;
    const engine = getOrCreateLspSession(sessionKey);

    ws.on('message', async (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as JsonRpcRequest;
        const response = await handleLspMessage(engine, parsed, (note) => {
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify(note));
          }
        });
        if (response && ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify(response));
        }
      } catch {
        if (ws.readyState === ws.OPEN) {
          ws.send(
            JSON.stringify({
              jsonrpc: '2.0',
              id: null,
              error: { code: -32700, message: 'Parse error' },
            })
          );
        }
      }
    });

    ws.on('close', () => {
      disposeLspSession(sessionKey);
    });
  });

  termWss.on('connection', (ws) => {
    let activeSessionId: string | null = null;

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          sessionId?: string;
          command?: string;
          files?: SyncFileInput[];
        };

        const sessionId = typeof msg.sessionId === 'string' ? msg.sessionId : activeSessionId;
        if (!sessionId || !isValidWorkspaceSessionId(sessionId)) {
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: 'error', text: 'Invalid workspace session ID' }));
          }
          return;
        }
        activeSessionId = sessionId;

        if (msg.type === 'kill') {
          killWorkspaceProcess(sessionId);
          return;
        }

        if (msg.type === 'exec' && typeof msg.command === 'string') {
          if (Array.isArray(msg.files)) {
            syncWorkspaceFilesToDisk(sessionId, msg.files);
          }
          const result = await runTerminalCommand(sessionId, msg.command, (stream, text) => {
            if (ws.readyState === ws.OPEN) {
              ws.send(JSON.stringify({ type: stream, text }));
            }
          });
          if (ws.readyState === ws.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'exit',
                exitCode: result.exitCode,
                buildOutput: result.buildOutput,
                files: result.files,
              })
            );
          }
        }
      } catch (err) {
        if (ws.readyState === ws.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'error',
              text: err instanceof Error ? err.message : 'Terminal error',
            })
          );
        }
      }
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const reqPath = (req.url || '').split('?')[0];
    if (!isAllowedRequestOrigin(req)) {
      socket.destroy();
      return;
    }
    if (reqPath === '/api/lsp') {
      lspWss.handleUpgrade(req, socket, head, (ws) => {
        lspWss.emit('connection', ws, req);
      });
      return;
    }
    if (reqPath === '/api/terminal') {
      termWss.handleUpgrade(req, socket, head, (ws) => {
        termWss.emit('connection', ws, req);
      });
      return;
    }
    socket.destroy();
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`iPad IDE server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
