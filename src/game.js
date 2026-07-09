// The world simulation: fixed-step tile movement, fog of war and lighting,
// sonar, ink, brightness, the three predators, the drifter, scoring, lives,
// and depth. All rules trace to specs/sensing.md, specs/movement.md,
// specs/predators.md and specs/flow.md.

import {
  COLS,
  ROWS,
  TILE,
  ORIGIN_X,
  ORIGIN_Y,
  WRAP_ROW,
  PLANKTON_SPOT,
  GATE,
  START,
  idx,
  normTile,
  isWall,
  openForForager,
  openForPredator,
  openForSound,
  tileCenterX,
  tileCenterY,
  colAt,
  rowAt,
} from './maze.js';
import { sfx } from './audio.js';

export const STEP = 1 / 120;
const SPAN = COLS * TILE;

const FORAGER_SPEED = 128;
const VISION_BASE = 96;
const VISION_GAIN = 64;
const GLOW_PER_PLANKTON = 0.34;
const GLOW_HALFLIFE = 0.9;

const SONAR_COOLDOWN = 3.5;
const SONAR_MARK = 1.5;
const INK_COOLDOWN = 8;
const INK_RADIUS = 80;
const INK_DURATION = 3;

const LURE_SPEED = 116;
const LURE_LINGER = 2;
const LISTENER_PATROL = 120;
const LISTENER_TOP = 184;
const LISTENER_ACCEL = 50;
const LISTENER_BRAKE = 220;
const LISTENER_TURN_MAX = 130;
const LISTENER_HEAR = 64;
const LISTENER_PING_EVERY = 3;
const LISTENER_HUNT = 5;
const FLARE_SPEED = 116;
const FLARE_RADIUS = 192;
const FLARE_HUNT = 4;

const CONTACT_DIST = 22;
const RELEASE_AT = { lure: 0, listener: 5, flarefish: 10 };

