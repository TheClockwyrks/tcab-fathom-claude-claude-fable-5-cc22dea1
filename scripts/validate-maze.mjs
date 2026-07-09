import { validateMaze, LAYOUT, PLANKTON_SPOT } from '../src/maze.js';
const errors = validateMaze();
if (errors.length) {
  console.error('MAZE INVALID:');
  for (const e of errors) console.error(' -', e);
  process.exit(1);
}
let plankton = 0;
for (const v of PLANKTON_SPOT) plankton += v;
console.log('Maze valid.', 'Plankton tiles:', plankton);
console.log(LAYOUT.join('\n'));
