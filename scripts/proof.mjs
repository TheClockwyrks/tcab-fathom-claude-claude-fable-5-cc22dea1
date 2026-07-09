// Captures the proof-of-implementation artifacts (specs/proof.md) from the
// production build served under a non-root sub-path, by actually playing the
// game: a keyboard-driving bot that reads the debug state and paths with a
// BFS over the same maze data the game uses.
import { chromium } from 'playwright';
import { mkdir, rename, rm } from 'node:fs/promises';
import { COLS, ROWS, WALL, DEN, idx, normTile } from '../src/maze.js';
import './serve.mjs';

const URL_ = 'http://localhost:8080/runs/test-123/build/';
const PROOF = new URL('../proof/', import.meta.url).pathname;
const TMP = PROOF + 'tmp/';

const passable = (c, r) => {
  const t = normTile(c, r);
  return t && !WALL[idx(t.c, t.r)] && !DEN[idx(t.c, t.r)];
};
const DIRS = [
  { x: 1, y: 0, key: 'ArrowRight' },
  { x: -1, y: 0, key: 'ArrowLeft' },
  { x: 0, y: 1, key: 'ArrowDown' },
  { x: 0, y: -1, key: 'ArrowUp' },
];

function bfsField(tc, tr) {
  const f = new Int16Array(COLS * ROWS).fill(-1);
  const t0 = normTile(tc, tr);
  if (!t0 || !passable(t0.c, t0.r)) return f;
  f[idx(t0.c, t0.r)] = 0;
  const q = [t0];
  while (q.length) {
    const t = q.shift();
    const d = f[idx(t.c, t.r)];
    for (const dir of DIRS) {
      const n = normTile(t.c + dir.x, t.r + dir.y);
      if (n && passable(n.c, n.r) && f[idx(n.c, n.r)] === -1) {
        f[idx(n.c, n.r)] = d + 1;
        q.push(n);
      }
    }
  }
  return f;
}

function bestKey(field, c, r) {
  let best = Infinity;
  let key = null;
  for (const dir of DIRS) {
    const n = normTile(c + dir.x, r + dir.y);
    if (!n || !passable(n.c, n.r)) continue;
    const v = field[idx(n.c, n.r)];
    if (v !== -1 && v < best) {
      best = v;
      key = dir.key;
    }
  }
  return key;
}

const tileOf = (x, y) => ({ c: Math.floor((x - 64) / 32), r: Math.floor((y - 80) / 32) });

async function getState(page) {
  return page.evaluate(() => {
    const g = window.__fathom.game;
    if (!g) return null;
    return {
      appState: window.__fathom.app.state,
      phase: g.phase,
      score: g.score,
      lives: g.lives,
      depth: g.depth,
      trenchTime: g.trenchTime,
      sonarCd: g.sonarCd,
      inkCd: g.inkCd,
      glow: g.forager.glow,
      fx: g.forager.x,
      fy: g.forager.y,
      predators: g.predators.map((p) => ({
        kind: p.kind,
        state: p.state,
        x: p.x,
        y: p.y,
        huntT: p.huntT,
        markedT: p.markedT,
        lit: g.isLit(p),
      })),
    };
  });
}

let heldKey = null;
async function hold(page, key) {
  if (key === heldKey) return;
  if (heldKey) await page.keyboard.up(heldKey);
  heldKey = null;
  if (key) {
    await page.keyboard.down(key);
    heldKey = key;
  }
}

async function steerToward(page, s, tc, tr) {
  const { c, r } = tileOf(s.fx, s.fy);
  const key = bestKey(bfsField(tc, tr), c, r);
  await hold(page, key);
}

async function startRun(page) {
  await page.goto(URL_, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__fathom.game?.phase === 'playing', null, {
    timeout: 15000,
  });
}

async function untilPhase(page, phase, timeout = 30000) {
  await page.waitForFunction(
    (ph) => window.__fathom.game?.phase === ph || window.__fathom.app.state === 'gameover',
    phase,
    { timeout }
  );
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });
await rm(TMP, { recursive: true, force: true });
await mkdir(TMP, { recursive: true });

const problems = [];

