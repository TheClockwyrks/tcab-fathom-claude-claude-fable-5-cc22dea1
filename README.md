# Fathom — Hunt in the Dark

**Fathom** is a bioluminescent deep-sea maze chase that runs entirely in the
browser. You are a small glowing forager grazing plankton in a pitch-dark
trench while three predators hunt you — each keyed to a different signal you
give off. The trench starts unseen: your own light shows only what is in a
straight line of sight, while a **sonar pulse** floods through the corridors
and reveals what waits around the bend — at the cost of being heard.

- **The Lure** (amber) hunts your **light**. Eating plankton brightens you,
  widening your vision *and* its detection range. Go dim, or blind it with ink.
- **The Listener** (violet) hunts **sound**. Every sonar ping hands it your
  position; ink means nothing to it. It outruns you on a straightaway but
  cannot corner at speed — juke it down a side corridor.
- **The Flarefish** (orange) is blind between its own **flares**. Its bloom
  telegraphs, maps the trench for you, and acquires you only if you are caught
  standing in the light.

Clear every plankton to descend to a deeper, faster trench. Three lives.
Everything is rendered on Canvas 2D from the provided sprite-sheet art at a
fixed 1280×720 logical stage; no backend, no network calls, no credentials.

## Controls

| Key | Action |
| --- | --- |
| Arrow keys / `WASD` | Set the desired direction (buffered at junctions) |
| `Space` | Sonar pulse (3.5 s cooldown) |
| `Shift` | Ink cloud — blinds the Lure and Flarefish, never the Listener (8 s cooldown) |
| `Esc` / `P` | Pause |
| `Enter` / `Space` | Confirm in menus, `Esc` back |
| `M` | Toggle audio mute |

## Install & run

Requires Node.js (with npm). No other toolchain.

```sh
npm ci            # install dependencies (uses the committed package-lock.json)
npm run dev       # development server with hot reload
npm run build     # static production build -> dist/ (works at any base path)
npm run preview   # serve the production build locally
```

The build output in `dist/` is fully static and uses only page-relative URLs,
so it can be served as-is from any directory or sub-path.

## Verification scripts

- `node scripts/validate-maze.mjs` — checks the maze layout against every
  constraint in `specs/playfield.md` (symmetry, connectivity, no dead ends,
  no open blocks, den/gate/wrap geometry).
- `node scripts/sim-test.mjs` — headless simulation checks of the key
  behaviors (sensing, sonar, ink, predator rules, lives, depth scaling).
- `node scripts/smoke.mjs` — builds must already exist in `dist/`; serves it
  from a non-root sub-path, loads it in headless Chromium, and fails on any
  console error or 404.
- `node scripts/proof.mjs` — plays the game with a keyboard-driving bot and
  captures the proof screenshots and clips into `proof/`.

## Project layout

- `src/` — game source (plain ES modules, bundled by Vite).
- `assets/` — the provided sprite-sheet art the game renders from.
- `specs/` — the design specification the game implements.
- `reference/` — visual-target screenshots for the key screens.
- `proof/` — captured proof-of-implementation screenshots and clips.
