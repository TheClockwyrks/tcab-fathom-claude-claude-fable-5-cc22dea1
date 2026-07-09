// Smoke test: serve the production build from a non-root sub-path, load it in
// headless Chromium, and fail on any console error, page error, or 404.
import { chromium } from 'playwright';
import './serve.mjs';

const URL_ = 'http://localhost:8080/runs/test-123/build/';

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

const problems = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
});
page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
page.on('response', (res) => {
  if (res.status() >= 400) problems.push(`HTTP ${res.status()}: ${res.url()}`);
});

await page.goto(URL_, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);

const state = await page.evaluate(() => window.__fathom?.app?.state);
if (state !== 'title') problems.push(`expected title state, got ${state}`);

// Start a game and let it run a few seconds.
await page.keyboard.press('Enter');
await page.waitForTimeout(3200);
const phase = await page.evaluate(() => window.__fathom?.game?.phase);
if (phase !== 'playing') problems.push(`expected playing phase, got ${phase}`);
await page.keyboard.down('ArrowLeft');
await page.waitForTimeout(1000);
await page.keyboard.up('ArrowLeft');
await page.keyboard.press('Space');
await page.waitForTimeout(1500);
await page.keyboard.press('ShiftLeft');
await page.waitForTimeout(1000);
const snap = await page.evaluate(() => {
  const g = window.__fathom.game;
  return {
    score: g.score,
    planktonLeft: g.planktonLeft,
    forager: { x: g.forager.x, y: g.forager.y },
    predators: g.predators.map((p) => ({ kind: p.kind, state: p.state, x: p.x, y: p.y })),
    inks: g.inks.length,
    revealedCount: g.revealed.reduce((a, b) => a + b, 0),
  };
});
console.log(JSON.stringify(snap, null, 2));
if (snap.score <= 0) problems.push('no plankton eaten while moving');
if (snap.revealedCount < 20) problems.push('nothing revealed');

await browser.close();
process.exit(problems.length ? (console.error(problems.join('\n')), 1) : 0);
