// Menu and overlay screens: title, how-to-play, pause, and game over.
// All layout targets the reference mockups (reference/*.png).

import { W, H, COLORS, font, drawSpaced } from './render.js';
import { sheets, glows } from './assets.js';
import { TILE } from './maze.js';

function menuList(ctx, items, selected, x, yStart, gap, size = 30) {
  items.forEach((label, i) => {
    const y = yStart + i * gap;
    const sel = i === selected;
    ctx.font = font(size, sel ? 700 : 400);
    ctx.fillStyle = sel ? COLORS.text : COLORS.dim;
    const total = drawSpacedMeasure(ctx, label, x, y, 10);
    if (sel) {
      ctx.fillStyle = COLORS.player;
      ctx.font = font(size - 8, 700);
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('▸', x - total / 2 - 36, y - 2);
      ctx.fillText('◂', x + total / 2 + 18, y - 2);
    }
  });
}

function drawSpacedMeasure(ctx, text, cx, y, spacing) {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (text.length - 1);
  let x = cx - total / 2;
  [...text].forEach((ch, i) => {
    ctx.fillText(ch, x, y);
    x += widths[i] + spacing;
  });
  return total;
}

// A dim decorative slice of trench for atmosphere on the title screen.
function vignette(ctx, cx, cy, radius, draw) {
  ctx.save();
  ctx.globalAlpha = 0.5;
  draw();
  ctx.globalAlpha = 1;
  const g = ctx.createRadialGradient(cx, cy, radius * 0.25, cx, cy, radius);
  g.addColorStop(0, 'rgba(3,6,12,0)');
  g.addColorStop(1, 'rgba(3,6,12,1)');
  ctx.fillStyle = g;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  ctx.restore();
}

function miniScene(ctx, x, y, pattern, sprites) {
  const tiles = sheets['trench-walls'];
  ctx.imageSmoothingEnabled = false;
  ctx.save();
  ctx.globalAlpha = 0.5;
  pattern.forEach(([c, r, frame]) => {
    ctx.drawImage(tiles[frame], x + c * TILE, y + r * TILE, TILE, TILE);
  });
  ctx.restore();
  for (const s of sprites) s();
}

export function renderTitle(ctx, selected, t) {
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);

  // Two dim slices of trench with creatures, fading into the dark.
  vignette(ctx, 1100, 300, 210, () => {
    miniScene(
      ctx,
      1010,
      210,
      [
        [0, 0, 10], [1, 0, 10], [2, 0, 14], [3, 0, 10],
        [2, 1, 5], [0, 2, 2], [1, 2, 10], [2, 2, 7],
        [0, 3, 16], [1, 3, 16], [2, 3, 16], [3, 3, 16],
      ],
      [
        () => {
          ctx.globalAlpha = 0.75;
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(glows.lure, 1104 - 12, 274 - 12, 24, 24);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(sheets.lanternjaw[8], 1096, 262, 32, 32);
          ctx.globalAlpha = 1;
        },
      ]
    );
  });
  vignette(ctx, 340, 545, 220, () => {
    miniScene(
      ctx,
      250,
      460,
      [
        [0, 0, 3], [1, 0, 10], [2, 0, 12], [4, 0, 5],
        [0, 1, 5], [4, 1, 5], [2, 2, 15], [3, 2, 10],
        [0, 2, 5], [1, 3, 16], [0, 3, 7], [3, 3, 16], [4, 3, 13],
      ],
      [
        () => {
          ctx.globalAlpha = 0.9;
          const bob = Math.sin(t * 2) * 3;
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(glows.forager, 330 - 30, 545 + bob - 30, 60, 60);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(sheets.glimmerfin[6], 314, 529 + bob, 32, 32);
          ctx.fillStyle = COLORS.plankton;
          for (const [px, py] of [[297, 505], [370, 512], [388, 560]]) {
            ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 3 + px);
            ctx.beginPath();
            ctx.arc(px, py, 2.6, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        },
      ]
    );
  });

  // Title with a soft cyan glow.
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.player;
  ctx.font = font(104, 700);
  ctx.shadowColor = COLORS.player;
  ctx.shadowBlur = 42;
  drawSpacedMeasure(ctx, 'FATHOM', W / 2, 292, 26);
  ctx.shadowBlur = 0;

  ctx.fillStyle = COLORS.dim;
  ctx.font = font(26, 400);
  drawSpacedMeasure(ctx, 'HUNT IN THE DARK', W / 2, 372, 14);

  menuList(ctx, ['DIVE', 'HOW TO PLAY'], selected, W / 2, 470, 57);

  ctx.fillStyle = COLORS.dim;
  ctx.font = font(17, 400);
  drawSpacedMeasure(ctx, '▴ ▾ MOVE     ENTER SELECT', W / 2, 682, 6);
}

