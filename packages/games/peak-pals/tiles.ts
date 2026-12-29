import { COLS, ROWS, type Parsed } from './levels';

/** The ground each level is made of, bottom of the mountain to the top. */
export const TERRAIN = ['grass', 'sand', 'purple', 'snow'] as const;

/** Which piece of the terrain set a solid tile is drawn with, from the solid tiles around it. */
export function terrainPiece(map: Parsed, x: number, y: number): string {
  const solid = (cx: number, cy: number) => (cx < 0 || cx >= COLS || cy >= ROWS ? true : cy < 0 ? false : map.solid[cy]![cx]!);
  const up = solid(x, y - 1);
  const down = solid(x, y + 1);
  const left = solid(x - 1, y);
  const right = solid(x + 1, y);
  if (!up && !down) return !left && !right ? 'block' : `horizontal_${!left ? 'left' : !right ? 'right' : 'middle'}`;
  if (!left && !right) return `vertical_${!up ? 'top' : !down ? 'bottom' : 'middle'}`;
  const row = !up ? 'top' : !down ? 'bottom' : '';
  const col = !left ? 'left' : !right ? 'right' : '';
  return `block_${[row, col].filter(Boolean).join('_') || 'center'}`;
}
