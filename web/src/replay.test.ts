import { describe, expect, it } from 'vitest';
import { positionAfter } from './replay';
import type { GameView } from './types';

const mv = (c: 'B' | 'W', x: number, y: number) => ({ c, p: `${x},${y}`, x, y, cap: 0 });
describe('positionAfter', () => {
  it('replays moves and removes captured stones', () => {
    // white corner stone at (0,0) captured by black at (1,0) and (0,1)
    const g = { size: 9, moves: [mv('B', 1, 0), mv('W', 0, 0), mv('B', 0, 1)] } as unknown as GameView;
    expect(positionAfter(g, 2).board!.slice(0, 2)).toBe('wb');
    const p = positionAfter(g, 3);
    expect(p.board![0]).toBe('.');
    expect(p.captures).toEqual({ black: 1, white: 0 });
    expect(p.moves!.length).toBe(3);
  });
});
