# Geyser Planimeter

**Geyser Planimeter** is a 2D HTML5 Canvas strategy game set inside volatile geothermal geyser basins. Pilot a Vent-Steam Planimeter Rig across grid-based terrain, trace closed boundaries around unclaimed silica shelves and active geyser nodes, manage dual battery reserves (`Battery A` and `Battery B`), and survive escalating 5-phase eruption pressure cycles across 10 handcrafted levels.

---

## Gameplay Objective

Each level challenges you to capture an **exact total territory area** (`2.5 m²` per grid cell) — and, from Level 2 onward, complete **separate exact-area objectives** across individual geyser nodes or basin sections — without overshooting or triggering containment failure.

### Core Mechanics
- **Boundary Wheel Tracing**: Leave green `Safe Zone` pads or cyan `Player Territory` onto `Unclaimed` ground to draw a live survey trace. Return cleanly to connected owned territory (or close a 4+ step loop) to enclose and capture cells via exact flood-fill area calculation.
- **Exact Area Enforcement**: Traces that overshoot either the level's remaining total area or a section's remaining node target are rejected with visual/audio feedback so you can re-trace cleanly.
- **Dual-Battery System & High-Speed Dash**:
  - **Battery A (Drive Core)** tracks standard movement drain on later basins and recharges on `Safe Zone` pads (or slowly when idle).
  - **Battery B (Dash Core)** fuels high-speed multi-cell dash bursts (you can also switch Dash Source between Battery A and B in the HUD). Normal movement still works if dash energy runs low.
- **5-Phase Eruption Cycles & Steam Hazards**: Basins cycle through `Calm` → `Pressure building` → `Eruption warning` → `Active eruption` → `Recovery`, displaying live HUD & on-canvas countdown timers, temporarily blocking `blockedRoutes` with steam, and creating thermal `Hazard Zones`.
- **Win & Lose Conditions**:
  - **Win**: Reach the exact total area target and complete all required geyser node objectives. Completing Level 10 triggers a special celebratory fireworks animation and Championship Completion screen.
  - **Lose**: Exceed the sector's safe eruption limit, remain inside a volatile `Hazard Zone` for over `3.2s`, or drain both `Battery A` and `Battery B` to zero outside a `Safe Zone` for over `2.2s`.
- **Persistent Progression**: Completing a level unlocks the next sector and saves unlocked/completed progress automatically in `localStorage` (`geyser_planimeter_progress_v1`). Unlocked levels can be replayed at any time, or wiped via **Reset Progress**.

---

## Controls

| Action | Keyboard | Mouse / On-Screen UI |
| :--- | :--- | :--- |
| **Move Planimeter Rig** | `WASD` or `Arrow Keys` | Click any tile on the Canvas (auto-pathfinds around obstacles) or use the on-screen 4-way D-Pad |
| **High-Speed Dash** | Hold `Shift`, or press configurable hotkey (`Space` / `Q` / `E` / `F`) | Click **DASH ⚡** button, D-Pad center `⚡`, or toggle **Mode: Dash ⚡** |
| **Select Dash Battery** | — | Click **Battery A** / **Battery B** HUD gauges or **Bat A/B** toggle |
| **Pan / Zoom Camera** | — | Click & drag Canvas to pan; Mouse Wheel to zoom; **Fit Grid** resets view |
| **Pause / Resume** | `P` or `Esc` | Header **Pause / Resume** button |
| **Instant Restart** | `R` | Header **Restart** button |
| **Audio Mute & Volume** | — | Header **Audio: Muted/Active** toggle and **Volume** slider |

---

## All 10 Playable Levels

