// Keyboard state: held keys plus an edge-triggered "pressed" set consumed
// once per frame by whichever state is active.

const held = new Set();
let pressed = new Set();

const GAME_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'ShiftLeft',
  'ShiftRight',
  'Enter',
  'Escape',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyP',
  'KeyM',
]);

export function initInput(onAnyKey) {
  window.addEventListener('keydown', (e) => {
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (!e.repeat) {
      held.add(e.code);
      pressed.add(e.code);
      onAnyKey?.();
    }
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());
}

export const isHeld = (code) => held.has(code);
export const wasPressed = (code) => pressed.has(code);
export function consumePressed() {
  pressed = new Set();
}

// The desired direction from currently held movement keys; latest-press wins
// is approximated by checking all and preferring any held one that differs.
export function heldDirection() {
  if (held.has('ArrowUp') || held.has('KeyW')) return { x: 0, y: -1 };
  if (held.has('ArrowDown') || held.has('KeyS')) return { x: 0, y: 1 };
  if (held.has('ArrowLeft') || held.has('KeyA')) return { x: -1, y: 0 };
  if (held.has('ArrowRight') || held.has('KeyD')) return { x: 1, y: 0 };
  return null;
}

export function pressedDirection() {
  if (pressed.has('ArrowUp') || pressed.has('KeyW')) return { x: 0, y: -1 };
  if (pressed.has('ArrowDown') || pressed.has('KeyS')) return { x: 0, y: 1 };
  if (pressed.has('ArrowLeft') || pressed.has('KeyA')) return { x: -1, y: 0 };
  if (pressed.has('ArrowRight') || pressed.has('KeyD')) return { x: 1, y: 0 };
  return null;
}

export const menuUp = () => wasPressed('ArrowUp') || wasPressed('KeyW');
export const menuDown = () => wasPressed('ArrowDown') || wasPressed('KeyS');
export const menuConfirm = () => wasPressed('Enter') || wasPressed('Space');
export const menuBack = () => wasPressed('Escape');
