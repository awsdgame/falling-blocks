// --- DOM references
const game = document.getElementById("game");
const player = document.getElementById("player");
const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlayTitle");
const finalScore = document.getElementById("finalScore");
const finalBest = document.getElementById("finalBest");
const restartBtn = document.getElementById("restartBtn");
const resumeBtn = document.getElementById("resumeBtn");
const scoreEl = document.getElementById("score");
const bestEl = document.getElementById("best");
const pauseBtn = document.getElementById("pauseBtn");

// --- Game constants
const GAME_W = 400;
const GAME_H = 600;
const LANE_W = 40;           // grid width
const PLAYER_SPEED = 5;      // px per frame at 60fps-ish
const MIN_SPAWN_MS = 400;

// --- State
let playerX = 180;
let keys = {};
let gameOver = false;
let paused = false;

// Difficulty & scoring
let blockSpeed = 2;
let spawnRate = 1500;
let score = 0;
let lastFrameTs = 0;
const BEST_KEY = "fbs_best";

// Power-ups
let slowActiveUntil = 0;     // timestamp when slow ends
let shieldActive = false;

// --- Helpers
const now = () => performance.now();
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const laneLeft = (laneIndex) => laneIndex * LANE_W;

// Read/write best score
function getBest() {
  const raw = localStorage.getItem(BEST_KEY);
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}
function setBest(n) {
  localStorage.setItem(BEST_KEY, String(n));
}

// --- Lifecycle
function startGame() {
  // Reset state
  gameOver = false;
  paused = false;
  playerX = 180;
  blockSpeed = 2;
  spawnRate = 1500;
  score = 0;
  slowActiveUntil = 0;
  shieldActive = false;
  player.classList.remove("shielded");
  scoreEl.textContent = "0";
  bestEl.textContent = String(getBest());
  pauseBtn.setAttribute("aria-pressed", "false");
  overlay.classList.add("hidden");
  resumeBtn.classList.add("hidden");
  overlayTitle.textContent = "Game Over";

  // Clean up any existing entities
  document.querySelectorAll(".block, .powerup").forEach(el => el.remove());

  // Start loops
  lastFrameTs = now();
  requestAnimationFrame(gameLoop);
  scheduleBlockSpawn();
  schedulePowerupSpawn();
}

function endGame() {
  if (gameOver) return;
  gameOver = true;

  // Update best score
  const best = getBest();
  if (score > best) setBest(score);

  // Overlay
  finalScore.textContent = `Score: ${Math.floor(score)}`;
  finalBest.textContent = `Best: ${Math.floor(getBest())}`;
  overlayTitle.textContent = "Game Over";
  resumeBtn.classList.add("hidden");
  overlay.classList.remove("hidden");
}

function setPaused(value) {
  if (gameOver) return;
  paused = value;
  pauseBtn.setAttribute("aria-pressed", String(value));
  overlayTitle.textContent = value ? "Paused" : "Game Over";
  finalScore.textContent = value ? `Score: ${Math.floor(score)}` : finalScore.textContent;
  finalBest.textContent  = value ? `Best: ${Math.floor(getBest())}` : finalBest.textContent;
  resumeBtn.classList.toggle("hidden", !value);
  overlay.classList.toggle("hidden", !value);
}

// --- Main loop
function gameLoop(ts) {
  if (gameOver) return;

  const dtMs = ts - lastFrameTs;
  lastFrameTs = ts;

  if (!paused) {
    // Move player via keyboard input
    if (keys["ArrowLeft"])  playerX -= PLAYER_SPEED;
    if (keys["ArrowRight"]) playerX += PLAYER_SPEED;
    playerX = clamp(playerX, 0, GAME_W - LANE_W);
    player.style.left = playerX + "px";

    // Effective speed (Slow Time reduces speed temporarily)
    const slowFactor = ts < slowActiveUntil ? 0.4 : 1;
    const effectiveSpeed = blockSpeed * slowFactor;

    // Move blocks and power-ups
    tickEntities(".block", effectiveSpeed, ts, handleBlockCollision);
    tickEntities(".powerup", effectiveSpeed * 0.9, ts, handlePowerupCollision); // slightly slower

    // Difficulty ramps up slowly over time
    blockSpeed += 0.001;

    // Score increases with real time survived
    score += dtMs / 1000; // +1 per second
    scoreEl.textContent = String(Math.floor(score));
  }

  requestAnimationFrame(gameLoop);
}

