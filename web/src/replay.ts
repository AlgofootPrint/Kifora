/* Rebuilds the position after the first k moves of a recorded game, so the
   landing board can replay a real on-chain game stone by stone. Moves come
   from the realm, so they are legal; only captures need to be applied. */
import type { GameView } from './types';

export function positionAfter(full: GameView, k: number): GameView {
  const n = full.size;
  const b = Array<string>(n * n).fill('.');
  const moves = (full.moves ?? []).slice(0, k);
  let capB = 0;
  let capW = 0;
  const around = (i: number) => {
    const x = i % n, y = (i / n) | 0, out: number[] = [];
    if (x > 0) out.push(i - 1);
    if (x < n - 1) out.push(i + 1);
    if (y > 0) out.push(i - n);
    if (y < n - 1) out.push(i + n);
    return out;
  };
  const group = (i: number) => {
    const c = b[i], seen = new Set([i]), stack = [i];
    let libs = 0;
    while (stack.length) {
      for (const j of around(stack.pop()!)) {
        if (seen.has(j)) continue;
        if (b[j] === '.') { libs++; seen.add(j); } else if (b[j] === c) { seen.add(j); stack.push(j); }
      }
    }
    return { stones: [...seen].filter((j) => b[j] === c), libs };
  };
  for (const m of moves) {
    if (m.p === 'pass') continue;
    const i = m.y * n + m.x;
    const c = m.c === 'B' ? 'b' : 'w';
    const opp = c === 'b' ? 'w' : 'b';
    b[i] = c;
    for (const j of around(i)) {
      if (b[j] !== opp) continue;
      const g = group(j);
      if (g.libs === 0) {
        g.stones.forEach((s) => (b[s] = '.'));
        if (c === 'b') capB += g.stones.length; else capW += g.stones.length;
      }
    }
  }
  const last = moves[moves.length - 1];
  return {
    ...full,
    board: b.join(''),
    moves,
    score: undefined,
    toMove: last?.c === 'B' ? 'white' : 'black',
    captures: { black: capB, white: capW },
  } as GameView;
}
