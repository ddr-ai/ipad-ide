# iPad IDE PWA - Implementation Blueprint

## Executive Summary

A Progressive Web App IDE for iPad (7th/8th gen screen sizes: 1024×768, 1180×820) with GitHub integration, multi-tab editing, file explorer, and in-browser compilation for Rust (WASM) and Python (Pyodide). Built as a static PWA deployable to GitHub Pages.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                      Browser (iPad Safari)                       │
├─────────────────────────────────────────────────────────────────┤
│  Service Worker (Cache API)                                      │
│  ├── App Shell (HTML/CSS/JS) - Cached offline                   │
│  ├── CodeMirror 6 bundles - Cached offline                      │
│  └── Language packs - Cached on demand                          │
├─────────────────────────────────────────────────────────────────┤
│  Main Thread (UI)                                                │
│  ├── Lit Components (Shell, Tabs, Explorer, Editor, Status)     │
│  ├── CodeMirror 6 Editor Instances (per tab)                    │
│  ├── GitHub OAuth (PKCE) + API Client                           │
│  ├── OPFS File System Manager                                   │
│  └── Project State Manager (active repo, tabs, unsaved changes) │
├─────────────────────────────────────────────────────────────────┤
│  Web Workers                                                      │
│  ├── Rust Compiler Worker (wasm-pack + webpack)                 │
│  ├── Pyodide Worker (Python execution)                          │
│  └── CodeMirror WebWorker (optional parsing offload)            │
├─────────────────────────────────────────────────────────────────┤
│  Origin Private File System (OPFS)                               │
│  └── /projects/{owner}/{repo}/ - mirrored repo structure        │
└─────────────────────────────────────────────────────────────────┘
```

---

## Technology Stack

| Layer | Choice | Rationale |
|-------|--------|-----------|
| **Editor** | CodeMirror 6 | Lightweight (~200KB), modular, excellent mobile touch, Tree-sitter via Lezer |
| **UI** | Vanilla TS + Lit 3 | ~5KB, Web Components, Shadow DOM, no VDOM overhead, fast on iPad |
| **File System** | OPFS (Origin Private File System) | Native file handles, sandboxed, fast, persists across sessions |
| **Auth** | GitHub OAuth 2.0 + PKCE | Secure, works on static hosting, tokens in memory only |
| **Deployment** | GitHub Pages | Free, custom domain support, automatic HTTPS |
| **Rust → WASM** | wasm-pack + webpack in Web Worker | True browser compilation, no backend needed |
| **Python** | Pyodide 0.26+ | Full CPython, NumPy/Pandas, micropip for packages |
| **Language Packs** | @codemirror/lang-* | Official, tree-shakable, maintained |
| **State** | Lit reactive properties + custom stores | Simple, no external deps |

---

## Project Structure

```
ipad-ide/
├── public/
│   ├── index.html                 # PWA entry point
│   ├── manifest.json              # PWA manifest
│   ├── sw.js                      # Service Worker
│   ├── offline.html               # Offline fallback
│   └── icons/                     # PWA icons (192, 512, maskable)
├── src/
│   ├── main.ts                    # App bootstrap
│   ├── components/
│   │   ├── ide-shell.ts           # Root layout (header, sidebar, editor, status)
│   │   ├── tab-bar.ts             # Horizontal tabs with overflow menu
│   │   ├── file-explorer.ts       # Tree view with rename/delete/create
│   │   ├── editor-tab.ts          # CodeMirror 6 wrapper per tab
│   │   ├── status-bar.ts          # Git status, language, line/col, sync state
│   │   ├── project-switcher.ts    # Dropdown to switch repos
│   │   ├── auth-gate.ts           # OAuth login screen
│   │   ├── project-creator.ts     # New project modal with templates
│   │   ├── rust-compiler-panel.ts # WASM compile output + run
│   │   ├── python-repl-panel.ts   # Pyodide REPL + output
│   │   └── confirm-dialog.ts      # Reusable confirm dialogs
│   ├── services/
│   │   ├── github-auth.ts         # PKCE OAuth flow, token management
│   │   ├── github-api.ts          # REST/GraphQL client (repos, files, commits)
│   │   ├── opfs-manager.ts        # OPFS CRUD, sync, watch
│   │   ├── project-store.ts       # Active project state, tabs, unsaved map
│   │   ├── sync-engine.ts         # Bidirectional GitHub ↔ OPFS sync
│   │   ├── rust-compiler.ts       # Web Worker wasm-pack orchestration
│   │   ├── pyodide-manager.ts     # Pyodide init, micropip, execution
│   │   └── language-registry.ts   # Dynamic CodeMirror language loading
│   ├── workers/
│   │   ├── rust-compiler.worker.ts  # wasm-pack compilation logic
│   │   ├── pyodide.worker.ts        # Python execution sandbox
│   │   └── cm-parser.worker.ts      # Optional CodeMirror parsing offload
│   ├── styles/
│   │   ├── global.css             # CSS custom properties, reset
│   │   ├── layout.css             # Grid/flex layout for iPad sizes
│   │   ├── components.css         # Component-scoped styles
│   │   └── codemirror-theme.css   # Custom VS Code Dark+ theme
│   └── types/
│       ├── github.ts              # GitHub API types
│       ├── project.ts             # Project, File, Tab types
│       └── worker-messages.ts     # Worker protocol types
├── templates/
│   ├── blank/
│   ├── html-css-js/
│   ├── typescript/
│   ├── python/
│   └── rust/
├── package.json
├── tsconfig.json
├── vite.config.ts                 # Build config (code splitting, worker import)
├── .github/
│   └── workflows/
│       └── deploy-pages.yml       # GitHub Pages deploy
└── README.md
```

---

## Key Components Specification

### 1. Authentication Gate (`auth-gate.ts`)

**Flow**: PKCE OAuth 2.0 for GitHub

```typescript
// PKCE Flow
1. Generate code_verifier (128-char random) + code_challenge (S256)
2. Store verifier in sessionStorage
3. Redirect to: https://github.com/login/oauth/authorize
   ?client_id={CLIENT_ID}
   &redirect_uri={ORIGIN}/callback.html
   &scope=repo
   &state={random}
   &code_challenge={challenge}
   &code_challenge_method=S256
