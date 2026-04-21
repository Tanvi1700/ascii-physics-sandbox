const CHAR_TYPES = [
  { symbol: "@", restitution: 0.82, color: "var(--accent-hot)" },
  { symbol: "#", restitution: 0.18, color: "var(--accent-warm)" },
  { symbol: "&", restitution: 0.55, color: "var(--accent)" },
  { symbol: "%", restitution: 0.34, color: "#8ec5ff" },
  { symbol: "*", restitution: 0.72, color: "#f7a6ff" }
];

const sandbox = document.querySelector("#sandbox");
const gravitySlider = document.querySelector("#gravity");
const gravityValue = document.querySelector("#gravity-value");
const particleCount = document.querySelector("#particle-count");
const legend = document.querySelector("#legend");
const clearButton = document.querySelector("#clear-button");

const state = {
  width: 0,
  height: 0,
  gravity: Number(gravitySlider.value),
  particles: [],
  typeStats: new Map(),
  accumulator: 0,
  lastFrame: performance.now()
};

const CELL_STEP_MS = 1000 / 60;
const FIXED_STEP = 1;
const MAX_SPEED = 3.4;
const SPAWN_BURST = 4;

function buildLegend() {
  const orderedTypes = [
    CHAR_TYPES.find(({ symbol }) => symbol === "#"),
    CHAR_TYPES.find(({ symbol }) => symbol === "%"),
    CHAR_TYPES.find(({ symbol }) => symbol === "*"),
    CHAR_TYPES.find(({ symbol }) => symbol === "@"),
    CHAR_TYPES.find(({ symbol }) => symbol === "&")
  ].filter(Boolean);

  legend.innerHTML = orderedTypes.map(({ symbol, restitution }) => `
    <span class="legend-chip">
      <span class="legend-char">${symbol}</span>
      bounce <span data-bounce-value="${symbol}">${restitution.toFixed(2)}</span>
    </span>
  `).join("");

  for (const type of orderedTypes) {
    state.typeStats.set(type.symbol, {
      base: type.restitution,
      live: type.restitution,
      hits: 0
    });
  }
}

function updateLegend() {
  for (const [symbol, stats] of state.typeStats.entries()) {
    const target = legend.querySelector(`[data-bounce-value="${symbol}"]`);
    if (target) {
      target.textContent = stats.live.toFixed(2);
    }
  }
}

function recordBounce(particle, beforeSpeed, afterSpeed, damping = 1) {
  if (beforeSpeed <= 0.01) {
    return;
  }

  const stats = state.typeStats.get(particle.symbol);
  if (!stats) {
    return;
  }

  const effectiveBounce = clamp((afterSpeed / beforeSpeed) * damping, 0, 1.2);
  stats.hits += 1;
  stats.live = stats.hits === 1
    ? effectiveBounce
    : stats.live * 0.72 + effectiveBounce * 0.28;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function createParticle(x, y) {
  const type = CHAR_TYPES[Math.floor(Math.random() * CHAR_TYPES.length)];
  return {
    ...type,
    x,
    y,
    vx: (Math.random() - 0.5) * 0.9,
    vy: Math.random() * -1.4,
    settled: false
  };
}

function resizeBoard() {
  const style = getComputedStyle(sandbox);
  const textMetrics = measureCell(style.fontSize, style.fontFamily);
  const rect = sandbox.getBoundingClientRect();
  const innerWidth = rect.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const innerHeight = rect.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);

  state.width = Math.max(24, Math.floor(innerWidth / textMetrics.width));
  state.height = Math.max(18, Math.floor(innerHeight / textMetrics.height));
}

function measureCell(fontSize, fontFamily) {
  const probe = document.createElement("span");
  probe.textContent = "M";
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.fontSize = fontSize;
  probe.style.fontFamily = fontFamily;
  document.body.appendChild(probe);
  const rect = probe.getBoundingClientRect();
  probe.remove();
  return { width: rect.width, height: rect.height };
}

function spawnAtPointer(event) {
  const rect = sandbox.getBoundingClientRect();
  const col = clamp(Math.floor(((event.clientX - rect.left) / rect.width) * state.width), 1, state.width - 2);
  const row = clamp(Math.floor(((event.clientY - rect.top) / rect.height) * state.height), 1, state.height - 2);

  for (let i = 0; i < SPAWN_BURST; i += 1) {
    const offsetX = clamp(col + Math.floor((Math.random() - 0.5) * 4), 1, state.width - 2);
    const offsetY = clamp(row + Math.floor((Math.random() - 0.5) * 2), 1, state.height - 2);
    state.particles.push(createParticle(offsetX, offsetY));
  }
}

function occupiedMap(ignoreParticle = null) {
  const map = new Map();
  for (const particle of state.particles) {
    if (particle === ignoreParticle) {
      continue;
    }

    const key = `${Math.round(particle.x)},${Math.round(particle.y)}`;
    if (!map.has(key)) {
      map.set(key, particle);
    }
  }
  return map;
}

