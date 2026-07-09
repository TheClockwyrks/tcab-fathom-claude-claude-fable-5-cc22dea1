// Headless simulation checks of the key behaviors listed in specs/flow.md,
// run directly against the Game class (no browser needed).
import { Game, STEP, los, floodTiles } from '../src/game.js';
import { COLS, idx, tileCenterX, tileCenterY, colAt, rowAt, START, GATE } from '../src/maze.js';

let failures = 0;
const check = (name, cond) => {
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name);
  if (!cond) failures++;
};

const tick = (g, seconds, input = {}) => {
  for (let t = 0; t < seconds; t += STEP) g.update(STEP, input);
};

// --- brightness, vision, decay ---------------------------------------------
{
  const g = new Game();
  g.phase = 'playing';
  check('vision starts at 96', g.vision === 96);
  g.forager.glow = 1;
  check('vision at full glow is 160', g.vision === 160);
  tick(g, 2.5, {});
  check('glow decays to near dark within ~2.5s', g.forager.glow < 0.15);
}

// --- eating raises glow and score -------------------------------------------
{
  const g = new Game();
  g.phase = 'playing';
  const s0 = g.score;
  tick(g, 1.0, { desired: { x: -1, y: 0 } });
  check('moving eats plankton (score rises)', g.score > s0);
  check('eating brightens the forager', g.forager.glow > 0.3);
}

// --- sonar floods around corners, marks predators, draws the Listener -------
{
  const g = new Game();
  g.phase = 'playing';
  g.trenchTime = 20; // all released
  for (const p of g.predators) p.state = 'loose';
  const listener = g.predators.find((p) => p.kind === 'listener');
  // Place the listener around a corner from the start tile: same row corridor
  // then up a side corridor; use a tile ~5 corridor steps away without LOS.
  listener.x = tileCenterX(14);
  listener.y = tileCenterY(14);
  const f = g.forager; // at (17,16)
  check('no line of sight to listener around corner', !los(f.x, f.y, listener.x, listener.y));
  const flooded = floodTiles(17, 16, g.sonarRange);
  check('flood reaches around the corner', flooded.has(idx(14, 14)));
  g.trySonar();
  check('sonar marks predator around corner', listener.markedT > 0);
  check('sonar gives the Listener a 5s fix', listener.huntT === 5 && listener.fix.c === 17);
  check('sonar goes on 3.5s cooldown', Math.abs(g.sonarCd - 3.5) < 1e-9);
  const revealedFar = g.revealed[idx(14, 14)] === 1;
  check('flooded tiles become revealed', revealedFar);
  tick(g, 0.5, {});
  check('listener accelerates over patrol speed while hunting', listener.speed > 120);
}

// --- listener cannot corner above 130 px/s ----------------------------------
{
  const g = new Game();
  g.phase = 'playing';
  g.trenchTime = 20;
  const listener = g.predators.find((p) => p.kind === 'listener');
  listener.state = 'loose';
  // Sprint east along row 12 (the long straight), fix far east then move fix
  // north to force a desired turn at high speed.
  listener.x = tileCenterX(4);
  listener.y = tileCenterY(12);
  listener.dir = { x: 1, y: 0 };
  listener.speed = 184;
  listener.fix = { c: 25, r: 12 };
  listener.huntT = 99;
  // At col 10 there's a junction north; retarget to (10,9) once close.
  let overshot = false;
  for (let t = 0; t < 3; t += STEP) {
    if (colAt(listener.x) >= 9 && rowAt(listener.y) === 12) listener.fix = { c: 10, r: 9 };
    g.updatePredators(STEP);
    if (rowAt(listener.y) === 12 && colAt(listener.x) > 10 && listener.speed > 130) overshot = true;
  }
  check('listener overshoots a junction at speed (juke works)', overshot);
}

// --- lure senses by light and is blinded by ink ------------------------------
{
  const g = new Game();
  g.phase = 'playing';
  g.trenchTime = 20;
  const lure = g.predators.find((p) => p.kind === 'lure');
  lure.state = 'loose';
  // Straight down the row-16 corridor, 5 tiles away, clear LOS.
  lure.x = tileCenterX(START.c - 5);
  lure.y = tileCenterY(16);
  g.forager.glow = 0;
  g.senseAndHunt(lure, STEP);
  check('dim forager at 5 tiles is NOT sensed (R=128)', lure.huntT === 0);
  g.forager.glow = 1;
  g.senseAndHunt(lure, STEP);
  check('bright forager at 5 tiles IS sensed (R=320)', lure.huntT > 0);
  g.inks.push({ x: g.forager.x, y: g.forager.y, t: 3 });
  g.senseAndHunt(lure, STEP);
  check('ink blinds the lure (fix lost immediately)', lure.huntT === 0);
}

