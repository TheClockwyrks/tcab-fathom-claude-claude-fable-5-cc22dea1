// The trench maze: layout data, parsing, tile helpers, and a validator that
// enforces every constraint in specs/playfield.md. Plain JS so the Node
// validation script can import it directly.

export const COLS = 36;
export const ROWS = 18;
export const TILE = 32;
export const ORIGIN_X = 64;
export const ORIGIN_Y = 80;
export const WRAP_ROW = 12;

// Legend: '#' wall, '.' open corridor (plankton), '-' open, no plankton
// (wrap-tunnel edge tiles), 'G' den gate (predators only), 'D' den interior
// (open, predators only, no plankton), 'S' forager start (open + plankton).
export const LAYOUT = [
  '####################################',
  '#..........###........###..........#',
  '#.##.##.##.###.#.##.#.###.##.##.##.#',
  '#.##.##.##.###.#.##.#.###.##.##.##.#',
  '#.##.............##.............##.#',
  '#.##.##.##.###.#.##.#.###.##.##.##.#',
  '#.##.......###........###.......##.#',
  '#.##.##.##.###.##G###.###.##.##.##.#',
  '#.##.##.##.###.#DDDD#.###.##.##.##.#',
  '#..............#DDDD#..............#',
  '#.##.##.##.###.######.###.##.##.##.#',
  '#.##.##.##.###.######.###.##.##.##.#',
  '-..................................-',
  '#.##.##.##.###.######.###.##.##.##.#',
  '#.##............................##.#',
  '#.##.##.##.###.######.###.##.##.##.#',
  '#................S.................#',
  '####################################',
];

export function parseMaze() {
  const wall = new Uint8Array(COLS * ROWS);
  const den = new Uint8Array(COLS * ROWS);
  const planktonSpot = new Uint8Array(COLS * ROWS);
  let gate = null;
  let start = null;
  for (let r = 0; r < ROWS; r++) {
    const line = LAYOUT[r];
    for (let c = 0; c < COLS; c++) {
      const ch = line[c];
      const i = r * COLS + c;
      if (ch === '#') wall[i] = 1;
      else if (ch === 'D') den[i] = 1;
      else if (ch === 'G') {
        gate = { c, r };
        den[i] = 1;
      } else if (ch === 'S') {
        start = { c, r };
        planktonSpot[i] = 1;
      } else if (ch === '.') {
        planktonSpot[i] = 1;
      }
      // '-' stays open with no plankton.
    }
  }
  return { wall, den, planktonSpot, gate, start };
}

const parsed = parseMaze();
export const WALL = parsed.wall;
export const DEN = parsed.den;
export const PLANKTON_SPOT = parsed.planktonSpot;
export const GATE = parsed.gate;
export const START = parsed.start;

export const idx = (c, r) => r * COLS + c;
export const inGrid = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS;

// Wraps a column through the wrap tunnel on WRAP_ROW; returns null if the
// coordinate is off the grid.
export function normTile(c, r) {
  if (r === WRAP_ROW) {
    if (c === -1) c = COLS - 1;
    else if (c === COLS) c = 0;
  }
  return inGrid(c, r) ? { c, r } : null;
}

export function isWall(c, r) {
  const t = normTile(c, r);
  return !t || WALL[idx(t.c, t.r)] === 1;
}

export function isDenTile(c, r) {
  const t = normTile(c, r);
  return !!t && DEN[idx(t.c, t.r)] === 1;
}

// Open water for the forager: not wall, not den, not the gate.
export function openForForager(c, r) {
  return !isWall(c, r) && !isDenTile(c, r);
}

// Open for a predator moving normally in the maze (den/gate handled by the
// scripted exit, not by pathing).
export function openForPredator(c, r) {
  return !isWall(c, r) && !isDenTile(c, r);
}

// Open for sound: sonar floods everything that is not rock, den included.
export function openForSound(c, r) {
  return !isWall(c, r);
}

export const tileCenterX = (c) => ORIGIN_X + c * TILE + TILE / 2;
export const tileCenterY = (r) => ORIGIN_Y + r * TILE + TILE / 2;
export const colAt = (x) => Math.floor((x - ORIGIN_X) / TILE);
export const rowAt = (y) => Math.floor((y - ORIGIN_Y) / TILE);

