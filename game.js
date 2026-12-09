/**
 * Geyser Planimeter — Core Engine & Rendering Architecture
 * -------------------------------------------------------
 * Modular 2D HTML5 Canvas foundation supporting:
 *  - Grid-based geothermal basin terrain
 *  - Geysers, steam vents, planimeter rigs, and territory boundaries
 *  - 10 modular level blueprints
 *  - Camera pan/zoom, HiDPI rendering, sprite/audio registries, and HUD bindings
 *
 * Note: Full strategy gameplay mechanics are intentionally deferred.
 */

(() => {
  "use strict";

  /* =========================================================================
   * 1. Configuration & Terrain Definitions
   * ========================================================================= */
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
      fill: "#1b222c",
      altFill: "#202833",
      stroke: "#2b3544",
    },
    sulfur: {
      id: "sulfur",
      label: "Sulfur Crust",
      fill: "#4b4323",
      altFill: "#544b27",
      stroke: "#6b5f31",
    },
    pool: {
      id: "pool",
      label: "Mineral Pool",
      fill: "#144d66",
      altFill: "#185a77",
      stroke: "#23789c",
    },
    thin: {
      id: "thin",
      label: "Thin Thermal Crust",
      fill: "#432a26",
      altFill: "#4d302c",
      stroke: "#693c35",
    },
  });

  const ENGINE_CONFIG = Object.freeze({
    tileSize: 52,
    minZoom: 0.45,
    maxZoom: 2.5,
    maxParticles: 240,
  });

  /* =========================================================================
   * 2. Asset Manager (Loads sprites/ safely with procedural fallbacks)
   * ========================================================================= */
  class AssetManager {
    constructor() {
      this.sprites = new Map();
      this.manifest = {
        geyser: "sprites/geyser.svg",
        steamVent: "sprites/steam-vent.svg",
        planimeterRig: "sprites/planimeter-rig.svg",
      };
    }

    loadAll() {
      const entries = Object.entries(this.manifest);
      return Promise.all(
        entries.map(([key, src]) => this._loadImage(key, src))
      );
    }

    _loadImage(key, src) {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          this.sprites.set(key, img);
          resolve({ key, ok: true });
        };
        img.onerror = () => {
          // Graceful fallback: procedural Canvas drawing handles missing images
          resolve({ key, ok: false });
        };
        img.src = src;
      });
    }

    get(key) {
      return this.sprites.get(key) || null;
    }
  }

  /* =========================================================================
   * 3. Audio System (Web Audio API Stub for audio/ soundbank)
   * ========================================================================= */
  class AudioSystem {
    constructor() {
      this.ctx = null;
      this.muted = true;
      this.ambientGain = null;
      this.ambientOsc = null;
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
      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = 0;
      this.ambientGain.connect(this.ctx.destination);

      // Subtle low geothermal rumble drone
      this.ambientOsc = this.ctx.createOscillator();
      this.ambientOsc.type = "triangle";
      this.ambientOsc.frequency.value = 54;
      this.ambientOsc.connect(this.ambientGain);
      this.ambientOsc.start();
    }

    _setAmbientActive(active) {
      if (!this.ctx || !this.ambientGain) return;
      const now = this.ctx.currentTime;
      this.ambientGain.gain.cancelScheduledValues(now);
      this.ambientGain.gain.setTargetAtTime(active ? 0.025 : 0, now, 0.12);
    }

    playPing(freq = 640) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    }
  }

  /* =========================================================================
   * 4. Deterministic Seeded RNG & Terrain Grid
   * ========================================================================= */
  function createSeededRng(seed) {
    let state = seed >>> 0;
    return () => {
      state = (1664525 * state + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  class BasinGrid {
    constructor(cols, rows, seed, features = []) {
      this.cols = cols;
      this.rows = rows;
      this.tiles = [];
      this._generate(seed, features);
    }

    _generate(seed, features) {
      const rng = createSeededRng(seed);
      this.tiles = Array.from({ length: this.rows }, (_, y) =>
        Array.from({ length: this.cols }, (_, x) => {
          const edgeDist = Math.min(x, y, this.cols - 1 - x, this.rows - 1 - y);
          const n = rng();
          let type = "sinter";
          if (edgeDist === 0 && n < 0.7) {
            type = "basalt";
          } else if (n < 0.18) {
            type = "basalt";
          } else if (n < 0.3) {
            type = "sulfur";
          } else if (n < 0.37) {
            type = "thin";
          }
          return {
            x,
            y,
            type,
            variation: rng(),
          };
        })
      );

      // Apply curated terrain patches from the level blueprint
      for (const patch of features) {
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

    getTile(col, row) {
      if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) {
        return null;
      }
      return this.tiles[row][col];
    }

    setTileType(col, row, type) {
      const tile = this.getTile(col, row);
      if (tile && TERRAIN_TYPES[type]) {
        tile.type = type;
      }
    }
  }

  /* =========================================================================
   * 5. Modular 10-Level Registry
   * ========================================================================= */
  const LEVEL_BLUEPRINTS = [
    {
      id: 1,
      code: "SEC-01",
      name: "Upper Sinter Terrace",
      description:
        "A stable silica terrace with gentle thermal activity. Ideal for calibrating initial planimeter boundary loops.",
      cols: 14,
      rows: 10,
      seed: 1041,
      patches: [
        { shape: "ellipse", type: "pool", cx: 4, cy: 5, rx: 1.8, ry: 1.4 },
        { shape: "ellipse", type: "sulfur", cx: 10, cy: 3, rx: 2.1, ry: 1.5 },
      ],
      geysers: [
        { col: 4, row: 5, name: "Old Beacon", pressure: 1.0, phase: 0.2 },
        { col: 10, row: 6, name: "East Spout", pressure: 0.85, phase: 2.1 },
      ],
      vents: [
        { col: 2, row: 2, intensity: 0.7 },
        { col: 8, row: 3, intensity: 0.9 },
        { col: 11, row: 7, intensity: 0.65 },
      ],
      rigs: [
        { col: 2, row: 7, label: "RIG-A1", angle: -0.4 },
        { col: 7, row: 5, label: "RIG-B2", angle: 0.6 },
      ],
      boundaries: [
        {
          label: "Survey Alpha",
          color: "#38bdf8",
          points: [
            { col: 2, row: 4 },
            { col: 6, row: 4 },
            { col: 6, row: 8 },
            { col: 2, row: 8 },
          ],
        },
      ],
    },
    {
      id: 2,
      code: "SEC-02",
      name: "Twin Cone Basin",
      description:
        "Two mineral pools separated by a fractured basalt ridge. Planimeter rigs anchor across opposing terraces.",
      cols: 16,
      rows: 11,
      seed: 2089,
      patches: [
        { shape: "ellipse", type: "pool", cx: 4, cy: 5, rx: 2.2, ry: 2.0 },
        { shape: "ellipse", type: "pool", cx: 11, cy: 5, rx: 2.2, ry: 2.0 },
        { shape: "rect", type: "basalt", x1: 7, y1: 1, x2: 8, y2: 9 },
      ],
      geysers: [
        { col: 4, row: 5, name: "West Cone", pressure: 1.1, phase: 0.5 },
        { col: 11, row: 5, name: "East Cone", pressure: 1.15, phase: 3.1 },
      ],
      vents: [
        { col: 7, row: 2, intensity: 0.85 },
        { col: 8, row: 8, intensity: 0.8 },
        { col: 3, row: 8, intensity: 0.6 },
        { col: 13, row: 2, intensity: 0.75 },
      ],
      rigs: [
        { col: 2, row: 2, label: "RIG-A1", angle: 0.3 },
        { col: 7, row: 5, label: "RIG-C1", angle: 1.2 },
        { col: 13, row: 8, label: "RIG-B2", angle: -0.9 },
      ],
      boundaries: [
        {
          label: "West Sector",
          color: "#38bdf8",
          points: [
            { col: 1.5, row: 2.5 },
            { col: 6.5, row: 2.5 },
            { col: 6.5, row: 7.5 },
            { col: 2.5, row: 8.5 },
          ],
        },
      ],
    },
    {
      id: 3,
      code: "SEC-03",
      name: "Sulfur Fumarole Field",
      description:
        "Dense sulfur crusts release continuous steam plumes across the northern shelf, obscuring survey sightlines.",
      cols: 16,
      rows: 12,
      seed: 3117,
      patches: [
        { shape: "ellipse", type: "sulfur", cx: 8, cy: 5, rx: 5.5, ry: 3.2 },
        { shape: "ellipse", type: "thin", cx: 5, cy: 8, rx: 2.2, ry: 1.6 },
      ],
      geysers: [
        { col: 5, row: 4, name: "Brimstone Jet", pressure: 1.2, phase: 1.0 },
        { col: 11, row: 7, name: "Ochre Surge", pressure: 0.95, phase: 2.4 },
        { col: 8, row: 9, name: "South Venturi", pressure: 1.05, phase: 4.2 },
      ],
      vents: [
        { col: 3, row: 3, intensity: 0.95 },
        { col: 6, row: 5, intensity: 1.0 },
        { col: 9, row: 4, intensity: 0.9 },
        { col: 12, row: 5, intensity: 0.85 },
        { col: 4, row: 9, intensity: 0.75 },
      ],
      rigs: [
        { col: 2, row: 6, label: "RIG-A1", angle: 0.1 },
        { col: 9, row: 6, label: "RIG-B1", angle: -0.5 },
        { col: 13, row: 9, label: "RIG-C2", angle: 1.4 },
      ],
      boundaries: [
        {
          label: "Fumarole Loop",
          color: "#f59e0b",
          points: [
            { col: 3, row: 2.5 },
            { col: 12.5, row: 2.5 },
            { col: 10.5, row: 7.5 },
            { col: 3.5, row: 6.5 },
          ],
        },
      ],
    },
    {
      id: 4,
      code: "SEC-04",
      name: "Obsidian Divide",
      description:
        "A jagged basalt fault bisects the basin, requiring dual-rig triangulation across thin thermal crust bridges.",
      cols: 18,
      rows: 12,
      seed: 4219,
      patches: [
        { shape: "rect", type: "basalt", x1: 0, y1: 5, x2: 17, y2: 6 },
        { shape: "rect", type: "thin", x1: 7, y1: 4, x2: 10, y2: 7 },
        { shape: "ellipse", type: "pool", cx: 13, cy: 3, rx: 2.0, ry: 1.4 },
      ],
      geysers: [
        { col: 4, row: 2, name: "North Spire", pressure: 1.1, phase: 0.4 },
        { col: 13, row: 3, name: "Pool Crown", pressure: 1.25, phase: 1.9 },
        { col: 9, row: 9, name: "Deep Throat", pressure: 1.15, phase: 3.6 },
      ],
      vents: [
        { col: 3, row: 8, intensity: 0.8 },
        { col: 7, row: 5, intensity: 0.9 },
        { col: 10, row: 6, intensity: 0.9 },
        { col: 14, row: 9, intensity: 0.7 },
      ],
      rigs: [
        { col: 2, row: 3, label: "RIG-N1", angle: 0.4 },
        { col: 8, row: 2, label: "RIG-N2", angle: 1.1 },
        { col: 5, row: 9, label: "RIG-S1", angle: -0.6 },
        { col: 12, row: 9, label: "RIG-S2", angle: -1.2 },
      ],
      boundaries: [
        {
          label: "North Bridge",
          color: "#38bdf8",
          points: [
            { col: 2, row: 1.5 },
            { col: 14.5, row: 1.5 },
            { col: 14.5, row: 4.5 },
            { col: 2, row: 4.5 },
          ],
        },
        {
          label: "South Claim",
          color: "#34d399",
          points: [
            { col: 4.5, row: 7.5 },
            { col: 13, row: 7.5 },
            { col: 13, row: 10.5 },
            { col: 4.5, row: 10.5 },
          ],
        },
      ],
    },
    {
      id: 5,
      code: "SEC-05",
      name: "Boiling Emerald Pool",
      description:
        "A wide silica-rimmed mineral pool ringed by fragile crust. Territory perimeters must skirt the shoreline.",
      cols: 18,
      rows: 13,
      seed: 5303,
      patches: [
        { shape: "ellipse", type: "thin", cx: 9, cy: 6, rx: 5.5, ry: 4.0 },
        { shape: "ellipse", type: "pool", cx: 9, cy: 6, rx: 4.0, ry: 2.8 },
      ],
      geysers: [
        { col: 9, row: 6, name: "Emerald Heart", pressure: 1.45, phase: 0.0 },
        { col: 4, row: 3, name: "Shoreline North", pressure: 0.9, phase: 2.2 },
        { col: 14, row: 9, name: "Shoreline South", pressure: 0.95, phase: 4.1 },
      ],
      vents: [
        { col: 5, row: 6, intensity: 0.85 },
        { col: 13, row: 6, intensity: 0.85 },
        { col: 9, row: 2, intensity: 0.75 },
        { col: 9, row: 10, intensity: 0.75 },
        { col: 3, row: 9, intensity: 0.65 },
      ],
      rigs: [
        { col: 2, row: 2, label: "RIG-NW", angle: 0.75 },
        { col: 15, row: 2, label: "RIG-NE", angle: 2.35 },
        { col: 15, row: 10, label: "RIG-SE", angle: -2.35 },
        { col: 2, row: 10, label: "RIG-SW", angle: -0.75 },
      ],
      boundaries: [
        {
          label: "Caldera Ring",
          color: "#38bdf8",
          points: [
            { col: 3, row: 2 },
            { col: 15, row: 2 },
            { col: 15, row: 10.5 },
            { col: 3, row: 10.5 },
          ],
        },
      ],
    },
    {
      id: 6,
      code: "SEC-06",
      name: "Prismatic Faultline",
      description:
        "High-pressure geysers align along a diagonal fracture zone cutting from southwest basalt to northeast sulfur.",
      cols: 20,
      rows: 13,
      seed: 6421,
      patches: [
        { shape: "ellipse", type: "thin", cx: 6, cy: 9, rx: 3.0, ry: 2.0 },
        { shape: "ellipse", type: "thin", cx: 10, cy: 6, rx: 3.0, ry: 2.0 },
        { shape: "ellipse", type: "thin", cx: 14, cy: 3, rx: 3.0, ry: 2.0 },
        { shape: "ellipse", type: "sulfur", cx: 15, cy: 9, rx: 3.0, ry: 2.4 },
      ],
      geysers: [
        { col: 5, row: 9, name: "Fault Alpha", pressure: 1.25, phase: 0.3 },
        { col: 10, row: 6, name: "Fault Beta", pressure: 1.3, phase: 1.8 },
        { col: 15, row: 3, name: "Fault Gamma", pressure: 1.35, phase: 3.3 },
        { col: 15, row: 9, name: "Sulfur Surge", pressure: 1.0, phase: 4.8 },
      ],
      vents: [
        { col: 3, row: 10, intensity: 0.8 },
        { col: 7, row: 8, intensity: 0.9 },
        { col: 12, row: 5, intensity: 0.9 },
        { col: 17, row: 2, intensity: 0.85 },
        { col: 6, row: 3, intensity: 0.65 },
        { col: 13, row: 10, intensity: 0.75 },
      ],
      rigs: [
        { col: 3, row: 4, label: "RIG-01", angle: 0.5 },
        { col: 8, row: 9, label: "RIG-02", angle: -0.3 },
        { col: 12, row: 2, label: "RIG-03", angle: 1.1 },
        { col: 17, row: 8, label: "RIG-04", angle: -1.4 },
      ],
      boundaries: [
        {
          label: "Fault Corridor",
          color: "#f59e0b",
          points: [
            { col: 3.5, row: 8.5 },
            { col: 14, row: 1.5 },
            { col: 17, row: 4 },
            { col: 6.5, row: 11 },
          ],
        },
      ],
    },
    {
      id: 7,
      code: "SEC-07",
      name: "Caldera Rim Survey",
      description:
        "An elevated sinter plateau surrounding an active mineral basin. Long boundary spans demand stable rig anchors.",
      cols: 20,
      rows: 14,
      seed: 7547,
      patches: [
        { shape: "ellipse", type: "basalt", cx: 10, cy: 7, rx: 7.5, ry: 5.0 },
        { shape: "ellipse", type: "sinter", cx: 10, cy: 7, rx: 5.8, ry: 3.8 },
        { shape: "ellipse", type: "pool", cx: 10, cy: 7, rx: 3.0, ry: 2.0 },
      ],
      geysers: [
        { col: 7, row: 7, name: "Rim West", pressure: 1.15, phase: 0.1 },
        { col: 13, row: 7, name: "Rim East", pressure: 1.15, phase: 2.1 },
        { col: 10, row: 4, name: "Rim North", pressure: 1.2, phase: 3.8 },
        { col: 10, row: 10, name: "Rim South", pressure: 1.2, phase: 5.0 },
      ],
      vents: [
        { col: 4, row: 4, intensity: 0.7 },
        { col: 16, row: 4, intensity: 0.7 },
        { col: 4, row: 10, intensity: 0.7 },
        { col: 16, row: 10, intensity: 0.7 },
        { col: 10, row: 7, intensity: 1.0 },
      ],
      rigs: [
        { col: 3, row: 7, label: "RIG-W", angle: 0.0 },
        { col: 17, row: 7, label: "RIG-E", angle: 3.14 },
        { col: 10, row: 2, label: "RIG-N", angle: 1.57 },
        { col: 10, row: 12, label: "RIG-S", angle: -1.57 },
      ],
      boundaries: [
        {
          label: "Outer Rim",
          color: "#38bdf8",
          points: [
            { col: 4, row: 3.5 },
            { col: 10, row: 2 },
            { col: 16, row: 3.5 },
            { col: 17, row: 7 },
            { col: 16, row: 10.5 },
            { col: 10, row: 12 },
            { col: 4, row: 10.5 },
            { col: 3, row: 7 },
          ],
        },
      ],
    },
    {
      id: 8,
      code: "SEC-08",
      name: "Crosswind Vent Matrix",
      description:
        "Symmetric fumarole arrays interlock across alternating sinter and sulfur tiles, testing precision territory routing.",
      cols: 22,
      rows: 14,
      seed: 8623,
      patches: [
        { shape: "rect", type: "sulfur", x1: 3, y1: 2, x2: 8, y2: 5 },
        { shape: "rect", type: "sulfur", x1: 13, y1: 8, x2: 18, y2: 11 },
        { shape: "ellipse", type: "pool", cx: 15, cy: 4, rx: 2.3, ry: 1.7 },
        { shape: "ellipse", type: "pool", cx: 6, cy: 10, rx: 2.3, ry: 1.7 },
      ],
      geysers: [
        { col: 5, row: 4, name: "Northwest Bore", pressure: 1.25, phase: 0.6 },
        { col: 16, row: 4, name: "Northeast Bore", pressure: 1.1, phase: 1.7 },
        { col: 6, row: 10, name: "Southwest Bore", pressure: 1.1, phase: 3.0 },
        { col: 16, row: 10, name: "Southeast Bore", pressure: 1.3, phase: 4.5 },
      ],
      vents: [
        { col: 11, row: 3, intensity: 0.9 },
        { col: 11, row: 7, intensity: 1.0 },
        { col: 11, row: 11, intensity: 0.9 },
        { col: 4, row: 7, intensity: 0.8 },
        { col: 18, row: 7, intensity: 0.8 },
        { col: 8, row: 6, intensity: 0.75 },
        { col: 14, row: 8, intensity: 0.75 },
      ],
      rigs: [
        { col: 2, row: 2, label: "RIG-1", angle: 0.5 },
        { col: 11, row: 5, label: "RIG-2", angle: 0.0 },
        { col: 11, row: 9, label: "RIG-3", angle: 3.14 },
        { col: 19, row: 12, label: "RIG-4", angle: -2.5 },
      ],
      boundaries: [
        {
          label: "North Matrix",
          color: "#38bdf8",
          points: [
            { col: 3, row: 2 },
            { col: 10.5, row: 2 },
            { col: 10.5, row: 6.5 },
            { col: 3, row: 6.5 },
          ],
        },
        {
          label: "South Matrix",
          color: "#34d399",
          points: [
            { col: 11.5, row: 7.5 },
            { col: 19, row: 7.5 },
            { col: 19, row: 12 },
            { col: 11.5, row: 12 },
          ],
        },
      ],
    },
    {
      id: 9,
      code: "SEC-09",
      name: "Abyssal Thermal Shelf",
      description:
        "A volatile basalt shelf dotted with thin-crust pockets. High-output geysers demand careful perimeter separation.",
      cols: 22,
      rows: 15,
      seed: 9719,
      patches: [
        { shape: "rect", type: "basalt", x1: 1, y1: 1, x2: 20, y2: 13 },
        { shape: "ellipse", type: "thin", cx: 7, cy: 7, rx: 3.5, ry: 3.0 },
        { shape: "ellipse", type: "thin", cx: 15, cy: 7, rx: 3.5, ry: 3.0 },
        { shape: "ellipse", type: "pool", cx: 11, cy: 4, rx: 2.2, ry: 1.5 },
        { shape: "ellipse", type: "pool", cx: 11, cy: 11, rx: 2.2, ry: 1.5 },
      ],
      geysers: [
        { col: 6, row: 7, name: "West Abyss", pressure: 1.4, phase: 0.0 },
        { col: 11, row: 4, name: "Crown Pool", pressure: 1.2, phase: 1.3 },
        { col: 11, row: 11, name: "Sump Pool", pressure: 1.2, phase: 2.6 },
        { col: 16, row: 7, name: "East Abyss", pressure: 1.45, phase: 3.9 },
        { col: 11, row: 7, name: "Central Core", pressure: 1.5, phase: 5.1 },
      ],
      vents: [
        { col: 3, row: 3, intensity: 0.85 },
        { col: 18, row: 3, intensity: 0.85 },
        { col: 3, row: 12, intensity: 0.85 },
        { col: 18, row: 12, intensity: 0.85 },
        { col: 8, row: 4, intensity: 0.9 },
        { col: 14, row: 4, intensity: 0.9 },
        { col: 8, row: 10, intensity: 0.9 },
        { col: 14, row: 10, intensity: 0.9 },
      ],
      rigs: [
        { col: 2, row: 7, label: "RIG-W", angle: 0.0 },
        { col: 19, row: 7, label: "RIG-E", angle: 3.14 },
        { col: 7, row: 2, label: "RIG-NW", angle: 1.2 },
        { col: 15, row: 2, label: "RIG-NE", angle: 1.9 },
        { col: 11, row: 13, label: "RIG-S", angle: -1.57 },
      ],
      boundaries: [
        {
          label: "Core Containment",
          color: "#f59e0b",
          points: [
            { col: 8, row: 4.5 },
            { col: 14, row: 4.5 },
            { col: 14, row: 10 },
            { col: 8, row: 10 },
          ],
        },
      ],
    },
    {
      id: 10,
      code: "SEC-10",
      name: "Grand Geyser Convergence",
      description:
        "The full geothermal basin confluence: six active geysers, nine fumaroles, and five planimeter rigs across all terrain types.",
      cols: 24,
      rows: 16,
      seed: 10993,
      patches: [
        { shape: "ellipse", type: "pool", cx: 12, cy: 8, rx: 3.2, ry: 2.2 },
        { shape: "ellipse", type: "sulfur", cx: 5, cy: 4, rx: 3.0, ry: 2.2 },
        { shape: "ellipse", type: "sulfur", cx: 19, cy: 11, rx: 3.0, ry: 2.2 },
        { shape: "ellipse", type: "thin", cx: 19, cy: 4, rx: 2.6, ry: 2.0 },
        { shape: "ellipse", type: "thin", cx: 5, cy: 12, rx: 2.6, ry: 2.0 },
        { shape: "rect", type: "basalt", x1: 11, y1: 1, x2: 12, y2: 4 },
        { shape: "rect", type: "basalt", x1: 11, y1: 11, x2: 12, y2: 14 },
      ],
      geysers: [
        { col: 5, row: 4, name: "Aurora Jet", pressure: 1.3, phase: 0.2 },
        { col: 19, row: 4, name: "Zenith Bore", pressure: 1.35, phase: 1.1 },
        { col: 12, row: 8, name: "Convergence Prime", pressure: 1.6, phase: 2.2 },
        { col: 5, row: 12, name: "Cinder Spout", pressure: 1.25, phase: 3.4 },
        { col: 19, row: 12, name: "Saffron Plume", pressure: 1.3, phase: 4.5 },
        { col: 12, row: 3, name: "Basalt Crown", pressure: 1.15, phase: 5.4 },
      ],
      vents: [
        { col: 3, row: 8, intensity: 0.9 },
        { col: 8, row: 6, intensity: 0.85 },
        { col: 8, row: 10, intensity: 0.85 },
        { col: 16, row: 6, intensity: 0.85 },
        { col: 16, row: 10, intensity: 0.85 },
        { col: 21, row: 8, intensity: 0.9 },
        { col: 9, row: 2, intensity: 0.75 },
        { col: 15, row: 2, intensity: 0.75 },
        { col: 12, row: 13, intensity: 0.95 },
      ],
      rigs: [
        { col: 2, row: 2, label: "RIG-01", angle: 0.6 },
        { col: 21, row: 2, label: "RIG-02", angle: 2.5 },
        { col: 12, row: 5, label: "RIG-03", angle: 1.57 },
        { col: 2, row: 13, label: "RIG-04", angle: -0.6 },
        { col: 21, row: 13, label: "RIG-05", angle: -2.5 },
      ],
      boundaries: [
        {
          label: "Western Claim",
          color: "#38bdf8",
          points: [
            { col: 2.5, row: 2.5 },
            { col: 9.5, row: 2.5 },
            { col: 9.5, row: 13.5 },
            { col: 2.5, row: 13.5 },
          ],
        },
        {
          label: "Eastern Claim",
          color: "#34d399",
          points: [
            { col: 14.5, row: 2.5 },
            { col: 21.5, row: 2.5 },
            { col: 21.5, row: 13.5 },
            { col: 14.5, row: 13.5 },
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
      const grid = new BasinGrid(bp.cols, bp.rows, bp.seed, bp.patches);

      // Ensure tiles directly beneath geysers/pools stay consistent
      for (const g of bp.geysers) {
        const tile = grid.getTile(g.col, g.row);
        if (tile && tile.type === "basalt") {
          grid.setTileType(g.col, g.row, "sinter");
        }
      }

      return {
        blueprint: bp,
        grid,
        geysers: bp.geysers.map((g) => ({ ...g })),
        vents: bp.vents.map((v) => ({ ...v })),
        rigs: bp.rigs.map((r) => ({ ...r })),
        boundaries: bp.boundaries.map((b) => ({
          ...b,
          points: b.points.map((p) => ({ ...p })),
        })),
      };
    }
  }

  /* =========================================================================
   * 6. Ambient Steam & Mist Particle System
   * ========================================================================= */
  class ParticleSystem {
    constructor() {
      this.particles = [];
      this.spawnTimer = 0;
    }

    clear() {
      this.particles.length = 0;
    }

    update(dt, levelState, elapsed) {
      if (!levelState) return;
      const ts = ENGINE_CONFIG.tileSize;
      this.spawnTimer += dt;

      if (this.spawnTimer >= 0.08 && this.particles.length < ENGINE_CONFIG.maxParticles) {
        this.spawnTimer = 0;

        // Spawn soft steam puffs from vents
        for (const vent of levelState.vents) {
          if (Math.random() < 0.45 * vent.intensity) {
            this.particles.push({
              x: (vent.col + 0.5) * ts + (Math.random() - 0.5) * 10,
              y: (vent.row + 0.5) * ts + (Math.random() - 0.5) * 8,
              vx: 6 + Math.random() * 10,
              vy: -14 - Math.random() * 14,
              radius: 4 + Math.random() * 7,
              life: 0,
              maxLife: 1.5 + Math.random() * 1.2,
              color: "226, 232, 240",
            });
          }
        }

        // Spawn mist bursts from geysers near cycle peaks
        for (const geyser of levelState.geysers) {
          const cycle = Math.sin(elapsed * 1.4 + geyser.phase);
          if (cycle > 0.25 && Math.random() < 0.6) {
            this.particles.push({
              x: (geyser.col + 0.5) * ts + (Math.random() - 0.5) * 12,
              y: (geyser.row + 0.45) * ts,
              vx: (Math.random() - 0.4) * 14,
              vy: -24 - Math.random() * 20 * geyser.pressure,
              radius: 5 + Math.random() * 8,
              life: 0,
              maxLife: 1.1 + Math.random() * 0.9,
              color: "186, 230, 253",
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
  }

  /* =========================================================================
   * 7. Camera Controller (Pan, Zoom, Fit-to-Viewport)
   * ========================================================================= */
  class CameraController {
    constructor() {
      this.x = 0;
      this.y = 0;
      this.zoom = 1;
    }

    fitToGrid(cols, rows, viewWidth, viewHeight) {
      const worldW = cols * ENGINE_CONFIG.tileSize;
      const worldH = rows * ENGINE_CONFIG.tileSize;
      const padding = 64;
      const scaleX = (viewWidth - padding) / Math.max(1, worldW);
      const scaleY = (viewHeight - padding) / Math.max(1, worldH);
      this.zoom = Math.max(
        ENGINE_CONFIG.minZoom,
        Math.min(1.4, Math.min(scaleX, scaleY))
      );
      this.x = (viewWidth - worldW * this.zoom) / 2;
      this.y = (viewHeight - worldH * this.zoom) / 2;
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
    }
  }

  /* =========================================================================
   * 8. Canvas Renderer
   * ========================================================================= */
  class CanvasRenderer {
    constructor(canvas, assets) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.assets = assets;
      this.width = 0;
      this.height = 0;
      this.dpr = 1;
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(1, Math.floor(rect.width));
      this.height = Math.max(1, Math.floor(rect.height));
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    render(state) {
      const ctx = this.ctx;
      const { level, camera, particles, hoverTile, options, elapsed } = state;

      ctx.clearRect(0, 0, this.width, this.height);
      if (!level) return;

      ctx.save();
      ctx.translate(camera.x, camera.y);
      ctx.scale(camera.zoom, camera.zoom);

      const ts = ENGINE_CONFIG.tileSize;
      const worldW = level.grid.cols * ts;
      const worldH = level.grid.rows * ts;

      // Basin drop shadow & outer frame
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.fillRect(8, 10, worldW, worldH);

      this._drawTerrain(ctx, level.grid, ts, elapsed);

      if (options.showGrid) {
        this._drawGridLines(ctx, level.grid, ts);
      }

      if (hoverTile) {
        this._drawTileHover(ctx, hoverTile, ts);
      }

      if (options.showBoundaries) {
        this._drawBoundaries(ctx, level.boundaries, ts, elapsed);
      }

      this._drawSteamVents(ctx, level.vents, ts, elapsed);
      this._drawGeysers(ctx, level.geysers, ts, elapsed);
      this._drawPlanimeterRigs(ctx, level.rigs, ts, elapsed);
      this._drawParticles(ctx, particles);

      // Crisp basin perimeter frame
      ctx.strokeStyle = "rgba(56, 189, 248, 0.35)";
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, worldW, worldH);

      ctx.restore();
    }

    _drawTerrain(ctx, grid, ts, elapsed) {
      for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
          const tile = grid.tiles[row][col];
          const spec = TERRAIN_TYPES[tile.type] || TERRAIN_TYPES.sinter;
          const x = col * ts;
          const y = row * ts;

          ctx.fillStyle = tile.variation > 0.5 ? spec.fill : spec.altFill;
          ctx.fillRect(x, y, ts, ts);

          // Subtle terrain micro-detail
          if (tile.type === "pool") {
            const shimmer = 0.08 + 0.05 * Math.sin(elapsed * 2 + col + row);
            ctx.fillStyle = `rgba(125, 211, 252, ${shimmer.toFixed(3)})`;
            ctx.fillRect(x + 4, y + 4, ts - 8, ts - 8);
          } else if (tile.type === "thin") {
            ctx.strokeStyle = "rgba(248, 113, 113, 0.22)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x + 6, y + ts - 8);
            ctx.lineTo(x + ts * 0.55, y + ts * 0.45);
            ctx.lineTo(x + ts - 6, y + 10);
            ctx.stroke();
          } else if (tile.type === "sulfur" && tile.variation > 0.6) {
            ctx.fillStyle = "rgba(250, 204, 21, 0.14)";
            ctx.beginPath();
            ctx.arc(x + ts * 0.65, y + ts * 0.35, 5, 0, Math.PI * 2);
            ctx.fill();
          } else if (tile.type === "basalt") {
            ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
            ctx.fillRect(x + 2, y + 2, ts - 4, 3);
          }

          ctx.strokeStyle = spec.stroke;
          ctx.lineWidth = 0.75;
          ctx.strokeRect(x + 0.5, y + 0.5, ts - 1, ts - 1);
        }
      }
    }

    _drawGridLines(ctx, grid, ts) {
      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let c = 0; c <= grid.cols; c++) {
        const x = c * ts;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, grid.rows * ts);
      }
      for (let r = 0; r <= grid.rows; r++) {
        const y = r * ts;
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

        // Territory translucent fill
        ctx.fillStyle = boundary.color + "1F";
        ctx.fill();

        // Animated dashed planimeter boundary loop
        ctx.strokeStyle = boundary.color;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([8, 5]);
        ctx.lineDashOffset = -elapsed * 18;
        ctx.stroke();
        ctx.setLineDash([]);

        // Survey vertex pins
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

        // Territory label at centroid
        const centroid = boundary.points.reduce(
          (acc, p) => ({ x: acc.x + p.col * ts, y: acc.y + p.row * ts }),
          { x: 0, y: 0 }
        );
        centroid.x /= boundary.points.length;
        centroid.y /= boundary.points.length;

        ctx.font = "600 11px 'Segoe UI', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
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
        ctx.arc(cx, cy, ts * 0.34 + pulse * 3, 0, Math.PI * 2);
        ctx.stroke();

        if (sprite) {
          const size = ts * 0.78;
          ctx.drawImage(sprite, cx - size / 2, cy - size / 2, size, size);
        } else {
          ctx.fillStyle = "#334155";
          ctx.beginPath();
          ctx.ellipse(cx, cy + 4, 13, 8, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#0f172a";
          ctx.beginPath();
          ctx.ellipse(cx, cy + 4, 7, 4, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    _drawGeysers(ctx, geysers, ts, elapsed) {
      const sprite = this.assets.get("geyser");
      for (const geyser of geysers) {
        const cx = (geyser.col + 0.5) * ts;
        const cy = (geyser.row + 0.5) * ts;
        const wave = 0.5 + 0.5 * Math.sin(elapsed * 1.4 + geyser.phase);

        ctx.save();
        // Expanding thermal pressure ring
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.22 + wave * 0.35})`;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.arc(cx, cy, ts * (0.42 + wave * 0.24), 0, Math.PI * 2);
        ctx.stroke();

        if (sprite) {
          const size = ts * 0.88;
          ctx.drawImage(sprite, cx - size / 2, cy - size / 2, size, size);
        } else {
          ctx.fillStyle = "#0284c7";
          ctx.beginPath();
          ctx.arc(cx, cy, 14, 0, Math.PI * 2);
          ctx.fill();
        }

        // Geyser label tag
        ctx.font = "600 10px 'Cascadia Code', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "#bae6fd";
        ctx.fillText(geyser.name, cx, cy + ts * 0.48);
        ctx.restore();
      }
    }

    _drawPlanimeterRigs(ctx, rigs, ts, elapsed) {
      const sprite = this.assets.get("planimeterRig");
      for (const rig of rigs) {
        const cx = (rig.col + 0.5) * ts;
        const cy = (rig.row + 0.5) * ts;

        ctx.save();
        // Calibration scan ring
        ctx.strokeStyle = "rgba(245, 158, 11, 0.35)";
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(cx, cy, ts * 0.46, elapsed * 0.7, elapsed * 0.7 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        if (sprite) {
          const size = ts * 0.82;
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

        // Rig callsign
        ctx.font = "700 10px 'Cascadia Code', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "#fcd34d";
        ctx.fillText(rig.label, cx, cy - ts * 0.42);
        ctx.restore();
      }
    }

    _drawParticles(ctx, particles) {
      for (const p of particles) {
        const t = p.life / p.maxLife;
        const alpha = (1 - t) * 0.45;
        ctx.fillStyle = `rgba(${p.color}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /* =========================================================================
   * 9. HUD & Input Controller
   * ========================================================================= */
  class HUDController {
    constructor(engine) {
      this.engine = engine;
      this.el = {
        levelSelect: document.getElementById("levelSelect"),
        prevLevelBtn: document.getElementById("prevLevelBtn"),
        nextLevelBtn: document.getElementById("nextLevelBtn"),
        toggleGridBtn: document.getElementById("toggleGridBtn"),
        toggleBoundsBtn: document.getElementById("toggleBoundsBtn"),
        toggleAudioBtn: document.getElementById("toggleAudioBtn"),
        resetViewBtn: document.getElementById("resetViewBtn"),
        sectorStatusText: document.getElementById("sectorStatusText"),
        hoverTileText: document.getElementById("hoverTileText"),
        hoverTerrainText: document.getElementById("hoverTerrainText"),
        levelIndexPill: document.getElementById("levelIndexPill"),
        levelTitle: document.getElementById("levelTitle"),
        levelDescription: document.getElementById("levelDescription"),
        metricGrid: document.getElementById("metricGrid"),
        metricGeysers: document.getElementById("metricGeysers"),
        metricVents: document.getElementById("metricVents"),
        metricRigs: document.getElementById("metricRigs"),
      };
    }

    bind(levels) {
      // Populate 10-level selector
      this.el.levelSelect.innerHTML = "";
      levels.forEach((bp, idx) => {
        const option = document.createElement("option");
        option.value = String(idx);
        option.textContent = `${String(bp.id).padStart(2, "0")}. ${bp.name}`;
        this.el.levelSelect.appendChild(option);
      });

      this.el.levelSelect.addEventListener("change", (e) => {
        this.engine.loadLevel(Number(e.target.value));
      });

      this.el.prevLevelBtn.addEventListener("click", () => {
        this.engine.stepLevel(-1);
      });

      this.el.nextLevelBtn.addEventListener("click", () => {
        this.engine.stepLevel(1);
      });

      this.el.toggleGridBtn.addEventListener("click", () => {
        const active = this.engine.toggleOption("showGrid");
        this._syncToggleBtn(this.el.toggleGridBtn, active);
      });

      this.el.toggleBoundsBtn.addEventListener("click", () => {
        const active = this.engine.toggleOption("showBoundaries");
        this._syncToggleBtn(this.el.toggleBoundsBtn, active);
      });

      this.el.toggleAudioBtn.addEventListener("click", () => {
        const muted = this.engine.audio.toggleMute();
        this.el.toggleAudioBtn.classList.toggle("active", !muted);
        this.el.toggleAudioBtn.setAttribute("aria-pressed", String(!muted));
        this.el.toggleAudioBtn.textContent = muted ? "Audio: Muted" : "Audio: Active";
      });

      this.el.resetViewBtn.addEventListener("click", () => {
        this.engine.resetCamera();
      });
    }

    _syncToggleBtn(btn, active) {
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    }

    updateLevelInfo(index, total, levelState) {
      const bp = levelState.blueprint;
      this.el.levelSelect.value = String(index);
      this.el.levelIndexPill.textContent = `LVL ${String(bp.id).padStart(2, "0")}/${String(total).padStart(2, "0")}`;
      this.el.levelTitle.textContent = bp.name;
      this.el.levelDescription.textContent = bp.description;
      this.el.sectorStatusText.textContent = `${bp.code} • ${bp.name} (Render Scaffold)`;

      this.el.metricGrid.textContent = `${bp.cols} × ${bp.rows}`;
      this.el.metricGeysers.textContent = String(levelState.geysers.length);
      this.el.metricVents.textContent = String(levelState.vents.length);
      this.el.metricRigs.textContent = String(levelState.rigs.length);

      this.el.prevLevelBtn.disabled = index <= 0;
      this.el.nextLevelBtn.disabled = index >= total - 1;
    }

    updateHover(tile) {
      if (!tile) {
        this.el.hoverTileText.textContent = "--,--";
        this.el.hoverTerrainText.textContent = "Outside Grid";
        return;
      }
      const spec = TERRAIN_TYPES[tile.type];
      this.el.hoverTileText.textContent = `${tile.x},${tile.y}`;
      this.el.hoverTerrainText.textContent = spec ? spec.label : tile.type;
    }
  }

  /* =========================================================================
   * 10. Game Engine Lifecycle
   * ========================================================================= */
  class GameEngine {
    constructor() {
      this.canvas = document.getElementById("gameCanvas");
      this.assets = new AssetManager();
      this.audio = new AudioSystem();
      this.levels = new LevelRegistry(LEVEL_BLUEPRINTS);
      this.camera = new CameraController();
      this.particles = new ParticleSystem();
      this.renderer = new CanvasRenderer(this.canvas, this.assets);
      this.hud = new HUDController(this);

      this.currentLevelIndex = 0;
      this.levelState = null;
      this.hoverTile = null;
      this.options = {
        showGrid: true,
        showBoundaries: true,
      };

      this.elapsed = 0;
      this.lastTime = 0;
      this.isDragging = false;
      this.dragStart = { x: 0, y: 0 };
      this.cameraStart = { x: 0, y: 0 };
    }

    async init() {
      this.renderer.resize();
      this.hud.bind(this.levels.getAll());
      this._bindCanvasEvents();
      window.addEventListener("resize", () => {
        this.renderer.resize();
        this.resetCamera();
      });

      await this.assets.loadAll();
      this.loadLevel(0);
      this.lastTime = performance.now();
      requestAnimationFrame((ts) => this._loop(ts));
    }

    loadLevel(index) {
      const clamped = Math.max(0, Math.min(this.levels.getCount() - 1, index));
      this.currentLevelIndex = clamped;
      this.levelState = this.levels.instantiateLevel(clamped);
      this.particles.clear();
      this.hoverTile = null;
      this.resetCamera();
      this.hud.updateLevelInfo(clamped, this.levels.getCount(), this.levelState);
      this.hud.updateHover(null);
      this.audio.playPing(580 + clamped * 24);
    }

    stepLevel(delta) {
      this.loadLevel(this.currentLevelIndex + delta);
    }

    toggleOption(key) {
      this.options[key] = !this.options[key];
      return this.options[key];
    }

    resetCamera() {
      if (!this.levelState) return;
      this.camera.fitToGrid(
        this.levelState.grid.cols,
        this.levelState.grid.rows,
        this.renderer.width,
        this.renderer.height
      );
    }

    _bindCanvasEvents() {
      this.canvas.addEventListener("mousedown", (e) => {
        this.isDragging = true;
        this.dragStart = { x: e.clientX, y: e.clientY };
        this.cameraStart = { x: this.camera.x, y: this.camera.y };
      });

      window.addEventListener("mousemove", (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;

        if (this.isDragging) {
          this.camera.x = this.cameraStart.x + (e.clientX - this.dragStart.x);
          this.camera.y = this.cameraStart.y + (e.clientY - this.dragStart.y);
        }

        if (
          sx >= 0 &&
          sy >= 0 &&
          sx <= rect.width &&
          sy <= rect.height &&
          this.levelState
        ) {
          const world = this.camera.screenToWorld(sx, sy);
          const col = Math.floor(world.x / ENGINE_CONFIG.tileSize);
          const row = Math.floor(world.y / ENGINE_CONFIG.tileSize);
          const tile = this.levelState.grid.getTile(col, row);
          this.hoverTile = tile ? { col, row } : null;
          this.hud.updateHover(tile);
        } else {
          this.hoverTile = null;
          this.hud.updateHover(null);
        }
      });

      window.addEventListener("mouseup", () => {
        this.isDragging = false;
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

    _loop(timestamp) {
      const dt = Math.min(0.05, Math.max(0, (timestamp - this.lastTime) / 1000));
      this.lastTime = timestamp;
      this.elapsed += dt;

      this.particles.update(dt, this.levelState, this.elapsed);

      this.renderer.render({
        level: this.levelState,
        camera: this.camera,
        particles: this.particles.particles,
        hoverTile: this.hoverTile,
        options: this.options,
        elapsed: this.elapsed,
      });

      requestAnimationFrame((ts) => this._loop(ts));
    }
  }

  /* =========================================================================
   * Bootstrap & Global Debug Handle
   * ========================================================================= */
  window.addEventListener("DOMContentLoaded", () => {
    const engine = new GameEngine();
    window.GeyserPlanimeter = engine;
    engine.init();
  });
})();
