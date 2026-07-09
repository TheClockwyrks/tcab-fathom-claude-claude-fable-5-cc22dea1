// Draws the trench, everything in it, and the HUD onto the 1280x720 logical
// stage. Visibility states are runtime shading over the provided tiles
// (specs/assets.md): lit = full brightness, remembered = dim, unrevealed =
// the fog tile.

import {
  COLS,
  ROWS,
  TILE,
  ORIGIN_X,
  ORIGIN_Y,
  WALL,
  DEN,
  GATE,
  idx,
  wallFrame,
  tileCenterX,
  tileCenterY,
  colAt,
  rowAt,
} from './maze.js';
import { sheets, sonarTinted, glows } from './assets.js';
import { los } from './game.js';

export const W = 1280;
export const H = 720;

export const COLORS = {
  bg: '#03060c',
  floor: '#0a1422',
  wall: '#16293d',
  rim: '#24506b',
  player: '#46f0e0',
  plankton: '#b8f5c8',
  sonar: '#5ef2ff',
  lure: '#ffd166',
  listener: '#c46bff',
  flarefish: '#ff7a59',
  ink: '#0b0a1f',
  text: '#e6edf3',
  dim: '#8a94a6',
};

export const FONT_STACK =
  "ui-monospace, 'Cascadia Mono', 'SF Mono', Menlo, Consolas, 'Liberation Mono', 'DejaVu Sans Mono', monospace";
export const font = (px, weight = 400) => `${weight} ${px}px ${FONT_STACK}`;

// Letter-spaced text (canvas letterSpacing is not universal, so do it by hand).
export function drawSpaced(ctx, text, x, y, spacing, align = 'left') {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (text.length - 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  [...text].forEach((ch, i) => {
    ctx.fillText(ch, cx, y);
    cx += widths[i] + spacing;
  });
  ctx.textAlign = prevAlign;
  return total;
}

// Static per-tile frame indices (fog handled at draw time).
const tileFrame = new Uint8Array(COLS * ROWS);
let framesBuilt = false;
function buildFrames() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = idx(c, r);
      if (GATE && c === GATE.c && r === GATE.r) tileFrame[i] = 18;
      else if (WALL[i]) tileFrame[i] = wallFrame(c, r);
      else tileFrame[i] = 16;
    }
  }
  framesBuilt = true;
}

const FACING_PAIR = (f) => (f.y > 0 ? 0 : f.y < 0 ? 1 : f.x < 0 ? 2 : 3);

function spriteFrame(sheet, facing, anim, moving, fps = 9) {
  const pair = FACING_PAIR(facing) * 2;
  const alt = moving ? Math.floor(anim * fps) % 2 : 0;
  return sheet[pair + alt];
}

function drawCentered(ctx, img, x, y, size) {
  ctx.drawImage(img, Math.round(x - size / 2), Math.round(y - size / 2), size, size);
}