// --- listener ignores ink ----------------------------------------------------
{
  const g = new Game();
  g.phase = 'playing';
  g.trenchTime = 20;
  const listener = g.predators.find((p) => p.kind === 'listener');
  listener.state = 'loose';
  listener.x = tileCenterX(START.c - 1);
  listener.y = tileCenterY(16);
  g.inks.push({ x: g.forager.x, y: g.forager.y, t: 3 });
  g.senseAndHunt(listener, STEP);
  check('listener hears point-blank through ink', listener.huntT > 0);
}

// --- flarefish acquires only in the bloom, ink breaks it ---------------------
{
  const g = new Game();
  g.phase = 'playing';
  g.trenchTime = 20;
  const ff = g.predators.find((p) => p.kind === 'flarefish');
  ff.state = 'loose';
  ff.x = tileCenterX(START.c - 3);
  ff.y = tileCenterY(16);
  ff.flarePhase = 'idle';
  ff.flareT = 0.001;
  g.updateTells(ff, STEP); // idle -> charge
  check('flare telegraphs with a charge phase', ff.flarePhase === 'charge');
  ff.flareT = 0.001;
  g.updateTells(ff, STEP); // charge -> bloom
  check('flare blooms after charge', ff.flarePhase === 'bloom');
  g.updateTells(ff, STEP); // first live bloom tick
  check('bloom acquires the forager inside the radius', ff.huntT > 0);
  check('bloom reveals its area', g.revealed[idx(START.c - 3, 16)] === 1);
  ff.huntT = 0;
  g.inks.push({ x: g.forager.x, y: g.forager.y, t: 3 });
  g.updateTells(ff, STEP);
  check('ink breaks flare acquisition', ff.huntT === 0);
}

// --- contact costs a life; positions reset -----------------------------------
{
  const g = new Game();
  g.phase = 'playing';
  g.trenchTime = 20;
  const lure = g.predators.find((p) => p.kind === 'lure');
  lure.state = 'loose';
  lure.x = g.forager.x + 10;
  lure.y = g.forager.y;
  g.checkContact();
  check('contact triggers caught phase', g.phase === 'caught');
  tick(g, 1.5, {});
  check('life lost after caught', g.lives === 2);
  check('countdown before control resumes', g.phase === 'countdown');
  check('predators back in the den', g.predators.every((p) => p.state === 'denned'));
  const fogCount = g.revealed.reduce((a, b) => a + b, 0);
  check('fog memory persists across a life', fogCount > 0);
}

// --- clearing all plankton descends; depth scales difficulty -----------------
{
  const g = new Game();
  g.phase = 'playing';
  // Eat everything but one by fiat, then eat the last one for real.
  const t = { c: START.c, r: START.r };
  for (let i = 0; i < g.plankton.length; i++) {
    if (g.plankton[i] && i !== idx(t.c, t.r)) {
      g.plankton[i] = 0;
      g.planktonLeft--;
    }
  }
  const s0 = g.score;
  tick(g, 0.05, {}); // standing on start tile eats it
  check('clearing the trench pays +500 and the plankton', g.score >= s0 + 510);
  check('trench cleared interstitial', g.phase === 'cleared');
  tick(g, 3, {});
  check('descended to depth 2', g.depth === 2);
  check('fog reset on descent', g.revealed.reduce((a, b) => a + b, 0) < 40);
  check('plankton refilled', g.planktonLeft > 300);
  check('predator speed scales with depth', Math.abs(g.speedMult - 1.08) < 1e-9);
  check('sonar range shrinks with depth', g.sonarRange === 8);
  const g6 = new Game(7);
  check('speed multiplier caps at 1.40 (depth 7)', Math.abs(g6.speedMult - 1.4) < 1e-9);
  check('sonar range floors at 5', new Game(9).sonarRange === 5);
}

// --- den release schedule ----------------------------------------------------
{
  const g = new Game();
  g.phase = 'playing';
  tick(g, 1, {});
  const by = Object.fromEntries(g.predators.map((p) => [p.kind, p.state]));
  check('lure released at t=0', by.lure !== 'denned');
  check('listener still denned before 5s', by.listener === 'denned');
  check('flarefish still denned before 10s', by.flarefish === 'denned');
  tick(g, 5, {});
  check('listener released after 5s', g.predators.find((p) => p.kind === 'listener').state !== 'denned');
  tick(g, 5, {});
  check('flarefish released after 10s', g.predators.find((p) => p.kind === 'flarefish').state !== 'denned');
}

// --- passive light does not cross walls --------------------------------------
{
  const g = new Game();
  g.phase = 'playing';
  g.updateLighting();
  // Start (17,16): row 15 above at col 17 is wall; (17,14) is open but behind
  // that wall, with no straight sight line.
  check('wall face is lit', g.light[idx(17, 15)] > 0);
  check('tile behind wall is dark (no seeing through rock)', g.light[idx(17, 14)] === 0);
  check('unrevealed far tile stays unrevealed', g.revealed[idx(1, 1)] === 0);
}

console.log(failures ? `\n${failures} FAILURES` : '\nAll simulation checks passed.');
process.exit(failures ? 1 : 0);