function resolveMove(particle, targetX, targetY, occupancy) {
  const x = clamp(Math.round(targetX), 0, state.width - 1);
  const y = clamp(Math.round(targetY), 0, state.height - 1);

  if (x <= 0 || x >= state.width - 1) {
    const beforeSpeed = Math.abs(particle.vx);
    particle.vx *= -particle.restitution;
    recordBounce(particle, beforeSpeed, Math.abs(particle.vx));
    return { x: clamp(particle.x + particle.vx, 1, state.width - 2), y: particle.y, hit: true };
  }

  if (y >= state.height - 1) {
    const beforeSpeed = Math.abs(particle.vy);
    particle.vy *= -particle.restitution;
    particle.vx *= 0.96;
    recordBounce(particle, beforeSpeed, Math.abs(particle.vy));
    return { x: particle.x, y: state.height - 1, hit: true };
  }

  if (y <= 0) {
    const beforeSpeed = Math.abs(particle.vy);
    particle.vy *= -particle.restitution;
    recordBounce(particle, beforeSpeed, Math.abs(particle.vy));
    return { x: particle.x, y: 0, hit: true };
  }

  const directKey = `${x},${y}`;
  if (!occupancy.has(directKey)) {
    return { x, y, hit: false };
  }

  const belowKey = `${x},${y - 1}`;
  if (particle.vy >= 0 && !occupancy.has(belowKey) && y - 1 >= 0) {
    const beforeSpeed = Math.abs(particle.vy);
    particle.vx *= 0.8;
    particle.vy *= -particle.restitution * 0.35;
    recordBounce(particle, beforeSpeed, Math.abs(particle.vy), 1 / 0.35);
    return { x, y: y - 1, hit: true };
  }

  const leftDiag = `${x - 1},${y}`;
  const rightDiag = `${x + 1},${y}`;
  if (particle.vy >= 0 && particle.vx <= 0 && x - 1 > 0 && !occupancy.has(leftDiag)) {
    particle.vx = Math.min(-0.4, particle.vx - 0.2);
    return { x: x - 1, y, hit: true };
  }

  if (particle.vy >= 0 && particle.vx >= 0 && x + 1 < state.width - 1 && !occupancy.has(rightDiag)) {
    particle.vx = Math.max(0.4, particle.vx + 0.2);
    return { x: x + 1, y, hit: true };
  }

  particle.vx *= 0.78;
  const beforeSpeed = Math.abs(particle.vy);
  particle.vy *= -particle.restitution * 0.28;
  recordBounce(particle, beforeSpeed, Math.abs(particle.vy), 1 / 0.28);
  return { x: particle.x, y: clamp(y - 1, 0, state.height - 1), hit: true };
}

function stepSimulation() {
  const sorted = [...state.particles].sort((a, b) => {
    if (a.y !== b.y) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  for (const particle of sorted) {
    particle.vy = clamp(particle.vy + state.gravity * 0.18 * FIXED_STEP, -MAX_SPEED, MAX_SPEED);
    particle.vx = clamp(particle.vx * 0.995, -MAX_SPEED, MAX_SPEED);

    const occupancy = occupiedMap(particle);
    const nextX = particle.x + particle.vx;
    const nextY = particle.y + particle.vy;
    const resolved = resolveMove(particle, nextX, nextY, occupancy);

    particle.x = resolved.x;
    particle.y = resolved.y;

    if (particle.y >= state.height - 1) {
      particle.y = state.height - 1;
      if (Math.abs(particle.vy) < 0.08) {
        particle.vy = 0;
      }
    }

    if (resolved.hit && Math.abs(particle.vx) < 0.03) {
      particle.vx = 0;
    }

    if (Math.abs(particle.vy) < 0.03 && particle.y < state.height - 1) {
      const below = occupancy.has(`${Math.round(particle.x)},${Math.round(particle.y + 1)}`);
      if (below) {
        particle.vy = 0;
      }
    }
  }
}

function render() {
  const grid = Array.from({ length: state.height }, () => Array.from({ length: state.width }, () => " "));

  for (let x = 0; x < state.width; x += 1) {
    grid[0][x] = x === 0 || x === state.width - 1 ? "+" : "-";
    grid[state.height - 1][x] = x === 0 || x === state.width - 1 ? "+" : "=";
  }

  for (let y = 1; y < state.height - 1; y += 1) {
    grid[y][0] = "|";
    grid[y][state.width - 1] = "|";
  }

  for (const particle of state.particles) {
    const x = clamp(Math.round(particle.x), 1, state.width - 2);
    const y = clamp(Math.round(particle.y), 1, state.height - 2);
    grid[y][x] = particle.symbol;
  }

  sandbox.textContent = grid.map((row) => row.join("")).join("\n");
  particleCount.textContent = String(state.particles.length);
  updateLegend();
}

function animate(now) {
  const delta = Math.min(40, now - state.lastFrame);
  state.lastFrame = now;
  state.accumulator += delta;

  while (state.accumulator >= CELL_STEP_MS) {
    stepSimulation();
    state.accumulator -= CELL_STEP_MS;
  }

  render();
  requestAnimationFrame(animate);
}

gravitySlider.addEventListener("input", () => {
  state.gravity = Number(gravitySlider.value);
  gravityValue.textContent = state.gravity.toFixed(2);
});

clearButton.addEventListener("click", () => {
  state.particles = [];
  for (const stats of state.typeStats.values()) {
    stats.live = stats.base;
    stats.hits = 0;
  }
});

sandbox.addEventListener("pointerdown", spawnAtPointer);
window.addEventListener("resize", resizeBoard);

buildLegend();
resizeBoard();
render();
requestAnimationFrame(animate);