// Wall autotile frame per specs/assets.md: N=1, E=2, S=4, W=8, where a bit is
// set when that neighbor is also wall. Outside the grid counts as wall so the
// border merges.
export function wallFrame(c, r) {
  const solid = (cc, rr) => !inGrid(cc, rr) || WALL[idx(cc, rr)] === 1;
  let m = 0;
  if (solid(c, r - 1)) m |= 1;
  if (solid(c + 1, r)) m |= 2;
  if (solid(c, r + 1)) m |= 4;
  if (solid(c - 1, r)) m |= 8;
  return m;
}

// ---------------------------------------------------------------------------
// Validation of every specs/playfield.md constraint. Run by
// scripts/validate-maze.mjs; kept beside the data so the layout can never
// drift from its checker.
export function validateMaze() {
  const errors = [];
  const { wall, den, gate, start } = parsed;
  const open = (c, r) => inGrid(c, r) && wall[idx(c, r)] === 0;

  if (LAYOUT.length !== ROWS) errors.push('wrong row count');
  for (const line of LAYOUT) if (line.length !== COLS) errors.push('wrong col count: ' + line);
  if (!gate) errors.push('no gate');
  if (!start) errors.push('no start');

  // Solid border except the wrap tunnel on WRAP_ROW.
  for (let c = 0; c < COLS; c++) {
    if (!wall[idx(c, 0)]) errors.push(`border open at (${c},0)`);
    if (!wall[idx(c, ROWS - 1)]) errors.push(`border open at (${c},${ROWS - 1})`);
  }
  for (let r = 0; r < ROWS; r++) {
    const expectOpen = r === WRAP_ROW;
    if (!!wall[idx(0, r)] === expectOpen) errors.push(`left border wrong at row ${r}`);
    if (!!wall[idx(COLS - 1, r)] === expectOpen) errors.push(`right border wrong at row ${r}`);
  }

  // Mirror symmetry about the centerline (gate tile is the sole allowed
  // exception: a single gate cannot straddle an even grid's centerline).
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const mc = COLS - 1 - c;
      if (gate && ((c === gate.c && r === gate.r) || (mc === gate.c && r === gate.r))) continue;
      if (wall[idx(c, r)] !== wall[idx(mc, r)]) errors.push(`asymmetric at (${c},${r})`);
    }
  }

  // No 2x2 open blocks outside the den.
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      const cells = [
        [c, r],
        [c + 1, r],
        [c, r + 1],
        [c + 1, r + 1],
      ];
      if (cells.every(([cc, rr]) => open(cc, rr))) {
        if (!cells.every(([cc, rr]) => den[idx(cc, rr)])) errors.push(`2x2 open at (${c},${r})`);
      }
    }
  }

  // No dead ends: every open non-den tile has >= 2 open orthogonal neighbors,
  // counting the wrap as a connection for the edge tiles.
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (!open(c, r) || den[idx(c, r)]) continue;
      let n = 0;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const t = normTile(c + dc, r + dr);
        if (t && wall[idx(t.c, t.r)] === 0) n++;
      }
      if (n < 2) errors.push(`dead end at (${c},${r}) with ${n} neighbors`);
    }
  }

  // Fully connected: every open tile (den included, via the gate) reachable
  // from the start.
  const seen = new Uint8Array(COLS * ROWS);
  const queue = [start];
  seen[idx(start.c, start.r)] = 1;
  while (queue.length) {
    const { c, r } = queue.shift();
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const t = normTile(c + dc, r + dr);
      if (t && !seen[idx(t.c, t.r)] && wall[idx(t.c, t.r)] === 0) {
        seen[idx(t.c, t.r)] = 1;
        queue.push(t);
      }
    }
  }
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (open(c, r) && !seen[idx(c, r)]) errors.push(`unreachable open tile (${c},${r})`);
    }
  }

  // The den: gate on its top edge, an open corridor tile above the gate, no
  // plankton inside, and the start tile in the lower half on the centerline.
  if (gate) {
    if (!open(gate.c, gate.r - 1) || den[idx(gate.c, gate.r - 1)])
      errors.push('no corridor above the gate');
    if (!den[idx(gate.c, gate.r + 1)]) errors.push('gate does not open into the den');
  }
  for (let i = 0; i < COLS * ROWS; i++) {
    if (den[i] && parsed.planktonSpot[i]) errors.push('plankton inside the den');
  }
  if (start && start.r <= ROWS / 2) errors.push('start not in the lower half');
  if (start && start.c !== 17 && start.c !== 18) errors.push('start not on the centerline');

  return errors;
}