// Move entities by speed, check collisions, and remove when out of bounds
function tickEntities(selector, speed, ts, onHit) {
  const nodes = document.querySelectorAll(selector);
  nodes.forEach(el => {
    const y = (parseFloat(el.dataset.y || "-40") + speed);
    el.dataset.y = String(y);
    el.style.top = y + "px";

    if (checkCollision(player, el)) onHit(el, ts);

    if (y > GAME_H + 60) el.remove();
  });
}

// --- Spawners
function scheduleBlockSpawn() {
  if (gameOver) return;

  setTimeout(() => {
    if (!gameOver) {
      if (!paused) spawnBlock();
      // Decrease spawn interval gradually (to a safe minimum)
      spawnRate = Math.max(MIN_SPAWN_MS, spawnRate - 5);
    }
    scheduleBlockSpawn();
  }, spawnRate);
}

function schedulePowerupSpawn() {
  if (gameOver) return;

  // Spawn every 6–10 seconds (randomized)
  const delay = 6000 + Math.random() * 4000;
  setTimeout(() => {
    if (!gameOver && !paused) spawnPowerup();
    schedulePowerupSpawn();
  }, delay);
}

function spawnBlock() {
  const block = document.createElement("div");
  block.className = "block";
  block.style.left = laneLeft(Math.floor(Math.random() * (GAME_W / LANE_W))) + "px";
  block.dataset.y = "-40";
  game.appendChild(block);
}

function spawnPowerup() {
  // 60% chance to spawn; otherwise skip silently
  if (Math.random() > 0.6) return;

  const types = ["slow", "shield"];
  const type = types[Math.floor(Math.random() * types.length)];

  const p = document.createElement("div");
  p.className = "powerup";
  p.dataset.type = type;
  p.textContent = type === "slow" ? "⏱" : "🛡";
  p.style.left = laneLeft(Math.floor(Math.random() * (GAME_W / LANE_W))) + "px";
  p.dataset.y = "-32";
  game.appendChild(p);
}

// --- Interactions
function handleBlockCollision(blockEl /*, ts */) {
  if (shieldActive) {
    // Consume shield instead of dying; remove the colliding block
    shieldActive = false;
    player.classList.remove("shielded");
    blockEl.remove();
    return;
  }
  endGame();
}

function handlePowerupCollision(puEl, ts) {
  const type = puEl.dataset.type;
  if (type === "slow") {
    // Slow time for 3 seconds from now
    slowActiveUntil = ts + 3000;
  } else if (type === "shield") {
    // Next collision with a block is ignored
    shieldActive = true;
    player.classList.add("shielded");
  }
  puEl.remove();
}

// --- Collision (AABB)
function checkCollision(a, b) {
  const aRect = a.getBoundingClientRect();
  const bRect = b.getBoundingClientRect();
  return !(
    aRect.top > bRect.bottom ||
    aRect.bottom < bRect.top ||
    aRect.left > bRect.right ||
    aRect.right < bRect.left
  );
}

// --- Input
document.addEventListener("keydown", (e) => {
  if (e.key === "p" || e.key === "P") {
    setPaused(!paused);
    return;
  }
  keys[e.key] = true;
});
document.addEventListener("keyup", (e) => {
  keys[e.key] = false;
});

pauseBtn.addEventListener("click", () => setPaused(!paused));
restartBtn.addEventListener("click", startGame);
resumeBtn.addEventListener("click", () => setPaused(false));

// Improve keyboard accessibility: focus player so arrow keys are obvious
window.addEventListener("load", () => {
  bestEl.textContent = String(getBest());
  player.focus();
  startGame();
});