4. GitHub redirects to /callback.html?code={auth_code}
5. callback.html exchanges code for token via GitHub API (client-side)
6. Store access_token in memory (not localStorage)
7. Redirect to app with token in hash fragment
8. App reads token, validates, initializes GitHub API client
```

**Files**:
- `src/services/github-auth.ts` - PKCE logic, token refresh
- `public/callback.html` - Minimal callback handler
- `src/components/auth-gate.ts` - Login UI, redirects

### 2. Project Creator (`project-creator.ts`)

**Two Flows**:

**Flow A: GitHub First**
1. User enters repo name, description, visibility
2. GitHub API: `POST /user/repos` → creates empty repo
3. Clone default branch to OPFS: `GET /repos/{owner}/{repo}/git/trees/main?recursive=1`
4. Write files to OPFS
5. Open in IDE

**Flow B: Local First**
1. User selects template (blank, html-css-js, typescript, python, rust)
2. Template files written to OPFS `/projects/{temp-id}/`
3. User clicks "Publish to GitHub"
4. Create repo via API
5. Push all files via `PUT /repos/{owner}/{repo}/contents/{path}` (batch via tree API)
6. Set upstream, switch to Flow A model

**Templates** (in `templates/`):
- `blank/` - `.gitignore`, `README.md`
- `html-css-js/` - `index.html`, `style.css`, `script.js`
- `typescript/` - `package.json`, `tsconfig.json`, `src/index.ts`, `vite.config.ts`
- `python/` - `main.py`, `requirements.txt`, `pyproject.toml`
- `rust/` - `Cargo.toml`, `src/main.rs`, `.gitignore`

### 3. File Explorer (`file-explorer.ts`)

**Features**:
- Virtualized tree (render only visible nodes)
- Context menu: New File, New Folder, Rename, Delete, Duplicate
- Drag-drop reorder (future)
- Git status badges (M, A, D, ?) via sync-engine
- Keyboard navigation (Arrow keys, Enter, Escape)
- Touch: tap to select, long-press for context menu

**OPFS Structure**:
```
/projects/
  └── {owner}/
      └── {repo}/
          ├── .git/              # Not stored in OPFS (metadata only)
          ├── src/
          │   └── main.ts
          ├── index.html
          └── package.json
