import { describe, expect, it } from 'vitest';
import { formatDuration, formatGnot, fromCoord, humanizeError, toCoord } from './coords';

describe('coords', () => {
  it('round-trips Go notation and skips I', () => {
    expect(toCoord(19, 15, 3)).toBe('Q16');
    expect(fromCoord(19, 'q16')).toEqual([15, 3]);
    expect(fromCoord(9, 'J1')).toEqual([8, 8]);
    expect(fromCoord(9, 'I5')).toBeNull();
    expect(fromCoord(9, 'K1')).toBeNull();
    expect(fromCoord(9, 'A10')).toBeNull();
  });
  it('formats stakes and clocks', () => {
    expect(formatGnot(0)).toBe('Friendly');
    expect(formatGnot(2_000_000)).toBe('2 GNOT');
    expect(formatGnot(1_500_000)).toBe('1.5 GNOT');
    expect(formatDuration(3725)).toBe('1h 02m');
    expect(formatDuration(59)).toBe('59s');
  });
  it('humanizes realm errors', () => {
    expect(humanizeError('panic: goban: ko: move repeats an earlier position')).toMatch(/^Ko/);
    expect(humanizeError('kifora: board size must be 9, 13 or 19')).toBe('Board size must be 9, 13 or 19.');
  });
});
