import { IdeProject } from '../types/ide';

export function createStarterProjects(): IdeProject[] {
  const now = Date.now();

  return [
    {
      id: 'proj-canvas-sketch',
      name: 'Orbit Sketch',
      activeFileId: 'f-orbit-js',
      openFileIds: ['f-orbit-html', 'f-orbit-css', 'f-orbit-js'],
      updatedAt: now,
      files: [
        {
          id: 'f-orbit-html',
          name: 'index.html',
          language: 'html',
          updatedAt: now,
          content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Orbit Sketch</title>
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
          id: 'f-orbit-css',
          name: 'styles.css',
          language: 'css',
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

button:hover {
  background: #334155;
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
          id: 'f-orbit-js',
          name: 'app.js',
          language: 'javascript',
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

canvas.addEventListener('pointermove', (e) => {
  if (e.buttons === 1 || e.pointerType === 'touch') {
    const rect = canvas.getBoundingClientRect();
    anchor.x = (e.clientX - rect.left) / rect.width;
    anchor.y = (e.clientY - rect.top) / rect.height;
  }
});

canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  anchor.x = (e.clientX - rect.left) / rect.width;
  anchor.y = (e.clientY - rect.top) / rect.height;
  console.log('Anchor moved to', anchor.x.toFixed(2), anchor.y.toFixed(2));
});

toggleBtn.addEventListener('click', () => {
  running = !running;
  toggleBtn.textContent = running ? 'Pause' : 'Resume';
  console.info('Animation', running ? 'resumed' : 'paused');
});

pulseBtn.addEventListener('click', () => {
  rings = rings >= 12 ? 3 : rings + 1;
  console.log('Rings count:', rings);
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

  if (running) {
    angle += 0.025;
  }
  requestAnimationFrame(draw);
}

console.log('Orbit Sketch initialized');
draw();`,
        },
      ],
    },
    {
      id: 'proj-notes-pad',
      name: 'Quick Timer',
      activeFileId: 'f-timer-js',
      openFileIds: ['f-timer-html', 'f-timer-css', 'f-timer-js'],
      updatedAt: now - 60000,
      files: [
        {
          id: 'f-timer-html',
          name: 'index.html',
          language: 'html',
          updatedAt: now - 60000,
          content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Quick Timer</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <section class="card">
    <p class="label">Focus Session</p>
    <div id="display" class="time">25:00</div>
    <div class="controls">
      <button id="startBtn" class="primary" type="button">Start</button>
      <button id="resetBtn" type="button">Reset</button>
    </div>
  </section>
  <script src="app.js"></script>
</body>
</html>`,
        },
        {
          id: 'f-timer-css',
          name: 'styles.css',
          language: 'css',
          updatedAt: now - 60000,
          content: `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #f8fafc;
  color: #0f172a;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}

.card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  padding: 32px 40px;
  text-align: center;
  min-width: 280px;
}

.label {
  font-size: 13px;
  color: #64748b;
  margin: 0 0 8px;
}

.time {
  font-size: 56px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
  margin-bottom: 24px;
}

.controls {
  display: flex;
  justify-content: center;
  gap: 10px;
}

button {
  padding: 10px 20px;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #0f172a;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
}

button.primary {
  background: #2563eb;
  border-color: #2563eb;
  color: #ffffff;
}`,
        },
        {
          id: 'f-timer-js',
          name: 'app.js',
          language: 'javascript',
          updatedAt: now - 60000,
          content: `const display = document.getElementById('display');
const startBtn = document.getElementById('startBtn');
const resetBtn = document.getElementById('resetBtn');

let seconds = 25 * 60;
let intervalId = null;

function render() {
  const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
  const secs = String(seconds % 60).padStart(2, '0');
  display.textContent = mins + ':' + secs;
}

startBtn.addEventListener('click', () => {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
    startBtn.textContent = 'Start';
    console.log('Timer paused at', display.textContent);
    return;
  }

  startBtn.textContent = 'Pause';
  console.log('Timer started');
  intervalId = setInterval(() => {
    if (seconds > 0) {
      seconds -= 1;
      render();
    } else {
      clearInterval(intervalId);
      intervalId = null;
      startBtn.textContent = 'Start';
      console.info('Session complete');
    }
  }, 1000);
});

resetBtn.addEventListener('click', () => {
  clearInterval(intervalId);
  intervalId = null;
  seconds = 25 * 60;
  startBtn.textContent = 'Start';
  render();
  console.log('Timer reset');
});

render();`,
        },
      ],
    },
  ];
}
