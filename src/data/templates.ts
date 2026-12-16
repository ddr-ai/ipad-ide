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
