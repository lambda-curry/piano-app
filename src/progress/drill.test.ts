import { describe, expect, it } from 'vitest';
import { weakestWindow } from './drill';

/** A piece played well everywhere except one stretch. */
const withHole = (total: number, holeStart: number, holeLen: number) =>
  Array.from({ length: total }, (_, i) => (i >= holeStart && i < holeStart + holeLen ? 0 : 1));

describe('finding the bit that needs work', () => {
  it('lands on the weak stretch', () => {
    const range = weakestWindow(withHole(60, 30, 12), 60);
    expect(range).not.toBeNull();
    // The window should sit over the hole rather than merely touching it.
    expect(range!.start).toBeGreaterThanOrEqual(24);
    expect(range!.end).toBeLessThanOrEqual(47);
    expect(range!.score).toBeLessThan(0.5);
  });

  it('returns a window of the requested length', () => {
    const range = weakestWindow(withHole(60, 30, 12), 60);
    expect(range!.end - range!.start + 1).toBe(12);
  });

  it('says nothing when the piece is evenly learned', () => {
    // Uniformly good: there is no rough patch, so drilling one is arbitrary.
    expect(
      weakestWindow(
        Array.from({ length: 60 }, () => 1),
        60,
      ),
    ).toBeNull();
  });

  it('says nothing when the piece is evenly bad', () => {
    // Uniformly weak means play the whole thing, not one twelfth of it.
    expect(
      weakestWindow(
        Array.from({ length: 60 }, () => 0.3),
        60,
      ),
    ).toBeNull();
  });

  it('says nothing about a piece barely attempted', () => {
    // Two notes in, the "weakest" stretch is just wherever they stopped.
    const barely = Array.from({ length: 60 }, (_, i) => (i < 3 ? 1 : 0));
    expect(weakestWindow(barely, 60)).toBeNull();
  });

  it('says nothing about a piece too short to have a rough patch', () => {
    expect(weakestWindow(withHole(16, 4, 4), 16)).toBeNull();
  });

  it('handles a weak stretch at the very end', () => {
    // The recapitulation you have never actually reached.
    const range = weakestWindow(withHole(60, 48, 12), 60);
    expect(range).not.toBeNull();
    expect(range!.end).toBe(59);
  });
});
