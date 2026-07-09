// Boot, the fixed-step loop, canvas scaling, and the top-level state machine
// (title / how-to / in-trench / paused / game over per specs/flow.md).

import { loadAssets } from './assets.js';
import { Game, STEP } from './game.js';
import { renderWorld, renderHUD, renderPhaseOverlay, W, H } from './render.js';
import { renderTitle, renderHowTo, renderPause, renderGameOver } from './screens.js';
import {
  initInput,
  consumePressed,
  wasPressed,
  heldDirection,
  pressedDirection,
  menuUp,
  menuDown,
  menuConfirm,
  menuBack,
} from './input.js';
import { unlockAudio, toggleMute, sfx } from './audio.js';

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = `${W * scale}px`;
  canvas.style.height = `${H * scale}px`;
  canvas.width = Math.max(1, Math.round(W * scale * dpr));
  canvas.height = Math.max(1, Math.round(H * scale * dpr));
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const app = {
  state: 'title', // title | howto | game | paused | gameover
  menuIndex: 0,
  pauseIndex: 0,
  overIndex: 0,
  game: null,
  finalScore: 0,
  finalDepth: 1,
};

function startGame() {
  app.game = new Game(1, 0, 3);
  app.state = 'game';
}

function updateMenus() {
  if (app.state === 'title') {
    const items = 2;
    if (menuUp()) {
      app.menuIndex = (app.menuIndex + items - 1) % items;
      sfx.menuMove();
    }
    if (menuDown()) {
      app.menuIndex = (app.menuIndex + 1) % items;
      sfx.menuMove();
    }
    if (menuConfirm()) {
      sfx.menuSelect();
      if (app.menuIndex === 0) startGame();
      else app.state = 'howto';
    }
  } else if (app.state === 'howto') {
    if (menuBack() || menuConfirm()) {
      app.state = 'title';
      sfx.menuSelect();
    }
  } else if (app.state === 'paused') {
    const items = 3;
    if (menuUp()) {
      app.pauseIndex = (app.pauseIndex + items - 1) % items;
      sfx.menuMove();
    }
    if (menuDown()) {
      app.pauseIndex = (app.pauseIndex + 1) % items;
      sfx.menuMove();
    }
    if (menuBack()) {
      app.state = 'game';
      return;
    }
    if (menuConfirm()) {
      sfx.menuSelect();
      if (app.pauseIndex === 0) app.state = 'game';
      else if (app.pauseIndex === 1) startGame();
      else {
        app.state = 'title';
        app.game = null;
      }
    }
  } else if (app.state === 'gameover') {
    const items = 2;
    if (menuUp()) {
      app.overIndex = (app.overIndex + items - 1) % items;
      sfx.menuMove();
    }
    if (menuDown()) {
      app.overIndex = (app.overIndex + 1) % items;
      sfx.menuMove();
    }
    if (menuConfirm()) {
      sfx.menuSelect();
      if (app.overIndex === 0) startGame();
      else {
        app.state = 'title';
        app.game = null;
      }
    }
  }
}

let last = performance.now();
let acc = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  if (wasPressed('KeyM')) toggleMute();

  if (app.state === 'game') {
    const game = app.game;
    if (wasPressed('Escape') || wasPressed('KeyP')) {
      app.state = 'paused';
      app.pauseIndex = 0;
    } else {
      const input = { desired: pressedDirection() || heldDirection() };
      if (wasPressed('Space')) game.trySonar();
      if (wasPressed('ShiftLeft') || wasPressed('ShiftRight')) game.tryInk();
      acc += dt;
      while (acc >= STEP) {
        game.update(STEP, input);
        acc -= STEP;
      }
      if (game.phase === 'gameover') {
        app.state = 'gameover';
        app.overIndex = 0;
        app.finalScore = game.score;
        app.finalDepth = game.depth;
      }
    }
  } else {
    acc = 0;
    updateMenus();
  }

  // Render.
  if (app.state === 'title') {
    renderTitle(ctx, app.menuIndex, t);
  } else if (app.state === 'howto') {
    renderHowTo(ctx);
  } else if (app.state === 'game' || app.state === 'paused') {
    renderWorld(ctx, app.game, t);
    renderHUD(ctx, app.game, 'TRENCH');
    renderPhaseOverlay(ctx, app.game);
    if (app.state === 'paused') renderPause(ctx, app.pauseIndex);
  } else if (app.state === 'gameover') {
    renderGameOver(ctx, app.finalScore, app.finalDepth, app.overIndex, t);
  }

  consumePressed();
}

async function boot() {
  await loadAssets();
  initInput(unlockAudio);
  requestAnimationFrame((now) => {
    last = now;
    frame(now);
  });
  // Debug/verification hooks (read-only introspection for automated proof).
  window.__fathom = {
    app,
    get game() {
      return app.game;
    },
  };
}

boot();