```

### 4. Tab Bar (`tab-bar.ts`)

**iPad Layout**:
- Landscape (1024px): Full horizontal tabs, min-width 120px, max 8 visible
- Portrait (768px): Overflow menu after 5 tabs, hamburger for rest
- Tab context menu: Close, Close Others, Close Right, Copy Path
- Unsaved indicator: `●` dot
- Active tab highlight: VS Code style

### 5. Editor Tab (`editor-tab.ts`)

**CodeMirror 6 Configuration**:
```typescript
const extensions = [
  lineNumbers(),
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  history(),
  foldGutter(),
  drawSelection(),
  dropCursor(),
  EditorView.lineWrapping,
  EditorView.updateListener.of((v) => { /* track unsaved */ }),
  keymap.of([
    ...defaultKeymap,
    ...searchKeymap,
    ...lintKeymap,
    { key: "Mod-s", run: saveCurrentTab, preventDefault: true },
    { key: "Mod-Shift-s", run: saveAllTabs, preventDefault: true },
  ]),
  // Language-specific (loaded dynamically)
  // Linting (eslint for JS/TS, pyflakes for Python, rust-analyzer via WASM future)
]
```

**Language Packs** (dynamic import):
```typescript
const langPackMap = {
  'html': () => import('@codemirror/lang-html').then(m => m.html()),
  'css': () => import('@codemirror/lang-css').then(m => m.css()),
  'javascript': () => import('@codemirror/lang-javascript').then(m => m.javascript()),
  'typescript': () => import('@codemirror/lang-javascript').then(m => m.javascript({typescript: true})),
  'php': () => import('@codemirror/lang-php').then(m => m.php()),
  'python': () => import('@codemirror/lang-python').then(m => m.python()),
  'rust': () => import('@codemirror/lang-rust').then(m => m.rust()),
}
```

### 6. Sync Engine (`sync-engine.ts`)

**Bidirectional Sync Strategy**:

**Pull (GitHub → OPFS)**:
1. On project open: `GET /repos/{owner}/{repo}/git/trees/main?recursive=1`
2. Diff against OPFS manifest (stored in OPFS `.ide-manifest.json`)
3. For each changed file: `GET /repos/{owner}/{repo}/contents/{path}` → write to OPFS
4. Update manifest

**Push (OPFS → GitHub)**:
1. User stages files (checkbox in explorer) or "Commit All"
2. Collect staged files, create commit message
3. Create blob for each file: `POST /repos/{owner}/{repo}/git/blobs`
4. Create tree: `POST /repos/{owner}/{repo}/git/trees`
5. Create commit: `POST /repos/{owner}/{repo}/git/commits`
6. Update ref: `PATCH /repos/{owner}/{repo}/git/refs/heads/main`
7. Update local manifest

**Conflict Handling**:
- If remote changed since last pull: show diff, offer merge/overwrite
- Offline edits: queue in IndexedDB, sync on reconnect (background sync)

### 7. Rust Compiler (`rust-compiler.ts` + Worker)

**Architecture**:
```
Main Thread                          Web Worker
     │                                   │
     ├─ postMessage({code, crateType})──►│
     │                                   ├─ Write code to virtual FS (memfs)
     │                                   ├─ Run: wasm-pack build --target web
     │                                   │   (using webpack 5 + wasm-pack-plugin)
     │                                   ├─ Read generated .wasm + .js glue
     │                                   ├─ Optimize with wasm-opt (optional)
     │                                   └─ postMessage({wasm, js, error})──►
     │                                   │
     ▼                                   ▼
