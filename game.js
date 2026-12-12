/* ============================================================================
   NEON SERPENT — game logic
   ----------------------------------------------------------------------------
   This file is deliberately written in plain JavaScript, with no build step or
   framework. Read it top-to-bottom if you are curious how a snake game works:

   1. Constants & settings     — the rules (board size, speed, power-ups).
   2. Browser references       — every HTML element the game needs to talk to.
   3. Saved data & sound       — localStorage records and synthesised audio.
   4. Game state               — the single object that describes a run.
   5. Small helper functions   — grid maths, formatting, random positions.
   6. Starting / pausing runs  — screens and game-flow changes.
   7. Input                    — keyboard, swipe and touch buttons.
   8. The game tick            — moving the snake and checking collisions.
   9. Canvas drawing           — turning the grid state into neon pixels.
  10. Main loop & startup      — requestAnimationFrame drives everything.

   Coordinate model: the board is a grid of 30 × 18 cells. The snake stores
   cell coordinates like { x: 8, y: 4 }, where x grows to the right and y grows
   downward. Canvas pixels are only calculated while drawing.
   ========================================================================== */

(() => {
  "use strict";

  /* ==========================================================================
     1. Constants & settings
     ========================================================================== */

  // Board size. Changing these values changes the playfield everywhere.
  const COLS = 30;
  const ROWS = 18;

  // The THREE game modes share all mechanics but differ in walls and pace.
  // "baseStep" is how many milliseconds pass between snake moves at level 1.
  // Smaller = faster. "wraps" lets the snake exit one edge and enter another.
  const MODES = {
    classic: {
      name: "Classic",
      index: "01",
      description:
        "The original gauntlet. Neon walls are solid, the pace rises, and every fruit keeps you coming back.",
      rule: "Walls kill",
      pace: "Balanced",
      wraps: false,
      baseStep: 150,
      minStep: 78,
    },
    portal: {
      name: "Portal",
      index: "02",
      description:
        "Every edge is a doorway. Slip across the board and keep a run alive when a normal snake would end.",
      rule: "Edges wrap",
      pace: "Quick",
      wraps: true,
      baseStep: 136,
      minStep: 70,
    },
    sprint: {
      name: "Sprint",
      index: "03",
      description:
        "Sixty seconds of pure velocity. Solid walls, a fast base pace, and no time to hesitate.",
      rule: "60-second clock",
      pace: "Fastest",
      wraps: false,
      baseStep: 126,
      minStep: 67,
      duration: 60_000,
    },
  };

  // The four directions use vectors: x/y offsets of one grid cell.
  const DIRECTIONS = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  };

  // Each power-up has a lifetime and a visual colour. The key is also used in
  // state.effects, so adding another type later is reasonably painless.
  const POWER_UPS = {
    frenzy: {
      name: "Frenzy",
      short: "FRENZY",
      duration: 8_000,
      color: "#ff5da2",
      toastIcon: "×2",
      description: "Double points for 8 seconds.",
    },
    slow: {
      name: "Slow-mo",
      short: "SLOW-MO",
      duration: 7_000,
      color: "#63d9ff",
      toastIcon: "SLO",
      description: "Ease the tempo for 7 seconds.",
    },
    ghost: {
      name: "Phase",
      short: "PHASE",
      duration: 6_500,
      color: "#b8a0ff",
      toastIcon: "PH",
      description: "Pass through walls and yourself for 6.5 seconds.",
    },
  };

  const POWER_UP_ORDER = ["frenzy", "slow", "ghost"];

  const COMBO_WINDOW_MS = 4_200; // Time allowed between fruit to keep a combo.
  const COMBO_MAX = 9;
  const GOLDEN_FRUIT_EVERY = 5; // Every fifth fruit spawn is golden.
  const GOLDEN_FRUIT_LIFETIME_MS = 7_000;
  const POWER_UP_LIFETIME_MS = 10_000;
  const POWER_UP_SCORE = 25;
  const SPRINT_DURATION_MS = MODES.sprint.duration;
  const MAX_PARTICLES = 260;
  const STORAGE_KEY = "neon-serpent:save:v1";
  const DEBUG_MODE = new URLSearchParams(window.location.search).has("debug");

  // Fonts are intentionally only used inside canvas. The CSS loads no web font.
  const CANVAS_FONT =
    '"SFMono-Regular", "Cascadia Code", "DejaVu Sans Mono", Consolas, monospace';

  /* ==========================================================================
     2. Browser references
     ========================================================================== */

  const byId = (id) => document.getElementById(id);

  const dom = {
    canvas: byId("gameCanvas"),
    scoreValue: byId("scoreValue"),
    bestValue: byId("bestValue"),
    levelValue: byId("levelValue"),
    timeStat: byId("timeStat"),
    timeValue: byId("timeValue"),
    pauseButton: byId("pauseButton"),
    restartButton: byId("restartButton"),
    soundToggle: byId("soundToggle"),
    comboPanel: byId("comboPanel"),
    comboValue: byId("comboValue"),
    comboFill: byId("comboFill"),
    effectChips: byId("effectChips"),
    modeChip: byId("modeChip"),
    modeChipLabel: byId("modeChipLabel"),
    startBestValue: byId("startBestValue"),
    toast: byId("toast"),
    startOverlay: byId("startOverlay"),
    pauseOverlay: byId("pauseOverlay"),
    gameOverOverlay: byId("gameOverOverlay"),
    startButton: byId("startButton"),
    resumeButton: byId("resumeButton"),
    pauseRestartButton: byId("pauseRestartButton"),
    quitButton: byId("quitButton"),
    replayButton: byId("replayButton"),
    switchModeButton: byId("switchModeButton"),
    gameOverReason: byId("gameOverReason"),
    gameOverTitle: byId("gameOverTitle"),
    finalScore: byId("finalScore"),
    finalFruit: byId("finalFruit"),
    finalCombo: byId("finalCombo"),
    finalTime: byId("finalTime"),
    finalLength: byId("finalLength"),
    newRecordBadge: byId("newRecordBadge"),
    modeIndex: byId("modeIndex"),
    modeName: byId("modeName"),
    modeDescription: byId("modeDescription"),
    modeRule: byId("modeRule"),
    modePace: byId("modePace"),
    liveStatus: byId("liveStatus"),
    modeOptions: [...document.querySelectorAll(".mode-option")],
    recordRows: [...document.querySelectorAll(".record-row")],
    dpadButtons: [...document.querySelectorAll(".dpad__button")],
  };

  const ctx = dom.canvas.getContext("2d");

  // Visual information that is measured from the real canvas size. It is
  // recalculated whenever the page is resized.
  const board = {
    width: 1200,
    height: 720,
    cellW: 40,
    cellH: 40,
    unit: 40,
    dpr: 1,
  };

  // Pause the game automatically if the player changes tabs. This only affects
  // a live run, never the start screen.
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let prefersReducedMotion = motionQuery.matches;

  if (typeof motionQuery.addEventListener === "function") {
    motionQuery.addEventListener("change", (event) => {
      prefersReducedMotion = event.matches;
    });
  }

  /* ==========================================================================
     3. Saved data & procedural sound
     ========================================================================== */

  /*
   * localStorage stores data in the player's browser. It is perfect for a tiny
   * offline game: no account, server or database required. We wrap every read
   * and write in try/catch because browsers can block storage in private modes.
   */
  function loadSave() {
    const fallback = {
      scores: { classic: 0, portal: 0, sprint: 0 },
      muted: false,
      mode: "classic",
    };

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;

      const parsed = JSON.parse(raw);
      const scores = { ...fallback.scores };

      for (const mode of Object.keys(scores)) {
        const value = Number(parsed?.scores?.[mode]);
        if (Number.isFinite(value) && value > 0) scores[mode] = Math.floor(value);
      }

      return {
        scores,
        muted: parsed?.muted === true,
        mode: MODES[parsed?.mode] ? parsed.mode : "classic",
      };
    } catch {
      return fallback;
    }
  }

  const save = loadSave();

  function persistSave() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          scores: save.scores,
          muted: save.muted,
          mode: save.mode,
        }),
      );
    } catch {
      // The game still works if storage is unavailable; records simply reset.
    }
  }

  /*
   * Rather than downloading music files, the game creates tiny synthesised
   * sounds with the Web Audio API. `tone()` builds an oscillator + volume
   * envelope; `play()` arranges a few tones into little arcade effects.
   */
  const Sound = {
    context: null,
    muted: save.muted === true,

    ensureContext() {
      if (this.muted) return false;

      try {
        if (!this.context) {
          const AudioContextClass =
            window.AudioContext || window.webkitAudioContext;
          if (!AudioContextClass) return false;
          this.context = new AudioContextClass();
        }

        if (this.context.state === "suspended") {
          this.context.resume().catch(() => {});
        }
        return true;
      } catch {
        return false;
      }
    },

    tone({
      frequency,
      endFrequency = frequency,
      duration = 0.12,
      type = "sine",
      volume = 0.025,
      delay = 0,
    }) {
      if (!this.context) return;

      const start = this.context.currentTime + delay;
      const end = start + duration;
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();

      oscillator.type = type;
      oscillator.frequency.setValueAtTime(Math.max(30, frequency), start);
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(30, endFrequency),
        end,
      );

      // A quick fade in/out prevents clicks in the audio output.
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      oscillator.connect(gain);
      gain.connect(this.context.destination);
      oscillator.start(start);
      oscillator.stop(end + 0.02);
    },

    play(name) {
      if (this.muted || !this.ensureContext()) return;

      switch (name) {
        case "start":
          this.tone({ frequency: 330, endFrequency: 540, duration: 0.14, type: "sine", volume: 0.028 });
          this.tone({ frequency: 540, endFrequency: 760, duration: 0.16, type: "triangle", volume: 0.022, delay: 0.1 });
          break;
        case "eat":
          this.tone({ frequency: 500, endFrequency: 760, duration: 0.08, type: "triangle", volume: 0.03 });
          this.tone({ frequency: 780, endFrequency: 960, duration: 0.07, type: "sine", volume: 0.015, delay: 0.055 });
          break;
        case "comboEat":
          this.tone({ frequency: 660, endFrequency: 970, duration: 0.08, type: "triangle", volume: 0.03 });
          this.tone({ frequency: 990, endFrequency: 1320, duration: 0.1, type: "sine", volume: 0.018, delay: 0.06 });
          break;
        case "golden":
          this.tone({ frequency: 660, duration: 0.1, type: "sine", volume: 0.025 });
          this.tone({ frequency: 880, duration: 0.1, type: "sine", volume: 0.022, delay: 0.075 });
          this.tone({ frequency: 1320, duration: 0.18, type: "triangle", volume: 0.02, delay: 0.15 });
          break;
        case "power":
          this.tone({ frequency: 260, endFrequency: 1040, duration: 0.28, type: "sawtooth", volume: 0.024 });
          this.tone({ frequency: 520, endFrequency: 1560, duration: 0.2, type: "sine", volume: 0.015, delay: 0.05 });
          break;
        case "level":
          this.tone({ frequency: 440, duration: 0.1, type: "triangle", volume: 0.023 });
          this.tone({ frequency: 660, duration: 0.13, type: "triangle", volume: 0.02, delay: 0.085 });
          break;
        case "pause":
          this.tone({ frequency: 360, endFrequency: 220, duration: 0.14, type: "sine", volume: 0.02 });
          break;
        case "resume":
          this.tone({ frequency: 260, endFrequency: 520, duration: 0.13, type: "sine", volume: 0.02 });
          break;
        case "click":
          this.tone({ frequency: 300, endFrequency: 260, duration: 0.04, type: "triangle", volume: 0.012 });
          break;
        case "crash":
          this.tone({ frequency: 180, endFrequency: 48, duration: 0.45, type: "sawtooth", volume: 0.045 });
          this.tone({ frequency: 95, endFrequency: 38, duration: 0.55, type: "square", volume: 0.022, delay: 0.04 });
          break;
        case "timeUp":
          this.tone({ frequency: 520, endFrequency: 480, duration: 0.16, type: "triangle", volume: 0.025 });
          this.tone({ frequency: 390, endFrequency: 300, duration: 0.25, type: "sine", volume: 0.023, delay: 0.16 });
          this.tone({ frequency: 260, endFrequency: 160, duration: 0.35, type: "sine", volume: 0.02, delay: 0.37 });
          break;
        case "record":
          this.tone({ frequency: 660, duration: 0.12, type: "triangle", volume: 0.02 });
          this.tone({ frequency: 880, duration: 0.12, type: "triangle", volume: 0.02, delay: 0.1 });
          this.tone({ frequency: 1320, duration: 0.22, type: "sine", volume: 0.022, delay: 0.2 });
          break;
        default:
          break;
      }
    },
  };

  /* ==========================================================================
     4. Game state
     ========================================================================== */

  /*
   * A "state machine" keeps track of which screen/behaviour is active:
   *   menu     → start screen, no movement
   *   playing  → the game loop moves the snake
   *   paused   → timers and movement are frozen
   *   gameover → results screen
   */
  const state = {
    mode: save.mode,
    status: "menu",

    snake: [], // Array of grid cells; index 0 is the head.
    prevSnake: [], // Positions from the previous tick (used for smoothing).
    direction: { ...DIRECTIONS.right },
    directionQueue: [],

    fruit: null,
    fruitSpawnCount: 0,
    powerUp: null,
    lastPowerUpType: null,

    score: 0,
    level: 1,
    foodsEaten: 0,
    combo: 1,
    maxCombo: 1,
    comboExpiresAt: 0,

    // Each value is an absolute "game time" at which the effect ends.
    effects: { frenzy: 0, slow: 0, ghost: 0 },

    gameTime: 0, // Only advances while actually playing (pause-safe).
    stepAccumulator: 0, // Milliseconds collected towards the next snake move.
    tickCount: 0,

    particles: [],
    floaters: [],
    shake: 0,
  };

  // Bookkeeping that is not part of the game rules.
  let lastFrameTime = performance.now();
  let uiAccumulator = 0;
  let toastHideTimer = 0;
  let effectChipSignature = "";
  let swipeStart = null;
  let announceTimer = 0;
  let recordSoundTimer = 0;

  /* ==========================================================================
     5. Small helper functions
     ========================================================================== */

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function pickRandom(items) {
    return items[Math.floor(Math.random() * items.length)];
  }

  function formatScore(value) {
    const safe = Math.max(0, Math.floor(Number(value) || 0));
    return String(safe).padStart(6, "0");
  }

  function formatClock(seconds) {
    return Math.max(0, seconds).toFixed(1);
  }

  function formatDuration(milliseconds) {
    const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, "0")}`;
  }

  // Converts "#rrggbb" into an rgba() string for translucent glows.
  function withAlpha(hex, alpha) {
    const clean = hex.replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function cloneSnake(snake) {
    return snake.map((segment) => ({ x: segment.x, y: segment.y }));
  }

  function sameCell(a, b) {
    return Boolean(a && b && a.x === b.x && a.y === b.y);
  }

  function cellCenterX(x) {
    return (x + 0.5) * board.cellW;
  }

  function cellCenterY(y) {
    return (y + 0.5) * board.cellH;
  }

  function getBest(mode = state.mode) {
    return Math.max(0, Number(save.scores[mode]) || 0);
  }

  function getStepInterval() {
    const mode = MODES[state.mode];

    // Every fruit increases speed a little until the mode's minimum step.
    const speedRamp = Math.min(
      mode.baseStep - mode.minStep,
      state.foodsEaten * 2.8,
    );
    let interval = Math.max(mode.minStep, mode.baseStep - speedRamp);

    // Slow-mo multiplies the interval, so the snake waits longer per move.
    if (isEffectActive("slow")) interval *= 1.7;

    return Math.round(interval);
  }

  function isEffectActive(type) {
    return state.effects[type] > state.gameTime;
  }

  function remainingEffectTime(type) {
    return Math.max(0, state.effects[type] - state.gameTime);
  }

  /*
   * Find a random free grid cell. We exclude the snake's body and the items
   * that already occupy the board. This prevents fruit appearing inside the
   * snake or two pickups landing on top of each other.
   */
  function findFreeCell({ excludeFruit = true, excludePowerUp = true } = {}) {
    const occupied = new Set(state.snake.map((part) => `${part.x},${part.y}`));

    if (excludeFruit && state.fruit) {
      occupied.add(`${state.fruit.x},${state.fruit.y}`);
    }
    if (excludePowerUp && state.powerUp) {
      occupied.add(`${state.powerUp.x},${state.powerUp.y}`);
    }

    const free = [];
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if (!occupied.has(`${x},${y}`)) free.push({ x, y });
      }
    }

    return free.length > 0 ? pickRandom(free) : null;
  }

  function createStartingSnake() {
    const centerY = Math.floor(ROWS / 2);
    const headX = Math.floor(COLS / 2);

    // Four segments extending to the left means the snake starts moving right.
    return [
      { x: headX, y: centerY },
      { x: headX - 1, y: centerY },
      { x: headX - 2, y: centerY },
      { x: headX - 3, y: centerY },
    ];
  }

  function announce(message) {
    window.clearTimeout(announceTimer);
    dom.liveStatus.textContent = "";

    // Clearing first makes screen readers repeat identical messages.
    announceTimer = window.setTimeout(() => {
      dom.liveStatus.textContent = message;
    }, 60);
  }

  /* ==========================================================================
     6. Screens, mode UI and game flow
     ========================================================================== */

  function setModeUI() {
    const mode = MODES[state.mode];

    dom.modeOptions.forEach((button) => {
      const selected = button.dataset.mode === state.mode;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });

    dom.modeIndex.textContent = mode.index;
    dom.modeName.textContent = mode.name;
    dom.modeDescription.textContent = mode.description;
    dom.modeRule.textContent = mode.rule;
    dom.modePace.textContent = mode.pace;

    dom.modeChip.dataset.mode = state.mode;
    dom.modeChipLabel.textContent = mode.name.toUpperCase();

    dom.recordRows.forEach((row) => {
      row.classList.toggle("is-current", row.dataset.record === state.mode);
    });

    dom.timeStat.hidden = state.mode !== "sprint";
    dom.bestValue.textContent = formatScore(getBest());
    dom.startBestValue.textContent = formatScore(getBest());
  }

  function updateRecordsUI() {
    dom.recordRows.forEach((row) => {
      const mode = row.dataset.record;
      const score = getBest(mode);
      const scoreElement = row.querySelector("strong");
      if (scoreElement) scoreElement.textContent = score > 0 ? formatScore(score) : "—";
    });

    dom.bestValue.textContent = formatScore(getBest());
    dom.startBestValue.textContent = formatScore(getBest());
  }

  function selectMode(mode, { silent = false, persist = true } = {}) {
    if (!MODES[mode]) return;

    state.mode = mode;
    save.mode = mode;
    if (persist) persistSave();

    setModeUI();
    updateRecordsUI();
    updateHud();

    if (!silent) {
      Sound.play("click");
      announce(`${MODES[mode].name} mode selected. ${MODES[mode].rule}.`);
    }
  }

  // Overlays are the start, pause and game-over panels. Only one is visible at
  // a time. Setting `inert` also prevents hidden buttons from being tabbed to.
  function setVisibleOverlay(name, { focus = true } = {}) {
    const overlays = {
      start: dom.startOverlay,
      pause: dom.pauseOverlay,
      gameover: dom.gameOverOverlay,
    };

    Object.entries(overlays).forEach(([key, element]) => {
      const active = key === name;
      element.classList.toggle("is-visible", active);
      element.setAttribute("aria-hidden", String(!active));
      if ("inert" in element) element.inert = !active;
    });

    document.body.classList.toggle("has-overlay", Boolean(name));

    if (name) hideToast();

    if (name && focus) {
      const focusTargets = {
        start: dom.startButton,
        pause: dom.resumeButton,
        gameover: dom.replayButton,
      };
      focusOverlayTarget(focusTargets[name]);
    }
  }

  // Focus needs to wait until the overlay is visible. A short second attempt
  // covers browsers that delay focus while a CSS visibility transition runs.
  function focusOverlayTarget(target) {
    if (!target) return;

    const tryFocus = () => {
      try {
        target.focus({ preventScroll: true });
      } catch {
        target.focus();
      }
    };

    window.requestAnimationFrame(() => {
      tryFocus();
      window.setTimeout(() => {
        if (
          document.activeElement === document.body ||
          document.activeElement === dom.canvas ||
          !document.activeElement
        ) {
          tryFocus();
        }
      }, 260);
    });
  }

  function focusGameCanvas() {
    // The canvas has tabindex="-1" in the HTML, allowing programmatic focus
    // without adding an extra stop in the normal tab order.
    try {
      dom.canvas.focus({ preventScroll: true });
    } catch {
      // Older browsers may not support focus options; silence is fine.
    }
  }

  function setControlState() {
    dom.pauseButton.disabled = state.status !== "playing";
    dom.restartButton.disabled = state.status === "menu";
  }

  function resetTransientEffects() {
    state.effects = { frenzy: 0, slow: 0, ghost: 0 };
    state.particles = [];
    state.floaters = [];
    state.shake = 0;
    state.combo = 1;
    state.maxCombo = 1;
    state.comboExpiresAt = 0;
    state.foodsEaten = 0;
    state.level = 1;
    state.score = 0;
    state.gameTime = 0;
    state.stepAccumulator = 0;
    state.tickCount = 0;
    state.directionQueue = [];
    state.fruit = null;
    state.powerUp = null;
    state.fruitSpawnCount = 0;
    state.lastPowerUpType = null;
  }

  function makeMenuPreview({ focus = true } = {}) {
    state.status = "menu";
    resetTransientEffects();

    // Keep the board itself empty behind the start menu. The menu already has
    // plenty of visual detail, and this prevents stray snake/fruit glow from
    // showing through the translucent overlay while reading the controls.
    state.snake = [];
    state.prevSnake = [];
    state.direction = { ...DIRECTIONS.right };
    state.fruit = null;

    setVisibleOverlay("start", { focus });
    setControlState();
    setModeUI();
    updateRecordsUI();
    updateHud(true);
    hideToast();
  }

  function startGame(mode = state.mode) {
    const nextMode = MODES[mode] ? mode : "classic";

    state.mode = nextMode;
    save.mode = nextMode;
    persistSave();

    resetTransientEffects();
    state.status = "playing";
    state.snake = createStartingSnake();
    state.prevSnake = cloneSnake(state.snake);
    state.direction = { ...DIRECTIONS.right };
    state.directionQueue = [];

    spawnFruit();
    spawnPowerUpIfDue(); // At zero fruit this is a no-op, but keeps flow clear.

    setVisibleOverlay(null);
    setControlState();
    setModeUI();
    updateHud(true);
    focusGameCanvas();

    Sound.play("start");
    announce(`${MODES[state.mode].name} run started. Good luck.`);
  }

  function pauseGame() {
    if (state.status !== "playing") return;

    state.status = "paused";
    state.directionQueue = [];
    setControlState();
    setVisibleOverlay("pause");
    updateHud(true);

    Sound.play("pause");
    announce("Game paused. Press Space to resume.");
  }

  function resumeGame() {
    if (state.status !== "paused") return;

    state.status = "playing";
    setControlState();
    setVisibleOverlay(null);
    updateHud(true);
    focusGameCanvas();

    Sound.play("resume");
    announce("Game resumed.");
  }

  function togglePause() {
    if (state.status === "playing") pauseGame();
    else if (state.status === "paused") resumeGame();
  }

  function restartGame() {
    if (state.status === "menu") return;
    startGame(state.mode);
  }

  function returnToMenu() {
    Sound.play("click");
    state.directionQueue = [];
    makeMenuPreview();
    announce("Back at the main menu. Choose a mode to start.");
  }

  function endGame(reason, collisionCell = null) {
    if (state.status !== "playing") return;

    state.status = "gameover";
    state.directionQueue = [];
    setControlState();

    const previousBest = getBest(state.mode);
    const isNewRecord = state.score > previousBest && state.score > 0;

    if (isNewRecord) {
      save.scores[state.mode] = state.score;
      persistSave();
    }

    // A small explosion at the point of impact makes failure feel deliberate
    // rather than like the game simply stopped.
    const head = collisionCell ?? state.snake[0];
    const impactCell = {
      x: clamp(head.x, 0, COLS - 1),
      y: clamp(head.y, 0, ROWS - 1),
    };

    if (reason !== "time") {
      burstParticles(impactCell.x + 0.5, impactCell.y + 0.5, {
        count: prefersReducedMotion ? 12 : 34,
        colors: ["#ff657d", "#ffb36b", "#ffeff5"],
        speed: 4.5,
        size: 0.08,
      });
      state.shake = prefersReducedMotion ? 0 : 5.8;
      Sound.play("crash");
    } else {
      burstParticles(impactCell.x + 0.5, impactCell.y + 0.5, {
        count: prefersReducedMotion ? 8 : 22,
        colors: ["#ffd071", "#fff4c8", "#ff9c66"],
        speed: 3,
        size: 0.06,
      });
      state.shake = prefersReducedMotion ? 0 : 2.4;
      Sound.play("timeUp");
    }

    const reasons = {
      wall: "WALL IMPACT",
      self: "TAIL COLLISION",
      time: "TIME EXPIRED",
      win: "BOARD CLEARED",
    };

    dom.gameOverReason.textContent =
      `${MODES[state.mode].name.toUpperCase()} // ${reasons[reason] ?? "RUN TERMINATED"}`;
    dom.gameOverTitle.innerHTML =
      reason === "time"
        ? "Time <span>called.</span>"
        : reason === "win"
          ? "Board <span>cleared.</span>"
          : "Run <span>complete.</span>";

    dom.finalScore.textContent = formatScore(state.score);
    dom.finalFruit.textContent = String(state.foodsEaten);
    dom.finalCombo.textContent = `×${state.maxCombo}`;
    dom.finalTime.textContent = formatDuration(state.gameTime);
    dom.finalLength.textContent = String(state.snake.length);
    dom.newRecordBadge.hidden = !isNewRecord;

    updateRecordsUI();
    updateHud(true);
    setVisibleOverlay("gameover", { focus: true });

    const resultMessage = isNewRecord
      ? `New personal best! ${state.score} points in ${MODES[state.mode].name} mode.`
      : `Run over. ${state.score} points in ${MODES[state.mode].name} mode.`;

    announce(resultMessage);

    // Play the brighter "record" jingle just after the crash sound has cleared.
    window.clearTimeout(recordSoundTimer);
    if (isNewRecord) {
      recordSoundTimer = window.setTimeout(() => {
        if (state.status === "gameover") Sound.play("record");
      }, 520);
    }
  }

  /* ==========================================================================
     7. Input
     ========================================================================== */

  /*
   * Steering is queued rather than applied instantly. Imagine pressing Up and
   * then Left very quickly: applying both immediately could make the snake
   * reverse into itself. A short queue lets each direction be consumed on its
   * own tick, which feels responsive and keeps U-turns legal.
   */
  function queueDirection(name) {
    if (state.status !== "playing") return;
    const next = DIRECTIONS[name];
    if (!next) return;

    const lastQueued =
      state.directionQueue[state.directionQueue.length - 1] ?? state.direction;

    const sameAsLast = next.x === lastQueued.x && next.y === lastQueued.y;
    const opposite = next.x === -lastQueued.x && next.y === -lastQueued.y;

    if (sameAsLast || opposite) return;
    if (state.directionQueue.length >= 3) return;

    state.directionQueue.push({ x: next.x, y: next.y });
  }

  function directionFromDelta(dx, dy) {
    if (Math.abs(dx) > Math.abs(dy)) {
      queueDirection(dx > 0 ? "right" : "left");
    } else if (Math.abs(dy) > 0) {
      queueDirection(dy > 0 ? "down" : "up");
    }
  }

  function isInteractiveTarget(target) {
    return target instanceof Element
      ? Boolean(target.closest("button, a, input, select, textarea, [contenteditable='true']"))
      : false;
  }

  function toggleSound() {
    Sound.muted = !Sound.muted;
    save.muted = Sound.muted;
    persistSave();
    syncSoundUI();

    if (!Sound.muted) {
      Sound.play("click");
      announce("Sound on.");
    } else {
      announce("Sound muted.");
    }
  }

  function syncSoundUI() {
    dom.soundToggle.classList.toggle("is-muted", Sound.muted);
    dom.soundToggle.setAttribute(
      "aria-label",
      Sound.muted ? "Unmute sound" : "Mute sound",
    );
    dom.soundToggle.title = Sound.muted
      ? "Unmute sound (M)"
      : "Mute sound (M)";
  }

  function bindInput() {
    // Keyboard controls work anywhere on the page while a run is active.
    window.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();
      const interactive = isInteractiveTarget(event.target);

      const directionKeys = {
        arrowup: "up",
        w: "up",
        arrowdown: "down",
        s: "down",
        arrowleft: "left",
        a: "left",
        arrowright: "right",
        d: "right",
      };

      if (directionKeys[key] && state.status === "playing") {
        event.preventDefault();
        queueDirection(directionKeys[key]);
        return;
      }

      if (key === "m") {
        event.preventDefault();
        toggleSound();
        return;
      }

      if (event.code === "Space") {
        if (state.status === "playing" || state.status === "paused") {
          // If the player has intentionally focused a button, let the browser
          // activate that button instead of hijacking the Space bar.
          if (interactive) return;
          event.preventDefault();
          togglePause();
        }
        return;
      }

      if (key === "escape") {
        if (state.status === "playing" || state.status === "paused") {
          event.preventDefault();
          togglePause();
        }
        return;
      }

      if (key === "p" && !interactive) {
        if (state.status === "playing" || state.status === "paused") {
          event.preventDefault();
          togglePause();
        }
        return;
      }

      if (key === "enter" && !interactive) {
        if (state.status === "menu") {
          event.preventDefault();
          startGame(state.mode);
        } else if (state.status === "gameover") {
          event.preventDefault();
          restartGame();
        } else if (state.status === "paused") {
          event.preventDefault();
          resumeGame();
        }
      }
    });

    // Swipe on the canvas. We capture the starting point, then compare it with
    // the release point. A 20px movement is enough to be a deliberate swipe.
    dom.canvas.addEventListener("pointerdown", (event) => {
      if (state.status !== "playing") return;
      swipeStart = { x: event.clientX, y: event.clientY, id: event.pointerId };

      try {
        dom.canvas.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is a convenience, not a requirement.
      }
    });

    dom.canvas.addEventListener("pointerup", (event) => {
      if (!swipeStart || swipeStart.id !== event.pointerId) return;

      const dx = event.clientX - swipeStart.x;
      const dy = event.clientY - swipeStart.y;
      swipeStart = null;

      if (Math.hypot(dx, dy) >= 20) {
        directionFromDelta(dx, dy);
      }
    });

    dom.canvas.addEventListener("pointercancel", () => {
      swipeStart = null;
    });

    // The little on-screen D-pad is primarily for phones. pointerdown gives
    // near-instant response; click handles keyboard activation with detail 0.
    dom.dpadButtons.forEach((button) => {
      const direction = button.dataset.direction;

      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        queueDirection(direction);
      });

      button.addEventListener("click", (event) => {
        if (event.detail === 0) queueDirection(direction);
      });
    });

    // UI buttons.
    dom.startButton.addEventListener("click", () => startGame(state.mode));
    dom.pauseButton.addEventListener("click", () => {
      Sound.play("click");
      togglePause();
    });
    dom.restartButton.addEventListener("click", () => {
      Sound.play("click");
      restartGame();
    });
    dom.resumeButton.addEventListener("click", resumeGame);
    dom.pauseRestartButton.addEventListener("click", () => {
      Sound.play("click");
      restartGame();
    });
    dom.quitButton.addEventListener("click", returnToMenu);
    dom.replayButton.addEventListener("click", () => {
      Sound.play("click");
      restartGame();
    });
    dom.switchModeButton.addEventListener("click", returnToMenu);
    dom.soundToggle.addEventListener("click", toggleSound);

    dom.modeOptions.forEach((button) => {
      button.addEventListener("click", () => {
        selectMode(button.dataset.mode);
      });
    });

    // Leaving the tab pauses the run so the snake doesn't crash while the
    // player cannot see it. Coming back does not auto-resume for safety.
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && state.status === "playing") {
        pauseGame();
      }
    });
  }

  /* ==========================================================================
     8. The game tick — movement, collisions, food & power-ups
     ========================================================================== */

  function spawnFruit() {
    // Every fifth spawn is golden. The counter increments even if the board
    // were too full to fit a fruit, which keeps the rhythm deterministic.
    const isGolden =
      state.fruitSpawnCount > 0 &&
      state.fruitSpawnCount % GOLDEN_FRUIT_EVERY === GOLDEN_FRUIT_EVERY - 1;

    state.fruitSpawnCount += 1;
    const cell = findFreeCell({ excludeFruit: true, excludePowerUp: true });
    if (!cell) return;

    state.fruit = {
      ...cell,
      type: isGolden ? "golden" : "normal",
      spawnedAt: state.gameTime,
      expiresAt: isGolden ? state.gameTime + GOLDEN_FRUIT_LIFETIME_MS : 0,
    };
  }

  function spawnPowerUpIfDue() {
    if (state.powerUp) return;
    const due =
      state.foodsEaten >= 3 && (state.foodsEaten - 3) % 4 === 0;
    if (!due) return;

    const cell = findFreeCell({ excludeFruit: true, excludePowerUp: true });
    if (!cell) return;

    // Avoid giving the same power-up twice in a row when possible.
    const options = POWER_UP_ORDER.filter(
      (type) => type !== state.lastPowerUpType,
    );
    const type = pickRandom(options.length > 0 ? options : POWER_UP_ORDER);
    state.lastPowerUpType = type;

    state.powerUp = {
      ...cell,
      type,
      spawnedAt: state.gameTime,
      expiresAt: state.gameTime + POWER_UP_LIFETIME_MS,
    };
  }

  function snakeHitsItself(nextHead, willGrow) {
    // The tail cell will be vacated on this same tick unless the snake grows,
    // so moving into the current tail is legal in the non-growing case.
    const lengthToCheck = willGrow
      ? state.snake.length
      : Math.max(0, state.snake.length - 1);

    for (let index = 0; index < lengthToCheck; index += 1) {
      const part = state.snake[index];
      if (part.x === nextHead.x && part.y === nextHead.y) return true;
    }
    return false;
  }

  function addScore(points, gridX, gridY, color = "#9dffda", size = 0.44) {
    state.score += points;
    state.floaters.push({
      x: gridX + 0.5,
      y: gridY + 0.5,
      text: `+${points}`,
      color,
      life: 1,
      maxLife: 1,
      size,
    });
    popScoreValue();
  }

  function popScoreValue() {
    dom.scoreValue.classList.remove("is-popping");
    // Reading offsetWidth forces the browser to restart the CSS animation.
    void dom.scoreValue.offsetWidth;
    dom.scoreValue.classList.add("is-popping");
  }

  function eatFruit() {
    if (!state.fruit) return;

    const fruit = state.fruit;
    const wasGolden = fruit.type === "golden";
    state.fruit = null;

    const comboWasActive = state.comboExpiresAt > state.gameTime;
    state.combo = comboWasActive
      ? clamp(state.combo + 1, 1, COMBO_MAX)
      : 1;
    state.maxCombo = Math.max(state.maxCombo, state.combo);
    state.comboExpiresAt = state.gameTime + COMBO_WINDOW_MS;

    state.foodsEaten += 1;
    const previousLevel = state.level;
    state.level = 1 + Math.floor(state.foodsEaten / 5);

    const basePoints = wasGolden ? 50 : 10;
    const frenzyMultiplier = isEffectActive("frenzy") ? 2 : 1;
    const points = basePoints * state.combo * frenzyMultiplier;

    gameBurst(fruit.x, fruit.y, wasGolden ? "golden" : "fruit");

    addScore(
      points,
      fruit.x,
      fruit.y,
      wasGolden ? "#ffd071" : isEffectActive("frenzy") ? "#ff9ec4" : "#a6ffdd",
      wasGolden ? 0.54 : 0.43,
    );

    if (wasGolden) {
      state.shake = prefersReducedMotion ? 0 : 1.4;
      Sound.play("golden");
    } else {
      Sound.play(state.combo > 1 ? "comboEat" : "eat");
    }

    // Grow first, then put the next fruit on the board.
    spawnFruit();
    spawnPowerUpIfDue();

    if (state.level > previousLevel) {
      Sound.play("level");
      showToast({
        icon: "LV",
        title: `Level ${String(state.level).padStart(2, "0")}`,
        detail: "Pace rising · keep the combo alive",
        tone: "level",
      });
      announce(`Level ${state.level}. The snake is getting faster.`);
    }

    updateHud();
  }

  function collectPowerUp() {
    if (!state.powerUp) return;

    const power = state.powerUp;
    const info = POWER_UPS[power.type];
    state.powerUp = null;

    // Refreshing an already-active effect restarts its full duration.
    state.effects[power.type] = state.gameTime + info.duration;
    state.shake = prefersReducedMotion ? 0 : 0.7;

    burstParticles(power.x + 0.5, power.y + 0.5, {
      count: prefersReducedMotion ? 7 : 20,
      colors: [info.color, "#ffffff", "#a7ffe2"],
      speed: 3.2,
      size: 0.06,
    });
    addScore(POWER_UP_SCORE, power.x, power.y, info.color, 0.36);

    showToast({
      icon: info.toastIcon,
      title: `${info.name} online`,
      detail: info.description,
      tone: power.type,
    });
    announce(`${info.name} activated. ${info.description}`);
    Sound.play("power");
    updateHud();
  }

  function updateTimers() {
    // The sprint run ends exactly when the clock hits zero.
    if (
      state.mode === "sprint" &&
      state.gameTime >= MODES.sprint.duration
    ) {
      endGame("time");
      return;
    }

    // Golden fruit loses its countdown and becomes an ordinary fruit.
    if (
      state.fruit?.type === "golden" &&
      state.gameTime >= state.fruit.expiresAt
    ) {
      state.fruit.type = "normal";
      state.fruit.expiresAt = 0;
    }

    // Uncollected pickups vanish after ten seconds.
    if (state.powerUp && state.gameTime >= state.powerUp.expiresAt) {
      state.powerUp = null;
    }

    // Combo windows expire; the HUD bar will drain to zero.
    if (state.comboExpiresAt > 0 && state.gameTime >= state.comboExpiresAt) {
      state.combo = 1;
      state.comboExpiresAt = 0;
    }
  }

  /*
   * This is the beating heart of the game. It runs once per "tick" (roughly
   * every 70–150 ms, depending on speed) and:
   *   1. consumes one queued direction,
   *   2. calculates the next head cell,
   *   3. wraps or detects walls,
   *   4. checks for self-collision,
   *   5. moves the snake forward (and grows it if fruit was eaten).
   */
  function stepGame() {
    if (state.status !== "playing") return;
    state.tickCount += 1;

    // Apply the first queued direction. With no queue we keep going straight.
    if (state.directionQueue.length > 0) {
      state.direction = state.directionQueue.shift();
    }

    const direction = state.direction;
    const head = state.snake[0];
    let nextX = head.x + direction.x;
    let nextY = head.y + direction.y;

    const ghostActive = isEffectActive("ghost");
    const wraps = MODES[state.mode].wraps || ghostActive;
    const outOfBounds =
      nextX < 0 || nextX >= COLS || nextY < 0 || nextY >= ROWS;

    if (outOfBounds) {
      if (!wraps) {
        endGame("wall", { x: nextX, y: nextY });
        return;
      }

      // Portal mode and Phase power-up wrap around to the opposite edge.
      nextX = (nextX + COLS) % COLS;
      nextY = (nextY + ROWS) % ROWS;
    }

    const nextHead = { x: nextX, y: nextY };
    const eatsFruit = sameCell(nextHead, state.fruit);
    const eatsPowerUp = sameCell(nextHead, state.powerUp);

    if (!ghostActive && snakeHitsItself(nextHead, eatsFruit)) {
      endGame("self", nextHead);
      return;
    }

    // Save the old positions before changing the snake. The renderer
    // interpolates between old and new positions for buttery-smooth movement.
    state.prevSnake = cloneSnake(state.snake);

    state.snake.unshift(nextHead);
    if (!eatsFruit) {
      state.snake.pop();
    }

    // A few tiny sparks fall from the tail to give the body a sense of motion.
    if (!prefersReducedMotion && state.tickCount % 3 === 0 && state.snake.length > 4) {
      const tail = state.snake[state.snake.length - 1];
      const palette = getSnakePalette();
      state.particles.push({
        x: tail.x + 0.5 + (Math.random() - 0.5) * 0.2,
        y: tail.y + 0.5 + (Math.random() - 0.5) * 0.2,
        vx: (Math.random() - 0.5) * 0.5,
        vy: (Math.random() - 0.5) * 0.5,
        life: 0.28,
        maxLife: 0.28,
        color: palette.tail,
        size: 0.035,
        shape: "circle",
      });
    }

    if (eatsFruit) eatFruit();
    if (eatsPowerUp) collectPowerUp();

    // Extremely unlikely, but if the board were ever completely covered there
    // would be nowhere to place the next fruit. Treat that as a win.
    if (eatsFruit && !state.fruit && findFreeCell() === null) {
      endGame("win", state.snake[0]);
      return;
    }

    // Keep particle counts bounded so long runs stay smooth.
    if (state.particles.length > MAX_PARTICLES) {
      state.particles.splice(0, state.particles.length - MAX_PARTICLES);
    }

    updateHud();
  }

  /* ==========================================================================
     9. Canvas drawing
     ========================================================================== */

  /*
   * High-DPI screens have more physical pixels than CSS pixels. We resize the
   * canvas backing store by devicePixelRatio so lines and text look crisp,
   * while CSS still controls its visual size.
   */
  function resizeCanvas() {
    const rect = dom.canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));

    if (dom.canvas.width !== width || dom.canvas.height !== height) {
      dom.canvas.width = width;
      dom.canvas.height = height;
    }

    board.width = width;
    board.height = height;
    board.dpr = dpr;
    board.cellW = width / COLS;
    board.cellH = height / ROWS;
    board.unit = Math.min(board.cellW, board.cellH);
  }

  function getInterpolationAlpha() {
    if (state.status !== "playing") return 1;
    const interval = getStepInterval();
    return interval > 0
      ? clamp(state.stepAccumulator / interval, 0, 1)
      : 1;
  }

  // Convert grid cells to pixels while smoothly sliding from the previous
  // tick's position to the current position. Wrap-around jumps skip smoothing
  // so the snake doesn't fly across the whole screen.
  function getRenderSnake(alpha) {
    return state.snake.map((segment, index) => {
      const previous = state.prevSnake[index];
      let gridX = segment.x;
      let gridY = segment.y;

      if (
        previous &&
        Math.abs(previous.x - segment.x) <= 1 &&
        Math.abs(previous.y - segment.y) <= 1
      ) {
        gridX = previous.x + (segment.x - previous.x) * alpha;
        gridY = previous.y + (segment.y - previous.y) * alpha;
      }

      return {
        x: (gridX + 0.5) * board.cellW,
        y: (gridY + 0.5) * board.cellH,
      };
    });
  }

  function getSnakePalette() {
    if (isEffectActive("ghost")) {
      return { head: "#efe7ff", mid: "#b8a0ff", tail: "#7158d8", glow: "#b8a0ff" };
    }
    if (isEffectActive("frenzy")) {
      return { head: "#ffe1ee", mid: "#ff72af", tail: "#ff8a5b", glow: "#ff5da2" };
    }
    if (isEffectActive("slow")) {
      return { head: "#d7ffff", mid: "#68e1f3", tail: "#23a8b1", glow: "#63d9ff" };
    }
    return { head: "#d2ffe9", mid: "#6fffc7", tail: "#14b7a2", glow: "#55ffc5" };
  }

  function getModeAccent() {
    if (state.mode === "portal") return "#63d9ff";
    if (state.mode === "sprint") return "#ffd071";
    return "#66ffc7";
  }

  function drawBackground() {
    const { width: w, height: h } = board;

    // Base colour + a soft central glow.
    ctx.fillStyle = "#040a12";
    ctx.fillRect(0, 0, w, h);

    let glowColor = "rgba(42, 111, 102, 0.16)";
    if (isEffectActive("ghost")) glowColor = "rgba(105, 74, 213, 0.15)";
    else if (isEffectActive("frenzy")) glowColor = "rgba(168, 48, 105, 0.14)";
    else if (isEffectActive("slow")) glowColor = "rgba(38, 114, 138, 0.15)";

    const radial = ctx.createRadialGradient(
      w * 0.5,
      h * 0.48,
      0,
      w * 0.5,
      h * 0.48,
      Math.max(w, h) * 0.65,
    );
    radial.addColorStop(0, glowColor);
    radial.addColorStop(1, "rgba(4, 10, 18, 0)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, w, h);
  }

  function drawGrid() {
    const { width: w, height: h, cellW, cellH } = board;

    // Faint checker pattern helps the eye judge cell distances.
    ctx.fillStyle = "rgba(121, 190, 184, 0.018)";
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if ((x + y) % 2 === 0) {
          ctx.fillRect(x * cellW, y * cellH, cellW, cellH);
        }
      }
    }

    ctx.beginPath();
    for (let x = 1; x < COLS; x += 1) {
      ctx.moveTo(x * cellW, 0);
      ctx.lineTo(x * cellW, h);
    }
    for (let y = 1; y < ROWS; y += 1) {
      ctx.moveTo(0, y * cellH);
      ctx.lineTo(w, y * cellH);
    }
    ctx.strokeStyle = "rgba(129, 192, 201, 0.048)";
    ctx.lineWidth = Math.max(1, board.dpr * 0.5);
    ctx.stroke();
  }

  function drawArenaBorder(now) {
    const { width: w, height: h, unit: u } = board;
    const inset = Math.max(1.5, u * 0.07);
    const accent = getModeAccent();
    const ghost = isEffectActive("ghost");
    const portal = state.mode === "portal" || ghost;

    ctx.save();

    if (portal) {
      // Moving rainbow dashes communicate "these edges are open".
      const borderGradient = ctx.createLinearGradient(0, 0, w, h);
      borderGradient.addColorStop(0, ghost ? "#b8a0ff" : "#63d9ff");
      borderGradient.addColorStop(0.5, "#66ffc7");
      borderGradient.addColorStop(1, "#ff5da2");
      ctx.strokeStyle = borderGradient;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = Math.max(1.5, u * 0.075);
      ctx.setLineDash([u * 0.6, u * 0.42]);
      ctx.lineDashOffset = -(now * 0.025);
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
      ctx.setLineDash([]);
    } else {
      const borderColor =
        state.mode === "sprint" ? "rgba(255, 208, 113, 0.22)" : "rgba(255, 101, 125, 0.2)";
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = Math.max(1, u * 0.045);
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
    }

    // Neon corner brackets are a small arcade-HUD flourish.
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = withAlpha(accent, 0.62);
    ctx.lineWidth = Math.max(1.5, u * 0.065);
    ctx.lineCap = "round";
    const bracket = u * 0.78;
    const pad = u * 0.26;

    ctx.beginPath();
    ctx.moveTo(pad, pad + bracket);
    ctx.lineTo(pad, pad);
    ctx.lineTo(pad + bracket, pad);
    ctx.moveTo(w - pad - bracket, pad);
    ctx.lineTo(w - pad, pad);
    ctx.lineTo(w - pad, pad + bracket);
    ctx.moveTo(pad, h - pad - bracket);
    ctx.lineTo(pad, h - pad);
    ctx.lineTo(pad + bracket, h - pad);
    ctx.moveTo(w - pad - bracket, h - pad);
    ctx.lineTo(w - pad, h - pad);
    ctx.lineTo(w - pad, h - pad - bracket);
    ctx.stroke();

    // Portal/Phase mode gets little direction chevrons at the edge midpoints.
    if (portal) {
      const chevron = u * 0.2;
      ctx.globalAlpha = 0.36;
      ctx.strokeStyle = ghost ? "#b8a0ff" : "#63d9ff";
      ctx.lineWidth = Math.max(1, u * 0.055);
      ctx.beginPath();
      ctx.moveTo(w / 2 - chevron, pad + u * 0.1);
      ctx.lineTo(w / 2, pad - u * 0.1);
      ctx.lineTo(w / 2 + chevron, pad + u * 0.1);
      ctx.moveTo(w / 2 - chevron, h - pad - u * 0.1);
      ctx.lineTo(w / 2, h - pad + u * 0.1);
      ctx.lineTo(w / 2 + chevron, h - pad - u * 0.1);
      ctx.stroke();
    }

    ctx.restore();
  }

  function traceStar(cx, cy, outerRadius, innerRadius, points = 5, rotation = -Math.PI / 2) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i += 1) {
      const radius = i % 2 === 0 ? outerRadius : innerRadius;
      const angle = rotation + (i * Math.PI) / points;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function traceHexagon(cx, cy, radius, rotation = 0) {
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const angle = rotation + (i * Math.PI) / 3;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function drawFruit(now) {
    const fruit = state.fruit;
    if (!fruit) return;

    const u = board.unit;
    const golden = fruit.type === "golden";
    const pulse = 0.5 + 0.5 * Math.sin(now / 320 + fruit.x * 1.3);
    const bob = Math.sin(now / 440 + fruit.x) * u * 0.055;
    const x = cellCenterX(fruit.x);
    const y = cellCenterY(fruit.y) + bob;
    const fruitColor = golden ? "#ffd071" : "#ff5a76";
    const radius = u * (golden ? 0.32 : 0.3) * (1 + pulse * 0.035);

    ctx.save();

    // Outer halo.
    const halo = ctx.createRadialGradient(x, y, 0, x, y, u * 0.78);
    halo.addColorStop(0, withAlpha(fruitColor, golden ? 0.27 : 0.19));
    halo.addColorStop(0.55, withAlpha(fruitColor, 0.08));
    halo.addColorStop(1, withAlpha(fruitColor, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(x - u * 0.8, y - u * 0.8, u * 1.6, u * 1.6);

    ctx.shadowColor = fruitColor;
    ctx.shadowBlur = u * (0.4 + pulse * 0.16);

    if (golden) {
      // Golden fruit is a slowly rotating star with a countdown ring.
      const ringRadius = u * 0.47;
      const remaining = Math.max(0, fruit.expiresAt - state.gameTime);
      const fraction = clamp(remaining / GOLDEN_FRUIT_LIFETIME_MS, 0, 1);
      const urgent = remaining < 2_000;

      ctx.beginPath();
      ctx.arc(x, y, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = withAlpha("#ffd071", 0.16);
      ctx.lineWidth = Math.max(1, u * 0.045);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(
        x,
        y,
        ringRadius,
        -Math.PI / 2,
        -Math.PI / 2 + fraction * Math.PI * 2,
      );
      ctx.strokeStyle = urgent ? "#ff657d" : "#ffd071";
      ctx.lineWidth = Math.max(1.5, u * 0.06);
      ctx.lineCap = "round";
      ctx.stroke();

      const starGradient = ctx.createLinearGradient(
        x - radius,
        y - radius,
        x + radius,
        y + radius,
      );
      starGradient.addColorStop(0, "#fff8c8");
      starGradient.addColorStop(0.45, "#ffd071");
      starGradient.addColorStop(1, "#ff9d42");
      ctx.fillStyle = starGradient;
      traceStar(x, y, radius * 1.12, radius * 0.48, 5, -Math.PI / 2 + now / 2_000);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
      ctx.lineWidth = Math.max(1, u * 0.035);
      ctx.stroke();

      // Tiny orbital sparkles.
      ctx.shadowBlur = 0;
      for (let i = 0; i < 4; i += 1) {
        const angle = now / 750 + (i * Math.PI) / 2;
        const sx = x + Math.cos(angle) * u * 0.51;
        const sy = y + Math.sin(angle) * u * 0.4;
        ctx.fillStyle = withAlpha("#fff8d8", 0.45 + 0.35 * Math.sin(now / 220 + i));
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(0.8, u * 0.035), 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Normal fruit: a warm neon "apple" with a leafy accent.
      ctx.beginPath();
      ctx.ellipse(x, y, radius, radius * 0.96, 0, 0, Math.PI * 2);
      const appleGradient = ctx.createRadialGradient(
        x - radius * 0.35,
        y - radius * 0.42,
        radius * 0.08,
        x,
        y,
        radius * 1.15,
      );
      appleGradient.addColorStop(0, "#ffd0bc");
      appleGradient.addColorStop(0.3, "#ff8d84");
      appleGradient.addColorStop(1, "#ff345f");
      ctx.fillStyle = appleGradient;
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 235, 236, 0.52)";
      ctx.lineWidth = Math.max(1, u * 0.025);
      ctx.stroke();

      // Stem and leaf.
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#9bffaf";
      ctx.lineWidth = Math.max(1, u * 0.035);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x + u * 0.01, y - radius * 0.82);
      ctx.quadraticCurveTo(
        x + u * 0.04,
        y - radius * 1.18,
        x + u * 0.1,
        y - radius * 1.26,
      );
      ctx.stroke();

      ctx.fillStyle = "#72ffb4";
      ctx.beginPath();
      ctx.ellipse(
        x + u * 0.115,
        y - radius * 1.16,
        u * 0.1,
        u * 0.045,
        -0.5,
        0,
        Math.PI * 2,
      );
      ctx.fill();

      // Specular highlight.
      ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
      ctx.beginPath();
      ctx.arc(x - radius * 0.3, y - radius * 0.36, u * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawPowerUpIcon(type, x, y, radius) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = "#f7fffc";
    ctx.fillStyle = "#f7fffc";
    ctx.lineWidth = Math.max(1.2, board.unit * 0.035);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(4, 10, 18, 0.75)";
    ctx.shadowBlur = board.unit * 0.1;

    if (type === "frenzy") {
      // Lightning bolt.
      ctx.beginPath();
      ctx.moveTo(radius * 0.16, -radius * 0.78);
      ctx.lineTo(-radius * 0.52, radius * 0.08);
      ctx.lineTo(-radius * 0.03, radius * 0.08);
      ctx.lineTo(-radius * 0.2, radius * 0.8);
      ctx.lineTo(radius * 0.58, -radius * 0.16);
      ctx.lineTo(radius * 0.08, -radius * 0.16);
      ctx.closePath();
      ctx.fill();
    } else if (type === "slow") {
      // Clock face.
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.66, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -radius * 0.38);
      ctx.lineTo(0, 0);
      ctx.lineTo(radius * 0.3, radius * 0.18);
      ctx.stroke();
    } else {
      // Friendly ghost silhouette.
      ctx.beginPath();
      ctx.moveTo(-radius * 0.58, radius * 0.7);
      ctx.lineTo(-radius * 0.58, 0);
      ctx.bezierCurveTo(
        -radius * 0.58,
        -radius * 0.6,
        -radius * 0.26,
        -radius * 0.78,
        0,
        -radius * 0.78,
      );
      ctx.bezierCurveTo(
        radius * 0.26,
        -radius * 0.78,
        radius * 0.58,
        -radius * 0.6,
        radius * 0.58,
        0,
      );
      ctx.lineTo(radius * 0.58, radius * 0.7);
      ctx.lineTo(radius * 0.26, radius * 0.47);
      ctx.lineTo(0, radius * 0.7);
      ctx.lineTo(-radius * 0.27, radius * 0.47);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-radius * 0.2, -radius * 0.18, radius * 0.075, 0, Math.PI * 2);
      ctx.arc(radius * 0.2, -radius * 0.18, radius * 0.075, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawPowerUp(now) {
    const power = state.powerUp;
    if (!power) return;

    const info = POWER_UPS[power.type];
    const u = board.unit;
    const pulse = 0.5 + 0.5 * Math.sin(now / 330 + power.x);
    const bob = Math.sin(now / 390 + power.y) * u * 0.045;
    const x = cellCenterX(power.x);
    const y = cellCenterY(power.y) + bob;
    const remaining = Math.max(0, power.expiresAt - state.gameTime);
    const fraction = clamp(remaining / POWER_UP_LIFETIME_MS, 0, 1);
    const expiring = remaining < 2_000;
    const blink =
      !expiring || Math.sin(now / 85) > -0.25 ? 1 : 0.32;

    ctx.save();
    ctx.globalAlpha = blink;

    const halo = ctx.createRadialGradient(x, y, 0, x, y, u * 0.82);
    halo.addColorStop(0, withAlpha(info.color, 0.22));
    halo.addColorStop(1, withAlpha(info.color, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(x - u * 0.88, y - u * 0.88, u * 1.76, u * 1.76);

    const hexRadius = u * (0.36 + pulse * 0.009);
    traceHexagon(x, y, hexRadius, now / 1_900);
    ctx.fillStyle = withAlpha(info.color, 0.14);
    ctx.fill();
    ctx.strokeStyle = withAlpha(info.color, 0.9);
    ctx.lineWidth = Math.max(1.2, u * 0.04);
    ctx.shadowColor = info.color;
    ctx.shadowBlur = u * (0.25 + pulse * 0.12);
    ctx.stroke();

    traceHexagon(x, y, hexRadius * 0.74, -now / 2_800);
    ctx.strokeStyle = withAlpha(info.color, 0.34);
    ctx.lineWidth = Math.max(1, u * 0.025);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Countdown arc around the outside of the hexagon.
    ctx.beginPath();
    ctx.arc(x, y, u * 0.52, -Math.PI / 2, -Math.PI / 2 + fraction * Math.PI * 2);
    ctx.strokeStyle = withAlpha(info.color, 0.8);
    ctx.lineWidth = Math.max(1, u * 0.04);
    ctx.lineCap = "round";
    ctx.stroke();

    drawPowerUpIcon(power.type, x, y, u * 0.24);
    ctx.restore();
  }

  function drawSnake(now) {
    if (state.snake.length === 0) return;

    const u = board.unit;
    const alpha = getInterpolationAlpha();
    const points = getRenderSnake(alpha);
    const palette = getSnakePalette();
    const ghost = isEffectActive("ghost");
    const bodyAlpha = ghost ? 0.66 : 1;

    // Split the body into contiguuous runs whenever a portal jump occurs.
    const runs = [];
    let run = [points[0]];

    for (let i = 1; i < points.length; i += 1) {
      const previous = points[i - 1];
      const point = points[i];
      const distance = Math.hypot(point.x - previous.x, point.y - previous.y);

      if (distance > u * 1.7) {
        runs.push(run);
        run = [point];
      } else {
        run.push(point);
      }
    }
    runs.push(run);

    const head = points[0];
    const tail = points[points.length - 1];
    const bodyGradient = ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
    bodyGradient.addColorStop(0, palette.head);
    bodyGradient.addColorStop(0.45, palette.mid);
    bodyGradient.addColorStop(1, palette.tail);

    // Soft halo behind the head keeps the player's eye on the important cell.
    const headGlow = ctx.createRadialGradient(
      head.x,
      head.y,
      0,
      head.x,
      head.y,
      u * 1.1,
    );
    headGlow.addColorStop(0, withAlpha(palette.glow, ghost ? 0.2 : 0.18));
    headGlow.addColorStop(1, withAlpha(palette.glow, 0));
    ctx.fillStyle = headGlow;
    ctx.fillRect(head.x - u * 1.2, head.y - u * 1.2, u * 2.4, u * 2.4);

    const strokeRuns = () => {
      for (const line of runs) {
        if (line.length === 1) {
          ctx.beginPath();
          ctx.arc(line[0].x, line[0].y, u * 0.26, 0, Math.PI * 2);
          ctx.stroke();
          continue;
        }

        ctx.beginPath();
        ctx.moveTo(line[0].x, line[0].y);
        for (let i = 1; i < line.length; i += 1) {
          ctx.lineTo(line[i].x, line[i].y);
        }
        ctx.stroke();
      }
    };

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Glow pass.
    ctx.globalAlpha = bodyAlpha * 0.2;
    ctx.strokeStyle = palette.glow;
    ctx.lineWidth = u * 0.9;
    ctx.shadowColor = palette.glow;
    ctx.shadowBlur = u * 0.72;
    strokeRuns();

    // Main body.
    ctx.globalAlpha = bodyAlpha;
    ctx.strokeStyle = bodyGradient;
    ctx.lineWidth = u * 0.57;
    ctx.shadowColor = palette.glow;
    ctx.shadowBlur = u * 0.24;
    strokeRuns();

    // Thin inner shine.
    ctx.globalAlpha = bodyAlpha * 0.46;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.58)";
    ctx.lineWidth = u * 0.085;
    ctx.shadowBlur = 0;
    strokeRuns();

    // Head.
    ctx.globalAlpha = bodyAlpha;
    const headRadius = u * 0.44;
    ctx.beginPath();
    ctx.arc(head.x, head.y, headRadius, 0, Math.PI * 2);
    const headGradient = ctx.createRadialGradient(
      head.x - headRadius * 0.35,
      head.y - headRadius * 0.35,
      headRadius * 0.08,
      head.x,
      head.y,
      headRadius,
    );
    headGradient.addColorStop(0, "#ffffff");
    headGradient.addColorStop(0.28, palette.head);
    headGradient.addColorStop(1, palette.glow);
    ctx.fillStyle = headGradient;
    ctx.shadowColor = palette.glow;
    ctx.shadowBlur = u * 0.5;
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.44)";
    ctx.lineWidth = Math.max(1, u * 0.025);
    ctx.stroke();

    // Eyes look in the direction of travel. The perpendicular vector tells us
    // where "left" and "right" are relative to the snake's face.
    const forwardX = state.direction.x;
    const forwardY = state.direction.y;
    const sideX = -forwardY;
    const sideY = forwardX;
    const eyeForward = u * 0.1;
    const eyeSide = u * 0.17;
    const eyeRadius = u * 0.098;
    const pupilRadius = u * 0.043;
    const blinkScale = now % 3_600 < 115 ? 0.25 : 1;

    for (const sign of [-1, 1]) {
      const eyeX =
        head.x + forwardX * eyeForward + sideX * eyeSide * sign;
      const eyeY =
        head.y + forwardY * eyeForward + sideY * eyeSide * sign;

      ctx.beginPath();
      ctx.ellipse(
        eyeX,
        eyeY,
        eyeRadius,
        eyeRadius * blinkScale,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = "#f4fff9";
      ctx.shadowBlur = 0;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(
        eyeX + forwardX * pupilRadius * 0.8,
        eyeY + forwardY * pupilRadius * 0.8,
        pupilRadius,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = "#031510";
      ctx.fill();
    }

    // A forked tongue flicks out every couple of seconds.
    const tongueOut =
      state.status === "playing" &&
      !prefersReducedMotion &&
      now % 2_300 < 240;

    if (tongueOut) {
      const tongueStart = headRadius + u * 0.01;
      const tongueMid = headRadius + u * 0.18;
      const tongueTip = headRadius + u * 0.3;
      ctx.strokeStyle = "#ff6c9d";
      ctx.lineWidth = Math.max(1, u * 0.032);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(
        head.x + forwardX * tongueStart,
        head.y + forwardY * tongueStart,
      );
      ctx.lineTo(
        head.x + forwardX * tongueMid,
        head.y + forwardY * tongueMid,
      );
      ctx.moveTo(
        head.x + forwardX * tongueTip + sideX * u * 0.06,
        head.y + forwardY * tongueTip + sideY * u * 0.06,
      );
      ctx.lineTo(
        head.x + forwardX * tongueMid,
        head.y + forwardY * tongueMid,
      );
      ctx.lineTo(
        head.x + forwardX * tongueTip - sideX * u * 0.06,
        head.y + forwardY * tongueTip - sideY * u * 0.06,
      );
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawParticles() {
    const u = board.unit;

    for (const particle of state.particles) {
      const alpha = clamp(particle.life / particle.maxLife, 0, 1);
      const x = particle.x * board.cellW;
      const y = particle.y * board.cellH;
      const size = Math.max(1, particle.size * u * (0.45 + alpha * 0.7));

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.shadowColor = particle.color;
      ctx.shadowBlur = u * 0.18;

      if (particle.shape === "square") {
        ctx.translate(x, y);
        ctx.rotate(alpha * Math.PI);
        ctx.fillRect(-size / 2, -size / 2, size, size);
      } else {
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  function drawFloaters() {
    const u = board.unit;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";

    for (const floater of state.floaters) {
      const age = 1 - floater.life / floater.maxLife;
      const alpha = clamp(floater.life / floater.maxLife, 0, 1);
      const rise = (1 - Math.pow(1 - age, 2)) * u * 0.85;
      const x = floater.x * board.cellW;
      const y = floater.y * board.cellH - rise;
      const fontSize = Math.max(10 * board.dpr, u * floater.size);

      ctx.globalAlpha = alpha;
      ctx.font = `700 ${fontSize}px ${CANVAS_FONT}`;
      ctx.lineWidth = Math.max(2, u * 0.07);
      ctx.strokeStyle = "rgba(3, 9, 15, 0.8)";
      ctx.fillStyle = floater.color;
      ctx.strokeText(floater.text, x, y);
      ctx.fillText(floater.text, x, y);
    }

    ctx.restore();
  }

  function drawScene(now) {
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, board.width, board.height);
    drawBackground();

    // Screen shake is applied to the game layer only; the background stays put
    // so the edges never reveal empty space.
    let shakeX = 0;
    let shakeY = 0;
    if (!prefersReducedMotion && state.shake > 0 && state.status !== "paused") {
      const strength = state.shake * board.unit * 0.13;
      shakeX = (Math.random() * 2 - 1) * strength;
      shakeY = (Math.random() * 2 - 1) * strength;
    }

    ctx.save();
    ctx.translate(shakeX, shakeY);
    drawGrid();
    drawArenaBorder(now);
    drawParticles();
    drawFruit(now);
    drawPowerUp(now);
    drawSnake(now);
    drawFloaters();
    ctx.restore();
  }

  function burstParticles(x, y, options = {}) {
    if (prefersReducedMotion) {
      options.count = Math.max(4, Math.round((options.count ?? 16) * 0.35));
    }

    const {
      count = 16,
      colors = ["#66ffc7", "#ffffff"],
      speed = 2.5,
      size = 0.06,
    } = options;

    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const velocity = speed * (0.35 + Math.random() * 0.75);
      const life = 0.38 + Math.random() * 0.52;

      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity,
        life,
        maxLife: life,
        color: pickRandom(colors),
        size: size * (0.55 + Math.random() * 0.9),
        shape: Math.random() > 0.75 ? "square" : "circle",
      });
    }

    if (state.particles.length > MAX_PARTICLES) {
      state.particles.splice(0, state.particles.length - MAX_PARTICLES);
    }
  }

  function gameBurst(gridX, gridY, kind) {
    const golden = kind === "golden";
    burstParticles(gridX + 0.5, gridY + 0.5, {
      count: golden ? 28 : 15,
      colors: golden
        ? ["#ffd071", "#fff4c8", "#ff9c66"]
        : ["#ff5a76", "#ffb18c", "#fff4ef"],
      speed: golden ? 3.6 : 2.4,
      size: golden ? 0.07 : 0.055,
    });
  }

  function updateVisuals(deltaSeconds) {
    if (deltaSeconds <= 0) return;

    for (const particle of state.particles) {
      particle.x += particle.vx * deltaSeconds;
      particle.y += particle.vy * deltaSeconds;
      particle.vx *= 0.975;
      particle.vy *= 0.975;
      particle.life -= deltaSeconds;
    }

    state.particles = state.particles.filter((particle) => particle.life > 0);

    for (const floater of state.floaters) {
      floater.life -= deltaSeconds;
    }

    state.floaters = state.floaters.filter((floater) => floater.life > 0);

    if (state.shake > 0) {
      state.shake = Math.max(0, state.shake - deltaSeconds * 11);
    }
  }

  /* ==========================================================================
     10. HUD, animation loop & startup
     ========================================================================== */

  function updateEffectChips() {
    const active = POWER_UP_ORDER.filter(
      (type) => state.effects[type] > state.gameTime,
    );
    const signature = active.join("|");

    // Rebuild only when the set of effects changes. Existing chips update
    // their countdown text without replaying the entrance animation each tick.
    if (signature !== effectChipSignature) {
      effectChipSignature = signature;
      dom.effectChips.replaceChildren();

      for (const type of active) {
        const info = POWER_UPS[type];
        const chip = document.createElement("span");
        chip.className = "effect-chip";
        chip.dataset.type = type;
        chip.dataset.effect = type;

        const dot = document.createElement("i");
        dot.setAttribute("aria-hidden", "true");

        const label = document.createElement("strong");
        label.textContent = info.short;

        const timer = document.createElement("em");
        timer.textContent = "";

        chip.append(dot, label, timer);
        dom.effectChips.append(chip);
      }
    }

    for (const type of active) {
      const chip = dom.effectChips.querySelector(`[data-effect="${type}"]`);
      const timer = chip?.querySelector("em");
      if (timer) {
        timer.textContent = `${(remainingEffectTime(type) / 1_000).toFixed(1)}s`;
      }
    }
  }

  function updateHud() {
    const mode = MODES[state.mode];

    dom.scoreValue.textContent = formatScore(state.score);
    dom.bestValue.textContent = formatScore(getBest());
    dom.levelValue.textContent = String(state.level).padStart(2, "0");

    dom.modeChip.dataset.mode = state.mode;
    dom.modeChipLabel.textContent = mode.name.toUpperCase();

    // Combo bar.
    const comboActive =
      state.status !== "menu" &&
      state.comboExpiresAt > state.gameTime;
    const comboRemaining = comboActive
      ? clamp((state.comboExpiresAt - state.gameTime) / COMBO_WINDOW_MS, 0, 1)
      : 0;

    dom.comboValue.textContent = `×${state.combo}`;
    dom.comboFill.style.transform = `scaleX(${comboRemaining.toFixed(3)})`;
    dom.comboPanel.classList.toggle("is-hot", comboActive && state.combo > 1);

    // Sprint clock (hidden in the other modes).
    dom.timeStat.hidden = state.mode !== "sprint";
    if (state.mode === "sprint") {
      const remainingMs =
        state.status === "menu"
          ? SPRINT_DURATION_MS
          : Math.max(0, SPRINT_DURATION_MS - state.gameTime);
      dom.timeValue.textContent = formatClock(remainingMs / 1_000);
      dom.timeValue.classList.toggle(
        "is-critical",
        state.status !== "menu" && remainingMs <= 10_000,
      );
    } else {
      dom.timeValue.classList.remove("is-critical");
    }

    updateEffectChips();
    setControlState();
  }

  function showToast({ icon = "✦", title, detail = "", tone = "default" }) {
    window.clearTimeout(toastHideTimer);
    dom.toast.replaceChildren();
    dom.toast.dataset.tone = tone;

    const iconElement = document.createElement("span");
    iconElement.className = "toast__icon";
    iconElement.textContent = icon;

    const copy = document.createElement("span");
    copy.className = "toast__copy";

    const titleElement = document.createElement("strong");
    titleElement.textContent = title;

    const detailElement = document.createElement("span");
    detailElement.textContent = detail;

    copy.append(titleElement, detailElement);
    dom.toast.append(iconElement, copy);
    dom.toast.classList.add("is-visible");

    toastHideTimer = window.setTimeout(() => {
      dom.toast.classList.remove("is-visible");
    }, 2_500);
  }

  function hideToast() {
    window.clearTimeout(toastHideTimer);
    dom.toast.classList.remove("is-visible");
  }

  /*
   * requestAnimationFrame asks the browser to run this function once per
   * screen refresh (usually 60 times per second). We use the elapsed time to
   * decide when the snake should actually move one grid cell. This keeps the
   * speed consistent on 60 Hz, 120 Hz and slower machines.
   */
  function gameLoop(now) {
    const deltaMs = Math.min(now - lastFrameTime, 50);
    lastFrameTime = now;

    if (state.status === "playing") {
      // Only live gameplay time advances, so pausing doesn't consume power-ups.
      state.gameTime += deltaMs;
      updateTimers();

      if (state.status === "playing") {
        state.stepAccumulator += deltaMs;
        let interval = getStepInterval();
        let safety = 0;

        while (
          state.status === "playing" &&
          state.stepAccumulator >= interval &&
          safety < 4
        ) {
          state.stepAccumulator -= interval;
          stepGame();
          interval = getStepInterval();
          safety += 1;
        }

        if (state.status !== "playing") state.stepAccumulator = 0;
      }
    }

    if (state.status === "playing" || state.status === "gameover") {
      updateVisuals(deltaMs / 1_000);
    }

    uiAccumulator += deltaMs;
    if (uiAccumulator >= 70) {
      updateHud();
      uiAccumulator = 0;
    }

    drawScene(now);
    window.requestAnimationFrame(gameLoop);
  }

  function bindResize() {
    resizeCanvas();

    if ("ResizeObserver" in window) {
      const observer = new ResizeObserver(resizeCanvas);
      observer.observe(dom.canvas.parentElement);
    } else {
      window.addEventListener("resize", resizeCanvas);
    }

    // The D-pad only changes visibility through CSS; resizing the canvas once
    // more after orientation changes keeps its pixel dimensions exact.
    window.addEventListener("orientationchange", () => {
      window.setTimeout(resizeCanvas, 80);
    });
  }

  function init() {
    if (!ctx) {
      console.error("Neon Serpent requires a browser with canvas support.");
      return;
    }

    syncSoundUI();
    makeMenuPreview({ focus: false });
    bindInput();
    bindResize();

    dom.scoreValue.addEventListener("animationend", () => {
      dom.scoreValue.classList.remove("is-popping");
    });

    // Initial HUD values.
    state.score = 0;
    state.level = 1;
    state.combo = 1;
    updateHud(true);
    updateRecordsUI();

    lastFrameTime = performance.now();
    window.requestAnimationFrame(gameLoop);

    // A small debug hook is available only with ?debug in the URL. It makes
    // automated testing possible without exposing internals in normal play.
    if (DEBUG_MODE) {
      window.__NEON_SERPENT__ = {
        state,
        MODES,
        POWER_UPS,
        startGame,
        restartGame,
        pauseGame,
        resumeGame,
        endGame,
        stepGame,
        updateTimers,
        queueDirection,
        spawnFruit,
        getStepInterval,
        selectMode,
        returnToMenu,
        updateHud,
        board,
      };
    }
  }

  init();
})();