export function renderWorld(ctx, game, now) {
  if (!framesBuilt) buildFrames();
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = false;

  const tiles = sheets['trench-walls'];
  // Tiles + visibility shading.
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = idx(c, r);
      const x = ORIGIN_X + c * TILE;
      const y = ORIGIN_Y + r * TILE;
      if (!game.revealed[i]) {
        ctx.drawImage(tiles[17], x, y, TILE, TILE);
        continue;
      }
      ctx.drawImage(tiles[tileFrame[i]], x, y, TILE, TILE);
      const b = 0.3 + 0.7 * Math.min(1, game.light[i]);
      if (b < 0.995) {
        ctx.fillStyle = `rgba(3, 6, 12, ${(1 - b).toFixed(3)})`;
        ctx.fillRect(x, y, TILE, TILE);
      }
    }
  }

  // Plankton: faint motes on remembered tiles, glowing where lit.
  ctx.globalCompositeOperation = 'lighter';
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = idx(c, r);
      if (!game.plankton[i] || !game.revealed[i]) continue;
      const a = 0.16 + 0.84 * Math.min(1, game.light[i]);
      const x = tileCenterX(c);
      const y = tileCenterY(r);
      ctx.globalAlpha = a * 0.8;
      ctx.imageSmoothingEnabled = true;
      drawCentered(ctx, glows.plankton, x, y, 18);
      ctx.globalAlpha = a;
      ctx.fillStyle = COLORS.plankton;
      ctx.beginPath();
      ctx.arc(x, y, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // The bonus drifter.
  if (game.drifter) drawMover(ctx, game, game.drifter, 'drifter', now);

  // Predators (only where lit, marked, or telegraphing their own light).
  for (const p of game.predators) drawMover(ctx, game, p, p.kind, now);

  // Ink clouds: fixed screens of darkness.
  for (const ink of game.inks) {
    const a = Math.min(1, ink.t / 0.6);
    const g = ctx.createRadialGradient(ink.x, ink.y, 6, ink.x, ink.y, 80);
    g.addColorStop(0, `rgba(11, 10, 31, ${0.96 * a})`);
    g.addColorStop(0.65, `rgba(13, 12, 38, ${0.9 * a})`);
    g.addColorStop(1, 'rgba(11, 10, 31, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(ink.x, ink.y, 84, 0, Math.PI * 2);
    ctx.fill();
    // A faint swirling rim so the screen of darkness reads against the dark.
    ctx.strokeStyle = `rgba(96, 88, 160, ${0.28 * a})`;
    ctx.lineWidth = 2;
    for (let k = 0; k < 3; k++) {
      const ph = ink.t * 1.4 + (k * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(
        ink.x + Math.cos(ph) * 8,
        ink.y + Math.sin(ph) * 8,
        58 + k * 9 + Math.sin(ink.t * 3 + k) * 4,
        ph,
        ph + Math.PI * 1.3
      );
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }

  drawForager(ctx, game, now);
  drawEffects(ctx, game);

  // Score popups.
  ctx.font = font(16, 700);
  ctx.textAlign = 'center';
  for (const pop of game.popups) {
    ctx.globalAlpha = Math.min(1, pop.t / 0.5);
    ctx.fillStyle = COLORS.player;
    ctx.fillText(pop.text, pop.x, pop.y - (1.4 - pop.t) * 20);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
}

function drawMover(ctx, game, e, kind, now) {
  const isPred = kind !== 'drifter';
  const lit = game.isLit(e);
  const marked = e.markedT > 0;
  const flaring = kind === 'flarefish' && e.flarePhase !== 'idle';
  const pinging = kind === 'listener' && e.pingFxT > 0;

  if (kind === 'drifter') {
    if (!lit && !marked) return;
    const a = lit ? 1 : Math.min(1, e.markedT / 1.5 + 0.15);
    const x = lit ? e.x : e.markedX;
    const y = lit ? e.y : e.markedY;
    const fade = Math.min(1, e.life / 0.8);
    ctx.globalAlpha = a * fade;
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = true;
    drawCentered(ctx, glows.drifter, x, y, 52 + Math.sin(e.anim * 5) * 6);
    ctx.globalCompositeOperation = 'source-over';
    // A little glowing jelly, drawn in code (no asset).
    const bob = Math.sin(e.anim * 4) * 2;
    ctx.fillStyle = '#bfe9ff';
    ctx.beginPath();
    ctx.arc(x, y + bob, 8, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(x - 8, y + bob - 1, 16, 3);
    ctx.globalAlpha = ctx.globalAlpha * 0.8;
    for (let t = 0; t < 4; t++) {
      const tx = x - 6 + t * 4;
      ctx.strokeStyle = '#9adcff';
      ctx.beginPath();
      ctx.moveTo(tx, y + bob + 2);
      ctx.quadraticCurveTo(tx + Math.sin(e.anim * 6 + t) * 3, y + bob + 7, tx, y + bob + 12);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    return;
  }

  const inDen = e.state === 'denned' || e.state === 'exiting';
  const sheet = sheets[kind === 'lure' ? 'lanternjaw' : kind === 'listener' ? 'gloamfin' : 'flarefish'];

  // The Lure's beckoning bulb: a dim amber point you can spot at up to ~3
  // tiles in line of sight even in unlit water (specs/predators.md).
  if (kind === 'lure' && !lit && !marked && !inDen) {
    const d = Math.hypot(e.x - game.forager.x, e.y - game.forager.y);
    if (d <= 112 && los(e.x, e.y, game.forager.x, game.forager.y)) {
      const a = 0.35 + 0.5 * (1 - d / 112) + 0.15 * Math.sin(now * 5);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0.15, a);
      ctx.imageSmoothingEnabled = true;
      drawCentered(ctx, glows.lure, e.x, e.y - 6, 22);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  if (!lit && !marked && !flaring && !pinging) return;

  const showLive = lit || flaring || pinging;
  const x = showLive ? e.x : e.markedX;
  const y = showLive ? e.y : e.markedY;
  const alpha = showLive ? 1 : Math.max(0.15, e.markedT / 1.5);

  ctx.globalAlpha = alpha;
  // Soft glow of its own color at the edge of sight.
  ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = alpha * 0.55;
  drawCentered(ctx, glows[kind], x, y, 56);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = false;

  let img;
  if (kind === 'lure' && !(e.huntT > 0) && !inDen) {
    // Patrolling: the lure-bob beckoning loop (frames 8-13).
    img = sheet[8 + (Math.floor(e.anim * 8) % 6)];
  } else {
    img = spriteFrame(sheet, e.facing, e.anim, true, 7);
  }
  drawCentered(ctx, img, x, y, TILE);

  // Sonar-marked glimpse ring.
  if (!showLive && marked) {
    ctx.strokeStyle =
      kind === 'lure' ? COLORS.lure : kind === 'listener' ? COLORS.listener : COLORS.flarefish;
    ctx.globalAlpha = alpha * 0.8;
    ctx.beginPath();
    ctx.arc(x, y, 20 + (1.5 - e.markedT) * 8, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawForager(ctx, game, now) {
  const f = game.forager;
  const caught = game.phase === 'caught';
  if (caught && Math.floor(game.phaseT * 10) % 2 === 0) return;

  // Brightness glow and lit pocket: runtime light drawn around the sprite.
  ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = 0.26 + 0.5 * f.glow;
  drawCentered(ctx, glows.forager, f.x, f.y, game.vision * 1.7);
  ctx.globalAlpha = 0.5 + 0.5 * f.glow;
  drawCentered(ctx, glows.forager, f.x, f.y, 60 + 30 * f.glow);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  ctx.imageSmoothingEnabled = false;
  const moving = !!f.dir;
  const img = spriteFrame(sheets.glimmerfin, f.facing, f.anim, moving, 9);
  drawCentered(ctx, img, f.x, f.y, TILE);
}

function drawEffects(ctx, game) {
  ctx.imageSmoothingEnabled = true;
  for (const fx of game.effects) {
    if (fx.type === 'sonar') {
      const q = Math.min(1, fx.age / fx.dur);
      const frames = sonarTinted[fx.who === 'listener' ? 'listener' : 'forager'];
      const img = frames[Math.min(7, Math.floor(q * 8))];
      if (!img) continue;
      const size = fx.radius * 2.3;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.9 * (1 - q * 0.35);
      drawCentered(ctx, img, fx.x, fx.y, size);
    }
  }
  // Flare blooms are attached to their Flarefish.
  for (const p of game.predators) {
    if (p.kind !== 'flarefish' || p.flarePhase === 'idle') continue;
    const sheet = sheets['flare-bloom'];
    let frame;
    let alpha = 1;
    if (p.flarePhase === 'charge') {
      frame = Math.min(2, Math.floor(((0.5 - p.flareT) / 0.5) * 3));
    } else if (p.flarePhase === 'bloom') {
      frame = 3 + Math.min(2, Math.floor(((1.0 - p.flareT) / 1.0) * 3));
    } else {
      frame = 6 + Math.min(1, Math.floor(((0.4 - p.flareT) / 0.4) * 2));
      alpha = Math.max(0.2, p.flareT / 0.4);
    }
    // Frame 5's lit radius must reach ~192 px (6 tiles): the bloom fills
    // roughly 90% of the 128px frame, so scale accordingly.
    const size = (192 * 2) / 0.9;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    drawCentered(ctx, sheet[frame], p.x, p.y, size);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

export function renderHUD(ctx, game, modeLabel) {
  ctx.textBaseline = 'alphabetic';
  // Score, top-left, large monospace digits.
  ctx.fillStyle = COLORS.text;
  ctx.font = font(48, 700);
  drawSpaced(ctx, String(game.score).padStart(5, '0'), 40, 60, 6);

  // Mode label, top-right, dim.
  ctx.fillStyle = COLORS.dim;
  ctx.font = font(18, 400);
  drawSpaced(ctx, modeLabel, 1240, 46, 8, 'right');

  // Lives: spare foragers as small icons, bottom-left.
  ctx.imageSmoothingEnabled = false;
  const icon = sheets.glimmerfin[6];
  for (let i = 0; i < Math.max(0, game.lives - 1); i++) {
    ctx.drawImage(icon, 40 + i * 30, 674, 24, 24);
  }

  // Sonar / ink readiness gauges, bottom-center.
  const gauge = (label, x, frac, color) => {
    ctx.fillStyle = COLORS.dim;
    ctx.font = font(14, 400);
    drawSpaced(ctx, label, x, 695, 4);
    const bx = x + label.length * 13 + 18;
    const bw = 96;
    ctx.fillStyle = '#122031';
    ctx.beginPath();
    ctx.roundRect(bx, 685, bw, 9, 4.5);
    ctx.fill();
    if (frac > 0.02) {
      ctx.fillStyle = color;
      ctx.globalAlpha = frac >= 1 ? 1 : 0.65;
      ctx.beginPath();
      ctx.roundRect(bx, 685, bw * frac, 9, 4.5);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  };
  gauge('SONAR', 484, 1 - game.sonarCd / 3.5, COLORS.sonar);
  gauge('INK', 668, 1 - game.inkCd / 8, '#9f9cf5');

  // Depth, bottom-right.
  ctx.fillStyle = COLORS.text;
  ctx.font = font(22, 700);
  drawSpaced(ctx, `DEPTH ${game.depth}`, 1240, 696, 6, 'right');
}

// In-trench overlays for countdown / caught / cleared phases.
export function renderPhaseOverlay(ctx, game) {
  if (game.phase === 'countdown') {
    ctx.fillStyle = 'rgba(3, 6, 12, 0.45)';
    ctx.fillRect(0, 0, W, H);
    const n = Math.max(1, Math.ceil(game.phaseT / 0.8));
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.player;
    ctx.font = font(96, 700);
    ctx.shadowColor = COLORS.player;
    ctx.shadowBlur = 30;
    ctx.fillText(String(n), W / 2, 340);
    ctx.shadowBlur = 0;
    ctx.fillStyle = COLORS.dim;
    ctx.font = font(24, 400);
    drawSpaced(ctx, 'DIVE', W / 2, 396, 10, 'center');
    ctx.textAlign = 'left';
  } else if (game.phase === 'cleared') {
    ctx.fillStyle = 'rgba(3, 6, 12, 0.5)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.player;
    ctx.font = font(52, 700);
    ctx.shadowColor = COLORS.player;
    ctx.shadowBlur = 26;
    drawSpaced(ctx, `DEPTH ${game.depth} CLEARED`, W / 2, 345, 10, 'center');
    ctx.shadowBlur = 0;
    ctx.fillStyle = COLORS.text;
    ctx.font = font(24, 400);
    drawSpaced(ctx, '+500', W / 2, 396, 6, 'center');
    ctx.fillStyle = COLORS.dim;
    ctx.font = font(18, 400);
    drawSpaced(ctx, 'DESCENDING', W / 2, 436, 8, 'center');
    ctx.textAlign = 'left';
  }
}
