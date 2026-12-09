/**
 * Geyser Planimeter — Centralized Game State & 10-Level Geothermal Engine
 * -------------------------------------------------------------------------
 * Supports 8 centralized game states:
 *   Loading | Main menu | Level selection | Ready | Playing | Paused | Level complete | Game over
 *
 * Provides explicit lifecycle methods:
 *   startLevel(), pauseGame(), resumeGame(), restartLevel(), completeLevel()
 *   plus triggerGameOver(), prepareLevel(), openLevelSelection(), openMainMenu()
 *
 * Each of the 10 levels defines independent objectives, grid layouts,
 * battery settings, geyser locations, and eruption configurations.
 */

(() => {
  "use strict";

  /* =========================================================================
   * 1. Centralized States & Engine Constants
   * ========================================================================= */
  const GAME_STATES = Object.freeze({
    LOADING: "Loading",
    MAIN_MENU: "Main menu",
    LEVEL_SELECTION: "Level selection",
    READY: "Ready",
    PLAYING: "Playing",
    PAUSED: "Paused",
    LEVEL_COMPLETE: "Level complete",
    GAME_OVER: "Game over",
  });

  const VALID_TRANSITIONS = Object.freeze({
    [GAME_STATES.LOADING]: [GAME_STATES.MAIN_MENU],
    [GAME_STATES.MAIN_MENU]: [GAME_STATES.LEVEL_SELECTION, GAME_STATES.READY, GAME_STATES.PLAYING],
    [GAME_STATES.LEVEL_SELECTION]: [GAME_STATES.MAIN_MENU, GAME_STATES.READY],
    [GAME_STATES.READY]: [GAME_STATES.PLAYING, GAME_STATES.LEVEL_SELECTION, GAME_STATES.MAIN_MENU],
    [GAME_STATES.PLAYING]: [
      GAME_STATES.PAUSED,
      GAME_STATES.PLAYING, // restartLevel
      GAME_STATES.LEVEL_COMPLETE,
      GAME_STATES.GAME_OVER,
      GAME_STATES.LEVEL_SELECTION,
      GAME_STATES.MAIN_MENU,
    ],
    [GAME_STATES.PAUSED]: [
      GAME_STATES.PLAYING,
      GAME_STATES.READY,
      GAME_STATES.LEVEL_SELECTION,
      GAME_STATES.MAIN_MENU,
    ],
    [GAME_STATES.LEVEL_COMPLETE]: [
      GAME_STATES.READY,
      GAME_STATES.PLAYING,
      GAME_STATES.LEVEL_SELECTION,
      GAME_STATES.MAIN_MENU,
    ],
    [GAME_STATES.GAME_OVER]: [
      GAME_STATES.READY,
      GAME_STATES.PLAYING,
      GAME_STATES.LEVEL_SELECTION,
      GAME_STATES.MAIN_MENU,
    ],
  });

  const TERRAIN_TYPES = Object.freeze({
    sinter: {
      id: "sinter",
      label: "Silica Sinter",
      fill: "#2c3643",
      altFill: "#313c4a",
      stroke: "#3c4959",
    },
    basalt: {
      id: "basalt",
      label: "Fractured Basalt",
      fill: "#1a2029",
      altFill: "#1f2732",
      stroke: "#2c3645",
    },
    sulfur: {
      id: "sulfur",
      label: "Sulfur Crust",
      fill: "#4b4222",
      altFill: "#554b27",
      stroke: "#6f6231",
    },
    pool: {
      id: "pool",
      label: "Mineral Basin",
      fill: "#154961",
      altFill: "#195672",
      stroke: "#237396",
    },
    thin: {
      id: "thin",
      label: "Thin Thermal Crust",
      fill: "#432824",
      altFill: "#4d2f2a",
      stroke: "#6f3e36",
    },
  });

  const CELL_STATES = Object.freeze({
    UNCLAIMED: "Unclaimed",
    PLAYER_TERRITORY: "Player territory",
    SAFE_ZONE: "Safe zone",
    HAZARD_ZONE: "Hazard zone",
    GEYSER_ZONE: "Geyser zone",
    STEAM_BLOCKED: "Temporary steam-blocked zone",
  });

  const CELL_STATE_LIST = Object.freeze(Object.values(CELL_STATES));

  const ENGINE_CONFIG = Object.freeze({
    tileSize: 54,
    tileAreaSqMeters: 2.5,
    minZoom: 0.45,
    maxZoom: 2.6,
    maxParticles: 280,
    maxPressureKpa: 340,
  });

  /* =========================================================================
   * 2. Centralized Game State Manager
   * ========================================================================= */
  class GameStateManager {
    constructor(initialState = GAME_STATES.LOADING) {
      this.currentState = initialState;
      this.previousState = null;
      this.context = {};
      this.listeners = new Set();
    }

    getState() {
      return this.currentState;
    }

    is(state) {
      return this.currentState === state;
    }

    canTransition(nextState) {
      const allowed = VALID_TRANSITIONS[this.currentState] || [];
      return allowed.includes(nextState);
    }

    setState(nextState, context = {}) {
      if (!Object.values(GAME_STATES).includes(nextState)) {
        throw new Error(`Unknown game state: ${nextState}`);
      }
      if (this.currentState !== nextState && !this.canTransition(nextState)) {
        console.warn(`Blocked invalid transition: ${this.currentState} -> ${nextState}`);
        return false;
      }
      this.previousState = this.currentState;
      this.currentState = nextState;
      this.context = { ...context };
      for (const listener of this.listeners) {
        listener(this.currentState, this.previousState, this.context);
      }
      return true;
    }

    subscribe(listener) {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    }
  }

  /* =========================================================================
   * 3. Asset Manager, Audio System & Campaign Progress Persistence
   * ========================================================================= */
  class ProgressManager {
    constructor(totalLevels = 10, storageKey = "geyser_planimeter_progress_v1") {
      this.totalLevels = totalLevels;
      this.storageKey = storageKey;
      this.unlockedLevel = 1;
      this.completedLevels = [];
      this.load();
    }

    load() {
      this.unlockedLevel = 1;
      this.completedLevels = [];
      try {
        const raw = window.localStorage ? window.localStorage.getItem(this.storageKey) : null;
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          const unlocked = Number(parsed.unlockedLevel);
          if (Number.isFinite(unlocked)) {
            this.unlockedLevel = Math.max(1, Math.min(this.totalLevels, Math.floor(unlocked)));
          }
          if (Array.isArray(parsed.completedLevels)) {
            const cleanSet = new Set();
            for (const id of parsed.completedLevels) {
              const n = Math.floor(Number(id));
              if (n >= 1 && n <= this.totalLevels) cleanSet.add(n);
            }
            this.completedLevels = Array.from(cleanSet).sort((a, b) => a - b);
          }
          // Ensure every level immediately following a completed level stays unlocked
          for (const doneId of this.completedLevels) {
            this.unlockedLevel = Math.max(
              this.unlockedLevel,
              Math.min(this.totalLevels, doneId + 1)
            );
          }
        }
      } catch (err) {
        console.warn("Unable to read saved progress from localStorage:", err);
      }
    }

    save() {
      try {
        if (!window.localStorage) return;
        window.localStorage.setItem(
          this.storageKey,
          JSON.stringify({
            unlockedLevel: this.unlockedLevel,
            completedLevels: this.completedLevels,
          })
        );
      } catch (err) {
        console.warn("Unable to save progress to localStorage:", err);
      }
    }

    isUnlocked(levelId) {
      return levelId >= 1 && levelId <= this.unlockedLevel;
    }

    isCompleted(levelId) {
      return this.completedLevels.includes(levelId);
    }

    markLevelCompleted(levelId) {
      const n = Math.floor(Number(levelId));
      if (n < 1 || n > this.totalLevels) return;
      if (!this.completedLevels.includes(n)) {
        this.completedLevels.push(n);
        this.completedLevels.sort((a, b) => a - b);
      }
      if (n + 1 <= this.totalLevels && this.unlockedLevel < n + 1) {
        this.unlockedLevel = n + 1;
      }
      this.save();
    }

    getResumeLevelIndex() {
      return Math.max(0, Math.min(this.totalLevels - 1, this.unlockedLevel - 1));
    }

    resetProgress() {
      this.unlockedLevel = 1;
      this.completedLevels = [];
      this.save();
    }
  }

  class AssetManager {
    constructor() {
      this.sprites = new Map();
      this.manifest = {
        geyser: "sprites/geyser.svg",
        steamVent: "sprites/steam-vent.svg",
        planimeterRig: "sprites/planimeter-rig.svg",
        warningMarker: "sprites/warning-marker.svg",
        geothermalRock: "sprites/geothermal-rock.svg",
      };
    }

    loadAll() {
      return Promise.all(
        Object.entries(this.manifest).map(([key, src]) => this._loadImage(key, src))
      );
    }

    _loadImage(key, src) {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          this.sprites.set(key, img);
          resolve({ key, ok: true });
        };
        img.onerror = () => resolve({ key, ok: false });
        img.src = src;
      });
    }

    get(key) {
      return this.sprites.get(key) || null;
    }
  }

  class AudioSystem {
    constructor() {
      this.ctx = null;
      this.muted = true;
      this.volume = 0.7;
      this.masterGain = null;
      this.ambientGain = null;
      this.ambientOsc = null;
      this._noiseBuffer = null;
    }

    setVolume(pctOrUnit) {
      const normalized = pctOrUnit > 1 ? pctOrUnit / 100 : pctOrUnit;
      this.volume = Math.max(0, Math.min(1, Number.isFinite(normalized) ? normalized : 0.7));
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
      }
      return this.volume;
    }

    toggleMute() {
      this.muted = !this.muted;
      if (!this.muted) {
        this._ensureContext();
        this._setAmbientActive(true);
        this.playPing(520);
      } else {
        this._setAmbientActive(false);
      }
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
      }
      return this.muted;
    }

    _ensureContext() {
      if (this.ctx) {
        if (this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = 0;
      this.ambientGain.connect(this.masterGain);

      this.ambientOsc = this.ctx.createOscillator();
      this.ambientOsc.type = "triangle";
      this.ambientOsc.frequency.value = 52;
      this.ambientOsc.connect(this.ambientGain);
      this.ambientOsc.start();

      // Pre-build 0.5s white noise buffer for steam hiss & eruption SFX
      const sampleCount = Math.floor(this.ctx.sampleRate * 0.5);
      this._noiseBuffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
      const data = this._noiseBuffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }

    _setAmbientActive(active) {
      if (!this.ctx || !this.ambientGain) return;
      const now = this.ctx.currentTime;
      this.ambientGain.gain.cancelScheduledValues(now);
      this.ambientGain.gain.setTargetAtTime(active ? 0.028 : 0, now, 0.12);
    }

    _outNode() {
      return this.masterGain || (this.ctx ? this.ctx.destination : null);
    }

    _playTone(freq, duration = 0.14, type = "sine", peakGain = 0.06, endFreq = null, delay = 0) {
      if (this.muted || !this.ctx) return;
      const out = this._outNode();
      if (!out) return;
      const start = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
      }
      gain.gain.setValueAtTime(peakGain, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    }

    playPing(freq = 620) {
      this._playTone(freq, 0.15, "sine", 0.05);
    }

    playMoveStep(isTurn = false) {
      if (isTurn) {
        this._playTone(460, 0.08, "triangle", 0.045, 580);
      } else {
        this._playTone(280, 0.055, "sine", 0.03, 330);
      }
    }

    playTracePoint(isAnchor = false) {
      if (isAnchor) {
        this._playTone(540, 0.12, "sine", 0.055, 720);
      } else {
        this._playTone(620, 0.06, "sine", 0.035, 680);
      }
    }

    playDash() {
      this._playTone(240, 0.18, "sawtooth", 0.055, 860);
      this._playTone(480, 0.14, "triangle", 0.04, 1020, 0.02);
    }

    playCaptureSuccess(isExactWin = false) {
      const notes = isExactWin ? [523.25, 659.25, 783.99, 1046.5] : [493.88, 622.25, 739.99];
      notes.forEach((f, idx) => this._playTone(f, 0.22, "triangle", 0.06, null, idx * 0.065));
    }

    playInvalidCapture() {
      this._playTone(300, 0.14, "sawtooth", 0.055, 200, 0);
      this._playTone(210, 0.18, "sawtooth", 0.05, 140, 0.11);
    }

    playBatteryWarning() {
      this._playTone(760, 0.09, "square", 0.035, 680, 0);
      this._playTone(640, 0.11, "square", 0.035, 520, 0.11);
    }

    playEruptionWarning() {
      this._playTone(440, 0.12, "triangle", 0.065, 520, 0);
      this._playTone(554, 0.12, "triangle", 0.065, 440, 0.14);
      this._playTone(440, 0.16, "triangle", 0.055, 520, 0.28);
    }

    playActiveEruption() {
      if (this.muted || !this.ctx) return;
      const out = this._outNode();
      if (!out) return;
      // Low sub-bass rumble + pressurized filtered steam hiss
      this._playTone(88, 0.48, "sawtooth", 0.095, 42, 0);
      if (this._noiseBuffer) {
        const now = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = this._noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(1100, now);
        filter.Q.value = 1.4;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(out);
        src.start(now);
        src.stop(now + 0.46);
      }
    }

    playLevelComplete(isFinal = false) {
      if (isFinal) {
        this.playVictoryFanfare();
        return;
      }
      const notes = [440, 554.37, 659.25, 880];
      notes.forEach((f, idx) => this._playTone(f, 0.28, "triangle", 0.065, null, idx * 0.08));
    }

    playVictoryFanfare() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((f, idx) =>
        this._playTone(f, 0.45, idx === notes.length - 1 ? "triangle" : "sine", 0.07, null, idx * 0.095)
      );
    }
  }

  /* =========================================================================
   * 4. Geometry & Grid Terrain
   * ========================================================================= */
  function createSeededRng(seed) {
    let state = seed >>> 0;
    return () => {
      state = (1664525 * state + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function computePolygonAreaGrid(points) {
    if (!points || points.length < 3) return 0;
    let sum = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      sum += a.col * b.row - b.col * a.row;
    }
    return Math.abs(sum) * 0.5;
  }

  function isPointInPolygon(px, py, polygon) {
    if (!polygon || polygon.length < 3) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i].col;
      const yi = polygon[i].row;
      const xj = polygon[j].col;
      const yj = polygon[j].row;
      const intersect =
        yi > py !== yj > py &&
        px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  /**
   * Configurable, reusable square-cell territory & collision grid.
   * Consistent coordinate system:
   *   - Grid space:  integer (col, row) in [0..cols-1] x [0..rows-1]
   *   - World space: pixels  (wx, wy) = (col * cellSize, row * cellSize)
   */
  class TerritoryGrid {
    constructor(gridConfig) {
      this.cols = gridConfig.cols;
      this.rows = gridConfig.rows;
      this.seed = gridConfig.seed || 0;
      this.cellSize = gridConfig.cellSize || ENGINE_CONFIG.tileSize;
      this.cellAreaSqMeters =
        gridConfig.cellAreaSqMeters || ENGINE_CONFIG.tileAreaSqMeters;
      this.tiles = [];
      this._generate(gridConfig.seed, gridConfig.patches || []);
    }

    _generate(seed, patches) {
      const rng = createSeededRng(seed);
      this.tiles = Array.from({ length: this.rows }, (_, y) =>
        Array.from({ length: this.cols }, (_, x) => {
          const edgeDist = Math.min(x, y, this.cols - 1 - x, this.rows - 1 - y);
          const n = rng();
          let type = "sinter";
          if (edgeDist === 0 && n < 0.72) {
            type = "basalt";
          } else if (n < 0.18) {
            type = "basalt";
          } else if (n < 0.31) {
            type = "sulfur";
          } else if (n < 0.38) {
            type = "thin";
          }
          return {
            col: x,
            row: y,
            x,
            y,
            type,
            variation: rng(),
            state: CELL_STATES.UNCLAIMED,
            baseState: CELL_STATES.UNCLAIMED,
            steamBlockTimer: 0,
            steamHazardTimer: 0,
          };
        })
      );

      for (const patch of patches) {
        this._paintPatch(patch);
      }
    }

    _paintPatch(patch) {
      const { shape, type, cx, cy, rx = 1, ry = 1, x1, y1, x2, y2 } = patch;
      for (let y = 0; y < this.rows; y++) {
        for (let x = 0; x < this.cols; x++) {
          let inside = false;
          if (shape === "ellipse") {
            const dx = (x - cx) / Math.max(0.5, rx);
            const dy = (y - cy) / Math.max(0.5, ry);
            inside = dx * dx + dy * dy <= 1;
          } else if (shape === "rect") {
            inside = x >= x1 && x <= x2 && y >= y1 && y <= y2;
          }
          if (inside) {
            this.tiles[y][x].type = type;
          }
        }
      }
    }

    /* --- Coordinate Conversions --- */
    isInBounds(col, row) {
      return col >= 0 && row >= 0 && col < this.cols && row < this.rows;
    }

    worldToGrid(wx, wy) {
      return {
        col: Math.floor(wx / this.cellSize),
        row: Math.floor(wy / this.cellSize),
      };
    }

    gridToWorldOrigin(col, row) {
      return {
        x: col * this.cellSize,
        y: row * this.cellSize,
      };
    }

    gridToWorldCenter(col, row) {
      return {
        x: (col + 0.5) * this.cellSize,
        y: (row + 0.5) * this.cellSize,
      };
    }

    gridToWorldRect(col, row) {
      return {
        x: col * this.cellSize,
        y: row * this.cellSize,
        width: this.cellSize,
        height: this.cellSize,
      };
    }

    getWorldDimensions() {
      return {
        width: this.cols * this.cellSize,
        height: this.rows * this.cellSize,
      };
    }

    /* --- Cell Accessors & State Transitions --- */
    getTile(col, row) {
      if (!this.isInBounds(col, row)) return null;
      return this.tiles[row][col];
    }

    setTileType(col, row, type) {
      const tile = this.getTile(col, row);
      if (tile && TERRAIN_TYPES[type]) {
        tile.type = type;
      }
    }

    getCellState(col, row) {
      const tile = this.getTile(col, row);
      return tile ? tile.state : null;
    }

    setCellState(col, row, nextState, { updateBase = true, steamDuration = 0 } = {}) {
      const tile = this.getTile(col, row);
      if (!tile || !CELL_STATE_LIST.includes(nextState)) return false;
      tile.state = nextState;
      if (updateBase && nextState !== CELL_STATES.STEAM_BLOCKED) {
        tile.baseState = nextState;
      }
      if (nextState === CELL_STATES.STEAM_BLOCKED) {
        tile.steamBlockTimer = Math.max(tile.steamBlockTimer, steamDuration);
      } else {
        tile.steamBlockTimer = 0;
      }
      return true;
    }

    setTemporarySteamBlock(col, row, durationSeconds = 3.0) {
      const tile = this.getTile(col, row);
      if (!tile) return false;
      if (
        tile.state === CELL_STATES.GEYSER_ZONE ||
        tile.baseState === CELL_STATES.STEAM_BLOCKED
      ) {
        return false;
      }
      if (
        tile.state !== CELL_STATES.STEAM_BLOCKED &&
        !(tile.steamHazardTimer > 0 && tile.state === CELL_STATES.HAZARD_ZONE)
      ) {
        tile.baseState = tile.state;
      }
      tile.state = CELL_STATES.STEAM_BLOCKED;
      tile.steamBlockTimer = Math.max(tile.steamBlockTimer, durationSeconds);
      return true;
    }

    setTemporarySteamHazard(col, row, durationSeconds = 3.5) {
      const tile = this.getTile(col, row);
      if (!tile) return false;
      if (
        tile.state === CELL_STATES.GEYSER_ZONE ||
        tile.state === CELL_STATES.SAFE_ZONE ||
        tile.state === CELL_STATES.STEAM_BLOCKED
      ) {
        return false;
      }
      if (tile.state !== CELL_STATES.HAZARD_ZONE) {
        tile.baseState = tile.state;
      }
      tile.state = CELL_STATES.HAZARD_ZONE;
      tile.steamHazardTimer = Math.max(tile.steamHazardTimer, durationSeconds);
      return true;
    }

    tickTemporaryBlocks(dt) {
      for (let row = 0; row < this.rows; row++) {
        for (let col = 0; col < this.cols; col++) {
          const tile = this.tiles[row][col];
          if (tile.steamHazardTimer > 0) {
            tile.steamHazardTimer = Math.max(0, tile.steamHazardTimer - dt);
          }
          if (tile.state === CELL_STATES.STEAM_BLOCKED && tile.steamBlockTimer > 0) {
            tile.steamBlockTimer -= dt;
            if (tile.steamBlockTimer <= 0) {
              tile.steamBlockTimer = 0;
              tile.state =
                tile.steamHazardTimer > 0
                  ? CELL_STATES.HAZARD_ZONE
                  : tile.baseState || CELL_STATES.UNCLAIMED;
            }
          } else if (
            tile.state === CELL_STATES.HAZARD_ZONE &&
            tile.steamHazardTimer === 0 &&
            tile.baseState &&
            tile.baseState !== CELL_STATES.HAZARD_ZONE
          ) {
            tile.state = tile.baseState;
          }
        }
      }
    }

    initializeFromBlueprint(bp) {
      // 1. Mark terrain-derived hazard zones (thin thermal crust)
      for (let row = 0; row < this.rows; row++) {
        for (let col = 0; col < this.cols; col++) {
          const tile = this.tiles[row][col];
          const initState =
            tile.type === "thin" ? CELL_STATES.HAZARD_ZONE : CELL_STATES.UNCLAIMED;
          tile.state = initState;
          tile.baseState = initState;
          tile.steamBlockTimer = 0;
        }
      }

      // 2. Apply warning markers as Hazard zones
      for (const w of bp.warnings || []) {
        this.setCellState(w.col, w.row, CELL_STATES.HAZARD_ZONE);
      }

      // 3. Apply initial Player territory from starter boundary polygons
      for (const b of bp.boundaries || []) {
        for (let row = 0; row < this.rows; row++) {
          for (let col = 0; col < this.cols; col++) {
            if (isPointInPolygon(col + 0.5, row + 0.5, b.points)) {
              const cur = this.getCellState(col, row);
              if (cur === CELL_STATES.UNCLAIMED) {
                this.setCellState(col, row, CELL_STATES.PLAYER_TERRITORY);
              }
            }
          }
        }
      }

      // 4. Mark planimeter machine pads as Safe zones
      for (const rig of bp.rigs || []) {
        this.setCellState(rig.col, rig.row, CELL_STATES.SAFE_ZONE);
      }

      // 5. Mark geyser vent cells as Geyser zones (higher priority than territory/hazard)
      for (const g of bp.geyserLocations || []) {
        if (this.getTile(g.col, g.row)?.type === "basalt") {
          this.setTileType(g.col, g.row, "sinter");
        }
        this.setCellState(g.col, g.row, CELL_STATES.GEYSER_ZONE);
      }

      // 6. Seed persistent steam obstacle cells (permanent STEAM_BLOCKED terrain)
      for (const obs of bp.steamObstacles || []) {
        this.setCellState(obs.col, obs.row, CELL_STATES.STEAM_BLOCKED, true, 0);
      }

      // 7. Seed high-intensity steam vents as initial Temporary steam-blocked zones
      for (const v of bp.vents || []) {
        if (v.intensity >= 0.88) {
          this.setTemporarySteamBlock(v.col, v.row, 4.5);
        }
      }
    }

    /* --- Territory Area & Boundary Calculations --- */
    countCellsByState(targetState) {
      let count = 0;
      for (let row = 0; row < this.rows; row++) {
        for (let col = 0; col < this.cols; col++) {
          if (this.tiles[row][col].state === targetState) {
            count++;
          }
        }
      }
      return count;
    }

    getStateCounts() {
      const counts = {};
      for (const s of CELL_STATE_LIST) counts[s] = 0;
      for (let row = 0; row < this.rows; row++) {
        for (let col = 0; col < this.cols; col++) {
          const st = this.tiles[row][col].state;
          counts[st] = (counts[st] || 0) + 1;
        }
      }
      return counts;
    }

    calculateTerritoryAreaSqMeters({ includeSafeZone = false } = {}) {
      let cells = this.countCellsByState(CELL_STATES.PLAYER_TERRITORY);
      if (includeSafeZone) {
        cells += this.countCellsByState(CELL_STATES.SAFE_ZONE);
      }
      return cells * this.cellAreaSqMeters;
    }

    calculateRegionTerritoryAreaSqMeters(zoneBounds) {
      if (!zoneBounds) return this.calculateTerritoryAreaSqMeters();
      const c0 = Math.max(0, zoneBounds.colMin);
      const c1 = Math.min(this.cols - 1, zoneBounds.colMax);
      const r0 = Math.max(0, zoneBounds.rowMin);
      const r1 = Math.min(this.rows - 1, zoneBounds.rowMax);
      let count = 0;
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (this.tiles[r][c].state === CELL_STATES.PLAYER_TERRITORY) {
            count++;
          }
        }
      }
      return count * this.cellAreaSqMeters;
    }

    calculateTerritoryRatio(targetAreaSqMeters, options = {}) {
      const area = this.calculateTerritoryAreaSqMeters(options);
      return Math.max(0, Math.min(1, area / Math.max(1e-6, targetAreaSqMeters)));
    }

    /**
     * Checks whether two cells are connected via 4-neighbor traversal
     * within `allowedStates` (used to verify anchored closed boundary loops).
     */
    areCellsConnected(colA, rowA, colB, rowB, allowedStates) {
      if (!this.isInBounds(colA, rowA) || !this.isInBounds(colB, rowB)) return false;
      if (colA === colB && rowA === rowB) return true;
      const startState = this.tiles[rowA][colA].state;
      const endState = this.tiles[rowB][colB].state;
      if (!allowedStates.includes(startState) || !allowedStates.includes(endState)) {
        return false;
      }

      const visited = new Uint8Array(this.cols * this.rows);
      const queue = [rowA * this.cols + colA];
      visited[queue[0]] = 1;
      let head = 0;

      while (head < queue.length) {
        const idx = queue[head++];
        const cx = idx % this.cols;
        const cy = (idx - cx) / this.cols;
        const neighbors = [
          [cx + 1, cy],
          [cx - 1, cy],
          [cx, cy + 1],
          [cx, cy - 1],
        ];
        for (const [nx, ny] of neighbors) {
          if (!this.isInBounds(nx, ny)) continue;
          if (nx === colB && ny === rowB) return true;
          const nIdx = ny * this.cols + nx;
          if (visited[nIdx]) continue;
          if (allowedStates.includes(this.tiles[ny][nx].state)) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }
      return false;
    }

    /**
     * Computes outer perimeter segments in world coordinates for all cells
     * matching `targetState` (default: Player territory).
     */
    getBoundaryEdges(targetState = CELL_STATES.PLAYER_TERRITORY) {
      const edges = [];
      const cs = this.cellSize;
      for (let row = 0; row < this.rows; row++) {
        for (let col = 0; col < this.cols; col++) {
          if (this.tiles[row][col].state !== targetState) continue;
          const x = col * cs;
          const y = row * cs;

          if (this.getCellState(col, row - 1) !== targetState) {
            edges.push({ x1: x, y1: y, x2: x + cs, y2: y, dir: "top" });
          }
          if (this.getCellState(col + 1, row) !== targetState) {
            edges.push({ x1: x + cs, y1: y, x2: x + cs, y2: y + cs, dir: "right" });
          }
          if (this.getCellState(col, row + 1) !== targetState) {
            edges.push({ x1: x + cs, y1: y + cs, x2: x, y2: y + cs, dir: "bottom" });
          }
          if (this.getCellState(col - 1, row) !== targetState) {
            edges.push({ x1: x, y1: y + cs, x2: x, y2: y, dir: "left" });
          }
        }
      }
      return edges;
    }

    /* --- Accurate Grid Collision Detection --- */
    collidesPoint(wx, wy, blockedStates = [], includeOutOfBounds = true) {
      const { col, row } = this.worldToGrid(wx, wy);
      if (!this.isInBounds(col, row)) {
        return { hit: includeOutOfBounds, col, row, state: null, outOfBounds: true };
      }
      const state = this.tiles[row][col].state;
      return {
        hit: blockedStates.includes(state),
        col,
        row,
        state,
        outOfBounds: false,
      };
    }

    collidesAABB(x, y, width, height, blockedStates = [], includeOutOfBounds = true) {
      const eps = 1e-6;
      const minCol = Math.floor(x / this.cellSize);
      const maxCol = Math.floor((x + width - eps) / this.cellSize);
      const minRow = Math.floor(y / this.cellSize);
      const maxRow = Math.floor((y + height - eps) / this.cellSize);

      for (let row = minRow; row <= maxRow; row++) {
        for (let col = minCol; col <= maxCol; col++) {
          if (!this.isInBounds(col, row)) {
            if (includeOutOfBounds) {
              return { hit: true, col, row, state: null, outOfBounds: true };
            }
            continue;
          }
          const state = this.tiles[row][col].state;
          if (blockedStates.includes(state)) {
            return { hit: true, col, row, state, outOfBounds: false };
          }
        }
      }
      return { hit: false, col: -1, row: -1, state: null, outOfBounds: false };
    }

    collidesCircle(cx, cy, radius, blockedStates = [], includeOutOfBounds = true) {
      const cs = this.cellSize;
      const minCol = Math.floor((cx - radius) / cs);
      const maxCol = Math.floor((cx + radius) / cs);
      const minRow = Math.floor((cy - radius) / cs);
      const maxRow = Math.floor((cy + radius) / cs);
      const rSq = radius * radius;

      for (let row = minRow; row <= maxRow; row++) {
        for (let col = minCol; col <= maxCol; col++) {
          const rx = col * cs;
          const ry = row * cs;
          const closestX = Math.max(rx, Math.min(cx, rx + cs));
          const closestY = Math.max(ry, Math.min(cy, ry + cs));
          const dx = cx - closestX;
          const dy = cy - closestY;
          if (dx * dx + dy * dy >= rSq) continue;

          if (!this.isInBounds(col, row)) {
            if (includeOutOfBounds) {
              return { hit: true, col, row, state: null, outOfBounds: true };
            }
            continue;
          }
          const state = this.tiles[row][col].state;
          if (blockedStates.includes(state)) {
            return { hit: true, col, row, state, outOfBounds: false };
          }
        }
      }
      return { hit: false, col: -1, row: -1, state: null, outOfBounds: false };
    }

    /**
     * Exact Amanatides-Woo grid traversal for line segments in world space.
     */
    collidesSegment(x1, y1, x2, y2, blockedStates = [], includeOutOfBounds = true) {
      const cs = this.cellSize;
      let col = Math.floor(x1 / cs);
      let row = Math.floor(y1 / cs);
      const endCol = Math.floor(x2 / cs);
      const endRow = Math.floor(y2 / cs);

      const dx = x2 - x1;
      const dy = y2 - y1;
      const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
      const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;

      const tDeltaX = stepX !== 0 ? Math.abs(cs / dx) : Infinity;
      const tDeltaY = stepY !== 0 ? Math.abs(cs / dy) : Infinity;

      let tMaxX =
        stepX > 0
          ? ((col + 1) * cs - x1) / dx
          : stepX < 0
          ? (col * cs - x1) / dx
          : Infinity;
      let tMaxY =
        stepY > 0
          ? ((row + 1) * cs - y1) / dy
          : stepY < 0
          ? (row * cs - y1) / dy
          : Infinity;

      const maxSteps = this.cols + this.rows + 16;
      for (let i = 0; i <= maxSteps; i++) {
        if (!this.isInBounds(col, row)) {
          if (includeOutOfBounds) {
            return { hit: true, col, row, state: null, outOfBounds: true };
          }
        } else {
          const state = this.tiles[row][col].state;
          if (blockedStates.includes(state)) {
            return { hit: true, col, row, state, outOfBounds: false };
          }
        }

        if (col === endCol && row === endRow) break;

        if (tMaxX < tMaxY) {
          tMaxX += tDeltaX;
          col += stepX;
        } else {
          tMaxY += tDeltaY;
          row += stepY;
        }
      }
      return { hit: false, col: -1, row: -1, state: null, outOfBounds: false };
    }
  }

  /* =========================================================================
   * 5. Independent 10-Level Blueprints
   * ========================================================================= */
  const LEVEL_BLUEPRINTS = [
    {
      id: 1,
      code: "SEC-01",
      name: "Calm Basin",
      description:
        "Beginner tutorial basin with a compact 10×8 grid, plenty of dual-battery energy, and no dangerous eruptions.",
      objective: {
        targetAreaSqMeters: 45.0,
        maxEruptionsAllowed: 99,
        summary:
          "Tutorial: Move the planimeter rig, trace off cyan territory, and close a boundary loop to reach exact 45.0 m² (18 cells).",
      },
      gridConfig: {
        cols: 10,
        rows: 8,
        seed: 1041,
        patches: [
          { shape: "ellipse", type: "pool", cx: 2, cy: 6, rx: 1.4, ry: 1.0 },
        ],
      },
      batteryConfig: { initialA: 150, maxA: 150, normalStepCostA: 0, dashCostA: 2, regenRateA: 3.0, initialB: 150, maxB: 150, normalStepCostB: 0, dashCostB: 6, regenRateB: 5.0, lowThresholdPct: 20 },
      dashConfig: { stepDuration: 0.055, batteryCost: 6, cooldownSeconds: 0.45, burstSteps: 3, defaultBattery: "B" },
      geyserLocations: [
        { col: 2, row: 6, name: "Warm Spring Vent", pressure: 0.4, phase: 0.2 },
      ],
      eruptionConfig: {
        eruptionsDisabled: true,
        calmSeconds: 60.0,
        buildingSeconds: 0,
        warningSeconds: 0,
        eruptionSeconds: 0,
        recoverySeconds: 0,
        cycleSeconds: 60.0,
        basePressureKpa: 65,
        peakPressureKpa: 75,
        criticalThresholdKpa: 280,
        blockedRoutes: [],
      },
      hotSprings: [{ col: 2.0, row: 6.1, rx: 1.35, ry: 0.95, label: "Warm Spring" }],
      rocks: [
        { col: 1.2, row: 1.2, scale: 0.9, rot: 0.3 },
        { col: 8.6, row: 1.4, scale: 0.95, rot: 1.1 },
        { col: 8.7, row: 6.5, scale: 0.85, rot: 2.2 },
      ],
      vents: [
        { col: 7, row: 6, intensity: 0.5 },
      ],
      rigs: [
        { col: 1, row: 5, label: "RIG-A1", angle: 0, battery: "A" },
      ],
      warnings: [],
      boundaries: [
        {
          label: "Starter Survey",
          color: "#38bdf8",
          points: [
            { col: 1, row: 2 },
            { col: 4, row: 2 },
            { col: 4, row: 5 },
            { col: 1, row: 5 },
          ],
        },
      ],
    },
    {
      id: 2,
      code: "SEC-02",
      name: "Twin Vent Basin",
      description:
        "Two separate geyser nodes divided by a fractured basalt ridge with shifting steam passes. Capture separate territory targets around both vents while managing Battery A drive, Battery B dashes, and gentle eruption warnings.",
      objective: {
        targetAreaSqMeters: 95.0,
        maxEruptionsAllowed: 7,
        summary:
          "Capture exact 95.0 m² total AND complete both node targets: West Vent (45.0 m²) & East Vent (50.0 m²).",
      },
      nodeObjectives: [
        {
          id: "west-vent",
          name: "West Vent Node",
          geyserCol: 4,
          geyserRow: 5,
          zoneBounds: { colMin: 0, colMax: 7, rowMin: 0, rowMax: 10 },
          targetAreaSqMeters: 45.0,
          color: "#38bdf8",
        },
        {
          id: "east-vent",
          name: "East Vent Node",
          geyserCol: 11,
          geyserRow: 5,
          zoneBounds: { colMin: 8, colMax: 15, rowMin: 0, rowMax: 10 },
          targetAreaSqMeters: 50.0,
          color: "#34d399",
        },
      ],
      gridConfig: {
        cols: 16,
        rows: 11,
        seed: 2089,
        patches: [
          { shape: "ellipse", type: "pool", cx: 4, cy: 5, rx: 2.0, ry: 1.7 },
          { shape: "ellipse", type: "pool", cx: 11, cy: 5, rx: 2.0, ry: 1.7 },
          { shape: "rect", type: "basalt", x1: 7, y1: 1, x2: 8, y2: 9 },
          { shape: "ellipse", type: "thin", cx: 13, cy: 2, rx: 1.5, ry: 1.1 },
          { shape: "ellipse", type: "thin", cx: 3, cy: 9, rx: 1.5, ry: 1.0 },
        ],
      },
      batteryConfig: { initialA: 85, maxA: 100, normalStepCostA: 0.5, dashCostA: 3, regenRateA: 2.2, initialB: 75, maxB: 80, normalStepCostB: 0, dashCostB: 8, regenRateB: 3.0, lowThresholdPct: 25 },
      dashConfig: { stepDuration: 0.055, batteryCost: 8, cooldownSeconds: 0.55, burstSteps: 3, defaultBattery: "B" },
      geyserLocations: [
        { col: 4, row: 5, name: "West Vent", pressure: 0.95, phase: 0.4 },
        { col: 11, row: 5, name: "East Vent", pressure: 1.05, phase: 2.8 },
      ],
      eruptionConfig: {
        calmSeconds: 9.0,
        buildingSeconds: 5.0,
        warningSeconds: 4.5,
        eruptionSeconds: 2.2,
        recoverySeconds: 3.3,
        cycleSeconds: 24.0,
        basePressureKpa: 95,
        peakPressureKpa: 175,
        criticalThresholdKpa: 280,
        blockedRoutes: [
          { col: 7, row: 3 },
          { col: 7, row: 7 },
          { col: 8, row: 3 },
          { col: 8, row: 7 },
        ],
      },
      hotSprings: [
        { col: 4.1, row: 5.2, rx: 1.9, ry: 1.6, label: "West Spring" },
        { col: 11.4, row: 5.3, rx: 1.9, ry: 1.55, label: "East Spring" },
      ],
      rocks: [
        { col: 7.5, row: 1.4, scale: 1.1, rot: 0.2 },
        { col: 7.6, row: 4.2, scale: 0.95, rot: 1.7 },
        { col: 7.4, row: 7.8, scale: 1.0, rot: -0.9 },
        { col: 14.3, row: 9.2, scale: 0.9, rot: 2.2 },
      ],
      vents: [
        { col: 7, row: 2, intensity: 0.72 },
        { col: 8, row: 8, intensity: 0.68 },
        { col: 3, row: 8, intensity: 0.58 },
        { col: 13, row: 2, intensity: 0.66 },
      ],
      rigs: [
        { col: 1, row: 4, label: "RIG-A1", angle: 0.2, battery: "A" },
        { col: 7, row: 5, label: "RELAY-M", angle: 1.0, battery: "A" },
        { col: 9, row: 5, label: "RIG-B2", angle: -0.9, battery: "B" },
      ],
      warnings: [
        { col: 7, row: 3, severity: "amber", label: "PASS-N" },
        { col: 8, row: 7, severity: "amber", label: "PASS-S" },
      ],
      boundaries: [
        {
          label: "West Base",
          color: "#38bdf8",
          points: [
            { col: 1, row: 2 },
            { col: 3, row: 2 },
            { col: 3, row: 4 },
            { col: 1, row: 4 },
          ],
        },
      ],
    },
    {
      id: 3,
      code: "SEC-03",
      name: "Steam Crossing",
      description:
        "Dense steam fissure obstacles divide two crossing sectors alongside periodically blocked bridge routes. Trace carefully around steam zones and time crossings to predictable pressure cycles.",
      objective: {
        targetAreaSqMeters: 115.0,
        maxEruptionsAllowed: 7,
        summary:
          "Capture exact 115.0 m² across West Crossing (55.0 m²) and East Crossing (60.0 m²) while navigating steam obstacles.",
      },
      nodeObjectives: [
        {
          id: "west-crossing",
          name: "West Crossing Target",
          geyserCol: 5,
          geyserRow: 8,
          zoneBounds: { colMin: 0, colMax: 7, rowMin: 0, rowMax: 11 },
          targetAreaSqMeters: 55.0,
          color: "#38bdf8",
        },
        {
          id: "east-crossing",
          name: "East Crossing Target",
          geyserCol: 11,
          geyserRow: 3,
          zoneBounds: { colMin: 8, colMax: 15, rowMin: 0, rowMax: 11 },
          targetAreaSqMeters: 60.0,
          color: "#f59e0b",
        },
      ],
      gridConfig: {
        cols: 16,
        rows: 12,
        seed: 3117,
        patches: [
          { shape: "ellipse", type: "sulfur", cx: 8, cy: 5, rx: 4.5, ry: 3.0 },
          { shape: "ellipse", type: "thin", cx: 5, cy: 8, rx: 2.0, ry: 1.5 },
        ],
      },
      batteryConfig: { initialA: 110, maxA: 120, normalStepCostA: 0.4, dashCostA: 3, regenRateA: 2.0, initialB: 90, maxB: 100, normalStepCostB: 0, dashCostB: 9, regenRateB: 3.2, lowThresholdPct: 25 },
      dashConfig: { stepDuration: 0.052, batteryCost: 9, cooldownSeconds: 0.55, burstSteps: 3, defaultBattery: "B" },
      geyserLocations: [
        { col: 5, row: 8, name: "West Crossing Vent", pressure: 1.05, phase: 0.6 },
        { col: 11, row: 3, name: "East Crossing Vent", pressure: 1.1, phase: 2.9 },
      ],
      steamObstacles: [
        { col: 4, row: 4 },
        { col: 4, row: 5 },
        { col: 5, row: 5 },
        { col: 8, row: 2 },
        { col: 8, row: 3 },
        { col: 11, row: 5 },
        { col: 11, row: 6 },
        { col: 12, row: 6 },
      ],
      eruptionConfig: {
        calmSeconds: 8.0,
        buildingSeconds: 4.0,
        warningSeconds: 3.5,
        eruptionSeconds: 2.5,
        recoverySeconds: 2.0,
        cycleSeconds: 20.0,
        basePressureKpa: 120,
        peakPressureKpa: 220,
        criticalThresholdKpa: 290,
        blockedRoutes: [
          { col: 7, row: 5 },
          { col: 8, row: 5 },
          { col: 7, row: 8 },
          { col: 8, row: 8 },
        ],
      },
      hotSprings: [{ col: 12.2, row: 2.6, rx: 1.5, ry: 1.1, label: "Sulfur Pool" }],
      rocks: [
        { col: 1.8, row: 1.6, scale: 1.0, rot: 0.5 },
        { col: 14.2, row: 2.0, scale: 1.1, rot: 1.9 },
        { col: 2.4, row: 10.2, scale: 0.9, rot: -0.4 },
        { col: 10.2, row: 10.4, scale: 1.0, rot: 2.7 },
      ],
      vents: [
        { col: 3, row: 3, intensity: 0.72 },
        { col: 6, row: 6, intensity: 0.78 },
        { col: 10, row: 4, intensity: 0.75 },
        { col: 13, row: 7, intensity: 0.7 },
      ],
      rigs: [
        { col: 1, row: 4, label: "RIG-A1", angle: 0.1, battery: "A" },
        { col: 9, row: 5, label: "RELAY-E", angle: -0.5, battery: "B" },
        { col: 13, row: 9, label: "RIG-C2", angle: 1.4, battery: "B" },
      ],
      warnings: [
        { col: 7, row: 5, severity: "amber", label: "BRIDGE N" },
        { col: 8, row: 8, severity: "red", label: "BRIDGE S" },
      ],
      boundaries: [
        {
          label: "Crossing Start",
          color: "#38bdf8",
          points: [
            { col: 1, row: 2 },
            { col: 3, row: 2 },
            { col: 3, row: 4 },
            { col: 1, row: 4 },
          ],
        },
      ],
    },
    {
      id: 4,
      code: "SEC-04",
      name: "Battery Pressure",
      description:
        "Tight dual-battery reserves across an obsidian divide with L-shaped and stepped territory geometry. Plan routes carefully and deploy strategic high-speed dashes between recharge relays before gate eruptions seal the divide.",
      objective: {
        targetAreaSqMeters: 140.0,
        maxEruptionsAllowed: 7,
        summary:
          "Capture exact 140.0 m² across North Wing (70.0 m²) and South Wing (70.0 m²) using strategic dashes and dual-battery planning.",
      },
      nodeObjectives: [
        {
          id: "north-wing",
          name: "North Ridge Wing",
          geyserCol: 14,
          geyserRow: 2,
          zoneBounds: { colMin: 0, colMax: 17, rowMin: 0, rowMax: 5 },
          targetAreaSqMeters: 70.0,
          color: "#38bdf8",
        },
        {
          id: "south-wing",
          name: "South Basin Wing",
          geyserCol: 3,
          geyserRow: 9,
          zoneBounds: { colMin: 0, colMax: 17, rowMin: 6, rowMax: 11 },
          targetAreaSqMeters: 70.0,
          color: "#34d399",
        },
      ],
      gridConfig: {
        cols: 18,
        rows: 12,
        seed: 4219,
        patches: [
          { shape: "rect", type: "basalt", x1: 0, y1: 5, x2: 17, y2: 6 },
          { shape: "rect", type: "thin", x1: 8, y1: 4, x2: 10, y2: 7 },
          { shape: "ellipse", type: "pool", cx: 14, cy: 2, rx: 1.9, ry: 1.3 },
        ],
      },
      batteryConfig: { initialA: 65, maxA: 90, normalStepCostA: 0.9, dashCostA: 5, regenRateA: 1.6, initialB: 60, maxB: 80, normalStepCostB: 0, dashCostB: 12, regenRateB: 2.2, lowThresholdPct: 30 },
      dashConfig: { stepDuration: 0.044, batteryCost: 12, cooldownSeconds: 0.55, burstSteps: 4, defaultBattery: "B" },
      geyserLocations: [
        { col: 14, row: 2, name: "North Spire", pressure: 1.15, phase: 0.4 },
        { col: 3, row: 9, name: "South Throat", pressure: 1.2, phase: 2.5 },
        { col: 9, row: 10, name: "Deep Vault", pressure: 1.1, phase: 4.1 },
      ],
      steamObstacles: [
        { col: 8, row: 2 },
        { col: 9, row: 2 },
        { col: 12, row: 3 },
        { col: 12, row: 4 },
        { col: 7, row: 5 },
        { col: 11, row: 6 },
        { col: 5, row: 8 },
        { col: 6, row: 8 },
        { col: 6, row: 9 },
        { col: 10, row: 9 },
      ],
      eruptionConfig: {
        calmSeconds: 5.5,
        buildingSeconds: 3.5,
        warningSeconds: 3.0,
        eruptionSeconds: 3.0,
        recoverySeconds: 2.5,
        cycleSeconds: 17.5,
        basePressureKpa: 140,
        peakPressureKpa: 245,
        criticalThresholdKpa: 295,
        blockedRoutes: [
          { col: 3, row: 5 },
          { col: 3, row: 6 },
          { col: 14, row: 5 },
          { col: 14, row: 6 },
        ],
      },
      hotSprings: [
        { col: 14.2, row: 2.1, rx: 1.8, ry: 1.25, label: "Basalt Spring" },
        { col: 3.4, row: 9.2, rx: 1.5, ry: 1.15, label: "Lower Pool" },
      ],
      rocks: [
        { col: 1.6, row: 5.5, scale: 1.1, rot: 0.8 },
        { col: 5.4, row: 5.6, scale: 1.0, rot: 2.1 },
        { col: 12.6, row: 5.5, scale: 1.1, rot: -1.1 },
        { col: 16.2, row: 5.6, scale: 0.95, rot: 0.4 },
      ],
      vents: [
        { col: 2, row: 8, intensity: 0.72 },
        { col: 8, row: 5, intensity: 0.78 },
        { col: 10, row: 6, intensity: 0.76 },
        { col: 16, row: 8, intensity: 0.68 },
      ],
      rigs: [
        { col: 1, row: 3, label: "RIG-N1", angle: 0.4, battery: "A" },
        { col: 9, row: 4, label: "RELAY-N", angle: 1.1, battery: "A" },
        { col: 9, row: 7, label: "RELAY-S", angle: -0.6, battery: "B" },
        { col: 15, row: 9, label: "RIG-S2", angle: -1.2, battery: "B" },
      ],
      warnings: [
        { col: 3, row: 5, severity: "amber", label: "GATE W" },
        { col: 14, row: 6, severity: "red", label: "GATE E" },
      ],
      boundaries: [
        {
          label: "North L-Wing",
          color: "#38bdf8",
          points: [
            { col: 2, row: 1 },
            { col: 6, row: 1 },
            { col: 6, row: 3 },
            { col: 4, row: 3 },
            { col: 4, row: 4 },
            { col: 2, row: 4 },
          ],
        },
        {
          label: "South Step",
          color: "#34d399",
          points: [
            { col: 11, row: 8 },
            { col: 15, row: 8 },
            { col: 15, row: 10 },
            { col: 13, row: 10 },
            { col: 13, row: 9 },
            { col: 11, row: 9 },
          ],
        },
      ],
    },
    {
      id: 5,
      code: "SEC-05",
      name: "Eruption Warning",
      description:
        "Frequent pressure cycles trigger pulsing warning timers across the Emerald Lagoon rim. Time your boundary closures carefully before radial causeways temporarily seal during active eruptions.",
      objective: {
        targetAreaSqMeters: 160.0,
        maxEruptionsAllowed: 9,
        summary:
          "Capture exact 160.0 m² across 3 rim sections (West 50.0 m², Caldera 55.0 m², East 55.0 m²) between frequent eruptions.",
      },
      nodeObjectives: [
        {
          id: "west-rim",
          name: "West Rim Sector",
          geyserCol: 3,
          geyserRow: 6,
          zoneBounds: { colMin: 0, colMax: 5, rowMin: 0, rowMax: 12 },
          targetAreaSqMeters: 50.0,
          color: "#38bdf8",
        },
        {
          id: "caldera-rim",
          name: "Central Caldera Rim",
          geyserCol: 9,
          geyserRow: 6,
          zoneBounds: { colMin: 6, colMax: 11, rowMin: 0, rowMax: 12 },
          targetAreaSqMeters: 55.0,
          color: "#f59e0b",
        },
        {
          id: "east-rim",
          name: "East Rim Sector",
          geyserCol: 14,
          geyserRow: 6,
          zoneBounds: { colMin: 12, colMax: 17, rowMin: 0, rowMax: 12 },
          targetAreaSqMeters: 55.0,
          color: "#34d399",
        },
      ],
      gridConfig: {
        cols: 18,
        rows: 13,
        seed: 5303,
        patches: [
          { shape: "ellipse", type: "thin", cx: 9, cy: 6, rx: 5.5, ry: 4.0 },
          { shape: "ellipse", type: "pool", cx: 9, cy: 6, rx: 4.0, ry: 2.8 },
        ],
      },
      batteryConfig: { initialA: 95, maxA: 110, normalStepCostA: 0.45, dashCostA: 3, regenRateA: 2.0, initialB: 85, maxB: 95, normalStepCostB: 0, dashCostB: 9, regenRateB: 3.0, lowThresholdPct: 25 },
      dashConfig: { stepDuration: 0.048, batteryCost: 9, cooldownSeconds: 0.55, burstSteps: 3, defaultBattery: "B" },
      geyserLocations: [
        { col: 3, row: 6, name: "Rim Vent W", pressure: 1.0, phase: 0.2 },
        { col: 9, row: 6, name: "Emerald Heart", pressure: 1.45, phase: 0.0 },
        { col: 14, row: 6, name: "Rim Vent E", pressure: 1.05, phase: 0.4 },
      ],
      steamObstacles: [
        { col: 5, row: 2 },
        { col: 12, row: 10 },
      ],
      eruptionConfig: {
        calmSeconds: 3.5,
        buildingSeconds: 2.5,
        warningSeconds: 2.8,
        eruptionSeconds: 2.6,
        recoverySeconds: 1.8,
        cycleSeconds: 13.2,
        basePressureKpa: 155,
        peakPressureKpa: 262,
        criticalThresholdKpa: 300,
        blockedRoutes: [
          { col: 6, row: 6 },
          { col: 7, row: 6 },
          { col: 10, row: 6 },
          { col: 11, row: 6 },
          { col: 9, row: 3 },
          { col: 9, row: 9 },
        ],
      },
      hotSprings: [{ col: 9.0, row: 6.2, rx: 3.9, ry: 2.7, label: "Emerald Lagoon" }],
      rocks: [
        { col: 1.6, row: 6.2, scale: 1.1, rot: 0.4 },
        { col: 16.4, row: 6.1, scale: 1.1, rot: 2.0 },
        { col: 4.5, row: 1.4, scale: 0.9, rot: 1.3 },
        { col: 13.5, row: 11.3, scale: 0.95, rot: -0.8 },
      ],
      vents: [
        { col: 5, row: 6, intensity: 0.72 },
        { col: 13, row: 6, intensity: 0.72 },
        { col: 9, row: 2, intensity: 0.75 },
        { col: 9, row: 10, intensity: 0.75 },
      ],
      rigs: [
        { col: 1, row: 4, label: "RIG-W1", angle: 0.4, battery: "A" },
        { col: 9, row: 2, label: "RELAY-N", angle: 1.5, battery: "A" },
        { col: 9, row: 10, label: "RELAY-S", angle: -1.5, battery: "B" },
        { col: 16, row: 6, label: "RIG-E2", angle: 3.1, battery: "B" },
      ],
      warnings: [
        { col: 6, row: 4, severity: "amber", label: "RIM CRUST" },
        { col: 12, row: 4, severity: "amber", label: "RIM CRUST" },
        { col: 9, row: 5, severity: "red", label: "CORE BOIL" },
      ],
      boundaries: [
        {
          label: "West Rim Anchor",
          color: "#38bdf8",
          points: [
            { col: 1, row: 2 },
            { col: 3, row: 2 },
            { col: 3, row: 4 },
            { col: 1, row: 4 },
          ],
        },
      ],
    },
    {
      id: 6,
      code: "SEC-06",
      name: "Split Territory",
      description:
        "A cross-fault obsidian basin split into four distinct quadrants, each anchored by an active geyser node. Plan battery reserves and transit routes carefully around staggered steam locks to capture every exact quadrant area.",
      objective: {
        targetAreaSqMeters: 195.0,
        maxEruptionsAllowed: 9,
        summary:
          "Capture exact 195.0 m² across 4 split quadrants: NW (45.0 m²), NE (50.0 m²), SW (45.0 m²), SE (55.0 m²).",
      },
      nodeObjectives: [
        {
          id: "nw-sector",
          name: "NW Prism Sector",
          geyserCol: 4,
          geyserRow: 3,
          zoneBounds: { colMin: 0, colMax: 9, rowMin: 0, rowMax: 6 },
          targetAreaSqMeters: 45.0,
          color: "#38bdf8",
        },
        {
          id: "ne-sector",
          name: "NE Basalt Sector",
          geyserCol: 15,
          geyserRow: 3,
          zoneBounds: { colMin: 10, colMax: 19, rowMin: 0, rowMax: 6 },
          targetAreaSqMeters: 50.0,
          color: "#a78bfa",
        },
        {
          id: "sw-sector",
          name: "SW Fracture Sector",
          geyserCol: 4,
          geyserRow: 10,
          zoneBounds: { colMin: 0, colMax: 9, rowMin: 7, rowMax: 13 },
          targetAreaSqMeters: 45.0,
          color: "#f59e0b",
        },
        {
          id: "se-sector",
          name: "SE Sulfur Sector",
          geyserCol: 15,
          geyserRow: 10,
          zoneBounds: { colMin: 10, colMax: 19, rowMin: 7, rowMax: 13 },
          targetAreaSqMeters: 55.0,
          color: "#34d399",
        },
      ],
      gridConfig: {
        cols: 20,
        rows: 14,
        seed: 6421,
        patches: [
          { shape: "rect", type: "basalt", x1: 9, y1: 0, x2: 10, y2: 13 },
          { shape: "rect", type: "basalt", x1: 0, y1: 6, x2: 19, y2: 7 },
          { shape: "ellipse", type: "sulfur", cx: 15, cy: 10, rx: 3.4, ry: 2.2 },
          { shape: "ellipse", type: "thin", cx: 4, cy: 10, rx: 2.8, ry: 1.8 },
          { shape: "ellipse", type: "pool", cx: 15, cy: 3, rx: 2.2, ry: 1.5 },
        ],
      },
      batteryConfig: { initialA: 80, maxA: 100, normalStepCostA: 0.75, dashCostA: 4, regenRateA: 1.8, initialB: 70, maxB: 90, normalStepCostB: 0, dashCostB: 11, regenRateB: 2.5, lowThresholdPct: 28 },
      dashConfig: { stepDuration: 0.046, batteryCost: 11, cooldownSeconds: 0.6, burstSteps: 3, defaultBattery: "B" },
      geyserLocations: [
        { col: 4, row: 3, name: "Prism Node NW", pressure: 1.2, phase: 0.3 },
        { col: 15, row: 3, name: "Basalt Node NE", pressure: 1.25, phase: 1.8 },
        { col: 4, row: 10, name: "Fracture Node SW", pressure: 1.3, phase: 3.3 },
        { col: 15, row: 10, name: "Sulfur Node SE", pressure: 1.15, phase: 4.8 },
      ],
      steamObstacles: [
        { col: 9, row: 0 },
        { col: 10, row: 0 },
        { col: 9, row: 4 },
        { col: 10, row: 4 },
        { col: 9, row: 6 },
        { col: 10, row: 7 },
        { col: 9, row: 9 },
        { col: 10, row: 9 },
        { col: 9, row: 13 },
        { col: 10, row: 13 },
        { col: 1, row: 6 },
        { col: 6, row: 7 },
        { col: 13, row: 6 },
        { col: 18, row: 7 },
      ],
      eruptionConfig: {
        calmSeconds: 4.5,
        buildingSeconds: 3.0,
        warningSeconds: 2.6,
        eruptionSeconds: 3.2,
        recoverySeconds: 2.2,
        cycleSeconds: 15.5,
        basePressureKpa: 168,
        peakPressureKpa: 274,
        criticalThresholdKpa: 305,
        blockedRoutes: [
          { col: 9, row: 2 },
          { col: 10, row: 11 },
          { col: 3, row: 7 },
          { col: 16, row: 6 },
        ],
      },
      hotSprings: [
        { col: 15.2, row: 3.1, rx: 1.9, ry: 1.3, label: "Prism Pool" },
        { col: 4.2, row: 10.2, rx: 1.6, ry: 1.15, label: "Fracture Pool" },
      ],
      rocks: [
        { col: 9.5, row: 5.5, scale: 1.1, rot: 0.7 },
        { col: 9.5, row: 8.2, scale: 1.05, rot: 1.8 },
        { col: 2.2, row: 6.5, scale: 1.0, rot: -0.5 },
        { col: 17.5, row: 6.5, scale: 1.0, rot: 2.3 },
      ],
      vents: [
        { col: 7, row: 3, intensity: 0.72 },
        { col: 12, row: 3, intensity: 0.72 },
        { col: 7, row: 10, intensity: 0.76 },
        { col: 12, row: 10, intensity: 0.76 },
      ],
      rigs: [
        { col: 1, row: 5, label: "RIG-NW", angle: 0.5, battery: "A" },
        { col: 13, row: 3, label: "RELAY-NE", angle: 1.1, battery: "A" },
        { col: 6, row: 10, label: "RELAY-SW", angle: -0.3, battery: "B" },
        { col: 18, row: 10, label: "RIG-SE", angle: -1.4, battery: "B" },
      ],
      warnings: [
        { col: 9, row: 2, severity: "amber", label: "LOCK N" },
        { col: 10, row: 11, severity: "amber", label: "LOCK S" },
        { col: 3, row: 7, severity: "red", label: "LOCK W" },
        { col: 16, row: 6, severity: "red", label: "LOCK E" },
      ],
      boundaries: [
        {
          label: "NW Crest",
          color: "#38bdf8",
          points: [
            { col: 1, row: 1 },
            { col: 4, row: 1 },
            { col: 4, row: 2 },
            { col: 3, row: 2 },
            { col: 3, row: 4 },
            { col: 1, row: 4 },
          ],
        },
        {
          label: "SE Sulfur Step",
          color: "#34d399",
          points: [
            { col: 14, row: 11 },
            { col: 18, row: 11 },
            { col: 18, row: 13 },
            { col: 16, row: 13 },
            { col: 16, row: 12 },
            { col: 14, row: 12 },
          ],
        },
      ],
    },
    {
      id: 7,
      code: "SEC-07",
      name: "Rapid Dash Basin",
      description:
        "An elongated 22-column geothermal canyon with long expressway routes and high-pressure surges. Chain high-speed Battery B dash bursts between Safe Zone relays and reposition rapidly before eruption gates seal.",
      objective: {
        targetAreaSqMeters: 165.0,
        maxEruptionsAllowed: 10,
        summary:
          "Capture exact 165.0 m² across West Sprint (50.0 m²), Center Gorge (60.0 m²), and East Sprint (55.0 m²) using rapid dashes.",
      },
      nodeObjectives: [
        {
          id: "west-sprint",
          name: "West Sprint Sector",
          geyserCol: 3,
          geyserRow: 6,
          zoneBounds: { colMin: 0, colMax: 6, rowMin: 0, rowMax: 12 },
          targetAreaSqMeters: 50.0,
          color: "#38bdf8",
        },
        {
          id: "center-gorge",
          name: "Center Relay Gorge",
          geyserCol: 10,
          geyserRow: 6,
          zoneBounds: { colMin: 7, colMax: 14, rowMin: 0, rowMax: 12 },
          targetAreaSqMeters: 60.0,
          color: "#f59e0b",
        },
        {
          id: "east-sprint",
          name: "East Sprint Sector",
          geyserCol: 18,
          geyserRow: 6,
          zoneBounds: { colMin: 15, colMax: 21, rowMin: 0, rowMax: 12 },
          targetAreaSqMeters: 55.0,
          color: "#34d399",
        },
      ],
      gridConfig: {
        cols: 22,
        rows: 13,
        seed: 7547,
        patches: [
          { shape: "rect", type: "basalt", x1: 6, y1: 4, x2: 15, y2: 8 },
          { shape: "ellipse", type: "pool", cx: 10, cy: 6, rx: 2.8, ry: 1.8 },
          { shape: "ellipse", type: "sulfur", cx: 18, cy: 6, rx: 2.5, ry: 2.2 },
        ],
      },
      batteryConfig: { initialA: 90, maxA: 110, normalStepCostA: 0.55, dashCostA: 5, regenRateA: 1.8, initialB: 90, maxB: 100, normalStepCostB: 0, dashCostB: 14, regenRateB: 2.6, lowThresholdPct: 25 },
      dashConfig: { stepDuration: 0.036, batteryCost: 14, cooldownSeconds: 0.45, burstSteps: 5, defaultBattery: "B" },
      geyserLocations: [
        { col: 3, row: 6, name: "West Jet", pressure: 1.15, phase: 0.2 },
        { col: 10, row: 6, name: "Canyon Surge", pressure: 1.3, phase: 2.0 },
        { col: 18, row: 6, name: "East Jet", pressure: 1.2, phase: 3.9 },
      ],
      steamObstacles: [
        { col: 6, row: 5 },
        { col: 6, row: 7 },
        { col: 9, row: 6 },
        { col: 11, row: 6 },
        { col: 15, row: 5 },
        { col: 15, row: 7 },
      ],
      eruptionConfig: {
        calmSeconds: 3.8,
        buildingSeconds: 2.6,
        warningSeconds: 2.5,
        eruptionSeconds: 3.1,
        recoverySeconds: 2.0,
        cycleSeconds: 14.0,
        basePressureKpa: 175,
        peakPressureKpa: 280,
        criticalThresholdKpa: 312,
        blockedRoutes: [
          { col: 7, row: 2 },
          { col: 7, row: 10 },
          { col: 10, row: 4 },
          { col: 10, row: 8 },
          { col: 14, row: 2 },
          { col: 14, row: 10 },
        ],
      },
      hotSprings: [{ col: 10.0, row: 6.1, rx: 2.4, ry: 1.5, label: "Canyon Pool" }],
      rocks: [
        { col: 2.2, row: 1.5, scale: 1.1, rot: 0.4 },
        { col: 19.5, row: 1.6, scale: 1.1, rot: 1.9 },
        { col: 2.4, row: 11.4, scale: 1.05, rot: -1.0 },
        { col: 19.4, row: 11.3, scale: 1.15, rot: 2.8 },
      ],
      vents: [
        { col: 5, row: 3, intensity: 0.72 },
        { col: 16, row: 3, intensity: 0.72 },
        { col: 5, row: 9, intensity: 0.72 },
        { col: 16, row: 9, intensity: 0.72 },
      ],
      rigs: [
        { col: 1, row: 6, label: "RIG-W", angle: 0.0, battery: "B" },
        { col: 10, row: 2, label: "RELAY-N", angle: 1.57, battery: "A" },
        { col: 10, row: 10, label: "RELAY-S", angle: -1.57, battery: "B" },
        { col: 20, row: 6, label: "RIG-E", angle: 3.14, battery: "B" },
      ],
      warnings: [
        { col: 7, row: 2, severity: "amber", label: "EXPRESS N" },
        { col: 14, row: 10, severity: "amber", label: "EXPRESS S" },
        { col: 10, row: 4, severity: "red", label: "SURGE" },
      ],
      boundaries: [
        {
          label: "West Runway",
          color: "#38bdf8",
          points: [
            { col: 1, row: 2 },
            { col: 3, row: 2 },
            { col: 3, row: 4 },
            { col: 1, row: 4 },
          ],
        },
      ],
    },
    {
      id: 8,
      code: "SEC-08",
      name: "Volcanic Grid",
      description:
        "A fractured four-chamber volcanic matrix packed with staggered steam chimneys, thin-crust hazard zones, and eight periodically blocked conduits. Capture exact area in every chamber under tight dual-battery limits.",
      objective: {
        targetAreaSqMeters: 240.0,
        maxEruptionsAllowed: 11,
        summary:
          "Capture exact 240.0 m² across NW (55.0 m²), NE (60.0 m²), SW (60.0 m²), and SE (65.0 m²) volcanic chambers.",
      },
      nodeObjectives: [
        {
          id: "nw-chamber",
          name: "NW Caldera Cell",
          geyserCol: 4,
          geyserRow: 3,
          zoneBounds: { colMin: 0, colMax: 10, rowMin: 0, rowMax: 6 },
          targetAreaSqMeters: 55.0,
          color: "#38bdf8",
        },
        {
          id: "ne-chamber",
          name: "NE Caldera Cell",
          geyserCol: 17,
          geyserRow: 3,
          zoneBounds: { colMin: 11, colMax: 21, rowMin: 0, rowMax: 6 },
          targetAreaSqMeters: 60.0,
          color: "#a78bfa",
        },
        {
          id: "sw-chamber",
          name: "SW Basalt Cell",
          geyserCol: 4,
          geyserRow: 10,
          zoneBounds: { colMin: 0, colMax: 10, rowMin: 7, rowMax: 13 },
          targetAreaSqMeters: 60.0,
          color: "#f59e0b",
        },
        {
          id: "se-chamber",
          name: "SE Volcanic Cell",
          geyserCol: 17,
          geyserRow: 10,
          zoneBounds: { colMin: 11, colMax: 21, rowMin: 7, rowMax: 13 },
          targetAreaSqMeters: 65.0,
          color: "#34d399",
        },
      ],
      gridConfig: {
        cols: 22,
        rows: 14,
        seed: 8623,
        patches: [
          { shape: "rect", type: "basalt", x1: 10, y1: 0, x2: 11, y2: 13 },
          { shape: "rect", type: "basalt", x1: 0, y1: 6, x2: 21, y2: 7 },
          { shape: "ellipse", type: "thin", cx: 7, cy: 4, rx: 2.2, ry: 1.5 },
          { shape: "ellipse", type: "thin", cx: 14, cy: 9, rx: 2.2, ry: 1.5 },
          { shape: "ellipse", type: "pool", cx: 17, cy: 3, rx: 2.0, ry: 1.4 },
          { shape: "ellipse", type: "pool", cx: 4, cy: 10, rx: 2.0, ry: 1.4 },
        ],
      },
      batteryConfig: { initialA: 70, maxA: 95, normalStepCostA: 0.85, dashCostA: 6, regenRateA: 1.35, initialB: 65, maxB: 85, normalStepCostB: 0, dashCostB: 14, regenRateB: 1.9, lowThresholdPct: 30 },
      dashConfig: { stepDuration: 0.045, batteryCost: 14, cooldownSeconds: 0.7, burstSteps: 3, defaultBattery: "B" },
      geyserLocations: [
        { col: 4, row: 3, name: "NW Bore", pressure: 1.25, phase: 0.6 },
        { col: 17, row: 3, name: "NE Bore", pressure: 1.15, phase: 1.7 },
        { col: 4, row: 10, name: "SW Bore", pressure: 1.15, phase: 3.0 },
        { col: 17, row: 10, name: "SE Bore", pressure: 1.3, phase: 4.5 },
      ],
      steamObstacles: [
        { col: 7, row: 1 },
        { col: 7, row: 2 },
        { col: 7, row: 5 },
        { col: 14, row: 1 },
        { col: 14, row: 2 },
        { col: 14, row: 5 },
        { col: 7, row: 8 },
        { col: 7, row: 11 },
        { col: 7, row: 12 },
        { col: 14, row: 8 },
        { col: 14, row: 11 },
        { col: 14, row: 12 },
        { col: 10, row: 7 },
        { col: 11, row: 6 },
      ],
      eruptionConfig: {
        calmSeconds: 3.4,
        buildingSeconds: 2.5,
        warningSeconds: 2.4,
        eruptionSeconds: 3.4,
        recoverySeconds: 1.9,
        cycleSeconds: 13.6,
        basePressureKpa: 192,
        peakPressureKpa: 292,
        criticalThresholdKpa: 318,
        blockedRoutes: [
          { col: 7, row: 3 },
          { col: 7, row: 10 },
          { col: 10, row: 5 },
          { col: 11, row: 8 },
          { col: 14, row: 3 },
          { col: 14, row: 10 },
          { col: 5, row: 7 },
          { col: 16, row: 6 },
        ],
      },
      hotSprings: [
        { col: 17.2, row: 3.1, rx: 1.9, ry: 1.35, label: "NE Crater Pool" },
        { col: 4.2, row: 10.1, rx: 1.9, ry: 1.35, label: "SW Crater Pool" },
      ],
      rocks: [
        { col: 1.5, row: 6.5, scale: 1.1, rot: 0.2 },
        { col: 20.5, row: 6.5, scale: 1.1, rot: 2.1 },
        { col: 10.5, row: 1.4, scale: 0.95, rot: 1.1 },
        { col: 10.5, row: 12.6, scale: 0.95, rot: -0.7 },
      ],
      vents: [
        { col: 9, row: 3, intensity: 0.78 },
        { col: 12, row: 3, intensity: 0.78 },
        { col: 9, row: 10, intensity: 0.78 },
        { col: 12, row: 10, intensity: 0.78 },
        { col: 3, row: 6, intensity: 0.7 },
        { col: 18, row: 7, intensity: 0.7 },
      ],
      rigs: [
        { col: 1, row: 5, label: "RIG-NW", angle: 0.5, battery: "A" },
        { col: 11, row: 2, label: "RELAY-NE", angle: 0.0, battery: "A" },
        { col: 10, row: 11, label: "RELAY-SW", angle: 3.14, battery: "B" },
        { col: 20, row: 8, label: "RIG-SE", angle: -2.5, battery: "B" },
      ],
      warnings: [
        { col: 7, row: 3, severity: "red", label: "CONDUIT W" },
        { col: 14, row: 10, severity: "red", label: "CONDUIT E" },
        { col: 10, row: 5, severity: "amber", label: "MAGMA" },
        { col: 11, row: 8, severity: "amber", label: "MAGMA" },
      ],
      boundaries: [
        {
          label: "NW Cell Base",
          color: "#38bdf8",
          points: [
            { col: 1, row: 1 },
            { col: 4, row: 1 },
            { col: 4, row: 3 },
            { col: 1, row: 3 },
          ],
        },
        {
          label: "SE Volcanic Base",
          color: "#34d399",
          points: [
            { col: 16, row: 11 },
            { col: 19, row: 11 },
            { col: 19, row: 13 },
            { col: 17, row: 13 },
            { col: 17, row: 12 },
            { col: 16, row: 12 },
          ],
        },
      ],
    },
    {
      id: 9,
      code: "SEC-09",
      name: "Pressure Network",
      description:
        "Five interconnected geyser nodes fire on staggered, overlapping eruption pressure cycles with dynamic cross-network route blockages. Plan battery reserves and dash quickly between sections to hit exact manifold area targets.",
      objective: {
        targetAreaSqMeters: 205.0,
        maxEruptionsAllowed: 12,
        summary:
          "Capture exact 205.0 m² across West Manifold (70.0 m²), Central Nexus (65.0 m²), and East Manifold (70.0 m²) under overlapping eruption waves.",
      },
      nodeObjectives: [
        {
          id: "west-manifold",
          name: "West Manifold Sector",
          geyserCol: 4,
          geyserRow: 7,
          zoneBounds: { colMin: 0, colMax: 7, rowMin: 0, rowMax: 14 },
          targetAreaSqMeters: 70.0,
          color: "#38bdf8",
        },
        {
          id: "central-nexus",
          name: "Central Nexus Sector",
          geyserCol: 11,
          geyserRow: 7,
          zoneBounds: { colMin: 8, colMax: 13, rowMin: 0, rowMax: 14 },
          targetAreaSqMeters: 65.0,
          color: "#f59e0b",
        },
        {
          id: "east-manifold",
          name: "East Manifold Sector",
          geyserCol: 17,
          geyserRow: 7,
          zoneBounds: { colMin: 14, colMax: 21, rowMin: 0, rowMax: 14 },
          targetAreaSqMeters: 70.0,
          color: "#34d399",
        },
      ],
      gridConfig: {
        cols: 22,
        rows: 15,
        seed: 9719,
        patches: [
          { shape: "rect", type: "basalt", x1: 7, y1: 1, x2: 14, y2: 13 },
          { shape: "ellipse", type: "thin", cx: 5, cy: 7, rx: 3.0, ry: 2.5 },
          { shape: "ellipse", type: "thin", cx: 16, cy: 7, rx: 3.0, ry: 2.5 },
          { shape: "ellipse", type: "pool", cx: 11, cy: 3, rx: 2.0, ry: 1.4 },
          { shape: "ellipse", type: "pool", cx: 11, cy: 11, rx: 2.0, ry: 1.4 },
        ],
      },
      batteryConfig: { initialA: 75, maxA: 105, normalStepCostA: 0.8, dashCostA: 5, regenRateA: 1.4, initialB: 75, maxB: 95, normalStepCostB: 0, dashCostB: 13, regenRateB: 2.1, lowThresholdPct: 30 },
      dashConfig: { stepDuration: 0.04, batteryCost: 13, cooldownSeconds: 0.55, burstSteps: 4, defaultBattery: "B" },
      geyserLocations: [
        { col: 4, row: 7, name: "West Manifold", pressure: 1.35, phase: 0.0 },
        { col: 11, row: 3, name: "Crown Node", pressure: 1.25, phase: 1.6 },
        { col: 11, row: 11, name: "Sump Node", pressure: 1.25, phase: 3.1 },
        { col: 11, row: 7, name: "Nexus Core", pressure: 1.5, phase: 4.5 },
        { col: 17, row: 7, name: "East Manifold", pressure: 1.4, phase: 5.8 },
      ],
      steamObstacles: [
        { col: 7, row: 3 },
        { col: 7, row: 11 },
        { col: 15, row: 3 },
        { col: 15, row: 11 },
        { col: 9, row: 5 },
        { col: 9, row: 9 },
        { col: 13, row: 5 },
        { col: 13, row: 9 },
      ],
      eruptionConfig: {
        overlappingGeyserCycles: true,
        calmSeconds: 3.2,
        buildingSeconds: 2.5,
        warningSeconds: 2.3,
        eruptionSeconds: 3.5,
        recoverySeconds: 1.9,
        cycleSeconds: 13.4,
        basePressureKpa: 205,
        peakPressureKpa: 306,
        criticalThresholdKpa: 325,
        blockedRoutes: [
          { col: 7, row: 5 },
          { col: 7, row: 9 },
          { col: 8, row: 7 },
          { col: 9, row: 7 },
          { col: 13, row: 7 },
          { col: 14, row: 7 },
          { col: 15, row: 5 },
          { col: 15, row: 9 },
        ],
      },
      hotSprings: [
        { col: 11.0, row: 3.1, rx: 1.9, ry: 1.25, label: "Crown Pool" },
        { col: 11.0, row: 11.1, rx: 1.9, ry: 1.25, label: "Sump Pool" },
      ],
      rocks: [
        { col: 2.2, row: 12.6, scale: 1.15, rot: 0.8 },
        { col: 19.6, row: 2.2, scale: 1.15, rot: 2.3 },
        { col: 6.2, row: 1.5, scale: 1.0, rot: -0.4 },
        { col: 15.8, row: 13.3, scale: 1.0, rot: 1.5 },
      ],
      vents: [
        { col: 3, row: 3, intensity: 0.78 },
        { col: 18, row: 3, intensity: 0.78 },
        { col: 3, row: 11, intensity: 0.78 },
        { col: 18, row: 11, intensity: 0.78 },
        { col: 11, row: 1, intensity: 0.72 },
        { col: 11, row: 13, intensity: 0.72 },
      ],
      rigs: [
        { col: 1, row: 7, label: "RIG-W", angle: 0.0, battery: "A" },
        { col: 7, row: 2, label: "RELAY-NW", angle: 1.2, battery: "A" },
        { col: 11, row: 5, label: "RELAY-C", angle: 1.57, battery: "B" },
        { col: 15, row: 12, label: "RELAY-SE", angle: -1.9, battery: "B" },
        { col: 20, row: 7, label: "RIG-E", angle: 3.14, battery: "B" },
      ],
      warnings: [
        { col: 8, row: 7, severity: "red", label: "MANIFOLD W" },
        { col: 14, row: 7, severity: "red", label: "MANIFOLD E" },
        { col: 11, row: 6, severity: "amber", label: "CORE SURGE" },
      ],
      boundaries: [
        {
          label: "West Network",
          color: "#38bdf8",
          points: [
            { col: 1, row: 2 },
            { col: 4, row: 2 },
            { col: 4, row: 4 },
            { col: 1, row: 4 },
          ],
        },
        {
          label: "East Network",
          color: "#34d399",
          points: [
            { col: 17, row: 10 },
            { col: 20, row: 10 },
            { col: 20, row: 12 },
            { col: 17, row: 12 },
          ],
        },
      ],
    },
    {
      id: 10,
      code: "SEC-10",
      name: "Geothermal Master",
      description:
        "The final championship basin combining all mechanics: 6 active geysers on overlapping cycles, cross-fault steam barriers, thin-crust hazard belts, 8 periodic gate blockades, dual-battery endurance, and 4 exact quadrant objectives.",
      objective: {
        targetAreaSqMeters: 265.0,
        maxEruptionsAllowed: 14,
        summary:
          "Mastery Challenge: Capture exact 265.0 m² across NW (65.0 m²), NE (65.0 m²), SW (65.0 m²), and SE (70.0 m²) sectors.",
      },
      nodeObjectives: [
        {
          id: "nw-citadel",
          name: "NW Aurora Citadel",
          geyserCol: 5,
          geyserRow: 4,
          zoneBounds: { colMin: 0, colMax: 11, rowMin: 0, rowMax: 7 },
          targetAreaSqMeters: 65.0,
          color: "#38bdf8",
        },
        {
          id: "ne-spire",
          name: "NE Zenith Spire",
          geyserCol: 19,
          geyserRow: 4,
          zoneBounds: { colMin: 12, colMax: 23, rowMin: 0, rowMax: 7 },
          targetAreaSqMeters: 65.0,
          color: "#a78bfa",
        },
        {
          id: "sw-forge",
          name: "SW Cinder Forge",
          geyserCol: 5,
          geyserRow: 12,
          zoneBounds: { colMin: 0, colMax: 11, rowMin: 8, rowMax: 15 },
          targetAreaSqMeters: 65.0,
          color: "#f59e0b",
        },
        {
          id: "se-core",
          name: "SE Convergence Core",
          geyserCol: 19,
          geyserRow: 12,
          zoneBounds: { colMin: 12, colMax: 23, rowMin: 8, rowMax: 15 },
          targetAreaSqMeters: 70.0,
          color: "#34d399",
        },
      ],
      gridConfig: {
        cols: 24,
        rows: 16,
        seed: 10993,
        patches: [
          { shape: "ellipse", type: "pool", cx: 12, cy: 8, rx: 3.0, ry: 2.0 },
          { shape: "ellipse", type: "sulfur", cx: 5, cy: 4, rx: 3.0, ry: 2.2 },
          { shape: "ellipse", type: "sulfur", cx: 19, cy: 11, rx: 3.0, ry: 2.2 },
          { shape: "ellipse", type: "thin", cx: 19, cy: 4, rx: 2.5, ry: 1.9 },
          { shape: "ellipse", type: "thin", cx: 5, cy: 12, rx: 2.5, ry: 1.9 },
          { shape: "rect", type: "basalt", x1: 11, y1: 0, x2: 12, y2: 15 },
          { shape: "rect", type: "basalt", x1: 0, y1: 7, x2: 23, y2: 8 },
        ],
      },
      batteryConfig: { initialA: 85, maxA: 115, normalStepCostA: 0.9, dashCostA: 6, regenRateA: 1.5, initialB: 85, maxB: 105, normalStepCostB: 0, dashCostB: 14, regenRateB: 2.2, lowThresholdPct: 30 },
      dashConfig: { stepDuration: 0.038, batteryCost: 14, cooldownSeconds: 0.55, burstSteps: 4, defaultBattery: "B" },
      geyserLocations: [
        { col: 5, row: 4, name: "Aurora Jet", pressure: 1.3, phase: 0.2 },
        { col: 19, row: 4, name: "Zenith Bore", pressure: 1.35, phase: 1.2 },
        { col: 12, row: 8, name: "Convergence Prime", pressure: 1.6, phase: 2.4 },
        { col: 5, row: 12, name: "Cinder Spout", pressure: 1.25, phase: 3.5 },
        { col: 19, row: 12, name: "Saffron Plume", pressure: 1.3, phase: 4.6 },
        { col: 12, row: 3, name: "Basalt Crown", pressure: 1.2, phase: 5.5 },
      ],
      steamObstacles: [
        { col: 11, row: 0 },
        { col: 12, row: 0 },
        { col: 11, row: 4 },
        { col: 12, row: 4 },
        { col: 11, row: 11 },
        { col: 12, row: 11 },
        { col: 11, row: 15 },
        { col: 12, row: 15 },
        { col: 1, row: 7 },
        { col: 4, row: 8 },
        { col: 8, row: 7 },
        { col: 9, row: 8 },
        { col: 14, row: 7 },
        { col: 15, row: 8 },
        { col: 19, row: 7 },
        { col: 22, row: 8 },
      ],
      eruptionConfig: {
        overlappingGeyserCycles: true,
        calmSeconds: 2.8,
        buildingSeconds: 2.5,
        warningSeconds: 2.2,
        eruptionSeconds: 3.9,
        recoverySeconds: 1.8,
        cycleSeconds: 13.2,
        basePressureKpa: 215,
        peakPressureKpa: 318,
        criticalThresholdKpa: 335,
        blockedRoutes: [
          { col: 10, row: 8 },
          { col: 11, row: 8 },
          { col: 13, row: 8 },
          { col: 14, row: 8 },
          { col: 11, row: 6 },
          { col: 12, row: 9 },
          { col: 6, row: 7 },
          { col: 17, row: 8 },
        ],
      },
      hotSprings: [
        { col: 12.0, row: 8.0, rx: 2.8, ry: 1.9, label: "Convergence Pool" },
        { col: 5.2, row: 4.1, rx: 1.6, ry: 1.2, label: "Aurora Spring" },
        { col: 19.0, row: 12.1, rx: 1.6, ry: 1.2, label: "Saffron Spring" },
      ],
      rocks: [
        { col: 1.5, row: 5.5, scale: 1.1, rot: 0.4 },
        { col: 22.5, row: 5.5, scale: 1.1, rot: 2.2 },
        { col: 1.6, row: 10.5, scale: 1.05, rot: -0.9 },
        { col: 22.4, row: 10.5, scale: 1.05, rot: 1.6 },
        { col: 10.2, row: 2.5, scale: 0.95, rot: 0.8 },
        { col: 13.8, row: 13.5, scale: 0.95, rot: 2.7 },
      ],
      vents: [
        { col: 3, row: 8, intensity: 0.78 },
        { col: 8, row: 5, intensity: 0.76 },
        { col: 8, row: 11, intensity: 0.76 },
        { col: 16, row: 5, intensity: 0.76 },
        { col: 16, row: 11, intensity: 0.76 },
        { col: 21, row: 7, intensity: 0.78 },
      ],
      rigs: [
        { col: 1, row: 6, label: "RIG-01", angle: 0.6, battery: "A" },
        { col: 11, row: 2, label: "RIG-02", angle: 1.57, battery: "A" },
        { col: 12, row: 6, label: "RIG-03", angle: 2.5, battery: "B" },
        { col: 2, row: 14, label: "RIG-04", angle: -0.6, battery: "B" },
        { col: 22, row: 10, label: "RIG-05", angle: -2.5, battery: "A" },
      ],
      warnings: [
        { col: 12, row: 7, severity: "red", label: "APEX VENT" },
        { col: 18, row: 4, severity: "red", label: "THIN CRUST" },
        { col: 6, row: 12, severity: "red", label: "THIN CRUST" },
        { col: 6, row: 7, severity: "amber", label: "GATE W" },
        { col: 17, row: 8, severity: "amber", label: "GATE E" },
      ],
      boundaries: [
        {
          label: "NW Aurora Base",
          color: "#38bdf8",
          points: [
            { col: 1, row: 1 },
            { col: 4, row: 1 },
            { col: 4, row: 2 },
            { col: 3, row: 2 },
            { col: 3, row: 4 },
            { col: 1, row: 4 },
          ],
        },
        {
          label: "SE Convergence Base",
          color: "#34d399",
          points: [
            { col: 17, row: 11 },
            { col: 21, row: 11 },
            { col: 21, row: 13 },
            { col: 19, row: 13 },
            { col: 19, row: 12 },
            { col: 17, row: 12 },
          ],
        },
      ],
    },
  ];

  class LevelRegistry {
    constructor(blueprints) {
      this.blueprints = blueprints;
    }

    getCount() {
      return this.blueprints.length;
    }

    getAll() {
      return this.blueprints;
    }

    getByIndex(index) {
      const clamped = Math.max(0, Math.min(this.blueprints.length - 1, index));
      return this.blueprints[clamped];
    }

    instantiateLevel(index) {
      const bp = this.getByIndex(index);
      const grid = new TerritoryGrid(bp.gridConfig);
      grid.initializeFromBlueprint(bp);

      const boundaries = bp.boundaries.map((b) => ({
        ...b,
        points: b.points.map((p) => ({ ...p })),
      }));

      // Calculate initial captured territory directly from grid cells
      const capturedArea = grid.calculateTerritoryAreaSqMeters();

      const nodeObjectives = (bp.nodeObjectives || []).map((n) => {
        const nodeCaptured = grid.calculateRegionTerritoryAreaSqMeters(n.zoneBounds);
        return {
          ...n,
          zoneBounds: { ...n.zoneBounds },
          capturedArea: nodeCaptured,
          remainingArea: Math.max(0, n.targetAreaSqMeters - nodeCaptured),
          completed: Math.abs(nodeCaptured - n.targetAreaSqMeters) < 1e-4,
        };
      });
      const completedNodesCount = nodeObjectives.filter((n) => n.completed).length;

      const rng = createSeededRng(bp.gridConfig.seed + 77);
      const steamClouds = Array.from({ length: 6 }, () => ({
        x: rng() * bp.gridConfig.cols * ENGINE_CONFIG.tileSize,
        y: rng() * bp.gridConfig.rows * ENGINE_CONFIG.tileSize,
        rx: 42 + rng() * 48,
        ry: 24 + rng() * 26,
        vx: 5 + rng() * 7,
        vy: -2 + (rng() - 0.5) * 3,
        opacity: 0.08 + rng() * 0.08,
        phase: rng() * Math.PI * 2,
      }));

      return {
        blueprint: bp,
        grid,
        hotSprings: bp.hotSprings.map((s) => ({ ...s })),
        rocks: bp.rocks.map((r) => ({ ...r })),
        geysers: bp.geyserLocations.map((g, idx) => ({
          ...g,
          id: idx,
          state: "calm", // calm | warning | erupting
          cycleTimer: (g.phase * 1.3) % bp.eruptionConfig.cycleSeconds,
          hasCountedCurrentEruption: false,
        })),
        vents: bp.vents.map((v) => ({ ...v })),
        rigs: bp.rigs.map((r) => ({ ...r })),
        warnings: bp.warnings.map((w) => ({ ...w })),
        boundaries,
        nodeObjectives,
        steamClouds,
        gameplay: {
          elapsedSeconds: 0,
          capturedArea,
          targetArea: bp.objective.targetAreaSqMeters,
          remainingArea: Math.max(0, bp.objective.targetAreaSqMeters - capturedArea),
          completedNodesCount,
          totalNodesCount: nodeObjectives.length,
          captureAttempts: 0,
          validCaptures: 0,
          accuracyScoreSum: 0,
          captureAccuracy: 100,
          batteryA: bp.batteryConfig.initialA,
          maxBatteryA: bp.batteryConfig.maxA,
          batteryB: bp.batteryConfig.initialB,
          maxBatteryB: bp.batteryConfig.maxB,
          selectedDashBattery: bp.dashConfig.defaultBattery || "B",
          eruptionPhase: ERUPTION_PHASES.CALM,
          phaseRemainingSeconds: bp.eruptionConfig.calmSeconds,
          warningCountdownSeconds:
            bp.eruptionConfig.calmSeconds +
            bp.eruptionConfig.buildingSeconds +
            bp.eruptionConfig.warningSeconds,
          eruptionPressure: bp.eruptionConfig.basePressureKpa,
          peakPressureObserved: bp.eruptionConfig.basePressureKpa,
          eruptionCount: 0,
          hazardExposureSeconds: 0,
          maxHazardExposureSeconds: 3.2,
          batteryOutageSeconds: 0,
          maxBatteryOutageSeconds: 2.2,
          outcomeReason: "",
        },
        eruptionState: {
          cycleTimer: 0,
          phase: ERUPTION_PHASES.CALM,
          eruptionTriggeredThisCycle: false,
        },
      };
    }
  }

  /* =========================================================================
   * 6. Geothermal Eruption Pressure & Steam Systems
   * ========================================================================= */
  const ERUPTION_PHASES = Object.freeze({
    CALM: "Calm",
    BUILDING: "Pressure building",
    WARNING: "Eruption warning",
    ERUPTING: "Active eruption",
    RECOVERY: "Recovery",
  });

  class EruptionSystem {
    update(dt, levelState, playerRig, onPhaseEnter) {
      if (!levelState) return;
      const bp = levelState.blueprint;
      const ec = bp.eruptionConfig;
      const gp = levelState.gameplay;
      const grid = levelState.grid;
      const es = levelState.eruptionState;

      // Tutorial / benign basins keep pressure steady in Calm without dangerous eruptions
      if (ec.eruptionsDisabled) {
        es.phase = ERUPTION_PHASES.CALM;
        gp.eruptionPhase = ERUPTION_PHASES.CALM;
        gp.phaseRemainingSeconds = 0;
        gp.warningCountdownSeconds = 0;
        const steadyPressure = ec.basePressureKpa + Math.sin(gp.elapsedSeconds * 1.1) * 3;
        gp.eruptionPressure += (steadyPressure - gp.eruptionPressure) * Math.min(1, dt * 3.5);
        gp.peakPressureObserved = Math.max(gp.peakPressureObserved, gp.eruptionPressure);
        for (const g of levelState.geysers) {
          g.state = "calm";
        }
        return;
      }

      es.cycleTimer += dt;
      if (es.cycleTimer >= ec.cycleSeconds) {
        es.cycleTimer -= ec.cycleSeconds;
        es.eruptionTriggeredThisCycle = false;
      }

      const t = es.cycleTimer;
      const calmEnd = ec.calmSeconds;
      const buildEnd = calmEnd + ec.buildingSeconds;
      const warnEnd = buildEnd + ec.warningSeconds;
      const eruptEnd = warnEnd + ec.eruptionSeconds;

      const prevPhase = es.phase;
      let nextPhase = ERUPTION_PHASES.RECOVERY;
      let phaseRemaining = Math.max(0, ec.cycleSeconds - t);
      let warningCountdown = 0;
      let targetPressure = ec.basePressureKpa;

      if (t < calmEnd) {
        nextPhase = ERUPTION_PHASES.CALM;
        phaseRemaining = calmEnd - t;
        warningCountdown = warnEnd - t;
        targetPressure = ec.basePressureKpa + Math.sin(gp.elapsedSeconds * 1.4) * 4;
      } else if (t < buildEnd) {
        nextPhase = ERUPTION_PHASES.BUILDING;
        phaseRemaining = buildEnd - t;
        warningCountdown = warnEnd - t;
        const progress = (t - calmEnd) / Math.max(0.1, ec.buildingSeconds);
        targetPressure =
          ec.basePressureKpa +
          (ec.peakPressureKpa - ec.basePressureKpa) * (0.48 * progress) +
          Math.sin(gp.elapsedSeconds * 2.1) * 5;
      } else if (t < warnEnd) {
        nextPhase = ERUPTION_PHASES.WARNING;
        phaseRemaining = warnEnd - t;
        warningCountdown = warnEnd - t;
        const progress = (t - buildEnd) / Math.max(0.1, ec.warningSeconds);
        targetPressure =
          ec.basePressureKpa +
          (ec.peakPressureKpa - ec.basePressureKpa) * (0.48 + 0.4 * progress) +
          Math.sin(gp.elapsedSeconds * 5.0) * 8;
      } else if (t < eruptEnd) {
        nextPhase = ERUPTION_PHASES.ERUPTING;
        phaseRemaining = eruptEnd - t;
        warningCountdown = 0;
        targetPressure =
          ec.peakPressureKpa + Math.sin(gp.elapsedSeconds * 7.5) * 6;
      } else {
        nextPhase = ERUPTION_PHASES.RECOVERY;
        phaseRemaining = Math.max(0, ec.cycleSeconds - t);
        warningCountdown = ec.cycleSeconds - t + warnEnd;
        const progress = (t - eruptEnd) / Math.max(0.1, ec.recoverySeconds);
        targetPressure =
          ec.peakPressureKpa -
          (ec.peakPressureKpa - ec.basePressureKpa) * (0.35 + 0.65 * progress);
      }

      es.phase = nextPhase;
      gp.eruptionPhase = nextPhase;
      gp.phaseRemainingSeconds = phaseRemaining;
      gp.warningCountdownSeconds = warningCountdown;

      const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      const diagDirs = [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ];

      if (ec.overlappingGeyserCycles) {
        // Overlapping independent geyser pressure cycles (Levels 9-10)
        const gWarnDur = Math.max(1.5, ec.warningSeconds);
        const gEruptDur = Math.max(1.8, ec.eruptionSeconds * 0.72);
        const gEruptStart = ec.cycleSeconds - gEruptDur;
        const gWarnStart = gEruptStart - gWarnDur;
        let gSurgeCount = 0;

        for (const g of levelState.geysers) {
          g.cycleTimer = (g.cycleTimer + dt) % ec.cycleSeconds;
          if (g.cycleTimer < dt) {
            g.hasCountedCurrentEruption = false;
          }
          if (g.cycleTimer >= gEruptStart) {
            g.state = "erupting";
            gSurgeCount++;
            if (!g.hasCountedCurrentEruption) {
              g.hasCountedCurrentEruption = true;
              const subHazardDur = gEruptDur + 1.2;
              for (const [dc, dr] of dirs) {
                const nc = g.col + dc;
                const nr = g.row + dr;
                if (playerRig && playerRig.col === nc && playerRig.row === nr) {
                  grid.setTemporarySteamHazard(nc, nr, subHazardDur);
                } else {
                  const adjState = grid.getCellState(nc, nr);
                  if (adjState && adjState !== CELL_STATES.GEYSER_ZONE && adjState !== CELL_STATES.SAFE_ZONE) {
                    grid.setTemporarySteamBlock(nc, nr, gEruptDur * 0.85);
                  }
                }
              }
              for (const [dc, dr] of diagDirs) {
                grid.setTemporarySteamHazard(g.col + dc, g.row + dr, subHazardDur);
              }
            }
          } else if (g.cycleTimer >= gWarnStart) {
            g.state = "warning";
            gSurgeCount += 0.35;
          } else {
            g.state = "calm";
          }
        }
        targetPressure = Math.min(
          ec.peakPressureKpa + 8,
          targetPressure + (gSurgeCount / Math.max(1, levelState.geysers.length)) * 22
        );
      } else {
        // Sync individual geyser visuals with current basin eruption phase
        for (const g of levelState.geysers) {
          if (nextPhase === ERUPTION_PHASES.ERUPTING) {
            g.state = "erupting";
          } else if (nextPhase === ERUPTION_PHASES.WARNING) {
            g.state = "warning";
          } else {
            g.state = "calm";
          }
        }
      }

      gp.eruptionPressure += (targetPressure - gp.eruptionPressure) * Math.min(1, dt * 4.5);
      gp.peakPressureObserved = Math.max(gp.peakPressureObserved, gp.eruptionPressure);

      // On entering Active Eruption: block selected routes & create temporary steam hazards
      if (nextPhase === ERUPTION_PHASES.ERUPTING && !es.eruptionTriggeredThisCycle) {
        es.eruptionTriggeredThisCycle = true;
        gp.eruptionCount++;

        const blockDuration = ec.eruptionSeconds + ec.recoverySeconds * 0.35;
        const hazardDuration = ec.eruptionSeconds + ec.recoverySeconds * 0.6;

        // 1. Block configured grid routes (without trapping a rig standing directly on a cell)
        for (const cell of ec.blockedRoutes || []) {
          if (playerRig && playerRig.col === cell.col && playerRig.row === cell.row) {
            grid.setTemporarySteamHazard(cell.col, cell.row, hazardDuration);
          } else {
            grid.setTemporarySteamBlock(cell.col, cell.row, blockDuration);
          }
        }

        // 2. Create temporary steam hazard zones & adjacent steam blocks around synchronized geysers
        if (!ec.overlappingGeyserCycles) {
          for (const g of levelState.geysers) {
            for (const [dc, dr] of dirs) {
              const nc = g.col + dc;
              const nr = g.row + dr;
              if (playerRig && playerRig.col === nc && playerRig.row === nr) {
                grid.setTemporarySteamHazard(nc, nr, hazardDuration);
                continue;
              }
              const adjState = grid.getCellState(nc, nr);
              if (adjState && adjState !== CELL_STATES.GEYSER_ZONE && adjState !== CELL_STATES.SAFE_ZONE) {
                grid.setTemporarySteamBlock(nc, nr, ec.eruptionSeconds);
              }
            }
            for (const [dc, dr] of diagDirs) {
              grid.setTemporarySteamHazard(g.col + dc, g.row + dr, hazardDuration);
            }
          }
        }
      }

      if (prevPhase !== nextPhase && onPhaseEnter) {
        onPhaseEnter(nextPhase, ec);
      }
    }
  }

  class SteamSystem {
    constructor() {
      this.particles = [];
      this.spawnTimer = 0;
    }

    clear() {
      this.particles.length = 0;
      this.spawnTimer = 0;
    }

    update(dt, levelState, elapsed) {
      if (!levelState) return;
      const ts = levelState.grid.cellSize;
      const worldW = levelState.grid.cols * ts;
      const worldH = levelState.grid.rows * ts;

      for (const cloud of levelState.steamClouds) {
        cloud.x += cloud.vx * dt;
        cloud.y += cloud.vy * dt;
        if (cloud.x - cloud.rx > worldW + 40) cloud.x = -cloud.rx - 40;
        if (cloud.y < -40) cloud.y = worldH + 30;
        if (cloud.y > worldH + 40) cloud.y = -30;
      }

      this.spawnTimer += dt;
      if (this.spawnTimer >= 0.075 && this.particles.length < ENGINE_CONFIG.maxParticles) {
        this.spawnTimer = 0;

        for (const spring of levelState.hotSprings) {
          if (Math.random() < 0.45) {
            const angle = Math.random() * Math.PI * 2;
            const r = Math.random() * 0.7;
            this.particles.push({
              x: (spring.col + Math.cos(angle) * spring.rx * r) * ts,
              y: (spring.row + Math.sin(angle) * spring.ry * r) * ts,
              vx: 5 + Math.random() * 8,
              vy: -9 - Math.random() * 10,
              radius: 6 + Math.random() * 8,
              life: 0,
              maxLife: 1.8 + Math.random() * 1.1,
              color: "207, 250, 254",
              alphaMax: 0.24,
            });
          }
        }

        for (const vent of levelState.vents) {
          if (Math.random() < 0.55 * vent.intensity) {
            this.particles.push({
              x: (vent.col + 0.5) * ts + (Math.random() - 0.5) * 10,
              y: (vent.row + 0.5) * ts + (Math.random() - 0.5) * 8,
              vx: 7 + Math.random() * 11,
              vy: -15 - Math.random() * 14,
              radius: 4 + Math.random() * 7,
              life: 0,
              maxLife: 1.5 + Math.random() * 1.1,
              color: "226, 232, 240",
              alphaMax: 0.42,
            });
          }
        }

        for (const geyser of levelState.geysers) {
          const isErupting = geyser.state === "erupting";
          const prob = isErupting ? 0.92 : Math.sin(elapsed * 1.5 + geyser.phase) > 0.2 ? 0.55 : 0.15;
          if (Math.random() < prob) {
            this.particles.push({
              x: (geyser.col + 0.5) * ts + (Math.random() - 0.5) * (isErupting ? 16 : 10),
              y: (geyser.row + 0.44) * ts,
              vx: (Math.random() - 0.35) * (isErupting ? 24 : 14),
              vy: (-26 - Math.random() * 22 * geyser.pressure) * (isErupting ? 1.55 : 1),
              radius: (isErupting ? 7 : 5) + Math.random() * 9,
              life: 0,
              maxLife: 1.2 + Math.random() * 0.9,
              color: isErupting ? "125, 211, 252" : "186, 230, 253",
              alphaMax: isErupting ? 0.68 : 0.45,
            });
          }
        }
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          this.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.radius += 5.5 * dt;
      }
    }

    spawnRigPuff(wx, wy, vx = 0, vy = -12, burst = false) {
      if (this.particles.length >= ENGINE_CONFIG.maxParticles) return;
      const count = burst ? 4 : 1;
      for (let i = 0; i < count; i++) {
        this.particles.push({
          x: wx + (Math.random() - 0.5) * 10,
          y: wy + (Math.random() - 0.5) * 10,
          vx: vx + (Math.random() - 0.5) * (burst ? 26 : 10),
          vy: vy + (Math.random() - 0.5) * (burst ? 18 : 8),
          radius: burst ? 4.5 + Math.random() * 4 : 3.2 + Math.random() * 3,
          life: 0,
          maxLife: burst ? 0.65 : 0.55,
          color: burst ? "253, 230, 138" : "241, 245, 249",
          alphaMax: burst ? 0.55 : 0.38,
        });
      }
    }
  }

  /* =========================================================================
   * 6B. Controllable Vent-Steam Planimeter Rig & Boundary Wheel
   * ========================================================================= */
  const CARDINAL_DIRS = Object.freeze({
    UP: { name: "UP", dc: 0, dr: -1, angle: -Math.PI / 2 },
    RIGHT: { name: "RIGHT", dc: 1, dr: 0, angle: 0 },
    DOWN: { name: "DOWN", dc: 0, dr: 1, angle: Math.PI / 2 },
    LEFT: { name: "LEFT", dc: -1, dr: 0, angle: Math.PI },
  });

  const RIG_BLOCKED_STATES = Object.freeze([
    CELL_STATES.GEYSER_ZONE,
    CELL_STATES.STEAM_BLOCKED,
  ]);

  const MOVEMENT_MODES = Object.freeze({
    NORMAL: "Normal",
    DASH: "Dash",
  });

  class PlanimeterRigController {
    constructor(audio, steam) {
      this.audio = audio;
      this.steam = steam;
      this.normalStepDuration = 0.16; // normal survey speed
      this.dashStepDuration = 0.058; // high-speed dash speed
      this.stepDuration = this.normalStepDuration;
      this.reset(0, 0);
    }

    reset(startCol = 0, startRow = 0) {
      this.col = startCol;
      this.row = startRow;
      this.fromCol = startCol;
      this.fromRow = startRow;
      this.toCol = startCol;
      this.toRow = startRow;
      this.isMoving = false;
      this.moveProgress = 0;
      this.dir = CARDINAL_DIRS.RIGHT;
      this.lastMoveDirName = null;
      this.wheelAngle = 0;
      this.heldDir = null;
      this.queuedDirs = []; // [{ dir, dash }]
      this.movementMode = MOVEMENT_MODES.NORMAL;
      this.shiftDashHeld = false;
      this.isCurrentStepDash = false;
      this.dashCooldownTimer = 0;
      this.dashCooldownMax = 0.5;
      this.activeDashCharges = 0;
      this.activePath = []; // [{ col, row, isTurn }]
      this.wheelTracks = []; // [{ x1, y1, x2, y2, age, maxAge }]
      this.dashAfterimages = []; // [{ x, y, angle, age, maxAge }]
      this.effects = []; // [{ type, col, row, age, maxAge, label }]
      this.capturedFlashes = []; // [{ col, row, age, maxAge }]
      this._steamEmitAccum = 0;
      this._afterimageAccum = 0;
      this._turnFlashTimer = 0;
      this._lastLowBatteryNotifyTime = -10;
    }

    setMovementMode(mode) {
      this.movementMode =
        mode === MOVEMENT_MODES.DASH ? MOVEMENT_MODES.DASH : MOVEMENT_MODES.NORMAL;
      return this.movementMode;
    }

    setShiftDash(held) {
      this.shiftDashHeld = Boolean(held);
    }

    isDashRequested() {
      return this.shiftDashHeld || this.movementMode === MOVEMENT_MODES.DASH;
    }

    getSelectedBatteryKey(levelState) {
      const sel = levelState?.gameplay?.selectedDashBattery || "B";
      return sel === "A" ? "batteryA" : "batteryB";
    }

    getDashCost(levelState) {
      if (!levelState) return 8;
      const sel = levelState.gameplay?.selectedDashBattery || "B";
      const bc = levelState.blueprint.batteryConfig;
      const dc = levelState.blueprint.dashConfig;
      if (sel === "A") {
        return bc?.dashCostA ?? dc?.batteryCost ?? 4;
      }
      return dc?.batteryCost ?? bc?.dashCostB ?? 8;
    }

    canAffordDash(levelState) {
      if (!levelState) return false;
      const gp = levelState.gameplay;
      const key = this.getSelectedBatteryKey(levelState);
      return gp[key] >= this.getDashCost(levelState);
    }

    isDashOnCooldown() {
      return this.dashCooldownTimer > 0;
    }

    triggerDashBurst(levelState, onLowBattery = null, onBatteryDrain = null) {
      if (!levelState) return false;
      const dc = levelState.blueprint.dashConfig;
      const steps = dc.burstSteps || 3;

      if (this.isDashOnCooldown()) {
        this.effects.push({
          type: "blocked",
          col: this.col,
          row: this.row,
          age: 0,
          maxAge: 0.45,
          label: `CD ${this.dashCooldownTimer.toFixed(1)}s`,
        });
        this.audio.playPing(260);
        return false;
      }

      if (!this.canAffordDash(levelState)) {
        this._emitLowDashFeedback(levelState, onLowBattery);
        return false;
      }

      const dashDir = this.heldDir || this.dir;
      const grid = levelState.grid;
      // Pre-validate first step is not blocked before spending battery or cooldown
      const firstCol = this.col + dashDir.dc;
      const firstRow = this.row + dashDir.dr;
      const firstCenter = grid.gridToWorldCenter(firstCol, firstRow);
      if (grid.collidesPoint(firstCenter.x, firstCenter.y, RIG_BLOCKED_STATES, true).hit) {
        this.effects.push({
          type: "blocked",
          col: this.col + dashDir.dc * 0.45,
          row: this.row + dashDir.dr * 0.45,
          age: 0,
          maxAge: 0.45,
          label: "BLOCKED",
        });
        this.audio.playPing(240);
        return false;
      }

      this._consumeDashEnergyAndStartCooldown(levelState, onBatteryDrain);
      this.activeDashCharges = steps;
      this.queuedDirs.length = 0;
      for (let i = 0; i < steps; i++) {
        this.queuedDirs.push({ dir: dashDir, dash: true });
      }
      return true;
    }

    _consumeDashEnergyAndStartCooldown(levelState, onBatteryDrain) {
      const gp = levelState.gameplay;
      const dc = levelState.blueprint.dashConfig;
      const which = gp.selectedDashBattery === "A" ? "A" : "B";
      const key = which === "A" ? "batteryA" : "batteryB";
      const cost = this.getDashCost(levelState);

      gp[key] = Math.max(0, gp[key] - cost);
      this.dashCooldownMax = dc.cooldownSeconds || 0.6;
      this.dashCooldownTimer = this.dashCooldownMax;

      this.effects.push({
        type: "drain",
        col: this.col,
        row: this.row,
        age: 0,
        maxAge: 0.75,
        label: `-${cost} BAT ${which}`,
      });

      if (onBatteryDrain) {
        onBatteryDrain(which, cost);
      }
    }

    _emitLowDashFeedback(levelState, onLowBattery) {
      const gp = levelState.gameplay;
      const which = gp.selectedDashBattery === "A" ? "A" : "B";
      const cost = this.getDashCost(levelState);
      this.effects.push({
        type: "blocked",
        col: this.col,
        row: this.row,
        age: 0,
        maxAge: 0.75,
        label: `LOW BAT ${which}`,
      });
      this.audio.playBatteryWarning();
      if (onLowBattery && gp.elapsedSeconds - this._lastLowBatteryNotifyTime >= 1.2) {
        this._lastLowBatteryNotifyTime = gp.elapsedSeconds;
        onLowBattery(
          `Insufficient Battery ${which} for Dash (need ${cost}). Normal movement remains active!`
        );
      }
    }

    invalidateActiveTrace(grid, reason = "INVALID TRACE") {
      if (this.activePath.length === 0) return;
      const last = this.activePath[this.activePath.length - 1];
      this.effects.push({
        type: "blocked",
        col: last.col,
        row: last.row,
        age: 0,
        maxAge: 0.75,
        label: reason,
      });
      if (grid) {
        const pos = grid.gridToWorldCenter(last.col, last.row);
        this.steam.spawnRigPuff(pos.x, pos.y, 0, -18, true);
      }
      this.activePath.length = 0;
      this.queuedDirs.length = 0;
      this.audio.playPing(210);
    }

    getWorldPosition(cellSize) {
      const t = this.isMoving ? this.moveProgress : 0;
      const curCol = this.fromCol + (this.toCol - this.fromCol) * t;
      const curRow = this.fromRow + (this.toRow - this.fromRow) * t;
      return {
        x: (curCol + 0.5) * cellSize,
        y: (curRow + 0.5) * cellSize,
      };
    }

    setHeldDirection(dirObj) {
      this.heldDir = dirObj || null;
      if (dirObj) {
        // Clear any old mouse-click path so keyboard takes immediate crisp control
        this.queuedDirs.length = 0;
      }
    }

    enqueueDirection(dirObj, dash = false) {
      if (!dirObj) return;
      if (this.queuedDirs.length < 64) {
        this.queuedDirs.push({ dir: dirObj, dash: Boolean(dash) });
      }
    }

    enqueueCardinalPathTo(targetCol, targetRow, grid = null) {
      this.queuedDirs.length = 0;
      const baseCol = this.isMoving ? this.toCol : this.col;
      const baseRow = this.isMoving ? this.toRow : this.row;
      const dcTotal = targetCol - baseCol;
      const drTotal = targetRow - baseRow;
      if (dcTotal === 0 && drTotal === 0) return;

      const wantDash = this.isDashRequested();

      // Shortest BFS path around GEYSER_ZONE & STEAM_BLOCKED obstacles when grid is provided
      if (grid && grid.isInBounds(targetCol, targetRow)) {
        const cols = grid.cols;
        const rows = grid.rows;
        const total = cols * rows;
        const visited = new Uint8Array(total);
        const parent = new Int32Array(total).fill(-1);
        const parentDir = new Array(total);
        const startIdx = baseRow * cols + baseCol;
        const targetIdx = targetRow * cols + targetCol;
        const queue = [startIdx];
        visited[startIdx] = 1;
        let head = 0;
        let found = false;
        const dirList = [CARDINAL_DIRS.UP, CARDINAL_DIRS.RIGHT, CARDINAL_DIRS.DOWN, CARDINAL_DIRS.LEFT];

        while (head < queue.length) {
          const cur = queue[head++];
          if (cur === targetIdx) {
            found = true;
            break;
          }
          const cc = cur % cols;
          const cr = (cur - cc) / cols;
          for (const d of dirList) {
            const nc = cc + d.dc;
            const nr = cr + d.dr;
            if (!grid.isInBounds(nc, nr)) continue;
            const nIdx = nr * cols + nc;
            if (visited[nIdx]) continue;
            const st = grid.getCellState(nc, nr);
            if (RIG_BLOCKED_STATES.includes(st)) continue;
            visited[nIdx] = 1;
            parent[nIdx] = cur;
            parentDir[nIdx] = d;
            queue.push(nIdx);
          }
        }

        if (found) {
          const dirs = [];
          let walk = targetIdx;
          while (walk !== startIdx && walk >= 0) {
            dirs.push(parentDir[walk]);
            walk = parent[walk];
          }
          dirs.reverse();
          for (const d of dirs) {
            this.enqueueDirection(d, wantDash);
          }
          return;
        }
      }

      const stepH = dcTotal > 0 ? CARDINAL_DIRS.RIGHT : CARDINAL_DIRS.LEFT;
      const stepV = drTotal > 0 ? CARDINAL_DIRS.DOWN : CARDINAL_DIRS.UP;
      if (Math.abs(dcTotal) >= Math.abs(drTotal)) {
        for (let i = 0; i < Math.abs(dcTotal); i++) this.enqueueDirection(stepH, wantDash);
        for (let i = 0; i < Math.abs(drTotal); i++) this.enqueueDirection(stepV, wantDash);
      } else {
        for (let i = 0; i < Math.abs(drTotal); i++) this.enqueueDirection(stepV, wantDash);
        for (let i = 0; i < Math.abs(dcTotal); i++) this.enqueueDirection(stepH, wantDash);
      }
    }

    update(dt, levelState, onTraceAttempt, onLowBattery, onBatteryDrain) {
      if (!levelState) return;
      const grid = levelState.grid;
      const gp = levelState.gameplay;
      const cs = grid.cellSize;

      // Decay cooldown, dash afterimages, visual feedback effects, and wheel tracks
      this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - dt);
      this._turnFlashTimer = Math.max(0, this._turnFlashTimer - dt);
      for (let i = this.dashAfterimages.length - 1; i >= 0; i--) {
        this.dashAfterimages[i].age += dt;
        if (this.dashAfterimages[i].age >= this.dashAfterimages[i].maxAge) {
          this.dashAfterimages.splice(i, 1);
        }
      }
      for (let i = this.effects.length - 1; i >= 0; i--) {
        this.effects[i].age += dt;
        if (this.effects[i].age >= this.effects[i].maxAge) {
          this.effects.splice(i, 1);
        }
      }
      for (let i = this.wheelTracks.length - 1; i >= 0; i--) {
        this.wheelTracks[i].age += dt;
        if (this.wheelTracks[i].age >= this.wheelTracks[i].maxAge) {
          this.wheelTracks.splice(i, 1);
        }
      }
      for (let i = this.capturedFlashes.length - 1; i >= 0; i--) {
        this.capturedFlashes[i].age += dt;
        if (this.capturedFlashes[i].age >= this.capturedFlashes[i].maxAge) {
          this.capturedFlashes.splice(i, 1);
        }
      }

      // Prevent compromised traces: if steam blocks any active trace cell, invalidate trace
      if (this.activePath.length > 0) {
        for (const node of this.activePath) {
          if (grid.getCellState(node.col, node.row) === CELL_STATES.STEAM_BLOCKED) {
            this.invalidateActiveTrace(grid, "STEAM RUPTURE");
            if (onTraceAttempt) {
              onTraceAttempt({
                valid: false,
                reasonCode: "STEAM RUPTURE",
                reason: "Steam burst ruptured your active boundary trace. Try again!",
                gainedArea: 0,
                capturedCount: 0,
                overshootSqMeters: 0,
              });
            }
            break;
          }
        }
      }

      if (this.isMoving) {
        const prevProgress = this.moveProgress;
        this.moveProgress = Math.min(1, this.moveProgress + dt / this.stepDuration);
        const deltaDist = (this.moveProgress - prevProgress) * cs;
        const wheelRadius = cs * 0.16;
        this.wheelAngle += deltaDist / Math.max(1, wheelRadius);

        this._steamEmitAccum += dt;
        if (this._steamEmitAccum >= 0.045) {
          this._steamEmitAccum = 0;
          const pos = this.getWorldPosition(cs);
          this.steam.spawnRigPuff(
            pos.x - Math.cos(this.dir.angle) * 12,
            pos.y - Math.sin(this.dir.angle) * 12,
            -Math.cos(this.dir.angle) * 14,
            -10 - Math.sin(this.dir.angle) * 8,
            false
          );
        }

        if (this.isCurrentStepDash) {
          this._afterimageAccum += dt;
          if (this._afterimageAccum >= 0.018) {
            this._afterimageAccum = 0;
            const pos = this.getWorldPosition(cs);
            this.dashAfterimages.push({
              x: pos.x,
              y: pos.y,
              angle: this.dir.angle,
              age: 0,
              maxAge: 0.24,
            });
          }
        }

        if (this.moveProgress >= 1) {
          this._completeStep(grid, gp, onTraceAttempt, levelState.nodeObjectives);
        }
      }

      // Start next step immediately if idle and an input is waiting
      if (!this.isMoving) {
        let nextItem = null;
        if (this.queuedDirs.length > 0) {
          nextItem = this.queuedDirs.shift();
        } else if (this.heldDir) {
          nextItem = { dir: this.heldDir, dash: this.isDashRequested() };
        }
        if (nextItem) {
          this._tryBeginStep(nextItem.dir, nextItem.dash, levelState, onLowBattery, onBatteryDrain);
        }
      }
    }

    _tryBeginStep(nextDir, wantsDash, levelState, onLowBattery, onBatteryDrain) {
      const grid = levelState.grid;
      const gp = levelState.gameplay;
      const bc = levelState.blueprint.batteryConfig;
      const dc = levelState.blueprint.dashConfig;

      const targetCol = this.col + nextDir.dc;
      const targetRow = this.row + nextDir.dr;
      const targetCenter = grid.gridToWorldCenter(targetCol, targetRow);

      // Exact grid collision check against out-of-bounds, Geyser zone, and Steam-blocked zone
      const collision = grid.collidesPoint(
        targetCenter.x,
        targetCenter.y,
        RIG_BLOCKED_STATES,
        true
      );

      if (collision.hit) {
        this.dir = nextDir;
        this.queuedDirs.length = 0;
        this.activeDashCharges = 0;
        this.effects.push({
          type: "blocked",
          col: this.col + nextDir.dc * 0.45,
          row: this.row + nextDir.dr * 0.45,
          age: 0,
          maxAge: 0.45,
          label: collision.outOfBounds ? "EDGE" : "BLOCKED",
        });
        this.audio.playPing(240);
        return false;
      }

      // Evaluate Dual-Battery consumption, cooldown, & Dash eligibility
      let performDash = false;
      if (wantsDash || this.isDashRequested()) {
        if (this.activeDashCharges > 0) {
          // Continuing an already-paid multi-cell dash burst
          performDash = true;
          this.activeDashCharges--;
        } else if (!this.isDashOnCooldown() && this.canAffordDash(levelState)) {
          // Starting a fresh dash step/burst: drain selected battery & trigger cooldown
          this._consumeDashEnergyAndStartCooldown(levelState, onBatteryDrain);
          this.activeDashCharges = Math.max(0, (dc.burstSteps || 3) - 1);
          performDash = true;
        } else if (!this.canAffordDash(levelState)) {
          if (this.movementMode === MOVEMENT_MODES.DASH) {
            this.movementMode = MOVEMENT_MODES.NORMAL;
          }
          this._emitLowDashFeedback(levelState, onLowBattery);
        }
        // If on cooldown while holding Shift, smoothly continue moving at normal speed
      }

      if (!performDash) {
        // Normal movement consumes minimal or zero battery and ALWAYS works even at 0 energy
        gp.batteryA = Math.max(0, gp.batteryA - (bc.normalStepCostA || 0));
        gp.batteryB = Math.max(0, gp.batteryB - (bc.normalStepCostB || 0));
      }

      this.isCurrentStepDash = performDash;
      this.stepDuration = performDash
        ? dc.stepDuration || this.dashStepDuration
        : this.normalStepDuration;
      if (performDash) {
        const curPos = grid.gridToWorldCenter(this.col, this.row);
        this.steam.spawnRigPuff(
          curPos.x,
          curPos.y,
          -nextDir.dc * 28,
          -nextDir.dr * 28,
          true
        );
      }

      // Detect crisp 90-degree or 180-degree wheel turn feedback
      const didTurn = Boolean(this.lastMoveDirName && this.lastMoveDirName !== nextDir.name);
      if (didTurn) {
        this._turnFlashTimer = 0.28;
        this.effects.push({
          type: "turn",
          col: this.col,
          row: this.row,
          age: 0,
          maxAge: 0.42,
          label: "TURN",
        });
        const pos = grid.gridToWorldCenter(this.col, this.row);
        this.steam.spawnRigPuff(pos.x, pos.y, 0, -14, true);
        if (this.activePath.length > 0) {
          this.activePath[this.activePath.length - 1].isTurn = true;
        }
      }
      if (performDash) {
        this.audio.playDash();
      } else {
        this.audio.playMoveStep(didTurn);
      }

      this.dir = nextDir;
      this.lastMoveDirName = nextDir.name;
      this.fromCol = this.col;
      this.fromRow = this.row;
      this.toCol = targetCol;
      this.toRow = targetRow;
      this.moveProgress = 0;
      this.isMoving = true;

      // Record wheel ground track segment
      const p1 = grid.gridToWorldCenter(this.fromCol, this.fromRow);
      const p2 = grid.gridToWorldCenter(this.toCol, this.toRow);
      this.wheelTracks.push({
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        age: 0,
        maxAge: 2.2,
      });

      return true;
    }

    _completeStep(grid, gp, onTraceAttempt, nodeObjectives = null) {
      const prevCol = this.col;
      const prevRow = this.row;
      this.col = this.toCol;
      this.row = this.toRow;
      this.fromCol = this.col;
      this.fromRow = this.row;
      this.isMoving = false;
      this.moveProgress = 0;

      const curState = grid.getCellState(this.col, this.row);
      const isSafeAnchor =
        curState === CELL_STATES.SAFE_ZONE ||
        curState === CELL_STATES.PLAYER_TERRITORY;

      // 1. Not tracing yet: check if we stepped off safe/claimed territory onto unclaimed ground
      if (this.activePath.length === 0) {
        if (!isSafeAnchor) {
          this.activePath.push({ col: prevCol, row: prevRow, isTurn: false });
          this.activePath.push({ col: this.col, row: this.row, isTurn: false });
          this.effects.push({
            type: "boundary",
            col: prevCol,
            row: prevRow,
            age: 0,
            maxAge: 0.55,
            label: "ANCHOR",
          });
          this.audio.playTracePoint(true);
        }
        return;
      }

      // 2. Smooth 1-step backtrack onto the immediately previous path node
      if (this.activePath.length >= 2) {
        const prevNode = this.activePath[this.activePath.length - 2];
        if (prevNode.col === this.col && prevNode.row === this.row) {
          this.activePath.pop();
          if (this.activePath.length <= 1) {
            this.activePath.length = 0;
          }
          return;
        }
      }

      const remainingAreaSqM = Math.max(
        0,
        gp.targetArea - grid.calculateTerritoryAreaSqMeters()
      );

      // 3. Reached a Safe zone or Player territory boundary point -> validate & claim!
      if (isSafeAnchor) {
        // Stop remaining queued dash steps on boundary closure so tracing stays exact
        this.queuedDirs.length = 0;
        this.activeDashCharges = 0;
        const candidatePath = [...this.activePath, { col: this.col, row: this.row, isTurn: false }];
        const evaluation = this.validateAndEvaluateBoundary(
          grid,
          candidatePath,
          "anchored",
          remainingAreaSqM,
          nodeObjectives
        );
        this.activePath.length = 0;
        this._finalizeTraceEvaluation(grid, evaluation, onTraceAttempt);
        return;
      }

      // 4. Check self-loop closure around an unclaimed territory unit (cycle >= 4 cells)
      const loopIdx = this.activePath.findIndex(
        (n) => n.col === this.col && n.row === this.row
      );
      if (loopIdx !== -1) {
        this.queuedDirs.length = 0;
        this.activeDashCharges = 0;
        const closedCycle = this.activePath.slice(loopIdx);
        closedCycle.push({ col: this.col, row: this.row, isTurn: false });
        const evaluation = this.validateAndEvaluateBoundary(
          grid,
          closedCycle,
          "self-loop",
          remainingAreaSqM,
          nodeObjectives
        );
        this.activePath.length = 0;
        this._finalizeTraceEvaluation(grid, evaluation, onTraceAttempt);
        return;
      }

      // 5. Continue extending the visible boundary path
      this.activePath.push({ col: this.col, row: this.row, isTurn: false });
      this.audio.playTracePoint(false);
    }

    _finalizeTraceEvaluation(grid, evaluation, onTraceAttempt) {
      if (!evaluation.valid) {
        this.effects.push({
          type: "blocked",
          col: this.col,
          row: this.row,
          age: 0,
          maxAge: 0.95,
          label: evaluation.reasonCode,
        });
        this.audio.playInvalidCapture();
        if (onTraceAttempt) {
          onTraceAttempt({
            valid: false,
            reasonCode: evaluation.reasonCode,
            reason: evaluation.reason,
            gainedArea: 0,
            capturedCount: 0,
            overshootSqMeters: evaluation.overshootSqMeters || 0,
          });
        }
        return;
      }

      const gainedArea = this.commitCapturedCells(grid, evaluation);
      this.effects.push({
        type: "boundary",
        col: this.col,
        row: this.row,
        age: 0,
        maxAge: 0.95,
        label: `+${gainedArea.toFixed(1)} m²`,
      });
      this.audio.playCaptureSuccess();
      if (onTraceAttempt) {
        onTraceAttempt({
          valid: true,
          reasonCode: "VALID",
          reason: "",
          gainedArea,
          capturedCount: evaluation.capturedCells.length,
          overshootSqMeters: 0,
        });
      }
    }

    /**
     * Validates a closed boundary trace and calculates the exact enclosed
     * grid cells and area in m² before any territory is modified.
     * Rejects traces that overshoot the exact remaining target area.
     */
    validateAndEvaluateBoundary(grid, pathCells, mode = "anchored", remainingAreaSqMeters = Infinity, nodeObjectives = null) {
      if (!pathCells || pathCells.length < 3) {
        return {
          valid: false,
          reasonCode: "TOO SHORT",
          reason: "Trace is too short to form a closed boundary.",
          capturedCells: [],
          enclosedAreaSqMeters: 0,
        };
      }

      // Ensure no cell on the trace became steam-blocked or geyser-blocked
      for (const p of pathCells) {
        const st = grid.getCellState(p.col, p.row);
        if (!st || st === CELL_STATES.STEAM_BLOCKED || st === CELL_STATES.GEYSER_ZONE) {
          return {
            valid: false,
            reasonCode: "BLOCKED PATH",
            reason: "Boundary trace crossed an obstructed or steam-blocked cell.",
            capturedCells: [],
            enclosedAreaSqMeters: 0,
          };
        }
      }

      if (mode === "anchored") {
        const start = pathCells[0];
        const end = pathCells[pathCells.length - 1];
        const connected = grid.areCellsConnected(
          start.col,
          start.row,
          end.col,
          end.row,
          [CELL_STATES.SAFE_ZONE, CELL_STATES.PLAYER_TERRITORY]
        );
        if (!connected) {
          return {
            valid: false,
            reasonCode: "UNCLOSED",
            reason: "Open bridge between disconnected zones does not form a closed boundary.",
            capturedCells: [],
            enclosedAreaSqMeters: 0,
          };
        }
      } else {
        // Self-loop must contain at least 4 distinct perimeter steps
        if (pathCells.length - 1 < 4) {
          return {
            valid: false,
            reasonCode: "INVALID LOOP",
            reason: "Self-loop must contain at least 4 steps around a territory unit.",
            capturedCells: [],
            enclosedAreaSqMeters: 0,
          };
        }
      }

      // Compute exact enclosed cells using padded exterior flood-fill
      const cols = grid.cols;
      const rows = grid.rows;
      const padW = cols + 2;
      const padH = rows + 2;

      const isWall = new Uint8Array(padW * padH);
      const pathSet = new Set();
      for (const p of pathCells) {
        pathSet.add(`${p.col},${p.row}`);
        if (grid.isInBounds(p.col, p.row)) {
          isWall[(p.row + 1) * padW + (p.col + 1)] = 1;
        }
      }

      if (mode === "anchored") {
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const st = grid.getCellState(c, r);
            if (
              st === CELL_STATES.PLAYER_TERRITORY ||
              st === CELL_STATES.SAFE_ZONE
            ) {
              isWall[(r + 1) * padW + (c + 1)] = 1;
            }
          }
        }
      }

      const visited = new Uint8Array(padW * padH);
      const queue = [0];
      visited[0] = 1;
      let head = 0;
      const dirs = [1, -1, padW, -padW];

      while (head < queue.length) {
        const cur = queue[head++];
        const cx = cur % padW;
        const cy = (cur - cx) / padW;

        for (const d of dirs) {
          const nx = d === 1 ? cx + 1 : d === -1 ? cx - 1 : cx;
          const ny = d === padW ? cy + 1 : d === -padW ? cy - 1 : cy;
          if (nx < 0 || ny < 0 || nx >= padW || ny >= padH) continue;
          const nIdx = ny * padW + nx;
          if (visited[nIdx] || isWall[nIdx]) continue;
          visited[nIdx] = 1;
          queue.push(nIdx);
        }
      }

      const capturedCells = [];
      let interiorCellCount = 0;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const pIdx = (r + 1) * padW + (c + 1);
          const onPath = pathSet.has(`${c},${r}`);
          const enclosed = !visited[pIdx];
          if (!onPath && !enclosed) continue;

          if (!onPath && enclosed) {
            interiorCellCount++;
          }

          const curState = grid.getCellState(c, r);
          if (
            curState === CELL_STATES.UNCLAIMED ||
            (onPath && curState === CELL_STATES.HAZARD_ZONE)
          ) {
            capturedCells.push({ col: c, row: r });
          }
        }
      }

      if (capturedCells.length === 0) {
        return {
          valid: false,
          reasonCode: "0 AREA",
          reason: "Boundary enclosed zero claimable grid cells.",
          capturedCells: [],
          enclosedAreaSqMeters: 0,
        };
      }

      // Self-loops must enclose an interior cell or form at least a 2x2 unit (4 cells)
      if (mode === "self-loop" && interiorCellCount === 0 && capturedCells.length < 4) {
        return {
          valid: false,
          reasonCode: "INVALID UNIT",
          reason: "Closed loop did not enclose a valid territory unit.",
          capturedCells: [],
          enclosedAreaSqMeters: 0,
        };
      }

      const enclosedAreaSqMeters = capturedCells.length * grid.cellAreaSqMeters;

      // Multi-node objective guard: prevent over-capturing one geyser node at the expense of another
      if (nodeObjectives && nodeObjectives.length > 0) {
        for (const node of nodeObjectives) {
          const zb = node.zoneBounds;
          if (!zb) continue;
          let inNodeCount = 0;
          for (const cell of capturedCells) {
            if (
              cell.col >= zb.colMin &&
              cell.col <= zb.colMax &&
              cell.row >= zb.rowMin &&
              cell.row <= zb.rowMax
            ) {
              inNodeCount++;
            }
          }
          const gainedInNode = inNodeCount * grid.cellAreaSqMeters;
          const nodeCurrent = grid.calculateRegionTerritoryAreaSqMeters(zb);
          const nodeRemaining = Math.max(0, node.targetAreaSqMeters - nodeCurrent);
          if (gainedInNode > nodeRemaining + 1e-4) {
            const overshootSqMeters = gainedInNode - nodeRemaining;
            return {
              valid: false,
              reasonCode: `${node.name.split(" ")[0].toUpperCase()} OVER`,
              reason: `${node.name} only needs ${nodeRemaining.toFixed(1)} m² more (enclosed ${gainedInNode.toFixed(1)} m², +${overshootSqMeters.toFixed(1)} m² over). Trace a smaller loop inside that node!`,
              capturedCells: [],
              interiorCellCount,
              enclosedAreaSqMeters,
              overshootSqMeters,
            };
          }
        }
      }

      // Exact target enforcement: disallow traces that exceed remaining target area
      if (enclosedAreaSqMeters > remainingAreaSqMeters + 1e-4) {
        const overshootSqMeters = enclosedAreaSqMeters - remainingAreaSqMeters;
        const overshootCells = Math.round(overshootSqMeters / grid.cellAreaSqMeters);
        return {
          valid: false,
          reasonCode: `OVER +${overshootSqMeters.toFixed(1)} m²`,
          reason: `Incorrect area: enclosed ${enclosedAreaSqMeters.toFixed(1)} m² (${capturedCells.length} cells), exceeding remaining ${remainingAreaSqMeters.toFixed(1)} m² by ${overshootSqMeters.toFixed(1)} m² (${overshootCells} cells). Trace a smaller boundary and try again!`,
          capturedCells: [],
          interiorCellCount,
          enclosedAreaSqMeters,
          overshootSqMeters,
        };
      }

      return {
        valid: true,
        reasonCode: "VALID",
        reason: "",
        capturedCells,
        interiorCellCount,
        enclosedAreaSqMeters,
        overshootSqMeters: 0,
      };
    }

    /**
     * Commits validated grid cells into Player territory and triggers cell flash FX.
     * Area is always computed from actual grid cells.
     */
    commitCapturedCells(grid, evaluation) {
      if (!evaluation || !evaluation.valid) return 0;
      let committedCount = 0;
      for (const cell of evaluation.capturedCells) {
        if (grid.setCellState(cell.col, cell.row, CELL_STATES.PLAYER_TERRITORY)) {
          committedCount++;
          this.capturedFlashes.push({
            col: cell.col,
            row: cell.row,
            age: 0,
            maxAge: 0.75,
          });
        }
      }
      return committedCount * grid.cellAreaSqMeters;
    }
  }

  /* =========================================================================
   * 7. Responsive Camera Controller
   * ========================================================================= */
  class CameraController {
    constructor() {
      this.x = 0;
      this.y = 0;
      this.zoom = 1;
      this.userAdjusted = false;
    }

    fitToGrid(cols, rows, viewWidth, viewHeight, cellSize = ENGINE_CONFIG.tileSize) {
      const worldW = cols * cellSize;
      const worldH = rows * cellSize;
      const padding = 56;
      const availW = Math.max(120, viewWidth - padding);
      const availH = Math.max(120, viewHeight - padding);
      const scaleX = availW / Math.max(1, worldW);
      const scaleY = availH / Math.max(1, worldH);

      this.zoom = Math.max(
        ENGINE_CONFIG.minZoom,
        Math.min(1.45, Math.min(scaleX, scaleY))
      );
      this.x = Math.round((viewWidth - worldW * this.zoom) / 2);
      this.y = Math.round((viewHeight - worldH * this.zoom) / 2);
    }

    realignOnResize(oldW, oldH, newW, newH, cols, rows, cellSize = ENGINE_CONFIG.tileSize) {
      if (!this.userAdjusted || oldW <= 0 || oldH <= 0) {
        this.fitToGrid(cols, rows, newW, newH, cellSize);
        return;
      }
      const centerWorldX = (oldW / 2 - this.x) / this.zoom;
      const centerWorldY = (oldH / 2 - this.y) / this.zoom;
      this.x = Math.round(newW / 2 - centerWorldX * this.zoom);
      this.y = Math.round(newH / 2 - centerWorldY * this.zoom);
    }

    screenToWorld(sx, sy) {
      return {
        x: (sx - this.x) / this.zoom,
        y: (sy - this.y) / this.zoom,
      };
    }

    zoomAt(sx, sy, factor) {
      const nextZoom = Math.max(
        ENGINE_CONFIG.minZoom,
        Math.min(ENGINE_CONFIG.maxZoom, this.zoom * factor)
      );
      const scaleRatio = nextZoom / this.zoom;
      this.x = sx - (sx - this.x) * scaleRatio;
      this.y = sy - (sy - this.y) * scaleRatio;
      this.zoom = nextZoom;
      this.userAdjusted = true;
    }
  }

  /* =========================================================================
   * 8. Multi-Layer 2D Canvas Renderer
   * ========================================================================= */
  class CanvasRenderer {
    constructor(canvas, viewportEl, assets) {
      this.canvas = canvas;
      this.viewportEl = viewportEl;
      this.ctx = canvas.getContext("2d");
      this.assets = assets;
      this.width = 0;
      this.height = 0;
      this.dpr = 1;
      // Performance caches: offscreen static terrain canvas + pre-baked soft steam sprites
      this._terrainCacheCanvas = null;
      this._terrainCacheKey = "";
      this._steamSprites = null;
    }

    resize() {
      const rect = this.viewportEl.getBoundingClientRect();
      const prevW = this.width;
      const prevH = this.height;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(1, Math.floor(rect.width));
      this.height = Math.max(1, Math.floor(rect.height));
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      return { prevW, prevH, width: this.width, height: this.height };
    }

    render(state) {
      const ctx = this.ctx;
      const { level, camera, particles, hoverTile, playerRig, options, animTime, victoryEffect } = state;

      ctx.clearRect(0, 0, this.width, this.height);
      if (!level) return;

      ctx.save();
      ctx.translate(camera.x, camera.y);
      ctx.scale(camera.zoom, camera.zoom);

      const ts = level.grid.cellSize;
      const worldW = level.grid.cols * ts;
      const worldH = level.grid.rows * ts;

      ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
      ctx.fillRect(10, 12, worldW, worldH);

      this._drawTerrain(ctx, level.grid, ts, animTime);
      this._drawGeothermalGlow(ctx, level, worldW, worldH, animTime);
      this._drawCellStates(ctx, level.grid, ts, animTime);
      this._drawNodeObjectiveZones(ctx, level, ts, animTime);
      this._drawRoutePreWarnings(ctx, level, ts, animTime);
      this._drawHotSprings(ctx, level.hotSprings, ts, animTime);

      if (options.showGrid) {
        this._drawGridLines(ctx, level.grid, ts);
      }
      if (hoverTile) {
        this._drawTileHover(ctx, hoverTile, ts);
      }
      if (options.showBoundaries) {
        this._drawGridTerritoryBoundaries(ctx, level.grid, animTime);
      }

      if (playerRig) {
        this._drawCapturedCellFlashes(ctx, playerRig, ts);
        this._drawWheelTracks(ctx, playerRig);
        this._drawBoundaryPath(ctx, playerRig, ts, animTime);
      }

      this._drawRocks(ctx, level.rocks, ts);
      this._drawSteamVents(ctx, level.vents, ts, animTime);
      this._drawGeysers(
        ctx,
        level.geysers,
        ts,
        animTime,
        level.gameplay.warningCountdownSeconds || 0
      );

      if (options.showWarnings) {
        this._drawWarningMarkers(ctx, level.warnings, ts, animTime);
      }

      this._drawPlanimeterMachines(ctx, level.rigs, ts, animTime);
      if (playerRig) {
        this._drawDashAnimation(ctx, playerRig, ts);
        this._drawPlayerRigAndWheel(ctx, playerRig, ts, animTime);
        this._drawRigFeedbacks(ctx, playerRig, ts);
      }
      this._drawParticles(ctx, particles);
      this._drawSteamClouds(ctx, level.steamClouds, animTime);

      ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, worldW, worldH);

      if (victoryEffect && victoryEffect.active) {
        this._drawVictoryWorldFx(ctx, victoryEffect);
      }

      ctx.restore();

      if (victoryEffect && victoryEffect.active) {
        this._drawVictoryScreenConfetti(ctx, victoryEffect);
      }
    }

    _drawVictoryWorldFx(ctx, victoryEffect) {
      for (const ring of victoryEffect.rings) {
        const t = ring.age / ring.maxAge;
        const alpha = Math.max(0, 1 - t);
        const radius = ring.startR + (ring.maxR - ring.startR) * t;
        ctx.save();
        ctx.strokeStyle = `rgba(${ring.color}, ${(alpha * 0.85).toFixed(3)})`;
        ctx.lineWidth = 3 * (1 - t * 0.5);
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawVictoryScreenConfetti(ctx, victoryEffect) {
      const auroraAlpha = 0.14 + 0.08 * Math.sin(victoryEffect.elapsed * 2.5);
      const grad = ctx.createLinearGradient(0, 0, this.width, this.height);
      grad.addColorStop(0, `rgba(56, 189, 248, ${auroraAlpha.toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(16, 185, 129, ${(auroraAlpha * 1.15).toFixed(3)})`);
      grad.addColorStop(1, `rgba(251, 191, 36, ${auroraAlpha.toFixed(3)})`);
      ctx.save();
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);

      for (const p of victoryEffect.particles) {
        const alpha = Math.max(0, 1 - p.age / p.maxAge);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = `rgba(${p.color}, ${alpha.toFixed(3)})`;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size * 0.55);
        ctx.restore();
      }
      ctx.restore();
    }

    _ensureTerrainCache(grid, ts) {
      const key = `${grid.cols}x${grid.rows}@${ts}:${grid.seed}`;
      if (this._terrainCacheCanvas && this._terrainCacheKey === key) {
        return this._terrainCacheCanvas;
      }
      const off = this._terrainCacheCanvas || document.createElement("canvas");
      off.width = grid.cols * ts;
      off.height = grid.rows * ts;
      const octx = off.getContext("2d");
      octx.clearRect(0, 0, off.width, off.height);

      for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
          const tile = grid.tiles[row][col];
          const spec = TERRAIN_TYPES[tile.type] || TERRAIN_TYPES.sinter;
          const x = col * ts;
          const y = row * ts;

          octx.fillStyle = tile.variation > 0.5 ? spec.fill : spec.altFill;
          octx.fillRect(x, y, ts, ts);

          if (tile.type === "thin") {
            octx.strokeStyle = "rgba(248, 113, 113, 0.34)";
            octx.lineWidth = 1.15;
            octx.beginPath();
            octx.moveTo(x + 7, y + ts - 9);
            octx.lineTo(x + ts * 0.52, y + ts * 0.44);
            octx.lineTo(x + ts - 7, y + 10);
            octx.stroke();
          } else if (tile.type === "sulfur" && tile.variation > 0.55) {
            octx.fillStyle = "rgba(250, 204, 21, 0.16)";
            octx.beginPath();
            octx.arc(x + ts * 0.65, y + ts * 0.35, 5, 0, Math.PI * 2);
            octx.fill();
          } else if (tile.type === "basalt") {
            octx.fillStyle = "rgba(0, 0, 0, 0.24)";
            octx.fillRect(x + 2, y + 2, ts - 4, 3);
          } else if (tile.type === "sinter" && tile.variation > 0.68) {
            octx.fillStyle = "rgba(226, 232, 240, 0.06)";
            octx.fillRect(x + 8, y + ts * 0.65, ts * 0.45, 2);
          }

          octx.strokeStyle = spec.stroke;
          octx.lineWidth = 0.75;
          octx.strokeRect(x + 0.5, y + 0.5, ts - 1, ts - 1);
        }
      }
      this._terrainCacheCanvas = off;
      this._terrainCacheKey = key;
      return off;
    }

    _drawTerrain(ctx, grid, ts, elapsed) {
      const cache = this._ensureTerrainCache(grid, ts);
      ctx.drawImage(cache, 0, 0);

      // Lightweight dynamic shimmer pass ONLY for mineral pool tiles
      const shimmerBase = 0.08 + 0.05 * Math.sin(elapsed * 2.1);
      ctx.fillStyle = `rgba(103, 232, 249, ${shimmerBase.toFixed(3)})`;
      for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
          if (grid.tiles[row][col].type === "pool") {
            ctx.fillRect(col * ts + 3, row * ts + 3, ts - 6, ts - 6);
          }
        }
      }
    }

    _drawGeothermalGlow(ctx, level, worldW, worldH, elapsed) {
      const ec = level.blueprint.eruptionConfig;
      const pressureRatio = Math.max(
        0,
        Math.min(1, (level.gameplay.eruptionPressure - 80) / Math.max(100, ec.criticalThresholdKpa - 80))
      );
      if (pressureRatio <= 0.1) return;

      const ts = level.grid.cellSize;
      const pulse = 0.7 + 0.3 * Math.sin(elapsed * 3.0);
      ctx.save();
      for (const g of level.geysers) {
        const cx = (g.col + 0.5) * ts;
        const cy = (g.row + 0.5) * ts;
        const radius = ts * (2.1 + pressureRatio * 1.1);
        const alpha = (0.08 + pressureRatio * 0.14) * pulse;
        const isHot = g.state === "erupting" || g.state === "warning";
        const grad = ctx.createRadialGradient(cx, cy, ts * 0.2, cx, cy, radius);
        grad.addColorStop(0, isHot ? `rgba(249, 115, 22, ${alpha.toFixed(3)})` : `rgba(56, 189, 248, ${alpha.toFixed(3)})`);
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawHotSprings(ctx, springs, ts, elapsed) {
      for (const s of springs) {
        const cx = s.col * ts;
        const cy = s.row * ts;
        const rx = s.rx * ts;
        const ry = s.ry * ts;

        ctx.save();
        ctx.fillStyle = "rgba(203, 213, 225, 0.16)";
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx + 7, ry + 6, 0, 0, Math.PI * 2);
        ctx.fill();

        const grad = ctx.createRadialGradient(cx, cy, 6, cx, cy, Math.max(rx, ry));
        grad.addColorStop(0, "rgba(103, 232, 249, 0.78)");
        grad.addColorStop(0.55, "rgba(8, 145, 178, 0.72)");
        grad.addColorStop(1, "rgba(14, 116, 144, 0.85)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(165, 243, 252, 0.5)";
        ctx.lineWidth = 1.6;
        ctx.stroke();

        const ripple = (elapsed * 0.45) % 1;
        ctx.strokeStyle = `rgba(224, 242, 254, ${(1 - ripple) * 0.35})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx * (0.25 + ripple * 0.65), ry * (0.25 + ripple * 0.65), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawNodeObjectiveZones(ctx, level, ts, elapsed) {
      const nodes = level.nodeObjectives;
      if (!nodes || nodes.length === 0) return;

      for (const node of nodes) {
        const zb = node.zoneBounds;
        if (!zb) continue;
        const x = zb.colMin * ts;
        const y = zb.rowMin * ts;
        const w = (zb.colMax - zb.colMin + 1) * ts;
        const h = (zb.rowMax - zb.rowMin + 1) * ts;
        const color = node.completed ? "#34d399" : node.color || "#38bdf8";

        ctx.save();
        ctx.strokeStyle = color + (node.completed ? "aa" : "66");
        ctx.lineWidth = node.completed ? 2.2 : 1.5;
        ctx.setLineDash([7, 5]);
        ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
        ctx.setLineDash([]);

        // Target halo around the geyser node center
        const gx = (node.geyserCol + 0.5) * ts;
        const gy = (node.geyserRow + 0.5) * ts;
        const ringPulse = 0.5 + 0.5 * Math.sin(elapsed * 2.4 + node.geyserCol);
        ctx.strokeStyle = node.completed
          ? "rgba(52, 211, 153, 0.72)"
          : `rgba(251, 191, 36, ${(0.3 + ringPulse * 0.3).toFixed(3)})`;
        ctx.lineWidth = node.completed ? 2.4 : 1.6;
        ctx.setLineDash(node.completed ? [] : [5, 4]);
        ctx.beginPath();
        ctx.arc(gx, gy, ts * 1.18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Sector header badge
        const statusTxt = node.completed
          ? `${node.name}: ✓ ${node.targetAreaSqMeters.toFixed(1)} m²`
          : `${node.name}: ${node.capturedArea.toFixed(1)} / ${node.targetAreaSqMeters.toFixed(1)} m²`;
        ctx.font = "700 10px 'Cascadia Code', monospace";
        const badgeW = ctx.measureText(statusTxt).width + 14;
        ctx.fillStyle = "rgba(9, 14, 22, 0.85)";
        ctx.fillRect(x + 8, y + 7, badgeW, 19);
        ctx.strokeStyle = color + "99";
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 8, y + 7, badgeW, 19);
        ctx.fillStyle = node.completed ? "#6ee7b7" : "#e2e8f0";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(statusTxt, x + 15, y + 17);
        ctx.restore();
      }
    }

    _drawGridLines(ctx, grid, ts) {
      ctx.strokeStyle = "rgba(148, 163, 184, 0.17)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let c = 0; c <= grid.cols; c++) {
        const x = c * ts + 0.5;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, grid.rows * ts);
      }
      for (let r = 0; r <= grid.rows; r++) {
        const y = r * ts + 0.5;
        ctx.moveTo(0, y);
        ctx.lineTo(grid.cols * ts, y);
      }
      ctx.stroke();
    }

    _drawTileHover(ctx, tile, ts) {
      const x = tile.col * ts;
      const y = tile.row * ts;
      ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
      ctx.fillRect(x, y, ts, ts);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, ts - 2, ts - 2);
    }

    _drawCellStates(ctx, grid, ts, elapsed) {
      for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
          const tile = grid.tiles[row][col];
          if (tile.state === CELL_STATES.UNCLAIMED) continue;
          const x = col * ts;
          const y = row * ts;

          ctx.save();
          if (tile.state === CELL_STATES.PLAYER_TERRITORY) {
            ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
            ctx.fillRect(x, y, ts, ts);
          } else if (tile.state === CELL_STATES.SAFE_ZONE) {
            ctx.fillStyle = "rgba(52, 211, 153, 0.14)";
            ctx.fillRect(x + 2, y + 2, ts - 4, ts - 4);
            ctx.strokeStyle = "rgba(52, 211, 153, 0.55)";
            ctx.lineWidth = 1.5;
            ctx.strokeRect(x + 3, y + 3, ts - 6, ts - 6);
          } else if (tile.state === CELL_STATES.HAZARD_ZONE) {
            const surge = tile.steamHazardTimer > 0 ? 0.12 + 0.08 * Math.sin(elapsed * 6.0 + col) : 0;
            ctx.fillStyle = tile.steamHazardTimer > 0
              ? `rgba(249, 115, 22, ${(0.18 + surge).toFixed(3)})`
              : "rgba(239, 68, 68, 0.12)";
            ctx.fillRect(x + 1, y + 1, ts - 2, ts - 2);
            ctx.strokeStyle = tile.steamHazardTimer > 0
              ? "rgba(251, 146, 60, 0.55)"
              : "rgba(248, 113, 113, 0.25)";
            ctx.lineWidth = tile.steamHazardTimer > 0 ? 1.4 : 1;
            ctx.beginPath();
            ctx.moveTo(x + 6, y + ts - 6);
            ctx.lineTo(x + ts - 6, y + 6);
            ctx.stroke();
          } else if (tile.state === CELL_STATES.GEYSER_ZONE) {
            const pulse = 0.2 + 0.1 * Math.sin(elapsed * 2.2 + col + row);
            ctx.fillStyle = `rgba(14, 165, 233, ${pulse.toFixed(3)})`;
            ctx.fillRect(x + 1, y + 1, ts - 2, ts - 2);
            ctx.strokeStyle = "rgba(125, 211, 252, 0.65)";
            ctx.lineWidth = 1.4;
            ctx.setLineDash([4, 3]);
            ctx.strokeRect(x + 2, y + 2, ts - 4, ts - 4);
            ctx.setLineDash([]);
          } else if (tile.state === CELL_STATES.STEAM_BLOCKED) {
            const isPermanent = tile.baseState === CELL_STATES.STEAM_BLOCKED && tile.steamBlockTimer === 0;
            const mist = (isPermanent ? 0.34 : 0.28) + 0.1 * Math.sin(elapsed * 3.8 + col * 0.7 + row);
            ctx.fillStyle = isPermanent
              ? `rgba(203, 213, 225, ${mist.toFixed(3)})`
              : `rgba(226, 232, 240, ${mist.toFixed(3)})`;
            ctx.fillRect(x + 1, y + 1, ts - 2, ts - 2);
            // Red-amber steam blockade diagonal hatch + crisp barrier border
            ctx.strokeStyle = isPermanent ? "rgba(251, 146, 60, 0.78)" : "rgba(248, 113, 113, 0.68)";
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(x + 5, y + ts - 5);
            ctx.lineTo(x + ts - 5, y + 5);
            ctx.moveTo(x + 5, y + 5);
            ctx.lineTo(x + ts - 5, y + ts - 5);
            ctx.stroke();
            ctx.strokeStyle = isPermanent ? "rgba(253, 186, 116, 0.85)" : "rgba(248, 250, 252, 0.78)";
            ctx.lineWidth = 1.5;
            if (!isPermanent) ctx.setLineDash([4, 3]);
            ctx.strokeRect(x + 2, y + 2, ts - 4, ts - 4);
            ctx.setLineDash([]);
            ctx.font = "700 8px 'Cascadia Code', monospace";
            ctx.textAlign = "center";
            ctx.fillStyle = isPermanent ? "rgba(255, 237, 213, 0.95)" : "rgba(254, 226, 226, 0.9)";
            ctx.fillText(isPermanent ? "OBS" : "STEAM", x + ts / 2, y + ts - 5);
          }
          ctx.restore();
        }
      }
    }

    _drawRoutePreWarnings(ctx, level, ts, elapsed) {
      const ec = level.blueprint.eruptionConfig;
      const phase = level.gameplay.eruptionPhase;
      if (
        !ec ||
        ec.eruptionsDisabled ||
        !ec.blockedRoutes ||
        ec.blockedRoutes.length === 0 ||
        (phase !== ERUPTION_PHASES.BUILDING && phase !== ERUPTION_PHASES.WARNING)
      ) {
        return;
      }

      const isUrgent = phase === ERUPTION_PHASES.WARNING;
      const pulse = 0.35 + 0.35 * Math.sin(elapsed * (isUrgent ? 7.5 : 3.2));
      for (const cell of ec.blockedRoutes) {
        if (!level.grid.isInBounds(cell.col, cell.row)) continue;
        const x = cell.col * ts;
        const y = cell.row * ts;
        ctx.save();
        ctx.fillStyle = isUrgent
          ? `rgba(245, 158, 11, ${(0.18 + pulse * 0.16).toFixed(3)})`
          : `rgba(245, 158, 11, ${(0.08 + pulse * 0.08).toFixed(3)})`;
        ctx.fillRect(x + 2, y + 2, ts - 4, ts - 4);
        ctx.strokeStyle = isUrgent
          ? `rgba(251, 191, 36, ${(0.6 + pulse * 0.35).toFixed(3)})`
          : "rgba(251, 191, 36, 0.42)";
        ctx.lineWidth = isUrgent ? 1.8 : 1.2;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(x + 3, y + 3, ts - 6, ts - 6);
        ctx.setLineDash([]);
        if (isUrgent) {
          const secs = Math.max(0, level.gameplay.warningCountdownSeconds || 0).toFixed(1);
          ctx.font = "700 9.5px 'Cascadia Code', monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = "#fef08a";
          ctx.fillText(`${secs}s`, x + ts / 2, y + ts / 2 + 3);
        }
        ctx.restore();
      }
    }

    _drawGridTerritoryBoundaries(ctx, grid, elapsed) {
      const edges = grid.getBoundaryEdges(CELL_STATES.PLAYER_TERRITORY);
      if (edges.length === 0) return;

      const glowPulse = 0.8 + 0.2 * Math.sin(elapsed * 3.2);
      ctx.save();
      ctx.lineCap = "round";
      ctx.beginPath();
      for (const e of edges) {
        ctx.moveTo(e.x1, e.y1);
        ctx.lineTo(e.x2, e.y2);
      }

      // Soft wide outer geothermal bloom (fast multi-pass stroke instead of shadowBlur)
      ctx.strokeStyle = `rgba(14, 165, 233, ${(0.18 * glowPulse).toFixed(3)})`;
      ctx.lineWidth = 10;
      ctx.stroke();

      // Mid neon glow
      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.44 * glowPulse).toFixed(3)})`;
      ctx.lineWidth = 5;
      ctx.stroke();

      // Crisp animated perimeter core
      ctx.strokeStyle = "#7dd3fc";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([8, 4]);
      ctx.lineDashOffset = -elapsed * 18;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    _drawBoundaries(ctx, boundaries, ts, elapsed) {
      for (const boundary of boundaries) {
        if (!boundary.points || boundary.points.length < 3) continue;

        ctx.save();
        ctx.beginPath();
        boundary.points.forEach((pt, idx) => {
          const px = pt.col * ts;
          const py = pt.row * ts;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();

        ctx.fillStyle = boundary.color + "22";
        ctx.fill();

        ctx.save();
        ctx.clip();
        ctx.strokeStyle = boundary.color + "24";
        ctx.lineWidth = 1;
        const step = 16;
        const maxSpan = 2000;
        ctx.beginPath();
        for (let d = -maxSpan; d < maxSpan; d += step) {
          ctx.moveTo(d, 0);
          ctx.lineTo(d + maxSpan, maxSpan);
        }
        ctx.stroke();
        ctx.restore();

        ctx.strokeStyle = boundary.color;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([8, 5]);
        ctx.lineDashOffset = -elapsed * 18;
        ctx.stroke();
        ctx.setLineDash([]);

        for (const pt of boundary.points) {
          const px = pt.col * ts;
          const py = pt.row * ts;
          ctx.fillStyle = "#0f172a";
          ctx.strokeStyle = boundary.color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        const centroid = boundary.points.reduce(
          (acc, p) => ({ x: acc.x + p.col * ts, y: acc.y + p.row * ts }),
          { x: 0, y: 0 }
        );
        centroid.x /= boundary.points.length;
        centroid.y /= boundary.points.length;

        ctx.font = "600 11px 'Segoe UI', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(11, 17, 25, 0.82)";
        const labelW = ctx.measureText(boundary.label).width + 14;
        ctx.fillRect(centroid.x - labelW / 2, centroid.y - 10, labelW, 20);
        ctx.strokeStyle = boundary.color + "88";
        ctx.lineWidth = 1;
        ctx.strokeRect(centroid.x - labelW / 2, centroid.y - 10, labelW, 20);
        ctx.fillStyle = boundary.color;
        ctx.fillText(boundary.label, centroid.x, centroid.y);
        ctx.restore();
      }
    }

    _drawRocks(ctx, rocks, ts) {
      const sprite = this.assets.get("geothermalRock");
      for (const rock of rocks) {
        const cx = rock.col * ts;
        const cy = rock.row * ts;
        const size = ts * 0.72 * rock.scale;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
        ctx.beginPath();
        ctx.ellipse(4, 6, size * 0.45, size * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.rotate(rock.rot);
        if (sprite) {
          ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
        } else {
          ctx.fillStyle = "#334155";
          ctx.strokeStyle = "#64748b";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(-size * 0.36, size * 0.24);
          ctx.lineTo(-size * 0.42, -size * 0.08);
          ctx.lineTo(-size * 0.12, -size * 0.38);
          ctx.lineTo(size * 0.32, -size * 0.3);
          ctx.lineTo(size * 0.42, size * 0.1);
          ctx.lineTo(size * 0.18, size * 0.36);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    _drawSteamVents(ctx, vents, ts, elapsed) {
      const sprite = this.assets.get("steamVent");
      for (const vent of vents) {
        const cx = (vent.col + 0.5) * ts;
        const cy = (vent.row + 0.5) * ts;
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.1 + vent.col);

        ctx.save();
        ctx.strokeStyle = `rgba(203, 213, 225, ${0.2 + pulse * 0.25})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(cx, cy, ts * 0.33 + pulse * 3, 0, Math.PI * 2);
        ctx.stroke();

        if (sprite) {
          const size = ts * 0.76;
          ctx.drawImage(sprite, cx - size / 2, cy - size / 2, size, size);
        } else {
          ctx.fillStyle = "#334155";
          ctx.beginPath();
          ctx.ellipse(cx, cy + 4, 13, 8, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    _drawGeysers(ctx, geysers, ts, elapsed, warningCountdown = 0) {
      const sprite = this.assets.get("geyser");
      for (const geyser of geysers) {
        const cx = (geyser.col + 0.5) * ts;
        const cy = (geyser.row + 0.5) * ts;
        const wave = 0.5 + 0.5 * Math.sin(elapsed * 1.5 + geyser.phase);

        ctx.save();
        if (geyser.state === "erupting") {
          const shockR = ts * (0.72 + ((elapsed * 1.8 + geyser.phase) % 1) * 0.65);
          ctx.strokeStyle = `rgba(248, 113, 113, ${0.42 + wave * 0.35})`;
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.arc(cx, cy, shockR, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = `rgba(56, 189, 248, ${0.65 + wave * 0.35})`;
          ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.arc(cx, cy, ts * (0.58 + wave * 0.32), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Visible upward geothermal steam plume jet
          const plumeGrad = ctx.createLinearGradient(cx, cy, cx, cy - ts * 1.15);
          plumeGrad.addColorStop(0, "rgba(224, 242, 254, 0.75)");
          plumeGrad.addColorStop(0.5, "rgba(56, 189, 248, 0.42)");
          plumeGrad.addColorStop(1, "rgba(226, 232, 240, 0)");
          ctx.fillStyle = plumeGrad;
          ctx.beginPath();
          ctx.moveTo(cx - ts * 0.16, cy);
          ctx.lineTo(cx - ts * (0.34 + wave * 0.08), cy - ts * 1.12);
          ctx.lineTo(cx + ts * (0.34 + wave * 0.08), cy - ts * 1.12);
          ctx.lineTo(cx + ts * 0.16, cy);
          ctx.closePath();
          ctx.fill();
        } else if (geyser.state === "warning") {
          ctx.strokeStyle = `rgba(245, 158, 11, ${0.5 + wave * 0.45})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(cx, cy, ts * (0.48 + wave * 0.2), 0, Math.PI * 2);
          ctx.stroke();

          // Live warning countdown pill above geyser
          const warnLabel = `${Math.max(0, warningCountdown).toFixed(1)}s`;
          ctx.font = "700 9.5px 'Cascadia Code', monospace";
          ctx.textAlign = "center";
          ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
          ctx.fillRect(cx - 18, cy - ts * 0.66 - 8, 36, 15);
          ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
          ctx.lineWidth = 1;
          ctx.strokeRect(cx - 18, cy - ts * 0.66 - 8, 36, 15);
          ctx.fillStyle = "#fde68a";
          ctx.fillText(warnLabel, cx, cy - ts * 0.66 + 3);
        } else {
          ctx.strokeStyle = `rgba(56, 189, 248, ${0.24 + wave * 0.36})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(cx, cy, ts * (0.42 + wave * 0.24), 0, Math.PI * 2);
          ctx.stroke();
        }

        if (sprite) {
          const size = ts * 0.88;
          ctx.drawImage(sprite, cx - size / 2, cy - size / 2, size, size);
        } else {
          ctx.fillStyle = "#0284c7";
          ctx.beginPath();
          ctx.arc(cx, cy, 14, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.font = "600 10px 'Cascadia Code', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = geyser.state === "warning" ? "#fde68a" : "#bae6fd";
        ctx.fillText(geyser.name, cx, cy + ts * 0.48);
        ctx.restore();
      }
    }

    _drawWarningMarkers(ctx, warnings, ts, elapsed) {
      const sprite = this.assets.get("warningMarker");
      for (const w of warnings) {
        const cx = (w.col + 0.5) * ts;
        const cy = (w.row + 0.5) * ts;
        const flash = 0.5 + 0.5 * Math.sin(elapsed * 4.5 + w.col);
        const color = w.severity === "red" ? "239, 68, 68" : "245, 158, 11";

        ctx.save();
        ctx.fillStyle = `rgba(${color}, ${0.09 + flash * 0.14})`;
        ctx.strokeStyle = `rgba(${color}, ${0.45 + flash * 0.45})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, ts * 0.38, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (sprite) {
          const size = ts * 0.5;
          ctx.drawImage(sprite, cx - size / 2, cy - size / 2, size, size);
        } else {
          ctx.fillStyle = `rgb(${color})`;
          ctx.beginPath();
          ctx.moveTo(cx, cy - 10);
          ctx.lineTo(cx + 10, cy + 8);
          ctx.lineTo(cx - 10, cy + 8);
          ctx.closePath();
          ctx.fill();
        }

        ctx.font = "700 8.5px 'Cascadia Code', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = w.severity === "red" ? "#fca5a5" : "#fde68a";
        ctx.fillText(w.label, cx, cy + ts * 0.45);
        ctx.restore();
      }
    }

    _drawPlanimeterMachines(ctx, rigs, ts, elapsed) {
      const sprite = this.assets.get("planimeterRig");
      for (const rig of rigs) {
        const cx = (rig.col + 0.5) * ts;
        const cy = (rig.row + 0.5) * ts;

        ctx.save();
        ctx.strokeStyle = "rgba(245, 158, 11, 0.4)";
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(cx, cy, ts * 0.46, elapsed * 0.75, elapsed * 0.75 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        if (sprite) {
          const size = ts * 0.84;
          ctx.drawImage(sprite, cx - size / 2, cy - size / 2, size, size);
        } else {
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(cx, cy - 14);
          ctx.lineTo(cx + 14, cy + 12);
          ctx.lineTo(cx - 14, cy + 12);
          ctx.closePath();
          ctx.stroke();
        }

        const armAngle = rig.angle + Math.sin(elapsed * 0.9 + rig.col) * 0.2;
        const armLen = ts * 0.36;
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(armAngle) * armLen, cy + Math.sin(armAngle) * armLen);
        ctx.stroke();

        ctx.fillStyle = rig.battery === "B" ? "#fbbf24" : "#34d399";
        ctx.beginPath();
        ctx.arc(cx + 10, cy + 9, 3, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = "700 10px 'Cascadia Code', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "#fde68a";
        ctx.fillText(rig.label, cx, cy - ts * 0.43);
        ctx.restore();
      }
    }

    _drawCapturedCellFlashes(ctx, playerRig, ts) {
      if (!playerRig.capturedFlashes || playerRig.capturedFlashes.length === 0) return;
      ctx.save();
      for (const fl of playerRig.capturedFlashes) {
        const t = fl.age / fl.maxAge;
        const alpha = Math.max(0, (1 - t) * 0.55);
        const x = fl.col * ts;
        const y = fl.row * ts;
        ctx.fillStyle = `rgba(52, 211, 153, ${alpha.toFixed(3)})`;
        ctx.fillRect(x + 1, y + 1, ts - 2, ts - 2);
        ctx.strokeStyle = `rgba(110, 231, 183, ${(alpha * 1.4).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 2, y + 2, ts - 4, ts - 4);
      }
      ctx.restore();
    }

    _drawWheelTracks(ctx, playerRig) {
      if (!playerRig.wheelTracks.length) return;
      ctx.save();
      ctx.lineCap = "round";
      for (const tr of playerRig.wheelTracks) {
        const alpha = (1 - tr.age / tr.maxAge) * 0.45;
        ctx.strokeStyle = `rgba(251, 191, 36, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 3;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.moveTo(tr.x1, tr.y1);
        ctx.lineTo(tr.x2, tr.y2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    _drawBoundaryPath(ctx, playerRig, ts, elapsed) {
      const path = playerRig.activePath;
      if (!path || path.length === 0) return;

      const rigPos = playerRig.getWorldPosition(ts);
      const points = path.map((p) => ({
        x: (p.col + 0.5) * ts,
        y: (p.row + 0.5) * ts,
        isTurn: p.isTurn,
      }));
      points.push({ x: rigPos.x, y: rigPos.y, isTurn: false });

      ctx.save();
      // Soft outer amber glow for the active trace line
      ctx.strokeStyle = "rgba(245, 158, 11, 0.32)";
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      // Core visible boundary path line
      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 4]);
      ctx.lineDashOffset = -elapsed * 26;
      ctx.beginPath();
      points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      // Highlight start boundary anchor pin
      const start = points[0];
      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = "#34d399";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(start.x, start.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Highlight corner turn vertices along the traced boundary
      for (let i = 1; i < points.length - 1; i++) {
        const pt = points[i];
        ctx.fillStyle = pt.isTurn ? "#fde68a" : "#f59e0b";
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.isTurn ? 4.2 : 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawDashAnimation(ctx, playerRig, ts) {
      // Draw velocity afterimages behind the rig during high-speed dash
      if (playerRig.dashAfterimages && playerRig.dashAfterimages.length > 0) {
        for (const ghost of playerRig.dashAfterimages) {
          const t = ghost.age / ghost.maxAge;
          const alpha = Math.max(0, (1 - t) * 0.45);
          ctx.save();
          ctx.translate(ghost.x, ghost.y);
          ctx.rotate(ghost.angle);
          ctx.fillStyle = `rgba(251, 191, 36, ${(alpha * 0.6).toFixed(3)})`;
          ctx.strokeStyle = `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(ts * 0.28, 0);
          ctx.lineTo(-ts * 0.18, -ts * 0.21);
          ctx.lineTo(-ts * 0.24, 0);
          ctx.lineTo(-ts * 0.18, ts * 0.21);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // Active directional speed streaks when dashing
      if (playerRig.isCurrentStepDash) {
        const pos = playerRig.getWorldPosition(ts);
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(playerRig.dir.angle);
        ctx.strokeStyle = "rgba(253, 224, 71, 0.85)";
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        for (const offsetY of [-ts * 0.2, 0, ts * 0.2]) {
          ctx.beginPath();
          ctx.moveTo(-ts * 0.22, offsetY);
          ctx.lineTo(-ts * 0.62, offsetY);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    _drawPlayerRigAndWheel(ctx, playerRig, ts, elapsed) {
      const pos = playerRig.getWorldPosition(ts);
      const heading = playerRig.dir.angle;
      const turnPulse = playerRig._turnFlashTimer > 0 ? playerRig._turnFlashTimer / 0.28 : 0;

      ctx.save();
      ctx.translate(pos.x, pos.y);

      // Subtle active selection / steam aura (high-speed dash glows bright amber)
      ctx.strokeStyle = playerRig.isCurrentStepDash
        ? "rgba(251, 191, 36, 0.92)"
        : turnPulse > 0
        ? `rgba(253, 224, 71, ${(0.55 + turnPulse * 0.4).toFixed(3)})`
        : "rgba(56, 189, 248, 0.55)";
      ctx.lineWidth = playerRig.isCurrentStepDash ? 3.2 : turnPulse > 0 ? 2.6 : 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, ts * (playerRig.isCurrentStepDash ? 0.52 : 0.44 + turnPulse * 0.12), 0, Math.PI * 2);
      ctx.stroke();

      // Trailing articulated Boundary Wheel behind the rig
      const wheelOffset = -ts * 0.28;
      const wx = Math.cos(heading) * wheelOffset;
      const wy = Math.sin(heading) * wheelOffset;
      const wheelR = ts * 0.17;

      // Wheel linkage arm
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(wx, wy);
      ctx.stroke();

      // Rotating spoked boundary wheel
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(playerRig.wheelAngle);
      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Wheel spokes so rotation is clearly visible when moving
      ctx.strokeStyle = "#fde68a";
      ctx.lineWidth = 1.4;
      for (let s = 0; s < 4; s++) {
        const a = (s * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * -wheelR, Math.sin(a) * -wheelR);
        ctx.lineTo(Math.cos(a) * wheelR, Math.sin(a) * wheelR);
        ctx.stroke();
      }
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Vent-Steam Planimeter Rig Main Chassis (oriented to heading)
      ctx.save();
      ctx.rotate(heading);
      // Ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
      ctx.beginPath();
      ctx.ellipse(2, 4, ts * 0.28, ts * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();

      // Main armored carriage
      ctx.fillStyle = "#1e293b";
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(ts * 0.28, 0);
      ctx.lineTo(-ts * 0.18, -ts * 0.21);
      ctx.lineTo(-ts * 0.24, 0);
      ctx.lineTo(-ts * 0.18, ts * 0.21);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Twin side steam-vent exhaust nozzles
      ctx.fillStyle = "#cbd5e1";
      ctx.fillRect(-ts * 0.14, -ts * 0.24, 6, 4);
      ctx.fillRect(-ts * 0.14, ts * 0.2, 6, 4);

      // Glowing geothermal pressure boiler core
      const coreGlow = 0.65 + 0.35 * Math.sin(elapsed * 5);
      ctx.fillStyle = `rgba(56, 189, 248, ${coreGlow.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, ts * 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Unit callsign badge
      ctx.font = "700 9.5px 'Cascadia Code', monospace";
      ctx.textAlign = "center";
      ctx.fillStyle = "#f8fafc";
      ctx.fillText("STEAM-RIG", 0, -ts * 0.46);
      ctx.restore();
    }

    _drawRigFeedbacks(ctx, playerRig, ts) {
      for (const fx of playerRig.effects) {
        const t = fx.age / fx.maxAge;
        const alpha = Math.max(0, 1 - t);
        const cx = (fx.col + 0.5) * ts;
        const cy = (fx.row + 0.5) * ts;

        ctx.save();
        if (fx.type === "turn") {
          ctx.strokeStyle = `rgba(253, 224, 71, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(cx, cy, ts * (0.2 + t * 0.35), 0, Math.PI * 2);
          ctx.stroke();
        } else if (fx.type === "boundary") {
          ctx.strokeStyle = `rgba(52, 211, 153, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(cx, cy, ts * (0.28 + t * 0.65), 0, Math.PI * 2);
          ctx.stroke();
        } else if (fx.type === "blocked") {
          ctx.strokeStyle = `rgba(239, 68, 68, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.arc(cx, cy, ts * (0.22 + t * 0.25), 0, Math.PI * 2);
          ctx.stroke();
        } else if (fx.type === "drain") {
          ctx.strokeStyle = `rgba(251, 191, 36, ${(alpha * 0.8).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, ts * (0.25 + t * 0.35), 0, Math.PI * 2);
          ctx.stroke();
        }

        if (fx.label) {
          ctx.font = "700 10px 'Cascadia Code', monospace";
          ctx.textAlign = "center";
          ctx.fillStyle =
            fx.type === "blocked"
              ? `rgba(252, 165, 165, ${alpha.toFixed(3)})`
              : fx.type === "boundary"
              ? `rgba(110, 231, 183, ${alpha.toFixed(3)})`
              : fx.type === "drain"
              ? `rgba(251, 191, 36, ${alpha.toFixed(3)})`
              : `rgba(253, 230, 138, ${alpha.toFixed(3)})`;
          ctx.fillText(fx.label, cx, cy - ts * (0.35 + t * 0.35));
        }
        ctx.restore();
      }
    }

    _ensureSteamSprites() {
      if (this._steamSprites) return this._steamSprites;
      const makeSprite = (rgb) => {
        const c = document.createElement("canvas");
        c.width = 32;
        c.height = 32;
        const sctx = c.getContext("2d");
        const grad = sctx.createRadialGradient(16, 16, 2, 16, 16, 16);
        grad.addColorStop(0, `rgba(${rgb}, 0.95)`);
        grad.addColorStop(0.55, `rgba(${rgb}, 0.45)`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, 32, 32);
        return c;
      };
      this._steamSprites = {
        sky: makeSprite("186, 230, 253"),
        gold: makeSprite("253, 230, 138"),
        mist: makeSprite("226, 232, 240"),
      };
      return this._steamSprites;
    }

    _drawParticles(ctx, particles) {
      if (particles.length === 0) return;
      const sprites = this._ensureSteamSprites();
      ctx.save();
      for (const p of particles) {
        const t = p.life / p.maxLife;
        const alpha = (1 - t) * (p.alphaMax || 0.42);
        if (alpha <= 0.01) continue;
        const sprite = p.color.startsWith("253")
          ? sprites.gold
          : p.color.startsWith("125") || p.color.startsWith("186") || p.color.startsWith("207")
          ? sprites.sky
          : sprites.mist;
        const d = p.radius * 2.2;
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, p.x - d / 2, p.y - d / 2, d, d);
      }
      ctx.restore();
    }

    _drawSteamClouds(ctx, clouds, elapsed) {
      for (const cloud of clouds) {
        const breath = 1 + 0.06 * Math.sin(elapsed * 0.8 + cloud.phase);
        const rx = cloud.rx * breath;
        const ry = cloud.ry * breath;

        ctx.save();
        const grad = ctx.createRadialGradient(cloud.x, cloud.y, 4, cloud.x, cloud.y, Math.max(rx, ry));
        grad.addColorStop(0, `rgba(241, 245, 249, ${(cloud.opacity * 1.4).toFixed(3)})`);
        grad.addColorStop(0.6, `rgba(203, 213, 225, ${cloud.opacity.toFixed(3)})`);
        grad.addColorStop(1, "rgba(203, 213, 225, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(cloud.x, cloud.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  /* =========================================================================
   * 9. HUD & State Overlay Controller
   * ========================================================================= */
  function formatTime(sec) {
    const whole = Math.max(0, Math.floor(sec));
    const m = Math.floor(whole / 60);
    const s = whole % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  class HUDController {
    constructor(engine) {
      this.engine = engine;
      this.el = {
        menuNavBtn: document.getElementById("menuNavBtn"),
        levelSelectNavBtn: document.getElementById("levelSelectNavBtn"),
        pauseResumeBtn: document.getElementById("pauseResumeBtn"),
        restartBtn: document.getElementById("restartBtn"),
        completeTriggerBtn: document.getElementById("completeTriggerBtn"),
        gameOverTriggerBtn: document.getElementById("gameOverTriggerBtn"),
        toggleGridBtn: document.getElementById("toggleGridBtn"),
        toggleBoundsBtn: document.getElementById("toggleBoundsBtn"),
        toggleWarningsBtn: document.getElementById("toggleWarningsBtn"),
        toggleAudioBtn: document.getElementById("toggleAudioBtn"),
        audioVolumeSlider: document.getElementById("audioVolumeSlider"),
        audioVolumeVal: document.getElementById("audioVolumeVal"),
        resetViewBtn: document.getElementById("resetViewBtn"),
        levelIndexPill: document.getElementById("levelIndexPill"),
        hudLevelName: document.getElementById("hudLevelName"),
        hudNodesStatus: document.getElementById("hudNodesStatus"),
        hudCapturedPct: document.getElementById("hudCapturedPct"),
        hudCapturedArea: document.getElementById("hudCapturedArea"),
        hudTargetArea: document.getElementById("hudTargetArea"),
        hudRemainingArea: document.getElementById("hudRemainingArea"),
        hudCaptureAccuracy: document.getElementById("hudCaptureAccuracy"),
        territoryBar: document.getElementById("territoryBar"),
        nodeObjectivesBox: document.getElementById("nodeObjectivesBox"),
        nodeObjectivesList: document.getElementById("nodeObjectivesList"),
        traceFeedbackBanner: document.getElementById("traceFeedbackBanner"),
        batteryAWidget: document.getElementById("batteryAWidget"),
        hudBatteryASrcTag: document.getElementById("hudBatteryASrcTag"),
        hudBatteryAAlert: document.getElementById("hudBatteryAAlert"),
        hudBatteryAVal: document.getElementById("hudBatteryAVal"),
        hudBatteryAPct: document.getElementById("hudBatteryAPct"),
        batteryABar: document.getElementById("batteryABar"),
        batteryBWidget: document.getElementById("batteryBWidget"),
        hudBatteryBSrcTag: document.getElementById("hudBatteryBSrcTag"),
        hudBatteryBAlert: document.getElementById("hudBatteryBAlert"),
        hudBatteryBVal: document.getElementById("hudBatteryBVal"),
        hudBatteryBPct: document.getElementById("hudBatteryBPct"),
        batteryBBar: document.getElementById("batteryBBar"),
        hudDashCooldown: document.getElementById("hudDashCooldown"),
        hudDashBatCost: document.getElementById("hudDashBatCost"),
        pressureWidget: document.getElementById("pressureWidget"),
        hudEruptionPhase: document.getElementById("hudEruptionPhase"),
        hudWarningTimer: document.getElementById("hudWarningTimer"),
        hudGeyserStatus: document.getElementById("hudGeyserStatus"),
        hudCriticalVal: document.getElementById("hudCriticalVal"),
        hudPressureVal: document.getElementById("hudPressureVal"),
        pressureBar: document.getElementById("pressureBar"),
        tutorialPanel: document.getElementById("tutorialPanel"),
        tutorialToggleBtn: document.getElementById("tutorialToggleBtn"),
        tutorialBody: document.getElementById("tutorialBody"),
        tutStepMove: document.getElementById("tutStepMove"),
        tutStepTrace: document.getElementById("tutStepTrace"),
        tutStepClose: document.getElementById("tutStepClose"),
        tutStepBattery: document.getElementById("tutStepBattery"),
        statePulseDot: document.getElementById("statePulseDot"),
        stateBadgeText: document.getElementById("stateBadgeText"),
        sectorStatusText: document.getElementById("sectorStatusText"),
        hudTimerText: document.getElementById("hudTimerText"),
        hudEruptionCount: document.getElementById("hudEruptionCount"),
        hoverTileText: document.getElementById("hoverTileText"),
        hoverTerrainText: document.getElementById("hoverTerrainText"),
        hoverCellStateText: document.getElementById("hoverCellStateText"),
        rigDpad: document.getElementById("rigDpad"),
        dashActionBtn: document.getElementById("dashActionBtn"),
        dashActionLabel: document.getElementById("dashActionLabel"),
        dashCooldownBar: document.getElementById("dashCooldownBar"),
        dashModeBtn: document.getElementById("dashModeBtn"),
        dashSourceBtn: document.getElementById("dashSourceBtn"),
        dashKeyBtn: document.getElementById("dashKeyBtn"),
        dpadDashBtn: document.getElementById("dpadDashBtn"),
        dpadUpBtn: document.getElementById("dpadUpBtn"),
        dpadDownBtn: document.getElementById("dpadDownBtn"),
        dpadLeftBtn: document.getElementById("dpadLeftBtn"),
        dpadRightBtn: document.getElementById("dpadRightBtn"),
        sectorCodePill: document.getElementById("sectorCodePill"),
        levelTitle: document.getElementById("levelTitle"),
        levelDescription: document.getElementById("levelDescription"),
        objectiveSummaryText: document.getElementById("objectiveSummaryText"),
        metricGrid: document.getElementById("metricGrid"),
        metricGeysers: document.getElementById("metricGeysers"),
        metricCycle: document.getElementById("metricCycle"),
        metricCritical: document.getElementById("metricCritical"),
        metricRigs: document.getElementById("metricRigs"),
        metricSprings: document.getElementById("metricSprings"),
        // Overlays
        stateOverlayLayer: document.getElementById("stateOverlayLayer"),
        panelLoading: document.getElementById("panelLoading"),
        panelMainMenu: document.getElementById("panelMainMenu"),
        panelInstructions: document.getElementById("panelInstructions"),
        panelLevelSelect: document.getElementById("panelLevelSelect"),
        panelReady: document.getElementById("panelReady"),
        panelPaused: document.getElementById("panelPaused"),
        panelLevelComplete: document.getElementById("panelLevelComplete"),
        panelFinalVictory: document.getElementById("panelFinalVictory"),
        panelGameOver: document.getElementById("panelGameOver"),
        levelCardsGrid: document.getElementById("levelCardsGrid"),
        mainProgressSummary: document.getElementById("mainProgressSummary"),
        mainStartBtn: document.getElementById("mainStartBtn"),
        mainLevelsBtn: document.getElementById("mainLevelsBtn"),
        mainInstructionsBtn: document.getElementById("mainInstructionsBtn"),
        mainResetProgressBtn: document.getElementById("mainResetProgressBtn"),
        mainResetConfirmBox: document.getElementById("mainResetConfirmBox"),
        mainResetConfirmYesBtn: document.getElementById("mainResetConfirmYesBtn"),
        mainResetConfirmCancelBtn: document.getElementById("mainResetConfirmCancelBtn"),
        instructionsBackBtn: document.getElementById("instructionsBackBtn"),
        instructionsPlayBtn: document.getElementById("instructionsPlayBtn"),
        instructionsLevelsBtn: document.getElementById("instructionsLevelsBtn"),
        levelSelectProgressPill: document.getElementById("levelSelectProgressPill"),
        levelSelectResetBtn: document.getElementById("levelSelectResetBtn"),
        levelSelectResetConfirmBox: document.getElementById("levelSelectResetConfirmBox"),
        levelSelectResetYesBtn: document.getElementById("levelSelectResetYesBtn"),
        levelSelectResetCancelBtn: document.getElementById("levelSelectResetCancelBtn"),
        levelSelectBackBtn: document.getElementById("levelSelectBackBtn"),
        readySectorPill: document.getElementById("readySectorPill"),
        readyLevelTitle: document.getElementById("readyLevelTitle"),
        readyObjectiveDesc: document.getElementById("readyObjectiveDesc"),
        readyGridStat: document.getElementById("readyGridStat"),
        readyTargetStat: document.getElementById("readyTargetStat"),
        readyBatteryStat: document.getElementById("readyBatteryStat"),
        readyEruptionStat: document.getElementById("readyEruptionStat"),
        readyStartBtn: document.getElementById("readyStartBtn"),
        readyLevelsBtn: document.getElementById("readyLevelsBtn"),
        pausedLevelTitle: document.getElementById("pausedLevelTitle"),
        pausedResumeBtn: document.getElementById("pausedResumeBtn"),
        pausedRestartBtn: document.getElementById("pausedRestartBtn"),
        pausedLevelsBtn: document.getElementById("pausedLevelsBtn"),
        pausedMenuBtn: document.getElementById("pausedMenuBtn"),
        completeLevelTitle: document.getElementById("completeLevelTitle"),
        completeSummaryText: document.getElementById("completeSummaryText"),
        completeCapturedStat: document.getElementById("completeCapturedStat"),
        completeAccuracyStat: document.getElementById("completeAccuracyStat"),
        completeTimeStat: document.getElementById("completeTimeStat"),
        completeBatteryStat: document.getElementById("completeBatteryStat"),
        completeNextBtn: document.getElementById("completeNextBtn"),
        completeReplayBtn: document.getElementById("completeReplayBtn"),
        completeLevelsBtn: document.getElementById("completeLevelsBtn"),
        finalSummaryText: document.getElementById("finalSummaryText"),
        finalSectorStat: document.getElementById("finalSectorStat"),
        finalAccuracyStat: document.getElementById("finalAccuracyStat"),
        finalTimeStat: document.getElementById("finalTimeStat"),
        finalNodesStat: document.getElementById("finalNodesStat"),
        finalReplayBtn: document.getElementById("finalReplayBtn"),
        finalLevelsBtn: document.getElementById("finalLevelsBtn"),
        finalMenuBtn: document.getElementById("finalMenuBtn"),
        gameOverTitle: document.getElementById("gameOverTitle"),
        gameOverReason: document.getElementById("gameOverReason"),
        gameOverSectorStat: document.getElementById("gameOverSectorStat"),
        gameOverCapturedStat: document.getElementById("gameOverCapturedStat"),
        gameOverPressureStat: document.getElementById("gameOverPressureStat"),
        gameOverEruptionsStat: document.getElementById("gameOverEruptionsStat"),
        gameOverRetryBtn: document.getElementById("gameOverRetryBtn"),
        gameOverLevelsBtn: document.getElementById("gameOverLevelsBtn"),
        gameOverMenuBtn: document.getElementById("gameOverMenuBtn"),
      };
    }

    bind(levels) {
      this._renderLevelCards(levels, 0);

      // Header navigation & mission state controls
      this.el.menuNavBtn.addEventListener("click", () => this.engine.openMainMenu());
      this.el.levelSelectNavBtn.addEventListener("click", () => this.engine.openLevelSelection());
      this.el.pauseResumeBtn.addEventListener("click", () => {
        if (this.engine.stateManager.is(GAME_STATES.PLAYING)) {
          this.engine.pauseGame();
        } else if (this.engine.stateManager.is(GAME_STATES.PAUSED)) {
          this.engine.resumeGame();
        }
      });
      this.el.restartBtn.addEventListener("click", () => this.engine.restartLevel());
      this.el.completeTriggerBtn.addEventListener("click", () => this.engine.completeLevel());
      this.el.gameOverTriggerBtn.addEventListener("click", () =>
        this.engine.triggerGameOver("Thermal containment overload triggered.")
      );

      // Layer toggles
      this.el.toggleGridBtn.addEventListener("click", () => {
        this._syncToggleBtn(this.el.toggleGridBtn, this.engine.toggleOption("showGrid"));
      });
      this.el.toggleBoundsBtn.addEventListener("click", () => {
        this._syncToggleBtn(this.el.toggleBoundsBtn, this.engine.toggleOption("showBoundaries"));
      });
      this.el.toggleWarningsBtn.addEventListener("click", () => {
        this._syncToggleBtn(this.el.toggleWarningsBtn, this.engine.toggleOption("showWarnings"));
      });
      this.el.toggleAudioBtn.addEventListener("click", () => {
        const muted = this.engine.audio.toggleMute();
        this.el.toggleAudioBtn.classList.toggle("active", !muted);
        this.el.toggleAudioBtn.setAttribute("aria-pressed", String(!muted));
        this.el.toggleAudioBtn.textContent = muted ? "Audio: Muted" : "Audio: Active";
      });
      if (this.el.audioVolumeSlider && this.el.audioVolumeVal) {
        this.el.audioVolumeSlider.addEventListener("input", (e) => {
          const valPct = Number(e.target.value);
          this.engine.audio.setVolume(valPct);
          this.el.audioVolumeVal.textContent = `${Math.round(valPct)}%`;
          if (valPct > 0 && this.engine.audio.muted) {
            this.el.toggleAudioBtn.click();
          }
        });
      }
      this.el.resetViewBtn.addEventListener("click", () => this.engine.resetCamera());

      // Main menu overlay, Instructions & Reset Progress
      this.el.mainStartBtn.addEventListener("click", () => this.engine.playFromMenu());
      this.el.mainLevelsBtn.addEventListener("click", () => this.engine.openLevelSelection());
      if (this.el.mainInstructionsBtn) {
        this.el.mainInstructionsBtn.addEventListener("click", () => this.showInstructions(true));
      }
      if (this.el.mainResetProgressBtn && this.el.mainResetConfirmBox) {
        this.el.mainResetProgressBtn.addEventListener("click", () => {
          this.el.mainResetConfirmBox.classList.remove("hidden");
        });
      }
      if (this.el.mainResetConfirmYesBtn) {
        this.el.mainResetConfirmYesBtn.addEventListener("click", () => {
          this.engine.resetSavedProgress();
          if (this.el.mainResetConfirmBox) {
            this.el.mainResetConfirmBox.classList.add("hidden");
          }
        });
      }
      if (this.el.mainResetConfirmCancelBtn && this.el.mainResetConfirmBox) {
        this.el.mainResetConfirmCancelBtn.addEventListener("click", () => {
          this.el.mainResetConfirmBox.classList.add("hidden");
        });
      }

      // Instructions panel
      if (this.el.instructionsBackBtn) {
        this.el.instructionsBackBtn.addEventListener("click", () => this.showInstructions(false));
      }
      if (this.el.instructionsPlayBtn) {
        this.el.instructionsPlayBtn.addEventListener("click", () => this.engine.playFromMenu());
      }
      if (this.el.instructionsLevelsBtn) {
        this.el.instructionsLevelsBtn.addEventListener("click", () =>
          this.engine.openLevelSelection()
        );
      }

      // Level selection overlay & Reset Progress
      this.el.levelSelectBackBtn.addEventListener("click", () => this.engine.openMainMenu());
      if (this.el.levelSelectResetBtn && this.el.levelSelectResetConfirmBox) {
        this.el.levelSelectResetBtn.addEventListener("click", () => {
          this.el.levelSelectResetConfirmBox.classList.remove("hidden");
        });
      }
      if (this.el.levelSelectResetYesBtn) {
        this.el.levelSelectResetYesBtn.addEventListener("click", () => {
          this.engine.resetSavedProgress();
          if (this.el.levelSelectResetConfirmBox) {
            this.el.levelSelectResetConfirmBox.classList.add("hidden");
          }
        });
      }
      if (this.el.levelSelectResetCancelBtn && this.el.levelSelectResetConfirmBox) {
        this.el.levelSelectResetCancelBtn.addEventListener("click", () => {
          this.el.levelSelectResetConfirmBox.classList.add("hidden");
        });
      }

      // Ready overlay
      this.el.readyStartBtn.addEventListener("click", () =>
        this.engine.startLevel(this.engine.currentLevelIndex)
      );
      this.el.readyLevelsBtn.addEventListener("click", () => this.engine.openLevelSelection());

      // Paused overlay
      this.el.pausedResumeBtn.addEventListener("click", () => this.engine.resumeGame());
      this.el.pausedRestartBtn.addEventListener("click", () => this.engine.restartLevel());
      this.el.pausedLevelsBtn.addEventListener("click", () => this.engine.openLevelSelection());
      this.el.pausedMenuBtn.addEventListener("click", () => this.engine.openMainMenu());

      // Level complete overlay
      this.el.completeNextBtn.addEventListener("click", () => {
        const nextIdx = Math.min(this.engine.levels.getCount() - 1, this.engine.currentLevelIndex + 1);
        this.engine.prepareLevel(nextIdx);
      });
      this.el.completeReplayBtn.addEventListener("click", () => this.engine.restartLevel());
      this.el.completeLevelsBtn.addEventListener("click", () => this.engine.openLevelSelection());

      // Final championship victory screen (Level 10)
      if (this.el.finalReplayBtn) {
        this.el.finalReplayBtn.addEventListener("click", () => this.engine.restartLevel());
      }
      if (this.el.finalLevelsBtn) {
        this.el.finalLevelsBtn.addEventListener("click", () => this.engine.openLevelSelection());
      }
      if (this.el.finalMenuBtn) {
        this.el.finalMenuBtn.addEventListener("click", () => this.engine.openMainMenu());
      }

      // Game over overlay
      this.el.gameOverRetryBtn.addEventListener("click", () => this.engine.restartLevel());
      this.el.gameOverLevelsBtn.addEventListener("click", () => this.engine.openLevelSelection());
      this.el.gameOverMenuBtn.addEventListener("click", () => this.engine.openMainMenu());

      // On-screen 4-way mouse D-pad & Dash controls
      this.el.dashActionBtn.addEventListener("click", () => this.engine.triggerDashBurst());
      this.el.dashModeBtn.addEventListener("click", () => this.engine.toggleDashMode());
      this.el.dashSourceBtn.addEventListener("click", () => this.engine.toggleDashBattery());
      this.el.dashKeyBtn.addEventListener("click", () => this.engine.cycleDashKey());
      this.el.batteryAWidget.addEventListener("click", () => this.engine.selectDashBattery("A"));
      this.el.batteryBWidget.addEventListener("click", () => this.engine.selectDashBattery("B"));
      this.el.dpadDashBtn.addEventListener("click", () => this.engine.triggerDashBurst());
      this.el.dpadUpBtn.addEventListener("click", () =>
        this.engine.moveRigDirection(CARDINAL_DIRS.UP)
      );
      this.el.dpadDownBtn.addEventListener("click", () =>
        this.engine.moveRigDirection(CARDINAL_DIRS.DOWN)
      );
      this.el.dpadLeftBtn.addEventListener("click", () =>
        this.engine.moveRigDirection(CARDINAL_DIRS.LEFT)
      );
      this.el.dpadRightBtn.addEventListener("click", () =>
        this.engine.moveRigDirection(CARDINAL_DIRS.RIGHT)
      );

      if (this.el.tutorialToggleBtn && this.el.tutorialBody) {
        this.el.tutorialToggleBtn.addEventListener("click", () => {
          const collapsed = this.el.tutorialBody.classList.toggle("hidden");
          this.el.tutorialToggleBtn.textContent = collapsed ? "Show Guide" : "Hide Guide";
        });
      }
    }

    showInstructions(visible) {
      if (!this.el.panelMainMenu || !this.el.panelInstructions) return;
      if (visible) {
        this.el.panelMainMenu.classList.add("hidden");
        this.el.panelInstructions.classList.remove("hidden");
      } else {
        this.el.panelInstructions.classList.add("hidden");
        this.el.panelMainMenu.classList.remove("hidden");
      }
    }

    _syncProgressDisplays() {
      const pm = this.engine.progress;
      if (!pm) return;
      const done = pm.completedLevels.length;
      const total = pm.totalLevels;
      const resumeLvl = pm.unlockedLevel;

      if (this.el.mainProgressSummary) {
        this.el.mainProgressSummary.innerHTML = `Progress: <strong>${done} / ${total}</strong> Completed &bull; Highest Unlocked: <strong>Level ${resumeLvl}</strong>`;
      }
      if (this.el.mainStartBtn) {
        this.el.mainStartBtn.textContent =
          resumeLvl > 1 ? `Play (Level ${resumeLvl})` : "Play (Level 1)";
      }
      if (this.el.levelSelectProgressPill) {
        this.el.levelSelectProgressPill.textContent = `${pm.unlockedLevel} / ${total} UNLOCKED • ${done} DONE`;
      }
    }

    _renderLevelCards(levels, selectedIndex) {
      this._syncProgressDisplays();
      const pm = this.engine.progress;
      this.el.levelCardsGrid.innerHTML = "";
      levels.forEach((bp, idx) => {
        const unlocked = pm ? pm.isUnlocked(bp.id) : bp.id === 1;
        const completed = pm ? pm.isCompleted(bp.id) : false;
        const statusCls = completed ? "completed" : unlocked ? "unlocked" : "locked";
        const statusText = completed ? "✓ Completed" : unlocked ? "Unlocked" : "Locked";

        const btn = document.createElement("button");
        btn.type = "button";
        btn.disabled = !unlocked;
        btn.setAttribute("aria-disabled", String(!unlocked));
        btn.className = `level-card${idx === selectedIndex ? " selected" : ""}${
          completed ? " completed" : !unlocked ? " locked" : ""
        }`;
        btn.dataset.levelIndex = String(idx);
        const actionLine = completed
          ? "Replay Sector"
          : unlocked
          ? "Play Sector"
          : `Complete Level ${bp.id - 1} to unlock`;
        btn.innerHTML = `
          <div class="level-card-top">
            <span class="pill">${bp.code}</span>
            <span class="status-pill ${statusCls}">${statusText}</span>
          </div>
          <div class="level-card-title">${bp.id}. ${bp.name}</div>
          <div class="level-card-meta">Target: ${bp.objective.targetAreaSqMeters.toFixed(0)} m² &bull; ${bp.gridConfig.cols}×${bp.gridConfig.rows} &bull; ${actionLine}</div>
        `;
        if (unlocked) {
          btn.addEventListener("click", () => this.engine.prepareLevel(idx));
        }
        this.el.levelCardsGrid.appendChild(btn);
      });
    }

    _syncToggleBtn(btn, active) {
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    }

    syncStateUI(state, levelState, index, total) {
      this.el.stateBadgeText.textContent = state;
      this.el.statePulseDot.className = "pulse-dot";
      if (state === GAME_STATES.PAUSED) this.el.statePulseDot.classList.add("paused");
      if (state === GAME_STATES.GAME_OVER) this.el.statePulseDot.classList.add("danger");

      const canPause = state === GAME_STATES.PLAYING || state === GAME_STATES.PAUSED;
      const canRestart =
        state === GAME_STATES.PLAYING ||
        state === GAME_STATES.PAUSED ||
        state === GAME_STATES.LEVEL_COMPLETE ||
        state === GAME_STATES.GAME_OVER;
      const isPlaying = state === GAME_STATES.PLAYING;

      this.el.pauseResumeBtn.disabled = !canPause;
      this.el.pauseResumeBtn.textContent = state === GAME_STATES.PAUSED ? "Resume" : "Pause";
      this.el.restartBtn.disabled = !canRestart;
      this.el.completeTriggerBtn.disabled = !isPlaying;
      this.el.gameOverTriggerBtn.disabled = !isPlaying;
      this.el.rigDpad.classList.toggle("hidden", !isPlaying);

      // Hide all overlay panels first
      const panels = [
        this.el.panelLoading,
        this.el.panelMainMenu,
        this.el.panelInstructions,
        this.el.panelLevelSelect,
        this.el.panelReady,
        this.el.panelPaused,
        this.el.panelLevelComplete,
        this.el.panelFinalVictory,
        this.el.panelGameOver,
      ];
      panels.forEach((p) => p && p.classList.add("hidden"));
      if (this.el.mainResetConfirmBox) this.el.mainResetConfirmBox.classList.add("hidden");
      if (this.el.levelSelectResetConfirmBox) {
        this.el.levelSelectResetConfirmBox.classList.add("hidden");
      }

      const showOverlay = state !== GAME_STATES.PLAYING;
      this.el.stateOverlayLayer.classList.toggle("inactive", !showOverlay);

      if (this.el.tutorialPanel) {
        const showTutorial = Boolean(
          state === GAME_STATES.PLAYING && levelState && levelState.blueprint.id === 1
        );
        this.el.tutorialPanel.classList.toggle("hidden", !showTutorial);
      }

      if (state === GAME_STATES.LOADING) {
        this.el.panelLoading.classList.remove("hidden");
      } else if (state === GAME_STATES.MAIN_MENU) {
        this._syncProgressDisplays();
        this.el.panelMainMenu.classList.remove("hidden");
      } else if (state === GAME_STATES.LEVEL_SELECTION) {
        this._renderLevelCards(this.engine.levels.getAll(), index);
        this.el.panelLevelSelect.classList.remove("hidden");
      } else if (state === GAME_STATES.READY && levelState) {
        const bp = levelState.blueprint;
        this.el.readySectorPill.textContent = `${bp.code} • READY`;
        this.el.readyLevelTitle.textContent = `${bp.id}. ${bp.name}`;
        this.el.readyObjectiveDesc.textContent = bp.objective.summary;
        this.el.readyGridStat.textContent = `${bp.gridConfig.cols} × ${bp.gridConfig.rows}`;
        this.el.readyTargetStat.textContent = `${bp.objective.targetAreaSqMeters.toFixed(1)} m²`;
        this.el.readyBatteryStat.textContent = `${bp.batteryConfig.initialA}/${bp.batteryConfig.maxA} & ${bp.batteryConfig.initialB}/${bp.batteryConfig.maxB}`;
        this.el.readyEruptionStat.textContent = bp.eruptionConfig.eruptionsDisabled
          ? "Calm (Tutorial)"
          : `${bp.geyserLocations.length} / ${bp.eruptionConfig.cycleSeconds}s`;
        this.el.panelReady.classList.remove("hidden");
      } else if (state === GAME_STATES.PAUSED && levelState) {
        this.el.pausedLevelTitle.textContent = `${levelState.blueprint.code}: ${levelState.blueprint.name}`;
        this.el.panelPaused.classList.remove("hidden");
      } else if (state === GAME_STATES.LEVEL_COMPLETE && levelState) {
        const bp = levelState.blueprint;
        const gp = levelState.gameplay;
        if (bp.id === 10 && this.el.panelFinalVictory) {
          this.el.finalSummaryText.textContent =
            gp.outcomeReason ||
            "All 10 geothermal sectors mastered! Full basin network stabilized with exact area precision.";
          this.el.finalSectorStat.textContent = `${bp.code} (${gp.capturedArea.toFixed(1)} m²)`;
          this.el.finalAccuracyStat.textContent = `${Math.round(gp.captureAccuracy)}%`;
          this.el.finalTimeStat.textContent = formatTime(gp.elapsedSeconds);
          this.el.finalNodesStat.textContent = `${gp.completedNodesCount}/${gp.totalNodesCount} Secured`;
          this.el.panelFinalVictory.classList.remove("hidden");
        } else {
          this.el.completeLevelTitle.textContent = `${bp.name} Complete`;
          this.el.completeSummaryText.textContent =
            gp.outcomeReason || `Sector ${bp.code} surveyed successfully.`;
          this.el.completeCapturedStat.textContent = `${gp.capturedArea.toFixed(1)} / ${gp.targetArea.toFixed(1)} m²`;
          this.el.completeAccuracyStat.textContent = `${Math.round(gp.captureAccuracy)}%`;
          this.el.completeTimeStat.textContent = formatTime(gp.elapsedSeconds);
          this.el.completeBatteryStat.textContent = `${Math.round(gp.batteryA)}/${gp.maxBatteryA} & ${Math.round(gp.batteryB)}/${gp.maxBatteryB}`;
          this.el.completeNextBtn.disabled = index >= total - 1;
          this.el.completeNextBtn.textContent = index >= total - 1 ? "All 10 Complete" : "Next Level";
          this.el.panelLevelComplete.classList.remove("hidden");
        }
      } else if (state === GAME_STATES.GAME_OVER && levelState) {
        const bp = levelState.blueprint;
        const gp = levelState.gameplay;
        this.el.gameOverTitle.textContent = `${bp.code} Failed`;
        this.el.gameOverReason.textContent =
          gp.outcomeReason || "Geothermal pressure exceeded safe containment parameters.";
        this.el.gameOverSectorStat.textContent = `${bp.id}/10 (${bp.code})`;
        this.el.gameOverCapturedStat.textContent = `${gp.capturedArea.toFixed(1)} m²`;
        this.el.gameOverPressureStat.textContent = `${Math.round(gp.peakPressureObserved)} kPa`;
        this.el.gameOverEruptionsStat.textContent = String(gp.eruptionCount);
        this.el.panelGameOver.classList.remove("hidden");
      }
    }

    updateLevelMetadata(index, total, levelState) {
      const bp = levelState.blueprint;
      this.el.levelIndexPill.textContent = `LVL ${String(bp.id).padStart(2, "0")}/${String(total).padStart(2, "0")}`;
      this.el.hudLevelName.textContent = bp.name;
      this.el.sectorCodePill.textContent = bp.code;
      this.el.levelTitle.textContent = bp.name;
      this.el.levelDescription.textContent = bp.description;
      this.el.objectiveSummaryText.textContent = bp.objective.summary;
      this.el.sectorStatusText.textContent = `${bp.code} • ${bp.name}`;

      this.el.metricGrid.textContent = `${bp.gridConfig.cols} × ${bp.gridConfig.rows}`;
      this.el.metricGeysers.textContent = String(levelState.geysers.length);
      this.el.metricCycle.textContent = bp.eruptionConfig.eruptionsDisabled
        ? "Calm"
        : `${bp.eruptionConfig.cycleSeconds}s`;
      this.el.metricCritical.textContent = `${bp.eruptionConfig.criticalThresholdKpa} kPa`;
      this.el.metricRigs.textContent = String(levelState.rigs.length);
      this.el.metricSprings.textContent = String(levelState.hotSprings.length);

      this.updateLiveGameplayHUD(levelState);
    }

    updateLiveGameplayHUD(levelState) {
      if (!levelState) return;
      const gp = levelState.gameplay;
      gp.remainingArea = Math.max(0, gp.targetArea - gp.capturedArea);
      const pct = Math.min(100, Math.round((gp.capturedArea / Math.max(1, gp.targetArea)) * 100));

      this.el.hudCapturedArea.textContent = `${gp.capturedArea.toFixed(1)} m²`;
      this.el.hudTargetArea.textContent = `${gp.targetArea.toFixed(1)} m²`;
      this.el.hudRemainingArea.textContent = `${gp.remainingArea.toFixed(1)} m²`;
      this.el.hudCaptureAccuracy.textContent = `${Math.round(gp.captureAccuracy)}%`;
      this.el.hudCapturedPct.textContent = `${pct}%`;
      this.el.territoryBar.style.width = `${pct}%`;

      // Multi-node territory objectives (Level 2+: Twin Vent Basin, etc.)
      const nodes = levelState.nodeObjectives || [];
      if (this.el.hudNodesStatus) {
        if (nodes.length > 0) {
          this.el.hudNodesStatus.classList.remove("hidden");
          const doneCount = nodes.filter((n) => n.completed).length;
          this.el.hudNodesStatus.textContent = `Nodes ${doneCount}/${nodes.length}`;
          this.el.hudNodesStatus.classList.toggle("all-done", doneCount === nodes.length);
        } else {
          this.el.hudNodesStatus.classList.add("hidden");
        }
      }
      if (this.el.nodeObjectivesBox && this.el.nodeObjectivesList) {
        if (nodes.length > 0) {
          this.el.nodeObjectivesBox.classList.remove("hidden");
          this.el.nodeObjectivesList.innerHTML = nodes
            .map((n) => {
              const nPct = Math.min(100, Math.round((n.capturedArea / Math.max(1, n.targetAreaSqMeters)) * 100));
              const fillColor = n.completed ? "#34d399" : n.color || "#38bdf8";
              return `
                <li class="node-obj-item${n.completed ? " completed" : ""}">
                  <div class="node-obj-top">
                    <span>${n.completed ? "✓ " : ""}${n.name}</span>
                    <span class="node-obj-stat">${n.capturedArea.toFixed(1)} / ${n.targetAreaSqMeters.toFixed(1)} m²</span>
                  </div>
                  <div class="node-obj-track">
                    <div class="node-obj-fill" style="width: ${nPct}%; background: ${fillColor};"></div>
                  </div>
                </li>
              `;
            })
            .join("");
        } else {
          this.el.nodeObjectivesBox.classList.add("hidden");
          this.el.nodeObjectivesList.innerHTML = "";
        }
      }

      const bc = levelState.blueprint.batteryConfig;
      this._syncBatteryGauge(
        gp.batteryA,
        gp.maxBatteryA,
        bc.lowThresholdPct,
        this.el.batteryAWidget,
        this.el.hudBatteryAVal,
        this.el.hudBatteryAPct,
        this.el.batteryABar,
        this.el.hudBatteryAAlert,
        "battery-a-fill"
      );
      this._syncBatteryGauge(
        gp.batteryB,
        gp.maxBatteryB,
        bc.lowThresholdPct,
        this.el.batteryBWidget,
        this.el.hudBatteryBVal,
        this.el.hudBatteryBPct,
        this.el.batteryBBar,
        this.el.hudBatteryBAlert,
        "battery-b-fill"
      );

      // Sync Selected Dash Battery, Dash Mode, Cooldown, & Keybinding indicators
      const selBat = gp.selectedDashBattery === "A" ? "A" : "B";
      this.el.batteryAWidget.classList.toggle("dash-selected", selBat === "A");
      this.el.batteryBWidget.classList.toggle("dash-selected", selBat === "B");
      this.el.hudBatteryASrcTag.classList.toggle("hidden", selBat !== "A");
      this.el.hudBatteryBSrcTag.classList.toggle("hidden", selBat !== "B");
      if (this.el.dashSourceBtn) {
        this.el.dashSourceBtn.textContent = `Bat ${selBat}`;
      }
      if (this.el.dashKeyBtn) {
        this.el.dashKeyBtn.textContent = `Key: ${this.engine.getDashKeyLabel()}`;
      }

      const canDash = this.engine.playerRig.canAffordDash(levelState);
      const dashActive = this.engine.playerRig.isDashRequested();
      const cdLeft = this.engine.playerRig.dashCooldownTimer;
      const cdMax = Math.max(0.1, this.engine.playerRig.dashCooldownMax);
      const onCooldown = cdLeft > 0;

      const dashCostNow = this.engine.playerRig.getDashCost(levelState);
      if (this.el.hudDashCooldown) {
        this.el.hudDashCooldown.textContent = onCooldown ? `${cdLeft.toFixed(1)}s` : "Ready";
        this.el.hudDashCooldown.className = onCooldown ? "dash-cd-wait" : "dash-cd-ready";
      }
      if (this.el.hudDashBatCost) {
        this.el.hudDashBatCost.textContent = `Cost: ${dashCostNow} ${selBat}`;
      }

      if (this.el.dashActionBtn && this.el.dashActionLabel && this.el.dashCooldownBar) {
        this.el.dashActionBtn.classList.toggle("cooldown", onCooldown);
        this.el.dashActionBtn.classList.toggle("depleted", !canDash);
        const cdPct = onCooldown ? Math.max(0, Math.min(100, (1 - cdLeft / cdMax) * 100)) : 100;
        this.el.dashCooldownBar.style.width = `${cdPct.toFixed(0)}%`;
        this.el.dashActionLabel.textContent = !canDash
          ? `DASH ⚡ LOW BAT ${selBat}`
          : onCooldown
          ? `COOLDOWN ${cdLeft.toFixed(1)}s`
          : `DASH ⚡ (-${dashCostNow} ${selBat})`;
      }

      if (this.el.dashModeBtn) {
        this.el.dashModeBtn.classList.toggle("active", dashActive && canDash);
        this.el.dashModeBtn.classList.toggle("depleted", !canDash);
        this.el.dashModeBtn.setAttribute("aria-pressed", String(dashActive));
        this.el.dashModeBtn.textContent = !canDash
          ? "Mode: Normal (Low)"
          : dashActive
          ? "Mode: Dash ⚡"
          : "Mode: Normal";
      }
      if (this.el.dpadDashBtn) {
        this.el.dpadDashBtn.classList.toggle("disabled-dash", !canDash || onCooldown);
      }

      const kpa = Math.round(gp.eruptionPressure);
      const pPct = Math.max(0, Math.min(100, (kpa / ENGINE_CONFIG.maxPressureKpa) * 100));
      this.el.hudPressureVal.textContent = `${kpa} kPa`;
      this.el.pressureBar.style.width = `${pPct.toFixed(1)}%`;

      // Update 5-phase Eruption Pressure status badge & warning countdown timer
      const ec = levelState.blueprint.eruptionConfig;
      const phase = gp.eruptionPhase || ERUPTION_PHASES.CALM;
      if (this.el.hudEruptionPhase && this.el.hudWarningTimer && this.el.pressureWidget) {
        this.el.hudEruptionPhase.classList.remove("calm", "building", "warning", "erupting", "recovery");
        this.el.pressureWidget.classList.remove("phase-warning", "phase-erupting");

        if (ec.eruptionsDisabled) {
          this.el.hudEruptionPhase.textContent = "Calm (Tutorial)";
          this.el.hudEruptionPhase.classList.add("calm");
          this.el.hudWarningTimer.textContent = "No Hazards";
          this.el.hudWarningTimer.classList.remove("urgent");
        } else {
          this.el.hudEruptionPhase.textContent = phase;
          let timerLabel = "";
          if (phase === ERUPTION_PHASES.CALM) {
            this.el.hudEruptionPhase.classList.add("calm");
            timerLabel = `Warn ${(gp.warningCountdownSeconds - ec.warningSeconds).toFixed(1)}s`;
          } else if (phase === ERUPTION_PHASES.BUILDING) {
            this.el.hudEruptionPhase.classList.add("building");
            timerLabel = `Erupt ${gp.warningCountdownSeconds.toFixed(1)}s`;
          } else if (phase === ERUPTION_PHASES.WARNING) {
            this.el.hudEruptionPhase.classList.add("warning");
            this.el.pressureWidget.classList.add("phase-warning");
            timerLabel = `ERUPT IN ${gp.warningCountdownSeconds.toFixed(1)}s`;
          } else if (phase === ERUPTION_PHASES.ERUPTING) {
            this.el.hudEruptionPhase.classList.add("erupting");
            this.el.pressureWidget.classList.add("phase-erupting");
            timerLabel = `ACTIVE ${gp.phaseRemainingSeconds.toFixed(1)}s`;
          } else {
            this.el.hudEruptionPhase.classList.add("recovery");
            timerLabel = `Calm ${gp.phaseRemainingSeconds.toFixed(1)}s`;
          }
          this.el.hudWarningTimer.textContent = timerLabel;
          this.el.hudWarningTimer.classList.toggle(
            "urgent",
            phase === ERUPTION_PHASES.WARNING || phase === ERUPTION_PHASES.ERUPTING
          );
        }
      }

      // Sync Current Geyser Status summary in primary HUD strip
      if (this.el.hudGeyserStatus) {
        const geysers = levelState.geysers || [];
        const eruptCount = geysers.filter((g) => g.state === "erupting").length;
        const warnCount = geysers.filter((g) => g.state === "warning").length;
        this.el.hudGeyserStatus.className = "";
        if (ec.eruptionsDisabled) {
          this.el.hudGeyserStatus.textContent = `${geysers.length} Calm`;
        } else if (eruptCount > 0) {
          this.el.hudGeyserStatus.textContent = `${eruptCount}/${geysers.length} Erupting`;
          this.el.hudGeyserStatus.className = "geyser-status-erupt";
        } else if (warnCount > 0) {
          this.el.hudGeyserStatus.textContent = `${warnCount}/${geysers.length} Warning`;
          this.el.hudGeyserStatus.className = "geyser-status-warn";
        } else {
          this.el.hudGeyserStatus.textContent = `${geysers.length} Calm`;
        }
      }
      if (this.el.hudCriticalVal) {
        this.el.hudCriticalVal.textContent = `${ec.criticalThresholdKpa} kPa`;
      }

      // Sync Level 1 Calm Basin tutorial checklist steps
      if (levelState.blueprint.id === 1 && gp.tutorialProgress) {
        this._syncTutorialStep(this.el.tutStepMove, gp.tutorialProgress.moved);
        this._syncTutorialStep(this.el.tutStepTrace, gp.tutorialProgress.traced);
        this._syncTutorialStep(this.el.tutStepClose, gp.tutorialProgress.closed);
        this._syncTutorialStep(this.el.tutStepBattery, true);
      }

      this.el.hudTimerText.textContent = formatTime(gp.elapsedSeconds);
      this.el.hudEruptionCount.textContent = String(gp.eruptionCount);
    }

    _syncTutorialStep(el, done) {
      if (!el) return;
      el.classList.toggle("completed", Boolean(done));
      const check = el.querySelector(".tut-check");
      if (check) {
        check.textContent = done ? "✓" : "○";
      }
    }

    _syncBatteryGauge(val, max, lowThresholdPct, widgetEl, valEl, pctEl, barEl, alertEl, baseFillClass) {
      const safeMax = Math.max(1, max || 100);
      const clamped = Math.max(0, Math.min(safeMax, val));
      const pct = Math.round((clamped / safeMax) * 100);
      const isEmpty = clamped < 1;
      const isLow = !isEmpty && pct <= (lowThresholdPct || 25);
      const wasLowOrEmpty =
        widgetEl.classList.contains("battery-low") ||
        widgetEl.classList.contains("battery-empty");

      valEl.textContent = `${Math.round(clamped)} / ${safeMax}`;
      pctEl.textContent = `${pct}%`;
      barEl.style.width = `${pct}%`;
      barEl.className = `meter-fill ${baseFillClass}${isEmpty ? " empty" : isLow ? " low" : ""}`;

      widgetEl.classList.toggle("battery-low", isLow);
      widgetEl.classList.toggle("battery-empty", isEmpty);

      if ((isLow || isEmpty) && !wasLowOrEmpty && this.engine.stateManager.is(GAME_STATES.PLAYING)) {
        this.engine.audio.playBatteryWarning();
      }

      if (isEmpty) {
        alertEl.textContent = "EMPTY";
        alertEl.className = "battery-badge empty";
      } else if (isLow) {
        alertEl.textContent = "LOW";
        alertEl.className = "battery-badge";
      } else {
        alertEl.className = "battery-badge hidden";
      }
    }

    flashBatteryDrain(which) {
      const widget = which === "A" ? this.el.batteryAWidget : this.el.batteryBWidget;
      if (!widget) return;
      widget.classList.remove("draining");
      void widget.offsetWidth;
      widget.classList.add("draining");
    }

    updateHover(tile) {
      if (!tile) {
        this.el.hoverTileText.textContent = "--,--";
        this.el.hoverTerrainText.textContent = "Outside Grid";
        this.el.hoverCellStateText.textContent = "--";
        return;
      }
      const spec = TERRAIN_TYPES[tile.type];
      this.el.hoverTileText.textContent = `${tile.x},${tile.y}`;
      this.el.hoverTerrainText.textContent = spec ? spec.label : tile.type;
      this.el.hoverCellStateText.textContent = tile.state;
    }

    showTraceFeedback(message, type = "success") {
      if (!this.el.traceFeedbackBanner) return;
      this.el.traceFeedbackBanner.textContent = message;
      this.el.traceFeedbackBanner.className = `trace-feedback ${type}`;
      clearTimeout(this._feedbackHideTimer);
      this._feedbackHideTimer = setTimeout(() => {
        this.clearTraceFeedback();
      }, 4200);
    }

    clearTraceFeedback() {
      if (!this.el.traceFeedbackBanner) return;
      clearTimeout(this._feedbackHideTimer);
      this.el.traceFeedbackBanner.className = "trace-feedback hidden";
      this.el.traceFeedbackBanner.textContent = "";
    }
  }

  /* =========================================================================
   * 10. Game Engine & Centralized Lifecycle Functions
   * ========================================================================= */
  const CONFIGURABLE_DASH_KEYS = Object.freeze([
    { code: "Space", label: "Space" },
    { code: "KeyQ", label: "Q" },
    { code: "KeyE", label: "E" },
    { code: "KeyF", label: "F" },
  ]);

  class GameEngine {
    constructor() {
      this.canvas = document.getElementById("gameCanvas");
      this.viewportEl = document.getElementById("canvasViewport");
      this.stateManager = new GameStateManager(GAME_STATES.LOADING);
      this.assets = new AssetManager();
      this.audio = new AudioSystem();
      this.levels = new LevelRegistry(LEVEL_BLUEPRINTS);
      this.progress = new ProgressManager(this.levels.getCount());
      this.camera = new CameraController();
      this.steam = new SteamSystem();
      this.eruptionSystem = new EruptionSystem();
      this.playerRig = new PlanimeterRigController(this.audio, this.steam);
      this.renderer = new CanvasRenderer(this.canvas, this.viewportEl, this.assets);
      this.hud = new HUDController(this);

      this.currentLevelIndex = 0;
      this.levelState = null;
      this.hoverTile = null;
      this.options = {
        showGrid: true,
        showBoundaries: true,
        showWarnings: true,
      };

      this.idleAnimTime = 0;
      this.lastFrameTime = 0;
      this.isDragging = false;
      this._didPanDrag = false;
      this.dragStart = { x: 0, y: 0 };
      this.cameraStart = { x: 0, y: 0 };
      this._lastHudSyncTime = 0;
      this._pendingCompleteTimer = null;
      this.dashKeyCode = CONFIGURABLE_DASH_KEYS[0].code;
      this.victoryEffect = {
        active: false,
        elapsed: 0,
        spawnTimer: 0,
        particles: [],
        rings: [],
      };
    }

    async init() {
      this.renderer.resize();
      this.hud.bind(this.levels.getAll());
      this._bindCanvasEvents();
      this._bindKeyboardEvents();
      this._bindResizeEvents();

      this.stateManager.subscribe((nextState) => {
        if (nextState !== GAME_STATES.PLAYING) {
          this.playerRig.setHeldDirection(null);
        }
        this.hud.syncStateUI(
          nextState,
          this.levelState,
          this.currentLevelIndex,
          this.levels.getCount()
        );
      });

      // Instantiate highest unlocked level cleanly behind Loading -> Main Menu
      this._resetGameplayState(this.progress.getResumeLevelIndex());
      this.hud.syncStateUI(
        GAME_STATES.LOADING,
        this.levelState,
        this.currentLevelIndex,
        this.levels.getCount()
      );

      await this.assets.loadAll();
      this.openMainMenu();

      this.lastFrameTime = performance.now();
      requestAnimationFrame((ts) => this._loop(ts));
    }

    /**
     * Resets every gameplay variable cleanly from the immutable level blueprint.
     * Called by prepareLevel(), startLevel(), and restartLevel().
     */
    _resetGameplayState(index) {
      const clamped = Math.max(0, Math.min(this.levels.getCount() - 1, index));
      this.currentLevelIndex = clamped;
      this.levelState = this.levels.instantiateLevel(clamped);
      this.levelState.gameplay.tutorialProgress = {
        moved: false,
        traced: false,
        closed: false,
      };
      this.steam.clear();
      const startRig = this.levelState.rigs[0] || { col: 0, row: 0 };
      this.playerRig.reset(startRig.col, startRig.row);
      if (this.hud.el.tutorialBody && this.hud.el.tutorialToggleBtn) {
        this.hud.el.tutorialBody.classList.remove("hidden");
        this.hud.el.tutorialToggleBtn.textContent = "Hide Guide";
      }
      this.hoverTile = null;
      this._lastHudSyncTime = 0;
      this._pendingCompleteTimer = null;
      this._clearVictoryEffect();
      this.resetCamera();
      this.hud.updateLevelMetadata(clamped, this.levels.getCount(), this.levelState);
      this.hud.updateHover(null);
      this.hud.clearTraceFeedback();
    }

    moveRigDirection(dirObj) {
      if (!this.stateManager.is(GAME_STATES.PLAYING)) return false;
      this.playerRig.enqueueDirection(dirObj, this.playerRig.isDashRequested());
      return true;
    }

    getDashKeyLabel() {
      const found = CONFIGURABLE_DASH_KEYS.find((k) => k.code === this.dashKeyCode);
      return found ? found.label : this.dashKeyCode;
    }

    setDashKey(code) {
      const found = CONFIGURABLE_DASH_KEYS.find((k) => k.code === code);
      if (!found) return false;
      this.dashKeyCode = found.code;
      if (this.levelState) this.hud.updateLiveGameplayHUD(this.levelState);
      return true;
    }

    cycleDashKey() {
      const idx = CONFIGURABLE_DASH_KEYS.findIndex((k) => k.code === this.dashKeyCode);
      const next = CONFIGURABLE_DASH_KEYS[(idx + 1) % CONFIGURABLE_DASH_KEYS.length];
      this.setDashKey(next.code);
      this.hud.showTraceFeedback(`Dash hotkey set to ${next.label} (Shift also active).`, "success");
      return next.code;
    }

    selectDashBattery(which) {
      if (!this.levelState) return false;
      const normalized = which === "A" ? "A" : "B";
      this.levelState.gameplay.selectedDashBattery = normalized;
      this.hud.updateLiveGameplayHUD(this.levelState);
      this.audio.playPing(normalized === "A" ? 560 : 620);
      return true;
    }

    toggleDashBattery() {
      if (!this.levelState) return false;
      const next = this.levelState.gameplay.selectedDashBattery === "A" ? "B" : "A";
      return this.selectDashBattery(next);
    }

    toggleDashMode() {
      if (!this.stateManager.is(GAME_STATES.PLAYING) || !this.levelState) return false;
      const nextMode =
        this.playerRig.movementMode === MOVEMENT_MODES.DASH
          ? MOVEMENT_MODES.NORMAL
          : MOVEMENT_MODES.DASH;
      if (nextMode === MOVEMENT_MODES.DASH && !this.playerRig.canAffordDash(this.levelState)) {
        const selBat = this.levelState.gameplay.selectedDashBattery;
        const cost = this.playerRig.getDashCost(this.levelState);
        this.playerRig.setMovementMode(MOVEMENT_MODES.NORMAL);
        this.hud.showTraceFeedback(
          `Insufficient Battery ${selBat} for Dash (need ${cost}). Normal movement remains active!`,
          "error"
        );
        this.hud.updateLiveGameplayHUD(this.levelState);
        this.audio.playPing(210);
        return false;
      }
      this.playerRig.setMovementMode(nextMode);
      this.hud.updateLiveGameplayHUD(this.levelState);
      this.audio.playPing(nextMode === MOVEMENT_MODES.DASH ? 680 : 480);
      return true;
    }

    triggerDashBurst() {
      if (!this.stateManager.is(GAME_STATES.PLAYING) || !this.levelState) return false;
      const ok = this.playerRig.triggerDashBurst(
        this.levelState,
        (msg) => this.hud.showTraceFeedback(msg, "error"),
        (which) => this.hud.flashBatteryDrain(which)
      );
      this.hud.updateLiveGameplayHUD(this.levelState);
      return ok;
    }

    playFromMenu() {
      const idx = this.progress ? this.progress.getResumeLevelIndex() : 0;
      this.startLevel(idx);
    }

    resetSavedProgress() {
      if (this.progress) {
        this.progress.resetProgress();
      }
      this._resetGameplayState(0);
      this.hud._renderLevelCards(this.levels.getAll(), 0);
      this.hud._syncProgressDisplays();
      this.audio.playPing(360);
    }

    openMainMenu() {
      this.stateManager.setState(GAME_STATES.MAIN_MENU);
    }

    openLevelSelection() {
      this.stateManager.setState(GAME_STATES.LEVEL_SELECTION);
    }

    prepareLevel(index) {
      const bp = this.levels.getByIndex(index);
      if (this.progress && !this.progress.isUnlocked(bp.id)) {
        this.audio.playPing(220);
        return false;
      }
      this._resetGameplayState(index);
      this.stateManager.setState(GAME_STATES.READY, { levelIndex: this.currentLevelIndex });
      this.audio.playPing(560);
      return true;
    }

    /**
     * Starts a level (resets all gameplay variables and enters Playing).
     */
    startLevel(index = this.currentLevelIndex) {
      const bp = this.levels.getByIndex(index);
      if (this.progress && !this.progress.isUnlocked(bp.id)) {
        this.audio.playPing(220);
        return false;
      }
      this._resetGameplayState(index);
      this.stateManager.setState(GAME_STATES.PLAYING, { levelIndex: this.currentLevelIndex });
      this.audio.playPing(660);
      return true;
    }

    /**
     * Pauses active gameplay without altering gameplay timers/variables.
     */
    pauseGame() {
      if (!this.stateManager.is(GAME_STATES.PLAYING)) return false;
      this.audio.playPing(440);
      return this.stateManager.setState(GAME_STATES.PAUSED);
    }

    /**
     * Resumes gameplay from Paused state.
     */
    resumeGame() {
      if (!this.stateManager.is(GAME_STATES.PAUSED)) return false;
      this.audio.playPing(580);
      return this.stateManager.setState(GAME_STATES.PLAYING);
    }

    /**
     * Restarts the current level, ensuring all gameplay variables are reset.
     */
    restartLevel() {
      this._resetGameplayState(this.currentLevelIndex);
      this.stateManager.setState(GAME_STATES.PLAYING, { restarted: true });
      this.audio.playPing(640);
      return this.levelState;
    }

    /**
     * Completes the active level and transitions to Level complete.
     */
    completeLevel(reason = "") {
      if (!this.stateManager.is(GAME_STATES.PLAYING)) return false;
      if (this.levelState) {
        this._syncNodeObjectives(this.levelState);
        const gp = this.levelState.gameplay;
        const nodes = this.levelState.nodeObjectives || [];
        const incompleteNode = nodes.find((n) => !n.completed);
        const exactMet = Math.abs(gp.capturedArea - gp.targetArea) < 1e-4;
        if (!exactMet || incompleteNode) {
          const remaining = Math.max(0, gp.targetArea - gp.capturedArea);
          const msg = incompleteNode
            ? `${incompleteNode.name} objective incomplete (${incompleteNode.capturedArea.toFixed(1)} / ${incompleteNode.targetAreaSqMeters.toFixed(1)} m²).`
            : `Exact target area (${gp.targetArea.toFixed(1)} m²) required — ${remaining.toFixed(1)} m² remaining.`;
          this.hud.showTraceFeedback(msg, "error");
          this.audio.playPing(240);
          return false;
        }
        const nodesSuffix =
          nodes.length > 0 ? ` All ${nodes.length} geyser nodes secured.` : "";
        gp.outcomeReason =
          reason ||
          `Exact target ${gp.targetArea.toFixed(1)} m² captured with ${Math.round(gp.captureAccuracy)}% accuracy.${nodesSuffix}`;
        this.hud.updateLiveGameplayHUD(this.levelState);
      }
      this.hud.clearTraceFeedback();
      if (this.levelState && this.progress) {
        this.progress.markLevelCompleted(this.levelState.blueprint.id);
      }
      if (this.levelState && this.levelState.blueprint.id === 10) {
        this._startVictoryCelebration();
        this.audio.playLevelComplete(true);
      } else {
        this.audio.playLevelComplete(false);
      }
      return this.stateManager.setState(GAME_STATES.LEVEL_COMPLETE);
    }

    _clearVictoryEffect() {
      this.victoryEffect.active = false;
      this.victoryEffect.elapsed = 0;
      this.victoryEffect.spawnTimer = 0;
      this.victoryEffect.particles.length = 0;
      this.victoryEffect.rings.length = 0;
    }

    _startVictoryCelebration() {
      this._clearVictoryEffect();
      this.victoryEffect.active = true;
      if (this.levelState) {
        const ts = this.levelState.grid.cellSize;
        const colors = ["251, 191, 36", "52, 211, 153", "56, 189, 248"];
        this.levelState.geysers.forEach((g, idx) => {
          this.victoryEffect.rings.push({
            x: (g.col + 0.5) * ts,
            y: (g.row + 0.5) * ts,
            startR: ts * 0.4,
            maxR: ts * 5.2,
            age: 0,
            maxAge: 2.2,
            color: colors[idx % colors.length],
          });
        });
      }
      for (let i = 0; i < 90; i++) {
        this._spawnVictoryConfettiPiece();
      }
    }

    _spawnVictoryConfettiPiece() {
      const w = Math.max(400, this.renderer.width || 800);
      const h = Math.max(300, this.renderer.height || 600);
      const palette = ["251, 191, 36", "52, 211, 153", "56, 189, 248", "167, 139, 250", "248, 250, 252"];
      this.victoryEffect.particles.push({
        x: Math.random() * w,
        y: h * (0.2 + Math.random() * 0.75),
        vx: (Math.random() - 0.5) * 160,
        vy: -130 - Math.random() * 190,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 8,
        size: 6 + Math.random() * 6,
        age: 0,
        maxAge: 2.0 + Math.random() * 1.4,
        color: palette[Math.floor(Math.random() * palette.length)],
      });
    }

    _updateVictoryEffect(dt) {
      if (!this.victoryEffect.active) return;
      const ve = this.victoryEffect;
      ve.elapsed += dt;
      ve.spawnTimer += dt;
      if (ve.spawnTimer >= 0.045 && ve.particles.length < 180) {
        ve.spawnTimer = 0;
        for (let k = 0; k < 3; k++) {
          this._spawnVictoryConfettiPiece();
        }
      }
      if (ve.rings.length < 6 && this.levelState && Math.random() < dt * 2.2) {
        const ts = this.levelState.grid.cellSize;
        const g =
          this.levelState.geysers[Math.floor(Math.random() * this.levelState.geysers.length)];
        if (g) {
          ve.rings.push({
            x: (g.col + 0.5) * ts,
            y: (g.row + 0.5) * ts,
            startR: ts * 0.35,
            maxR: ts * 4.8,
            age: 0,
            maxAge: 2.0,
            color: Math.random() > 0.5 ? "251, 191, 36" : "52, 211, 153",
          });
        }
      }
      for (let i = ve.particles.length - 1; i >= 0; i--) {
        const p = ve.particles[i];
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 155 * dt;
        p.rot += p.vRot * dt;
        if (p.age >= p.maxAge) ve.particles.splice(i, 1);
      }
      for (let i = ve.rings.length - 1; i >= 0; i--) {
        ve.rings[i].age += dt;
        if (ve.rings[i].age >= ve.rings[i].maxAge) ve.rings.splice(i, 1);
      }
    }

    _syncNodeObjectives(levelState) {
      if (!levelState) return true;
      const grid = levelState.grid;
      const nodes = levelState.nodeObjectives || [];
      let completedCount = 0;
      for (const node of nodes) {
        node.capturedArea = grid.calculateRegionTerritoryAreaSqMeters(node.zoneBounds);
        node.remainingArea = Math.max(0, node.targetAreaSqMeters - node.capturedArea);
        node.completed = Math.abs(node.capturedArea - node.targetAreaSqMeters) < 1e-4;
        if (node.completed) completedCount++;
      }
      levelState.gameplay.completedNodesCount = completedCount;
      levelState.gameplay.totalNodesCount = nodes.length;
      return nodes.length === 0 || completedCount === nodes.length;
    }

    /**
     * Transitions from Playing to Game over with a failure reason.
     */
    triggerGameOver(reason = "Geothermal containment failed.") {
      if (!this.stateManager.is(GAME_STATES.PLAYING)) return false;
      if (this.levelState) {
        this.levelState.gameplay.outcomeReason = reason;
        this.hud.updateLiveGameplayHUD(this.levelState);
      }
      this.audio.playPing(260);
      return this.stateManager.setState(GAME_STATES.GAME_OVER, { reason });
    }

    toggleOption(key) {
      this.options[key] = !this.options[key];
      return this.options[key];
    }

    resetCamera() {
      if (!this.levelState) return;
      this.camera.userAdjusted = false;
      this.camera.fitToGrid(
        this.levelState.grid.cols,
        this.levelState.grid.rows,
        this.renderer.width,
        this.renderer.height,
        this.levelState.grid.cellSize
      );
    }

    calculateTerritoryArea(options = {}) {
      if (!this.levelState) return 0;
      return this.levelState.grid.calculateTerritoryAreaSqMeters(options);
    }

    claimGridCell(col, row) {
      if (!this.levelState) return false;
      const grid = this.levelState.grid;
      const cur = grid.getCellState(col, row);
      if (!cur || cur === CELL_STATES.GEYSER_ZONE || cur === CELL_STATES.STEAM_BLOCKED) {
        return false;
      }
      const changed = grid.setCellState(col, row, CELL_STATES.PLAYER_TERRITORY);
      if (changed) {
        this.levelState.gameplay.capturedArea = grid.calculateTerritoryAreaSqMeters();
        this.hud.updateLiveGameplayHUD(this.levelState);
      }
      return changed;
    }

    _bindResizeEvents() {
      const handleResize = () => {
        const { prevW, prevH, width, height } = this.renderer.resize();
        if (this.levelState) {
          this.camera.realignOnResize(
            prevW,
            prevH,
            width,
            height,
            this.levelState.grid.cols,
            this.levelState.grid.rows,
            this.levelState.grid.cellSize
          );
        }
      };

      window.addEventListener("resize", handleResize);
      if (typeof ResizeObserver !== "undefined" && this.viewportEl) {
        this._resizeObserver = new ResizeObserver(handleResize);
        this._resizeObserver.observe(this.viewportEl);
      }
    }

    _bindKeyboardEvents() {
      const keyToDir = (key) => {
        if (key === "arrowup" || key === "w") return CARDINAL_DIRS.UP;
        if (key === "arrowright" || key === "d") return CARDINAL_DIRS.RIGHT;
        if (key === "arrowdown" || key === "s") return CARDINAL_DIRS.DOWN;
        if (key === "arrowleft" || key === "a") return CARDINAL_DIRS.LEFT;
        return null;
      };

      window.addEventListener("keydown", (e) => {
        if (e.target && e.target.type === "range" && e.key.startsWith("Arrow")) {
          return;
        }
        if (e.key === "Shift") {
          this.playerRig.setShiftDash(true);
          if (
            !e.repeat &&
            this.stateManager.is(GAME_STATES.PLAYING) &&
            !this.playerRig.heldDir &&
            !this.playerRig.isMoving
          ) {
            this.triggerDashBurst();
          } else if (this.levelState) {
            this.hud.updateLiveGameplayHUD(this.levelState);
          }
          return;
        }
        if (e.code === this.dashKeyCode && this.stateManager.is(GAME_STATES.PLAYING)) {
          e.preventDefault();
          this.triggerDashBurst();
          return;
        }
        const key = e.key.toLowerCase();
        const dir = keyToDir(key);
        if (dir && this.stateManager.is(GAME_STATES.PLAYING)) {
          if (key.startsWith("arrow")) e.preventDefault();
          this.playerRig.setHeldDirection(dir);
          return;
        }

        if (key === "p" || key === "escape") {
          if (this.stateManager.is(GAME_STATES.PLAYING)) {
            this.pauseGame();
          } else if (this.stateManager.is(GAME_STATES.PAUSED)) {
            this.resumeGame();
          }
        } else if (key === "r") {
          if (
            this.stateManager.is(GAME_STATES.PLAYING) ||
            this.stateManager.is(GAME_STATES.PAUSED) ||
            this.stateManager.is(GAME_STATES.LEVEL_COMPLETE) ||
            this.stateManager.is(GAME_STATES.GAME_OVER)
          ) {
            this.restartLevel();
          }
        }
      });

      window.addEventListener("keyup", (e) => {
        if (e.key === "Shift") {
          this.playerRig.setShiftDash(false);
          if (this.levelState) this.hud.updateLiveGameplayHUD(this.levelState);
          return;
        }
        const dir = keyToDir(e.key.toLowerCase());
        if (dir && this.playerRig.heldDir && this.playerRig.heldDir.name === dir.name) {
          this.playerRig.setHeldDirection(null);
        }
      });

      window.addEventListener("blur", () => {
        this.playerRig.setHeldDirection(null);
        this.playerRig.setShiftDash(false);
        this.isDragging = false;
        this._didPanDrag = false;
        this.canvas.classList.remove("panning");
      });
    }

    _bindCanvasEvents() {
      this.canvas.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        this.isDragging = true;
        this._didPanDrag = false;
        this.dragStart = { x: e.clientX, y: e.clientY };
        this.cameraStart = { x: this.camera.x, y: this.camera.y };
      });

      window.addEventListener("mousemove", (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;

        if (this.isDragging) {
          const dx = e.clientX - this.dragStart.x;
          const dy = e.clientY - this.dragStart.y;
          if (!this._didPanDrag && Math.hypot(dx, dy) >= 6) {
            this._didPanDrag = true;
            this.canvas.classList.add("panning");
          }
          if (this._didPanDrag) {
            this.camera.userAdjusted = true;
            this.camera.x = this.cameraStart.x + dx;
            this.camera.y = this.cameraStart.y + dy;
          }
        }

        if (
          sx >= 0 &&
          sy >= 0 &&
          sx <= rect.width &&
          sy <= rect.height &&
          this.levelState
        ) {
          const world = this.camera.screenToWorld(sx, sy);
          const { col, row } = this.levelState.grid.worldToGrid(world.x, world.y);
          const tile = this.levelState.grid.getTile(col, row);
          this.hoverTile = tile ? { col, row } : null;
          this.hud.updateHover(tile);
        } else {
          this.hoverTile = null;
          this.hud.updateHover(null);
        }
      });

      window.addEventListener("mouseup", (e) => {
        const wasClick =
          this.isDragging &&
          !this._didPanDrag &&
          e.target === this.canvas &&
          this.stateManager.is(GAME_STATES.PLAYING) &&
          this.levelState;

        this.isDragging = false;
        this._didPanDrag = false;
        this.canvas.classList.remove("panning");

        if (wasClick) {
          const rect = this.canvas.getBoundingClientRect();
          const sx = e.clientX - rect.left;
          const sy = e.clientY - rect.top;
          const world = this.camera.screenToWorld(sx, sy);
          const { col, row } = this.levelState.grid.worldToGrid(world.x, world.y);
          if (this.levelState.grid.isInBounds(col, row)) {
            this.playerRig.enqueueCardinalPathTo(col, row, this.levelState.grid);
          }
        }
      });

      this.canvas.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          const rect = this.canvas.getBoundingClientRect();
          const sx = e.clientX - rect.left;
          const sy = e.clientY - rect.top;
          const factor = e.deltaY < 0 ? 1.1 : 0.9;
          this.camera.zoomAt(sx, sy, factor);
        },
        { passive: false }
      );
    }

    _handleTraceAttempt(result) {
      if (!this.levelState || !result) return;
      const gp = this.levelState.gameplay;
      const grid = this.levelState.grid;

      gp.capturedArea = grid.calculateTerritoryAreaSqMeters();
      gp.remainingArea = Math.max(0, gp.targetArea - gp.capturedArea);
      const allNodesDone = this._syncNodeObjectives(this.levelState);
      gp.captureAttempts++;

      let attemptScore = 0;
      if (result.valid) {
        gp.validCaptures++;
        attemptScore = 100;
      } else if (
        result.reasonCode &&
        (result.reasonCode.startsWith("OVER") || result.reasonCode.includes("OVER"))
      ) {
        attemptScore = Math.max(
          0,
          (1 - result.overshootSqMeters / Math.max(grid.cellAreaSqMeters, gp.remainingArea)) * 60
        );
      }

      gp.accuracyScoreSum += attemptScore;
      gp.captureAccuracy = gp.accuracyScoreSum / gp.captureAttempts;

      if (result.valid) {
        if (Math.abs(gp.capturedArea - gp.targetArea) < 1e-4 && allNodesDone) {
          this.hud.showTraceFeedback(
            `Exact target achieved! ${gp.capturedArea.toFixed(1)} m² captured (${Math.round(gp.captureAccuracy)}% accuracy).`,
            "success"
          );
          if (this._pendingCompleteTimer === null) {
            this._pendingCompleteTimer = 0.55;
          }
        } else {
          this.hud.showTraceFeedback(
            `Captured +${result.gainedArea.toFixed(1)} m² (${result.capturedCount} cells) • ${gp.remainingArea.toFixed(1)} m² remaining.`,
            "success"
          );
        }
      } else {
        this.hud.showTraceFeedback(
          result.reason || "Invalid boundary trace. Try again!",
          "error"
        );
      }

      this.hud.updateLiveGameplayHUD(this.levelState);
    }

    _updatePlayingSimulation(dt) {
      if (!this.levelState) return;
      const bp = this.levelState.blueprint;
      const gp = this.levelState.gameplay;
      const grid = this.levelState.grid;
      const ec = bp.eruptionConfig;
      const bc = bp.batteryConfig;

      gp.elapsedSeconds += dt;
      grid.tickTemporaryBlocks(dt);

      // Update 5-phase Geothermal Eruption Pressure Cycle & Route Blocking
      this.eruptionSystem.update(dt, this.levelState, this.playerRig, (nextPhase) => {
        if (nextPhase === ERUPTION_PHASES.WARNING) {
          this.hud.showTraceFeedback(
            "ERUPTION WARNING: Geothermal pressure spiking — steer clear of yellow vent routes!",
            "error"
          );
          this.audio.playEruptionWarning();
        } else if (nextPhase === ERUPTION_PHASES.ERUPTING) {
          // Clear queued click-paths so the rig doesn't blindly walk into newly blocked routes
          this.playerRig.queuedDirs.length = 0;
          this.hud.showTraceFeedback(
            "ACTIVE ERUPTION: Steam routes temporarily blocked & thermal hazard zones active!",
            "error"
          );
          this.audio.playActiveEruption();
        } else if (nextPhase === ERUPTION_PHASES.RECOVERY) {
          this.hud.showTraceFeedback(
            "RECOVERY: Basin pressure subsiding — steam barriers dissipating.",
            "success"
          );
        }
      });

      // Track tutorial milestones when playing Level 1 (Calm Basin)
      if (bp.id === 1 && gp.tutorialProgress) {
        const startRig = this.levelState.rigs[0] || { col: 1, row: 5 };
        if (this.playerRig.col !== startRig.col || this.playerRig.row !== startRig.row) {
          gp.tutorialProgress.moved = true;
        }
        if (this.playerRig.activePath.length > 0 || gp.validCaptures > 0) {
          gp.tutorialProgress.traced = true;
        }
        if (gp.validCaptures > 0) {
          gp.tutorialProgress.closed = true;
        }
      }

      // Update controllable vent-steam planimeter rig, dual-battery dash, & exact territory objective
      this.playerRig.update(
        dt,
        this.levelState,
        (result) => this._handleTraceAttempt(result),
        (lowBatMsg) => this.hud.showTraceFeedback(lowBatMsg, "error"),
        (which) => this.hud.flashBatteryDrain(which)
      );

      // Sync captured territory & remaining area directly from grid cells
      gp.capturedArea = grid.calculateTerritoryAreaSqMeters();
      gp.remainingArea = Math.max(0, gp.targetArea - gp.capturedArea);
      this._syncNodeObjectives(this.levelState);

      if (this._pendingCompleteTimer !== null) {
        this._pendingCompleteTimer -= dt;
        if (this._pendingCompleteTimer <= 0) {
          this._pendingCompleteTimer = null;
          this.completeLevel(
            `Exact target ${gp.targetArea.toFixed(1)} m² captured with ${Math.round(gp.captureAccuracy)}% accuracy.`
          );
          return;
        }
      }

      // Battery recharge: rapid recharge inside Safe zones; gentle trickle unless BOTH reserves are 0 outside Safe Zone
      const rigCellState = grid.getCellState(this.playerRig.col, this.playerRig.row);
      const inSafeZone = rigCellState === CELL_STATES.SAFE_ZONE;
      const bothEmpty = gp.batteryA < 1 && gp.batteryB < 1;

      if (inSafeZone) {
        gp.batteryA = Math.min(gp.maxBatteryA, gp.batteryA + bc.regenRateA * 3.0 * dt);
        gp.batteryB = Math.min(gp.maxBatteryB, gp.batteryB + bc.regenRateB * 3.0 * dt);
        gp.batteryOutageSeconds = 0;
      } else if (bothEmpty && !ec.eruptionsDisabled) {
        gp.batteryOutageSeconds += dt;
        if (this._pendingCompleteTimer === null && gp.batteryOutageSeconds >= gp.maxBatteryOutageSeconds) {
          this.triggerGameOver(
            `Reserve depletion in ${bp.code}: both Battery A and Battery B dropped to 0 energy outside a Safe Zone.`
          );
          return;
        }
      } else {
        gp.batteryOutageSeconds = Math.max(0, gp.batteryOutageSeconds - dt * 1.5);
        if (!this.playerRig.isCurrentStepDash) {
          if (!this.playerRig.isMoving) {
            gp.batteryA = Math.min(gp.maxBatteryA, gp.batteryA + bc.regenRateA * 0.45 * dt);
          }
          gp.batteryB = Math.min(gp.maxBatteryB, gp.batteryB + bc.regenRateB * 0.35 * dt);
        }
      }

      // Thermal Hazard Exposure Lose Condition (skipped in Level 1 tutorial)
      if (!ec.eruptionsDisabled && rigCellState === CELL_STATES.HAZARD_ZONE) {
        const prevWarned = gp.hazardExposureSeconds >= 1.1;
        gp.hazardExposureSeconds += dt;
        if (!prevWarned && gp.hazardExposureSeconds >= 1.1) {
          const left = Math.max(0, gp.maxHazardExposureSeconds - gp.hazardExposureSeconds);
          this.hud.showTraceFeedback(
            `THERMAL HAZARD: Exit hazard zone immediately! (${left.toFixed(1)}s shielding left)`,
            "error"
          );
          this.audio.playBatteryWarning();
        }
        if (this._pendingCompleteTimer === null && gp.hazardExposureSeconds >= gp.maxHazardExposureSeconds) {
          this.triggerGameOver(
            `Thermal integrity overload in ${bp.code}: planimeter rig remained inside a steam hazard zone for over ${gp.maxHazardExposureSeconds.toFixed(1)}s.`
          );
          return;
        }
      } else {
        gp.hazardExposureSeconds = Math.max(0, gp.hazardExposureSeconds - dt * 1.8);
      }

      this.steam.update(dt, this.levelState, gp.elapsedSeconds);

      if (gp.elapsedSeconds - this._lastHudSyncTime >= 0.1) {
        this._lastHudSyncTime = gp.elapsedSeconds;
        this.hud.updateLiveGameplayHUD(this.levelState);
      }

      // Check eruption limit failure condition (skipped in tutorial basins or pending win completion)
      if (this._pendingCompleteTimer === null && !ec.eruptionsDisabled && gp.eruptionCount > bp.objective.maxEruptionsAllowed) {
        this.triggerGameOver(
          `Exceeded maximum safe eruption limit (${bp.objective.maxEruptionsAllowed}) for ${bp.code}.`
        );
      }
    }

    _loop(timestamp) {
      const dt = Math.min(0.05, Math.max(0, (timestamp - this.lastFrameTime) / 1000));
      this.lastFrameTime = timestamp;

      const currentState = this.stateManager.getState();

      if (currentState === GAME_STATES.PLAYING) {
        this._updatePlayingSimulation(dt);
      } else if (currentState !== GAME_STATES.PAUSED && this.levelState) {
        // Gentle idle basin motion for menu/ready backdrops; completely frozen when Paused
        this.idleAnimTime += dt;
        this.steam.update(dt, this.levelState, this.idleAnimTime);
      }

      if (this.victoryEffect.active) {
        if (currentState !== GAME_STATES.LEVEL_COMPLETE) {
          this._clearVictoryEffect();
        } else {
          this._updateVictoryEffect(dt);
        }
      }

      const animTime =
        currentState === GAME_STATES.PLAYING || currentState === GAME_STATES.PAUSED
          ? this.levelState
            ? this.levelState.gameplay.elapsedSeconds
            : 0
          : this.idleAnimTime;

      this.renderer.render({
        level: this.levelState,
        camera: this.camera,
        particles: this.steam.particles,
        hoverTile: this.hoverTile,
        playerRig: this.playerRig,
        options: this.options,
        animTime,
        victoryEffect: this.victoryEffect,
      });

      requestAnimationFrame((ts) => this._loop(ts));
    }
  }

  /* =========================================================================
   * Bootstrap
   * ========================================================================= */
  window.addEventListener("DOMContentLoaded", () => {
    const engine = new GameEngine();
    window.GeyserPlanimeter = engine;
    window.GAME_STATES = GAME_STATES;
    window.CELL_STATES = CELL_STATES;
    window.TerritoryGrid = TerritoryGrid;
    window.PlanimeterRigController = PlanimeterRigController;
    window.ProgressManager = ProgressManager;
    window.CARDINAL_DIRS = CARDINAL_DIRS;
    engine.init();
  });
})();