Display output, instantiate WASM, run
```

**Dependencies** (bundled in worker):
- `@wasm-tool/wasm-pack-plugin`
- `webpack` + `webpack-cli`
- `memfs` (virtual filesystem)
- `wasm-opt` (wasm binary optimization)

**Output Panel**: Compile log, WASM download, "Run in Console" button

### 8. Pyodide Manager (`pyodide-manager.ts` + Worker)

**Initialization**:
```typescript
// In Web Worker
import { loadPyodide } from "pyodide";
const pyodide = await loadPyodide({
  indexURL: "https://cdn.jsdelivr.net/pyodide/v0.26.2/full/",
});

// Pre-load common packages
await pyodide.runPythonAsync(`
  import micropip
  await micropip.install(['numpy', 'pandas', 'matplotlib'])
`);
```

**Execution Protocol**:
```typescript
// Main → Worker
{ type: 'exec', code: 'print("hello")', stdin: '' }

// Worker → Main
{ type: 'stdout', data: 'hello\n' }
{ type: 'stderr', data: '' }
{ type: 'result', value: undefined }
{ type: 'error', message: 'SyntaxError: ...' }
```

**REPL Panel**: Persistent session, variable inspector, plot display (matplotlib → base64 img)

### 9. Service Worker (`sw.js`)

**Cache Strategy**:
```javascript
// Install: Cache app shell
const SHELL_ASSETS = [
  '/', '/index.html', '/manifest.json',
  '/styles/global.css', '/styles/layout.css',
  '/build/main.js', '/build/vendor-codemirror.js'
];

// Runtime: Stale-while-revalidate for language packs
// Network-first for GitHub API (with offline queue)
// OPFS never cached by SW (browser manages)
```

**Background Sync**: Register sync tag `github-push` for queued commits

---

## iPad-Specific Optimizations

### Viewport & Layout
```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="iPad IDE">
```

### Touch Targets
- Minimum 44×44pt (Apple HIG)
- Tab close button: 28×28px with 16px padding
- Explorer row height: 32px
- Context menu items: 44px height

### Virtual Keyboard Handling
```css
/* Reserve space for keyboard */
@media (max-height: 500px) {
  .editor-panel { height: calc(100vh - 200px); }
}
/* Visual viewport API for dynamic adjustment */
visualViewport.addEventListener('resize', () => {
  editor.measure();
});
```

### iPad Split View / Slide Over
- Layout uses CSS Grid with `minmax(0, 1fr)` for fluid resizing
- File explorer collapses to icon-only at <320px width
- Tab bar scrolls horizontally with touch momentum

---

## Build Configuration (`vite.config.ts`)

```typescript
export default defineConfig({
  root: 'src',
  publicDir: '../public',
  build: {
    outDir: '../dist',
    minify: 'esbuild',
    target: 'es2022',
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: { main: 'main.ts' },
      output: {
        manualChunks: {
          'vendor-codemirror': ['@codemirror/state', '@codemirror/view', '@codemirror/language'],
          'vendor-lit': ['lit'],
          'vendor-github': ['@octokit/rest'],
        },
      },
    },
    worker: {
      format: 'es',
      plugins: [() => ({ name: 'worker-loader', load(id) { if (id.endsWith('.worker.ts')) return { code: `export default new URL('${id}', import.meta.url)` } } })],
    },
  },
  optimizeDeps: {
    exclude: ['@codemirror/*'], // Don't pre-bundle - dynamic import
  },
});
```

---

## GitHub OAuth App Setup

1. **Create OAuth App** at https://github.com/settings/developers
   - Homepage URL: `https://<username>.github.io/ipad-ide/`
   - Callback URL: `https://<username>.github.io/ipad-ide/callback.html`
2. **Store Client ID** in `public/config.json` (not secret)
3. **Scopes**: `repo` (full control of private repositories)

---

## Deployment (GitHub Pages)

**Workflow** (`.github/workflows/deploy-pages.yml`):
```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '20', cache: 'npm' }
      - run: npm ci
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with: { path: './dist' }
  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/deploy-pages@v4
```

