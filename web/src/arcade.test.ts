import { describe, expect, it } from 'vitest';
import { capturesAt } from './arcade';

// Same boards and answers as gno/r/hall/hall.gno. The realm's tests prove each
// answer is the unique max-capture move on chain; this proves the browser agrees.
const PUZZLES: [string[], string][] = [
  [['wb.......', '.........', '.........', '.........', '.........', '.........', '.........', '.........', '.........'], 'A8'],
  [['.........', '.........', '.........', '.........', '.........', '.........', '.........', '...b.....', '..bwwb...'], 'E2'],
  [['.........', '.......w.', '....b.bw.', '...bwb...', '...bwb...', '.........', '.........', '.........', '.........'], 'E4'],
  [['.bbb.....', 'bwwwb....', '.bb......', '.........', '.........', '.........', '.........', '......bwb', '.......b.'], 'D7'],
  [['.........', '.........', '.........', '.........', '.........', '....bwb..', '.........', 'wb.......', 'wb.......'], 'A3'],
  [['wb.......', '.........', '.........', '...bbb...', '..bwwwb..', '...bwb...', '.........', '.........', '.........'], 'E3'],
  [['wwwb.....', 'ww.......', 'bb.......', '.........', '.........', '.........', '.......bb', '......bww', '.......b.'], 'C8'],
];
const COLS = 'ABCDEFGHJ';

describe('Daily Hunt checker', () => {
  PUZZLES.forEach(([rows, answer], i) => {
    it(`puzzle ${i + 1}: ${answer} is the unique best capture`, () => {
      const board = rows.join('');
      let best = -1;
      let at = '';
      let ties = 0;
      for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
        const c = capturesAt(board, 9, x, y);
        if (c > best) { best = c; at = `${COLS[x]}${9 - y}`; ties = 1; } else if (c === best) ties++;
      }
      expect(best).toBeGreaterThan(0);
      expect(ties).toBe(1);
      expect(at).toBe(answer);
    });
  });
  it('rejects occupied points and suicide', () => {
    const b = 'wb.......' + '.'.repeat(72);
    expect(capturesAt(b, 9, 0, 0)).toBe(-1);
    const s = '.b.......' + 'b........' + '.'.repeat(63);
    expect(capturesAt(s.replace(/b/g, 'w'), 9, 0, 0)).toBe(-1);
  });
});
