/* ============================================================================
   BASILISK REALM — 20-Level Campaign
   ----------------------------------------------------------------------------
   Plain JavaScript, no build step and no frameworks.

   1. Constants, levels & rules       — board size, orb values and 20 levels.
   2. Browser references              — every HTML element the game talks to.
   3. Saved data, lives & sound       — localStorage, the 5 daily lives and audio.
   4. Game state                      — the single object describing the run.
   5. Small helpers                   — grid maths, formatting, pips and BFS.
   6. Level layouts & campaign UI     — hazard placement, map, briefs, sidebar.
   7. Screens & game flow             — menu, brief, play, pause, clear, game over.
   8. Input                           — keyboard, swipe, D-pad and split.
   9. Game tick                       — orbs, hazards, white snake and collisions.
   10. Canvas drawing                 — grid state turned into neon pixels.
   11. HUD, main loop & startup       — requestAnimationFrame drives everything.

   Coordinate model: the board is 30 × 18 cells. Snakes store cell coordinates
   { x, y }; x grows to the right and y grows downward. Pixels are only used
   while drawing.
   ========================================================================== */

(() => {
  "use strict";

  /* ==========================================================================
     1. Constants, levels & rules
     ========================================================================== */

  const COLS = 30;
  const ROWS = 18;

  const MAX_LIVES = 5;
  // One lost life regenerates every hour, one at a time up to 5.
  const HOUR_MS = 60 * 60 * 1000;
  const NEGATIVE_FLOOR = -25;
  const NORMAL_LEVEL_MS = 90_000; // Regular levels: 1.5 minutes.

  const MAX_ORBS = 10;
  const INITIAL_ORBS = 5;
  const BALL_SPAWN_MS = 1_100;
  const BALL_LIFETIME_MS = 9_000;

  const FREEZE_MS = 7_000;
  const WHITE_CYCLE_MS = 10_000;
  const WHITE_CHASE_MS = 10_000;
  const WHITE_RETURN_STEP_MS = 72;

  const SPLIT_MIN_SCORE = 20;
  const SPLIT_MIN_LENGTH = 4;
  const SEGMENT_PENALTY = 1;

  const MAX_PARTICLES = 280;
  const STORAGE_KEY = "basilisk-realm:campaign:v1";
  const ACCOUNTS_KEY = "basilisk-realm:accounts:v1";
  const SESSION_KEY = "basilisk-realm:session:v1";
  const DEBUG_MODE = new URLSearchParams(window.location.search).has("debug");

  const CANVAS_FONT =
    '"SFMono-Regular", "Cascadia Code", "DejaVu Sans Mono", Consolas, monospace';

  const DIRECTIONS = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  };
  const DIRECTION_LIST = [
    DIRECTIONS.up,
    DIRECTIONS.right,
    DIRECTIONS.down,
    DIRECTIONS.left,
  ];

  // Flat point values for every orb colour. Positive orbs grow the snake by one
  // segment; negative orbs shrink it by one segment (never below one cell).
  const BALL_TYPES = {
    blue: {
      name: "Blue",
      value: 3,
      color: "#58b8ff",
      glow: "#b9e5ff",
      text: "#07141c",
    },
    green: {
      name: "Green",
      value: 2,
      color: "#58ef8d",
      glow: "#d5ffe0",
      text: "#07141c",
    },
    pink: {
      name: "Pink",
      value: 4,
      color: "#ff7bd2",
      glow: "#ffe0f5",
      text: "#240b1d",
    },
    red: {
      name: "Red",
      value: -5,
      color: "#ff5262",
      glow: "#ffc0b8",
      text: "#ffffff",
    },
    black: {
      name: "Black",
      value: -3,
      color: "#2a3142",
      glow: "#d6deee",
      text: "#ffffff",
    },
  };
  const POSITIVE_BALLS = ["blue", "green", "pink"];
  const PORTAL_COLORS = ["#b993ff", "#ffb05c", "#5fe4ff"];

  const PLAYER_PALETTE = {
    head: "#d2ffe9",
    mid: "#6fffc7",
    tail: "#14b7a2",
    glow: "#55ffc5",
  };

  const SPLIT_PALETTES = [
    { head: "#fff2b5", mid: "#ffc857", tail: "#d07c19", glow: "#ffc857" },
    { head: "#d9f7ff", mid: "#63d9ff", tail: "#1d83a8", glow: "#63d9ff" },
    { head: "#f1dcff", mid: "#c08cff", tail: "#6d40c4", glow: "#b58cff" },
    { head: "#ffd8dd", mid: "#ff7f93", tail: "#b63c5e", glow: "#ff7f93" },
  ];

  const WHITE_PALETTE = {
    head: "#ffffff",
    mid: "#ffffff",
    tail: "#c9d3e6",
    glow: "#ffffff",
  };

  const CORNERS = {
    "top-left": { x: 0, y: 0 },
    "top-right": { x: COLS - 1, y: 0 },
    "bottom-left": { x: 0, y: ROWS - 1 },
    "bottom-right": { x: COLS - 1, y: ROWS - 1 },
  };

  const CORNER_LABELS = {
    "top-left": "top-left",
    "top-right": "top-right",
    "bottom-left": "bottom-left",
    "bottom-right": "bottom-right",
  };

  // Purely visual arena biomes. They cycle across the 20 levels and never
  // change movement, hazards, scoring or timers.
  const THEME_ORDER = ["grassland", "pond", "underground", "desert", "treasure"];
  const THEMES = {
    grassland: {
      label: "Grassland",
      blurb: "Grass tufts, wildflowers, mushrooms and drifting petals.",
      short: "Grass, wildflowers & butterflies",
      accent: "#79c98a",
      color: "#55c26d",
    },
    pond: {
      label: "Lotus Pond",
      blurb: "Rippling water, lotus pads, blossoms and koi.",
      short: "Lotus pond, koi & ripples",
      accent: "#7fd4e8",
      color: "#4a93e6",
    },
    underground: {
      label: "Underground Soil",
      blurb: "Brown earth, curling roots, buried stones and pebbles.",
      short: "Brown soil, roots & pebbles",
      accent: "#c08b5c",
      color: "#b86a3f",
    },
    desert: {
      label: "Desert",
      blurb: "Warm sand, dunes, cacti and sun-baked rocks.",
      short: "Sand dunes, cacti & sun",
      accent: "#e4b15e",
      color: "#f2c84b",
    },
    treasure: {
      label: "Treasure Vault",
      blurb: "Gold coins, crowns, jewellery, rubies and royal relics.",
      short: "Gold, crowns, gems & rubies",
      accent: "#f0c35a",
      color: "#e45b52",
    },
  };

  /*
   * The 20-level campaign. Levels 4, 8, 12, 16 and 20 are SPECIAL levels:
   * they add the white hunter and are progressively harder than each other.
   * Every other level is a 90-second regular level, tuned progressively in
   * blocks and never harder than the special level that caps its block.
   */
  const LEVEL_BLUEPRINTS = [
    {
      id: 1,
      name: "First Bite",
      description: "Learn orb values, the ten-orb corruption rule and split at 8+ points.",
      target: 12,
      baseStep: 204,
      bombs: 0,
      ice: 0,
      portals: 0,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 2,
      name: "Minefield",
      description: "Bombs are scattered across the board. One wrong bite ends the run.",
      target: 16,
      baseStep: 194,
      bombs: 4,
      ice: 0,
      portals: 0,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 3,
      name: "Wormholes",
      description: "A linked pair of teleport holes twists your route across the arena.",
      target: 18,
      baseStep: 186,
      bombs: 0,
      ice: 0,
      portals: 1,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 4,
      name: "Ghost in the Grid",
      description: "The first white hunter emerges from the top-right grey hole. Keep moving.",
      target: 22,
      baseStep: 180,
      bombs: 3,
      ice: 0,
      portals: 0,
      divide: true,
      chaser: { step: 340, length: 6, ai: "greedy", mistake: 0.28 },
      corner: "top-right",
    },
    {
      id: 5,
      name: "Deep Freeze",
      description: "Frozen blocks lock any snake that enters them for seven long seconds.",
      target: 22,
      baseStep: 180,
      bombs: 0,
      ice: 4,
      portals: 0,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 6,
      name: "Cold Iron",
      description: "Bombs and frozen blocks together. Plan every turn.",
      target: 25,
      baseStep: 174,
      bombs: 5,
      ice: 3,
      portals: 0,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 7,
      name: "Frost Gates",
      description: "Bombs, frozen cells and a teleport pair crowd the board.",
      target: 28,
      baseStep: 168,
      bombs: 4,
      ice: 3,
      portals: 1,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 8,
      name: "Hunting Season",
      description: "A faster, relentless white hunter joins the full hazard mix. Watch the bottom-left hole.",
      target: 31,
      baseStep: 151,
      bombs: 5,
      ice: 3,
      portals: 1,
      divide: true,
      chaser: { step: 262, length: 7, ai: "greedy", mistake: 0 },
      corner: "bottom-left",
    },
    {
      id: 9,
      name: "Double Trouble",
      description: "Reach 20 points and split your snake while bombs and a portal pair crowd the board. Every division doubles the pace.",
      target: 30,
      baseStep: 158,
      bombs: 3,
      ice: 0,
      portals: 1,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 10,
      name: "Split Decision",
      description: "More bombs, a portal and division. Use your autonomous half carefully.",
      target: 32,
      baseStep: 155,
      bombs: 4,
      ice: 0,
      portals: 1,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 11,
      name: "Triple Threat",
      description: "Bombs, ice, a teleport pair and split snakes combine for the first time.",
      target: 34,
      baseStep: 152,
      bombs: 4,
      ice: 3,
      portals: 1,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 12,
      name: "Pale Pursuit",
      description: "The white snake now follows the shortest path. Every mechanic is active.",
      target: 39,
      baseStep: 142,
      bombs: 6,
      ice: 4,
      portals: 1,
      divide: true,
      chaser: { step: 218, length: 8, ai: "hunter", lead: 0 },
      corner: "top-left",
    },
    {
      id: 13,
      name: "Twin Portals",
      description: "Two teleport pairs with bombs, frozen cells and division.",
      target: 36,
      baseStep: 149,
      bombs: 4,
      ice: 3,
      portals: 2,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 14,
      name: "Bomb Circuit",
      description: "More bombs, frozen cells and two portals, with split speed on demand.",
      target: 38,
      baseStep: 146,
      bombs: 6,
      ice: 3,
      portals: 2,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 15,
      name: "Overdrive",
      description: "Six bombs, four ice blocks and two portal pairs under doubled pace.",
      target: 40,
      baseStep: 144,
      bombs: 6,
      ice: 4,
      portals: 2,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 16,
      name: "White Out",
      description: "A predictive white hunter stalks a dense bomb-and-ice arena.",
      target: 50,
      baseStep: 138,
      bombs: 8,
      ice: 5,
      portals: 2,
      divide: true,
      chaser: { step: 168, length: 10, ai: "hunter", lead: 2 },
      corner: "bottom-right",
    },
    {
      id: 17,
      name: "Pressure Point",
      description: "Every hazard returns for players who survived White Out.",
      target: 45,
      baseStep: 141,
      bombs: 6,
      ice: 4,
      portals: 2,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 18,
      name: "Kill Box",
      description: "More bombs, faster turns and a tighter target.",
      target: 47,
      baseStep: 140,
      bombs: 7,
      ice: 4,
      portals: 2,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 19,
      name: "Final Gauntlet",
      description: "The hardest regular level: three portal pairs and a tight clock.",
      target: 49,
      baseStep: 139,
      bombs: 8,
      ice: 5,
      portals: 3,
      divide: true,
      chaser: null,
      corner: null,
    },
    {
      id: 20,
      name: "The Last Serpent",
      description: "Extreme special: the fastest white hunter, every hazard and a 60-point target.",
      target: 60,
      baseStep: 126,
      bombs: 9,
      ice: 6,
      portals: 3,
      divide: true,
      chaser: { step: 96, length: 13, ai: "hunter", lead: 3 },
      corner: "top-right",
    },
  ];

  const LEVELS = LEVEL_BLUEPRINTS.map((raw) => {
    const special = raw.id % 4 === 0;
    const theme = THEME_ORDER[(raw.id - 1) % THEME_ORDER.length];
    return {
      ...raw,
      special,
      theme,
      themeInfo: THEMES[theme],
      timeLimit: special ? null : NORMAL_LEVEL_MS,
      // Split is available on every level. Early levels unlock it at a
      // level-appropriate score; from level 8 onward it is the full 20 pts.
      splitMinScore: Math.min(
        SPLIT_MIN_SCORE,
        Math.max(6, Math.floor((raw.target * 2) / 3)),
      ),
      cornerCell: raw.corner ? { ...CORNERS[raw.corner] } : null,
      chaser: raw.chaser
        ? { ...raw.chaser, returnStep: WHITE_RETURN_STEP_MS }
        : null,
      ballSpawnMs: BALL_SPAWN_MS,
      ballLifetimeMs: BALL_LIFETIME_MS,
    };
  });

  // The first level in which each rule or feature appears (used for NEW tags).
  const INTRO_LEVELS = {
    balls: 1,
    corruption: 1,
    floor: 1,
    normalTime: 1,
    bombs: 2,
    portals: 3,
    chaser: 4,
    specialTime: 4,
    ice: 5,
    divide: 1,
    splitCollision: 1,
  };

  const RULE_LIBRARY = {
    balls: {
      title: "Orb points",
      text: "Blue +3 · Green +2 · Pink +4 · Red -5 · Black -3",
    },
    corruption: {
      title: "At 10 orbs",
      text: "3 turn red, 2 turn black",
    },
    floor: {
      title: "Score floor",
      text: "-25 score ends the level",
    },
    normalTime: {
      title: "90s timer",
      text: "Reach target before 1:30",
    },
    specialTime: {
      title: "No timer",
      text: "Reach target & survive",
    },
    chaser: {
      title: "White snake",
      text: "Hunts 10s · any touch = game over",
    },
    divide: {
      title: "Split",
      text: "20+ pts & 4+ segments · Q or Split · pace & orbs ×2",
    },
    splitCollision: {
      title: "Split clash",
      text: "Head-on = game over · body cut = -1/section · tail eats all",
    },
  };

  /* ==========================================================================
     2. Browser references
     ========================================================================== */

  const byId = (id) => document.getElementById(id);

  const dom = {
    canvas: byId("gameCanvas"),
    canvasWrap: byId("canvasWrap"),
    gardenBackdropCanvas: byId("gardenBackdropCanvas"),
    scoreValue: byId("scoreValue"),
    targetValue: byId("targetValue"),
    levelValue: byId("levelValue"),
    timeStat: byId("timeStat"),
    timeLabel: byId("timeLabel"),
    timeValue: byId("timeValue"),
    livesValue: byId("livesValue"),
    splitButton: byId("splitButton"),
    pauseButton: byId("pauseButton"),
    restartButton: byId("restartButton"),
    soundToggle: byId("soundToggle"),
    accountButton: byId("accountButton"),
    accountBadge: byId("accountBadge"),
    accountLabel: byId("accountLabel"),
    ballCountChip: byId("ballCountChip"),
    effectChips: byId("effectChips"),
    modeChip: byId("modeChip"),
    modeChipLabel: byId("modeChipLabel"),
    toast: byId("toast"),

    startOverlay: byId("startOverlay"),
    accountOverlay: byId("accountOverlay"),
    briefOverlay: byId("briefOverlay"),
    pauseOverlay: byId("pauseOverlay"),
    gameOverOverlay: byId("gameOverOverlay"),
    levelClearOverlay: byId("levelClearOverlay"),

    accountCurrent: byId("accountCurrent"),
    accountAuthArea: byId("accountAuthArea"),
    accountLoginTab: byId("accountLoginTab"),
    accountSignupTab: byId("accountSignupTab"),
    loginForm: byId("loginForm"),
    signupForm: byId("signupForm"),
    loginIdentifier: byId("loginIdentifier"),
    loginPassword: byId("loginPassword"),
    signupUsername: byId("signupUsername"),
    signupEmail: byId("signupEmail"),
    signupPassword: byId("signupPassword"),
    signupConfirm: byId("signupConfirm"),
    loginSubmit: byId("loginSubmit"),
    signupSubmit: byId("signupSubmit"),
    accountError: byId("accountError"),
    accountCloseButton: byId("accountCloseButton"),
    accountSwitchButton: byId("accountSwitchButton"),
    accountLogoutButton: byId("accountLogoutButton"),

    startButton: byId("startButton"),
    menuAccountButton: byId("menuAccountButton"),
    levelMap: byId("levelMap"),
    levelPreviewTitle: byId("levelPreviewTitle"),
    levelPreviewMeta: byId("levelPreviewMeta"),
    levelPreviewFeatures: byId("levelPreviewFeatures"),
    menuLivesBanner: byId("menuLivesBanner"),
    menuLivesPips: byId("menuLivesPips"),
    menuLivesText: byId("menuLivesText"),
    menuLivesTimer: byId("menuLivesTimer"),

    briefEyebrowDot: byId("briefEyebrowDot"),
    briefEyebrow: byId("briefEyebrow"),
    briefTitle: byId("briefTitle"),
    briefSummary: byId("briefSummary"),
    briefStats: byId("briefStats"),
    briefFeatures: byId("briefFeatures"),
    briefRules: byId("briefRules"),
    briefFootnote: byId("briefFootnote"),
    beginLevelButton: byId("beginLevelButton"),
    briefBackButton: byId("briefBackButton"),

    pauseLivesNote: byId("pauseLivesNote"),
    resumeButton: byId("resumeButton"),
    pauseRestartButton: byId("pauseRestartButton"),
    quitButton: byId("quitButton"),

    gameOverReason: byId("gameOverReason"),
    gameOverTitle: byId("gameOverTitle"),
    finalScore: byId("finalScore"),
    finalBalls: byId("finalBalls"),
    finalTime: byId("finalTime"),
    finalDivisions: byId("finalDivisions"),
    finalLives: byId("finalLives"),
    newRecordBadge: byId("newRecordBadge"),
    gameOverLockNote: byId("gameOverLockNote"),
    retryButton: byId("retryButton"),
    gameOverMapButton: byId("gameOverMapButton"),

    clearEyebrow: byId("clearEyebrow"),
    clearTitle: byId("clearTitle"),
    clearScore: byId("clearScore"),
    clearBalls: byId("clearBalls"),
    clearTime: byId("clearTime"),
    clearDivisions: byId("clearDivisions"),
    clearLives: byId("clearLives"),
    clearBestBadge: byId("clearBestBadge"),
    clearNote: byId("clearNote"),
    nextLevelButton: byId("nextLevelButton"),
    clearMapButton: byId("clearMapButton"),

    sideIndex: byId("sideIndex"),
    sideName: byId("sideName"),
    sideDescription: byId("sideDescription"),
    sideTarget: byId("sideTarget"),
    sideBest: byId("sideBest"),
    sideFeatures: byId("sideFeatures"),
    sideProgressFill: byId("sideProgressFill"),
    sideProgressText: byId("sideProgressText"),
    sideLives: byId("sideLives"),
    sideLivesText: byId("sideLivesText"),
    sideLivesNote: byId("sideLivesNote"),

    liveStatus: byId("liveStatus"),
    audioHints: [...document.querySelectorAll("[data-audio-hint]")],
    dpadButtons: [...document.querySelectorAll(".dpad__button")],
  };

  const ctx = dom.canvas.getContext("2d");
  const gardenCtx = dom.gardenBackdropCanvas
    ? dom.gardenBackdropCanvas.getContext("2d")
    : null;

  const board = {
    width: 1200,
    height: 720,
    cellW: 40,
    cellH: 40,
    unit: 40,
    dpr: 1,
  };

  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let prefersReducedMotion = motionQuery.matches;

  if (typeof motionQuery.addEventListener === "function") {
    motionQuery.addEventListener("change", (event) => {
      prefersReducedMotion = event.matches;
    });
  }

  /* ==========================================================================
     3. Saved data, lives & procedural sound
     ========================================================================== */

  function todayKey(timestamp = Date.now()) {
    const d = new Date(timestamp);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function createDefaultSave() {
    return {
      unlocked: 1,
      cleared: [],
      bestScores: {},
      selectedLevel: 1,
      muted: false,
      lives: MAX_LIVES,
      nextLifeAt: 0,
      lifeDay: todayKey(),
    };
  }

  function sanitizeSave(parsed) {
    const unlocked = Math.min(
      20,
      Math.max(1, Math.floor(Number(parsed?.unlocked) || 1)),
    );
    const cleared = Array.isArray(parsed?.cleared)
      ? [
          ...new Set(
            parsed.cleared
              .map(Number)
              .filter((n) => Number.isInteger(n) && n >= 1 && n <= 20),
          ),
        ].sort((a, b) => a - b)
      : [];
    const bestScores = {};
    if (parsed?.bestScores && typeof parsed.bestScores === "object") {
      for (let id = 1; id <= 20; id += 1) {
        const value = Number(parsed.bestScores[id]);
        if (Number.isFinite(value) && value > 0) {
          bestScores[id] = Math.floor(value);
        }
      }
    }

    const livesRaw = Number(parsed?.lives);
    const lives = Number.isFinite(livesRaw)
      ? Math.min(MAX_LIVES, Math.max(0, Math.floor(livesRaw)))
      : MAX_LIVES;
    const lifeDay =
      typeof parsed?.lifeDay === "string" ? parsed.lifeDay : todayKey();
    const selectedRaw = Number(parsed?.selectedLevel) || 1;
    const selectedLevel = Math.min(
      unlocked,
      Math.max(1, Math.floor(selectedRaw)),
    );

    // Migrate older saves that stored a 5-hour lock timestamp into the new
    // hourly "next life" timestamp.
    const rawNextLifeAt = Number(parsed?.nextLifeAt);
    let nextLifeAt =
      Number.isFinite(rawNextLifeAt) && rawNextLifeAt > 0 ? rawNextLifeAt : 0;
    if (!nextLifeAt) {
      const legacyLockUntil = Number(parsed?.lockUntil) || 0;
      if (legacyLockUntil > 0) {
        nextLifeAt = Math.max(0, legacyLockUntil - (MAX_LIVES - 1) * HOUR_MS);
      }
    }
    if (lives >= MAX_LIVES) nextLifeAt = 0;

    return {
      unlocked,
      cleared,
      bestScores,
      selectedLevel,
      muted: parsed?.muted === true,
      lives,
      nextLifeAt,
      lifeDay,
    };
  }

  function loadSaveFromKey(key) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return createDefaultSave();
      return sanitizeSave(JSON.parse(raw));
    } catch {
      return createDefaultSave();
    }
  }

  function activeSaveStorageKey() {
    return currentUser
      ? `basilisk-realm:user:${currentUser.id}:save:v1`
      : STORAGE_KEY;
  }

  function loadSave() {
    return loadSaveFromKey(activeSaveStorageKey());
  }

  function persistSave() {
    try {
      window.localStorage.setItem(
        activeSaveStorageKey(),
        JSON.stringify({
          unlocked: save.unlocked,
          cleared: save.cleared,
          bestScores: save.bestScores,
          selectedLevel: save.selectedLevel,
          muted: save.muted,
          lives: save.lives,
          nextLifeAt: save.nextLifeAt,
          lifeDay: save.lifeDay,
        }),
      );
    } catch {
      // The game still works if storage is unavailable; progress resets.
    }
  }

  /* --- Local player accounts ------------------------------------------- */

  let accountStore = { users: [] };
  let currentUser = null;

  function loadAccounts() {
    try {
      const raw = window.localStorage.getItem(ACCOUNTS_KEY);
      if (!raw) return { users: [] };
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed?.users)) return { users: [] };
      const users = parsed.users
        .filter(
          (user) =>
            user &&
            typeof user.id === "string" &&
            typeof user.username === "string" &&
            typeof user.salt === "string" &&
            typeof user.passwordHash === "string",
        )
        .map((user) => {
          const username = String(user.username).trim();
          const email = String(user.email || user.emailLower || "").trim();
          return {
            id: user.id,
            username,
            usernameLower: username.toLowerCase(),
            email,
            emailLower: email.toLowerCase(),
            salt: String(user.salt),
            passwordHash: String(user.passwordHash),
            createdAt: Number(user.createdAt) || Date.now(),
          };
        });
      return { users };
    } catch {
      return { users: [] };
    }
  }

  function persistAccounts() {
    try {
      window.localStorage.setItem(
        ACCOUNTS_KEY,
        JSON.stringify({ users: accountStore.users }),
      );
    } catch {
      // Storage unavailable; accounts simply won't persist across reloads.
    }
  }

  function publicUser(user) {
    return user
      ? { id: user.id, username: user.username, email: user.email }
      : null;
  }

  function restoreSessionUser() {
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const found = accountStore.users.find((user) => user.id === parsed?.userId);
      return found ? publicUser(found) : null;
    } catch {
      return null;
    }
  }

  function writeSession() {
    try {
      if (currentUser) {
        window.localStorage.setItem(
          SESSION_KEY,
          JSON.stringify({ userId: currentUser.id }),
        );
      } else {
        window.localStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // Ignore unavailable storage.
    }
  }

  function randomHex(byteCount = 16) {
    const bytes = new Uint8Array(byteCount);
    if (window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function fallbackPasswordHash(text) {
    let h1 = 0xdeadbeef ^ text.length;
    let h2 = 0x41c6ce57 ^ text.length;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 =
      Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
      Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 =
      Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
      Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (
      (h2 >>> 0).toString(16).padStart(8, "0") +
      (h1 >>> 0).toString(16).padStart(8, "0")
    );
  }

  async function hashPassword(password, salt) {
    const text = `${salt}:${password}`;
    let usedSubtle = false;
    try {
      if (window.crypto?.subtle && typeof TextEncoder !== "undefined") {
        const data = new TextEncoder().encode(text);
        const digest = await window.crypto.subtle.digest("SHA-256", data);
        usedSubtle = true;
        return Array.from(new Uint8Array(digest), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
      }
    } catch {
      // Fall through to a deterministic local fallback (e.g. file:// context).
    }
    let result = fallbackPasswordHash(text);
    if (!usedSubtle) {
      for (let i = 0; i < 400; i += 1) {
        result = fallbackPasswordHash(`${result}:${text}`);
      }
    }
    return result;
  }

  function validatePlayerName(name) {
    return /^[A-Za-z0-9_]{3,16}$/.test(name)
      ? null
      : "Player name must be 3–16 letters, numbers or underscores.";
  }

  function validatePlayerEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      ? null
      : "Enter a valid email address.";
  }

  async function createPlayerAccount({ username, email, password }) {
    const cleanName = String(username || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();

    const nameError = validatePlayerName(cleanName);
    if (nameError) return { ok: false, error: nameError };
    const emailError = validatePlayerEmail(cleanEmail);
    if (emailError) return { ok: false, error: emailError };
    if (String(password || "").length < 6) {
      return { ok: false, error: "Password must be at least 6 characters." };
    }

    accountStore = loadAccounts();
    if (accountStore.users.some((user) => user.usernameLower === cleanName.toLowerCase())) {
      return { ok: false, error: "That player name is already taken." };
    }
    if (accountStore.users.some((user) => user.emailLower === cleanEmail)) {
      return { ok: false, error: "An account with that email already exists." };
    }

    const salt = randomHex(16);
    const passwordHash = await hashPassword(password, salt);
    const user = {
      id: `u_${Date.now().toString(36)}_${randomHex(4)}`,
      username: cleanName,
      usernameLower: cleanName.toLowerCase(),
      email: cleanEmail,
      emailLower: cleanEmail,
      salt,
      passwordHash,
      createdAt: Date.now(),
    };
    accountStore.users.push(user);
    persistAccounts();

    currentUser = publicUser(user);
    writeSession();
    // A brand-new player gets a brand-new personal save, separate from Guest.
    save = createDefaultSave();
    persistSave();
    return { ok: true, user: currentUser };
  }

  async function authenticatePlayer({ identifier, password }) {
    const cleanId = String(identifier || "").trim().toLowerCase();
    if (!cleanId) return { ok: false, error: "Enter your player name or email." };
    if (!password) return { ok: false, error: "Enter your password." };

    accountStore = loadAccounts();
    const user = accountStore.users.find(
      (item) => item.usernameLower === cleanId || item.emailLower === cleanId,
    );
    if (!user) {
      return { ok: false, error: "No player found with that name or email." };
    }

    const candidateHash = await hashPassword(String(password), user.salt);
    if (candidateHash !== user.passwordHash) {
      return { ok: false, error: "Incorrect password. Try again." };
    }

    currentUser = publicUser(user);
    writeSession();
    save = loadSave();
    return { ok: true, user: currentUser };
  }

  function signOutPlayer() {
    currentUser = null;
    writeSession();
    save = loadSaveFromKey(STORAGE_KEY);
  }

  // Restore the last signed-in player before loading their save file.
  accountStore = loadAccounts();
  currentUser = restoreSessionUser();
  let save = loadSave();

  /*
   * Lives model:
   *   - 5 lives per local day.
   *   - Failure, Restart and Quit each spend 1 life.
   *   - Whenever a life is missing, one life regenerates every hour, one at a
   *     time, up to 5. The timer keeps ticking down on a hourly schedule even
   *     after the player uses a freshly regenerated life.
   *   - At 0 lives play is paused only until the next hourly life arrives; as
   *     soon as 1 life is back the player can start a level again.
   */
  function syncLives(now = Date.now()) {
    let changed = false;
    const day = todayKey(now);

    if (save.lifeDay !== day) {
      save.lifeDay = day;
      save.lives = MAX_LIVES;
      save.nextLifeAt = 0;
      changed = true;
    }

    if (save.lives >= MAX_LIVES) {
      if (save.nextLifeAt !== 0) {
        save.nextLifeAt = 0;
        changed = true;
      }
    } else if (!save.nextLifeAt || save.nextLifeAt <= 0) {
      save.nextLifeAt = now + HOUR_MS;
      changed = true;
    } else {
      let guard = 0;
      while (
        save.lives < MAX_LIVES &&
        now >= save.nextLifeAt &&
        guard < MAX_LIVES + 2
      ) {
        save.lives += 1;
        save.nextLifeAt =
          save.lives >= MAX_LIVES ? 0 : save.nextLifeAt + HOUR_MS;
        changed = true;
        guard += 1;
      }
    }

    if (changed) persistSave();
    return changed;
  }

  function getNextLifeRemainingMs(now = Date.now()) {
    if (save.lives >= MAX_LIVES) return 0;
    const nextAt = save.nextLifeAt > 0 ? save.nextLifeAt : now + HOUR_MS;
    return Math.max(0, nextAt - now);
  }

  function spendLife() {
    syncLives();
    if (save.lives <= 0) return false;

    const wasFull = save.lives >= MAX_LIVES;
    save.lives -= 1;
    // Start the hourly regeneration clock on the first missing life, or keep
    // the already-running hourly schedule when more lives are spent.
    if (wasFull || !save.nextLifeAt || save.nextLifeAt <= 0) {
      save.nextLifeAt = Date.now() + HOUR_MS;
    }
    persistSave();
    return true;
  }

  /*
   * Synthesised sound effects — no audio files to download.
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
          this.context.onstatechange = () => {
            if (this.context?.state === "running" && !this.muted) {
              Music.ensureStarted();
            }
            syncSoundUI();
          };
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
        case "pink":
          this.tone({ frequency: 660, duration: 0.1, type: "sine", volume: 0.025 });
          this.tone({ frequency: 880, duration: 0.1, type: "sine", volume: 0.022, delay: 0.075 });
          this.tone({ frequency: 1320, duration: 0.18, type: "triangle", volume: 0.02, delay: 0.15 });
          break;
        case "bad":
          this.tone({ frequency: 300, endFrequency: 120, duration: 0.2, type: "sawtooth", volume: 0.03 });
          this.tone({ frequency: 180, endFrequency: 80, duration: 0.22, type: "square", volume: 0.015, delay: 0.06 });
          break;
        case "split":
          this.tone({ frequency: 420, endFrequency: 840, duration: 0.13, type: "triangle", volume: 0.028 });
          this.tone({ frequency: 840, endFrequency: 1260, duration: 0.16, type: "sine", volume: 0.022, delay: 0.09 });
          break;
        case "cut":
          this.tone({ frequency: 420, endFrequency: 150, duration: 0.14, type: "square", volume: 0.024 });
          this.tone({ frequency: 210, endFrequency: 110, duration: 0.16, type: "sawtooth", volume: 0.016, delay: 0.03 });
          break;
        case "freeze":
          this.tone({ frequency: 1040, endFrequency: 420, duration: 0.35, type: "sine", volume: 0.03 });
          this.tone({ frequency: 1560, endFrequency: 620, duration: 0.3, type: "triangle", volume: 0.014, delay: 0.07 });
          break;
        case "white":
          this.tone({ frequency: 740, endFrequency: 520, duration: 0.17, type: "sawtooth", volume: 0.025 });
          this.tone({ frequency: 740, endFrequency: 520, duration: 0.17, type: "sawtooth", volume: 0.025, delay: 0.2 });
          break;
        case "portal":
          this.tone({ frequency: 340, endFrequency: 980, duration: 0.16, type: "sine", volume: 0.024 });
          break;
        case "return":
          this.tone({ frequency: 620, endFrequency: 240, duration: 0.2, type: "sine", volume: 0.022 });
          break;
        case "level":
          this.tone({ frequency: 440, duration: 0.1, type: "triangle", volume: 0.025 });
          this.tone({ frequency: 660, duration: 0.13, type: "triangle", volume: 0.022, delay: 0.085 });
          this.tone({ frequency: 880, duration: 0.2, type: "sine", volume: 0.024, delay: 0.18 });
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
        case "bomb":
          this.tone({ frequency: 120, endFrequency: 34, duration: 0.65, type: "sawtooth", volume: 0.055 });
          this.tone({ frequency: 64, endFrequency: 28, duration: 0.7, type: "square", volume: 0.03, delay: 0.02 });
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
     3b. Procedural soundtrack — soft home tune + one relaxing tune per realm
     ========================================================================== */

  const MUSIC_MASTER_VOLUME = 0.3;

  function midiToFrequency(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function noteToMidi(token) {
    const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(token);
    if (!match) throw new Error(`Bad music note: ${token}`);
    const semitones = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[
      match[1].toUpperCase()
    ];
    const accidental = match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0;
    return 12 * (Number(match[3]) + 1) + semitones + accidental;
  }

  function parseMusicSeq(text) {
    return text
      .trim()
      .split(/\s+/)
      .map((token) => (token === "." ? null : noteToMidi(token)));
  }

  function bassSteps(root, second) {
    const steps = new Array(16).fill(null);
    steps[0] = noteToMidi(root);
    steps[8] = noteToMidi(second || root);
    return steps;
  }

  function makeMusicBar(chordText, melodyText, bass) {
    return {
      chord: chordText.trim().split(/\s+/).map(noteToMidi),
      melody: parseMusicSeq(melodyText),
      bass,
    };
  }

  /*
   * Each tune loops over four (or eight, for home) bars. A bar holds a pad
   * chord, a 16-step melody and two soft bass pulses. Every theme gets its own
   * tempo, key, instrument voices, echo and chord progression so stages feel
   * distinct while staying gentle in the background.
   */
  const MUSIC_TRACKS = {
    home: {
      bpm: 102,
      swing: 0.1,
      volume: 1,
      echo: 0.27,
      wet: 0.14,
      echoCutoff: 1900,
      pad: { wave: "triangle", level: 0.05, attack: 0.4, release: 0.9, cutoff: 1050 },
      lead: { voice: "marimba", level: 0.155, duration: 0.5, attack: 0.01, cutoff: 4300, pan: 0.04 },
      bass: { wave: "triangle", level: 0.105, cutoff: 260 },
      arp: { voice: "bell", steps: [3, 7, 11, 15], pattern: [1, 2, 0, 3], octave: 12, level: 0.032, duration: 0.85 },
      bars: [
        makeMusicBar("C4 E4 G4 C5", "E5 . G5 . C6 . B5 . G5 . E5 . G5 . . .", bassSteps("C2", "G2")),
        makeMusicBar("A3 C4 E4 A4", "C5 . E5 . A5 . G5 . E5 . C5 . D5 . E5 .", bassSteps("A1", "E2")),
        makeMusicBar("F3 A3 C4 F4", "F5 . A5 . C6 . B5 . A5 . F5 . G5 . A5 .", bassSteps("F1", "C2")),
        makeMusicBar("G3 B3 D4 G4", "G5 . B5 . D6 . C6 . B5 . G5 . F5 . D5 .", bassSteps("G1", "D2")),
        makeMusicBar("C4 E4 G4 C5", "E5 . G5 . C6 . E6 . D6 . C6 . G5 . E5 .", bassSteps("C2", "G2")),
        makeMusicBar("E3 G3 B3 E4", "E5 . G5 . B5 . A5 . G5 . E5 . D5 . B4 .", bassSteps("E2", "B2")),
        makeMusicBar("F3 A3 C4 F4", "A5 . C6 . A5 . G5 . F5 . A5 . G5 . F5 .", bassSteps("F1", "C2")),
        makeMusicBar("G3 B3 D4 G4", "G5 . B5 . D6 . B5 . A5 . G5 . F5 . D5 .", bassSteps("G1", "D2")),
      ],
    },
    grassland: {
      bpm: 82,
      swing: 0.04,
      volume: 0.96,
      echo: 0.31,
      wet: 0.16,
      echoCutoff: 1700,
      pad: { wave: "triangle", level: 0.048, attack: 0.55, release: 1.0, cutoff: 900 },
      lead: { voice: "kalimba", level: 0.135, duration: 0.85, attack: 0.008, cutoff: 4800, pan: -0.04 },
      bass: { wave: "sine", level: 0.105, cutoff: 240 },
      arp: { voice: "bell", steps: [5, 13], pattern: [1, 3], octave: 12, level: 0.03, duration: 1.0 },
      bars: [
        makeMusicBar("G3 B3 D4 G4", "D5 . G5 . . . B5 . A5 . G5 . . . D5 .", bassSteps("G2", "D3")),
        makeMusicBar("E3 G3 B3 E4", "E5 . G5 . . . B5 . A5 . G5 . E5 . D5 .", bassSteps("E2", "B2")),
        makeMusicBar("C3 E3 G3 C4", "E5 . G5 . C6 . B5 . G5 . E5 . G5 . E5 .", bassSteps("C2", "G2")),
        makeMusicBar("D3 F#3 A3 D4", "D5 . F#5 . A5 . G5 . F#5 . D5 . E5 . D5 .", bassSteps("D2", "A2")),
      ],
    },
    pond: {
      bpm: 72,
      swing: 0,
      volume: 0.95,
      echo: 0.42,
      wet: 0.23,
      echoCutoff: 1500,
      pad: { wave: "sine", level: 0.052, attack: 0.7, release: 1.3, cutoff: 820 },
      lead: { voice: "flute", level: 0.11, duration: 1.55, attack: 0.22, cutoff: 2600, pan: 0.05 },
      bass: { wave: "sine", level: 0.105, cutoff: 220 },
      arp: { voice: "bell", steps: [6, 14], pattern: [2, 1], octave: 12, level: 0.032, duration: 1.3 },
      bars: [
        makeMusicBar("D3 F#3 A3 C#4", "F#5 . . . A5 . . . D6 . . . C#6 . A5 .", bassSteps("D2", "A2")),
        makeMusicBar("B2 D3 F#3 A3", "D5 . . . F#5 . . . B5 . . . A5 . F#5 .", bassSteps("B1", "F#2")),
        makeMusicBar("G2 B2 D3 F#3", "B4 . . . D5 . . . G5 . . . F#5 . D5 .", bassSteps("G1", "D2")),
        makeMusicBar("A2 C#3 E3 G3", "E5 . . . A5 . . . C#6 . . . B5 . A5 .", bassSteps("A1", "E2")),
      ],
    },
    underground: {
      bpm: 66,
      swing: 0,
      volume: 0.92,
      echo: 0.34,
      wet: 0.17,
      echoCutoff: 1300,
      pad: { wave: "triangle", level: 0.05, attack: 0.7, release: 1.2, cutoff: 720 },
      lead: { voice: "rhodes", level: 0.105, duration: 1.2, attack: 0.025, cutoff: 1800, pan: 0 },
      bass: { wave: "triangle", level: 0.11, cutoff: 210 },
      arp: { voice: "bell", steps: [4, 12], pattern: [1, 2], octave: 12, level: 0.026, duration: 1.2 },
      bars: [
        makeMusicBar("A3 C4 E4 G4", "E4 . A4 . . . C5 . B4 . A4 . . . E4 .", bassSteps("A1", "E2")),
        makeMusicBar("F3 A3 C4 E4", "F4 . A4 . . . C5 . B4 . A4 . F4 . E4 .", bassSteps("F1", "C2")),
        makeMusicBar("C3 E3 G3 B3", "E4 . G4 . . . B4 . A4 . G4 . E4 . D4 .", bassSteps("C2", "G2")),
        makeMusicBar("G3 B3 D4 E4", "D4 . G4 . . . B4 . A4 . G4 . D4 . B3 .", bassSteps("G1", "D2")),
      ],
    },
    desert: {
      bpm: 78,
      swing: 0.03,
      volume: 0.95,
      echo: 0.38,
      wet: 0.2,
      echoCutoff: 1650,
      pad: { wave: "sine", level: 0.052, attack: 0.6, release: 1.2, cutoff: 900 },
      lead: { voice: "flute", level: 0.105, duration: 1.4, attack: 0.18, cutoff: 2500, pan: -0.04 },
      bass: { wave: "sine", level: 0.105, cutoff: 230 },
      arp: { voice: "bell", steps: [6, 14], pattern: [1, 3], octave: 12, level: 0.03, duration: 1.15 },
      bars: [
        makeMusicBar("E3 G3 B3 E4", "B4 . E5 . . . G5 . F#5 . E5 . . . B4 .", bassSteps("E2", "B2")),
        makeMusicBar("C3 E3 G3 B3", "G4 . C5 . . . E5 . D5 . C5 . . . G4 .", bassSteps("C2", "G2")),
        makeMusicBar("G3 B3 D4 G4", "D5 . G5 . . . B5 . A5 . G5 . D5 . B4 .", bassSteps("G2", "D3")),
        makeMusicBar("D3 F#3 A3 D4", "A4 . D5 . . . F#5 . E5 . D5 . A4 . F#4 .", bassSteps("D2", "A2")),
      ],
    },
    treasure: {
      bpm: 74,
      swing: 0,
      volume: 0.96,
      echo: 0.36,
      wet: 0.2,
      echoCutoff: 1900,
      pad: { wave: "triangle", level: 0.048, attack: 0.6, release: 1.2, cutoff: 1000 },
      lead: { voice: "bell", level: 0.085, duration: 1.65, attack: 0.008, cutoff: 5600, pan: 0.05 },
      bass: { wave: "triangle", level: 0.105, cutoff: 230 },
      arp: { voice: "bell", steps: [2, 6, 10, 14], pattern: [1, 2, 0, 3], octave: 12, level: 0.026, duration: 1.1 },
      bars: [
        makeMusicBar("F3 A3 C4 E4", "A5 . C6 . . . E6 . D6 . C6 . . . A5 .", bassSteps("F2", "C3")),
        makeMusicBar("D3 F3 A3 C4", "F5 . A5 . . . C6 . Bb5 . A5 . . . F5 .", bassSteps("D2", "A2")),
        makeMusicBar("Bb2 D3 F3 A3", "D5 . F5 . . . A5 . G5 . F5 . . . D5 .", bassSteps("Bb1", "F2")),
        makeMusicBar("C3 E3 G3 C4", "E5 . G5 . . . C6 . Bb5 . G5 . . . E5 .", bassSteps("C2", "G2")),
      ],
    },
  };

  const Music = {
    ctx: null,
    input: null,
    master: null,
    delay: null,
    feedback: null,
    delayFilter: null,
    wet: null,
    running: false,
    timer: null,
    sceneTrack: "home",
    sceneScale: 1,
    currentTrackId: null,
    currentTrack: null,
    stepIndex: 0,
    nextStepTime: 0,
    pageHidden: false,

    initGraph() {
      const ac = Sound.context;
      if (!ac) return false;
      if (this.ctx === ac && this.master) return true;

      this.ctx = ac;
      this.input = ac.createGain();
      this.master = ac.createGain();
      this.master.gain.value = 0.0001;

      this.delay = ac.createDelay(1.5);
      this.delay.delayTime.value = 0.32;
      this.feedback = ac.createGain();
      this.feedback.gain.value = 0.26;
      this.delayFilter = ac.createBiquadFilter();
      this.delayFilter.type = "lowpass";
      this.delayFilter.frequency.value = 1700;
      this.wet = ac.createGain();
      this.wet.gain.value = 0.16;

      this.input.connect(this.master);
      this.input.connect(this.delay);
      this.delay.connect(this.feedback);
      this.feedback.connect(this.delayFilter);
      this.delayFilter.connect(this.delay);
      this.delay.connect(this.wet);
      this.wet.connect(this.master);
      this.master.connect(ac.destination);
      return true;
    },

    connectPanned(source, destination, pan = 0) {
      if (typeof this.ctx.createStereoPanner === "function") {
        const panner = this.ctx.createStereoPanner();
        panner.pan.value = clamp(pan, -1, 1);
        source.connect(panner);
        panner.connect(destination);
      } else {
        source.connect(destination);
      }
    },

    targetGain() {
      if (this.pageHidden) return 0.0001;
      const trackVolume = this.currentTrack?.volume ?? 1;
      return Math.max(
        0.0001,
        MUSIC_MASTER_VOLUME * this.sceneScale * trackVolume,
      );
    },

    applyVolume(immediate = false) {
      if (!this.running || !this.master || !this.ctx) return;
      const now = this.ctx.currentTime;
      const gain = this.master.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(Math.max(0.0001, gain.value), now);
      if (immediate) {
        gain.setValueAtTime(this.targetGain(), now);
      } else {
        gain.setTargetAtTime(this.targetGain(), now, 0.28);
      }
    },

    setScene(trackId, scale = 1) {
      const safeTrack = MUSIC_TRACKS[trackId] ? trackId : "home";
      const safeScale = clamp(Number(scale) || 1, 0.1, 1.15);
      const changed = safeTrack !== this.sceneTrack;
      this.sceneTrack = safeTrack;
      this.sceneScale = safeScale;
      if (!this.running) return;
      if (changed || safeTrack !== this.currentTrackId) {
        this.switchTrack(safeTrack);
      } else {
        this.applyVolume();
      }
    },

    ensureStarted() {
      if (Sound.muted) return;
      if (!Sound.ensureContext()) return;
      const ac = Sound.context;
      if (!ac) return;
      if (!this.initGraph()) return;
      if (ac.state === "suspended") ac.resume().catch(() => {});
      this.running = true;
      if (!this.timer) {
        this.timer = window.setInterval(() => this.scheduler(), 70);
      }
      if (this.currentTrackId !== this.sceneTrack) {
        this.switchTrack(this.sceneTrack);
      } else {
        this.applyVolume();
      }
      this.scheduler();
    },

    suspend() {
      this.running = false;
      if (this.timer) {
        window.clearInterval(this.timer);
        this.timer = null;
      }
      if (this.ctx && this.master) {
        const now = this.ctx.currentTime;
        const gain = this.master.gain;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(Math.max(0.0001, gain.value), now);
        gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      }
      this.currentTrackId = null;
      this.currentTrack = null;
    },

    setPageHidden(hidden) {
      this.pageHidden = Boolean(hidden);
      this.applyVolume();
    },

    switchTrack(trackId) {
      if (!this.running || !this.ctx || !this.input) {
        this.sceneTrack = MUSIC_TRACKS[trackId] ? trackId : "home";
        return;
      }
      const safeTrack = MUSIC_TRACKS[trackId] ? trackId : "home";
      const track = MUSIC_TRACKS[safeTrack];
      const ac = this.ctx;
      const now = ac.currentTime;

      this.currentTrackId = safeTrack;
      this.currentTrack = track;
      this.stepIndex = 0;
      this.nextStepTime = now + 0.26;

      this.delay.delayTime.setTargetAtTime(track.echo ?? 0.32, now, 0.06);
      this.wet.gain.setTargetAtTime(track.wet ?? 0.16, now, 0.06);
      this.delayFilter.frequency.setTargetAtTime(track.echoCutoff ?? 1700, now, 0.06);

      const gain = this.master.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(Math.max(0.0001, gain.value), now);
      gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      gain.setValueAtTime(0.0001, now + 0.24);
      gain.exponentialRampToValueAtTime(Math.max(0.0002, this.targetGain()), now + 0.85);
    },

    scheduler() {
      if (!this.running || !this.ctx || !this.currentTrack) return;
      const ac = this.ctx;
      if (ac.state !== "running") {
        if (ac.state === "suspended") ac.resume().catch(() => {});
        return;
      }

      const now = ac.currentTime;
      if (this.nextStepTime < now - 0.12) this.nextStepTime = now + 0.05;
      const track = this.currentTrack;
      const baseStep = 60 / track.bpm / 4;
      let guard = 0;

      while (this.nextStepTime < now + 0.34 && guard < 24) {
        const inBar = this.stepIndex % 16;
        const when =
          this.nextStepTime +
          (inBar % 2 === 1 ? baseStep * (track.swing || 0) : 0);
        this.scheduleStep(this.stepIndex, when, track, baseStep);
        this.nextStepTime += baseStep;
        this.stepIndex += 1;
        guard += 1;
      }
    },

    scheduleStep(step, time, track, baseStep) {
      const bar = track.bars[Math.floor(step / 16) % track.bars.length];
      const inBar = step % 16;
      const barDuration = baseStep * 16;

      if (inBar === 0 && bar.chord?.length) {
        this.playPad(time, bar.chord, barDuration, track);
      }
      if (bar.melody?.[inBar] != null) {
        this.playLead(time, bar.melody[inBar], track);
      }
      if (bar.bass?.[inBar] != null) {
        this.playBass(time, bar.bass[inBar], barDuration, track);
      }
      if (track.arp?.steps?.includes(inBar) && bar.chord?.length) {
        const arpIndex = track.arp.steps.indexOf(inBar);
        const pattern = track.arp.pattern || [0];
        const chordIndex = pattern[arpIndex % pattern.length] % bar.chord.length;
        const note = bar.chord[chordIndex] + (track.arp.octave ?? 12);
        this.playArp(time, note, track);
      }
    },

    addTone(targetFilter, wave, frequency, start, stopTime, harmonicGain = null, detune = 0) {
      const ac = this.ctx;
      const osc = ac.createOscillator();
      osc.type = wave;
      osc.frequency.setValueAtTime(frequency, start);
      osc.detune.value = detune;
      if (harmonicGain === null) {
        osc.connect(targetFilter);
      } else {
        const partial = ac.createGain();
        partial.gain.value = harmonicGain;
        osc.connect(partial);
        partial.connect(targetFilter);
      }
      osc.start(start);
      osc.stop(stopTime);
      return osc;
    },

    playPad(time, chord, barDuration, track) {
      const ac = this.ctx;
      const cfg = track.pad || {};
      const level = cfg.level ?? 0.05;
      const attack = cfg.attack ?? 0.55;
      const release = cfg.release ?? 1.0;
      const start = Math.max(time, ac.currentTime + 0.01);
      const end = start + barDuration + release;

      chord.forEach((midi, index) => {
        const osc = ac.createOscillator();
        osc.type = cfg.wave || "triangle";
        osc.frequency.setValueAtTime(midiToFrequency(midi), start);
        osc.detune.value = index % 2 === 0 ? -3 : 3;

        const filter = ac.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(cfg.cutoff ?? 900, start);
        filter.Q.value = 0.5;

        const gain = ac.createGain();
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(level, start + attack);
        gain.gain.setValueAtTime(level, start + Math.max(attack + 0.05, barDuration * 0.82));
        gain.gain.exponentialRampToValueAtTime(0.0001, end);

        osc.connect(filter);
        filter.connect(gain);
        this.connectPanned(
          gain,
          this.input,
          (index - (chord.length - 1) / 2) * 0.17,
        );
        osc.start(start);
        osc.stop(end + 0.04);
      });
    },

    playLead(time, midi, track) {
      const ac = this.ctx;
      const cfg = track.lead || {};
      const voice = cfg.voice || "marimba";
      const level = cfg.level ?? 0.12;
      const duration = cfg.duration ?? 0.8;
      const start = Math.max(time, ac.currentTime + 0.01);
      const end = start + duration;
      const stopAt = end + 0.05;
      const frequency = midiToFrequency(midi);

      const gain = ac.createGain();
      const filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(cfg.cutoff ?? 3200, start);
      filter.Q.value = 0.45;
      filter.connect(gain);
      this.connectPanned(gain, this.input, cfg.pan ?? 0);

      if (voice === "flute") {
        const main = this.addTone(filter, "sine", frequency, start, stopAt);
        this.addTone(filter, "triangle", frequency, start, stopAt, 0.14, 4);
        const lfo = ac.createOscillator();
        const lfoGain = ac.createGain();
        lfo.type = "sine";
        lfo.frequency.setValueAtTime(4.8, start);
        lfoGain.gain.setValueAtTime(4.2, start);
        lfo.connect(lfoGain);
        lfoGain.connect(main.frequency);
        lfo.start(start);
        lfo.stop(stopAt);
      } else if (voice === "bell") {
        this.addTone(filter, "sine", frequency, start, stopAt);
        this.addTone(filter, "sine", frequency * 2.005, start, stopAt, 0.26);
        this.addTone(filter, "sine", frequency * 3.01, start, stopAt, 0.07);
      } else if (voice === "kalimba") {
        this.addTone(filter, "sine", frequency, start, stopAt);
        this.addTone(filter, "sine", frequency * 2, start, stopAt, 0.27);
        this.addTone(filter, "sine", frequency * 3, start, stopAt, 0.06);
      } else if (voice === "rhodes") {
        this.addTone(filter, "triangle", frequency, start, stopAt);
        this.addTone(filter, "sine", frequency * 2, start, stopAt, 0.13);
      } else {
        // Soft marimba: triangle fundamental + quick sine octave.
        this.addTone(filter, "triangle", frequency, start, stopAt);
        this.addTone(filter, "sine", frequency * 2, start, stopAt, 0.22);
      }

      gain.gain.setValueAtTime(0.0001, start);
      if (voice === "flute") {
        gain.gain.linearRampToValueAtTime(level, start + (cfg.attack ?? 0.2));
        gain.gain.setValueAtTime(level, start + duration * 0.62);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
      } else {
        gain.gain.linearRampToValueAtTime(level, start + Math.max(0.008, cfg.attack ?? 0.012));
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
      }
    },

    playBass(time, midi, barDuration, track) {
      const ac = this.ctx;
      const cfg = track.bass || {};
      const start = Math.max(time, ac.currentTime + 0.01);
      const duration = Math.max(0.55, barDuration * 0.5);
      const stopAt = start + duration + 0.05;

      const osc = ac.createOscillator();
      osc.type = cfg.wave || "triangle";
      osc.frequency.setValueAtTime(midiToFrequency(midi), start);

      const filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(cfg.cutoff ?? 240, start);
      filter.Q.value = 0.4;

      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(cfg.level ?? 0.105, start + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.input);
      osc.start(start);
      osc.stop(stopAt);
    },

    playArp(time, midi, track) {
      const ac = this.ctx;
      const cfg = track.arp || {};
      const start = Math.max(time, ac.currentTime + 0.01);
      const duration = cfg.duration ?? 1.0;
      const stopAt = start + duration + 0.05;
      const frequency = midiToFrequency(midi);

      const gain = ac.createGain();
      const filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(4800, start);
      filter.Q.value = 0.4;
      filter.connect(gain);
      this.connectPanned(gain, this.input, midi % 2 === 0 ? 0.22 : -0.22);

      this.addTone(filter, "sine", frequency, start, stopAt);
      this.addTone(filter, "sine", frequency * 2.005, start, stopAt, 0.22);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(cfg.level ?? 0.026, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    },
  };

  /* ==========================================================================
     4. Game state
     ========================================================================== */

  const state = {
    status: "menu", // menu | brief | playing | paused | gameover | level-complete
    levelId: 1,
    level: 1,
    levelData: LEVELS[0],
    briefLevelId: 1,

    snakes: [], // [0] is the player's main snake; later entries are split snakes.
    directionQueue: [], // Queued turns for the main snake only.
    balls: [],
    ballsEaten: 0,

    bombs: [],
    iceCells: [],
    portals: [],
    bombSet: new Set(),
    iceSet: new Set(),
    holeMap: new Map(),
    whiteHole: null,

    whiteSnake: null,
    nextWhiteTickAt: WHITE_CYCLE_MS,
    whiteAccumulator: 0,

    score: 0,
    target: 12,
    elapsed: 0,
    divisions: 0,
    splitCounter: 0,

    gameTime: 0,
    stepAccumulator: 0,
    ballSpawnAccumulator: 0,
    tickCount: 0,
    lastCorruptionToastAt: -9999,

    particles: [],
    floaters: [],
    shake: 0,
  };

  let accountSwitchMode = false;
  let soundUiState = "";
  let lastFrameTime = performance.now();
  let uiAccumulator = 0;
  let toastHideTimer = 0;
  let effectChipSignature = "";
  let swipeStart = null;
  let announceTimer = 0;
  let recordSoundTimer = 0;
  let lifeUiStamp = "";

  /* ==========================================================================
     5. Small helpers
     ========================================================================== */

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function pad2(value) {
    return String(Math.max(0, Math.floor(value))).padStart(2, "0");
  }

  function pickRandom(items) {
    return items[Math.floor(Math.random() * items.length)];
  }

  function shuffle(items) {
    const list = [...items];
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  function formatPoints(value) {
    const safe = Math.trunc(Number(value) || 0);
    return String(safe);
  }

  function formatDelta(value) {
    return value > 0 ? `+${value}` : String(value);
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

  function formatLongCountdown(milliseconds) {
    const total = Math.max(0, Math.ceil(milliseconds / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  function withAlpha(hex, alpha) {
    const clean = hex.replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function cloneCells(cells) {
    return cells.map((cell) => ({ x: cell.x, y: cell.y }));
  }

  function sameCell(a, b) {
    return Boolean(a && b && a.x === b.x && a.y === b.y);
  }

  function keyOf(x, y) {
    return `${x},${y}`;
  }

  function cellKey(cell) {
    return `${cell.x},${cell.y}`;
  }

  function inBounds(x, y) {
    return x >= 0 && x < COLS && y >= 0 && y < ROWS;
  }

  function cellCenterX(x) {
    return (x + 0.5) * board.cellW;
  }

  function cellCenterY(y) {
    return (y + 0.5) * board.cellH;
  }

  function getBestForLevel(levelId) {
    return Math.max(0, Number(save.bestScores[levelId]) || 0);
  }

  function isClearedLevel(levelId) {
    return save.cleared.includes(Number(levelId));
  }

  function getDisplayLevel() {
    if (state.status === "menu") {
      const id = clamp(Math.floor(save.selectedLevel || 1), 1, 20);
      return LEVELS[id - 1];
    }
    if (state.status === "brief") {
      const id = clamp(Math.floor(state.briefLevelId || save.selectedLevel || 1), 1, 20);
      return LEVELS[id - 1];
    }
    return state.levelData || LEVELS[clamp((state.levelId || 1) - 1, 0, 19)];
  }

  function getMainSnake() {
    return state.snakes[0] || null;
  }

  function getSpeedMultiplier() {
    return Math.pow(2, state.divisions);
  }

  function getStepInterval() {
    const base = state.levelData?.baseStep || 170;
    return Math.max(26, Math.round(base / getSpeedMultiplier()));
  }

  function getBallSpawnInterval() {
    return Math.max(110, Math.round(BALL_SPAWN_MS / getSpeedMultiplier()));
  }

  function getBallLifetime() {
    return Math.max(850, Math.round(BALL_LIFETIME_MS / getSpeedMultiplier()));
  }

  function isSnakeFrozen(snake) {
    return Boolean(snake && snake.frozenUntil > state.gameTime);
  }

  function createSeededRng(seed) {
    let value = seed >>> 0 || 1;
    return () => {
      value |= 0;
      value = (value + 0x6d2b79f5) | 0;
      let t = Math.imul(value ^ (value >>> 15), 1 | value);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleWithRng(items, rng) {
    const list = [...items];
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  function announce(message) {
    window.clearTimeout(announceTimer);
    dom.liveStatus.textContent = "";
    announceTimer = window.setTimeout(() => {
      dom.liveStatus.textContent = message;
    }, 60);
  }

  function syncPips(container, lives) {
    if (!container) return;
    if (container.children.length !== MAX_LIVES) {
      container.replaceChildren();
      for (let i = 0; i < MAX_LIVES; i += 1) {
        const pip = document.createElement("span");
        pip.className = "life-pip";
        pip.setAttribute("aria-hidden", "true");
        pip.textContent = "♥";
        container.append(pip);
      }
    }
    const safeLives = clamp(lives, 0, MAX_LIVES);
    for (let i = 0; i < MAX_LIVES; i += 1) {
      container.children[i].classList.toggle("is-empty", i >= safeLives);
    }
    container.setAttribute("aria-label", `${safeLives} of ${MAX_LIVES} lives`);
  }

  function roundRectPath(x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // Breadth-first search returning only the first direction of a shortest path.
  function bfsFirstStep(start, blocked, isGoal, forbiddenDirection = null) {
    const startKey = keyOf(start.x, start.y);
    const queue = [{ x: start.x, y: start.y, first: null }];
    const visited = new Set([startKey]);
    let cursor = 0;

    while (cursor < queue.length) {
      const current = queue[cursor];
      cursor += 1;

      for (const dir of DIRECTION_LIST) {
        if (
          current.first === null &&
          forbiddenDirection &&
          dir.x === -forbiddenDirection.x &&
          dir.y === -forbiddenDirection.y
        ) {
          continue;
        }

        const nx = current.x + dir.x;
        const ny = current.y + dir.y;
        if (!inBounds(nx, ny)) continue;

        const key = keyOf(nx, ny);
        if (visited.has(key) || blocked.has(key)) continue;

        const first = current.first || dir;
        if (isGoal(nx, ny)) return { ...first };
        visited.add(key);
        queue.push({ x: nx, y: ny, first });
      }
    }

    return null;
  }

  function floodFillArea(startX, startY, blocked) {
    const startKey = keyOf(startX, startY);
    const seen = new Set([startKey]);
    const stack = [[startX, startY]];
    let count = 0;

    while (stack.length > 0 && count < 120) {
      const [x, y] = stack.pop();
      count += 1;

      for (const dir of DIRECTION_LIST) {
        const nx = x + dir.x;
        const ny = y + dir.y;
        if (!inBounds(nx, ny)) continue;
        const key = keyOf(nx, ny);
        if (seen.has(key) || blocked.has(key)) continue;
        seen.add(key);
        stack.push([nx, ny]);
      }
    }

    return count;
  }

  /* ==========================================================================
     6. Level layouts & campaign UI
     ========================================================================== */

  function buildLevelLayout(level) {
    const rng = createSeededRng(0x5eed1234 ^ Math.imul(level.id, 2654435761));
    const occupied = new Set();
    const reserve = (x, y) => occupied.add(keyOf(x, y));

    // Keep the starting area clear so the player always has room to turn.
    for (let y = 7; y <= 11; y += 1) {
      for (let x = 10; x <= 20; x += 1) reserve(x, y);
    }

    // Keep a 3×3 pocket around the grey corner hole free of other hazards.
    let greyHole = null;
    if (level.cornerCell) {
      greyHole = { ...level.cornerCell };
      const xs =
        greyHole.x === 0 ? [0, 1, 2] : [COLS - 1, COLS - 2, COLS - 3];
      const ys =
        greyHole.y === 0 ? [0, 1, 2] : [ROWS - 1, ROWS - 2, ROWS - 3];
      for (const x of xs) for (const y of ys) reserve(x, y);
    }

    const interior = [];
    for (let y = 2; y <= ROWS - 3; y += 1) {
      for (let x = 2; x <= COLS - 3; x += 1) {
        interior.push({ x, y });
      }
    }

    const portals = [];
    for (let p = 0; p < level.portals; p += 1) {
      const candidates = shuffleWithRng(interior, rng).filter(
        (cell) => !occupied.has(cellKey(cell)),
      );
      let chosenA = null;
      let chosenB = null;

      for (const a of candidates) {
        if (occupied.has(cellKey(a))) continue;
        for (const b of candidates) {
          if (sameCell(a, b) || occupied.has(cellKey(b))) continue;
          if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 8) continue;
          chosenA = a;
          chosenB = b;
          break;
        }
        if (chosenA) break;
      }

      if (chosenA && chosenB) {
        portals.push({
          a: { ...chosenA },
          b: { ...chosenB },
          color: PORTAL_COLORS[p % PORTAL_COLORS.length],
          label: p + 1,
        });
        reserve(chosenA.x, chosenA.y);
        reserve(chosenB.x, chosenB.y);
      }
    }

    const iceCells = [];
    for (const cell of shuffleWithRng(interior, rng)) {
      if (iceCells.length >= level.ice) break;
      if (occupied.has(cellKey(cell))) continue;
      iceCells.push({ ...cell });
      reserve(cell.x, cell.y);
    }

    const bombs = [];
    for (const cell of shuffleWithRng(interior, rng)) {
      if (bombs.length >= level.bombs) break;
      if (occupied.has(cellKey(cell))) continue;
      bombs.push({ ...cell });
      reserve(cell.x, cell.y);
    }

    return {
      portals,
      iceCells,
      bombs,
      greyHole,
      themeProps: buildThemeProps(level),
    };
  }

  // Deterministic decorative props for each level's visual realm. These are
  // drawn only on the canvas backdrop and never occupy or affect grid cells.
  function buildThemeProps(level) {
    const rng = createSeededRng(0x71ea5e ^ Math.imul(level.id, 40503));
    const range = (count, factory) =>
      Array.from({ length: count }, (_, index) => factory(index));
    const edgePoint = () => {
      const side = Math.floor(rng() * 4);
      if (side === 0) return { x: rng(), y: 0.03 + rng() * 0.1 };
      if (side === 1) return { x: 0.03 + rng() * 0.1, y: rng() };
      if (side === 2) return { x: 0.87 + rng() * 0.1, y: rng() };
      return { x: rng(), y: 0.87 + rng() * 0.1 };
    };

    if (level.theme === "grassland") {
      return {
        patches: range(16, () => ({
          x: rng(),
          y: rng(),
          rx: 0.06 + rng() * 0.13,
          ry: 0.08 + rng() * 0.16,
          tone: Math.floor(rng() * 4),
          alpha: 0.08 + rng() * 0.08,
        })),
        tufts: range(64, () => ({
          x: rng(),
          y: rng(),
          s: 0.55 + rng() * 0.65,
          variant: Math.floor(rng() * 3),
        })),
        flowers: range(24, () => ({
          x: rng(),
          y: rng(),
          s: 0.62 + rng() * 0.55,
          color: Math.floor(rng() * 5),
          petals: 5 + Math.floor(rng() * 2),
        })),
        mushrooms: range(5, () => ({
          x: rng(),
          y: rng(),
          s: 0.55 + rng() * 0.45,
          tone: Math.floor(rng() * 2),
        })),
        stones: range(8, () => ({
          x: rng(),
          y: rng(),
          rx: 0.02 + rng() * 0.035,
          ry: 0.014 + rng() * 0.02,
          tone: Math.floor(rng() * 3),
        })),
        foreground: range(10, () => ({
          ...edgePoint(),
          s: 0.7 + rng() * 0.6,
          variant: Math.floor(rng() * 3),
          phase: rng() * Math.PI * 2,
        })),
        butterflies: range(3, (index) => ({
          phase: rng() * Math.PI * 2,
          speed: 0.55 + rng() * 0.45,
          tone: index % 3,
        })),
        motes: range(18, () => ({
          x: rng(),
          y: rng(),
          phase: rng() * Math.PI * 2,
          r: 0.5 + rng() * 0.9,
        })),
      };
    }

    if (level.theme === "pond") {
      return {
        patches: range(18, () => ({
          x: rng(),
          y: rng(),
          rx: 0.08 + rng() * 0.15,
          ry: 0.06 + rng() * 0.13,
          tone: Math.floor(rng() * 3),
          alpha: 0.08 + rng() * 0.07,
        })),
        caustics: range(20, () => ({
          x: rng(),
          y: rng(),
          len: 0.07 + rng() * 0.11,
          curve: (rng() - 0.5) * 0.07,
          phase: rng() * Math.PI * 2,
          alpha: 0.06 + rng() * 0.07,
        })),
        pads: range(17, () => ({
          x: 0.04 + rng() * 0.92,
          y: 0.06 + rng() * 0.88,
          r: 0.52 + rng() * 0.55,
          notch: rng() * Math.PI * 2,
          tone: Math.floor(rng() * 3),
          flower: rng() < 0.46,
          flowerTone: Math.floor(rng() * 3),
          phase: rng() * Math.PI * 2,
        })),
        reeds: range(12, (index) => {
          const left = index % 2 === 0;
          return {
            x: left ? 0.015 + rng() * 0.07 : 0.915 + rng() * 0.07,
            y: 0.42 + rng() * 0.57,
            h: 0.6 + rng() * 0.75,
            lean: (left ? 1 : -1) * (0.15 + rng() * 0.35),
            cattail: rng() < 0.62,
            tone: Math.floor(rng() * 2),
            phase: rng() * Math.PI * 2,
          };
        }),
        stones: range(7, () => ({
          x: rng() < 0.5 ? 0.02 + rng() * 0.1 : 0.88 + rng() * 0.1,
          y: 0.55 + rng() * 0.43,
          rx: 0.025 + rng() * 0.035,
          ry: 0.016 + rng() * 0.02,
          tone: Math.floor(rng() * 3),
        })),
        ambientRipples: range(14, () => ({
          x: rng(),
          y: rng(),
          r: 0.6 + rng() * 0.9,
          phase: rng() * Math.PI * 2,
          speed: 0.35 + rng() * 0.5,
        })),
        foregroundPads: range(6, () => ({
          ...edgePoint(),
          r: 0.55 + rng() * 0.5,
          notch: rng() * Math.PI * 2,
          tone: Math.floor(rng() * 3),
          flower: rng() < 0.5,
          flowerTone: Math.floor(rng() * 3),
          phase: rng() * Math.PI * 2,
        })),
        motes: range(14, () => ({
          x: rng(),
          y: rng(),
          phase: rng() * Math.PI * 2,
          r: 0.5 + rng() * 0.8,
        })),
      };
    }

    if (level.theme === "underground") {
      return {
        patches: range(18, () => ({
          x: rng(),
          y: rng(),
          rx: 0.07 + rng() * 0.15,
          ry: 0.05 + rng() * 0.1,
          tone: Math.floor(rng() * 4),
          alpha: 0.06 + rng() * 0.07,
        })),
        strata: range(8, (index) => ({
          y: 0.08 + index * 0.115 + (rng() - 0.5) * 0.03,
          amp: 0.012 + rng() * 0.02,
          phase: rng() * Math.PI * 2,
          thickness: 0.014 + rng() * 0.025,
          light: index % 2 === 0,
        })),
        rocks: range(42, () => ({
          x: rng(),
          y: rng(),
          rx: 0.01 + rng() * 0.03,
          ry: 0.008 + rng() * 0.022,
          rot: rng() * Math.PI,
          tone: Math.floor(rng() * 4),
        })),
        cracks: range(11, () => ({
          x: rng(),
          y: rng(),
          len: 0.055 + rng() * 0.1,
          angle: rng() * Math.PI * 2,
          branches: 2 + Math.floor(rng() * 2),
        })),
        roots: range(8, (index) => {
          const side = index % 3;
          if (side === 0) {
            const x = rng();
            return {
              x0: x,
              y0: -0.02,
              cx1: x + (rng() - 0.5) * 0.24,
              cy1: 0.12 + rng() * 0.14,
              cx2: x + (rng() - 0.5) * 0.34,
              cy2: 0.26 + rng() * 0.16,
              x3: x + (rng() - 0.5) * 0.4,
              y3: 0.3 + rng() * 0.22,
              width: 0.55 + rng() * 0.75,
              tone: index % 2,
            };
          }
          const left = side === 1;
          const y = rng() * 0.62;
          const x0 = left ? -0.02 : 1.02;
          return {
            x0,
            y0: y,
            cx1: x0 + (left ? 0.14 : -0.14) + (rng() - 0.5) * 0.06,
            cy1: y + (rng() - 0.5) * 0.16,
            cx2: x0 + (left ? 0.25 : -0.25) + (rng() - 0.5) * 0.12,
            cy2: y + (rng() - 0.5) * 0.22,
            x3: x0 + (left ? 0.3 : -0.3) + (rng() - 0.5) * 0.2,
            y3: y + (rng() - 0.5) * 0.32,
            width: 0.5 + rng() * 0.65,
            tone: index % 2,
          };
        }),
        worms: range(4, () => ({
          ...edgePoint(),
          phase: rng() * Math.PI * 2,
          speed: 0.22 + rng() * 0.2,
          amp: 0.012 + rng() * 0.018,
          length: 5 + Math.floor(rng() * 4),
        })),
        motes: range(26, () => ({
          x: rng(),
          y: rng(),
          phase: rng() * Math.PI * 2,
          r: 0.5 + rng() * 1.1,
        })),
      };
    }

    if (level.theme === "desert") {
      return {
        patches: range(14, () => ({
          x: rng(),
          y: rng(),
          rx: 0.08 + rng() * 0.16,
          ry: 0.05 + rng() * 0.11,
          tone: Math.floor(rng() * 3),
          alpha: 0.07 + rng() * 0.07,
        })),
        dunes: range(6, (index) => ({
          y: 0.12 + index * 0.155 + (rng() - 0.5) * 0.04,
          amp: 0.035 + rng() * 0.045,
          phase: rng() * Math.PI * 2,
          thickness: 0.055 + rng() * 0.07,
          light: index % 2 === 0,
        })),
        sandRipples: range(24, () => ({
          x: rng(),
          y: rng(),
          len: 0.055 + rng() * 0.11,
          curve: (rng() - 0.5) * 0.045,
          alpha: 0.1 + rng() * 0.12,
        })),
        cacti: range(11, () => ({
          x: 0.07 + rng() * 0.86,
          y: 0.2 + rng() * 0.75,
          s: 0.55 + rng() * 0.5,
          arms: Math.floor(rng() * 3),
          flower: rng() < 0.5,
          tone: Math.floor(rng() * 2),
        })),
        rocks: range(16, () => ({
          x: rng(),
          y: rng(),
          rx: 0.018 + rng() * 0.04,
          ry: 0.012 + rng() * 0.022,
          tone: Math.floor(rng() * 3),
        })),
        shrubs: range(10, () => ({
          x: rng(),
          y: rng(),
          s: 0.5 + rng() * 0.45,
          tone: Math.floor(rng() * 2),
        })),
        foregroundCacti: [
          { x: 0.04, y: 0.97, s: 0.95, arms: 1, flower: true, tone: 0, phase: 0.4 },
          { x: 0.955, y: 0.98, s: 0.85, arms: 2, flower: false, tone: 1, phase: 2.2 },
        ],
        streaks: range(22, () => ({
          x: rng(),
          y: rng(),
          phase: rng() * Math.PI * 2,
          speed: 0.25 + rng() * 0.35,
          len: 0.04 + rng() * 0.07,
          r: 0.5 + rng() * 0.9,
        })),
      };
    }

    // Treasure vault
    return {
      patches: range(12, () => ({
        x: rng(),
        y: rng(),
        rx: 0.06 + rng() * 0.12,
        ry: 0.05 + rng() * 0.1,
        tone: Math.floor(rng() * 3),
        alpha: 0.05 + rng() * 0.06,
      })),
      coinPiles: range(22, () => ({
        x: rng(),
        y: rng(),
        r: 0.055 + rng() * 0.055,
        count: 6 + Math.floor(rng() * 8),
        phase: rng() * Math.PI * 2,
      })),
      gems: range(34, () => ({
        x: rng(),
        y: rng(),
        size: 0.18 + rng() * 0.17,
        type: ["ruby", "ruby", "emerald", "sapphire", "diamond", "amethyst", "topaz"][Math.floor(rng() * 7)],
        rot: (rng() - 0.5) * 1.2,
        phase: rng() * Math.PI * 2,
      })),
      crowns: range(6, () => ({
        x: rng(),
        y: rng(),
        s: 0.48 + rng() * 0.34,
        rot: (rng() - 0.5) * 0.45,
        phase: rng() * Math.PI * 2,
      })),
      necklaces: range(7, () => ({
        x: rng(),
        y: rng(),
        r: 0.07 + rng() * 0.045,
        style: Math.floor(rng() * 2),
        pendant: ["ruby", "emerald", "sapphire", "topaz"][Math.floor(rng() * 4)],
        phase: rng() * Math.PI * 2,
      })),
      goblets: range(4, () => ({
        x: rng(),
        y: rng(),
        s: 0.52 + rng() * 0.25,
      })),
      royals: range(4, (index) => ({
        x: rng(),
        y: rng(),
        s: 0.52 + rng() * 0.25,
        type: index % 2 === 0 ? "orb" : "scepter",
      })),
      chests: [
        { x: 0.84, y: 0.91, s: 1.22, open: true },
        { x: 0.115, y: 0.91, s: 0.82, open: false },
      ],
      glints: range(28, () => ({
        x: rng(),
        y: rng(),
        phase: rng() * Math.PI * 2,
        speed: 0.6 + rng() * 1.1,
        r: 0.5 + rng() * 0.65,
      })),
      motes: range(20, () => ({
        x: rng(),
        y: rng(),
        phase: rng() * Math.PI * 2,
        r: 0.5 + rng() * 0.9,
      })),
    };
  }

  function prepareLevelLayouts() {
    LEVELS.forEach((level) => {
      level.layout = buildLevelLayout(level);
    });
  }

  function getFeatureList(level) {
    const items = [];

    if (level.chaser) {
      const chaser = level.chaser;
      const speed =
        chaser.step <= 130
          ? "Very fast"
          : chaser.step <= 185
            ? "Fast"
            : chaser.step <= 240
              ? "Steady"
              : "Slow";
      const brain =
        chaser.ai === "hunter"
          ? chaser.lead > 0
            ? "predicts path"
            : "shortest path"
          : "chases directly";
      items.push({
        key: "chaser",
        badge: "HUNT",
        tone: "red",
        title: "White hunter",
        short: `${speed} · ${brain} · body ${chaser.length}. Touch = death.`,
      });
    }
    if (level.bombs > 0) {
      items.push({
        key: "bombs",
        badge: "BOMB",
        tone: "red",
        title: `${level.bombs} bomb${level.bombs === 1 ? "" : "s"}`,
        short: "Touch one = instant game over.",
      });
    }
    if (level.ice > 0) {
      items.push({
        key: "ice",
        badge: "ICE",
        tone: "blue",
        title: `${level.ice} frozen block${level.ice === 1 ? "" : "s"}`,
        short: "Stepping on one freezes you for 7 seconds.",
      });
    }
    if (level.portals > 0) {
      items.push({
        key: "portals",
        badge: "WARP",
        tone: "cyan",
        title: `${level.portals} teleport pair${level.portals === 1 ? "" : "s"}`,
        short: "Enter one hole, exit its twin.",
      });
    }
    if (items.length === 0) {
      items.push({
        key: "none",
        badge: "STAR",
        tone: "green",
        title: "Classic board",
        short: "No hazards — just collect orbs.",
      });
    }
    items.push({
      key: "divide",
      badge: "SPLIT",
      tone: "yellow",
      title: "Split snake",
      short: `Tap Split or Q at ${getSplitMinScore(level)}+ pts. Tail goes solo; pace ×2.`,
    });
    const theme = level.themeInfo || THEMES[level.theme];
    items.push({
      key: "realm",
      badge: "REALM",
      tone: "green",
      title: `${theme.label} realm`,
      short: `${theme.short}. Scenery only.`,
    });
    return items;
  }

  function getFeatureSummary(level) {
    const parts = [];
    if (level.chaser) parts.push("White hunter");
    if (level.bombs > 0) parts.push(`${level.bombs} bomb${level.bombs === 1 ? "" : "s"}`);
    if (level.ice > 0) parts.push(`${level.ice} frozen`);
    if (level.portals > 0) parts.push(`${level.portals} teleport pair${level.portals === 1 ? "" : "s"}`);
    if (level.divide) parts.push("Division");
    return parts.length > 0 ? parts.join(" · ") : "Standard board · No hazards";
  }

  function getRulesForLevel(level) {
    const keys = [
      "balls",
      "corruption",
      "floor",
      level.special ? "specialTime" : "normalTime",
    ];
    if (level.chaser) keys.push("chaser");
    keys.push("divide", "splitCollision");
    return keys.map((key) => {
      const rule =
        key === "divide"
          ? {
              ...RULE_LIBRARY.divide,
              text: `${getSplitMinScore(level)}+ pts & 4+ segments · Q or Split · pace & orbs ×2`,
            }
          : RULE_LIBRARY[key];
      return {
        key,
        ...rule,
        isNew: INTRO_LEVELS[key] === level.id,
      };
    });
  }

  function titleWithLastWord(name) {
    const text = String(name).trim();
    const index = text.lastIndexOf(" ");
    if (index === -1) return `<span>${escapeHtml(text)}.</span>`;
    return `${escapeHtml(text.slice(0, index))} <span>${escapeHtml(text.slice(index + 1))}.</span>`;
  }

  function syncFeatureChipClasses(button, levelId) {
    button.classList.toggle("is-special", levelId % 4 === 0);
    button.classList.toggle("is-cleared", save.cleared.includes(levelId));
    button.classList.toggle("is-locked", levelId > save.unlocked);
  }

  function renderLevelMap() {
    dom.levelMap.replaceChildren();

    LEVELS.forEach((level) => {
      const unlocked = level.id <= save.unlocked;
      const cleared = save.cleared.includes(level.id);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "level-node";
      button.dataset.level = String(level.id);
      button.disabled = !unlocked;
      button.setAttribute("aria-pressed", String(save.selectedLevel === level.id));
      button.setAttribute(
        "aria-label",
        `Level ${level.id}, ${level.name}. ${level.themeInfo.label} realm. ${level.special ? "Special level. " : ""}${cleared ? "Cleared. " : ""}${unlocked ? "" : "Locked. "}Target ${level.target} points. ${level.timeLimit ? "90 seconds." : "No time limit."}`,
      );
      button.dataset.theme = level.theme;
      button.classList.add(`theme-${level.theme}`);

      const num = document.createElement("span");
      num.className = "level-node__num";
      num.textContent = pad2(level.id);

      const meta = document.createElement("span");
      meta.className = "level-node__meta";
      meta.textContent = unlocked ? `+${level.target}` : "LOCKED";

      button.append(num, meta);
      syncFeatureChipClasses(button, level.id);
      dom.levelMap.append(button);
    });
  }

  function updateLevelNodeSelection() {
    const nodes = [...dom.levelMap.querySelectorAll(".level-node")];
    nodes.forEach((button) => {
      const id = Number(button.dataset.level);
      const selected = id === save.selectedLevel;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
      syncFeatureChipClasses(button, id);
    });
  }

  function renderSidebar(level) {
    dom.sideIndex.textContent = `${pad2(level.id)} / 20`;
    dom.sideName.textContent = level.name;
    dom.sideDescription.textContent = level.description;
    dom.sideTarget.textContent = `+${level.target} pts · ${level.timeLimit ? "1:30" : "No limit"}`;
    const best = getBestForLevel(level.id);
    dom.sideBest.textContent = best > 0 ? `${best} pts` : "—";

    dom.sideFeatures.replaceChildren();
    const tags = [];
    if (level.themeInfo) tags.push({ label: `Realm: ${level.themeInfo.label}`, type: "realm" });
    if (level.chaser) tags.push({ label: "White hunter", type: "special" });
    if (level.bombs > 0) tags.push({ label: `${level.bombs} bombs`, type: "danger" });
    if (level.ice > 0) tags.push({ label: `${level.ice} frozen`, type: "ice" });
    if (level.portals > 0) tags.push({ label: `${level.portals} portal${level.portals === 1 ? "" : "s"}`, type: "portal" });
    if (level.divide) tags.push({ label: "Division", type: "split" });
    if (tags.length === 0) tags.push({ label: "No hazards", type: "calm" });

    tags.forEach((tag) => {
      const chip = document.createElement("span");
      chip.className = `feature-tag feature-tag--${tag.type}`;
      chip.textContent = tag.label;
      dom.sideFeatures.append(chip);
    });

    const clearedCount = save.cleared.length;
    dom.sideProgressFill.style.width = `${(clearedCount / 20) * 100}%`;
    dom.sideProgressText.textContent =
      `${clearedCount} of 20 levels cleared.` +
      (clearedCount >= 20 ? " Campaign complete!" : ` Level ${pad2(save.unlocked)} is unlocked.`);
  }

  function updateMenuSelection() {
    const level = LEVELS[clamp(save.selectedLevel, 1, 20) - 1];
    updateLevelNodeSelection();

    dom.levelPreviewTitle.textContent = `Level ${pad2(level.id)} — ${level.name}`;
    dom.levelPreviewMeta.textContent =
      `${level.special ? "SPECIAL" : "NORMAL"} · ${level.themeInfo?.label || "Realm"} · Target +${level.target} · ${level.timeLimit ? "1:30" : "No limit"}`;
    dom.levelPreviewFeatures.textContent = getFeatureSummary(level);

    renderSidebar(level);
    refreshMenuLivesUI();
    updateHud(true);
  }

  function renderMenuUI() {
    renderLevelMap();
    updateMenuSelection();
    syncAccountButton();
  }

  function refreshSidebarLivesUI(now = Date.now()) {
    syncLives(now);
    const lives = save.lives;
    const empty = lives <= 0;
    const nextLifeMs = getNextLifeRemainingMs(now);

    syncPips(dom.sideLives, lives);
    dom.sideLivesText.classList.toggle("is-locked", empty);

    if (empty) {
      dom.sideLivesText.textContent = "No lives left";
      dom.sideLivesNote.innerHTML =
        `No lives left for new levels. Next life returns in <strong>${formatLongCountdown(nextLifeMs)}</strong> (1 life per hour). Cleared levels are free to replay.`;
    } else {
      dom.sideLivesText.textContent = `${lives} of ${MAX_LIVES} lives left`;
      const nextText =
        lives < MAX_LIVES
          ? ` Next life in ${formatLongCountdown(nextLifeMs)}.`
          : "";
      dom.sideLivesNote.textContent =
        `Fail, restart or quit costs 1 life on uncleared levels. Cleared levels are free to replay. Lost lives return one per hour, up to ${MAX_LIVES}.${nextText}`;
    }
  }

  function refreshMenuLivesUI(now = Date.now()) {
    syncLives(now);
    const lives = save.lives;
    const empty = lives <= 0;
    const nextLifeMs = getNextLifeRemainingMs(now);

    syncPips(dom.menuLivesPips, lives);
    refreshSidebarLivesUI(now);

    dom.menuLivesBanner.classList.toggle("is-locked", empty);

    if (empty) {
      dom.menuLivesText.textContent = "No lives left";
      dom.menuLivesTimer.textContent = `Next life in ${formatLongCountdown(nextLifeMs)} · 1 life per hour`;
    } else {
      dom.menuLivesText.textContent = `${lives} of ${MAX_LIVES} lives left`;
      dom.menuLivesTimer.textContent =
        lives === MAX_LIVES
          ? "Resets daily"
          : `Next life in ${formatLongCountdown(nextLifeMs)} · 1 per hour`;
    }

    if (state.status === "menu" || state.status === "brief") {
      const level = LEVELS[clamp(save.selectedLevel, 1, 20) - 1];
      const unlocked = level.id <= save.unlocked;
      const cleared = save.cleared.includes(level.id);
      dom.startButton.disabled = (empty && !cleared) || !unlocked;
      if (empty && !cleared) {
        dom.startButton.textContent = "Out of lives";
      } else {
        const verb = cleared ? "Replay" : "Start";
        const freeTag = cleared ? " · free" : "";
        dom.startButton.innerHTML = `${verb} level ${pad2(level.id)}${freeTag} <kbd>Enter</kbd>`;
      }
    }
  }

  function renderBrief(level) {
    const cleared = save.cleared.includes(level.id);
    dom.briefEyebrowDot.className = `eyebrow__dot ${level.special ? "eyebrow__dot--violet" : ""}`;
    dom.briefEyebrow.textContent = `LEVEL ${pad2(level.id)} OF 20 · ${level.special ? "SPECIAL" : "NORMAL"}`;
    dom.briefTitle.innerHTML = titleWithLastWord(level.name);
    dom.briefSummary.textContent = level.description;
    dom.briefFootnote.textContent = cleared
      ? "Cleared level practice: failing, restarting or quitting costs no life."
      : "Failure, restart and quit each cost 1 life. Clearing a level costs none.";

    dom.briefStats.replaceChildren();
    [
      ["TARGET", `+${level.target} pts`],
      ["CLOCK", level.timeLimit ? "1:30" : "No limit"],
      ["TYPE", level.special ? "Special" : "Normal"],
      ["LIVES", cleared ? "Free replay" : `${save.lives}/5 left`],
    ].forEach(([label, value]) => {
      const cell = document.createElement("div");
      const span = document.createElement("span");
      span.textContent = label;
      const strong = document.createElement("strong");
      strong.textContent = value;
      cell.append(span, strong);
      dom.briefStats.append(cell);
    });

    dom.briefFeatures.replaceChildren();
    const featureItems = getFeatureList(level);
    // Show brand-new mechanics first inside the feature grid, and keep the
    // whole feature grid above the quick-rules section.
    const orderedFeatures = [
      ...featureItems.filter((item) => INTRO_LEVELS[item.key] === level.id),
      ...featureItems.filter((item) => INTRO_LEVELS[item.key] !== level.id),
    ];
    orderedFeatures.forEach((item) => {
      const isNew = INTRO_LEVELS[item.key] === level.id;
      const li = document.createElement("li");
      li.className = `feature-card feature-card--${item.tone}`;
      if (isNew) li.classList.add("is-new");

      const badge = document.createElement("span");
      badge.className = "feature-card__badge";
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = item.badge;

      const copy = document.createElement("div");
      copy.className = "feature-card__copy";
      const title = document.createElement("strong");
      if (isNew) {
        const newBadge = document.createElement("span");
        newBadge.className = "brief-badge";
        newBadge.textContent = "NEW";
        title.append(newBadge, " ");
      }
      title.append(document.createTextNode(item.title));
      const short = document.createElement("span");
      short.className = "feature-card__short";
      short.textContent = item.short;

      copy.append(title, short);
      li.append(badge, copy);
      dom.briefFeatures.append(li);
    });

    dom.briefRules.replaceChildren();
    getRulesForLevel(level).forEach((rule) => {
      const li = document.createElement("li");
      if (rule.isNew) li.classList.add("is-new");
      if (rule.isNew) {
        const newBadge = document.createElement("span");
        newBadge.className = "brief-badge";
        newBadge.textContent = "NEW";
        li.append(newBadge, " ");
      }
      const title = document.createElement("strong");
      title.textContent = `${rule.title}: `;
      li.append(title, document.createTextNode(rule.text));
      dom.briefRules.append(li);
    });
  }

  /* ==========================================================================
     7. Screens & game flow
     ========================================================================== */

  function updateRecordsAndBestUI() {
    const level = getDisplayLevel();
    const best = getBestForLevel(level.id);
    dom.sideBest.textContent = best > 0 ? `${best} pts` : "—";
  }

  function resetTransientState() {
    state.snakes = [];
    state.directionQueue = [];
    state.balls = [];
    state.ballsEaten = 0;
    state.whiteSnake = null;
    state.nextWhiteTickAt = WHITE_CYCLE_MS;
    state.whiteAccumulator = 0;
    state.score = 0;
    state.target = 12;
    state.elapsed = 0;
    state.divisions = 0;
    state.splitCounter = 0;
    state.gameTime = 0;
    state.stepAccumulator = 0;
    state.ballSpawnAccumulator = 0;
    state.tickCount = 0;
    state.lastCorruptionToastAt = -9999;
    state.particles = [];
    state.floaters = [];
    state.shake = 0;
    state.bombs = [];
    state.iceCells = [];
    state.portals = [];
    state.bombSet = new Set();
    state.iceSet = new Set();
    state.holeMap = new Map();
    state.whiteHole = null;
  }

  function applyLevelLayout(level) {
    const layout = level.layout;
    state.bombs = layout.bombs;
    state.iceCells = layout.iceCells;
    state.portals = layout.portals;
    state.bombSet = new Set(layout.bombs.map(cellKey));
    state.iceSet = new Set(layout.iceCells.map(cellKey));
    state.holeMap = new Map();
    layout.portals.forEach((pair) => {
      state.holeMap.set(cellKey(pair.a), { ...pair.b });
      state.holeMap.set(cellKey(pair.b), { ...pair.a });
    });
    state.whiteHole = layout.greyHole ? { ...layout.greyHole } : null;
    resetAmbientSnake();
  }

  function setVisibleOverlay(name, { focus = true } = {}) {
    const overlays = {
      start: dom.startOverlay,
      account: dom.accountOverlay,
      brief: dom.briefOverlay,
      pause: dom.pauseOverlay,
      gameover: dom.gameOverOverlay,
      levelClear: dom.levelClearOverlay,
    };

    Object.entries(overlays).forEach(([key, element]) => {
      const active = key === name;
      element.classList.toggle("is-visible", active);
      element.setAttribute("aria-hidden", String(!active));
      if ("inert" in element) element.inert = !active;
    });

    document.body.classList.toggle("has-overlay", Boolean(name));
    document.body.classList.toggle("is-home-screen", name === "start");
    document.body.classList.toggle("is-brief-open", name === "brief");
    // The whole interface (home, HUD, sidebar, menus and overlays) uses the
    // playful pixel-art treatment. Only the canvas playfield stays smooth.
    document.body.classList.add("is-home");

    // Soundtrack: playful home tune, then each level's realm tune. Overlays keep
    // the current realm tune softly ducked for continuity.
    const musicFromMenu =
      name === "start" || (name === "account" && state.status === "menu");
    const musicTrack = musicFromMenu ? "home" : (state.levelData?.theme || "home");
    const musicScale =
      name === "start"
        ? 1
        : name === "account"
          ? 0.62
          : name === "brief"
            ? 0.85
            : name === "pause"
              ? 0.52
              : name === "gameover" || name === "levelClear"
                ? 0.48
                : 1;
    Music.setScene(musicTrack, musicScale);

    if (name) hideToast();

    if (name && focus) {
      const targets = {
        start: () =>
          !dom.startButton.disabled
            ? dom.startButton
            : dom.levelMap.querySelector(".level-node.is-selected:not(:disabled)") ||
              dom.levelMap.querySelector(".level-node:not(:disabled)") ||
              dom.startButton,
        brief: () => dom.beginLevelButton,
        pause: () => dom.resumeButton,
        gameover: () =>
          !dom.retryButton.disabled ? dom.retryButton : dom.gameOverMapButton,
        levelClear: () => dom.nextLevelButton,
        account: () => {
          const showForms = !currentUser || accountSwitchMode;
          if (!showForms) return dom.accountCloseButton;
          return dom.loginForm.hidden
            ? dom.signupUsername
            : dom.loginIdentifier;
        },
      };
      const target = targets[name]?.();
      focusOverlayTarget(target);
    }
  }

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
    try {
      dom.canvas.focus({ preventScroll: true });
    } catch {
      // Older browsers may not support focus options.
    }
  }

  /* --- Account / profile UI --------------------------------------------- */

  function syncAccountButton() {
    if (currentUser) {
      dom.accountBadge.textContent = currentUser.username.slice(0, 1).toUpperCase();
      dom.accountLabel.textContent = currentUser.username;
      dom.accountButton.classList.add("is-signed-in");
      dom.accountButton.setAttribute(
        "aria-label",
        `Account: ${currentUser.username}. Open profile options.`,
      );
      dom.accountButton.title = `Signed in as ${currentUser.username}`;
      dom.menuAccountButton.textContent = `Player: ${currentUser.username}`;
    } else {
      dom.accountBadge.textContent = "?";
      dom.accountLabel.textContent = "Login / Sign up";
      dom.accountButton.classList.remove("is-signed-in");
      dom.accountButton.setAttribute("aria-label", "Login or sign up");
      dom.accountButton.title = "Login or sign up to keep your own progress";
      dom.menuAccountButton.textContent = "Login / Sign up";
    }
  }

  function renderAccountCurrent() {
    dom.accountCurrent.replaceChildren();

    const avatar = document.createElement("span");
    avatar.className = "account-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = currentUser
      ? currentUser.username.slice(0, 1).toUpperCase()
      : "G";

    const copy = document.createElement("div");
    copy.className = "account-current__copy";

    const title = document.createElement("strong");
    title.textContent = currentUser
      ? `Signed in as ${currentUser.username}`
      : "Guest profile";

    const meta = document.createElement("span");
    meta.textContent = currentUser
      ? `${currentUser.email} · ${save.cleared.length}/20 cleared · ${save.lives}/5 lives`
      : `${save.cleared.length}/20 cleared · ${save.lives}/5 lives · Sign up to keep a personal save`;

    copy.append(title, meta);
    dom.accountCurrent.append(avatar, copy);
  }

  function clearAccountError() {
    dom.accountError.hidden = true;
    dom.accountError.textContent = "";
  }

  function showAccountError(message) {
    dom.accountError.textContent = message;
    dom.accountError.hidden = false;
  }

  function setAccountTab(tab, { focus = false } = {}) {
    const isLogin = tab !== "signup";
    dom.accountLoginTab.classList.toggle("is-active", isLogin);
    dom.accountSignupTab.classList.toggle("is-active", !isLogin);
    dom.accountLoginTab.setAttribute("aria-selected", String(isLogin));
    dom.accountSignupTab.setAttribute("aria-selected", String(!isLogin));
    dom.loginForm.hidden = !isLogin;
    dom.signupForm.hidden = isLogin;
    clearAccountError();
    if (focus) {
      (isLogin ? dom.loginIdentifier : dom.signupUsername).focus();
    }
  }

  function renderAccountUI() {
    syncLives();
    syncAccountButton();
    renderAccountCurrent();
    const signedIn = Boolean(currentUser);
    const showForms = !signedIn || accountSwitchMode;
    dom.accountAuthArea.hidden = !showForms;
    dom.accountCloseButton.textContent = signedIn
      ? accountSwitchMode
        ? "Cancel switch"
        : "Close"
      : "Continue as guest";
    dom.accountSwitchButton.hidden = !signedIn || accountSwitchMode;
    dom.accountLogoutButton.hidden = !signedIn;
    clearAccountError();
  }

  function getAccountBaseOverlay() {
    if (state.status === "brief") return "brief";
    if (state.status === "paused") return "pause";
    if (state.status === "gameover") return "gameover";
    if (state.status === "level-complete") return "levelClear";
    return "start";
  }

  function openAccountOverlay() {
    if (state.status === "playing") pauseGame();
    accountSwitchMode = false;
    dom.loginForm.reset();
    dom.signupForm.reset();
    setAccountTab("login");
    renderAccountUI();
    setVisibleOverlay("account", { focus: true });
  }

  function closeAccountOverlay() {
    setVisibleOverlay(getAccountBaseOverlay(), { focus: true });
    updateHud(true);
  }

  function activateProfileUI(message) {
    Sound.muted = save.muted === true;
    syncSoundUI();
    accountSwitchMode = false;
    openCampaignMap({ selected: save.selectedLevel, focus: true, silent: true });
    syncAccountButton();
    if (Sound.muted) Music.suspend();
    else Music.ensureStarted();
    updateHud(true);
    announce(message);
  }

  async function handleAccountLoginSubmit(event) {
    event.preventDefault();
    clearAccountError();

    const identifier = dom.loginIdentifier.value.trim();
    const password = dom.loginPassword.value;
    if (!identifier) {
      showAccountError("Enter your player name or email.");
      dom.loginIdentifier.focus();
      return;
    }
    if (!password) {
      showAccountError("Enter your password.");
      dom.loginPassword.focus();
      return;
    }

    const originalLabel = dom.loginSubmit.textContent;
    dom.loginSubmit.disabled = true;
    dom.loginSubmit.textContent = "Logging in...";
    try {
      const result = await authenticatePlayer({ identifier, password });
      if (!result.ok) {
        showAccountError(result.error);
        return;
      }
      dom.loginForm.reset();
      dom.signupForm.reset();
      activateProfileUI(
        `Welcome back, ${currentUser.username}. Your personal progress is loaded.`,
      );
      Sound.play("level");
    } catch {
      showAccountError("Could not log in right now. Please try again.");
    } finally {
      dom.loginSubmit.disabled = false;
      dom.loginSubmit.textContent = originalLabel;
    }
  }

  async function handleAccountSignupSubmit(event) {
    event.preventDefault();
    clearAccountError();

    const username = dom.signupUsername.value.trim();
    const email = dom.signupEmail.value.trim();
    const password = dom.signupPassword.value;
    const confirm = dom.signupConfirm.value;

    const nameError = validatePlayerName(username);
    if (nameError) {
      showAccountError(nameError);
      dom.signupUsername.focus();
      return;
    }
    const emailError = validatePlayerEmail(email);
    if (emailError) {
      showAccountError(emailError);
      dom.signupEmail.focus();
      return;
    }
    if (password.length < 6) {
      showAccountError("Password must be at least 6 characters.");
      dom.signupPassword.focus();
      return;
    }
    if (password !== confirm) {
      showAccountError("The two passwords do not match.");
      dom.signupConfirm.focus();
      return;
    }

    const originalLabel = dom.signupSubmit.textContent;
    dom.signupSubmit.disabled = true;
    dom.signupSubmit.textContent = "Creating...";
    try {
      const result = await createPlayerAccount({ username, email, password });
      if (!result.ok) {
        showAccountError(result.error);
        return;
      }
      dom.signupForm.reset();
      dom.loginForm.reset();
      activateProfileUI(
        `Profile created for ${currentUser.username}. Fresh personal progress ready.`,
      );
      Sound.play("level");
    } catch {
      showAccountError("Could not create the profile right now. Please try again.");
    } finally {
      dom.signupSubmit.disabled = false;
      dom.signupSubmit.textContent = originalLabel;
    }
  }

  function handleAccountLogout() {
    signOutPlayer();
    accountSwitchMode = false;
    activateProfileUI("Logged out. Playing as Guest.");
    Sound.play("click");
  }

  function setControlState() {
    dom.pauseButton.disabled = state.status !== "playing";
    dom.restartButton.disabled = state.status !== "playing";
  }

  function openCampaignMap({ selected = null, focus = true, silent = false } = {}) {
    syncLives();
    const chosen = clamp(
      Math.floor(Number(selected ?? save.selectedLevel ?? 1) || 1),
      1,
      Math.min(20, save.unlocked),
    );
    save.selectedLevel = chosen;
    persistSave();

    state.status = "menu";
    state.levelId = chosen;
    state.level = chosen;
    state.levelData = LEVELS[chosen - 1];
    state.briefLevelId = chosen;
    resetTransientState();
    state.target = state.levelData.target;

    renderMenuUI();
    updateRecordsAndBestUI();
    setControlState();
    setVisibleOverlay("start", { focus });
    updateHud(true);
    if (!silent) {
      Sound.play("click");
      announce("Campaign map. Choose an unlocked level.");
    }
  }

  function selectLevel(levelId) {
    const id = Math.floor(Number(levelId));
    if (!Number.isInteger(id) || id < 1 || id > 20) return;
    if (id > save.unlocked) return;

    const level = LEVELS[id - 1];
    save.selectedLevel = id;
    state.briefLevelId = id;
    state.levelId = id;
    state.level = id;
    state.levelData = level;
    state.target = level.target;
    persistSave();
    Sound.play("click");
    updateMenuSelection();
    updateHud(true);
    announce(`Level ${id} selected: ${level.name}. Target ${level.target} points.`);
  }

  function requestBrief(levelId, { silent = false } = {}) {
    syncLives();
    const id = clamp(Math.floor(Number(levelId) || 1), 1, 20);
    if (id > save.unlocked) return;
    if (save.lives <= 0 && !isClearedLevel(id)) {
      openCampaignMap({ selected: Math.min(id, save.unlocked), silent: true });
      return;
    }

    const level = LEVELS[id - 1];
    state.status = "brief";
    state.briefLevelId = id;
    state.levelId = id;
    state.level = id;
    state.levelData = level;
    resetTransientState();
    state.target = level.target;

    save.selectedLevel = id;
    persistSave();

    renderBrief(level);
    renderSidebar(level);
    updateLevelNodeSelection();
    refreshSidebarLivesUI();
    refreshMenuLivesUI();
    setControlState();
    setVisibleOverlay("brief", { focus: true });
    updateHud(true);

    if (!silent) {
      Sound.play("click");
      announce(`Level ${id} brief: ${level.name}. Target ${level.target} points.`);
    }
  }

  function beginBriefLevel() {
    if (state.status !== "brief") return;
    syncLives();
    if (save.lives <= 0 && !isClearedLevel(state.briefLevelId)) {
      openCampaignMap({ selected: state.briefLevelId, silent: true });
      return;
    }
    startLevelAttempt(state.briefLevelId);
  }

  function createPlayerSnake() {
    const centerY = Math.floor(ROWS / 2);
    const headX = Math.floor(COLS / 2);
    const segments = [
      { x: headX, y: centerY },
      { x: headX - 1, y: centerY },
      { x: headX - 2, y: centerY },
      { x: headX - 3, y: centerY },
    ];
    return {
      id: "main",
      kind: "main",
      segments,
      prevSegments: cloneCells(segments),
      direction: { ...DIRECTIONS.right },
      palette: PLAYER_PALETTE,
      frozenUntil: 0,
      alive: true,
      colorIndex: 0,
    };
  }

  function startLevelAttempt(levelId) {
    const level = LEVELS[clamp(Math.floor(Number(levelId) || 1), 1, 20) - 1];
    syncLives();
    if (save.lives <= 0 && !isClearedLevel(level.id)) {
      openCampaignMap({ selected: level.id, silent: true });
      return;
    }

    resetTransientState();
    state.status = "playing";
    state.levelId = level.id;
    state.level = level.id;
    state.levelData = level;
    state.target = level.target;
    state.briefLevelId = level.id;
    applyLevelLayout(level);

    save.selectedLevel = level.id;
    persistSave();

    state.snakes = [createPlayerSnake()];
    state.whiteSnake = null;
    state.nextWhiteTickAt = WHITE_CYCLE_MS;
    state.ballSpawnAccumulator = 0;
    state.stepAccumulator = 0;
    state.whiteAccumulator = 0;
    state.gameTime = 0;
    state.elapsed = 0;

    spawnInitialBalls(INITIAL_ORBS);

    setVisibleOverlay(null);
    setControlState();
    renderSidebar(level);
    updateHud(true);
    focusGameCanvas();

    Sound.play("start");
    announce(
      `Level ${level.id}, ${level.name}. Target ${level.target} points. ${level.timeLimit ? "90 second limit." : "No time limit. Watch for the white snake."}`,
    );
  }

  function pauseGame() {
    if (state.status !== "playing") return;

    state.status = "paused";
    setControlState();
    refreshPauseLivesUI();
    setVisibleOverlay("pause", { focus: true });
    updateHud(true);

    Sound.play("pause");
    announce("Game paused. Press Space to resume.");
  }

  function refreshPauseLivesUI(now = Date.now()) {
    syncLives(now);
    const lives = save.lives;
    const nextLifeMs = getNextLifeRemainingMs(now);
    const clearedPractice = isClearedLevel(state.levelId);

    if (clearedPractice) {
      dom.pauseLivesNote.textContent =
        "Cleared level practice: restarting or quitting costs no life.";
      dom.pauseLivesNote.classList.remove("is-danger");
      dom.pauseRestartButton.disabled = false;
      dom.quitButton.disabled = false;
      refreshSidebarLivesUI(now);
      return;
    }

    if (lives <= 1) {
      dom.pauseLivesNote.textContent =
        "This is your last life. Restarting or quitting spends it; a new life returns 1 hour later.";
      dom.pauseLivesNote.classList.add("is-danger");
    } else {
      const nextText =
        lives < MAX_LIVES
          ? ` Next life in ${formatLongCountdown(nextLifeMs)}.`
          : "";
      dom.pauseLivesNote.textContent = `${lives} of ${MAX_LIVES} lives left. Restart or quit spends 1.${nextText}`;
      dom.pauseLivesNote.classList.remove("is-danger");
    }
    dom.pauseRestartButton.disabled = lives <= 0;
    dom.quitButton.disabled = lives <= 0;
    refreshSidebarLivesUI(now);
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

  function restartCurrentLevel() {
    if (state.status !== "playing" && state.status !== "paused") return;

    const levelId = state.levelId;
    const clearedPractice = isClearedLevel(levelId);
    syncLives();
    Sound.play("click");

    if (!clearedPractice) {
      if (!spendLife()) {
        openCampaignMap({ selected: levelId, silent: true });
        return;
      }
      if (save.lives <= 0) {
        openCampaignMap({ selected: levelId, silent: true });
        announce("Restart used your last life. One new life returns in 1 hour.");
        return;
      }
    }

    requestBrief(levelId, { silent: true });
    announce(
      clearedPractice
        ? `Restarting cleared level ${levelId}. Free practice — no life lost.`
        : `Restarting level ${levelId}. 1 life lost. ${save.lives} lives left.`,
    );
  }

  function quitCurrentLevel() {
    if (state.status !== "playing" && state.status !== "paused") return;

    const levelId = state.levelId;
    const clearedPractice = isClearedLevel(levelId);
    syncLives();
    Sound.play("click");

    if (!clearedPractice) {
      if (!spendLife()) {
        openCampaignMap({ selected: levelId, silent: true });
        return;
      }
    }

    openCampaignMap({ selected: levelId, silent: true });
    announce(
      clearedPractice
        ? "Quit cleared level. Free practice — no life lost."
        : save.lives <= 0
          ? "Quit level. That was your last life; one new life returns in 1 hour."
          : `Quit level. 1 life lost. ${save.lives} lives left.`,
    );
  }

  function getEndReasonInfo(reason) {
    const reasons = {
      wall: { label: "WALL IMPACT", title: "Level <span>failed.</span>" },
      self: { label: "SELF COLLISION", title: "Level <span>failed.</span>" },
      bomb: { label: "BOMB DETONATED", title: "Bomb goes <span>boom.</span>" },
      white: { label: "CAUGHT BY WHITE SNAKE", title: "Hunter <span>caught you.</span>" },
      floor: { label: "SCORE FLOOR -25", title: "Floor <span>breached.</span>" },
      time: { label: "TIME EXPIRED", title: "Time <span>called.</span>" },
      splitHead: { label: "HEAD-ON COLLISION", title: "Head-on <span>crash.</span>" },
      eaten: { label: "SWALLOWED BY YOUR SPLIT", title: "Level <span>failed.</span>" },
    };
    return reasons[reason] || { label: "LEVEL FAILED", title: "Level <span>failed.</span>" };
  }

  function refreshGameOverLivesUI(now = Date.now()) {
    if (state.status !== "gameover") return;
    syncLives(now);
    const lives = save.lives;
    const nextLifeMs = getNextLifeRemainingMs(now);
    const clearedPractice = isClearedLevel(state.levelData?.id);

    if (clearedPractice) {
      dom.retryButton.disabled = false;
      dom.retryButton.innerHTML = 'Try again <kbd>Enter</kbd>';
      dom.gameOverLockNote.classList.remove("is-locked");
      const nextText =
        lives < MAX_LIVES
          ? ` Next life in ${formatLongCountdown(nextLifeMs)}.`
          : "";
      dom.gameOverLockNote.textContent = `Cleared level practice — no life lost. ${lives} of ${MAX_LIVES} lives remaining.${nextText}`;
    } else if (lives > 0) {
      dom.retryButton.disabled = false;
      dom.retryButton.innerHTML = 'Try again <kbd>Enter</kbd>';
      dom.gameOverLockNote.classList.remove("is-locked");
      const nextText =
        lives < MAX_LIVES
          ? ` Next life in ${formatLongCountdown(nextLifeMs)}.`
          : "";
      dom.gameOverLockNote.textContent = `1 life lost. ${lives} of ${MAX_LIVES} lives remaining.${nextText}`;
    } else {
      dom.retryButton.disabled = true;
      dom.retryButton.textContent = "Out of lives";
      dom.gameOverLockNote.classList.add("is-locked");
      const countdown = formatLongCountdown(nextLifeMs);
      dom.gameOverLockNote.innerHTML =
        `No lives left. Next life returns in <strong>${countdown}</strong> (1 life per hour). You can play again as soon as it arrives.`;
    }
    refreshSidebarLivesUI(now);
  }

  function endGame(reason, collisionCell = null) {
    if (state.status !== "playing") return;

    state.status = "gameover";
    state.directionQueue = [];
    syncLives();
    const level = state.levelData;
    // Replaying a level that is already cleared is free practice: failing,
    // restarting or quitting it never spends a life.
    const clearedPractice = isClearedLevel(level.id);
    if (!clearedPractice) {
      spendLife();
    }
    const previousBest = getBestForLevel(level.id);
    const isNewRecord = state.score > previousBest && state.score > 0;
    if (state.score > previousBest) {
      save.bestScores[level.id] = state.score;
    }
    persistSave();

    const head = collisionCell ?? getMainSnake()?.segments?.[0] ?? { x: 15, y: 9 };
    const impactCell = {
      x: clamp(head.x, 0, COLS - 1),
      y: clamp(head.y, 0, ROWS - 1),
    };

    const isTime = reason === "time";
    const isBomb = reason === "bomb";
    const isWhite = reason === "white";

    if (isTime) {
      burstParticles(impactCell.x + 0.5, impactCell.y + 0.5, {
        count: prefersReducedMotion ? 8 : 22,
        colors: ["#ffd071", "#fff4c8", "#ff9c66"],
        speed: 3,
        size: 0.06,
      });
      state.shake = prefersReducedMotion ? 0 : 2.4;
      Sound.play("timeUp");
    } else {
      burstParticles(impactCell.x + 0.5, impactCell.y + 0.5, {
        count: prefersReducedMotion ? 12 : (isBomb ? 52 : 34),
        colors: isWhite
          ? ["#ffffff", "#c9d5ea", "#ff657d"]
          : isBomb
            ? ["#ffb347", "#ff657d", "#fff0c8", "#202838"]
            : ["#ff657d", "#ffb36b", "#ffeff5"],
        speed: isBomb ? 5.4 : 4.5,
        size: isBomb ? 0.095 : 0.08,
      });
      state.shake = prefersReducedMotion ? 0 : (isBomb ? 7.5 : 5.8);
      Sound.play(isBomb ? "bomb" : "crash");
    }

    const info = getEndReasonInfo(reason);
    dom.gameOverReason.textContent = `${info.label} · LEVEL ${pad2(level.id)} ${level.special ? "SPECIAL" : "NORMAL"}`;
    dom.gameOverTitle.innerHTML = info.title;
    dom.finalScore.textContent = `${formatPoints(state.score)} / ${state.target}`;
    dom.finalBalls.textContent = String(state.ballsEaten);
    dom.finalTime.textContent = formatDuration(state.elapsed);
    dom.finalDivisions.textContent = String(state.divisions);
    dom.finalLives.textContent = `${save.lives} / ${MAX_LIVES}`;
    dom.newRecordBadge.hidden = !isNewRecord;

    refreshGameOverLivesUI();
    updateHud(true);
    setControlState();
    setVisibleOverlay("gameover", { focus: true });

    const resultMessage = clearedPractice
      ? `Cleared level practice failed — no life lost. ${save.lives} lives left.`
      : isNewRecord
        ? `Level failed, but ${state.score} is a new best for level ${level.id}. ${save.lives} lives left.`
        : `Level failed. ${state.score} of ${state.target} points. ${save.lives} lives left.`;
    announce(resultMessage);

    window.clearTimeout(recordSoundTimer);
    if (isNewRecord) {
      recordSoundTimer = window.setTimeout(() => {
        if (state.status === "gameover") Sound.play("record");
      }, 540);
    }
  }

  function completeLevel() {
    if (state.status !== "playing") return;

    state.status = "level-complete";
    state.directionQueue = [];
    const level = state.levelData;

    const previousBest = getBestForLevel(level.id);
    const isNewRecord = state.score > previousBest;
    if (state.score > previousBest) save.bestScores[level.id] = state.score;

    if (!save.cleared.includes(level.id)) {
      save.cleared.push(level.id);
      save.cleared.sort((a, b) => a - b);
    }
    save.unlocked = Math.max(save.unlocked, Math.min(20, level.id + 1));
    save.selectedLevel = level.id < 20 ? level.id + 1 : 20;
    persistSave();

    const head = getMainSnake()?.segments?.[0] || { x: COLS / 2, y: ROWS / 2 };
    burstParticles(head.x + 0.5, head.y + 0.5, {
      count: prefersReducedMotion ? 12 : 40,
      colors: ["#ffd071", "#66ffc7", "#ffffff", "#63d9ff"],
      speed: 4.2,
      size: 0.075,
    });
    state.shake = prefersReducedMotion ? 0 : 2.2;

    const campaignComplete = level.id === 20;
    dom.clearEyebrow.textContent = campaignComplete
      ? "CAMPAIGN COMPLETE · ALL 20 LEVELS CLEARED"
      : `LEVEL ${pad2(level.id)} CLEARED · NO LIFE LOST`;
    dom.clearTitle.innerHTML = campaignComplete
      ? 'Campaign <span>complete.</span>'
      : 'Level <span>clear.</span>';
    dom.clearScore.textContent = `${formatPoints(state.score)} / ${state.target}`;
    dom.clearBalls.textContent = String(state.ballsEaten);
    dom.clearTime.textContent = formatDuration(state.elapsed);
    dom.clearDivisions.textContent = String(state.divisions);
    dom.clearLives.textContent = `${save.lives} / ${MAX_LIVES}`;
    dom.clearBestBadge.hidden = !isNewRecord;

    if (campaignComplete) {
      dom.clearNote.textContent = "Every level cleared. The serpent stands alone.";
      dom.nextLevelButton.innerHTML = "Campaign map";
      dom.clearMapButton.hidden = true;
    } else {
      const next = LEVELS[level.id];
      dom.clearNote.textContent =
        `Level ${pad2(next.id)} — ${next.name}${next.special ? " (SPECIAL)" : ""} unlocked. Your lives are untouched.`;
      dom.nextLevelButton.innerHTML = `Next level · ${pad2(next.id)} <kbd>Enter</kbd>`;
      dom.clearMapButton.hidden = false;
    }

    Sound.play("level");
    updateHud(true);
    setControlState();
    setVisibleOverlay("levelClear", { focus: true });
    announce(
      campaignComplete
        ? "Campaign complete! All 20 levels cleared."
        : `Level ${level.id} cleared. Level ${level.id + 1} unlocked.`,
    );

    window.clearTimeout(recordSoundTimer);
    if (isNewRecord) {
      recordSoundTimer = window.setTimeout(() => {
        if (state.status === "level-complete") Sound.play("record");
      }, 420);
    }
  }

  function retryFromGameOver() {
    if (state.status !== "gameover") return;
    syncLives();
    if (save.lives <= 0 && !isClearedLevel(state.levelId)) {
      refreshGameOverLivesUI();
      return;
    }
    requestBrief(state.levelId);
  }

  function goToNextLevel() {
    if (state.status !== "level-complete") return;
    if (state.levelId >= 20) {
      openCampaignMap({ selected: 20 });
    } else {
      requestBrief(state.levelId + 1);
    }
  }

  /* ==========================================================================
     8. Input
     ========================================================================== */

  function queueDirection(name) {
    if (state.status !== "playing") return;
    const next = DIRECTIONS[name];
    if (!next) return;

    const main = getMainSnake();
    const lastQueued =
      state.directionQueue[state.directionQueue.length - 1] ??
      (main ? main.direction : DIRECTIONS.right);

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

  function getAudioUiState() {
    if (Sound.muted) return "muted";
    if (Music.running && Sound.context && Sound.context.state === "running") {
      return "on";
    }
    return "needs-unlock";
  }

  function syncSoundUI() {
    const stateName = getAudioUiState();
    if (stateName === soundUiState) return;
    soundUiState = stateName;

    const muted = stateName === "muted";
    const needsUnlock = stateName === "needs-unlock";
    dom.soundToggle.classList.toggle("is-muted", muted);
    dom.soundToggle.classList.toggle("needs-unlock", needsUnlock);
    dom.soundToggle.setAttribute(
      "aria-label",
      muted
        ? "Unmute sound and music"
        : needsUnlock
          ? "Click to enable sound and music"
          : "Mute sound and music",
    );
    dom.soundToggle.title = muted
      ? "Unmute sound and music (M)"
      : needsUnlock
        ? "Click to enable sound and music (M)"
        : "Mute sound and music (M)";
    for (const hint of dom.audioHints) {
      hint.hidden = !needsUnlock;
    }
  }

  function toggleSound() {
    Sound.muted = !Sound.muted;
    save.muted = Sound.muted;
    persistSave();

    if (!Sound.muted) {
      Music.ensureStarted();
      Sound.play("click");
      announce("Sound and music on.");
    } else {
      Music.suspend();
      announce("Sound and music muted.");
    }
    syncSoundUI();
  }

  function handleSoundToggle() {
    // Browsers block autoplay until the first gesture. If the game is silent
    // only because audio has not been unlocked yet, the first click/press on
    // the sound control should turn sound on instead of "muting" silence.
    if (!Sound.muted && getAudioUiState() === "needs-unlock") {
      Sound.ensureContext();
      Music.ensureStarted();
      Sound.play("click");
      announce("Sound and music on.");
      syncSoundUI();
      return;
    }
    toggleSound();
  }

  function unlockAudioFromGesture(event) {
    if (Sound.muted) return;
    if (Music.running && Sound.context?.state === "running") return;
    if (event?.key?.toLowerCase?.() === "m") return;
    if (
      event?.target instanceof Element &&
      event.target.closest("#soundToggle")
    ) {
      return;
    }
    Music.ensureStarted();
  }

  function attemptAutoplayAudio() {
    // Try to start immediately when the browser permits autoplay. If the
    // browser blocks it, the UI shows a sound-off icon + tap/click hint and
    // starts on the very first user gesture instead.
    if (Sound.muted) return;
    try {
      Sound.ensureContext();
      if (Sound.context?.state === "running") Music.ensureStarted();
    } catch {
      // Autoplay blocked; first-gesture unlock handles it.
    }
    syncSoundUI();
  }

  function bindInput() {
    // Browser audio policies require a user gesture before music can begin.
    // Listen on several gesture events so click/tap/key reliably resume audio.
    for (const eventName of [
      "pointerdown",
      "pointerup",
      "click",
      "touchstart",
      "touchend",
      "keydown",
    ]) {
      window.addEventListener(eventName, unlockAudioFromGesture, {
        capture: true,
        passive: true,
      });
    }

    window.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();
      const interactive = isInteractiveTarget(event.target);

      // Keep game shortcuts from firing behind the account modal. Native form
      // controls (typing, Enter submit, Tab) keep working normally.
      if (dom.accountOverlay.classList.contains("is-visible")) {
        if (key === "escape") {
          event.preventDefault();
          closeAccountOverlay();
        }
        return;
      }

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

      if (key === "q" && state.status === "playing") {
        event.preventDefault();
        attemptSplit();
        return;
      }

      if (key === "m") {
        event.preventDefault();
        handleSoundToggle();
        return;
      }

      if (event.code === "Space") {
        if (state.status === "playing" || state.status === "paused") {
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
          handleStartButton();
        } else if (state.status === "brief") {
          event.preventDefault();
          beginBriefLevel();
        } else if (state.status === "gameover") {
          event.preventDefault();
          retryFromGameOver();
        } else if (state.status === "level-complete") {
          event.preventDefault();
          goToNextLevel();
        } else if (state.status === "paused") {
          event.preventDefault();
          resumeGame();
        }
      }
    });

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

    dom.startButton.addEventListener("click", handleStartButton);
    dom.levelMap.addEventListener("click", (event) => {
      const button = event.target.closest(".level-node");
      if (!button || button.disabled) return;
      selectLevel(Number(button.dataset.level));
    });

    dom.beginLevelButton.addEventListener("click", beginBriefLevel);
    dom.briefBackButton.addEventListener("click", () => {
      Sound.play("click");
      openCampaignMap({ selected: state.briefLevelId });
    });

    dom.pauseButton.addEventListener("click", () => {
      Sound.play("click");
      togglePause();
    });
    dom.restartButton.addEventListener("click", restartCurrentLevel);
    dom.resumeButton.addEventListener("click", resumeGame);
    dom.pauseRestartButton.addEventListener("click", restartCurrentLevel);
    dom.quitButton.addEventListener("click", quitCurrentLevel);

    dom.retryButton.addEventListener("click", retryFromGameOver);
    dom.gameOverMapButton.addEventListener("click", () => {
      Sound.play("click");
      openCampaignMap({ selected: state.levelId });
    });

    dom.nextLevelButton.addEventListener("click", goToNextLevel);
    dom.clearMapButton.addEventListener("click", () => {
      Sound.play("click");
      openCampaignMap({ selected: save.selectedLevel });
    });

    dom.splitButton.addEventListener("click", () => {
      Sound.play("click");
      attemptSplit();
    });

    dom.soundToggle.addEventListener("click", handleSoundToggle);

    const toggleAccountOverlay = () => {
      Sound.play("click");
      if (dom.accountOverlay.classList.contains("is-visible")) {
        closeAccountOverlay();
      } else {
        openAccountOverlay();
      }
    };
    dom.accountButton.addEventListener("click", toggleAccountOverlay);
    dom.menuAccountButton.addEventListener("click", toggleAccountOverlay);
    dom.accountLoginTab.addEventListener("click", () => {
      Sound.play("click");
      setAccountTab("login", { focus: true });
    });
    dom.accountSignupTab.addEventListener("click", () => {
      Sound.play("click");
      setAccountTab("signup", { focus: true });
    });
    dom.loginForm.addEventListener("submit", handleAccountLoginSubmit);
    dom.signupForm.addEventListener("submit", handleAccountSignupSubmit);
    dom.accountCloseButton.addEventListener("click", () => {
      if (currentUser && accountSwitchMode) {
        accountSwitchMode = false;
        renderAccountUI();
        focusOverlayTarget(dom.accountCloseButton);
        return;
      }
      Sound.play("click");
      closeAccountOverlay();
    });
    dom.accountSwitchButton.addEventListener("click", () => {
      Sound.play("click");
      accountSwitchMode = true;
      renderAccountUI();
      setAccountTab("login", { focus: true });
    });
    dom.accountLogoutButton.addEventListener("click", handleAccountLogout);

    document.addEventListener("visibilitychange", () => {
      if (document.hidden && state.status === "playing") {
        pauseGame();
      }
      Music.setPageHidden(document.hidden);
    });
  }

  function handleStartButton() {
    if (state.status !== "menu") return;
    syncLives();
    if (save.lives <= 0 && !isClearedLevel(save.selectedLevel)) {
      refreshMenuLivesUI();
      return;
    }
    requestBrief(save.selectedLevel);
  }

  /* ==========================================================================
     9. Game tick — orbs, hazards, white snake, division & collisions
     ========================================================================== */

  function spawnBall({ forcedType = null, positiveOnly = false, lifetimeScale = 1 } = {}) {
    if (state.balls.length >= MAX_ORBS) return null;
    const cell = findFreeBallCell();
    if (!cell) return null;

    const type = forcedType || pickRandom(POSITIVE_BALLS);
    if (!BALL_TYPES[type]) return null;
    if (positiveOnly && BALL_TYPES[type].value < 0) return null;

    const lifetime = Math.max(300, Math.round(getBallLifetime() * lifetimeScale));
    const ball = {
      x: cell.x,
      y: cell.y,
      type,
      value: BALL_TYPES[type].value,
      spawnedAt: state.gameTime,
      expiresAt: state.gameTime + lifetime,
    };
    state.balls.push(ball);

    if (state.balls.length >= MAX_ORBS) corruptTenBalls();
    return ball;
  }

  function spawnInitialBalls(count) {
    const lifetime = getBallLifetime();
    for (let i = 0; i < count; i += 1) {
      const scale = 0.86 + i * 0.045;
      spawnBall({ forcedType: pickRandom(POSITIVE_BALLS), positiveOnly: true, lifetimeScale: scale });
    }
  }

  function findFreeBallCell() {
    const occupied = new Set();

    for (const snake of state.snakes) {
      for (const part of snake.segments) occupied.add(cellKey(part));
    }
    for (const ball of state.balls) occupied.add(cellKey(ball));
    state.bombSet.forEach((key) => occupied.add(key));
    state.iceSet.forEach((key) => occupied.add(key));
    state.holeMap.forEach((_, key) => occupied.add(key));
    if (state.whiteHole) occupied.add(cellKey(state.whiteHole));
    if (state.whiteSnake) {
      for (const part of state.whiteSnake.segments) occupied.add(cellKey(part));
    }

    const free = [];
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if (!occupied.has(keyOf(x, y))) free.push({ x, y });
      }
    }

    return free.length > 0 ? pickRandom(free) : null;
  }

  /*
   * When the board first holds 10 orbs, three random orbs become red (-5) and
   * two become black (-3). The remaining five become blue, green or pink.
   */
  function corruptTenBalls() {
    if (state.balls.length !== MAX_ORBS) return;

    const indices = shuffle(state.balls.map((_, index) => index));
    const positiveRest = shuffle([
      "blue",
      "green",
      "pink",
      pickRandom(POSITIVE_BALLS),
      pickRandom(POSITIVE_BALLS),
    ]);
    const assigned = ["red", "red", "red", "black", "black", ...positiveRest];

    indices.forEach((ballIndex, position) => {
      const ball = state.balls[ballIndex];
      const type = assigned[position];
      ball.type = type;
      ball.value = BALL_TYPES[type].value;
      if (position < 5) {
        burstParticles(ball.x + 0.5, ball.y + 0.5, {
          count: prefersReducedMotion ? 3 : 7,
          colors: type === "red" ? ["#ff5262", "#ffb1a6"] : ["#4b566d", "#d6deee"],
          speed: 1.8,
          size: 0.04,
        });
      }
    });

    if (state.gameTime - state.lastCorruptionToastAt > 3500) {
      state.lastCorruptionToastAt = state.gameTime;
      showToast({
        icon: "!",
        title: "10 orbs corrupted",
        detail: "3 turned red (-5) and 2 turned black (-3).",
        tone: "danger",
      });
    }
  }

  function updateBallSpawning(deltaMs) {
    if (state.balls.length >= MAX_ORBS) {
      state.ballSpawnAccumulator = 0;
      return;
    }

    state.ballSpawnAccumulator += deltaMs;
    const interval = getBallSpawnInterval();
    let guard = 0;

    while (
      state.balls.length < MAX_ORBS &&
      state.ballSpawnAccumulator >= interval &&
      guard < 12
    ) {
      state.ballSpawnAccumulator -= interval;
      const spawned = spawnBall({ forcedType: pickRandom(POSITIVE_BALLS), positiveOnly: true });
      guard += 1;
      if (!spawned) {
        state.ballSpawnAccumulator = 0;
        break;
      }
    }
  }

  function updateTimers() {
    if (state.status !== "playing") return;

    // Regular levels end exactly when the 90-second clock hits zero.
    if (state.levelData.timeLimit && state.elapsed >= state.levelData.timeLimit) {
      endGame("time");
      return;
    }

    // Expired orbs vanish.
    if (state.balls.length > 0) {
      let removed = false;
      state.balls = state.balls.filter((ball) => {
        if (state.gameTime >= ball.expiresAt) {
          if (!prefersReducedMotion) {
            burstParticles(ball.x + 0.5, ball.y + 0.5, {
              count: 4,
              colors: [BALL_TYPES[ball.type].color, "#ffffff"],
              speed: 1.4,
              size: 0.035,
            });
          }
          removed = true;
          return false;
        }
        return true;
      });
      if (removed) updateHud();
    }

    // White snake 10-second cycle: emerge, hunt for 10s, return at next tick.
    if (state.levelData.chaser) {
      let guard = 0;
      while (state.gameTime >= state.nextWhiteTickAt && guard < 4) {
        state.nextWhiteTickAt += WHITE_CYCLE_MS;
        guard += 1;

        if (!state.whiteSnake) {
          spawnWhiteSnake();
          if (state.status !== "playing") return;
        } else if (state.whiteSnake.phase === "chasing") {
          beginWhiteReturn();
        }
      }
    }
  }

  function getWhiteStartDirection(hole) {
    if (hole.x === 0) return { ...DIRECTIONS.right };
    if (hole.x === COLS - 1) return { ...DIRECTIONS.left };
    return hole.y === 0 ? { ...DIRECTIONS.down } : { ...DIRECTIONS.up };
  }

  function spawnWhiteSnake() {
    const hole = state.whiteHole;
    if (!hole) return;

    state.whiteSnake = {
      id: "white",
      kind: "white",
      segments: [{ ...hole }],
      prevSegments: [{ ...hole }],
      direction: getWhiteStartDirection(hole),
      phase: "chasing",
      spawnedAt: state.gameTime,
      phaseStartedAt: state.gameTime,
      stepAccumulator: 0,
      stepInterval: state.levelData.chaser.step,
    };
    state.whiteAccumulator = 0;

    burstParticles(hole.x + 0.5, hole.y + 0.5, {
      count: prefersReducedMotion ? 8 : 22,
      colors: ["#ffffff", "#c6d0e4", "#7f899d"],
      speed: 3.2,
      size: 0.065,
    });
    state.shake = Math.max(state.shake, prefersReducedMotion ? 0 : 1.6);
    Sound.play("white");
    showToast({
      icon: "!",
      title: "White snake incoming",
      detail: "It hunts for 10 seconds. Any contact is game over.",
      tone: "danger",
    });
    announce("White snake has emerged from the grey hole.");
    checkWhiteCollision();
  }

  function beginWhiteReturn() {
    const white = state.whiteSnake;
    if (!white || white.phase !== "chasing") return;

    white.phase = "returning";
    white.phaseStartedAt = state.gameTime;
    white.stepAccumulator = 0;
    white.stepInterval = WHITE_RETURN_STEP_MS;
    showToast({
      icon: "↩",
      title: "White snake retreating",
      detail: "It is heading back to its grey hole.",
      tone: "special",
    });
    Sound.play("return");
    announce("White snake is returning to its hole.");
  }

  function finishWhiteReturn() {
    const hole = state.whiteHole;
    if (hole) {
      burstParticles(hole.x + 0.5, hole.y + 0.5, {
        count: prefersReducedMotion ? 5 : 12,
        colors: ["#c6d0e4", "#ffffff", "#778196"],
        speed: 2.2,
        size: 0.05,
      });
    }
    state.whiteSnake = null;
    state.whiteAccumulator = 0;
  }

  function getWhiteTarget(cfg) {
    const main = getMainSnake();
    if (!main) return { x: COLS - 1, y: ROWS - 1 };
    let tx = main.segments[0].x;
    let ty = main.segments[0].y;
    const lead = cfg.lead || 0;
    if (lead > 0) {
      const nx = tx + main.direction.x * lead;
      const ny = ty + main.direction.y * lead;
      if (inBounds(nx, ny)) {
        tx = nx;
        ty = ny;
      }
    }
    return { x: tx, y: ty };
  }

  function pickWhiteChaseDirection(white) {
    const cfg = state.levelData.chaser;
    const head = white.segments[0];
    const target = getWhiteTarget(cfg);
    const reverse = { x: -white.direction.x, y: -white.direction.y };

    // Own body blocks movement; the tail cell is about to move, so allow it.
    const blocked = new Set();
    for (let i = 0; i < white.segments.length - 1; i += 1) {
      blocked.add(cellKey(white.segments[i]));
    }

    if (cfg.ai === "hunter" || cfg.ai === "smart") {
      const step = bfsFirstStep(
        head,
        blocked,
        (x, y) => x === target.x && y === target.y,
        white.direction,
      );
      if (step) return step;
    }

    const candidates = [];
    for (const dir of DIRECTION_LIST) {
      if (dir.x === reverse.x && dir.y === reverse.y) continue;
      const nx = head.x + dir.x;
      const ny = head.y + dir.y;
      if (!inBounds(nx, ny)) continue;
      const key = keyOf(nx, ny);
      if (blocked.has(key)) continue;
      candidates.push({
        dir,
        distance: Math.abs(nx - target.x) + Math.abs(ny - target.y),
      });
    }

    if (candidates.length === 0) {
      for (const dir of DIRECTION_LIST) {
        if (dir.x === reverse.x && dir.y === reverse.y) continue;
        const nx = head.x + dir.x;
        const ny = head.y + dir.y;
        if (!inBounds(nx, ny)) continue;
        candidates.push({
          dir,
          distance: Math.abs(nx - target.x) + Math.abs(ny - target.y),
        });
      }
    }

    if (candidates.length === 0) return { ...white.direction };

    if (cfg.mistake && Math.random() < cfg.mistake) {
      return { ...pickRandom(candidates).dir };
    }

    candidates.sort((a, b) => a.distance - b.distance);
    const best = candidates.filter((item) => item.distance === candidates[0].distance);
    return { ...pickRandom(best).dir };
  }

  function pickWhiteReturnDirection(white) {
    const hole = state.whiteHole;
    const head = white.segments[0];
    if (!hole || sameCell(head, hole)) return null;

    const step = bfsFirstStep(
      head,
      new Set(),
      (x, y) => x === hole.x && y === hole.y,
      white.direction,
    );
    if (step) return step;

    const reverse = { x: -white.direction.x, y: -white.direction.y };
    const options = DIRECTION_LIST.filter(
      (dir) =>
        !(dir.x === reverse.x && dir.y === reverse.y) &&
        inBounds(head.x + dir.x, head.y + dir.y),
    );
    if (options.length === 0) return { ...white.direction };
    options.sort(
      (a, b) =>
        Math.abs(head.x + a.x - hole.x) + Math.abs(head.y + a.y - hole.y) -
        (Math.abs(head.x + b.x - hole.x) + Math.abs(head.y + b.y - hole.y)),
    );
    return { ...options[0] };
  }

  function stepWhiteSnake() {
    const white = state.whiteSnake;
    if (!white) return;

    const phase = white.phase;
    const dir = phase === "chasing"
      ? pickWhiteChaseDirection(white)
      : pickWhiteReturnDirection(white);

    if (!dir) {
      if (phase === "returning") finishWhiteReturn();
      return;
    }

    white.prevSegments = cloneCells(white.segments);
    white.direction = { ...dir };
    const head = white.segments[0];
    const next = { x: head.x + dir.x, y: head.y + dir.y };
    if (!inBounds(next.x, next.y)) {
      if (phase === "returning") finishWhiteReturn();
      return;
    }

    white.segments.unshift(next);

    if (phase === "chasing") {
      const maxLength = Math.max(2, state.levelData.chaser.length || 6);
      if (white.segments.length > maxLength) white.segments.pop();
    } else if (white.segments.length > 1) {
      white.segments.pop();
    }

    if (checkWhiteCollision()) return;

    if (phase === "returning" && sameCell(next, state.whiteHole)) {
      finishWhiteReturn();
    }
  }

  function updateWhiteSnake(deltaMs) {
    if (state.status !== "playing") return;
    const white = state.whiteSnake;
    if (!white) return;

    const interval = white.phase === "chasing"
      ? state.levelData.chaser.step
      : WHITE_RETURN_STEP_MS;
    white.stepInterval = interval;
    white.stepAccumulator = (white.stepAccumulator || 0) + deltaMs;

    let guard = 0;
    while (
      state.status === "playing" &&
      state.whiteSnake &&
      state.whiteSnake.phase === white.phase &&
      state.whiteSnake.stepAccumulator >= interval &&
      guard < 10
    ) {
      state.whiteSnake.stepAccumulator -= interval;
      stepWhiteSnake();
      guard += 1;
    }

    if (state.whiteSnake && state.whiteSnake.stepAccumulator > interval * 4) {
      state.whiteSnake.stepAccumulator = 0;
    }
  }

  function checkWhiteCollision() {
    const white = state.whiteSnake;
    if (!white || white.segments.length === 0) return false;

    const whiteCells = new Set(white.segments.map(cellKey));
    for (const snake of state.snakes) {
      for (const part of snake.segments) {
        if (whiteCells.has(cellKey(part))) {
          endGame("white", part);
          return true;
        }
      }
    }
    return false;
  }

  function chooseSplitDirection(snake) {
    const head = snake.segments[0];
    const blocked = new Set();

    for (const other of state.snakes) {
      other.segments.forEach((part, index) => {
        if (other === snake && index === 0) return;
        blocked.add(cellKey(part));
      });
    }
    state.bombSet.forEach((key) => blocked.add(key));
    state.iceSet.forEach((key) => blocked.add(key));
    state.holeMap.forEach((_, key) => blocked.add(key));
    if (state.whiteHole) blocked.add(cellKey(state.whiteHole));
    if (state.whiteSnake) {
      for (const part of state.whiteSnake.segments) blocked.add(cellKey(part));
    }

    const positiveTargets = new Set();
    for (const ball of state.balls) {
      if (BALL_TYPES[ball.type].value > 0) positiveTargets.add(cellKey(ball));
      else blocked.add(cellKey(ball));
    }

    if (positiveTargets.size > 0) {
      const step = bfsFirstStep(
        head,
        blocked,
        (x, y) => positiveTargets.has(keyOf(x, y)),
        snake.direction,
      );
      if (step) return step;
    }

    const reverse = { x: -snake.direction.x, y: -snake.direction.y };
    const options = [];
    for (const dir of DIRECTION_LIST) {
      if (dir.x === reverse.x && dir.y === reverse.y) continue;
      const nx = head.x + dir.x;
      const ny = head.y + dir.y;
      if (!inBounds(nx, ny)) continue;
      const key = keyOf(nx, ny);
      if (blocked.has(key)) continue;
      const area = floodFillArea(nx, ny, blocked);
      const straightBonus =
        dir.x === snake.direction.x && dir.y === snake.direction.y ? 2 : 0;
      options.push({ dir, score: area + straightBonus });
    }

    if (options.length === 0) return { ...snake.direction };
    options.sort((a, b) => b.score - a.score);
    return { ...options[0].dir };
  }

  function getSplitMinScore(level = state.levelData) {
    const value = Number(level?.splitMinScore);
    return Number.isFinite(value) ? value : SPLIT_MIN_SCORE;
  }

  function canSplit() {
    if (state.status !== "playing" || !state.levelData?.divide) return false;
    const main = getMainSnake();
    if (!main || main.segments.length < SPLIT_MIN_LENGTH) return false;
    if (state.score < getSplitMinScore()) return false;
    if (isSnakeFrozen(main)) return false;
    return true;
  }

  function getSplitHint(level) {
    if (!level.divide) return "Split is not available on this level.";
    const minScore = getSplitMinScore(level);
    if (state.status !== "playing") {
      return `Split is available during play at ${minScore}+ points and 4+ segments (Q or Split button).`;
    }
    const main = getMainSnake();
    if (!main) return "Split is not available right now.";
    if (isSnakeFrozen(main)) return "Frozen — wait to thaw before splitting.";
    if (state.score < minScore) {
      return `Reach ${minScore} points to split (${formatPoints(state.score)}/${minScore}).`;
    }
    if (main.segments.length < SPLIT_MIN_LENGTH) {
      return `Need at least ${SPLIT_MIN_LENGTH} snake segments to split.`;
    }
    return `Split snake in half (Q or Split button) — pace ×${getSpeedMultiplier() * 2}, orbs spawn and fade ×2 faster.`;
  }

  function attemptSplit() {
    if (state.status !== "playing") return false;
    const level = state.levelData;
    if (!level.divide) {
      showToast({
        icon: "×",
        title: "Split locked",
        detail: "Split is not available on this level.",
        tone: "warn",
      });
      return false;
    }
    if (isSnakeFrozen(getMainSnake())) {
      showToast({
        icon: "❄",
        title: "Frozen solid",
        detail: "Wait for the thaw before splitting.",
        tone: "ice",
      });
      return false;
    }
    const minScore = getSplitMinScore(level);
    if (state.score < minScore) {
      showToast({
        icon: String(minScore),
        title: "Not enough points",
        detail: `Split unlocks at ${minScore} points.`,
        tone: "warn",
      });
      return false;
    }
    if (!getMainSnake() || getMainSnake().segments.length < SPLIT_MIN_LENGTH) {
      showToast({
        icon: "×",
        title: "Snake too short",
        detail: `You need at least ${SPLIT_MIN_LENGTH} segments to split.`,
        tone: "warn",
      });
      return false;
    }
    splitPlayerSnake();
    return true;
  }

  function splitPlayerSnake() {
    const main = getMainSnake();
    if (!main) return;

    const mid = Math.floor(main.segments.length / 2);
    if (mid < 1 || main.segments.length - mid < 1) return;

    const tailSegments = main.segments.slice(mid).map((part) => ({ ...part }));
    const cutCell = { ...main.segments[mid] };

    main.segments = main.segments.slice(0, mid);
    main.prevSegments = main.prevSegments.slice(0, mid);

    state.divisions += 1;
    state.splitCounter += 1;
    const splitIndex = state.snakes.filter((snake) => snake.kind === "split").length;
    const palette = SPLIT_PALETTES[splitIndex % SPLIT_PALETTES.length];

    const splitSnake = {
      id: `split-${state.splitCounter}`,
      kind: "split",
      segments: tailSegments,
      prevSegments: cloneCells(tailSegments),
      direction: { ...main.direction },
      palette,
      frozenUntil: 0,
      alive: true,
      colorIndex: splitIndex,
    };
    state.snakes.push(splitSnake);

    // Existing orbs also start fading twice as fast right now.
    for (const ball of state.balls) {
      const remaining = Math.max(0, ball.expiresAt - state.gameTime);
      const halved = Math.max(220, remaining / 2);
      ball.spawnedAt = state.gameTime;
      ball.expiresAt = state.gameTime + halved;
    }
    state.ballSpawnAccumulator = Math.min(
      state.ballSpawnAccumulator,
      getBallSpawnInterval(),
    );

    burstParticles(cutCell.x + 0.5, cutCell.y + 0.5, {
      count: prefersReducedMotion ? 8 : 22,
      colors: ["#fff2b5", "#66ffc7", "#ffffff"],
      speed: 3.4,
      size: 0.065,
    });
    state.shake = Math.max(state.shake, prefersReducedMotion ? 0 : 1.5);
    Sound.play("split");

    const multiplier = getSpeedMultiplier();
    showToast({
      icon: "×2",
      title: `Snake split · pace ×${multiplier}`,
      detail: `Orbs spawn and fade ×${multiplier} faster. Avoid head-on contact with your other half.`,
      tone: "split",
    });
    announce(`Snake split. Pace multiplied by ${multiplier}.`);
    updateHud();
  }

  function gameBurst(gridX, gridY, info) {
    const big = info.value >= 4;
    burstParticles(gridX + 0.5, gridY + 0.5, {
      count: prefersReducedMotion ? 6 : (big ? 24 : 15),
      colors: [info.color, info.glow, "#ffffff"],
      speed: big ? 3.5 : 2.5,
      size: big ? 0.07 : 0.055,
    });
  }

  function adjustScore(delta, gridX, gridY, color, size = 0.44, text = null) {
    state.score += delta;
    state.floaters.push({
      x: gridX + 0.5,
      y: gridY + 0.5,
      text: text ?? formatDelta(delta),
      color,
      life: 1,
      maxLife: 1,
      size,
    });
    popScoreValue();
    updateHud();

    if (state.status === "playing" && state.score <= NEGATIVE_FLOOR) {
      endGame("floor", { x: gridX, y: gridY });
    }
  }

  function popScoreValue() {
    dom.scoreValue.classList.remove("is-popping");
    void dom.scoreValue.offsetWidth;
    dom.scoreValue.classList.add("is-popping");
  }

  function stepGame() {
    if (state.status !== "playing") return;
    const main = getMainSnake();
    if (!main) return;

    state.tickCount += 1;
    const plans = [];

    // 1. Work out every snake's intended next cell.
    for (const snake of state.snakes) {
      const frozen = isSnakeFrozen(snake);
      if (frozen) {
        plans.push({
          snake,
          moving: false,
          nextHead: { ...snake.segments[0] },
          teleported: false,
          entryCell: null,
        });
        continue;
      }

      if (snake.kind === "main") {
        if (state.directionQueue.length > 0) {
          snake.direction = state.directionQueue.shift();
        }
      } else {
        const chosen = chooseSplitDirection(snake);
        if (chosen) snake.direction = { ...chosen };
      }

      const dir = snake.direction;
      const head = snake.segments[0];
      let nx = head.x + dir.x;
      let ny = head.y + dir.y;

      if (!inBounds(nx, ny)) {
        endGame("wall", { x: nx, y: ny });
        return;
      }

      let teleported = false;
      let entryCell = null;
      const partner = state.holeMap.get(keyOf(nx, ny));
      if (partner) {
        entryCell = { x: nx, y: ny };
        nx = partner.x;
        ny = partner.y;
        teleported = true;
      }

      const nextHead = { x: nx, y: ny };

      if (state.bombSet.has(keyOf(nx, ny))) {
        endGame("bomb", nextHead);
        return;
      }

      plans.push({ snake, moving: true, nextHead, teleported, entryCell });
    }

    // 2. Head-on collisions between divided snakes are instant game over.
    for (let i = 0; i < plans.length; i += 1) {
      for (let j = i + 1; j < plans.length; j += 1) {
        const a = plans[i];
        const b = plans[j];
        if (!a.moving && !b.moving) continue;

        if (sameCell(a.nextHead, b.nextHead)) {
          endGame("splitHead", a.nextHead);
          return;
        }

        if (
          a.moving &&
          b.moving &&
          sameCell(a.nextHead, b.snake.segments[0]) &&
          sameCell(b.nextHead, a.snake.segments[0])
        ) {
          endGame("splitHead", a.nextHead);
          return;
        }
      }
    }

    // 3. Build tentative post-move bodies (including growth / shrinking).
    for (const plan of plans) {
      if (!plan.moving) {
        plan.newSegments = cloneCells(plan.snake.segments);
        plan.ball = null;
        plan.ballInfo = null;
        continue;
      }

      const snake = plan.snake;
      const old = snake.segments;
      const nextHead = plan.nextHead;
      const ball = state.balls.find((item) => sameCell(item, nextHead)) || null;
      const info = ball ? BALL_TYPES[ball.type] : null;
      const grows = Boolean(info && info.value > 0);

      // The tail cell is vacated this tick unless the snake grows.
      const checkLength = grows ? old.length : Math.max(0, old.length - 1);
      for (let k = 0; k < checkLength; k += 1) {
        if (sameCell(old[k], nextHead)) {
          endGame("self", nextHead);
          return;
        }
      }

      const newSegments = [{ x: nextHead.x, y: nextHead.y }, ...cloneCells(old)];
      if (!grows) newSegments.pop();
      if (info && info.value < 0 && newSegments.length > 1) {
        newSegments.pop();
      }

      plan.newSegments = newSegments;
      plan.ball = ball;
      plan.ballInfo = info;
    }

    // 4. Head-vs-body collisions between divided snakes.
    const removed = new Set();
    for (let i = 0; i < plans.length; i += 1) {
      const attacker = plans[i];
      if (!attacker.moving || removed.has(i)) continue;
      const attackHead = attacker.newSegments[0];
      if (!attackHead) continue;

      for (let j = 0; j < plans.length; j += 1) {
        if (i === j || removed.has(j)) continue;
        const victim = plans[j];
        const body = victim.newSegments;
        if (body.length <= 1) continue;

        let hitIndex = -1;
        for (let k = 1; k < body.length; k += 1) {
          if (sameCell(body[k], attackHead)) {
            hitIndex = k;
            break;
          }
        }
        if (hitIndex === -1) continue;

        const hitTail = hitIndex === body.length - 1;
        const removedCount = hitTail ? body.length : body.length - hitIndex;
        const penalty = removedCount * SEGMENT_PENALTY;

        if (hitTail) {
          victim.newSegments = [];
          removed.add(j);
        } else {
          victim.newSegments = body.slice(0, hitIndex);
        }

        burstParticles(attackHead.x + 0.5, attackHead.y + 0.5, {
          count: prefersReducedMotion ? 6 : 18,
          colors: ["#ff657d", "#ffd071", "#ffffff"],
          speed: 3.2,
          size: 0.06,
        });
        state.shake = Math.max(state.shake, prefersReducedMotion ? 0 : 2.4);
        Sound.play("cut");

        adjustScore(
          -penalty,
          attackHead.x,
          attackHead.y,
          "#ff8b9a",
          0.47,
          hitTail ? `-${penalty} DEVOURED` : `-${penalty} CUT`,
        );
        if (state.status !== "playing") return;

        if (victim.snake.kind === "main" && victim.newSegments.length === 0) {
          endGame("eaten", attackHead);
          return;
        }
      }
    }

    // 5. Consume orbs for surviving moving heads.
    const eatenBalls = new Set();
    for (let i = 0; i < plans.length; i += 1) {
      const plan = plans[i];
      if (removed.has(i) || !plan.moving || !plan.ball) continue;
      const ball = plan.ball;
      if (!state.balls.includes(ball) || eatenBalls.has(ball)) continue;

      eatenBalls.add(ball);
      const info = plan.ballInfo;
      state.ballsEaten += 1;

      if (info.value > 0) {
        gameBurst(ball.x, ball.y, info);
        Sound.play(info.value >= 4 ? "pink" : "eat");
      } else {
        burstParticles(ball.x + 0.5, ball.y + 0.5, {
          count: prefersReducedMotion ? 5 : 16,
          colors: info.value === -5
            ? ["#ff5262", "#ffb1a6", "#5d0d17"]
            : ["#586278", "#d6deee", "#0b0f18"],
          speed: 2.6,
          size: 0.055,
        });
        state.shake = Math.max(state.shake, prefersReducedMotion ? 0 : 1.4);
        Sound.play("bad");
      }

      adjustScore(info.value, ball.x, ball.y, info.color, info.value > 0 ? 0.44 : 0.46);
      if (state.status !== "playing") return;
    }

    if (eatenBalls.size > 0) {
      state.balls = state.balls.filter((ball) => !eatenBalls.has(ball));
    }

    // 6. Commit moves, portal effects and frozen-block freezes.
    const nextSnakes = [];
    const movedSnakes = [];
    for (let i = 0; i < plans.length; i += 1) {
      const plan = plans[i];
      if (removed.has(i)) continue;
      const snake = plan.snake;

      if (!plan.moving) {
        // A frozen snake can still have its body cut by a moving head.
        if (plan.newSegments.length !== snake.segments.length) {
          snake.segments = plan.newSegments;
        }
        // Keep the frozen snake anchored to its current cells. Without this,
        // the renderer keeps interpolating from the pre-freeze position and
        // the snake visibly rewinds/glitches on every tick while frozen.
        snake.prevSegments = cloneCells(snake.segments);
      } else {
        snake.prevSegments = cloneCells(snake.segments);
        snake.segments = plan.newSegments;
        movedSnakes.push(snake);

        if (plan.teleported && plan.entryCell) {
          const pair = state.portals.find(
            (item) =>
              sameCell(item.a, plan.entryCell) || sameCell(item.b, plan.entryCell),
          );
          const color = pair?.color || "#b993ff";
          burstParticles(plan.entryCell.x + 0.5, plan.entryCell.y + 0.5, {
            count: prefersReducedMotion ? 4 : 12,
            colors: [color, "#ffffff"],
            speed: 2.4,
            size: 0.055,
          });
          burstParticles(plan.nextHead.x + 0.5, plan.nextHead.y + 0.5, {
            count: prefersReducedMotion ? 5 : 15,
            colors: [color, "#ffffff"],
            speed: 2.8,
            size: 0.06,
          });
          Sound.play("portal");
        }

        if (state.iceSet.has(keyOf(plan.nextHead.x, plan.nextHead.y))) {
          snake.frozenUntil = state.gameTime + FREEZE_MS;
          burstParticles(plan.nextHead.x + 0.5, plan.nextHead.y + 0.5, {
            count: prefersReducedMotion ? 5 : 14,
            colors: ["#b8f2ff", "#ffffff", "#58b8ff"],
            speed: 2.4,
            size: 0.055,
          });
          if (snake.kind === "main") {
            state.shake = Math.max(state.shake, prefersReducedMotion ? 0 : 1.2);
            Sound.play("freeze");
            showToast({
              icon: "❄",
              title: "Frozen for 7 seconds",
              detail: "The clock, orbs and white snake keep moving.",
              tone: "ice",
            });
            announce("Frozen for 7 seconds.");
          }
        }
      }

      nextSnakes.push(snake);
    }
    state.snakes = nextSnakes;

    // The arena backdrop reacts to every snake move (ripples, grass, dust,
    // sand puffs or treasure glints) without affecting gameplay.
    for (const snake of movedSnakes) {
      spawnThemeTrail(snake);
    }

    // Tail sparks for a little motion feedback.
    if (
      !prefersReducedMotion &&
      state.tickCount % 3 === 0 &&
      state.snakes.length > 0
    ) {
      const lead = state.snakes[0];
      if (lead.segments.length > 4 && !isSnakeFrozen(lead)) {
        const tail = lead.segments[lead.segments.length - 1];
        state.particles.push({
          x: tail.x + 0.5 + (Math.random() - 0.5) * 0.2,
          y: tail.y + 0.5 + (Math.random() - 0.5) * 0.2,
          vx: (Math.random() - 0.5) * 0.5,
          vy: (Math.random() - 0.5) * 0.5,
          life: 0.28,
          maxLife: 0.28,
          color: lead.palette.tail,
          size: 0.035,
          shape: "circle",
        });
      }
    }

    if (checkWhiteCollision()) return;

    if (state.score >= state.target) {
      completeLevel();
      return;
    }

    if (state.particles.length > MAX_PARTICLES) {
      state.particles.splice(0, state.particles.length - MAX_PARTICLES);
    }

    updateHud();
  }

  /* ==========================================================================
     10. Canvas drawing
     ========================================================================== */

  /* --- Themed arena backdrops ------------------------------------------- */

  let themeCache = { key: "", canvas: null };

  function getActiveThemeId() {
    const theme = state.levelData?.theme;
    return theme && THEMES[theme] ? theme : null;
  }

  function paintCellGrid(c, view, checker, grid, widthScale = 0.55) {
    const { w, h, cellW, cellH } = view;
    c.fillStyle = checker;
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if ((x + y) % 2 === 0) {
          c.fillRect(x * cellW, y * cellH, cellW, cellH);
        }
      }
    }
    c.beginPath();
    for (let x = 1; x < COLS; x += 1) {
      c.moveTo(x * cellW, 0);
      c.lineTo(x * cellW, h);
    }
    for (let y = 1; y < ROWS; y += 1) {
      c.moveTo(0, y * cellH);
      c.lineTo(w, y * cellH);
    }
    c.strokeStyle = grid;
    c.lineWidth = Math.max(1, board.dpr * widthScale);
    c.stroke();
  }

  function paintSoftPatches(c, view, patches, colors) {
    for (const patch of patches) {
      c.save();
      c.globalAlpha = patch.alpha;
      c.fillStyle = colors[patch.tone % colors.length];
      c.beginPath();
      c.ellipse(
        patch.x * view.w,
        patch.y * view.h,
        patch.rx * view.w,
        patch.ry * view.h,
        0,
        0,
        Math.PI * 2,
      );
      c.fill();
      c.restore();
    }
  }

  function ensureThemeCanvas(theme, level) {
    const key = `${level.id}:${theme}:${board.width}x${board.height}:${board.dpr}`;
    if (themeCache.key === key && themeCache.canvas) return themeCache.canvas;

    const canvas = document.createElement("canvas");
    canvas.width = board.width;
    canvas.height = board.height;
    const c = canvas.getContext("2d");
    const view = {
      c,
      w: board.width,
      h: board.height,
      u: board.unit,
      cellW: board.cellW,
      cellH: board.cellH,
    };
    drawThemeStatic(view, level.layout.themeProps || {}, theme);
    themeCache = { key, canvas };
    return canvas;
  }

  function getSnakeHotspotList() {
    const spots = [];
    for (const snake of state.snakes) {
      if (!snake.segments?.length) continue;
      spots.push({
        gx: snake.segments[0].x,
        gy: snake.segments[0].y,
        x: cellCenterX(snake.segments[0].x),
        y: cellCenterY(snake.segments[0].y),
        snake,
      });
    }
    if (state.whiteSnake?.segments?.length) {
      const head = state.whiteSnake.segments[0];
      spots.push({
        gx: head.x,
        gy: head.y,
        x: cellCenterX(head.x),
        y: cellCenterY(head.y),
        snake: state.whiteSnake,
      });
    }
    return spots;
  }

  function proximityToSnakes(x, y, spots, radius = 3.2) {
    let best = 0;
    for (const spot of spots) {
      const dist = Math.hypot(x - spot.x, y - spot.y);
      const amount = clamp(1 - dist / (board.unit * radius), 0, 1);
      if (amount > best) best = amount;
    }
    return best;
  }

  /* --- Grassland --------------------------------------------------------- */

  const GRASS_TUFT_COLORS = [
    ["#3f8a54", "#2f6e44", "#4f9b5f"],
    ["#4a9457", "#38794a", "#65b56f"],
    ["#347c4c", "#28643d", "#4b955b"],
  ];
  const GRASS_FLOWER_COLORS = [
    { petal: "#fff8e6", center: "#f5cf4c" },
    { petal: "#ffd0e2", center: "#f3b84b" },
    { petal: "#ffe36e", center: "#d98a2d" },
    { petal: "#bfdcff", center: "#f5d75c" },
    { petal: "#e3c7ff", center: "#f5d75c" },
  ];

  function paintGrassTuft(c, cx, cy, size, variant, sway = 0) {
    const palette = GRASS_TUFT_COLORS[variant % GRASS_TUFT_COLORS.length];
    c.save();
    c.lineCap = "round";
    for (let i = -2; i <= 2; i += 1) {
      const spread = i * size * 0.2;
      const tipX = cx + spread * 1.35 + sway * size * (0.55 + Math.abs(i) * 0.12);
      const tipY = cy - size * (0.5 + (2 - Math.abs(i)) * 0.16);
      c.strokeStyle = palette[(i + 2) % palette.length];
      c.lineWidth = Math.max(1.2, size * 0.075);
      c.beginPath();
      c.moveTo(cx + i * size * 0.07, cy);
      c.quadraticCurveTo(cx + spread, cy - size * 0.3, tipX, tipY);
      c.stroke();
    }
    c.restore();
  }

  function paintGrassFlower(c, cx, cy, radius, colorIndex, petals) {
    const palette = GRASS_FLOWER_COLORS[colorIndex % GRASS_FLOWER_COLORS.length];
    c.save();
    c.strokeStyle = "#2f6e44";
    c.lineWidth = Math.max(1.2, radius * 0.2);
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(cx, cy + radius * 1.55);
    c.quadraticCurveTo(cx - radius * 0.2, cy + radius * 0.6, cx, cy);
    c.stroke();
    for (let i = 0; i < petals; i += 1) {
      const angle = (i * Math.PI * 2) / petals;
      c.fillStyle = palette.petal;
      c.beginPath();
      c.ellipse(
        cx + Math.cos(angle) * radius * 0.58,
        cy + Math.sin(angle) * radius * 0.58,
        radius * 0.46,
        radius * 0.3,
        angle,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
    c.fillStyle = palette.center;
    c.beginPath();
    c.arc(cx, cy, radius * 0.34, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function paintMushroom(c, cx, cy, size, tone, u) {
    c.save();
    c.fillStyle = "rgba(0,0,0,0.18)";
    c.beginPath();
    c.ellipse(cx, cy + size * 0.05, size * 0.48, size * 0.16, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#efe2c2";
    c.strokeStyle = "rgba(60,40,25,0.45)";
    c.lineWidth = Math.max(1, u * 0.025);
    c.beginPath();
    c.roundRect(cx - size * 0.15, cy - size * 0.35, size * 0.3, size * 0.4, size * 0.1);
    c.fill();
    c.stroke();
    c.fillStyle = tone === 0 ? "#e8664e" : "#e89b45";
    c.beginPath();
    c.arc(cx, cy - size * 0.34, size * 0.45, Math.PI, 0);
    c.quadraticCurveTo(cx, cy - size * 0.24, cx - size * 0.45, cy - size * 0.34);
    c.fill();
    c.strokeStyle = "rgba(70,30,20,0.45)";
    c.stroke();
    c.fillStyle = "rgba(255,248,230,0.85)";
    for (const [dx, dy, r] of [[-0.18, -0.47, 0.075], [0.12, -0.55, 0.065], [0.23, -0.4, 0.05]]) {
      c.beginPath();
      c.arc(cx + dx * size, cy + dy * size, r * size, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  function drawGrasslandStatic(view, props) {
    const { c, w, h, u } = view;
    const bg = c.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#1b4731");
    bg.addColorStop(0.5, "#22553a");
    bg.addColorStop(1, "#173f2c");
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    paintSoftPatches(c, view, props.patches || [], ["#2f7249", "#123622", "#3c7d50", "#4d6b32"]);
    paintCellGrid(c, view, "rgba(235,255,225,0.02)", "rgba(222,255,218,0.055)");

    for (const stone of props.stones || []) {
      const cx = stone.x * w;
      const cy = stone.y * h;
      c.save();
      c.fillStyle = "rgba(8,24,16,0.25)";
      c.beginPath();
      c.ellipse(cx + u * 0.05, cy + u * 0.06, u * stone.rx * 1.1, u * stone.ry * 1.1, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = ["#737a6f", "#888d80", "#646b61"][stone.tone % 3];
      c.strokeStyle = "rgba(30,42,32,0.5)";
      c.lineWidth = Math.max(1, u * 0.03);
      c.beginPath();
      c.ellipse(cx, cy, stone.rx * u, stone.ry * u, 0, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.fillStyle = "rgba(255,255,255,0.16)";
      c.beginPath();
      c.ellipse(cx - u * stone.rx * 0.25, cy - u * stone.ry * 0.3, u * stone.rx * 0.4, u * stone.ry * 0.3, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    for (const tuft of props.tufts || []) {
      paintGrassTuft(c, tuft.x * w, tuft.y * h, u * tuft.s, tuft.variant);
    }

    for (const flower of props.flowers || []) {
      paintGrassFlower(
        c,
        flower.x * w,
        flower.y * h,
        u * 0.13 * flower.s,
        flower.color,
        flower.petals,
      );
    }

    for (const mush of props.mushrooms || []) {
      paintMushroom(c, mush.x * w, mush.y * h, u * 0.42 * mush.s, mush.tone, u);
    }
  }

  function paintButterfly(c, cx, cy, size, tone, flap, tilt) {
    const palettes = [
      ["#ffe27a", "#f2b33d"],
      ["#fff7e8", "#e8c58d"],
      ["#bfe0ff", "#7baee6"],
    ];
    const colors = palettes[tone % palettes.length];
    c.save();
    c.translate(cx, cy);
    c.rotate(tilt);
    c.globalAlpha = 0.82;
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side * (0.35 + flap * 0.65), 1);
      c.fillStyle = colors[0];
      c.beginPath();
      c.ellipse(size * 0.55, -size * 0.2, size * 0.52, size * 0.68, -0.35, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = colors[1];
      c.beginPath();
      c.ellipse(size * 0.38, size * 0.42, size * 0.34, size * 0.46, 0.25, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    c.fillStyle = "#3a2c20";
    c.beginPath();
    c.ellipse(0, 0, size * 0.14, size * 0.55, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function drawGrasslandDynamic(now, props) {
    const { width: w, height: h, unit: u } = board;
    const spots = getSnakeHotspotList();

    for (const mote of props.motes || []) {
      const x = mote.x * w + Math.sin(now / 3200 + mote.phase) * u * 0.7;
      const y = mote.y * h + Math.cos(now / 3900 + mote.phase * 1.3) * u * 0.5;
      ctx.save();
      ctx.globalAlpha = 0.18 + 0.16 * (0.5 + 0.5 * Math.sin(now / 900 + mote.phase));
      ctx.fillStyle = "#f4efc2";
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, u * 0.035 * mote.r), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    (props.butterflies || []).forEach((butterfly, index) => {
      const t = (now / 1000) * butterfly.speed + butterfly.phase;
      const cx = w * (0.5 + 0.36 * Math.sin(t * 0.75 + index * 1.9));
      const cy = h * (0.46 + 0.3 * Math.cos(t * 0.95 + index * 1.3));
      const flap = Math.abs(Math.sin(now / 80 + butterfly.phase));
      const tilt = Math.cos(t * 0.75 + index * 1.9) * 0.35;
      paintButterfly(ctx, cx, cy, u * 0.32, butterfly.tone, flap, tilt);
    });

    for (const tuft of props.foreground || []) {
      const cx = tuft.x * w;
      const cy = tuft.y * h;
      let sway = Math.sin(now / 760 + tuft.phase) * 0.16;
      let nearestSide = 1;
      let best = 0;
      for (const spot of spots) {
        const dist = Math.hypot(cx - spot.x, cy - spot.y);
        const amount = clamp(1 - dist / (u * 3.3), 0, 1);
        if (amount > best) {
          best = amount;
          nearestSide = cx >= spot.x ? 1 : -1;
        }
      }
      sway += best * nearestSide * 0.72;
      paintGrassTuft(ctx, cx, cy, u * 1.05 * tuft.s, tuft.variant, sway);
    }
  }

  /* --- Lotus pond -------------------------------------------------------- */

  const PAD_COLORS = [
    ["#2f7d55", "#58b47c", "#3d9668"],
    ["#26704e", "#4fa873", "#358962"],
    ["#3a8860", "#6bc28c", "#489e72"],
  ];
  const LOTUS_COLORS = [
    ["#ffd0e5", "#ff9ecf", "#f074b2"],
    ["#ffffff", "#ffe9f1", "#f3c9d8"],
    ["#fff4c2", "#ffd76e", "#f0ad49"],
  ];

  function paintLotusPad(c, cx, cy, radius, notch, tone, bob = 0) {
    const colors = PAD_COLORS[tone % PAD_COLORS.length];
    c.save();
    c.translate(cx, cy + bob);
    c.scale(1, 0.78);
    c.fillStyle = "rgba(2,18,26,0.3)";
    c.beginPath();
    c.arc(radius * 0.08, radius * 0.12, radius, 0, Math.PI * 2);
    c.fill();

    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, radius, notch + 0.3, notch + Math.PI * 2 - 0.3);
    c.closePath();
    const gradient = c.createRadialGradient(-radius * 0.25, -radius * 0.25, radius * 0.1, 0, 0, radius);
    gradient.addColorStop(0, colors[1]);
    gradient.addColorStop(1, colors[0]);
    c.fillStyle = gradient;
    c.fill();
    c.strokeStyle = "rgba(205,250,220,0.3)";
    c.lineWidth = Math.max(1, radius * 0.045);
    c.stroke();

    c.strokeStyle = "rgba(205,250,220,0.22)";
    c.lineWidth = Math.max(1, radius * 0.035);
    for (let i = 0; i < 8; i += 1) {
      const angle = notch + 0.62 + (i * (Math.PI * 2 - 1.24)) / 8;
      c.beginPath();
      c.moveTo(Math.cos(angle) * radius * 0.12, Math.sin(angle) * radius * 0.12);
      c.lineTo(Math.cos(angle) * radius * 0.82, Math.sin(angle) * radius * 0.82);
      c.stroke();
    }
    c.beginPath();
    c.arc(-radius * 0.12, -radius * 0.15, radius * 0.55, Math.PI * 1.05, Math.PI * 1.55);
    c.strokeStyle = "rgba(255,255,255,0.18)";
    c.lineWidth = Math.max(1, radius * 0.05);
    c.stroke();
    c.restore();
  }

  function paintLotusFlower(c, cx, cy, radius, tone, bob = 0) {
    const colors = LOTUS_COLORS[tone % LOTUS_COLORS.length];
    c.save();
    c.translate(cx, cy + bob);
    for (let layer = 0; layer < 2; layer += 1) {
      const count = layer === 0 ? 8 : 5;
      const length = layer === 0 ? radius : radius * 0.64;
      const width = layer === 0 ? radius * 0.34 : radius * 0.3;
      for (let i = 0; i < count; i += 1) {
        const angle = (i * Math.PI * 2) / count + layer * 0.45;
        c.save();
        c.rotate(angle);
        c.fillStyle = layer === 0 ? colors[1] : colors[0];
        c.strokeStyle = "rgba(130,55,95,0.25)";
        c.lineWidth = Math.max(1, radius * 0.04);
        c.beginPath();
        c.ellipse(0, -length * 0.56, width, length * 0.56, 0, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.restore();
      }
    }
    c.fillStyle = colors[2];
    c.beginPath();
    c.arc(0, 0, radius * 0.22, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#ffe9a3";
    c.beginPath();
    c.arc(-radius * 0.05, -radius * 0.05, radius * 0.09, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function paintReed(c, x, y, height, lean, cattail, tone, sway = 0) {
    const colors = tone === 0 ? ["#3f7f52", "#5aa26a"] : ["#356f49", "#4f955f"];
    c.save();
    c.lineCap = "round";
    const tipX = x + lean * height + sway * height;
    const tipY = y - height;
    c.strokeStyle = colors[0];
    c.lineWidth = Math.max(1.5, board.unit * 0.045);
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + lean * height * 0.35, y - height * 0.55, tipX, tipY);
    c.stroke();
    c.strokeStyle = colors[1];
    c.lineWidth = Math.max(1.2, board.unit * 0.03);
    c.beginPath();
    c.moveTo(x, y - height * 0.28);
    c.quadraticCurveTo(x + (lean + (lean > 0 ? -0.35 : 0.35)) * height * 0.5, y - height * 0.55, x + (lean + (lean > 0 ? -0.55 : 0.55)) * height * 0.7 + sway * height, y - height * 0.78);
    c.stroke();
    c.beginPath();
    c.moveTo(x, y - height * 0.14);
    c.quadraticCurveTo(x + (lean + (lean > 0 ? 0.35 : -0.35)) * height * 0.35, y - height * 0.36, x + (lean + (lean > 0 ? 0.55 : -0.55)) * height * 0.52 + sway * height, y - height * 0.56);
    c.stroke();
    if (cattail) {
      const midX = x + lean * height * 0.78 + sway * height * 0.85;
      const midY = y - height * 0.8;
      c.strokeStyle = "#5a3624";
      c.lineWidth = Math.max(2, board.unit * 0.075);
      c.beginPath();
      c.moveTo(midX, midY + board.unit * 0.1);
      c.lineTo(midX + lean * height * 0.1, midY - board.unit * 0.1);
      c.stroke();
      c.strokeStyle = colors[1];
      c.lineWidth = Math.max(1, board.unit * 0.025);
      c.beginPath();
      c.moveTo(midX + lean * height * 0.08, midY - board.unit * 0.08);
      c.lineTo(tipX, tipY);
      c.stroke();
    }
    c.restore();
  }

  function paintPondStone(c, cx, cy, rx, ry, tone, u) {
    c.save();
    c.fillStyle = "rgba(2,16,24,0.3)";
    c.beginPath();
    c.ellipse(cx + rx * 0.12, cy + ry * 0.22, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = ["#687a80", "#7b8b8e", "#586b72"][tone % 3];
    c.strokeStyle = "rgba(22,40,46,0.55)";
    c.lineWidth = Math.max(1, u * 0.03);
    c.beginPath();
    c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = "rgba(196,225,220,0.28)";
    c.beginPath();
    c.ellipse(cx - rx * 0.22, cy - ry * 0.28, rx * 0.42, ry * 0.28, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(80,130,90,0.45)";
    c.beginPath();
    c.ellipse(cx + rx * 0.2, cy - ry * 0.1, rx * 0.35, ry * 0.25, 0.2, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function drawPondStatic(view, props) {
    const { c, w, h, u } = view;
    const bg = c.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#062435");
    bg.addColorStop(0.5, "#0b3b50");
    bg.addColorStop(1, "#082a3c");
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    paintSoftPatches(c, view, props.patches || [], ["#124c64", "#031a27", "#0f445b"]);
    paintCellGrid(c, view, "rgba(190,240,250,0.025)", "rgba(180,235,248,0.06)");

    c.save();
    c.lineCap = "round";
    for (const caustic of props.caustics || []) {
      const x = caustic.x * w;
      const y = caustic.y * h;
      const len = caustic.len * w;
      c.strokeStyle = `rgba(168,232,242,${caustic.alpha})`;
      c.lineWidth = Math.max(1.2, u * 0.035);
      c.beginPath();
      c.moveTo(x - len / 2, y);
      c.quadraticCurveTo(x, y + caustic.curve * h, x + len / 2, y);
      c.stroke();
    }
    c.restore();

    for (const stone of props.stones || []) {
      paintPondStone(c, stone.x * w, stone.y * h, stone.rx * w, stone.ry * h, stone.tone, u);
    }

    for (const pad of props.pads || []) {
      const cx = pad.x * w;
      const cy = pad.y * h;
      const radius = u * pad.r;
      paintLotusPad(c, cx, cy, radius, pad.notch, pad.tone);
      if (pad.flower) {
        paintLotusFlower(c, cx, cy - radius * 0.12, radius * 0.52, pad.flowerTone);
      }
    }

    for (const reed of props.reeds || []) {
      paintReed(c, reed.x * w, reed.y * h, u * reed.h, reed.lean, reed.cattail, reed.tone);
    }
  }

  function paintKoi(c, x, y, angle, size, bodyColor, patchColor, wiggle) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.globalAlpha = 0.62;
    c.fillStyle = "rgba(2,18,26,0.25)";
    c.beginPath();
    c.ellipse(size * 0.06, size * 0.22, size * 0.7, size * 0.34, 0, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = bodyColor;
    c.beginPath();
    c.ellipse(0, 0, size * 0.72, size * 0.34, 0, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = patchColor;
    c.beginPath();
    c.ellipse(-size * 0.1, -size * 0.06, size * 0.26, size * 0.24, 0.2, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.ellipse(size * 0.28, size * 0.06, size * 0.15, size * 0.18, -0.2, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = bodyColor;
    c.beginPath();
    c.moveTo(-size * 0.62, 0);
    c.quadraticCurveTo(-size * 0.95, -size * 0.12 + wiggle * size * 0.2, -size * 1.05, wiggle * size * 0.28);
    c.quadraticCurveTo(-size * 0.94, size * 0.22 + wiggle * size * 0.2, -size * 0.62, size * 0.1);
    c.closePath();
    c.fill();

    c.fillStyle = bodyColor;
    c.beginPath();
    c.ellipse(-size * 0.05, -size * 0.34, size * 0.24, size * 0.12, -0.5, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.ellipse(-size * 0.05, size * 0.34, size * 0.22, size * 0.11, 0.5, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = "#1a1110";
    c.beginPath();
    c.arc(size * 0.45, -size * 0.09, Math.max(1.2, size * 0.055), 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(255,255,255,0.8)";
    c.beginPath();
    c.arc(size * 0.58, size * 0.04, size * 0.08, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function drawPondDynamic(now, props) {
    const { width: w, height: h, unit: u } = board;
    const spots = getSnakeHotspotList();

    ctx.save();
    ctx.lineCap = "round";
    for (let band = 0; band < 6; band += 1) {
      const baseY = h * (0.1 + band * 0.16);
      ctx.beginPath();
      for (let x = -u; x <= w + u; x += u * 0.45) {
        const y = baseY + Math.sin(x / (w * 0.16) + now / 1400 + band * 1.1) * u * 0.11;
        if (x === -u) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `rgba(174,233,243,${0.055 + (band % 2) * 0.025})`;
      ctx.lineWidth = Math.max(1.2, u * 0.035);
      ctx.stroke();
    }

    for (const caustic of props.caustics || []) {
      const x = caustic.x * w + Math.sin(now / 1500 + caustic.phase) * u * 0.35;
      const y = caustic.y * h + Math.cos(now / 1700 + caustic.phase) * u * 0.12;
      const len = caustic.len * w;
      ctx.strokeStyle = `rgba(190,244,250,${caustic.alpha * (0.7 + 0.3 * Math.sin(now / 900 + caustic.phase))})`;
      ctx.lineWidth = Math.max(1.2, u * 0.035);
      ctx.beginPath();
      ctx.moveTo(x - len / 2, y);
      ctx.quadraticCurveTo(x, y + caustic.curve * h, x + len / 2, y);
      ctx.stroke();
    }
    ctx.restore();

    for (const ripple of props.ambientRipples || []) {
      const phase = (now / 1000) * ripple.speed + ripple.phase;
      const progress = phase - Math.floor(phase);
      const cx = ripple.x * w;
      const cy = ripple.y * h;
      const radius = u * ripple.r * (0.25 + progress * 1.05);
      ctx.save();
      ctx.globalAlpha = (1 - progress) * 0.2;
      ctx.strokeStyle = "#b8edf8";
      ctx.lineWidth = Math.max(1, u * 0.03);
      ctx.beginPath();
      ctx.ellipse(cx, cy, radius, radius * 0.7, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Two koi glide slowly around the pond behind the playfield contents.
    const koiT = now / 10500;
    for (let i = 0; i < 2; i += 1) {
      const t = koiT + i * Math.PI;
      const cx = w * (0.5 + 0.37 * Math.cos(t));
      const cy = h * (0.52 + 0.3 * Math.sin(t * 2 + i * 0.8));
      const dx = -0.37 * Math.sin(t) * w;
      const dy = 0.6 * Math.cos(t * 2 + i * 0.8) * h;
      const angle = Math.atan2(dy, dx);
      paintKoi(
        ctx,
        cx,
        cy,
        angle,
        u * 0.66,
        i === 0 ? "#f08d43" : "#f4ede0",
        i === 0 ? "#f7ead5" : "#e5843e",
        Math.sin(now / 190 + i * 1.7),
      );
    }

    // Moving ripples hug the snakes that are actually in the water.
    for (let sIndex = 0; sIndex < state.snakes.length; sIndex += 1) {
      const snake = state.snakes[sIndex];
      for (let k = 0; k < snake.segments.length; k += 3) {
        const seg = snake.segments[k];
        const cx = cellCenterX(seg.x);
        const cy = cellCenterY(seg.y) + u * 0.1;
        const phase = ((now / 950) + k * 0.17 + sIndex * 0.31) % 1;
        const radius = u * (0.42 + phase * 0.72);
        ctx.save();
        ctx.globalAlpha = (1 - phase) * 0.34;
        ctx.strokeStyle = "#bff1fa";
        ctx.lineWidth = Math.max(1.2, u * 0.035);
        ctx.beginPath();
        ctx.ellipse(cx, cy, radius, radius * 0.68, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    for (const pad of props.foregroundPads || []) {
      const cx = pad.x * w;
      const cy = pad.y * h;
      const bob = Math.sin(now / 1250 + pad.phase) * u * 0.065;
      const radius = u * pad.r;
      paintLotusPad(ctx, cx, cy, radius, pad.notch, pad.tone, bob);
      if (pad.flower) {
        paintLotusFlower(ctx, cx, cy - radius * 0.12, radius * 0.5, pad.flowerTone, bob);
      }
      const near = proximityToSnakes(cx, cy, spots, 3);
      if (near > 0.01) {
        ctx.save();
        ctx.globalAlpha = near * 0.25;
        ctx.strokeStyle = "#d2f6fc";
        ctx.lineWidth = Math.max(1, u * 0.03);
        ctx.beginPath();
        ctx.ellipse(cx, cy + u * 0.08, radius * 1.5, radius * 1.05, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    for (const mote of props.motes || []) {
      const x = mote.x * w + Math.sin(now / 3600 + mote.phase) * u * 0.4;
      const y = mote.y * h - ((now / 90 + mote.phase * 40) % (h * 0.08));
      ctx.save();
      ctx.globalAlpha = 0.16 + 0.12 * Math.sin(now / 800 + mote.phase);
      ctx.fillStyle = "#d7f6ff";
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, u * 0.035 * mote.r), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /* --- Underground soil -------------------------------------------------- */

  const SOIL_ROCK_COLORS = ["#71665b", "#82715f", "#5c4c41", "#8e7c68"];

  function paintSoilRock(c, cx, cy, rx, ry, rot, tone, u) {
    c.save();
    c.translate(cx, cy);
    c.rotate(rot);
    c.fillStyle = "rgba(12,7,4,0.28)";
    c.beginPath();
    c.ellipse(rx * 0.14, ry * 0.32, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = SOIL_ROCK_COLORS[tone % SOIL_ROCK_COLORS.length];
    c.strokeStyle = "rgba(35,22,14,0.55)";
    c.lineWidth = Math.max(1, u * 0.028);
    c.beginPath();
    c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = "rgba(255,235,205,0.16)";
    c.beginPath();
    c.ellipse(-rx * 0.25, -ry * 0.26, rx * 0.46, ry * 0.3, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function paintSoilCrack(c, crack, w, h, u) {
    const x0 = crack.x * w;
    const y0 = crack.y * h;
    const length = crack.len * w * 0.75;
    let x = x0;
    let y = y0;
    let angle = crack.angle;
    c.save();
    c.strokeStyle = "rgba(22,12,7,0.62)";
    c.lineWidth = Math.max(1, u * 0.045);
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(x, y);
    for (let i = 0; i < 5; i += 1) {
      angle += Math.sin(crack.x * 31 + i * 2.7 + crack.y * 17) * 0.55;
      x += Math.cos(angle) * (length / 5);
      y += Math.sin(angle) * (length / 5);
      c.lineTo(x, y);
      if (i === 1 || i === 3) {
        const branchAngle = angle + (i === 1 ? 0.9 : -0.85);
        c.lineTo(x + Math.cos(branchAngle) * length * 0.16, y + Math.sin(branchAngle) * length * 0.16);
        c.moveTo(x, y);
      }
    }
    c.stroke();
    c.restore();
  }

  function paintRoot(c, root, w, h, u) {
    const x0 = root.x0 * w;
    const y0 = root.y0 * h;
    const cx1 = root.cx1 * w;
    const cy1 = root.cy1 * h;
    const cx2 = root.cx2 * w;
    const cy2 = root.cy2 * h;
    const x3 = root.x3 * w;
    const y3 = root.y3 * h;
    const mainWidth = u * 0.18 * root.width;

    c.save();
    c.lineCap = "round";
    c.lineJoin = "round";
    c.strokeStyle = "rgba(20,10,5,0.4)";
    c.lineWidth = mainWidth * 1.35;
    c.beginPath();
    c.moveTo(x0, y0);
    c.bezierCurveTo(cx1, cy1, cx2, cy2, x3, y3);
    c.stroke();

    c.strokeStyle = root.tone === 0 ? "#7a4e2f" : "#875a38";
    c.lineWidth = mainWidth;
    c.beginPath();
    c.moveTo(x0, y0);
    c.bezierCurveTo(cx1, cy1, cx2, cy2, x3, y3);
    c.stroke();

    c.strokeStyle = "rgba(196,150,103,0.42)";
    c.lineWidth = Math.max(1, mainWidth * 0.28);
    c.beginPath();
    c.moveTo(x0, y0);
    c.bezierCurveTo(cx1, cy1, cx2, cy2, x3, y3);
    c.stroke();

    const midX = (x0 + 3 * cx1 + 3 * cx2 + x3) / 8;
    const midY = (y0 + 3 * cy1 + 3 * cy2 + y3) / 8;
    c.strokeStyle = "rgba(122,78,47,0.75)";
    c.lineWidth = Math.max(1, mainWidth * 0.42);
    c.beginPath();
    c.moveTo(midX, midY);
    c.quadraticCurveTo(midX + u * 0.42, midY - u * 0.12, midX + u * 0.62, midY + u * 0.28);
    c.moveTo(midX + u * 0.12, midY + u * 0.04);
    c.quadraticCurveTo(midX - u * 0.18, midY + u * 0.26, midX - u * 0.08, midY + u * 0.5);
    c.stroke();
    c.restore();
  }

  function drawUndergroundStatic(view, props) {
    const { c, w, h, u } = view;
    const bg = c.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#331d12");
    bg.addColorStop(0.5, "#50301d");
    bg.addColorStop(1, "#3a2115");
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    paintSoftPatches(c, view, props.patches || [], ["#5c3822", "#24140c", "#442718", "#55331e"]);
    paintCellGrid(c, view, "rgba(255,225,190,0.022)", "rgba(255,220,180,0.055)");

    for (const strata of props.strata || []) {
      const baseY = strata.y * h;
      const amp = strata.amp * h;
      const thickness = strata.thickness * h;
      c.save();
      c.beginPath();
      for (let x = 0; x <= w; x += u * 0.6) {
        const y = baseY + Math.sin(x / (w * 0.14) + strata.phase) * amp;
        if (x === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      for (let x = w; x >= 0; x -= u * 0.6) {
        const y = baseY + thickness + Math.sin(x / (w * 0.14) + strata.phase + 0.25) * amp;
        c.lineTo(x, y);
      }
      c.closePath();
      c.fillStyle = strata.light ? "rgba(208,152,98,0.085)" : "rgba(22,11,6,0.2)";
      c.fill();
      c.restore();
    }

    for (const crack of props.cracks || []) {
      paintSoilCrack(c, crack, w, h, u);
    }

    for (const rock of props.rocks || []) {
      paintSoilRock(
        c,
        rock.x * w,
        rock.y * h,
        Math.max(2, rock.rx * w),
        Math.max(2, rock.ry * h),
        rock.rot,
        rock.tone,
        u,
      );
    }

    for (const root of props.roots || []) {
      paintRoot(c, root, w, h, u);
    }
  }

  function paintEarthworm(c, x, y, angle, length, amp, now, phase, u) {
    c.save();
    c.translate(x, y);
    for (let i = 0; i < length; i += 1) {
      const along = (i - (length - 1) / 2) * u * 0.115;
      const wave = Math.sin(now / 290 + phase + i * 0.85) * amp;
      const px = Math.cos(angle) * along - Math.sin(angle) * wave;
      const py = Math.sin(angle) * along + Math.cos(angle) * wave;
      const radius = u * (0.105 - i * 0.008);
      c.fillStyle = i === 0 ? "#c58e74" : i % 3 === 0 ? "#a66e58" : "#b67c64";
      c.strokeStyle = "rgba(74,42,32,0.55)";
      c.lineWidth = Math.max(1, u * 0.018);
      c.beginPath();
      c.arc(px, py, radius, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    c.restore();
  }

  function drawUndergroundDynamic(now, props) {
    const { width: w, height: h, unit: u } = board;

    for (const mote of props.motes || []) {
      const x = mote.x * w + Math.sin(now / 2800 + mote.phase) * u * 0.5;
      const y = ((mote.y * h - now / 26000 * u * mote.r) % h + h) % h;
      ctx.save();
      ctx.globalAlpha = 0.12 + 0.14 * (0.5 + 0.5 * Math.sin(now / 1100 + mote.phase));
      ctx.fillStyle = "#e6c27c";
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, u * 0.032 * mote.r), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const worm of props.worms || []) {
      const cx = worm.x * w + Math.sin(now / 2100 + worm.phase) * u * 0.7;
      const cy = worm.y * h + Math.cos(now / 2500 + worm.phase) * u * 0.5;
      const angle = worm.phase * 1.7 + Math.sin(now / 3300 + worm.phase) * 0.7;
      paintEarthworm(
        ctx,
        cx,
        cy,
        angle,
        worm.length,
        worm.amp * w,
        now,
        worm.phase,
        u,
      );
    }
  }

  /* --- Desert ------------------------------------------------------------ */

  function paintDesertRock(c, cx, cy, rx, ry, tone, u) {
    c.save();
    c.fillStyle = "rgba(40,24,8,0.25)";
    c.beginPath();
    c.ellipse(cx + rx * 0.15, cy + ry * 0.3, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = ["#7d6247", "#8c6f52", "#6c5540"][tone % 3];
    c.strokeStyle = "rgba(58,38,18,0.48)";
    c.lineWidth = Math.max(1, u * 0.028);
    c.beginPath();
    c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = "rgba(255,226,176,0.28)";
    c.beginPath();
    c.ellipse(cx - rx * 0.25, cy - ry * 0.26, rx * 0.42, ry * 0.3, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function paintShrub(c, cx, cy, size, tone, u) {
    c.save();
    c.strokeStyle = tone === 0 ? "#6c4a2c" : "#7b5736";
    c.lineWidth = Math.max(1.2, u * 0.035);
    c.lineCap = "round";
    for (let i = -2; i <= 2; i += 1) {
      c.beginPath();
      c.moveTo(cx, cy);
      c.quadraticCurveTo(
        cx + i * size * 0.2,
        cy - size * 0.38,
        cx + i * size * 0.42,
        cy - size * (0.5 + (i % 2 === 0 ? 0.18 : 0.04)),
      );
      c.stroke();
    }
    c.restore();
  }

  function paintCactus(c, cx, cy, height, arms, flower, tone, rotation, u) {
    const colors = tone === 0
      ? ["#1b3d2b", "#2c6645", "#428659", "#5d9c70"]
      : ["#183827", "#275c3f", "#3a7b52", "#548f65"];
    const thick = Math.max(height * 0.27, u * 0.22);

    c.save();
    c.translate(cx, cy);
    c.rotate(rotation);
    c.fillStyle = "rgba(35,20,6,0.3)";
    c.beginPath();
    c.ellipse(0, thick * 0.14, thick * 1.3, thick * 0.38, 0, 0, Math.PI * 2);
    c.fill();

    c.lineCap = "round";
    c.lineJoin = "round";
    const strokePath = (width, color, build) => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      build();
      c.stroke();
    };
    const armsPath = (width, color) => {
      if (arms >= 1) {
        strokePath(width, color, () => {
          c.moveTo(-thick * 0.18, -height * 0.4);
          c.lineTo(-thick * 1.12, -height * 0.4);
          c.lineTo(-thick * 1.12, -height * 0.72);
        });
      }
      if (arms >= 2) {
        strokePath(width, color, () => {
          c.moveTo(thick * 0.18, -height * 0.56);
          c.lineTo(thick * 1.02, -height * 0.56);
          c.lineTo(thick * 1.02, -height * 0.83);
        });
      }
    };
    const bodyPath = (width, color) => {
      strokePath(width, color, () => {
        c.moveTo(0, 0);
        c.lineTo(0, -height * 0.86);
      });
    };

    armsPath(thick * 0.72 + u * 0.06, colors[0]);
    bodyPath(thick + u * 0.07, colors[0]);
    armsPath(thick * 0.64, colors[1]);
    bodyPath(thick, colors[1]);

    c.save();
    c.globalAlpha = 0.55;
    c.strokeStyle = colors[3];
    c.lineWidth = Math.max(1, thick * 0.07);
    for (const dx of [-0.25, 0, 0.25]) {
      c.beginPath();
      c.moveTo(dx * thick, -height * 0.1);
      c.lineTo(dx * thick, -height * 0.82);
      c.stroke();
    }
    if (arms >= 1) {
      c.beginPath();
      c.moveTo(-thick * 1.12, -height * 0.46);
      c.lineTo(-thick * 1.12, -height * 0.7);
      c.stroke();
    }
    if (arms >= 2) {
      c.beginPath();
      c.moveTo(thick * 1.02, -height * 0.61);
      c.lineTo(thick * 1.02, -height * 0.8);
      c.stroke();
    }
    c.restore();

    c.fillStyle = "rgba(255,240,200,0.12)";
    c.beginPath();
    c.ellipse(-thick * 0.22, -height * 0.46, thick * 0.12, height * 0.28, 0, 0, Math.PI * 2);
    c.fill();

    if (flower) {
      const fx = 0;
      const fy = -height * 0.88;
      for (let i = 0; i < 5; i += 1) {
        const angle = (i * Math.PI * 2) / 5;
        c.fillStyle = i % 2 === 0 ? "#ff9ecf" : "#ffd0e4";
        c.beginPath();
        c.ellipse(
          fx + Math.cos(angle) * u * 0.075,
          fy + Math.sin(angle) * u * 0.075,
          u * 0.062,
          u * 0.04,
          angle,
          0,
          Math.PI * 2,
        );
        c.fill();
      }
      c.fillStyle = "#ffe07a";
      c.beginPath();
      c.arc(fx, fy, u * 0.045, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  function paintTumbleweed(c, x, y, radius, spin, u) {
    c.save();
    c.translate(x, y);
    c.rotate(spin);
    c.strokeStyle = "rgba(112,78,38,0.62)";
    c.lineWidth = Math.max(1.2, u * 0.032);
    for (let i = 0; i < 7; i += 1) {
      const angle = (i * Math.PI) / 7;
      c.beginPath();
      c.ellipse(0, 0, radius, radius * (0.5 + 0.42 * Math.sin(i * 1.7 + 0.3)), angle, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();
  }

  function drawDesertStatic(view, props) {
    const { c, w, h, u } = view;
    const bg = c.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#6d4825");
    bg.addColorStop(0.5, "#855a31");
    bg.addColorStop(1, "#684421");
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    paintSoftPatches(c, view, props.patches || [], ["#9d6f3b", "#52341a", "#7c532b"]);
    paintCellGrid(c, view, "rgba(255,240,200,0.025)", "rgba(255,236,195,0.06)");

    for (const dune of props.dunes || []) {
      const baseY = dune.y * h;
      const amp = dune.amp * h;
      const thickness = dune.thickness * h;
      c.save();
      c.beginPath();
      for (let x = 0; x <= w; x += u * 0.7) {
        const y = baseY + Math.sin(x / (w * 0.13) + dune.phase) * amp;
        if (x === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      for (let x = w; x >= 0; x -= u * 0.7) {
        const y = baseY + thickness + Math.sin(x / (w * 0.13) + dune.phase + 0.4) * amp;
        c.lineTo(x, y);
      }
      c.closePath();
      c.fillStyle = dune.light ? "rgba(205,153,86,0.17)" : "rgba(58,35,13,0.17)";
      c.fill();
      c.restore();
    }

    c.save();
    c.lineCap = "round";
    for (const ripple of props.sandRipples || []) {
      const x = ripple.x * w;
      const y = ripple.y * h;
      const len = ripple.len * w;
      c.strokeStyle = `rgba(238,203,139,${ripple.alpha})`;
      c.lineWidth = Math.max(1.2, u * 0.035);
      c.beginPath();
      c.moveTo(x - len / 2, y);
      c.quadraticCurveTo(x, y + ripple.curve * h, x + len / 2, y);
      c.stroke();
    }
    c.restore();

    for (const rock of props.rocks || []) {
      paintDesertRock(c, rock.x * w, rock.y * h, rock.rx * w, rock.ry * h, rock.tone, u);
    }

    for (const shrub of props.shrubs || []) {
      paintShrub(c, shrub.x * w, shrub.y * h, u * 0.55 * shrub.s, shrub.tone, u);
    }

    const cacti = [...(props.cacti || [])].sort((a, b) => a.y - b.y);
    for (const cactus of cacti) {
      paintCactus(
        c,
        cactus.x * w,
        cactus.y * h,
        u * 1.28 * cactus.s,
        cactus.arms,
        cactus.flower,
        cactus.tone,
        0,
        u,
      );
    }
  }

  function drawDesertDynamic(now, props) {
    const { width: w, height: h, unit: u } = board;
    const spots = getSnakeHotspotList();

    for (let band = 0; band < 4; band += 1) {
      const y = h * (0.14 + band * 0.22);
      ctx.save();
      ctx.globalAlpha = 0.07;
      ctx.strokeStyle = "#ffe3aa";
      ctx.lineWidth = Math.max(1.2, u * 0.04);
      ctx.beginPath();
      for (let x = 0; x <= w; x += u * 0.8) {
        const yy = y + Math.sin(x / (w * 0.09) + now / 1100 + band * 1.4) * u * 0.12;
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
      ctx.restore();
    }

    for (const streak of props.streaks || []) {
      const progress = (streak.x + (now / 1000) * streak.speed * 0.06) % 1.15;
      const x = (progress - 0.07) * w;
      const y = streak.y * h + Math.sin(now / 900 + streak.phase) * u * 0.12;
      const len = streak.len * w;
      ctx.save();
      ctx.globalAlpha = 0.12 + 0.16 * (0.5 + 0.5 * Math.sin(now / 800 + streak.phase));
      ctx.strokeStyle = "#f4d391";
      ctx.lineWidth = Math.max(1, u * 0.03 * streak.r);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x - len / 2, y);
      ctx.quadraticCurveTo(x, y - u * 0.08, x + len / 2, y);
      ctx.stroke();
      ctx.restore();
    }

    for (const mote of props.motes || []) {
      const x = mote.x * w + Math.sin(now / 2500 + mote.phase) * u * 0.6;
      const y = mote.y * h + Math.cos(now / 3100 + mote.phase) * u * 0.35;
      ctx.save();
      ctx.globalAlpha = 0.14 + 0.12 * (0.5 + 0.5 * Math.sin(now / 700 + mote.phase));
      ctx.fillStyle = "#ffe3a3";
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, u * 0.032 * mote.r), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const cactus of props.foregroundCacti || []) {
      const cx = cactus.x * w;
      const cy = cactus.y * h;
      let bend = Math.sin(now / 1650 + cactus.phase) * 0.022;
      for (const spot of spots) {
        const amount = clamp(1 - Math.hypot(cx - spot.x, cy - spot.y) / (u * 3.4), 0, 1);
        bend += amount * (cx >= spot.x ? 1 : -1) * 0.085;
      }
      paintCactus(
        ctx,
        cx,
        cy,
        u * 1.34 * cactus.s,
        cactus.arms,
        cactus.flower,
        cactus.tone,
        bend,
        u,
      );
    }

    const tumbleT = (now / 14000 + 0.2) % 1.2;
    const tx = (tumbleT - 0.1) * w;
    const ty = h * 0.9 - Math.abs(Math.sin(now / 620)) * u * 0.22;
    paintTumbleweed(ctx, tx, ty, u * 0.34, now / 380, u);
  }

  /* --- Treasure vault ---------------------------------------------------- */

  const TREASURE_GEMS = {
    ruby: { main: "#df3d52", light: "#ff93a0", dark: "#7e1325" },
    emerald: { main: "#2fa765", light: "#93e4b0", dark: "#135a37" },
    sapphire: { main: "#3c7bd9", light: "#a1c8ff", dark: "#1a3f87" },
    diamond: { main: "#c9e4f2", light: "#ffffff", dark: "#7595aa" },
    amethyst: { main: "#9562c9", light: "#dcbbf7", dark: "#4e2c76" },
    topaz: { main: "#eba73c", light: "#ffe2a2", dark: "#8f5717" },
  };
  const GOLD = "#e2ae3f";
  const GOLD_LIGHT = "#f8d573";
  const GOLD_DARK = "#7f5115";
  const TREASURE_STROKE = "#2d160b";

  function paintCoin(c, x, y, radius, rotation) {
    c.save();
    c.translate(x, y);
    c.rotate(rotation);
    c.beginPath();
    c.ellipse(0, 0, radius, radius * 0.76, 0, 0, Math.PI * 2);
    c.fillStyle = "#b37a22";
    c.fill();
    c.strokeStyle = "rgba(58,33,8,0.65)";
    c.lineWidth = Math.max(1, radius * 0.18);
    c.stroke();
    c.beginPath();
    c.ellipse(-radius * 0.05, -radius * 0.08, radius * 0.77, radius * 0.56, 0, 0, Math.PI * 2);
    c.fillStyle = "#ecc04f";
    c.fill();
    c.beginPath();
    c.ellipse(-radius * 0.18, -radius * 0.2, radius * 0.3, radius * 0.17, -0.2, 0, Math.PI * 2);
    c.fillStyle = "rgba(255,246,200,0.72)";
    c.fill();
    if (radius > board.unit * 0.115) {
      c.strokeStyle = "rgba(120,75,15,0.58)";
      c.lineWidth = Math.max(1, radius * 0.14);
      c.beginPath();
      c.moveTo(-radius * 0.25, -radius * 0.02);
      c.lineTo(radius * 0.25, -radius * 0.02);
      c.stroke();
    }
    c.restore();
  }

  function paintCoinPile(c, pile, w, h, u, now, dynamic = false) {
    const cx = pile.x * w;
    const cy = pile.y * h;
    const radius = u * pile.r * 1.25;
    c.save();
    c.fillStyle = "rgba(0,0,0,0.24)";
    c.beginPath();
    c.ellipse(cx + u * 0.06, cy + radius * 0.28, radius * 1.08, radius * 0.52, 0, 0, Math.PI * 2);
    c.fill();
    for (let i = 0; i < pile.count; i += 1) {
      const angle = i * 2.39996 + pile.phase;
      const dist = radius * (0.12 + 0.74 * ((i * 0.618 + pile.phase * 0.1) % 1));
      const lift = (1 - dist / radius) * radius * 0.28;
      const coinRadius = u * (0.1 + 0.04 * ((i * 0.37) % 1));
      const wobble = dynamic ? Math.sin(now / 900 + i * 1.3 + pile.phase) * u * 0.015 : 0;
      paintCoin(
        c,
        cx + Math.cos(angle) * dist,
        cy + Math.sin(angle) * dist * 0.48 - lift + wobble,
        coinRadius,
        angle * 0.6,
      );
    }
    c.restore();
  }

  function paintGem(c, cx, cy, size, type, rotation, u) {
    const gem = TREASURE_GEMS[type] || TREASURE_GEMS.ruby;
    const s = size;
    c.save();
    c.translate(cx, cy);
    c.rotate(rotation);

    c.fillStyle = "rgba(0,0,0,0.28)";
    c.beginPath();
    c.ellipse(0, s * 0.64, s * 0.74, s * 0.26, 0, 0, Math.PI * 2);
    c.fill();

    c.beginPath();
    c.moveTo(-s * 0.7, -s * 0.25);
    c.lineTo(-s * 0.36, -s * 0.52);
    c.lineTo(s * 0.36, -s * 0.52);
    c.lineTo(s * 0.7, -s * 0.25);
    c.lineTo(0, s * 0.72);
    c.closePath();
    c.fillStyle = gem.main;
    c.fill();
    c.strokeStyle = gem.dark;
    c.lineWidth = Math.max(1, u * 0.028);
    c.stroke();

    c.fillStyle = withAlpha(gem.light, 0.8);
    c.beginPath();
    c.moveTo(-s * 0.7, -s * 0.25);
    c.lineTo(-s * 0.36, -s * 0.52);
    c.lineTo(-s * 0.12, -s * 0.25);
    c.closePath();
    c.fill();

    c.fillStyle = withAlpha(gem.light, 0.45);
    c.beginPath();
    c.moveTo(-s * 0.12, -s * 0.25);
    c.lineTo(s * 0.36, -s * 0.52);
    c.lineTo(s * 0.7, -s * 0.25);
    c.closePath();
    c.fill();

    c.fillStyle = withAlpha(gem.dark, 0.34);
    c.beginPath();
    c.moveTo(-s * 0.7, -s * 0.25);
    c.lineTo(-s * 0.12, -s * 0.25);
    c.lineTo(0, s * 0.72);
    c.closePath();
    c.fill();

    c.strokeStyle = "rgba(255,255,255,0.5)";
    c.lineWidth = Math.max(1, u * 0.02);
    c.beginPath();
    c.moveTo(-s * 0.7, -s * 0.25);
    c.lineTo(s * 0.7, -s * 0.25);
    c.moveTo(-s * 0.36, -s * 0.52);
    c.lineTo(-s * 0.12, -s * 0.25);
    c.lineTo(s * 0.36, -s * 0.52);
    c.moveTo(-s * 0.12, -s * 0.25);
    c.lineTo(0, s * 0.72);
    c.stroke();
    c.restore();
  }

  function paintCrown(c, cx, cy, s, rotation, u) {
    c.save();
    c.translate(cx, cy);
    c.rotate(rotation);
    c.fillStyle = "rgba(0,0,0,0.28)";
    c.beginPath();
    c.ellipse(0, s * 0.58, s * 1.02, s * 0.28, 0, 0, Math.PI * 2);
    c.fill();

    c.beginPath();
    c.moveTo(-s * 0.95, s * 0.36);
    c.lineTo(-s * 1.06, -s * 0.5);
    c.lineTo(-s * 0.55, -s * 0.04);
    c.lineTo(-s * 0.27, -s * 0.76);
    c.lineTo(0, -s * 0.18);
    c.lineTo(s * 0.27, -s * 0.76);
    c.lineTo(s * 0.55, -s * 0.04);
    c.lineTo(s * 1.06, -s * 0.5);
    c.lineTo(s * 0.95, s * 0.36);
    c.closePath();
    c.fillStyle = GOLD;
    c.fill();
    c.strokeStyle = TREASURE_STROKE;
    c.lineWidth = Math.max(1.2, u * 0.032);
    c.lineJoin = "round";
    c.stroke();

    for (const [tx, ty] of [[-1.06, -0.5], [-0.27, -0.76], [0.27, -0.76], [1.06, -0.5]]) {
      c.beginPath();
      c.arc(tx * s, ty * s, s * 0.105, 0, Math.PI * 2);
      c.fillStyle = GOLD_LIGHT;
      c.fill();
      c.strokeStyle = TREASURE_STROKE;
      c.lineWidth = Math.max(1, u * 0.022);
      c.stroke();
    }

    c.beginPath();
    c.roundRect(-s * 0.98, s * 0.2, s * 1.96, s * 0.38, s * 0.1);
    c.fillStyle = GOLD_LIGHT;
    c.fill();
    c.strokeStyle = TREASURE_STROKE;
    c.lineWidth = Math.max(1.2, u * 0.032);
    c.stroke();

    const jewels = [
      [-s * 0.46, s * 0.39, "ruby"],
      [0, s * 0.39, "sapphire"],
      [s * 0.46, s * 0.39, "emerald"],
    ];
    for (const [jx, jy, type] of jewels) {
      c.beginPath();
      c.arc(jx, jy, s * 0.11, 0, Math.PI * 2);
      c.fillStyle = TREASURE_GEMS[type].main;
      c.fill();
      c.strokeStyle = TREASURE_STROKE;
      c.lineWidth = Math.max(1, u * 0.02);
      c.stroke();
    }
    c.restore();
  }

  function paintNecklace(c, cx, cy, radius, style, pendant, rotation, u) {
    c.save();
    c.translate(cx, cy);
    c.rotate(rotation);
    const controlY = radius * 1.45;
    c.strokeStyle = style === 0 ? "rgba(236,219,181,0.75)" : "rgba(200,157,64,0.8)";
    c.lineWidth = Math.max(1.2, u * 0.03);
    c.beginPath();
    c.moveTo(-radius, 0);
    c.quadraticCurveTo(0, controlY, radius, 0);
    c.stroke();

    const beads = 11;
    for (let i = 1; i < beads; i += 1) {
      const t = i / beads;
      const mx = (1 - t) * (1 - t) * -radius + 2 * (1 - t) * t * 0 + t * t * radius;
      const my = 2 * (1 - t) * t * controlY + t * t * 0;
      c.beginPath();
      c.arc(mx, my, u * 0.075, 0, Math.PI * 2);
      c.fillStyle = style === 0 ? "#f5ecd6" : GOLD_LIGHT;
      c.fill();
      c.strokeStyle = "rgba(70,45,20,0.45)";
      c.lineWidth = Math.max(1, u * 0.02);
      c.stroke();
    }
    paintGem(c, 0, controlY * 0.56, u * 0.22, pendant, 0, u);
    c.restore();
  }

  function paintGoblet(c, cx, cy, s, u) {
    c.save();
    c.translate(cx, cy);
    c.fillStyle = "rgba(0,0,0,0.26)";
    c.beginPath();
    c.ellipse(0, s * 0.7, s * 0.46, s * 0.16, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = GOLD;
    c.strokeStyle = TREASURE_STROKE;
    c.lineWidth = Math.max(1.2, u * 0.032);
    c.beginPath();
    c.roundRect(-s * 0.44, s * 0.56, s * 0.88, s * 0.15, s * 0.06);
    c.fill();
    c.stroke();
    c.beginPath();
    c.roundRect(-s * 0.09, s * 0.05, s * 0.18, s * 0.55, s * 0.04);
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(-s * 0.56, -s * 0.7);
    c.quadraticCurveTo(-s * 0.48, s * 0.22, 0, s * 0.22);
    c.quadraticCurveTo(s * 0.48, s * 0.22, s * 0.56, -s * 0.7);
    c.closePath();
    c.fillStyle = GOLD_LIGHT;
    c.fill();
    c.stroke();
    c.fillStyle = TREASURE_GEMS.ruby.main;
    c.beginPath();
    c.arc(0, -s * 0.18, s * 0.09, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = TREASURE_STROKE;
    c.lineWidth = Math.max(1, u * 0.02);
    c.stroke();
    c.restore();
  }

  function paintRoyalItem(c, x, y, size, type, u) {
    c.save();
    c.translate(x, y);
    if (type === "orb") {
      c.fillStyle = "rgba(0,0,0,0.28)";
      c.beginPath();
      c.ellipse(0, size * 0.72, size * 0.7, size * 0.22, 0, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.arc(0, 0, size * 0.66, 0, Math.PI * 2);
      const orbGrad = c.createRadialGradient(-size * 0.25, -size * 0.25, size * 0.08, 0, 0, size * 0.7);
      orbGrad.addColorStop(0, GOLD_LIGHT);
      orbGrad.addColorStop(1, "#b77d24");
      c.fillStyle = orbGrad;
      c.fill();
      c.strokeStyle = TREASURE_STROKE;
      c.lineWidth = Math.max(1.2, u * 0.032);
      c.stroke();
      c.strokeStyle = GOLD;
      c.lineWidth = size * 0.15;
      c.beginPath();
      c.arc(0, 0, size * 0.5, -0.1, Math.PI + 0.1);
      c.stroke();
      c.fillStyle = GOLD;
      c.strokeStyle = TREASURE_STROKE;
      c.lineWidth = Math.max(1, u * 0.025);
      c.beginPath();
      c.roundRect(-size * 0.07, -size * 0.95, size * 0.14, size * 0.5, size * 0.04);
      c.fill();
      c.stroke();
      c.beginPath();
      c.roundRect(-size * 0.22, -size * 0.82, size * 0.44, size * 0.13, size * 0.04);
      c.fill();
      c.stroke();
      c.fillStyle = TREASURE_GEMS.sapphire.main;
      c.beginPath();
      c.arc(-size * 0.32, 0, size * 0.085, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = TREASURE_GEMS.ruby.main;
      c.beginPath();
      c.arc(size * 0.32, 0, size * 0.085, 0, Math.PI * 2);
      c.fill();
    } else {
      c.rotate(-0.58);
      c.fillStyle = "rgba(0,0,0,0.24)";
      c.beginPath();
      c.ellipse(0, size * 0.35, size * 1.2, size * 0.16, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = GOLD;
      c.strokeStyle = TREASURE_STROKE;
      c.lineWidth = Math.max(1.2, u * 0.03);
      c.beginPath();
      c.roundRect(-size * 1.15, -size * 0.1, size * 2.0, size * 0.2, size * 0.08);
      c.fill();
      c.stroke();
      for (const bx of [-0.75, -0.25, 0.25]) {
        c.beginPath();
        c.roundRect(size * bx, -size * 0.14, size * 0.12, size * 0.28, size * 0.04);
        c.fillStyle = GOLD_LIGHT;
        c.fill();
        c.stroke();
      }
      c.beginPath();
      c.arc(size * 0.95, 0, size * 0.34, 0, Math.PI * 2);
      c.fillStyle = GOLD_LIGHT;
      c.fill();
      c.strokeStyle = TREASURE_STROKE;
      c.stroke();
      c.fillStyle = TREASURE_GEMS.amethyst.main;
      c.beginPath();
      c.arc(size * 0.95, 0, size * 0.15, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.5)";
      c.lineWidth = Math.max(1, u * 0.025);
      c.beginPath();
      c.arc(size * 0.86, -size * 0.07, size * 0.08, Math.PI * 0.8, Math.PI * 1.5);
      c.stroke();
    }
    c.restore();
  }

  function paintTreasureChest(c, cx, cy, scale, open, u) {
    const width = u * 2.7 * scale;
    const height = u * 1.7 * scale;
    const x = cx - width / 2;
    const bottom = cy;
    const bodyHeight = height * 0.6;
    const top = bottom - bodyHeight;

    c.save();

    c.fillStyle = "rgba(0,0,0,0.32)";
    c.beginPath();
    c.ellipse(cx, bottom + u * 0.07, width * 0.56, u * 0.18 * scale, 0, 0, Math.PI * 2);
    c.fill();

    const wood = c.createLinearGradient(0, top - height * 0.6, 0, bottom);
    wood.addColorStop(0, "#8b5229");
    wood.addColorStop(0.55, "#6b3a1d");
    wood.addColorStop(1, "#4b2613");
    const strokeWidth = Math.max(1.5, u * 0.055 * scale);

    if (open) {
      c.beginPath();
      c.moveTo(x - width * 0.02, top);
      c.lineTo(x - width * 0.08, top - height * 0.7);
      c.quadraticCurveTo(cx, top - height * 0.98, x + width * 1.08, top - height * 0.7);
      c.lineTo(x + width * 1.02, top);
      c.closePath();
      c.fillStyle = "#5a3119";
      c.fill();
      c.strokeStyle = TREASURE_STROKE;
      c.lineWidth = strokeWidth;
      c.stroke();

      c.beginPath();
      c.moveTo(x + width * 0.05, top);
      c.lineTo(x, top - height * 0.58);
      c.quadraticCurveTo(cx, top - height * 0.82, x + width, top - height * 0.58);
      c.lineTo(x + width * 0.95, top);
      c.closePath();
      c.fillStyle = "#2a130c";
      c.fill();

      c.strokeStyle = GOLD;
      c.lineWidth = Math.max(1.5, u * 0.055 * scale);
      c.beginPath();
      c.moveTo(x - width * 0.05, top - height * 0.65);
      c.quadraticCurveTo(cx, top - height * 0.9, x + width * 1.05, top - height * 0.65);
      c.stroke();
      for (const fx of [0.22, 0.5, 0.78]) {
        c.strokeStyle = withAlpha(GOLD, 0.8);
        c.lineWidth = Math.max(1.2, u * 0.04 * scale);
        c.beginPath();
        c.moveTo(x + width * fx, top - height * (fx === 0.5 ? 0.8 : 0.68));
        c.lineTo(x + width * fx, top);
        c.stroke();
      }
    }

    c.beginPath();
    c.roundRect(x, top, width, bodyHeight, u * 0.12 * scale);
    c.fillStyle = wood;
    c.fill();
    c.strokeStyle = TREASURE_STROKE;
    c.lineWidth = strokeWidth;
    c.stroke();

    c.strokeStyle = "rgba(40,20,10,0.36)";
    c.lineWidth = Math.max(1, u * 0.03);
    for (const fx of [0.2, 0.4, 0.6, 0.8]) {
      c.beginPath();
      c.moveTo(x + width * fx, top + u * 0.06);
      c.lineTo(x + width * fx, bottom - u * 0.06);
      c.stroke();
    }

    for (const fx of [0.12, 0.88]) {
      c.fillStyle = GOLD;
      c.fillRect(x + width * fx - width * 0.035, top, width * 0.07, bodyHeight);
      c.strokeStyle = GOLD_DARK;
      c.lineWidth = Math.max(1, u * 0.025);
      c.strokeRect(x + width * fx - width * 0.035, top, width * 0.07, bodyHeight);
    }

    c.fillStyle = GOLD;
    c.fillRect(x, bottom - height * 0.13, width, height * 0.09);
    c.strokeStyle = GOLD_DARK;
    c.lineWidth = Math.max(1, u * 0.025);
    c.strokeRect(x, bottom - height * 0.13, width, height * 0.09);

    const lockWidth = width * 0.16;
    const lockHeight = bodyHeight * 0.42;
    c.beginPath();
    c.roundRect(
      cx - lockWidth / 2,
      top + bodyHeight * 0.12,
      lockWidth,
      lockHeight,
      u * 0.05,
    );
    c.fillStyle = GOLD_LIGHT;
    c.fill();
    c.strokeStyle = TREASURE_STROKE;
    c.lineWidth = Math.max(1, u * 0.035);
    c.stroke();
    c.fillStyle = TREASURE_STROKE;
    c.beginPath();
    c.arc(cx, top + bodyHeight * 0.12 + lockHeight * 0.45, u * 0.045 * scale, 0, Math.PI * 2);
    c.fill();

    if (!open) {
      c.beginPath();
      c.roundRect(
        x - width * 0.02,
        top - height * 0.42,
        width * 1.04,
        height * 0.5,
        u * 0.2 * scale,
      );
      c.fillStyle = wood;
      c.fill();
      c.strokeStyle = TREASURE_STROKE;
      c.lineWidth = strokeWidth;
      c.stroke();

      c.fillStyle = GOLD;
      c.fillRect(x - width * 0.02, top - height * 0.04, width * 1.04, height * 0.11);
      c.strokeStyle = GOLD_DARK;
      c.lineWidth = Math.max(1, u * 0.025);
      c.strokeRect(x - width * 0.02, top - height * 0.04, width * 1.04, height * 0.11);

      for (const fx of [0.12, 0.88]) {
        c.fillStyle = GOLD;
        c.fillRect(x + width * fx - width * 0.035, top - height * 0.4, width * 0.07, height * 0.4);
      }

      c.beginPath();
      c.roundRect(cx - width * 0.07, top - height * 0.06, width * 0.14, height * 0.16, u * 0.04);
      c.fillStyle = GOLD_LIGHT;
      c.fill();
      c.strokeStyle = TREASURE_STROKE;
      c.lineWidth = Math.max(1, u * 0.035);
      c.stroke();
    } else {
      for (let i = 0; i < 16; i += 1) {
        const fx = i / 15 - 0.5;
        const px = cx + fx * width * 0.86 + Math.sin(i * 2.3) * width * 0.03;
        const py = top - Math.cos(fx * Math.PI) * height * 0.16 - ((i * 7) % 5) * u * 0.025 + u * 0.02;
        paintCoin(c, px, py, u * (0.11 + 0.03 * scale), i * 0.8);
      }
      for (let i = 0; i < 6; i += 1) {
        const left = i % 2 === 0;
        paintCoin(
          c,
          cx + (left ? -1 : 1) * width * (0.36 + (i % 3) * 0.04),
          top + bodyHeight * (0.22 + (i % 3) * 0.16),
          u * (0.105 + 0.02 * scale),
          i * 1.1,
        );
      }
      paintGem(c, cx - width * 0.16, top - height * 0.05, u * 0.25 * scale, "ruby", -0.2, u);
      paintGem(c, cx + width * 0.14, top - height * 0.02, u * 0.23 * scale, "emerald", 0.25, u);
      paintGem(c, cx + width * 0.02, top + height * 0.12, u * 0.2 * scale, "diamond", 0.1, u);
    }

    c.restore();
  }

  function drawTreasureStatic(view, props) {
    const { c, w, h, u } = view;
    const bg = c.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#24170f");
    bg.addColorStop(0.5, "#382417");
    bg.addColorStop(1, "#291810");
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    paintSoftPatches(c, view, props.patches || [], ["#4c3321", "#190f0a", "#3f291a"]);
    paintCellGrid(c, view, "rgba(255,225,160,0.022)", "rgba(255,220,150,0.06)");

    for (const pile of props.coinPiles || []) {
      paintCoinPile(c, pile, w, h, u);
    }

    for (const necklace of props.necklaces || []) {
      paintNecklace(
        c,
        necklace.x * w,
        necklace.y * h,
        u * necklace.r * 2.2,
        necklace.style,
        necklace.pendant,
        (necklace.phase % 1) * 0.8 - 0.4,
        u,
      );
    }

    for (const goblet of props.goblets || []) {
      paintGoblet(c, goblet.x * w, goblet.y * h, u * 0.62 * goblet.s, u);
    }

    for (const royal of props.royals || []) {
      paintRoyalItem(c, royal.x * w, royal.y * h, u * 0.68 * royal.s, royal.type, u);
    }

    for (const crown of props.crowns || []) {
      paintCrown(
        c,
        crown.x * w,
        crown.y * h,
        u * 0.62 * crown.s,
        crown.rot,
        u,
      );
    }

    for (const gem of props.gems || []) {
      paintGem(c, gem.x * w, gem.y * h, u * gem.size, gem.type, gem.rot, u);
    }

    for (const chest of props.chests || []) {
      paintTreasureChest(c, chest.x * w, chest.y * h, chest.s, chest.open, u);
    }
  }

  function paintGlint(c, x, y, size, alpha, color, u) {
    if (alpha <= 0.02 || size <= 0.4) return;
    c.save();
    c.globalAlpha = alpha;
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineCap = "round";
    c.lineWidth = Math.max(1, u * 0.032);
    c.beginPath();
    c.moveTo(x - size, y);
    c.lineTo(x + size, y);
    c.moveTo(x, y - size * 0.72);
    c.lineTo(x, y + size * 0.72);
    c.stroke();
    c.beginPath();
    c.arc(x, y, Math.max(0.8, size * 0.24), 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function drawTreasureDynamic(now, props) {
    const { width: w, height: h, unit: u } = board;
    const spots = getSnakeHotspotList();

    for (const glint of props.glints || []) {
      const wave = Math.sin((now / 1000) * glint.speed + glint.phase);
      const twinkle = Math.pow(Math.max(0, wave), 4);
      if (twinkle < 0.04) continue;
      const x = glint.x * w;
      const y = glint.y * h;
      const near = proximityToSnakes(x, y, spots, 2.8);
      paintGlint(
        ctx,
        x,
        y,
        u * (0.16 + 0.13 * glint.r) * (0.5 + twinkle * 0.7 + near * 0.25),
        (0.25 + 0.75 * twinkle) * (0.72 + near * 0.28),
        near > 0.2 ? "#fff6cf" : "#ffe399",
        u,
      );
    }

    for (let i = 0; i < (props.gems || []).length; i += 1) {
      const gem = props.gems[i];
      const wave = Math.sin((now / 1000) * (0.7 + (i % 5) * 0.16) + gem.phase);
      const twinkle = Math.pow(Math.max(0, wave), 6);
      if (twinkle < 0.05) continue;
      const x = gem.x * w;
      const y = gem.y * h;
      const near = proximityToSnakes(x, y, spots, 2.6);
      paintGlint(
        ctx,
        x,
        y,
        u * (0.16 + gem.size * 0.4) * (0.6 + near * 0.35),
        twinkle * (0.6 + near * 0.3),
        TREASURE_GEMS[gem.type]?.light || "#fff4c8",
        u,
      );
    }

    for (const crown of props.crowns || []) {
      const wave = Math.sin(now / 1300 + crown.phase);
      const twinkle = Math.pow(Math.max(0, wave), 5);
      if (twinkle < 0.06) continue;
      paintGlint(
        ctx,
        crown.x * w + u * 0.15,
        crown.y * h - u * 0.2,
        u * 0.26,
        twinkle * 0.75,
        "#fff0b8",
        u,
      );
    }

    for (const mote of props.motes || []) {
      const y = ((((mote.y - (now / 26000) * mote.r * 0.5) % 1) + 1) % 1) * h;
      const x = mote.x * w + Math.sin(now / 2600 + mote.phase) * u * 0.55;
      ctx.save();
      ctx.globalAlpha = 0.16 + 0.16 * (0.5 + 0.5 * Math.sin(now / 850 + mote.phase));
      ctx.fillStyle = "#ffd978";
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, u * 0.035 * mote.r), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /* --- Ambient garden vignette (decorative snake, pond, burrows, flowers) - */

  const AMBIENT_SCENE = {
    bank: { x: 0.16, y: 0.682, rx: 0.14, ry: 0.082 },
    pond: { x: 0.13, y: 0.82, rx: 0.082, ry: 0.112, entryAngle: -Math.PI / 2 },
    holeA: { x: 0.055, y: 0.64 },
    holeB: { x: 0.265, y: 0.64 },
    grassPath: [
      { x: 0.1, y: 0.69 },
      { x: 0.155, y: 0.648 },
      { x: 0.215, y: 0.66 },
      { x: 0.27, y: 0.685 },
      { x: 0.285, y: 0.725 },
      { x: 0.235, y: 0.745 },
      { x: 0.175, y: 0.725 },
      { x: 0.11, y: 0.705 },
      { x: 0.055, y: 0.64 },
    ],
    toPondPath: [
      { x: 0.265, y: 0.64 },
      { x: 0.22, y: 0.662 },
      { x: 0.165, y: 0.672 },
      { x: 0.13, y: 0.708 },
    ],
    exitPondPath: [
      { x: 0.075, y: 0.8 },
      { x: 0.035, y: 0.72 },
      { x: 0.045, y: 0.655 },
      { x: 0.085, y: 0.62 },
      { x: 0.12, y: 0.65 },
      { x: 0.1, y: 0.69 },
    ],
    flowers: [
      { x: 0.035, y: 0.67 },
      { x: 0.085, y: 0.615 },
      { x: 0.125, y: 0.652 },
      { x: 0.175, y: 0.612 },
      { x: 0.215, y: 0.642 },
      { x: 0.245, y: 0.678 },
      { x: 0.292, y: 0.7 },
      { x: 0.205, y: 0.695 },
      { x: 0.145, y: 0.695 },
      { x: 0.07, y: 0.686 },
    ],
  };

  const AMBIENT_THEMES = {
    grassland: {
      bank: "rgba(62,127,82,0.86)",
      bankEdge: "rgba(37,89,57,0.88)",
      bankAccent: "rgba(140,205,130,0.32)",
      rim: "#d5c89a",
      rimEdge: "rgba(70,54,34,0.5)",
      water: "#2f7fa8",
      waterLight: "#6bc0dc",
      waterDeep: "#1d5878",
      pad: "#46985f",
      snake: { head: "#ffe3a1", mid: "#efbb5c", tail: "#b97b3f" },
      flowers: ["#ffd0e2", "#fff4c6", "#ffe27a"],
    },
    pond: {
      bank: "rgba(56,116,78,0.84)",
      bankEdge: "rgba(30,76,52,0.9)",
      bankAccent: "rgba(126,196,128,0.3)",
      rim: "#d3c59a",
      rimEdge: "rgba(40,65,70,0.55)",
      water: "#1f6f96",
      waterLight: "#58b6d4",
      waterDeep: "#134c6c",
      pad: "#4a9b63",
      snake: { head: "#ffd8a0", mid: "#f2a65a", tail: "#ba6f3a" },
      flowers: ["#ffd0e2", "#fff6e8", "#ffe27a"],
    },
    underground: {
      bank: "rgba(88,112,66,0.8)",
      bankEdge: "rgba(47,63,35,0.9)",
      bankAccent: "rgba(150,176,104,0.24)",
      rim: "#8d765c",
      rimEdge: "rgba(35,24,16,0.55)",
      water: "#266b83",
      waterLight: "#5fb4c8",
      waterDeep: "#173f53",
      pad: "#6f9e59",
      snake: { head: "#f1d7b8", mid: "#cb9f79", tail: "#91684b" },
      flowers: ["#cfe8ff", "#e8d4ff", "#ffe9a8"],
    },
    desert: {
      bank: "rgba(104,146,74,0.82)",
      bankEdge: "rgba(64,92,44,0.9)",
      bankAccent: "rgba(168,196,112,0.26)",
      rim: "#e2c07a",
      rimEdge: "rgba(96,66,28,0.5)",
      water: "#2b86a7",
      waterLight: "#6fc8df",
      waterDeep: "#1a5875",
      pad: "#5a9f5f",
      snake: { head: "#ffedc2", mid: "#e5c17f", tail: "#b68a51" },
      flowers: ["#ffd0a8", "#ffe9a8", "#ffb3c8"],
    },
    treasure: {
      bank: "rgba(72,108,70,0.8)",
      bankEdge: "rgba(40,64,40,0.9)",
      bankAccent: "rgba(170,196,110,0.24)",
      rim: "#e0b85a",
      rimEdge: "rgba(85,58,22,0.6)",
      water: "#2a5fa5",
      waterLight: "#79aeea",
      waterDeep: "#183b72",
      pad: "#5b9a58",
      snake: { head: "#fff0b8", mid: "#ecc45e", tail: "#b6872c" },
      flowers: ["#ffe9a8", "#fffdf4", "#ffd0e2"],
    },
  };

  const ambientSnakeState = {
    initialized: false,
    lastNow: 0,
    phase: "grass",
    phaseTime: 0,
    path: [],
    pointIndex: 1,
    head: { x: 0, y: 0 },
    dir: { x: 1, y: 0 },
    body: [],
    activeCount: 9,
    grow: 1,
    swimAngle: -Math.PI / 2,
  };
  const AMBIENT_BODY_LENGTH = 9;

  function ambientPoint(norm) {
    return { x: norm.x * board.width, y: norm.y * board.height };
  }

  function resetAmbientSnake() {
    ambientSnakeState.initialized = false;
    ambientSnakeState.lastNow = 0;
  }

  function resetAmbientSnakeState() {
    const st = ambientSnakeState;
    const start = ambientPoint(AMBIENT_SCENE.grassPath[0]);
    const spacing = board.unit * 0.42;
    st.phase = "grass";
    st.phaseTime = 0;
    st.path = AMBIENT_SCENE.grassPath.map(ambientPoint);
    st.pointIndex = 1;
    st.head = { ...start };
    st.dir = { x: 1, y: 0 };
    st.body = Array.from({ length: AMBIENT_BODY_LENGTH }, (_, index) => ({
      x: start.x - index * spacing,
      y: start.y,
    }));
    st.activeCount = AMBIENT_BODY_LENGTH;
    st.grow = 1;
    st.swimAngle = AMBIENT_SCENE.pond.entryAngle;
  }

  function setAmbientPath(normPoints) {
    ambientSnakeState.path = normPoints.map(ambientPoint);
    ambientSnakeState.pointIndex = 1;
  }

  function moveAmbientSnake(dt, speedPx) {
    const st = ambientSnakeState;
    const target = st.path[st.pointIndex];
    if (!target) return true;
    const dx = target.x - st.head.x;
    const dy = target.y - st.head.y;
    const dist = Math.hypot(dx, dy);
    const step = speedPx * dt;
    if (dist <= step || dist < 0.001) {
      st.head.x = target.x;
      st.head.y = target.y;
      st.pointIndex += 1;
      return st.pointIndex >= st.path.length;
    }
    st.dir = { x: dx / dist, y: dy / dist };
    st.head.x += (dx / dist) * step;
    st.head.y += (dy / dist) * step;
    return false;
  }

  function followAmbientSnakeBody() {
    const st = ambientSnakeState;
    const spacing = board.unit * 0.42;
    for (let i = 1; i < st.body.length; i += 1) {
      const prev = st.body[i - 1];
      const cur = st.body[i];
      const dx = prev.x - cur.x;
      const dy = prev.y - cur.y;
      const dist = Math.hypot(dx, dy);
      if (dist > spacing) {
        cur.x = prev.x - (dx / dist) * spacing;
        cur.y = prev.y - (dy / dist) * spacing;
      }
    }
  }

  function drawAmbientGardenStatic(c, view, theme) {
    const { w, h, u } = view;
    const cfg = AMBIENT_THEMES[theme] || AMBIENT_THEMES.grassland;
    const scene = AMBIENT_SCENE;
    const bankX = scene.bank.x * w;
    const bankY = scene.bank.y * h;
    const bankRx = scene.bank.rx * w;
    const bankRy = scene.bank.ry * h;
    const pondX = scene.pond.x * w;
    const pondY = scene.pond.y * h;
    const pondRx = scene.pond.rx * w;
    const pondRy = scene.pond.ry * h;

    c.save();

    // Soft grass/flower bank around the burrows.
    c.fillStyle = cfg.bankEdge;
    c.beginPath();
    c.ellipse(bankX, bankY + u * 0.09, bankRx * 1.03, bankRy * 1.06, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = cfg.bank;
    c.beginPath();
    c.ellipse(bankX, bankY, bankRx, bankRy, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = cfg.bankAccent;
    for (const [fx, fy, rx, ry] of [
      [-0.72, -0.12, 0.22, 0.3],
      [-0.2, -0.36, 0.26, 0.24],
      [0.36, -0.2, 0.24, 0.28],
      [0.78, 0.06, 0.18, 0.25],
      [0.08, 0.26, 0.3, 0.2],
    ]) {
      c.beginPath();
      c.ellipse(
        bankX + bankRx * fx,
        bankY + bankRy * fy,
        bankRx * rx,
        bankRy * ry,
        0,
        0,
        Math.PI * 2,
      );
      c.fill();
    }

    // Small themed pond.
    c.fillStyle = cfg.rimEdge;
    c.beginPath();
    c.ellipse(pondX, pondY + u * 0.07, pondRx + u * 0.13, pondRy + u * 0.11, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = cfg.rim;
    c.beginPath();
    c.ellipse(pondX, pondY, pondRx + u * 0.04, pondRy + u * 0.04, 0, 0, Math.PI * 2);
    c.fill();
    const pondGradient = c.createRadialGradient(
      pondX - pondRx * 0.28,
      pondY - pondRy * 0.34,
      pondRx * 0.08,
      pondX,
      pondY,
      pondRx * 1.05,
    );
    pondGradient.addColorStop(0, cfg.waterLight);
    pondGradient.addColorStop(0.55, cfg.water);
    pondGradient.addColorStop(1, cfg.waterDeep);
    c.fillStyle = pondGradient;
    c.beginPath();
    c.ellipse(pondX, pondY, pondRx, pondRy, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "rgba(230, 250, 255, 0.26)";
    c.lineWidth = Math.max(1, u * 0.03);
    c.beginPath();
    c.ellipse(pondX - pondRx * 0.12, pondY - pondRy * 0.14, pondRx * 0.64, pondRy * 0.58, 0, Math.PI * 0.9, Math.PI * 1.65);
    c.stroke();

    // Lily pads and small lotus blossoms.
    for (const [fx, fy, fr, flower] of [
      [-0.42, -0.22, 0.2, true],
      [0.28, 0.08, 0.17, true],
      [-0.08, 0.36, 0.15, false],
      [0.48, -0.34, 0.12, false],
    ]) {
      const px = pondX + pondRx * fx;
      const py = pondY + pondRy * fy;
      const padRadius = pondRx * fr;
      c.fillStyle = "rgba(10, 35, 35, 0.28)";
      c.beginPath();
      c.ellipse(px + u * 0.04, py + u * 0.06, padRadius, padRadius * 0.62, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = cfg.pad;
      c.beginPath();
      c.ellipse(px, py, padRadius, padRadius * 0.6, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "rgba(225, 250, 220, 0.22)";
      c.beginPath();
      c.ellipse(px - padRadius * 0.25, py - padRadius * 0.2, padRadius * 0.42, padRadius * 0.22, 0, 0, Math.PI * 2);
      c.fill();
      if (flower) {
        c.fillStyle = cfg.flowers[0];
        for (let k = 0; k < 6; k += 1) {
          const angle = (k * Math.PI * 2) / 6;
          c.beginPath();
          c.ellipse(
            px + Math.cos(angle) * u * 0.12,
            py - u * 0.08 + Math.sin(angle) * u * 0.08,
            u * 0.1,
            u * 0.055,
            angle,
            0,
            Math.PI * 2,
          );
          c.fill();
        }
        c.fillStyle = "#ffe08a";
        c.beginPath();
        c.arc(px, py - u * 0.08, u * 0.055, 0, Math.PI * 2);
        c.fill();
      }
    }

    // Two earthy burrows on the bank.
    for (const holeNorm of [scene.holeA, scene.holeB]) {
      const hx = holeNorm.x * w;
      const hy = holeNorm.y * h;
      const hrx = w * 0.034;
      const hry = h * 0.024;
      c.fillStyle = cfg.rimEdge;
      c.beginPath();
      c.ellipse(hx, hy + hry * 0.25, hrx * 1.12, hry * 1.12, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = cfg.rim;
      c.beginPath();
      c.ellipse(hx, hy, hrx, hry, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#1b130d";
      c.beginPath();
      c.ellipse(hx, hy + hry * 0.12, hrx * 0.72, hry * 0.68, 0, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "rgba(255, 240, 210, 0.2)";
      c.lineWidth = Math.max(1, u * 0.025);
      c.beginPath();
      c.ellipse(hx - hrx * 0.12, hy - hry * 0.1, hrx * 0.7, hry * 0.62, 0, Math.PI * 1.05, Math.PI * 1.65);
      c.stroke();
    }

    c.restore();
  }

  function drawAmbientGardenFlowers(now, theme) {
    const cfg = AMBIENT_THEMES[theme] || AMBIENT_THEMES.grassland;
    const colors = cfg.flowers;
    const u = board.unit;
    const w = board.width;
    const h = board.height;

    AMBIENT_SCENE.flowers.forEach((spot, index) => {
      const bx = spot.x * w;
      const by = spot.y * h;
      const sway = Math.sin(now / 850 + index * 1.3) * u * 0.07;
      const fx = bx + sway;
      const fy = by - u * 0.44;
      const color = colors[index % colors.length];

      ctx.save();
      ctx.globalAlpha = 0.84;
      ctx.strokeStyle = "#3f7f4f";
      ctx.lineWidth = Math.max(1.4, u * 0.04);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + sway * 0.35, by - u * 0.22, fx, fy);
      ctx.stroke();

      ctx.fillStyle = "rgba(63, 127, 79, 0.8)";
      ctx.beginPath();
      ctx.ellipse(bx - u * 0.08, by - u * 0.17, u * 0.09, u * 0.04, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(bx + u * 0.09, by - u * 0.24, u * 0.08, u * 0.035, 0.45, 0, Math.PI * 2);
      ctx.fill();

      for (let k = 0; k < 5; k += 1) {
        const angle = (k * Math.PI * 2) / 5 + index * 0.3;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(
          fx + Math.cos(angle) * u * 0.075,
          fy + Math.sin(angle) * u * 0.075,
          u * 0.055,
          u * 0.036,
          angle,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.fillStyle = "#ffe08a";
      ctx.beginPath();
      ctx.arc(fx, fy, u * 0.042, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  function updateAmbientSnake(now) {
    const st = ambientSnakeState;
    if (!st.initialized || st.lastNow === 0) {
      resetAmbientSnakeState();
      st.initialized = true;
      st.lastNow = now;
    }
    const dt = clamp((now - st.lastNow) / 1000, 0, 0.05);
    st.lastNow = now;
    const u = board.unit;
    const speed = u * 2.0;
    const scene = AMBIENT_SCENE;
    const pondCx = scene.pond.x * board.width;
    const pondCy = scene.pond.y * board.height;
    const pondRx = scene.pond.rx * board.width;
    const pondRy = scene.pond.ry * board.height;

    if (st.phase === "grass") {
      const reached = moveAmbientSnake(dt, speed);
      followAmbientSnakeBody();
      if (reached) {
        st.phase = "enter";
        st.phaseTime = 0;
        st.activeCount = AMBIENT_BODY_LENGTH;
      }
    } else if (st.phase === "enter") {
      st.phaseTime += dt;
      const progress = clamp(st.phaseTime / 0.45, 0, 1);
      st.activeCount = Math.ceil(AMBIENT_BODY_LENGTH * (1 - progress));
      if (progress >= 1) {
        st.phase = "hidden";
        st.phaseTime = 0;
        st.activeCount = 0;
      }
    } else if (st.phase === "hidden") {
      st.phaseTime += dt;
      if (st.phaseTime >= 0.4) {
        const holeB = ambientPoint(scene.holeB);
        st.phase = "toPond";
        st.phaseTime = 0;
        st.head = { ...holeB };
        st.body = Array.from({ length: AMBIENT_BODY_LENGTH }, () => ({ ...holeB }));
        setAmbientPath(scene.toPondPath);
        st.grow = 0;
        st.activeCount = 1;
      }
    } else if (st.phase === "toPond") {
      st.phaseTime += dt;
      st.grow = clamp(st.phaseTime / 0.45, 0, 1);
      const reached = moveAmbientSnake(dt, speed);
      followAmbientSnakeBody();
      st.activeCount = Math.max(1, Math.ceil(AMBIENT_BODY_LENGTH * st.grow));
      if (reached) {
        st.phase = "pond";
        st.phaseTime = 0;
        st.swimAngle = scene.pond.entryAngle;
      }
    } else if (st.phase === "pond") {
      st.phaseTime += dt;
      st.swimAngle += 1.65 * dt;
      st.head.x = pondCx + Math.cos(st.swimAngle) * pondRx;
      st.head.y = pondCy + Math.sin(st.swimAngle) * pondRy;
      st.dir = { x: -Math.sin(st.swimAngle), y: Math.cos(st.swimAngle) };
      followAmbientSnakeBody();
      st.activeCount = AMBIENT_BODY_LENGTH;
      if (st.phaseTime >= 5.6) {
        st.phase = "exitPond";
        st.phaseTime = 0;
        st.path = [
          { x: st.head.x, y: st.head.y },
          ...scene.exitPondPath.map(ambientPoint),
        ];
        st.pointIndex = 1;
      }
    } else if (st.phase === "exitPond") {
      const reached = moveAmbientSnake(dt, speed);
      followAmbientSnakeBody();
      if (reached) {
        st.phase = "grass";
        st.phaseTime = 0;
        setAmbientPath(scene.grassPath);
      }
    }
  }

  function drawAmbientSnake(now, theme) {
    updateAmbientSnake(now);
    const st = ambientSnakeState;
    const count = Math.min(st.activeCount, AMBIENT_BODY_LENGTH);
    if (count <= 0) return;

    const cfg = AMBIENT_THEMES[theme] || AMBIENT_THEMES.grassland;
    const pal = cfg.snake;
    const u = board.unit;
    const pts = st.body.slice(0, count);
    const head = pts[0];

    ctx.save();
    ctx.globalAlpha = 0.68;

    if (st.phase === "pond" || st.phase === "exitPond") {
      const ripple = u * (0.45 + 0.08 * Math.sin(now / 230));
      ctx.strokeStyle = "rgba(200, 242, 250, 0.36)";
      ctx.lineWidth = Math.max(1.2, u * 0.035);
      ctx.beginPath();
      ctx.ellipse(head.x, head.y + u * 0.08, ripple, ripple * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (pts.length > 1) {
      const strokeBody = (width, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
        for (let i = pts.length - 2; i >= 0; i -= 1) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();
      };
      strokeBody(u * 0.38, "rgba(18, 26, 24, 0.3)");
      strokeBody(u * 0.3, pal.mid);
      strokeBody(u * 0.085, withAlpha(pal.head, 0.42));

      ctx.fillStyle = pal.tail;
      ctx.beginPath();
      ctx.arc(pts[pts.length - 1].x, pts[pts.length - 1].y, u * 0.145, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = pal.mid;
      ctx.beginPath();
      ctx.arc(head.x, head.y, u * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }

    const radius = u * 0.21;
    const headGradient = ctx.createRadialGradient(
      head.x - radius * 0.3,
      head.y - radius * 0.3,
      radius * 0.1,
      head.x,
      head.y,
      radius,
    );
    headGradient.addColorStop(0, "#ffffff");
    headGradient.addColorStop(0.4, pal.head);
    headGradient.addColorStop(1, pal.mid);
    ctx.fillStyle = headGradient;
    ctx.beginPath();
    ctx.arc(head.x, head.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(20, 25, 22, 0.34)";
    ctx.lineWidth = Math.max(1, u * 0.03);
    ctx.stroke();

    const fx = st.dir.x;
    const fy = st.dir.y;
    const sx = -fy;
    const sy = fx;
    const eyeForward = u * 0.07;
    const eyeSide = u * 0.075;
    const eyeRadius = Math.max(1, u * 0.036);
    for (const sign of [-1, 1]) {
      const ex = head.x + fx * eyeForward + sx * eyeSide * sign;
      const ey = head.y + fy * eyeForward + sy * eyeSide * sign;
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.beginPath();
      ctx.arc(ex, ey, eyeRadius * 1.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1b2925";
      ctx.beginPath();
      ctx.arc(ex + fx * eyeRadius * 0.4, ey + fy * eyeRadius * 0.4, eyeRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawAmbientGardenDynamic(now, theme) {
    drawAmbientGardenFlowers(now, theme);
    drawAmbientSnake(now, theme);
  }

  /* --- Theme dispatcher -------------------------------------------------- */

  function drawThemeStatic(view, props, theme) {
    if (theme === "grassland") drawGrasslandStatic(view, props);
    else if (theme === "pond") drawPondStatic(view, props);
    else if (theme === "underground") drawUndergroundStatic(view, props);
    else if (theme === "desert") drawDesertStatic(view, props);
    else if (theme === "treasure") drawTreasureStatic(view, props);
    drawAmbientGardenStatic(view.c, view, theme);
  }

  function drawThemeDynamic(now, props, theme) {
    if (theme === "grassland") drawGrasslandDynamic(now, props);
    else if (theme === "pond") drawPondDynamic(now, props);
    else if (theme === "underground") drawUndergroundDynamic(now, props);
    else if (theme === "desert") drawDesertDynamic(now, props);
    else if (theme === "treasure") drawTreasureDynamic(now, props);
    drawAmbientGardenDynamic(now, theme);
  }

  function drawThemeBackdrop(now, theme) {
    const level = state.levelData;
    if (!level) return;
    const staticCanvas = ensureThemeCanvas(theme, level);
    ctx.drawImage(staticCanvas, 0, 0);
    drawThemeDynamic(now, level.layout?.themeProps || {}, theme);
  }

  function resizeCanvas() {
    const rect = dom.canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));

    const sizeChanged =
      dom.canvas.width !== width ||
      dom.canvas.height !== height ||
      board.width !== width ||
      board.height !== height;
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
    if (sizeChanged) resetAmbientSnake();
  }

  function getInterpolationAlpha() {
    if (state.status !== "playing") return 1;
    const interval = getStepInterval();
    return interval > 0 ? clamp(state.stepAccumulator / interval, 0, 1) : 1;
  }

  function getWhiteInterpolationAlpha() {
    if (state.status !== "playing" || !state.whiteSnake) return 1;
    const interval = state.whiteSnake.stepInterval || 150;
    return clamp((state.whiteSnake.stepAccumulator || 0) / interval, 0, 1);
  }

  function getRenderPoints(entity, alpha) {
    const segments = entity.segments || [];
    const previous = entity.prevSegments || [];
    return segments.map((segment, index) => {
      const prev = previous[index];
      let gridX = segment.x;
      let gridY = segment.y;

      if (
        prev &&
        Math.abs(prev.x - segment.x) <= 1 &&
        Math.abs(prev.y - segment.y) <= 1
      ) {
        gridX = prev.x + (segment.x - prev.x) * alpha;
        gridY = prev.y + (segment.y - prev.y) * alpha;
      }

      return {
        x: (gridX + 0.5) * board.cellW,
        y: (gridY + 0.5) * board.cellH,
      };
    });
  }

  function getLevelAccent() {
    const level = getDisplayLevel();
    if (level?.themeInfo?.accent) return level.themeInfo.accent;
    if (state.levelData?.special) return "#d7c8ff";
    return level?.special ? "#d7c8ff" : "#66ffc7";
  }

  function spawnThemeTrail(snake) {
    const theme = state.levelData?.theme;
    if (!theme || !snake.segments || snake.segments.length === 0) return;

    if (prefersReducedMotion) return;

    const tail = snake.segments[snake.segments.length - 1];
    const head = snake.segments[0];
    const reduced = false;
    const push = (particle) => {
      state.particles.push(particle);
    };

    if (theme === "pond") {
      push({
        x: tail.x + 0.5,
        y: tail.y + 0.5,
        vx: 0,
        vy: 0,
        life: 0.72,
        maxLife: 0.72,
        color: "#b8edf8",
        size: 0.55,
        shape: "ring",
      });
      if (!reduced && state.tickCount % 2 === 0) {
        push({
          x: head.x + 0.5,
          y: head.y + 0.5,
          vx: 0,
          vy: 0,
          life: 0.62,
          maxLife: 0.62,
          color: "#d6f7fc",
          size: 0.42,
          shape: "ring",
        });
      }
      if (!reduced && state.tickCount % 3 === 0) {
        push({
          x: tail.x + 0.5 + (Math.random() - 0.5) * 0.3,
          y: tail.y + 0.5 + (Math.random() - 0.5) * 0.3,
          vx: (Math.random() - 0.5) * 1.1,
          vy: -0.5 - Math.random() * 0.8,
          life: 0.5,
          maxLife: 0.5,
          color: "#c9f2fa",
          size: 0.05,
          shape: "circle",
        });
      }
    } else if (theme === "grassland") {
      if (!reduced && state.tickCount % 2 === 0) {
        push({
          x: tail.x + 0.5 + (Math.random() - 0.5) * 0.35,
          y: tail.y + 0.5 + (Math.random() - 0.5) * 0.35,
          vx: (Math.random() - 0.5) * 1.4,
          vy: -0.5 - Math.random() * 1.0,
          life: 0.55,
          maxLife: 0.55,
          color: pickRandom(["#79c98a", "#b8e69c", "#f5e7a1", "#ffd0e2", "#ffffff"]),
          size: 0.075 + Math.random() * 0.035,
          shape: "petal",
          spin: (Math.random() - 0.5) * 5,
        });
      }
    } else if (theme === "underground") {
      if (!reduced && state.tickCount % 2 === 0) {
        push({
          x: tail.x + 0.5 + (Math.random() - 0.5) * 0.35,
          y: tail.y + 0.5 + (Math.random() - 0.5) * 0.35,
          vx: (Math.random() - 0.5) * 1.5,
          vy: -0.25 - Math.random() * 0.7,
          life: 0.48,
          maxLife: 0.48,
          color: pickRandom(["#8f6a4a", "#5e4632", "#b8946d", "#3c2a1d"]),
          size: 0.055 + Math.random() * 0.035,
          shape: Math.random() > 0.5 ? "square" : "circle",
        });
      }
    } else if (theme === "desert") {
      if (!reduced && state.tickCount % 2 === 0) {
        push({
          x: tail.x + 0.5 + (Math.random() - 0.5) * 0.35,
          y: tail.y + 0.5 + (Math.random() - 0.5) * 0.35,
          vx: (Math.random() - 0.3) * 1.5,
          vy: -0.3 - Math.random() * 0.6,
          life: 0.52,
          maxLife: 0.52,
          color: pickRandom(["#e4bc7e", "#c99855", "#f0d09a", "#a97a3f"]),
          size: 0.055 + Math.random() * 0.04,
          shape: "circle",
        });
      }
    } else if (theme === "treasure") {
      if (!reduced && state.tickCount % 3 === 0) {
        push({
          x: tail.x + 0.5 + (Math.random() - 0.5) * 0.35,
          y: tail.y + 0.5 + (Math.random() - 0.5) * 0.35,
          vx: (Math.random() - 0.5) * 1.0,
          vy: -0.4 - Math.random() * 0.7,
          life: 0.6,
          maxLife: 0.6,
          color: pickRandom(["#ffe08a", "#fff4c8", "#f2c14e", "#ffffff"]),
          size: 0.06 + Math.random() * 0.035,
          shape: "square",
        });
      }
      if (state.tickCount % 4 === 0) {
        push({
          x: head.x + 0.5,
          y: head.y + 0.5,
          vx: 0,
          vy: 0,
          life: 0.45,
          maxLife: 0.45,
          color: "#ffe9a6",
          size: 0.32,
          shape: "ring",
        });
      }
    }

    if (state.particles.length > MAX_PARTICLES) {
      state.particles.splice(0, state.particles.length - MAX_PARTICLES);
    }
  }

  function drawBackground() {
    const { width: w, height: h } = board;
    ctx.fillStyle = "#040a12";
    ctx.fillRect(0, 0, w, h);

    const special = Boolean(state.levelData?.special);
    const glowColor = special
      ? "rgba(123, 95, 224, 0.15)"
      : "rgba(42, 111, 102, 0.16)";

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
    const accent = getLevelAccent();
    const special = Boolean(state.levelData?.special);

    ctx.save();

    if (special) {
      const borderGradient = ctx.createLinearGradient(0, 0, w, h);
      borderGradient.addColorStop(0, "#efe9ff");
      borderGradient.addColorStop(0.5, "#b89fff");
      borderGradient.addColorStop(1, "#7f9dff");
      ctx.strokeStyle = borderGradient;
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = Math.max(1.5, u * 0.075);
      ctx.setLineDash([u * 0.55, u * 0.36]);
      ctx.lineDashOffset = -(now * 0.022);
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = withAlpha(accent, 0.34);
      ctx.lineWidth = Math.max(1, u * 0.05);
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
    }

    ctx.globalAlpha = special ? 0.78 : 0.62;
    ctx.strokeStyle = special ? "#efe9ff" : accent;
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

    ctx.restore();
  }

  function drawIceCells(now) {
    const u = board.unit;
    for (const cell of state.iceCells) {
      const x = cell.x * board.cellW;
      const y = cell.y * board.cellH;
      const pad = u * 0.07;
      const pulse = 0.5 + 0.5 * Math.sin(now / 520 + cell.x + cell.y);

      ctx.save();
      const gradient = ctx.createLinearGradient(x, y, x + board.cellW, y + board.cellH);
      gradient.addColorStop(0, "rgba(164, 238, 255, 0.25)");
      gradient.addColorStop(0.55, "rgba(74, 168, 220, 0.15)");
      gradient.addColorStop(1, "rgba(214, 249, 255, 0.25)");
      roundRectPath(x + pad, y + pad, board.cellW - pad * 2, board.cellH - pad * 2, u * 0.13);
      ctx.fillStyle = gradient;
      ctx.fill();
      ctx.strokeStyle = `rgba(184, 242, 255, ${0.48 + pulse * 0.24})`;
      ctx.lineWidth = Math.max(1, u * 0.035);
      ctx.stroke();

      const cx = x + board.cellW / 2;
      const cy = y + board.cellH / 2;
      const r = u * 0.23;
      ctx.strokeStyle = "rgba(232, 252, 255, 0.82)";
      ctx.lineWidth = Math.max(1, u * 0.03);
      ctx.lineCap = "round";
      for (let i = 0; i < 3; i += 1) {
        const angle = now / 5200 + (i * Math.PI) / 3;
        const dx = Math.cos(angle) * r;
        const dy = Math.sin(angle) * r;
        ctx.beginPath();
        ctx.moveTo(cx - dx, cy - dy);
        ctx.lineTo(cx + dx, cy + dy);
        ctx.stroke();
      }
      // tiny corner frost glints
      ctx.fillStyle = "rgba(255,255,255,0.66)";
      ctx.beginPath();
      ctx.arc(x + board.cellW - pad * 2.1, y + pad * 2.2, Math.max(1, u * 0.035), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawGreyHole(now) {
    if (!state.whiteHole) return;
    const u = board.unit;
    const hole = state.whiteHole;
    const cx = cellCenterX(hole.x);
    const cy = cellCenterY(hole.y);
    const active = Boolean(state.whiteSnake);
    const pulse = 0.5 + 0.5 * Math.sin(now / 340);

    ctx.save();
    const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, u * 1.05);
    halo.addColorStop(
      0,
      active
        ? `rgba(255,255,255,${0.2 + pulse * 0.12})`
        : "rgba(160,170,186,0.2)",
    );
    halo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = halo;
    ctx.fillRect(cx - u * 1.1, cy - u * 1.1, u * 2.2, u * 2.2);

    ctx.beginPath();
    ctx.arc(cx, cy, u * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = "#080c14";
    ctx.fill();
    ctx.strokeStyle = active ? "#f1f5ff" : "#8a92a2";
    ctx.lineWidth = Math.max(2, u * 0.075);
    ctx.shadowColor = active ? "#dfe9ff" : "#717a8b";
    ctx.shadowBlur = u * (active ? 0.32 : 0.2);
    ctx.stroke();
    ctx.shadowBlur = 0;

    for (let i = 0; i < 3; i += 1) {
      const start = now / (active ? 480 : 1400) + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(cx, cy, u * 0.29, start, start + Math.PI * 0.46);
      ctx.strokeStyle = withAlpha(active ? "#ffffff" : "#99a2b3", 0.74);
      ctx.lineWidth = Math.max(1, u * 0.045);
      ctx.lineCap = "round";
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, u * 0.13, 0, Math.PI * 2);
    ctx.fillStyle = withAlpha(active ? "#eef3ff" : "#727b8d", 0.9);
    ctx.fill();
    ctx.restore();
  }

  function drawHoles(now) {
    const u = board.unit;
    for (const pair of state.portals) {
      for (const [index, cell] of [[0, pair.a], [1, pair.b]]) {
        const cx = cellCenterX(cell.x);
        const cy = cellCenterY(cell.y);
        const color = pair.color;

        ctx.save();
        const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, u * 0.74);
        halo.addColorStop(0, withAlpha(color, 0.28));
        halo.addColorStop(1, withAlpha(color, 0));
        ctx.fillStyle = halo;
        ctx.fillRect(cx - u * 0.8, cy - u * 0.8, u * 1.6, u * 1.6);

        ctx.beginPath();
        ctx.arc(cx, cy, u * 0.35, 0, Math.PI * 2);
        ctx.fillStyle = "#050b15";
        ctx.fill();
        ctx.strokeStyle = withAlpha(color, 0.95);
        ctx.lineWidth = Math.max(1.5, u * 0.055);
        ctx.shadowColor = color;
        ctx.shadowBlur = u * 0.28;
        ctx.stroke();
        ctx.shadowBlur = 0;

        for (let arm = 0; arm < 2; arm += 1) {
          const start = now / (arm ? 360 : 270) + arm * Math.PI + index * 1.3;
          ctx.beginPath();
          ctx.arc(cx, cy, u * (0.22 - arm * 0.08), start, start + Math.PI * 0.9);
          ctx.strokeStyle = withAlpha(arm ? "#ffffff" : color, 0.82 - arm * 0.3);
          ctx.lineWidth = Math.max(1, u * (0.04 - arm * 0.012));
          ctx.lineCap = "round";
          ctx.stroke();
        }

        ctx.fillStyle = "rgba(255,255,255,0.78)";
        ctx.font = `700 ${Math.max(8, u * 0.22)}px ${CANVAS_FONT}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(pair.label), cx, cy + u * 0.01);
        ctx.restore();
      }
    }
  }

  function drawBombs(now) {
    const u = board.unit;
    for (const bomb of state.bombs) {
      const cx = cellCenterX(bomb.x);
      const cy = cellCenterY(bomb.y);
      const pulse = 0.5 + 0.5 * Math.sin(now / 280 + bomb.x * 1.7 + bomb.y);

      ctx.save();

      const ringRadius = u * (0.37 + pulse * 0.04);
      ctx.beginPath();
      ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,92,104,${0.26 + pulse * 0.3})`;
      ctx.lineWidth = Math.max(1, u * 0.04);
      ctx.setLineDash([u * 0.12, u * 0.12]);
      ctx.lineDashOffset = now / 300;
      ctx.stroke();
      ctx.setLineDash([]);

      const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, u * 0.72);
      halo.addColorStop(0, "rgba(255,82,103,0.22)");
      halo.addColorStop(1, "rgba(255,82,103,0)");
      ctx.fillStyle = halo;
      ctx.fillRect(cx - u * 0.8, cy - u * 0.8, u * 1.6, u * 1.6);

      const r = u * 0.27;
      const bodyY = cy + u * 0.04;
      const grad = ctx.createRadialGradient(
        cx - r * 0.35,
        bodyY - r * 0.4,
        r * 0.08,
        cx,
        bodyY,
        r * 1.15,
      );
      grad.addColorStop(0, "#6d7b93");
      grad.addColorStop(0.4, "#242d3e");
      grad.addColorStop(1, "#080b12");
      ctx.beginPath();
      ctx.arc(cx, bodyY, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = "rgba(255,154,164,0.78)";
      ctx.lineWidth = Math.max(1, u * 0.032);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx - r * 0.35, bodyY - r * 0.27, r * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.32)";
      ctx.fill();

      ctx.fillStyle = "#445066";
      ctx.fillRect(cx + u * 0.01, cy - u * 0.21, u * 0.13, u * 0.11);

      ctx.strokeStyle = "#d5c2a4";
      ctx.lineWidth = Math.max(1.3, u * 0.04);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cx + u * 0.09, cy - u * 0.2);
      ctx.quadraticCurveTo(cx + u * 0.21, cy - u * 0.3, cx + u * 0.18, cy - u * 0.39);
      ctx.stroke();

      const sparkRadius = u * (0.045 + pulse * 0.025);
      ctx.beginPath();
      ctx.arc(cx + u * 0.18, cy - u * 0.39, sparkRadius, 0, Math.PI * 2);
      ctx.fillStyle = "#ffd071";
      ctx.shadowColor = "#ff8b3d";
      ctx.shadowBlur = u * 0.22;
      ctx.fill();
      ctx.restore();
    }
  }

  function drawBalls(now) {
    const u = board.unit;

    for (const ball of state.balls) {
      const info = BALL_TYPES[ball.type];
      if (!info) continue;

      const remainingMs = Math.max(0, ball.expiresAt - state.gameTime);
      const totalMs = Math.max(1, ball.expiresAt - ball.spawnedAt);
      const fraction = clamp(remainingMs / totalMs, 0, 1);
      const expiring = remainingMs < 1700;
      const blink = !expiring || Math.sin(now / 90 + ball.x) > -0.25 ? 1 : 0.3;
      const pulse = 0.5 + 0.5 * Math.sin(now / 300 + ball.x * 1.7 + ball.y);
      const bob = Math.sin(now / 430 + ball.x * 0.9 + ball.y) * u * 0.045;
      const cx = cellCenterX(ball.x);
      const cy = cellCenterY(ball.y) + bob;
      const radius = u * (0.285 + pulse * 0.012);

      ctx.save();
      ctx.globalAlpha = blink;

      const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, u * 0.66);
      halo.addColorStop(0, withAlpha(info.color, info.value > 0 ? 0.26 : 0.2));
      halo.addColorStop(1, withAlpha(info.color, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(cx - u * 0.7, cy - u * 0.7, u * 1.4, u * 1.4);

      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      const grad = ctx.createRadialGradient(
        cx - radius * 0.35,
        cy - radius * 0.4,
        radius * 0.08,
        cx,
        cy,
        radius * 1.15,
      );

      if (ball.type === "black") {
        grad.addColorStop(0, "#6d788e");
        grad.addColorStop(0.35, "#2a3142");
        grad.addColorStop(1, "#070a11");
      } else if (ball.type === "red") {
        grad.addColorStop(0, "#ffc0b8");
        grad.addColorStop(0.32, "#ff5a68");
        grad.addColorStop(1, "#a90f2b");
      } else if (ball.type === "blue") {
        grad.addColorStop(0, "#d8f2ff");
        grad.addColorStop(0.34, "#58b8ff");
        grad.addColorStop(1, "#135aa8");
      } else if (ball.type === "green") {
        grad.addColorStop(0, "#dcffe3");
        grad.addColorStop(0.34, "#58ef8d");
        grad.addColorStop(1, "#128548");
      } else {
        grad.addColorStop(0, "#ffe0f5");
        grad.addColorStop(0.34, "#ff7bd2");
        grad.addColorStop(1, "#9d1c78");
      }

      ctx.fillStyle = grad;
      ctx.shadowColor = info.color;
      ctx.shadowBlur = u * (0.22 + pulse * 0.12);
      ctx.fill();
      ctx.strokeStyle = ball.type === "black"
        ? "rgba(225,235,250,0.68)"
        : "rgba(255,255,255,0.55)";
      ctx.lineWidth = Math.max(1, u * 0.028);
      ctx.shadowBlur = 0;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx - radius * 0.32, cy - radius * 0.36, radius * 0.18, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fill();

      ctx.fillStyle = info.text;
      ctx.font = `800 ${Math.max(10, u * 0.27)}px ${CANVAS_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = info.text === "#ffffff" ? "rgba(0,0,0,0.65)" : "rgba(255,255,255,0.25)";
      ctx.shadowBlur = u * 0.06;
      ctx.fillText(formatDelta(info.value), cx, cy + u * 0.012);
      ctx.shadowBlur = 0;

      if (fraction < 0.34 || expiring) {
        const ringRadius = u * 0.39;
        ctx.beginPath();
        ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
        ctx.strokeStyle = withAlpha(info.color, 0.24);
        ctx.lineWidth = Math.max(1, u * 0.035);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          ringRadius,
          -Math.PI / 2,
          -Math.PI / 2 + fraction * Math.PI * 2,
        );
        ctx.strokeStyle = remainingMs < 800 ? "#ff657d" : info.color;
        ctx.lineWidth = Math.max(1.2, u * 0.045);
        ctx.lineCap = "round";
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  function drawSnakeEntity(entity, now, alpha, palette, options = {}) {
    if (!entity || entity.segments.length === 0) return;

    const u = board.unit;
    const points = getRenderPoints(entity, alpha);
    const bodyAlpha = options.alpha ?? 1;
    const frozen = entity.kind !== "white" && entity.frozenUntil > state.gameTime;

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

    const headGlow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, u * 1.1);
    headGlow.addColorStop(0, withAlpha(palette.glow, 0.18));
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

    // Frozen tint over the body.
    if (frozen) {
      ctx.globalAlpha = 0.46;
      ctx.strokeStyle = "#bdf3ff";
      ctx.lineWidth = u * 0.57;
      ctx.shadowColor = "#8fe6ff";
      ctx.shadowBlur = u * 0.34;
      strokeRuns();
    }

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

    if (frozen) {
      ctx.globalAlpha = 0.52;
      ctx.fillStyle = "#aeeeff";
      ctx.beginPath();
      ctx.arc(head.x, head.y, headRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = bodyAlpha;
    }

    const forwardX = entity.direction.x;
    const forwardY = entity.direction.y;
    const sideX = -forwardY;
    const sideY = forwardX;
    const eyeForward = u * 0.1;
    const eyeSide = u * 0.17;
    const eyeRadius = u * 0.098;
    const pupilRadius = u * 0.043;
    const blinkScale = now % 3600 < 115 ? 0.25 : 1;

    for (const sign of [-1, 1]) {
      const eyeX = head.x + forwardX * eyeForward + sideX * eyeSide * sign;
      const eyeY = head.y + forwardY * eyeForward + sideY * eyeSide * sign;

      ctx.beginPath();
      ctx.ellipse(eyeX, eyeY, eyeRadius, eyeRadius * blinkScale, 0, 0, Math.PI * 2);
      ctx.fillStyle = options.isWhite ? "#fff6f7" : "#f4fff9";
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
      ctx.fillStyle = options.isWhite ? "#8c1028" : "#031510";
      ctx.fill();
    }

    // A forked tongue flicks out every couple of seconds on the main snake.
    const tongueOut =
      options.flickTongue &&
      state.status === "playing" &&
      !prefersReducedMotion &&
      now % 2300 < 240;

    if (tongueOut) {
      const tongueStart = headRadius + u * 0.01;
      const tongueMid = headRadius + u * 0.18;
      const tongueTip = headRadius + u * 0.3;
      ctx.strokeStyle = "#ff6c9d";
      ctx.lineWidth = Math.max(1, u * 0.032);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(head.x + forwardX * tongueStart, head.y + forwardY * tongueStart);
      ctx.lineTo(head.x + forwardX * tongueMid, head.y + forwardY * tongueMid);
      ctx.moveTo(
        head.x + forwardX * tongueTip + sideX * u * 0.06,
        head.y + forwardY * tongueTip + sideY * u * 0.06,
      );
      ctx.lineTo(head.x + forwardX * tongueMid, head.y + forwardY * tongueMid);
      ctx.lineTo(
        head.x + forwardX * tongueTip - sideX * u * 0.06,
        head.y + forwardY * tongueTip - sideY * u * 0.06,
      );
      ctx.stroke();
    }

    // Frozen countdown ring around the head.
    if (frozen) {
      const remaining = Math.max(0, entity.frozenUntil - state.gameTime);
      const fraction = clamp(remaining / FREEZE_MS, 0, 1);
      const ringRadius = u * 0.67;
      ctx.globalAlpha = 0.95;
      ctx.beginPath();
      ctx.arc(head.x, head.y, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(184,242,255,0.2)";
      ctx.lineWidth = Math.max(1.5, u * 0.065);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(
        head.x,
        head.y,
        ringRadius,
        -Math.PI / 2,
        -Math.PI / 2 + fraction * Math.PI * 2,
      );
      ctx.strokeStyle = "#b8f2ff";
      ctx.lineWidth = Math.max(2, u * 0.085);
      ctx.lineCap = "round";
      ctx.stroke();

      ctx.fillStyle = "#c7f5ff";
      ctx.font = `700 ${Math.max(8, u * 0.2)}px ${CANVAS_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.shadowColor = "rgba(0,0,0,0.8)";
      ctx.shadowBlur = u * 0.1;
      ctx.fillText(`${(remaining / 1000).toFixed(1)}s`, head.x, head.y - u * 0.78);
    }

    ctx.restore();
  }

  function drawPlayerSnakes(now) {
    const alpha = getInterpolationAlpha();
    for (const snake of state.snakes) {
      const frozen = isSnakeFrozen(snake);
      drawSnakeEntity(snake, now, alpha, snake.palette, {
        flickTongue: snake.kind === "main" && !frozen,
      });
    }
  }

  function drawWhiteSnake(now) {
    const white = state.whiteSnake;
    if (!white) return;
    const alpha = getWhiteInterpolationAlpha();
    drawSnakeEntity(white, now, alpha, WHITE_PALETTE, {
      isWhite: true,
      alpha: white.phase === "returning" ? 0.72 : 1,
    });
  }

  function drawParticles() {
    const u = board.unit;
    for (const particle of state.particles) {
      const alpha = clamp(particle.life / particle.maxLife, 0, 1);
      const x = particle.x * board.cellW;
      const y = particle.y * board.cellH;
      const size = Math.max(1, particle.size * u * (0.45 + alpha * 0.7));
      const age = 1 - alpha;

      ctx.save();

      if (particle.shape === "ring") {
        const radius = u * particle.size * (0.55 + age * 1.45);
        ctx.globalAlpha = alpha * 0.68;
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = Math.max(1.2, u * 0.042 * (0.45 + alpha * 0.55));
        ctx.beginPath();
        ctx.ellipse(x, y, radius, radius * 0.72, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      if (particle.shape === "petal") {
        ctx.globalAlpha = alpha * 0.9;
        ctx.translate(x, y);
        ctx.rotate(age * Math.PI * 2.4 * (particle.spin || 1));
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, size * 1.15, size * 0.56, 0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }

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
      const fontSize = Math.max(10 * board.dpr, u * floater.size * 1.12);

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

    const hasBoardContent =
      state.snakes.length > 0 ||
      state.balls.length > 0 ||
      Boolean(state.whiteSnake) ||
      state.bombs.length > 0 ||
      state.iceCells.length > 0 ||
      state.portals.length > 0;
    // On the menu / pre-level brief the playfield canvas stays transparent so
    // the full-page living pixel garden behind the UI remains visible.
    if (!hasBoardContent) return;

    const activeTheme = getActiveThemeId();
    if (!activeTheme) {
      drawBackground();
    }

    let shakeX = 0;
    let shakeY = 0;
    if (!prefersReducedMotion && state.shake > 0 && state.status !== "paused") {
      const strength = state.shake * board.unit * 0.13;
      shakeX = (Math.random() * 2 - 1) * strength;
      shakeY = (Math.random() * 2 - 1) * strength;
    }

    ctx.save();
    ctx.translate(shakeX, shakeY);
    if (activeTheme) {
      drawThemeBackdrop(now, activeTheme);
    } else {
      drawGrid();
    }
    drawArenaBorder(now);

    drawIceCells(now);
    drawHoles(now);
    drawGreyHole(now);
    drawParticles();
    drawBombs(now);
    drawBalls(now);
    drawPlayerSnakes(now);
    drawWhiteSnake(now);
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
     11. HUD, animation loop & startup
     ========================================================================== */

  function updateEffectChips() {
    const chips = [];
    const inRun =
      state.status === "playing" ||
      state.status === "paused" ||
      state.status === "gameover" ||
      state.status === "level-complete";

    if (inRun && state.snakes.length > 0) {
      const frozenSnake = state.snakes.find((snake) => isSnakeFrozen(snake));
      if (frozenSnake) {
        chips.push({
          key: "frozen",
          type: "frozen",
          label: "FROZEN",
          detail: `${(Math.max(0, frozenSnake.frozenUntil - state.gameTime) / 1000).toFixed(1)}s`,
        });
      }
    }

    if (inRun && state.divisions > 0) {
      const multiplier = getSpeedMultiplier();
      chips.push({
        key: "pace",
        type: "split",
        label: `PACE ×${multiplier}`,
        detail: `${state.divisions} split${state.divisions === 1 ? "" : "s"}`,
      });
    }

    if (
      inRun &&
      state.levelData?.chaser &&
      (state.status === "playing" || state.status === "paused")
    ) {
      const white = state.whiteSnake;
      if (white && white.phase === "chasing") {
        const remaining = Math.max(
          0,
          white.spawnedAt + WHITE_CHASE_MS - state.gameTime,
        );
        chips.push({
          key: "white",
          type: "hunter",
          label: "WHITE HUNT",
          detail: `${(remaining / 1000).toFixed(1)}s`,
        });
      } else if (white && white.phase === "returning") {
        chips.push({
          key: "white",
          type: "hunter returning",
          label: "WHITE RETURN",
          detail: "to hole",
        });
      } else {
        chips.push({
          key: "white",
          type: "hunter quiet",
          label: "WHITE AWAY",
          detail: `${(Math.max(0, state.nextWhiteTickAt - state.gameTime) / 1000).toFixed(1)}s`,
        });
      }
    }

    const signature = chips.map((chip) => `${chip.key}:${chip.label}`).join("|");
    if (signature !== effectChipSignature) {
      effectChipSignature = signature;
      dom.effectChips.replaceChildren();
      for (const chipInfo of chips) {
        const chip = document.createElement("span");
        chip.className = "effect-chip";
        chip.dataset.type = chipInfo.type;
        chip.dataset.effect = chipInfo.key;

        const dot = document.createElement("i");
        dot.setAttribute("aria-hidden", "true");
        const label = document.createElement("strong");
        label.textContent = chipInfo.label;
        const detail = document.createElement("em");
        detail.textContent = chipInfo.detail;

        chip.append(dot, label, detail);
        dom.effectChips.append(chip);
      }
    } else {
      for (const chipInfo of chips) {
        const detail = dom.effectChips.querySelector(
          `[data-effect="${chipInfo.key}"] em`,
        );
        if (detail) detail.textContent = chipInfo.detail;
      }
    }
  }

  function updateTimerHud(level) {
    const inRun =
      state.status === "playing" ||
      state.status === "paused" ||
      state.status === "gameover" ||
      state.status === "level-complete";

    if (!inRun) {
      dom.timeLabel.textContent = "TIME";
      dom.timeValue.textContent = level.timeLimit ? "90.0" : "∞";
      dom.timeValue.classList.remove("is-critical");
      return;
    }

    if (level.timeLimit) {
      const remaining = Math.max(0, level.timeLimit - state.elapsed);
      dom.timeLabel.textContent = "TIME";
      dom.timeValue.textContent = formatClock(remaining / 1000);
      dom.timeValue.classList.toggle(
        "is-critical",
        state.status === "playing" && remaining <= 10_000,
      );
      return;
    }

    const white = state.whiteSnake;
    if (white && white.phase === "chasing") {
      const remaining = Math.max(0, white.spawnedAt + WHITE_CHASE_MS - state.gameTime);
      dom.timeLabel.textContent = "HUNT";
      dom.timeValue.textContent = formatClock(remaining / 1000);
      dom.timeValue.classList.toggle(
        "is-critical",
        state.status === "playing" && remaining <= 3000,
      );
    } else if (white && white.phase === "returning") {
      dom.timeLabel.textContent = "HUNT";
      dom.timeValue.textContent = "0.0";
      dom.timeValue.classList.add("is-critical");
    } else {
      const remaining = Math.max(0, state.nextWhiteTickAt - state.gameTime);
      dom.timeLabel.textContent = "NEXT";
      dom.timeValue.textContent = formatClock(remaining / 1000);
      dom.timeValue.classList.remove("is-critical");
    }
  }

  function updateHud() {
    syncLives();
    const level = getDisplayLevel();
    const inRun =
      state.status === "playing" ||
      state.status === "paused" ||
      state.status === "gameover" ||
      state.status === "level-complete";
    const shownScore = inRun ? state.score : 0;
    const shownTarget = inRun ? state.target : level.target;

    dom.scoreValue.textContent = formatPoints(shownScore);
    dom.targetValue.textContent = `/ ${shownTarget}`;
    dom.scoreValue.classList.toggle("is-negative", shownScore < 0);
    dom.scoreValue.classList.toggle("is-critical", shownScore <= -20);
    dom.levelValue.textContent = `${pad2(level.id)}/20`;

    updateTimerHud(level);

    syncPips(dom.livesValue, save.lives);

    dom.modeChip.dataset.mode = level.special ? "special" : "normal";
    dom.modeChipLabel.textContent = `LV ${pad2(level.id)} · ${level.special ? "SPECIAL" : "NORMAL"}`;

    const eligible = canSplit();
    dom.splitButton.disabled = !eligible;
    dom.splitButton.classList.toggle("is-ready", eligible);
    const hint = getSplitHint(level);
    dom.splitButton.title = hint;
    dom.splitButton.setAttribute("aria-label", hint);

    const orbCount = inRun ? state.balls.length : 0;
    dom.ballCountChip.textContent = `ORBS ${orbCount}/10`;
    dom.ballCountChip.classList.toggle("is-full", orbCount >= MAX_ORBS);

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
    }, 2800);
  }

  function hideToast() {
    window.clearTimeout(toastHideTimer);
    dom.toast.classList.remove("is-visible");
  }

  function refreshPersistentUI(now) {
    const changed = syncLives(now);
    const regenerating = save.lives < MAX_LIVES;

    // Refresh countdowns once per second while any life is regenerating.
    if (regenerating) {
      const countdown = formatLongCountdown(getNextLifeRemainingMs(now));
      const stamp = `${save.lives}|${countdown}`;
      if (stamp !== lifeUiStamp) {
        lifeUiStamp = stamp;
        if (state.status === "menu") {
          refreshMenuLivesUI(now);
          renderSidebar(getDisplayLevel());
        } else if (state.status === "gameover") {
          refreshGameOverLivesUI(now);
        } else if (state.status === "paused") {
          refreshPauseLivesUI(now);
        } else {
          refreshSidebarLivesUI(now);
        }
        updateHud();
      }
    } else {
      lifeUiStamp = "";
    }

    if (changed) {
      lifeUiStamp = "";
      if (state.status === "menu") {
        refreshMenuLivesUI(now);
        renderSidebar(getDisplayLevel());
        updateHud();
      } else if (state.status === "brief") {
        refreshMenuLivesUI(now);
        updateHud();
      } else if (state.status === "gameover") {
        refreshGameOverLivesUI(now);
        updateHud();
      } else if (state.status === "paused") {
        refreshPauseLivesUI(now);
        updateHud();
      } else {
        if (state.status === "playing" && !state.levelData) return;
        updateHud();
      }
    }

    if (state.status === "menu") {
      refreshMenuLivesUI(now);
    } else {
      refreshSidebarLivesUI(now);
    }
  }

  /* --- Full-page living pixel garden backdrop --------------------------- */

  const HOME_GARDEN_POND = {
    x: 0.78,
    y: 0.8,
    rx: 0.09,
    ry: 0.105,
    entryAngle: -2.2,
  };
  const HOME_GARDEN_ENTRY = {
    x: HOME_GARDEN_POND.x + Math.cos(HOME_GARDEN_POND.entryAngle) * HOME_GARDEN_POND.rx,
    y: HOME_GARDEN_POND.y + Math.sin(HOME_GARDEN_POND.entryAngle) * HOME_GARDEN_POND.ry,
  };
  const HOME_GARDEN = {
    bodyLength: 11,
    holeA: { x: 0.14, y: 0.68 },
    holeB: { x: 0.58, y: 0.64 },
    pond: HOME_GARDEN_POND,
    grassPath: [
      { x: 0.2, y: 0.74 },
      { x: 0.3, y: 0.6 },
      { x: 0.44, y: 0.58 },
      { x: 0.52, y: 0.66 },
      { x: 0.56, y: 0.78 },
      { x: 0.44, y: 0.87 },
      { x: 0.28, y: 0.86 },
      { x: 0.16, y: 0.78 },
      { x: 0.14, y: 0.68 },
    ],
    toPondPath: [
      { x: 0.58, y: 0.64 },
      { x: 0.65, y: 0.655 },
      { x: 0.7, y: 0.68 },
      { ...HOME_GARDEN_ENTRY },
    ],
    exitPondPath: [
      { x: 0.69, y: 0.82 },
      { x: 0.61, y: 0.75 },
      { x: 0.5, y: 0.72 },
      { x: 0.36, y: 0.78 },
      { x: 0.2, y: 0.74 },
    ],
    clouds: [
      { x: 0.05, y: 0.07, speed: 0.012, scale: 1 },
      { x: 0.3, y: 0.14, speed: 0.009, scale: 1 },
      { x: 0.58, y: 0.06, speed: 0.011, scale: 1 },
      { x: 0.82, y: 0.16, speed: 0.008, scale: 1 },
    ],
  };

  const HOME_GARDEN_FLOWER_COLORS = ["#ef5a5a", "#f4c84a", "#4a93e6", "#ff9bd9", "#fffdf4"];
  const homeGardenFlowers = (() => {
    const rng = createSeededRng(0xba51115c);
    const flowers = [];
    let guard = 0;
    while (flowers.length < 58 && guard < 1200) {
      guard += 1;
      const x = 0.025 + rng() * 0.95;
      const y = 0.46 + rng() * 0.47;
      const pdx = (x - HOME_GARDEN_POND.x) / 0.125;
      const pdy = (y - HOME_GARDEN_POND.y) / 0.15;
      if (pdx * pdx + pdy * pdy < 1.15) continue;
      if (
        Math.hypot((x - HOME_GARDEN.holeA.x) * 1.2, y - HOME_GARDEN.holeA.y) < 0.065 ||
        Math.hypot((x - HOME_GARDEN.holeB.x) * 1.2, y - HOME_GARDEN.holeB.y) < 0.06
      ) {
        continue;
      }
      flowers.push({
        x,
        y,
        color: HOME_GARDEN_FLOWER_COLORS[Math.floor(rng() * HOME_GARDEN_FLOWER_COLORS.length)],
        big: rng() < 0.22,
      });
    }
    return flowers;
  })();

  const homeGardenState = {
    initialized: false,
    lastNow: 0,
    phase: "grass",
    phaseTime: 0,
    path: [],
    pointIndex: 1,
    head: { x: 0, y: 0 },
    dir: { x: 1, y: 0 },
    body: [],
    activeCount: HOME_GARDEN.bodyLength,
    grow: 1,
    swimAngle: HOME_GARDEN_POND.entryAngle,
    spacing: 5,
  };

  function homeGardenWidth() {
    return dom.gardenBackdropCanvas
      ? dom.gardenBackdropCanvas.width
      : window.innerWidth;
  }

  function homeGardenHeight() {
    return dom.gardenBackdropCanvas
      ? dom.gardenBackdropCanvas.height
      : window.innerHeight;
  }

  function homeGardenPoint(norm) {
    return { x: norm.x * homeGardenWidth(), y: norm.y * homeGardenHeight() };
  }

  function resetHomeGardenState() {
    const st = homeGardenState;
    const W = homeGardenWidth();
    const spacing = Math.max(4.5, W / 85);
    const start = homeGardenPoint(HOME_GARDEN.grassPath[0]);
    st.spacing = spacing;
    st.phase = "grass";
    st.phaseTime = 0;
    st.path = HOME_GARDEN.grassPath.map(homeGardenPoint);
    st.pointIndex = 1;
    st.head = { ...start };
    st.dir = { x: 1, y: 0 };
    st.body = Array.from({ length: HOME_GARDEN.bodyLength }, (_, index) => ({
      x: start.x - index * spacing,
      y: start.y,
    }));
    st.activeCount = HOME_GARDEN.bodyLength;
    st.grow = 1;
    st.swimAngle = HOME_GARDEN_POND.entryAngle;
  }

  function resizeGardenBackdrop() {
    if (!dom.gardenBackdropCanvas || !gardenCtx) return;
    const canvas = dom.gardenBackdropCanvas;
    const scale = 3;
    const width = Math.max(140, Math.round(window.innerWidth / scale));
    const height = Math.max(100, Math.round(window.innerHeight / scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      resetHomeGardenState();
    }
  }

  function moveHomeGardenAlongPath(dt, speed) {
    const st = homeGardenState;
    const target = st.path[st.pointIndex];
    if (!target) return true;
    const dx = target.x - st.head.x;
    const dy = target.y - st.head.y;
    const dist = Math.hypot(dx, dy);
    const step = speed * dt;
    if (dist <= step || dist < 0.001) {
      st.head.x = target.x;
      st.head.y = target.y;
      st.pointIndex += 1;
      return st.pointIndex >= st.path.length;
    }
    st.dir = { x: dx / dist, y: dy / dist };
    st.head.x += (dx / dist) * step;
    st.head.y += (dy / dist) * step;
    return false;
  }

  function followHomeGardenBody() {
    const st = homeGardenState;
    const spacing = st.spacing;
    for (let i = 1; i < st.body.length; i += 1) {
      const prev = st.body[i - 1];
      const cur = st.body[i];
      const dx = prev.x - cur.x;
      const dy = prev.y - cur.y;
      const dist = Math.hypot(dx, dy);
      if (dist > spacing) {
        cur.x = prev.x - (dx / dist) * spacing;
        cur.y = prev.y - (dy / dist) * spacing;
      }
    }
  }

  function drawPixelCloud(c, x, y, scale) {
    const s = scale;
    c.fillStyle = "#fffdf4";
    c.fillRect(Math.round(x + 3 * s), Math.round(y), 9 * s, 2 * s);
    c.fillRect(Math.round(x), Math.round(y + 2 * s), 17 * s, 3 * s);
    c.fillRect(Math.round(x + 4 * s), Math.round(y + 5 * s), 10 * s, 2 * s);
    c.fillStyle = "#d5ecf6";
    c.fillRect(Math.round(x + 2 * s), Math.round(y + 6 * s), 13 * s, s);
  }

  function drawPixelBackdropFlower(c, x, y, color, sway, big) {
    const baseX = Math.round(x);
    const baseY = Math.round(y + (big ? 9 : 7));
    const fx = Math.round(x + sway);
    const fy = Math.round(y);
    c.fillStyle = "#2f7d3f";
    c.fillRect(baseX, fy + 3, 1, Math.max(1, baseY - fy - 3));
    if (fx !== baseX) {
      c.fillRect(Math.min(baseX, fx) + 1, fy + 3, 1, 1);
    }
    c.fillStyle = "#3f9e55";
    c.fillRect(baseX + 1, fy + 4, 2, 1);
    c.fillRect(baseX - 2, fy + 5, 2, 1);
    if (big) {
      c.fillStyle = "#181818";
      c.fillRect(fx - 3, fy - 1, 7, 3);
      c.fillRect(fx - 1, fy - 3, 3, 7);
      c.fillStyle = color;
      c.fillRect(fx - 2, fy - 1, 5, 3);
      c.fillRect(fx - 1, fy - 2, 3, 5);
      c.fillStyle = "#f4c84a";
      c.fillRect(fx - 1, fy - 1, 3, 3);
      c.fillStyle = "#fff2b0";
      c.fillRect(fx, fy, 1, 1);
    } else {
      c.fillStyle = "#181818";
      c.fillRect(fx - 2, fy - 1, 5, 3);
      c.fillRect(fx - 1, fy - 2, 3, 5);
      c.fillStyle = color;
      c.fillRect(fx - 1, fy - 1, 3, 3);
      c.fillRect(fx, fy - 2, 1, 5);
      c.fillRect(fx - 2, fy, 5, 1);
      c.fillStyle = "#f4c84a";
      c.fillRect(fx, fy, 1, 1);
    }
  }

  function drawHomeGarden(now) {
    if (!gardenCtx) return;
    const c = gardenCtx;
    const W = homeGardenWidth();
    const H = homeGardenHeight();
    const st = homeGardenState;
    const skyY = Math.round(H * 0.42);
    const tile = Math.max(8, Math.round(W / 42));
    const px = Math.max(2, Math.round(W / 160));

    c.clearRect(0, 0, W, H);

    // Pixel sky with a soft two-tone checker.
    c.fillStyle = "#8fd3ec";
    c.fillRect(0, 0, W, skyY);
    c.fillStyle = "rgba(255,255,255,0.12)";
    for (let y = 0, row = 0; y < skyY; y += tile, row += 1) {
      for (let x = row % 2 === 0 ? 0 : tile / 2; x < W; x += tile) {
        c.fillRect(Math.round(x), y, tile / 2, tile);
      }
    }

    // Pixel sun top-right.
    const sunSize = Math.max(10, Math.round(W * 0.036));
    const sunX = Math.round(W * 0.92);
    const sunY = Math.round(H * 0.08);
    c.fillStyle = "#181818";
    c.fillRect(sunX - 1, sunY - 1, sunSize + 2, sunSize + 2);
    c.fillStyle = "#f4c84a";
    c.fillRect(sunX, sunY, sunSize, sunSize);
    c.fillStyle = "#ffe99a";
    c.fillRect(sunX + px, sunY + px, px * 2, px * 2);
    c.fillStyle = "#f4c84a";
    c.fillRect(sunX + sunSize / 2 - 1, sunY - px * 2 - 1, 2, px * 2);
    c.fillRect(sunX + sunSize / 2 - 1, sunY + sunSize + 1, 2, px * 2);
    c.fillRect(sunX - px * 2 - 1, sunY + sunSize / 2 - 1, px * 2, 2);
    c.fillRect(sunX + sunSize + 1, sunY + sunSize / 2 - 1, px * 2, 2);

    // Drifting pixel clouds across the whole sky.
    const cloudScale = Math.max(1, Math.round(W / 230));
    HOME_GARDEN.clouds.forEach((cloud) => {
      const travel = 1.25;
      const nx = (((cloud.x + (now / 1000) * cloud.speed) % travel) + travel) % travel - 0.12;
      drawPixelCloud(c, nx * W, cloud.y * H, cloudScale);
    });

    // Distant pixel hills behind the meadow.
    for (const [hx, hy, hrx, hry, color] of [
      [0.12, 0.44, 0.22, 0.11, "#6fc17a"],
      [0.42, 0.43, 0.26, 0.13, "#63b56f"],
      [0.78, 0.44, 0.3, 0.14, "#6fc17a"],
    ]) {
      c.fillStyle = color;
      c.beginPath();
      c.ellipse(hx * W, hy * H, hrx * W, hry * H, 0, Math.PI, Math.PI * 2);
      c.fill();
    }

    // Meadow ground with checker texture.
    c.fillStyle = "#83d58b";
    c.fillRect(0, skyY, W, H - skyY);
    const groundTile = Math.round(tile * 1.35);
    for (let y = skyY, row = 0; y < H; y += groundTile, row += 1) {
      for (let x = row % 2 === 0 ? 0 : groundTile / 2; x < W; x += groundTile) {
        c.fillStyle = "rgba(36, 116, 66, 0.1)";
        c.fillRect(Math.round(x), y, groundTile / 2, groundTile);
      }
    }

    // Winding meadow footpath.
    const pathPoints = HOME_GARDEN.grassPath.slice(0, -1).map(homeGardenPoint);
    if (pathPoints.length > 0) {
      c.save();
      c.globalAlpha = 0.34;
      c.strokeStyle = "#f0e0ab";
      c.lineWidth = Math.max(5, W * 0.018);
      c.lineCap = "square";
      c.lineJoin = "round";
      c.beginPath();
      c.moveTo(pathPoints[0].x, pathPoints[0].y);
      for (let i = 1; i < pathPoints.length; i += 1) {
        c.lineTo(pathPoints[i].x, pathPoints[i].y);
      }
      c.stroke();
      c.restore();
    }

    // Few static grass tufts.
    c.fillStyle = "#3f9e55";
    const tuftCount = Math.max(18, Math.round(W / 22));
    for (let i = 0; i < tuftCount; i += 1) {
      const gx = Math.round(((i * 0.618033) % 1) * W);
      const gy = Math.round(skyY + 8 + ((i * 0.381966 + 0.17) % 1) * (H - skyY - 16));
      c.fillRect(gx, gy, 2, Math.max(3, px * 2));
      c.fillRect(gx - px, gy + px, px, Math.max(2, px * 1.5));
      c.fillRect(gx + px + 1, gy + px, px, Math.max(2, px * 1.5));
    }

    // Pond.
    const pond = HOME_GARDEN_POND;
    const pondX = pond.x * W;
    const pondY = pond.y * H;
    const pondRx = pond.rx * W;
    const pondRy = pond.ry * H;
    c.save();
    c.fillStyle = "#f0d27a";
    c.beginPath();
    c.ellipse(pondX, pondY, pondRx + px * 3, pondRy + px * 2.5, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#181818";
    c.beginPath();
    c.ellipse(pondX, pondY, pondRx + px * 1.6, pondRy + px * 1.4, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#3f8fd0";
    c.beginPath();
    c.ellipse(pondX, pondY, pondRx, pondRy, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#5aa8de";
    c.beginPath();
    c.ellipse(pondX - pondRx * 0.08, pondY - pondRy * 0.1, pondRx * 0.82, pondRy * 0.78, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "rgba(225, 247, 255, 0.62)";
    c.lineWidth = Math.max(1, px * 0.5);
    for (let i = 0; i < 4; i += 1) {
      const phase = ((now / 1900) + i * 0.27) % 1;
      c.globalAlpha = (1 - phase) * 0.6;
      c.beginPath();
      c.ellipse(
        pondX - pondRx * 0.45 + i * pondRx * 0.3,
        pondY - pondRy * 0.3 + (i % 2) * pondRy * 0.42,
        pondRx * (0.14 + phase * 0.26),
        pondRy * (0.1 + phase * 0.18),
        0,
        0,
        Math.PI * 2,
      );
      c.stroke();
    }
    c.globalAlpha = 1;
    c.restore();

    // Lily pads and lotus blossoms.
    for (const [fx, fy, fr, flower] of [
      [-0.42, -0.26, 0.28, true],
      [0.28, 0.08, 0.24, true],
      [-0.04, 0.38, 0.2, false],
      [0.48, -0.32, 0.16, false],
    ]) {
      const lx = pondX + pondRx * fx;
      const ly = pondY + pondRy * fy;
      const lw = Math.max(5, pondRx * fr);
      c.fillStyle = "#181818";
      c.beginPath();
      c.ellipse(lx, ly, lw + 1.5, lw * 0.62 + 1.5, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#58c472";
      c.beginPath();
      c.ellipse(lx, ly, lw, lw * 0.62, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#3f9e55";
      c.beginPath();
      c.ellipse(lx - lw * 0.2, ly - lw * 0.16, lw * 0.42, lw * 0.2, 0, 0, Math.PI * 2);
      c.fill();
      if (flower) {
        c.fillStyle = "#181818";
        c.fillRect(lx - px * 2.4 - 1, ly - lw * 0.55 - 1, px * 4.8 + 2, px * 3.8 + 2);
        c.fillStyle = "#ff9bd9";
        c.fillRect(lx - px * 2.4, ly - lw * 0.55, px * 4.8, px * 3.4);
        c.fillStyle = "#fffdf4";
        c.fillRect(lx - px * 0.5, ly - lw * 0.55 + px * 0.6, px, px);
        c.fillStyle = "#f4c84a";
        c.fillRect(lx - px * 0.5, ly - lw * 0.55 + px * 1.7, px, px);
      }
    }

    // Reeds along pond edges.
    for (const [fx, fy, rh, tip] of [
      [-1.02, 0.2, 0.55, 0.2],
      [-0.92, 0.42, 0.38, 0],
      [0.98, 0.26, 0.52, 0.18],
    ]) {
      const rx = pondX + pondRx * fx;
      const ry = pondY + pondRy * fy;
      const h = pondRy * rh;
      c.fillStyle = "#1f5a37";
      c.fillRect(Math.round(rx), Math.round(ry - h), Math.max(1.5, px * 0.6), Math.round(h));
      if (tip > 0) {
        c.fillStyle = "#7a4a2a";
        c.fillRect(Math.round(rx), Math.round(ry - h), Math.max(2, px * 0.9), Math.round(h * tip));
      }
    }

    // Two burrows.
    for (const hole of [HOME_GARDEN.holeA, HOME_GARDEN.holeB]) {
      const hx = hole.x * W;
      const hy = hole.y * H;
      const hrx = Math.max(7, W * 0.028);
      const hry = Math.max(4, H * 0.018);
      c.fillStyle = "#181818";
      c.beginPath();
      c.ellipse(hx, hy, hrx * 1.15, hry * 1.25, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#8a5a36";
      c.beginPath();
      c.ellipse(hx, hy - 0.5, hrx, hry * 1.08, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#24150f";
      c.beginPath();
      c.ellipse(hx, hy + 0.4, hrx * 0.74, hry * 0.76, 0, 0, Math.PI * 2);
      c.fill();
    }

    // Flowing/swaying pixel flowers spread across the meadow.
    homeGardenFlowers.forEach((flower, index) => {
      const sway = Math.round(Math.sin(now / 680 + index * 1.17) * 1.8);
      drawPixelBackdropFlower(
        c,
        flower.x * W,
        flower.y * H,
        flower.color,
        sway,
        flower.big,
      );
    });

    // Pixel butterflies.
    for (let i = 0; i < 3; i += 1) {
      const t = (now / 1000) * (0.55 + i * 0.12) + i * 2.1;
      const bx = Math.round(W * (0.5 + 0.44 * Math.sin(t * 0.7 + i * 1.4)));
      const by = Math.round(skyY + (H - skyY) * (0.18 + 0.12 * i) + 9 * Math.cos(t * 1.1 + i));
      const flap = Math.floor(now / 130 + i) % 2 === 0;
      c.fillStyle = "#181818";
      c.fillRect(bx - px, by - px * 0.5, px * 2 + 1, px + 1);
      c.fillStyle = i === 0 ? "#fffdf4" : i === 1 ? "#ffe27a" : "#ffd0e2";
      c.fillRect(bx - px * 0.5, by, px, px);
      if (flap) {
        c.fillRect(bx - px * 2, by - px * 1.4, px, px);
        c.fillRect(bx + px * 1.2, by - px * 1.4, px, px);
      }
    }

    // Ambient pixel snake.
    if (st.activeCount > 0) {
      if (st.phase === "pond") {
        c.save();
        c.strokeStyle = "rgba(220, 248, 255, 0.82)";
        c.lineWidth = Math.max(1, px * 0.5);
        const rippleRadius = Math.max(4, pondRx * 0.24) + Math.sin(now / 210) * 1.6;
        c.beginPath();
        c.ellipse(Math.round(st.head.x), Math.round(st.head.y) + 1, rippleRadius, rippleRadius * 0.46, 0, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }

      const count = Math.min(st.activeCount, HOME_GARDEN.bodyLength);
      const block = Math.max(2, Math.round(W / 150));
      for (let i = count - 1; i >= 0; i -= 1) {
        const part = st.body[i];
        const x = Math.round(part.x);
        const y = Math.round(part.y);
        const isHead = i === 0;
        const half = isHead ? block + 1 : block;
        c.fillStyle = "#181818";
        c.fillRect(x - half - 1, y - half - 1, (half + 1) * 2, (half + 1) * 2);
        c.fillStyle = isHead
          ? "#ffe27a"
          : i >= count - 2
            ? "#e59a3c"
            : i % 2 === 0
              ? "#f4c84a"
              : "#ffd968";
        c.fillRect(x - half, y - half, half * 2, half * 2);
        if (isHead) {
          c.fillStyle = "#fff6cf";
          c.fillRect(x - half + 1, y - half + 1, Math.max(1, block), Math.max(1, Math.floor(block * 0.6)));
          c.fillStyle = "#181818";
          const dx = Math.abs(st.dir.x) >= Math.abs(st.dir.y);
          const eyeOffset = Math.max(1, block);
          if (dx) {
            const eyeX = st.dir.x >= 0 ? x + eyeOffset - 1 : x - eyeOffset;
            c.fillRect(eyeX, y - eyeOffset, 1, 1);
            c.fillRect(eyeX, y + eyeOffset - 1, 1, 1);
            if (Math.floor(now / 420) % 6 === 0) {
              c.fillStyle = "#ef5a5a";
              c.fillRect(st.dir.x >= 0 ? x + half + 2 : x - half - 3, y, 2, 1);
            }
          } else {
            const eyeY = st.dir.y >= 0 ? y + eyeOffset - 1 : y - eyeOffset;
            c.fillRect(x - eyeOffset, eyeY, 1, 1);
            c.fillRect(x + eyeOffset - 1, eyeY, 1, 1);
            if (Math.floor(now / 420) % 6 === 0) {
              c.fillStyle = "#ef5a5a";
              c.fillRect(x, st.dir.y >= 0 ? y + half + 2 : y - half - 3, 1, 2);
            }
          }
        }
      }
    }
  }

  function updateHomeGarden(now) {
    if (!gardenCtx) return;
    resizeGardenBackdrop();
    const st = homeGardenState;
    if (!st.initialized || st.lastNow === 0) {
      resetHomeGardenState();
      st.initialized = true;
      st.lastNow = now;
    }
    const dt = Math.min(0.05, Math.max(0, (now - st.lastNow) / 1000));
    st.lastNow = now;
    const W = homeGardenWidth();
    const H = homeGardenHeight();
    const speed = Math.max(24, W * 0.15);
    const pondX = HOME_GARDEN_POND.x * W;
    const pondY = HOME_GARDEN_POND.y * H;
    const pondRx = HOME_GARDEN_POND.rx * W;
    const pondRy = HOME_GARDEN_POND.ry * H;

    if (st.phase === "grass") {
      const reached = moveHomeGardenAlongPath(dt, speed);
      followHomeGardenBody();
      if (reached) {
        st.phase = "enter";
        st.phaseTime = 0;
        st.activeCount = HOME_GARDEN.bodyLength;
      }
    } else if (st.phase === "enter") {
      st.phaseTime += dt;
      const progress = clamp(st.phaseTime / 0.45, 0, 1);
      st.activeCount = Math.ceil(HOME_GARDEN.bodyLength * (1 - progress));
      if (progress >= 1) {
        st.phase = "hidden";
        st.phaseTime = 0;
        st.activeCount = 0;
      }
    } else if (st.phase === "hidden") {
      st.phaseTime += dt;
      if (st.phaseTime >= 0.38) {
        const holeB = homeGardenPoint(HOME_GARDEN.holeB);
        st.phase = "toPond";
        st.phaseTime = 0;
        st.head = { ...holeB };
        st.body = Array.from({ length: HOME_GARDEN.bodyLength }, () => ({ ...holeB }));
        st.path = HOME_GARDEN.toPondPath.map(homeGardenPoint);
        st.pointIndex = 1;
        st.grow = 0;
        st.activeCount = 1;
      }
    } else if (st.phase === "toPond") {
      st.phaseTime += dt;
      st.grow = clamp(st.phaseTime / 0.45, 0, 1);
      const reached = moveHomeGardenAlongPath(dt, speed);
      followHomeGardenBody();
      st.activeCount = Math.max(1, Math.ceil(HOME_GARDEN.bodyLength * st.grow));
      if (reached) {
        st.phase = "pond";
        st.phaseTime = 0;
        st.swimAngle = HOME_GARDEN_POND.entryAngle;
      }
    } else if (st.phase === "pond") {
      st.phaseTime += dt;
      st.swimAngle += 1.65 * dt;
      st.head.x = pondX + Math.cos(st.swimAngle) * pondRx;
      st.head.y = pondY + Math.sin(st.swimAngle) * pondRy;
      st.dir = { x: -Math.sin(st.swimAngle), y: Math.cos(st.swimAngle) };
      followHomeGardenBody();
      st.activeCount = HOME_GARDEN.bodyLength;
      if (st.phaseTime >= 5.4) {
        st.phase = "exitPond";
        st.phaseTime = 0;
        st.path = [
          { x: st.head.x, y: st.head.y },
          ...HOME_GARDEN.exitPondPath.map(homeGardenPoint),
        ];
        st.pointIndex = 1;
      }
    } else if (st.phase === "exitPond") {
      const reached = moveHomeGardenAlongPath(dt, speed);
      followHomeGardenBody();
      if (reached) {
        st.phase = "grass";
        st.phaseTime = 0;
        st.path = HOME_GARDEN.grassPath.map(homeGardenPoint);
        st.pointIndex = 1;
      }
    }

    drawHomeGarden(now);
  }

  function gameLoop(now) {
    const deltaMs = Math.min(now - lastFrameTime, 50);
    lastFrameTime = now;

    if (state.status === "playing") {
      state.gameTime += deltaMs;
      state.elapsed += deltaMs;

      updateTimers();
      if (state.status === "playing") {
        updateBallSpawning(deltaMs);
      }

      if (state.status === "playing") {
        // The player's main snake being frozen does not stop split snakes, so
        // the shared step tick keeps running; frozen snakes simply hold still.
        state.stepAccumulator += deltaMs;
        let interval = getStepInterval();
        let safety = 0;

        while (
          state.status === "playing" &&
          state.stepAccumulator >= interval &&
          safety < 8
        ) {
          state.stepAccumulator -= interval;
          stepGame();
          interval = getStepInterval();
          safety += 1;
        }

        if (state.status !== "playing") state.stepAccumulator = 0;
      }

      if (state.status === "playing") {
        updateWhiteSnake(deltaMs);
      }
    }

    if (
      state.status === "playing" ||
      state.status === "gameover" ||
      state.status === "level-complete"
    ) {
      updateVisuals(deltaMs / 1000);
    }

    uiAccumulator += deltaMs;
    if (uiAccumulator >= 70) {
      refreshPersistentUI(Date.now());
      updateHud();
      syncSoundUI();
      uiAccumulator = 0;
    }

    updateHomeGarden(now);
    drawScene(now);
    window.requestAnimationFrame(gameLoop);
  }

  function bindResize() {
    resizeCanvas();
    resizeGardenBackdrop();

    if ("ResizeObserver" in window) {
      const observer = new ResizeObserver(resizeCanvas);
      observer.observe(dom.canvas.parentElement);
    } else {
      window.addEventListener("resize", resizeCanvas);
    }
    window.addEventListener("resize", resizeGardenBackdrop);

    window.addEventListener("orientationchange", () => {
      window.setTimeout(() => {
        resizeCanvas();
        resizeGardenBackdrop();
      }, 80);
    });
  }

  function init() {
    if (!ctx) {
      console.error("Basilisk Realm requires a browser with canvas support.");
      return;
    }

    prepareLevelLayouts();
    syncLives();
    save.selectedLevel = clamp(save.selectedLevel, 1, save.unlocked);
    persistSave();

    syncSoundUI();
    openCampaignMap({ selected: save.selectedLevel, focus: false, silent: true });
    bindInput();
    bindResize();
    attemptAutoplayAudio();

    dom.scoreValue.addEventListener("animationend", () => {
      dom.scoreValue.classList.remove("is-popping");
    });

    lastFrameTime = performance.now();
    window.requestAnimationFrame(gameLoop);

    if (DEBUG_MODE) {
      window.__BASILISK_REALM__ = {
        state,
        get save() {
          return save;
        },
        LEVELS,
        THEMES,
        THEME_ORDER,
        MUSIC_TRACKS,
        Music,
        BALL_TYPES,
        RULE_LIBRARY,
        startLevelAttempt,
        requestBrief,
        beginBriefLevel,
        openCampaignMap,
        selectLevel,
        endGame,
        completeLevel,
        stepGame,
        attemptSplit,
        splitPlayerSnake,
        spawnBall,
        corruptTenBalls,
        spawnWhiteSnake,
        beginWhiteReturn,
        finishWhiteReturn,
        stepWhiteSnake,
        updateWhiteSnake,
        updateTimers,
        updateBallSpawning,
        checkWhiteCollision,
        queueDirection,
        pauseGame,
        resumeGame,
        restartCurrentLevel,
        quitCurrentLevel,
        retryFromGameOver,
        goToNextLevel,
        selectMode: openCampaignMap,
        getStepInterval,
        getBallSpawnInterval,
        getBallLifetime,
        getSpeedMultiplier,
        canSplit,
        getSplitHint,
        homeGardenState,
        ambientSnakeState,
        getCurrentUser: () => currentUser,
        loadAccounts: () => loadAccounts().users.map(publicUser),
        createPlayerAccount,
        authenticatePlayer,
        signOutPlayer,
        openAccountOverlay,
        closeAccountOverlay,
        renderAccountUI,
        syncAccountButton,
        syncLives,
        spendLife,
        syncPips,
        updateHud,
        renderMenuUI,
        refreshMenuLivesUI,
        refreshSidebarLivesUI,
        refreshGameOverLivesUI,
        board,
        COLS,
        ROWS,
        FREEZE_MS,
        NEGATIVE_FLOOR,
        SPLIT_MIN_SCORE,
        SPLIT_MIN_LENGTH,
      };
    }
  }

  init();
})();
