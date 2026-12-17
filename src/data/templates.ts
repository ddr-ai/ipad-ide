import { IdeProject } from '../types/ide';

export function createStarterWebTemplateFiles(title: string): Array<{ path: string; content: string }> {
  return [
    {
      path: 'index.html',
      content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="container">
    <h1>${title}</h1>
    <p>Edit index.html, styles.css, and app.js, then commit and push back to GitHub.</p>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
    },
    {
      path: 'styles.css',
      content: `body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  margin: 0;
  padding: 32px;
  background: #ffffff;
  color: #0f172a;
}

.container {
  max-width: 640px;
  margin: 0 auto;
}`,
    },
    {
      path: 'app.js',
      content: `console.log('${title} initialized');`,
    },
  ];
}

export function createStarterReactViteTemplateFiles(
  title: string
): Array<{ path: string; content: string }> {
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '') || 'react-vite-app';

  return [
    {
      path: 'package.json',
      content: JSON.stringify(
        {
          name: slug,
          private: true,
          version: '1.0.0',
          type: 'module',
          scripts: {
            dev: 'vite',
            build: 'vite build',
            preview: 'vite preview',
          },
          dependencies: {
            react: '^19.0.0',
            'react-dom': '^19.0.0',
          },
          devDependencies: {
            '@vitejs/plugin-react': '^4.3.4',
            vite: '^6.1.1',
          },
        },
        null,
        2
      ),
    },
    {
      path: 'vite.config.js',
      content: `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
});
`,
    },
    {
      path: 'index.html',
      content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`,
    },
    {
      path: 'src/main.jsx',
      content: `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
`,
    },
    {
      path: 'src/App.jsx',
      content: `import { useState } from 'react';

export default function App() {
  const [count, setCount] = useState(0);
  const [items, setItems] = useState(['Built with Vite', 'Ready for static deploy']);
  const [draft, setDraft] = useState('');

  const addItem = (e) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    setItems((prev) => [...prev, trimmed]);
    setDraft('');
  };

  return (
    <main className="page">
      <div className="card">
        <h1>${title}</h1>
        <p className="subtitle">
          Production React + Vite app built right inside iPad IDE.
        </p>

        <div className="counter">
          <button type="button" onClick={() => setCount((c) => c + 1)}>
            Count: {count}
          </button>
          <button type="button" className="secondary" onClick={() => setCount(0)}>
            Reset
          </button>
        </div>

        <form onSubmit={addItem} className="form">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add checklist item"
          />
          <button type="submit">Add</button>
        </form>

        <ul className="list">
          {items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      </div>
    </main>
  );
}
`,
    },
    {
      path: 'src/styles.css',
      content: `* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: #0f172a;
  color: #f8fafc;
  min-height: 100vh;
}

.page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.card {
  width: 100%;
  max-width: 460px;
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 16px;
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

h1 {
  font-size: 22px;
  letter-spacing: -0.02em;
}

.subtitle {
  font-size: 14px;
  color: #94a3b8;
  line-height: 1.5;
}

.counter,
.form {
  display: flex;
  gap: 8px;
}

input {
  flex: 1;
  background: #0f172a;
  color: #f8fafc;
  border: 1px solid #334155;
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 14px;
}

button {
  background: #2563eb;
  color: #ffffff;
  border: none;
  border-radius: 8px;
  padding: 10px 16px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

button.secondary {
  background: #334155;
}

.list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.list li {
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 13px;
}
`,
    },
  ];
}

export function createStarterNodeTemplateFiles(
  title: string
): Array<{ path: string; content: string }> {
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '') || 'node-project';

  return [
    {
      path: 'package.json',
      content: JSON.stringify(
        {
          name: slug,
          version: '1.0.0',
          type: 'module',
          scripts: {
            start: 'node index.js',
            build: 'node build.js',
          },
        },
        null,
        2
      ),
    },
    {
      path: 'index.js',
      content: `import { formatReport } from './lib/report.js';

const metrics = [
  { name: 'API Latency', value: 42, unit: 'ms' },
  { name: 'Build Time', value: 1.4, unit: 's' },
  { name: 'Bundle Size', value: 148, unit: 'KB' },
];

console.log(formatReport('${title}', metrics));
`,
    },
    {
      path: 'lib/report.js',
      content: `export function formatReport(title, rows) {
  const lines = [\`=== \${title} (Node \${process.version}) ===\`];
  for (const row of rows) {
    lines.push(\`  - \${row.name}: \${row.value} \${row.unit}\`);
  }
  return lines.join('\\n');
}
`,
    },
    {
      path: 'build.js',
      content: `import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve('dist');
fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(path.join(distDir, 'lib'), { recursive: true });

fs.copyFileSync('index.js', path.join(distDir, 'index.js'));
fs.copyFileSync('lib/report.js', path.join(distDir, 'lib/report.js'));
fs.copyFileSync('package.json', path.join(distDir, 'package.json'));

console.log('Production bundle written to dist/');
`,
    },
  ];
}

export function createReactViteScratchpadProject(): IdeProject {
  const now = Date.now();
  const starter = createStarterReactViteTemplateFiles('React Vite App');
  const files = starter.map((item, idx) => ({
    id: `f-rv-${idx}`,
    name: item.path,
    language:
      item.path.endsWith('.json')
        ? ('json' as const)
        : item.path.endsWith('.html')
          ? ('html' as const)
          : item.path.endsWith('.css')
            ? ('css' as const)
            : ('javascript' as const),
    content: item.content,
    loaded: true,
    updatedAt: now,
  }));

  const appFile = files.find((f) => f.name === 'src/App.jsx') ?? files[0];
  const pkgFile = files.find((f) => f.name === 'package.json');
  const cssFile = files.find((f) => f.name === 'src/styles.css');

  return {
    id: `react-vite-${now}`,
    name: 'React Vite App',
    activeFileId: appFile.id,
    openFileIds: [appFile.id, pkgFile?.id, cssFile?.id].filter((x): x is string => Boolean(x)),
    deletedPaths: [],
    updatedAt: now,
    files,
  };
}

export function createNodeScratchpadProject(): IdeProject {
  const now = Date.now();
  const starter = createStarterNodeTemplateFiles('Node Starter');
  const files = starter.map((item, idx) => ({
    id: `f-node-${idx}`,
    name: item.path,
    language: item.path.endsWith('.json') ? ('json' as const) : ('javascript' as const),
    content: item.content,
    loaded: true,
    updatedAt: now,
  }));

  const indexFile = files.find((f) => f.name === 'index.js') ?? files[0];
  const pkgFile = files.find((f) => f.name === 'package.json');

  return {
    id: `node-scratchpad-${now}`,
    name: 'Node Starter',
    activeFileId: indexFile.id,
    openFileIds: [indexFile.id, pkgFile?.id].filter((x): x is string => Boolean(x)),
    deletedPaths: [],
    updatedAt: now,
    files,
  };
}

export function createStarterPythonTemplateFiles(title: string): Array<{ path: string; content: string }> {
  return [
    {
      path: 'main.py',
      content: `from helpers import summarize_numbers


def main() -> None:
    print("Welcome to ${title}!")
    values = [12, 18, 25, 31, 44]
    summary = summarize_numbers(values)
    for key, value in summary.items():
        print(f"  {key}: {value}")


if __name__ == "__main__":
    main()
`,
    },
    {
      path: 'helpers.py',
      content: `import statistics


def summarize_numbers(values: list[float]) -> dict[str, float]:
    return {
        "count": len(values),
        "total": sum(values),
        "mean": round(statistics.mean(values), 2),
        "median": statistics.median(values),
    }
`,
    },
  ];
}

export function createPythonScratchpadProject(): IdeProject {
  const now = Date.now();

  return {
    id: `python-scratchpad-${now}`,
    name: 'Python Scratchpad',
    activeFileId: 'f-py-main',
    openFileIds: ['f-py-main', 'f-py-helpers'],
    deletedPaths: [],
    updatedAt: now,
    files: [
      {
        id: 'f-py-main',
        name: 'main.py',
        language: 'python',
        loaded: true,
        updatedAt: now,
        content: `import sys
from analytics import fibonacci, summarize


def main() -> None:
    print(f"Running Python {sys.version.split()[0]} in WebAssembly")
    seq = fibonacci(12)
    print("Fibonacci sequence:", seq)

    stats = summarize(seq)
    print("\\nSummary:")
    for key, val in stats.items():
        print(f"  {key:<8} -> {val}")


if __name__ == "__main__":
    main()
`,
      },
      {
        id: 'f-py-helpers',
        name: 'analytics.py',
        language: 'python',
        loaded: true,
        updatedAt: now,
        content: `import statistics


def fibonacci(count: int) -> list[int]:
    seq = [0, 1]
    while len(seq) < count:
        seq.append(seq[-1] + seq[-2])
    return seq[:count]


def summarize(numbers: list[int]) -> dict[str, float]:
    return {
        "count": len(numbers),
        "sum": sum(numbers),
        "mean": round(statistics.mean(numbers), 2),
        "median": statistics.median(numbers),
        "max": max(numbers),
    }
`,
      },
    ],
  };
}

export function createLocalScratchpadProject(): IdeProject {
  const now = Date.now();

  return {
    id: `scratchpad-${now}`,
    name: 'Local Scratchpad',
    activeFileId: 'f-scratch-js',
    openFileIds: ['f-scratch-html', 'f-scratch-css', 'f-scratch-js'],
    deletedPaths: [],
    updatedAt: now,
    files: [
      {
        id: 'f-scratch-html',
        name: 'index.html',
        language: 'html',
        loaded: true,
        updatedAt: now,
        content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Scratchpad</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="stage">
    <div class="toolbar">
      <h1>Orbit Sketch</h1>
      <div class="actions">
        <button id="toggleBtn" type="button">Pause</button>
        <button id="pulseBtn" type="button">Add Ring</button>
      </div>
    </div>
    <canvas id="canvas"></canvas>
    <p class="hint">Tap or drag anywhere on the canvas to shift gravity.</p>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
      },
      {
        id: 'f-scratch-css',
        name: 'styles.css',
        language: 'css',
        loaded: true,
        updatedAt: now,
        content: `* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: #0f172a;
  color: #f8fafc;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.stage {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 20px;
  gap: 14px;
}

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

h1 {
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.actions {
  display: flex;
  gap: 8px;
}

button {
  background: #1e293b;
  color: #f8fafc;
  border: 1px solid #334155;
  border-radius: 8px;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

#canvas {
  flex: 1;
  width: 100%;
  min-height: 300px;
  border-radius: 12px;
  background: #020617;
  border: 1px solid #1e293b;
  touch-action: none;
}

.hint {
  font-size: 12px;
  color: #94a3b8;
}`,
      },
      {
        id: 'f-scratch-js',
        name: 'app.js',
        language: 'javascript',
        loaded: true,
        updatedAt: now,
        content: `const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const toggleBtn = document.getElementById('toggleBtn');
const pulseBtn = document.getElementById('pulseBtn');

let running = true;
let rings = 6;
let anchor = { x: 0.5, y: 0.5 };
let angle = 0;

function resize() {
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * window.devicePixelRatio;
  canvas.height = rect.height * window.devicePixelRatio;
  ctx.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0);
}

window.addEventListener('resize', resize);
resize();

canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  anchor.x = (e.clientX - rect.left) / rect.width;
  anchor.y = (e.clientY - rect.top) / rect.height;
});

toggleBtn.addEventListener('click', () => {
  running = !running;
  toggleBtn.textContent = running ? 'Pause' : 'Resume';
});

pulseBtn.addEventListener('click', () => {
  rings = rings >= 12 ? 3 : rings + 1;
});

function draw() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  ctx.fillStyle = 'rgba(2, 6, 23, 0.22)';
  ctx.fillRect(0, 0, width, height);

  const cx = width * anchor.x;
  const cy = height * anchor.y;
  const baseRadius = Math.min(width, height) * 0.08;

  for (let i = 1; i <= rings; i++) {
    const r = baseRadius * i * 0.65;
    const speed = (i % 2 === 0 ? 1 : -1) * (0.4 + i * 0.12);
    const px = cx + Math.cos(angle * speed + i) * r;
    const py = cy + Math.sin(angle * speed + i) * r;

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = i % 2 === 0 ? '#38bdf8' : '#818cf8';
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (running) angle += 0.025;
  requestAnimationFrame(draw);
}

draw();`,
      },
    ],
  };
}