export function renderHowTo(ctx) {
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.player;
  ctx.font = font(40, 700);
  drawSpacedMeasure(ctx, 'HOW TO PLAY', W / 2, 92, 14);

  const line = (y, parts, size = 19) => {
    ctx.font = font(size, 400);
    let total = 0;
    ctx.font = font(size, 400);
    for (const [text] of parts) total += ctx.measureText(text).width;
    let x = 96;
    for (const [text, color, weight] of parts) {
      ctx.font = font(size, weight || 400);
      ctx.fillStyle = color || COLORS.dim;
      ctx.fillText(text, x, y);
      x += ctx.measureText(text).width;
    }
  };

  let y = 158;
  line(y, [
    ['MOVE ', COLORS.text, 700],
    ['arrows / WASD    ', COLORS.dim],
    ['SONAR ', COLORS.text, 700],
    ['space    ', COLORS.dim],
    ['INK ', COLORS.text, 700],
    ['shift    ', COLORS.dim],
    ['PAUSE ', COLORS.text, 700],
    ['esc / P    ', COLORS.dim],
    ['MUTE ', COLORS.text, 700],
    ['M', COLORS.dim],
  ]);

  y += 62;
  line(y, [['THE DARK', COLORS.text, 700]], 22);
  y += 34;
  line(y, [['Your light travels straight — walls cast shadows, and you never', COLORS.dim]]);
  y += 28;
  line(y, [['see around a corner for free. Sonar floods the corridors like sound,', COLORS.dim]]);
  y += 28;
  line(y, [['bending past every bend and marking whatever hunts there — but a ping', COLORS.dim]]);
  y += 28;
  line(y, [['is heard. Eating plankton makes you glow: wider sight, brighter target.', COLORS.dim]]);

  y += 56;
  line(y, [['THE HUNTERS', COLORS.text, 700]], 22);
  y += 34;
  line(y, [
    ['THE LURE      ', COLORS.lure, 700],
    ['hunts your light. Go dim, or blind it with ink.', COLORS.dim],
  ]);
  y += 30;
  line(y, [
    ['THE LISTENER  ', COLORS.listener, 700],
    ['hunts sound; ink means nothing. Fast but stiff — juke its charge.', COLORS.dim],
  ]);
  y += 30;
  line(y, [
    ['THE FLAREFISH ', COLORS.flarefish, 700],
    ['hunts in its own flare. Leave the light before the bloom.', COLORS.dim],
  ]);

  y += 56;
  line(y, [['Graze every plankton to descend. Deeper trenches swim faster', COLORS.dim]]);
  y += 28;
  line(y, [['and swallow your sonar. Three lives. The dark keeps the rest.', COLORS.dim]]);

  ctx.fillStyle = COLORS.dim;
  ctx.font = font(17, 400);
  drawSpacedMeasure(ctx, 'ESC BACK', W / 2, 682, 8);
}

export function renderPause(ctx, selected) {
  ctx.fillStyle = 'rgba(3, 6, 12, 0.78)';
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.player;
  ctx.font = font(56, 700);
  ctx.shadowColor = COLORS.player;
  ctx.shadowBlur = 24;
  drawSpacedMeasure(ctx, 'PAUSED', W / 2, 268, 18);
  ctx.shadowBlur = 0;
  menuList(ctx, ['RESUME', 'RESTART', 'QUIT TO MENU'], selected, W / 2, 372, 56, 28);
}

export function renderGameOver(ctx, score, depth, selected, t) {
  ctx.fillStyle = '#02040a';
  ctx.fillRect(0, 0, W, H);

  // Dim scene under the panel: a flarefish caught mid-bloom.
  ctx.save();
  ctx.globalAlpha = 0.4;
  const tiles = sheets['trench-walls'];
  ctx.imageSmoothingEnabled = false;
  const pattern = [
    [0, 0, 5], [1, 0, 16], [2, 0, 16], [3, 0, 16], [4, 0, 16], [5, 0, 16], [6, 0, 5],
    [0, 1, 5], [2, 1, 15], [3, 1, 15], [4, 1, 15], [6, 1, 5],
  ];
  for (const [c, r, frame] of pattern) {
    ctx.drawImage(tiles[frame], 512 + c * TILE, 568 + r * TILE, TILE, TILE);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.55;
  const bloom = sheets['flare-bloom'][4];
  ctx.drawImage(bloom, 624 - 96, 608 - 96, 192, 192);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.85;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sheets.flarefish[0], 608, 592, 32, 32);
  ctx.restore();

  // Panel.
  ctx.fillStyle = 'rgba(10, 17, 26, 0.94)';
  ctx.beginPath();
  ctx.roundRect(360, 150, 560, 420, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(36, 80, 107, 0.4)';
  ctx.stroke();

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.dim;
  ctx.font = font(20, 400);
  drawSpacedMeasure(ctx, 'LOST IN THE DARK', W / 2, 225, 9);

  ctx.fillStyle = COLORS.player;
  ctx.font = font(62, 700);
  ctx.shadowColor = COLORS.player;
  ctx.shadowBlur = 26;
  drawSpacedMeasure(ctx, 'GAME OVER', W / 2, 288, 12);
  ctx.shadowBlur = 0;

  ctx.fillStyle = COLORS.text;
  ctx.font = font(38, 700);
  drawSpacedMeasure(ctx, `SCORE ${String(score).padStart(5, '0')}`, W / 2, 353, 8);
  ctx.fillStyle = COLORS.dim;
  ctx.font = font(21, 400);
  drawSpacedMeasure(ctx, `REACHED DEPTH ${depth}`, W / 2, 391, 8);

  menuList(ctx, ['PLAY AGAIN', 'MENU'], selected, W / 2, 458, 57, 30);
}