---

## Security Considerations

| Risk | Mitigation |
|------|------------|
| Token leakage | Access token only in memory, never localStorage/IndexedDB |
| XSS via user code | CodeMirror runs in same origin - sanitize any HTML preview in sandboxed iframe |
| Malicious repo content | Validate file paths, prevent directory traversal in OPFS |
| PKCE downgrade | Enforce `code_challenge_method=S256` |
| Supply chain | Pin dependencies, use npm audit, dependabot |

---

## Implementation Task List

### Phase 1: Foundation (Week 1-2)
- [ ] Project scaffolding: Vite, TypeScript, Lit, ESLint, Prettier
- [ ] PWA shell: index.html, manifest.json, Service Worker
- [ ] GitHub OAuth PKCE flow (auth-gate, callback.html, github-auth.ts)
- [ ] Basic layout: ide-shell with header, sidebar, editor area, status bar
- [ ] Deploy to GitHub Pages (verify PWA installability)

### Phase 2: Core Editor (Week 2-3)
- [ ] CodeMirror 6 integration with dynamic language loading
- [ ] Tab bar component with overflow menu
- [ ] Editor tab component (CM6 instance per tab)
- [ ] Unsaved changes tracking, Mod+S save
- [ ] Basic themes (VS Code Dark+, Light)

### Phase 3: File System & GitHub Sync (Week 3-4)
- [ ] OPFS manager (CRUD, directory tree, manifest)
- [ ] File explorer tree component (virtualized)
- [ ] GitHub API client (repos, files, trees, commits)
- [ ] Sync engine (pull on open, push on commit)
- [ ] Project switcher dropdown

### Phase 4: Project Creation (Week 4)
- [ ] Project creator modal with two flows
- [ ] Template system (5 templates)
- [ ] Local-first flow with publish to GitHub

### Phase 5: Language Runtimes (Week 5-6)
- [ ] Rust compiler Web Worker (wasm-pack + webpack)
- [ ] Rust compiler panel UI (code input, compile log, WASM output)
- [ ] Pyodide Web Worker initialization
- [ ] Python REPL panel (persistent session, output, plots)

### Phase 6: Polish & iPad Optimization (Week 6-7)
- [ ] Touch optimizations (context menus, drag-scroll, keyboard handling)
- [ ] Landscape/portrait layout adjustments
- [ ] Performance: virtual scrolling, lazy language loads
- [ ] Offline queue + background sync
- [ ] Error boundaries, loading states, empty states

### Phase 7: Testing & Release (Week 7-8)
- [ ] Test on iPad 7/8 (Safari, Chrome)
- [ ] PWA audit (Lighthouse)
- [ ] Accessibility audit (axe)
- [ ] Documentation, README, demo GIFs

---

## Open Questions / Future Enhancements

1. **Git branching UI** - Current: single branch (main). Future: branch switcher, PR view.
2. **Collaborative editing** - Yjs + WebRTC or GitHub Codespaces-style.
3. **Terminal** - xterm.js + WebAssembly shell (wasm-shell) or ttyd backend.
4. **Debugger** - Chrome DevTools Protocol via WebSocket to local debug adapter.
5. **Extensions** - Custom Web Component registry for user extensions.
6. **Settings sync** - GitHub Gist or OPFS export/import.

---

## Validation Checklist

- [ ] PWA installs on iPad Safari (Add to Home Screen)
- [ ] Works offline (edit existing files, queue commits)
- [ ] OAuth login completes without backend
- [ ] Create repo → edit → commit → push → visible on GitHub
- [ ] Rust "Hello World" compiles to WASM and runs
- [ ] Python `import numpy; print(np.array([1,2,3]))` works
- [ ] 100KB+ file opens smoothly (virtual scrolling)
- [ ] Portrait/landscape rotation preserves state
- [ ] Memory < 200MB with 10 tabs open
- [ ] Lighthouse PWA score > 90

---

## File: `/workspace/app/.kilo/plans/1796926335691-ipad-ide-pwa-blueprint.md`