| # | Code | Name | Grid | Target Area | Focus & Mechanics |
| :---: | :---: | :--- | :---: | :---: | :--- |
| **1** | `SEC-01` | **Calm Basin** | `10 × 8` | `45.0 m²` | Beginner tutorial introducing movement, wheel tracing, exact area capture, optional dashes, and `150/150` battery energy with dangerous eruptions disabled (`Calm`). |
| **2** | `SEC-02` | **Twin Vent Basin** | `16 × 11` | `95.0 m²` | Two separate geyser nodes (**West Vent `45.0 m²`**, **East Vent `50.0 m²`**) across a basalt ridge, dual-battery drain (`0.5/step` on A), and gentle `24.0s` eruption warnings. |
| **3** | `SEC-03` | **Steam Crossing** | `16 × 12` | `115.0 m²` | Introduces persistent steam fissure obstacles (`8` cells), periodic crossing blockages, two node targets (**West `55.0 m²`**, **East `60.0 m²`**), and predictable `20.0s` pressure cycles. |
| **4** | `SEC-04` | **Battery Pressure** | `18 × 12` | `140.0 m²` | Tight dual-battery reserves (`65/90` Bat A, `60/80` Bat B), stepped L-wing claims (**North Wing `70.0 m²`**, **South Wing `70.0 m²`**), and strategic dash bursts across spine gates. |
| **5** | `SEC-05` | **Eruption Warning** | `18 × 13` | `160.0 m²` | Frequent `13.2s` eruption cycles with urgent `2.8s` warning countdown timers sealing 6 radial lagoon causeways across 3 rim targets (`50.0`, `55.0`, `55.0 m²`). |
| **6** | `SEC-06` | **Split Territory** | `20 × 14` | `195.0 m²` | Cross-fault basin divided into 4 quadrants (**NW `45.0`**, **NE `50.0`**, **SW `45.0`**, **SE `55.0 m²`**), `14` steam locks, complex stepped territory shapes, and combined battery routing. |
| **7** | `SEC-07` | **Rapid Dash Basin** | `22 × 13` | `165.0 m²` | Long 22-column thermal canyon expressways requiring fast `5`-step dash bursts (`14` drain), pressure repositioning, and 3 sprint targets (`50.0`, `60.0`, `55.0 m²`). |
| **8** | `SEC-08` | **Volcanic Grid** | `22 × 14` | `240.0 m²` | Dense 4-chamber basalt matrix (`55.0`, `60.0`, `60.0`, `65.0 m²`), `14` steam chimneys, `8` periodically blocked conduits, thin-crust hazard zones, and tighter battery limits. |
| **9** | `SEC-09` | **Pressure Network** | `22 × 15` | `205.0 m²` | `5` geyser nodes firing on staggered, overlapping eruption sub-cycles (`13.4s`), `8` manifold bridges, and 3 targets (**West `70.0`**, **Center `65.0`**, **East `70.0 m²`**). |
| **10** | `SEC-10` | **Geothermal Master** | `24 × 16` | `265.0 m²` | Championship finale uniting `6` geysers on overlapping `13.2s` cycles, `16` steam obstacles, `8` blocked gates, dual-battery endurance, 4 quadrant targets (`65`, `65`, `65`, `70 m²`), and the final victory screen. |

---

## Project Structure

```text
hard game 1/
├── index.html               # Game layout, telemetry HUD, menus, instructions, & overlays
├── style.css                # Responsive dark geothermal UI, HUD meters, & victory modal styling
├── game.js                  # State manager, grid & flood-fill capture, rig controller, eruption engine, Web Audio, Canvas renderer, & 10 levels
├── README.md                # Project documentation & local setup instructions
├── assets/
│   ├── basin-tileset.json   # Terrain palette and tile metadata
│   └── emblem.svg           # Header icon & favicon
├── audio/
│   └── soundbank.json       # Synthesized Web Audio SFX cue registry
└── sprites/
    ├── geothermal-rock.svg
    ├── geyser.svg
    ├── planimeter-rig.svg
    ├── steam-vent.svg
    └── warning-marker.svg
```

---

## Running the Game Locally

Geyser Planimeter uses zero external dependencies or build steps and works directly in any modern browser.

### Option 1: Open Directly
Double-click `index.html` (or open `file:///.../index.html` in Chrome, Edge, Firefox, or Safari). All SVG assets load cleanly and Web Audio initializes automatically when you toggle Audio on.

### Option 2: Run via Local Static Server (Recommended)
From the project root directory, start any lightweight local static server:

```bash
# Using Python 3
python -m http.server 8080

# Or using Node.js (npx)
npx serve .
```

Then open `http://localhost:8080` in your browser.