const DIRS = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Line of sight between two points: true when no wall tile lies strictly
// between them (the endpoint tiles themselves never block). Light travels
// straight — this is what makes walls cast shadows (specs/sensing.md).
export function los(x0, y0, x1, y1) {
  let c = colAt(x0);
  let r = rowAt(y0);
  const c1 = colAt(x1);
  const r1 = rowAt(y1);
  if (c === c1 && r === r1) return true;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const stepC = dx > 0 ? 1 : -1;
  const stepR = dy > 0 ? 1 : -1;
  // Parametric t to the next vertical / horizontal tile boundary.
  const boundX = ORIGIN_X + (c + (dx > 0 ? 1 : 0)) * TILE;
  const boundY = ORIGIN_Y + (r + (dy > 0 ? 1 : 0)) * TILE;
  let tMaxX = dx !== 0 ? (boundX - x0) / dx : Infinity;
  let tMaxY = dy !== 0 ? (boundY - y0) / dy : Infinity;
  const tDeltaX = dx !== 0 ? Math.abs(TILE / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(TILE / dy) : Infinity;
  for (let guard = 0; guard < COLS + ROWS + 4; guard++) {
    if (tMaxX < tMaxY) {
      c += stepC;
      tMaxX += tDeltaX;
    } else {
      r += stepR;
      tMaxY += tDeltaY;
    }
    if (c === c1 && r === r1) return true;
    if (isWall(c, r)) return false;
  }
  return true;
}

function segmentCircle(x0, y0, x1, y1, cx, cy, rad) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((cx - x0) * dx + (cy - y0) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const px = x0 + dx * t;
  const py = y0 + dy * t;
  return Math.hypot(cx - px, cy - py) <= rad;
}

// Corridor flood: how sound travels. BFS through non-wall tiles (den
// included) out to `range` steps, wrap tunnel included.
export function floodTiles(startC, startR, range) {
  const out = new Map(); // idx -> depth
  const t0 = normTile(startC, startR);
  if (!t0 || !openForSound(t0.c, t0.r)) return out;
  out.set(idx(t0.c, t0.r), 0);
  let frontier = [t0];
  for (let d = 1; d <= range; d++) {
    const next = [];
    for (const t of frontier) {
      for (const dir of DIRS) {
        const n = normTile(t.c + dir.x, t.r + dir.y);
        if (!n || !openForSound(n.c, n.r)) continue;
        const i = idx(n.c, n.r);
        if (!out.has(i)) {
          out.set(i, d);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return out;
}

// Grid-distance field toward a target tile, for greedy hunting.
function bfsField(targetC, targetR) {
  const field = new Int16Array(COLS * ROWS).fill(-1);
  const t0 = normTile(targetC, targetR);
  if (!t0) return field;
  field[idx(t0.c, t0.r)] = 0;
  const queue = [t0];
  while (queue.length) {
    const t = queue.shift();
    const d = field[idx(t.c, t.r)];
    for (const dir of DIRS) {
      const n = normTile(t.c + dir.x, t.r + dir.y);
      if (!n || !openForPredator(n.c, n.r)) continue;
      const i = idx(n.c, n.r);
      if (field[i] === -1) {
        field[i] = d + 1;
        queue.push(n);
      }
    }
  }
  return field;
}

// Moves an entity along corridor center lines, calling `decide(entity)` each
// time it sits exactly on a tile center. `decide` must leave `entity.dir`
// pointing at an enterable tile or null it to stop.
function advance(e, distance, decide) {
  let guard = 0;
  while (distance > 1e-7 && guard++ < 80) {
    if (!e.dir) {
      decide(e);
      if (!e.dir) return;
    }
    const c = Math.round((e.x - ORIGIN_X - TILE / 2) / TILE);
    const r = Math.round((e.y - ORIGIN_Y - TILE / 2) / TILE);
    const cx = ORIGIN_X + c * TILE + TILE / 2;
    const cy = ORIGIN_Y + r * TILE + TILE / 2;
    const ahead = (cx - e.x) * e.dir.x + (cy - e.y) * e.dir.y;
    const target = ahead > 1e-7 ? ahead : ahead + TILE;
    const step = Math.min(distance, target);
    e.x += e.dir.x * step;
    e.y += e.dir.y * step;
    distance -= step;
    if (e.x < ORIGIN_X) e.x += SPAN;
    else if (e.x > ORIGIN_X + SPAN) e.x -= SPAN;
    if (step >= target - 1e-7) {
      // Snap to the exact center to avoid drift, then decide.
      const nc = Math.round((e.x - ORIGIN_X - TILE / 2) / TILE);
      const nr = Math.round((e.y - ORIGIN_Y - TILE / 2) / TILE);
      e.x = ORIGIN_X + nc * TILE + TILE / 2;
      e.y = ORIGIN_Y + nr * TILE + TILE / 2;
      decide(e);
      if (!e.dir) return;
    }
  }
}

const entityTile = (e) => ({ c: colAt(e.x), r: rowAt(e.y) });

function openDirs(c, r, passable) {
  const out = [];
  for (const dir of DIRS) {
    const n = normTile(c + dir.x, r + dir.y);
    if (n && passable(n.c, n.r)) out.push(dir);
  }
  return out;
}

export class Game {
  constructor(depth = 1, score = 0, lives = 3) {
    this.score = score;
    this.lives = lives;
    this.depth = depth;
    this.time = 0; // wall time inside the run (all phases)
    this.rng = () => Math.random();
    this.popups = [];
    this.effects = [];
    this.resetTrench(depth, true);
  }

  get speedMult() {
    return Math.min(1 + 0.08 * (this.depth - 1), 1.4);
  }

  get sonarRange() {
    return Math.max(5, 9 - (this.depth - 1));
  }

  resetTrench(depth, fresh) {
    this.depth = depth;
    this.revealed = new Uint8Array(COLS * ROWS);
    this.tileGlow = new Float32Array(COLS * ROWS);
    this.light = new Float32Array(COLS * ROWS);
    this.plankton = new Uint8Array(PLANKTON_SPOT);
    this.planktonLeft = 0;
    for (const v of this.plankton) this.planktonLeft += v;
    this.drifter = null;
    this.drifterTimer = 25;
    this.inks = [];
    this.effects = [];
    this.resetPositions();
    this.startCountdown();
    if (!fresh) sfx.descend();
  }

  resetPositions() {
    this.forager = {
      x: tileCenterX(START.c),
      y: tileCenterY(START.r),
      dir: null,
      desired: null,
      glow: 0,
      anim: 0,
      facing: { x: -1, y: 0 },
    };
    this.sonarCd = 0;
    this.inkCd = 0;
    this.inks = [];
    this.trenchTime = 0;
    this.predators = [
      this.makePredator('lure', 17, 8),
      this.makePredator('listener', 16, 9),
      this.makePredator('flarefish', 19, 9),
    ];
    if (this.drifter) this.drifter = null;
  }

  makePredator(kind, c, r) {
    return {
      kind,
      x: tileCenterX(c),
      y: tileCenterY(r),
      dir: { x: c < GATE.c ? 1 : -1, y: 0 },
      facing: { x: 1, y: 0 },
      speed: 0,
      state: 'denned', // denned -> exiting -> loose (patrol/hunt via huntT)
      exitStep: 0,
      fix: null,
      field: null,
      fieldKey: '',
      huntT: 0,
      markedT: 0,
      markedX: 0,
      markedY: 0,
      anim: Math.random(),
      // Listener
      pingT: kind === 'listener' ? LISTENER_PING_EVERY : 0,
      pingFxT: 0,
      braking: false,
      // Flarefish: cycle so the first flare lands ~7s after it leaves the den.
      flareT: 5.6,
      flarePhase: 'idle',
    };
  }

  startCountdown() {
    this.phase = 'countdown';
    this.phaseT = 2.4;
    this.lastCountTick = 4;
  }

  // ------------------------------------------------------------------ input
  trySonar() {
    if (this.phase !== 'playing' || this.sonarCd > 0) return;
    this.sonarCd = SONAR_COOLDOWN;
    const t = entityTile(this.forager);
    const flooded = floodTiles(t.c, t.r, this.sonarRange);
    this.revealFlood(flooded, SONAR_MARK);
    for (const p of this.predators) {
      const pt = entityTile(p);
      if (flooded.has(idx(pt.c, pt.r))) {
        p.markedT = SONAR_MARK;
      }
      if (p.kind === 'listener' && p.state === 'loose') {
        // A pulse gives the Listener a precise fix and pulls it hard.
        p.fix = { c: t.c, r: t.r };
        p.huntT = LISTENER_HUNT;
      }
    }
    if (this.drifter && this.drifter.state !== 'exiting') {
      const dt2 = entityTile(this.drifter);
      if (flooded.has(idx(dt2.c, dt2.r))) this.drifter.markedT = SONAR_MARK;
    }
    this.effects.push({
      type: 'sonar',
      who: 'forager',
      x: this.forager.x,
      y: this.forager.y,
      age: 0,
      dur: 0.8,
      radius: this.sonarRange * TILE,
    });
    sfx.sonar();
  }

  tryInk() {
    if (this.phase !== 'playing' || this.inkCd > 0) return;
    this.inkCd = INK_COOLDOWN;
    this.inks.push({ x: this.forager.x, y: this.forager.y, t: INK_DURATION });
    sfx.ink();
  }

  revealFlood(flooded, glowTime) {
    for (const [i, depth] of flooded) {
      this.revealed[i] = 1;
      this.tileGlow[i] = Math.max(this.tileGlow[i], glowTime + depth * 0.03);
      // Light the rock faces bounding the flooded corridor too.
      const c = i % COLS;
      const r = (i / COLS) | 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const n = normTile(c + dc, r + dr);
          if (n && isWall(n.c, n.r)) {
            const j = idx(n.c, n.r);
            this.revealed[j] = 1;
            this.tileGlow[j] = Math.max(this.tileGlow[j], glowTime * 0.8);
          }
        }
      }
    }
  }

  // A sight line from a seeing predator to the forager, or the predator
  // itself, inside an ink cloud means the predator is blinded.
  inkBlinds(p) {
    for (const ink of this.inks) {
      if (Math.hypot(p.x - ink.x, p.y - ink.y) <= INK_RADIUS) return true;
      if (segmentCircle(p.x, p.y, this.forager.x, this.forager.y, ink.x, ink.y, INK_RADIUS))
        return true;
    }
    return false;
  }

  // ----------------------------------------------------------------- update
  update(dt, input) {
    this.time += dt;
    for (const pop of this.popups) pop.t -= dt;
    this.popups = this.popups.filter((p) => p.t > 0);
    for (const fx of this.effects) fx.age += dt;
    this.effects = this.effects.filter((fx) => fx.age < fx.dur);

    if (this.phase === 'countdown') {
      this.phaseT -= dt;
      const tick = Math.ceil(this.phaseT / 0.8);
      if (tick !== this.lastCountTick && tick > 0) {
        this.lastCountTick = tick;
        sfx.countTick();
      }
      this.updateLighting();
      if (this.phaseT <= 0) {
        this.phase = 'playing';
        sfx.dive();
      }
      return;
    }
    if (this.phase === 'caught') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        this.lives -= 1;
        if (this.lives <= 0) {
          this.phase = 'gameover';
          sfx.gameOver();
        } else {
          this.resetPositions();
          this.startCountdown();
        }
      }
      return;
    }
    if (this.phase === 'cleared') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) this.resetTrench(this.depth + 1, false);
      return;
    }
    if (this.phase !== 'playing') return;

    this.trenchTime += dt;
    this.sonarCd = Math.max(0, this.sonarCd - dt);
    this.inkCd = Math.max(0, this.inkCd - dt);
    for (const ink of this.inks) ink.t -= dt;
    this.inks = this.inks.filter((k) => k.t > 0);
    for (let i = 0; i < this.tileGlow.length; i++) {
      if (this.tileGlow[i] > 0) this.tileGlow[i] -= dt;
    }

    // Brightness decays toward dark: half its value every 0.9 s.
    this.forager.glow *= Math.pow(0.5, dt / GLOW_HALFLIFE);
    if (this.forager.glow < 0.005) this.forager.glow = 0;

    this.updateForager(dt, input);
    this.updatePredators(dt);
    this.updateDrifter(dt);
    this.updateLighting();
    this.checkContact();
  }

  get vision() {
    return VISION_BASE + VISION_GAIN * this.forager.glow;
  }

  updateForager(dt, input) {
    const f = this.forager;
    if (input.desired) f.desired = input.desired;
    // Reversing is allowed anywhere, not only at tile centers.
    if (f.dir && f.desired && f.desired.x === -f.dir.x && f.desired.y === -f.dir.y) {
      f.dir = f.desired;
      f.facing = f.dir;
    }
    const decide = (e) => {
      const { c, r } = entityTile(e);
      const can = (d) => {
        const n = normTile(c + d.x, r + d.y);
        return n && openForForager(n.c, n.r);
      };
      if (e.desired && can(e.desired)) {
        e.dir = e.desired;
      } else if (!(e.dir && can(e.dir))) {
        e.dir = null;
      }
      if (e.dir) e.facing = e.dir;
    };
    const before = { x: f.x, y: f.y };
    advance(f, FORAGER_SPEED * dt, decide);
    if (f.x !== before.x || f.y !== before.y) f.anim += dt;

    // Graze the plankton under the forager's center.
    const t = entityTile(f);
    const i = idx(t.c, t.r);
    if (this.plankton[i]) {
      this.plankton[i] = 0;
      this.planktonLeft -= 1;
      this.score += 10;
      f.glow = Math.min(1, f.glow + GLOW_PER_PLANKTON);
      sfx.eat(f.glow);
      if (this.planktonLeft <= 0) {
        this.score += 500;
        this.popups.push({ x: f.x, y: f.y - 18, text: '+500', t: 1.4 });
        this.phase = 'cleared';
        this.phaseT = 2.6;
      }
    }
  }

  predatorSpeed(p) {
    const m = this.speedMult;
    if (p.kind === 'lure') return LURE_SPEED * m;
    if (p.kind === 'flarefish') return FLARE_SPEED * m;
    return p.speed; // listener manages its own dynamic speed
  }

  updatePredators(dt) {
    for (const p of this.predators) {
      p.markedT = Math.max(0, p.markedT - dt);
      if (p.markedT > 0) {
        p.markedX = p.x;
        p.markedY = p.y;
      }
      const release = RELEASE_AT[p.kind];
      if (p.state === 'denned') {
        if (this.trenchTime >= release) {
          p.state = 'exiting';
          p.exitStep = 0;
        } else {
          this.idleInDen(p, dt);
          continue;
        }
      }
      if (p.state === 'exiting') {
        this.moveOutOfDen(p, dt);
        continue;
      }
      this.senseAndHunt(p, dt);
      this.movePredator(p, dt);
      this.updateTells(p, dt);
    }
  }

  idleInDen(p, dt) {
    // Drift gently back and forth inside the chamber.
    const speed = 36;
    p.x += p.dir.x * speed * dt;
    const minX = tileCenterX(GATE.c - 1) - 8;
    const maxX = tileCenterX(GATE.c + 2) + 8;
    if (p.x < minX) {
      p.x = minX;
      p.dir = { x: 1, y: 0 };
    } else if (p.x > maxX) {
      p.x = maxX;
      p.dir = { x: -1, y: 0 };
    }
    p.facing = p.dir;
    p.anim += dt;
  }

  moveOutOfDen(p, dt) {
    // Scripted: align with the gate column, rise through the gate to the
    // corridor above it, then join the maze.
    const gx = tileCenterX(GATE.c);
    const outY = tileCenterY(GATE.r - 1);
    const speed = 70;
    if (p.exitStep === 0) {
      const dx = gx - p.x;
      if (Math.abs(dx) <= speed * dt) {
        p.x = gx;
        p.exitStep = 1;
        p.dir = { x: 0, y: -1 };
      } else {
        p.dir = { x: Math.sign(dx), y: 0 };
        p.x += p.dir.x * speed * dt;
      }
    } else {
      p.y -= speed * dt;
      if (p.y <= outY) {
        p.y = outY;
        p.state = 'loose';
        p.speed = p.kind === 'listener' ? LISTENER_PATROL * this.speedMult : this.predatorSpeed(p);
        p.dir = this.rng() < 0.5 ? { x: -1, y: 0 } : { x: 1, y: 0 };
      }
    }
    p.facing = p.dir;
    p.anim += dt;
  }

  senseAndHunt(p, dt) {
    const f = this.forager;
    const d = dist(p, f);
    if (p.kind === 'lure') {
      // Senses your light: range grows with brightness, sight only.
      const range = 128 + 192 * f.glow;
      const blinded = this.inkBlinds(p);
      if (blinded) {
        p.huntT = 0;
        p.fix = null;
      } else if (d <= range && los(p.x, p.y, f.x, f.y)) {
        p.fix = entityTile(f);
        p.huntT = LURE_LINGER;
      } else {
        p.huntT = Math.max(0, p.huntT - dt);
      }
    } else if (p.kind === 'listener') {
      // Deaf to ink; hears you point-blank, and every sonar pulse (handled
      // in trySonar) gives it a 5 s fix.
      if (d <= LISTENER_HEAR) {
        p.fix = entityTile(f);
        p.huntT = Math.max(p.huntT, 0.8);
      } else {
        p.huntT = Math.max(0, p.huntT - dt);
      }
    } else {
      // Flarefish: blind between flares. Acquisition happens in updateTells
      // during the bloom; ink breaks it.
      if (this.inkBlinds(p)) p.huntT = 0;
      else p.huntT = Math.max(0, p.huntT - dt);
    }
  }

  movePredator(p, dt) {
    const hunting = p.huntT > 0 && p.fix;
    if (p.kind === 'listener') {
      const m = this.speedMult;
      if (p.braking) {
        p.speed = Math.max(LISTENER_TURN_MAX - 4, p.speed - LISTENER_BRAKE * dt);
        if (p.speed <= LISTENER_TURN_MAX - 4) p.braking = false;
      } else if (hunting) {
        p.speed = Math.min(
          LISTENER_TOP * m,
          Math.max(p.speed, LISTENER_PATROL * m) + LISTENER_ACCEL * m * dt
        );
      } else {
        p.speed = Math.max(LISTENER_PATROL * m, p.speed - LISTENER_BRAKE * dt);
        if (p.speed < LISTENER_PATROL * m) p.speed = LISTENER_PATROL * m;
      }
    } else {
      p.speed = this.predatorSpeed(p);
    }

    const decide = (e) => {
      const { c, r } = entityTile(e);
      const options = openDirs(c, r, openForPredator);
      if (!options.length) {
        e.dir = null;
        return;
      }
      const reverse = e.dir ? { x: -e.dir.x, y: -e.dir.y } : null;
      let candidates = options.filter((d) => !reverse || d.x !== reverse.x || d.y !== reverse.y);
      if (!candidates.length) candidates = options;
      let want;
      if (hunting) {
        const key = `${e.fix.c},${e.fix.r}`;
        if (e.fieldKey !== key) {
          e.field = bfsField(e.fix.c, e.fix.r);
          e.fieldKey = key;
        }
        let best = Infinity;
        const bests = [];
        for (const d of candidates) {
          const n = normTile(c + d.x, r + d.y);
          const v = e.field[idx(n.c, n.r)];
          const score = v === -1 ? 9999 : v;
          if (score < best - 0.5) {
            best = score;
            bests.length = 0;
            bests.push(d);
          } else if (Math.abs(score - best) <= 0.5) {
            bests.push(d);
          }
        }
        want = bests[Math.floor(this.rng() * bests.length)];
      } else {
        want = candidates[Math.floor(this.rng() * candidates.length)];
      }
      if (
        e.kind === 'listener' &&
        e.dir &&
        (want.x !== e.dir.x || want.y !== e.dir.y) &&
        e.speed > LISTENER_TURN_MAX
      ) {
        // Too fast to corner: overshoot straight through and brake.
        const straightOpen = (() => {
          const n = normTile(c + e.dir.x, r + e.dir.y);
          return n && openForPredator(n.c, n.r);
        })();
        e.braking = true;
        if (straightOpen) return; // keep dir
        e.speed = LISTENER_TURN_MAX - 4; // slammed into rock: forced stop
      }
      e.dir = want;
      e.facing = want;
    };
    advance(p, p.speed * dt, decide);
    p.anim += dt;
  }

  updateTells(p, dt) {
    if (p.kind === 'listener') {
      p.pingT -= dt;
      p.pingFxT = Math.max(0, p.pingFxT - dt);
      if (p.pingT <= 0) {
        p.pingT = LISTENER_PING_EVERY;
        p.pingFxT = 1.0;
        const t = entityTile(p);
        this.revealFlood(floodTiles(t.c, t.r, 3), 1.0);
        p.markedT = Math.max(p.markedT, 1.0);
        this.effects.push({
          type: 'sonar',
          who: 'listener',
          x: p.x,
          y: p.y,
          age: 0,
          dur: 0.7,
          radius: 3 * TILE,
        });
        sfx.listenerPing();
      }
    } else if (p.kind === 'flarefish') {
      p.flareT -= dt;
      if (p.flarePhase === 'idle' && p.flareT <= 0) {
        p.flarePhase = 'charge';
        p.flareT = 0.5;
        sfx.flareCharge();
      } else if (p.flarePhase === 'charge' && p.flareT <= 0) {
        p.flarePhase = 'bloom';
        p.flareT = 1.0;
        this.revealFlareArea(p);
        sfx.flareBloom();
      } else if (p.flarePhase === 'bloom') {
        // Acquire while the bloom is live: forager inside the lit radius,
        // in sight, and not screened by ink.
        const f = this.forager;
        if (
          dist(p, f) <= FLARE_RADIUS &&
          los(p.x, p.y, f.x, f.y) &&
          !this.inkBlinds(p)
        ) {
          p.fix = entityTile(f);
          p.huntT = FLARE_HUNT;
        }
        for (const q of this.predators) {
          if (q !== p && dist(p, q) <= FLARE_RADIUS && los(p.x, p.y, q.x, q.y))
            q.markedT = Math.max(q.markedT, 0.4);
        }
        if (this.drifter && dist(p, this.drifter) <= FLARE_RADIUS)
          this.drifter.markedT = Math.max(this.drifter.markedT, 0.4);
        if (p.flareT <= 0) {
          p.flarePhase = 'fade';
          p.flareT = 0.4;
        }
      } else if (p.flarePhase === 'fade' && p.flareT <= 0) {
        p.flarePhase = 'idle';
        p.flareT = 5.1;
      }
    }
  }

  // The flare lights everything in a straight line from the Flarefish out to
  // its radius: revealed and remembered, walls included.
  revealFlareArea(p) {
    const pc = colAt(p.x);
    const pr = rowAt(p.y);
    const range = Math.ceil(FLARE_RADIUS / TILE);
    for (let r = pr - range; r <= pr + range; r++) {
      for (let c = pc - range; c <= pc + range; c++) {
        const t = normTile(c, r);
        if (!t) continue;
        const tx = tileCenterX(t.c);
        const ty = tileCenterY(t.r);
        if (Math.hypot(tx - p.x, ty - p.y) > FLARE_RADIUS) continue;
        if (!los(p.x, p.y, tx, ty)) continue;
        const i = idx(t.c, t.r);
        this.revealed[i] = 1;
        this.tileGlow[i] = Math.max(this.tileGlow[i], 1.4);
      }
    }
  }

  updateDrifter(dt) {
    if (!this.drifter) {
      if (this.planktonLeft > 0) {
        this.drifterTimer -= dt;
        if (this.drifterTimer <= 0) {
          this.drifterTimer = 25;
          this.drifter = {
            x: tileCenterX(GATE.c),
            y: tileCenterY(GATE.r - 1),
            dir: this.rng() < 0.5 ? { x: -1, y: 0 } : { x: 1, y: 0 },
            facing: { x: 1, y: 0 },
            life: 12,
            markedT: 0,
            markedX: 0,
            markedY: 0,
            anim: 0,
          };
        }
      }
      return;
    }
    const d = this.drifter;
    d.life -= dt;
    d.anim += dt;
    d.markedT = Math.max(0, d.markedT - dt);
    if (d.markedT > 0) {
      d.markedX = d.x;
      d.markedY = d.y;
    }
    if (d.life <= 0) {
      this.drifter = null;
      return;
    }
    const decide = (e) => {
      const { c, r } = entityTile(e);
      const options = openDirs(c, r, openForForager);
      if (!options.length) {
        e.dir = null;
        return;
      }
      const reverse = e.dir ? { x: -e.dir.x, y: -e.dir.y } : null;
      let candidates = options.filter((x) => !reverse || x.x !== reverse.x || x.y !== reverse.y);
      if (!candidates.length) candidates = options;
      e.dir = candidates[Math.floor(this.rng() * candidates.length)];
      e.facing = e.dir;
    };
    advance(d, 64 * dt, decide);
    // Eaten?
    if (dist(d, this.forager) <= 20) {
      this.score += 200;
      this.popups.push({ x: d.x, y: d.y - 16, text: '+200', t: 1.4 });
      this.drifter = null;
      sfx.drifter();
    }
  }

  // Per-tick lighting: the passive line-of-sight pocket around the forager
  // plus decaying sonar/flare glow. Newly lit tiles become revealed.
  updateLighting() {
    const f = this.forager;
    const V = this.vision;
    this.light.fill(0);
    const fc = colAt(f.x);
    const fr = rowAt(f.y);
    const range = Math.ceil(V / TILE) + 1;
    for (let r = fr - range; r <= fr + range; r++) {
      for (let c = fc - range; c <= fc + range; c++) {
        const t = normTile(c, r);
        if (!t) continue;
        const tx = tileCenterX(t.c);
        const ty = tileCenterY(t.r);
        const d = Math.hypot(tx - f.x, ty - f.y);
        if (d > V + 12) continue;
        if (!los(f.x, f.y, tx, ty)) continue;
        const i = idx(t.c, t.r);
        const inner = V * 0.55;
        const factor = d <= inner ? 1 : Math.max(0, 1 - (d - inner) / (V - inner + 12));
        if (factor > 0.02) {
          this.light[i] = Math.max(this.light[i], factor);
          this.revealed[i] = 1;
        }
      }
    }
    for (let i = 0; i < this.tileGlow.length; i++) {
      const g = this.tileGlow[i];
      if (g > 0) {
        const factor = Math.min(1, g / 0.5) * 0.95;
        if (factor > this.light[i]) this.light[i] = factor;
      }
    }
  }

  // Is a moving thing currently visible to the player (lit right now)?
  isLit(e) {
    const t = normTile(colAt(e.x), rowAt(e.y));
    if (!t) return false;
    return this.light[idx(t.c, t.r)] > 0.08;
  }

  checkContact() {
    for (const p of this.predators) {
      if (p.state === 'denned' || p.state === 'exiting') continue;
      if (dist(p, this.forager) <= CONTACT_DIST) {
        this.phase = 'caught';
        this.phaseT = 1.3;
        this.caughtBy = p.kind;
        sfx.caught();
        return;
      }
    }
  }
}
