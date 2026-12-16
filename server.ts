import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { WebSocketServer } from 'ws';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSessionToken,
  getRedirectUri,
  getSessionToken,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSessionToken,
} from './server/oauthHelpers.ts';
import {
  disposeLspSession,
  getOrCreateLspSession,
  handleLspMessage,
  type JsonRpcNotification,
  type JsonRpcRequest,
} from './server/lspEngine.ts';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_SCOPE = 'repo workflow user read:org write:org gist delete_repo';

const VALID_GITHUB_SEGMENT = /^[a-zA-Z0-9._-]+$/;

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function requireSessionToken(req: Request, res: Response): string | null {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({ error: 'Not authenticated with GitHub' });
    return null;
  }
  return token;
}

function validateSafeRelativePath(filePath: string): boolean {
  if (!filePath || filePath.startsWith('/') || filePath.includes('\\')) return false;
  const segments = filePath.split('/');
  return segments.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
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

// 1. Return GitHub authorization URL with single-use browser-bound CSRF state
app.get('/api/auth/url', (_req, res) => {
  const clientId = process.env['GITHUB_CLIENT_ID'];
  if (!clientId) {
    res.status(500).json({
      error: 'GITHUB_CLIENT_ID is not configured in Settings > Secrets.',
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const redirectUri = getRedirectUri('/auth/callback');
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GITHUB_SCOPE,
    state,
  });
  res.json({ url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}`, redirectUri });
});

// 2. Callback handler (both with and without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid OAuth state'));
    return;
  }

  try {
    const tokenResp = await fetch(GITHUB_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: process.env['GITHUB_CLIENT_ID'] || '',
        client_secret: process.env['GITHUB_CLIENT_SECRET'] || '',
        code,
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSessionToken(sessionId, tokenData.access_token);
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Token exchange failed'));
  }
});

// 3. Session status & authenticated GitHub profile
app.get('/api/auth/status', async (req, res) => {
  const configured = Boolean(
    process.env['GITHUB_CLIENT_ID'] && process.env['GITHUB_CLIENT_SECRET']
  );
  const redirectUri = getRedirectUri('/auth/callback');
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);

  if (!token) {
    res.json({ connected: false, configured, redirectUri });
    return;
  }

  try {
    const userRes = await githubFetch(token, '/user');
    if (!userRes.ok) {
      deleteSessionToken(sid);
      res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
      res.json({ connected: false, configured, redirectUri });
      return;
    }
    const user = (await userRes.json()) as {
      login: string;
      name: string | null;
      avatar_url: string;
    };
    res.json({
      connected: true,
      configured,
      redirectUri,
      user: {
        login: user.login,
        name: user.name,
        avatarUrl: user.avatar_url,
      },
    });
  } catch {
    res.json({ connected: true, configured, redirectUri });
  }
});

// 4. Logout (CSRF origin check enforced)
app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSessionToken(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// 5. List repositories for authenticated user
app.get('/api/github/repos', async (req, res) => {
  const token = requireSessionToken(req, res);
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

// 6. Create a new GitHub repository (CSRF origin check enforced)
app.post('/api/github/repos', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const token = requireSessionToken(req, res);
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

    // If starter template files were provided, commit them to the newly created repo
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

// 7. Fetch repository file tree (and initial contents for small text files)
app.get('/api/github/repos/:owner/:repo/tree', async (req, res) => {
  const token = requireSessionToken(req, res);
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
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`
    );

    if (refRes.status === 404 || refRes.status === 409) {
      // Empty repository with no commits yet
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

// 8. Fetch individual file content from a repository
app.get('/api/github/repos/:owner/:repo/file', async (req, res) => {
  const token = requireSessionToken(req, res);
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
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`
  );

  // Handle completely empty repo (no initial commit yet) via Contents API for first file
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
      throw new Error('Failed to initialize repository branch');
    }
    if (upserts.length === 1) {
      const initData = (await initRes.json()) as { commit?: { sha?: string } };
      return { commitSha: initData.commit?.sha || '' };
    }
    // Commit remaining files via Git Data API now that branch exists
    return commitFilesToBranch(token, owner, repo, branch, message, upserts.slice(1), deletes);
  }

  if (!refRes.ok) {
    throw new Error('Failed to resolve branch reference');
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
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs/heads/${encodeURIComponent(branch)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sha: newCommitData.sha,
      }),
    }
  );
  if (!updateRefRes.ok) {
    throw new Error('Failed to advance branch pointer');
  }

  return { commitSha: newCommitData.sha };
}

// 9. Commit and push modified/added/deleted files to GitHub (CSRF origin check enforced)
app.post('/api/github/repos/:owner/:repo/commit', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const token = requireSessionToken(req, res);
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

// 10. Language Server Protocol (HTTP JSON-RPC 2.0 fallback & diagnostics)
app.post('/api/lsp', async (req, res) => {
  if (req.headers.origin && !isAllowedRequestOrigin(req.headers.origin)) {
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
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws) => {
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

  server.on('upgrade', (req, socket, head) => {
    const reqPath = (req.url || '').split('?')[0];
    if (reqPath !== '/api/lsp') {
      socket.destroy();
      return;
    }
    if (req.headers.origin && !isAllowedRequestOrigin(req.headers.origin)) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`iPad IDE server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