// ---------------------------------------------------------------- stills ---
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text()));
  page.on('response', (res) => res.status() >= 400 && problems.push(`HTTP ${res.status()} ${res.url()}`));

  await page.goto(URL_, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: PROOF + 'title.png' });
  console.log('captured title.png');

  // Gameplay: wander and eat, ping on cooldown, screenshot when a predator is
  // visible (lit or sonar-marked).
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__fathom.game?.phase === 'playing');
  const targets = [
    [10, 16], [10, 12], [14, 9], [14, 6], [21, 9], [25, 12], [10, 14],
  ];
  let ti = 0;
  let shot = false;
  const deadline = Date.now() + 75000;
  while (!shot && Date.now() < deadline) {
    const s = await getState(page);
    if (!s || s.appState === 'gameover') break;
    if (s.phase !== 'playing') {
      await hold(page, null);
      await page.waitForTimeout(400);
      continue;
    }
    const { c, r } = tileOf(s.fx, s.fy);
    const [tc, tr] = targets[ti % targets.length];
    if (c === tc && r === tr) ti++;
    await steerToward(page, s, tc, tr);
    if (s.sonarCd === 0 && s.trenchTime > 4) await page.keyboard.press('Space');
    const seen = s.predators.some((p) => p.lit || p.markedT > 0.7);
    if (seen && s.trenchTime > 5) {
      await page.waitForTimeout(120);
      await page.screenshot({ path: PROOF + 'gameplay.png' });
      shot = true;
      console.log('captured gameplay.png at t=', s.trenchTime.toFixed(1));
    }
    await page.waitForTimeout(130);
  }
  if (!shot) problems.push('gameplay.png: no predator became visible in time');

  // Game over: chase loose predators until all lives are gone.
  const deadline2 = Date.now() + 240000;
  while (Date.now() < deadline2) {
    const s = await getState(page);
    if (!s) break;
    if (s.appState === 'gameover') break;
    if (s.phase !== 'playing') {
      await hold(page, null);
      await page.waitForTimeout(300);
      continue;
    }
    const loose = s.predators.filter((p) => p.state === 'loose');
    if (!loose.length) {
      await page.waitForTimeout(300);
      continue;
    }
    loose.sort((a, b) => Math.hypot(a.x - s.fx, a.y - s.fy) - Math.hypot(b.x - s.fx, b.y - s.fy));
    const t = tileOf(loose[0].x, loose[0].y);
    await steerToward(page, s, t.c, t.r);
    await page.waitForTimeout(120);
  }
  await hold(page, null);
  const end = await getState(page);
  if (end?.appState === 'gameover') {
    await page.waitForTimeout(700);
    await page.screenshot({ path: PROOF + 'game-over.png' });
    console.log('captured game-over.png, final score', end.score, 'depth', end.depth);
  } else {
    problems.push('game-over: never reached game over screen');
  }
  await page.close();
}

// ---------------------------------------------------------------- sonar clip
{
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: TMP, size: { width: 1280, height: 720 } },
  });
  const page = await ctx.newPage();
  await startRun(page);
  // Walk to (14,9), beside the den: the den interior (and anything waiting in
  // it) is ~8 corridor steps away through the gate, with no line of sight.
  const deadline = Date.now() + 30000;
  let there = false;
  while (Date.now() < deadline) {
    const s = await getState(page);
    if (!s || s.phase !== 'playing') {
      await page.waitForTimeout(200);
      continue;
    }
    const { c, r } = tileOf(s.fx, s.fy);
    if (c === 14 && r === 9 && s.trenchTime > 5.5) {
      there = true;
      break;
    }
    await steerToward(page, s, 14, 9);
    await page.waitForTimeout(120);
  }
  await hold(page, null);
  let marked = false;
  for (let attempt = 0; attempt < 4 && !marked; attempt++) {
    await page.waitForFunction(() => window.__fathom.game.sonarCd === 0, null, { timeout: 6000 });
    await page.keyboard.press('Space');
    await page.waitForTimeout(900);
    const s = await getState(page);
    marked = s.predators.some((p) => p.markedT > 0);
  }
  await page.waitForTimeout(1400);
  if (!there || !marked) problems.push(`sonar.webm: there=${there} marked=${marked}`);
  const video = page.video();
  await page.close();
  await ctx.close();
  await rename(await video.path(), PROOF + 'sonar.webm');
  console.log('captured sonar.webm');
}

// ----------------------------------------------------------------- hunt clip
{
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: TMP, size: { width: 1280, height: 720 } },
  });
  const page = await ctx.newPage();
  await startRun(page);
  // Brighten by grazing until the Lure takes the bait, flee a moment, then
  // ink it and confirm the fix is broken.
  const deadline = Date.now() + 90000;
  let phase = 'bait';
  let fleeUntil = 0;
  let done = false;
  while (Date.now() < deadline && !done) {
    const s = await getState(page);
    if (!s || s.phase !== 'playing') {
      await hold(page, null);
      await page.waitForTimeout(250);
      continue;
    }
    const lure = s.predators.find((p) => p.kind === 'lure');
    if (phase === 'bait') {
      // Graze toward the Lure to light up inside its detection range.
      const t = tileOf(lure.x, lure.y);
      await steerToward(page, s, t.c, t.r);
      if (lure.state === 'loose' && lure.huntT > 0) {
        phase = 'flee';
        fleeUntil = Date.now() + 1800;
      }
    } else if (phase === 'flee') {
      // Run so the chase reads on screen, then ink.
      const away = s.fx < 640 ? [34, 12] : [1, 12];
      await steerToward(page, s, away[0], away[1]);
      if (Date.now() > fleeUntil) {
        await page.keyboard.press('ShiftLeft');
        await page.waitForTimeout(700);
        const s2 = await getState(page);
        const l2 = s2.predators.find((p) => p.kind === 'lure');
        if (l2.huntT > 0) {
          fleeUntil = Date.now() + 1200; // ink on cooldown or missed; keep going
        } else {
          await page.waitForTimeout(1500);
          done = true;
        }
      }
    }
    await page.waitForTimeout(120);
  }
  await hold(page, null);
  if (!done) problems.push('hunt.webm: chase/shake sequence did not complete');
  const video = page.video();
  await page.close();
  await ctx.close();
  await rename(await video.path(), PROOF + 'hunt.webm');
  console.log('captured hunt.webm');
}

await browser.close();
await rm(TMP, { recursive: true, force: true });
if (problems.length) {
  console.error('PROBLEMS:\n' + problems.join('\n'));
  process.exit(1);
}
console.log('All proof artifacts captured.');
process.exit(0);
