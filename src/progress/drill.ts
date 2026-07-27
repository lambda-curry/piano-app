// Finding the bit that needs work.
//
// The app has always known which passages fall apart — that is what per-position
// credit is — and has never done anything with it. Meanwhile the thing a teacher
// actually does is say "play me bars nine to twelve again", because playing a
// piece end to end thirty times is the least efficient way to fix four bars.
//
// A contiguous window rather than the scattered worst notes: music is played in
// phrases, and jumping between isolated notes is neither practisable nor
// readable. The cursor should move the way the music does.

/** Notes in a drill. Long enough to be a phrase, short enough to repeat often. */
export const DRILL_WINDOW = 12;

/**
 * A drill is only worth offering when part of the piece is meaningfully worse
 * than the rest. Below this, the weakness is spread evenly and the honest
 * advice is to play the whole thing.
 */
const WORTH_DRILLING = 0.15;

export interface DrillRange {
  /** First step index, inclusive. */
  start: number;
  /** Last step index, inclusive. */
  end: number;
  /** Mean credit inside the window, 0–1. */
  score: number;
}

/**
 * The weakest stretch of a piece, or null when there isn't one worth isolating.
 *
 * Returns null for a piece barely played: with almost nothing recorded, every
 * window looks equally bad and the "weakest" one is just wherever the player
 * happened to stop, which is not a diagnosis.
 */
export function weakestWindow(
  stepBest: number[],
  totalNotes: number,
  windowSize = DRILL_WINDOW,
): DrillRange | null {
  if (totalNotes < windowSize * 2) return null;

  const credit = (i: number) => stepBest[i] ?? 0;

  // Needs enough of the piece attempted for "weakest" to mean anything.
  const attempted = Array.from({ length: totalNotes }, (_, i) => credit(i)).filter(
    (c) => c > 0,
  ).length;
  if (attempted < totalNotes / 2) return null;

  let sum = 0;
  for (let i = 0; i < windowSize; i++) sum += credit(i);

  let best = { start: 0, total: sum };
  let running = sum;

  for (let start = 1; start + windowSize <= totalNotes; start++) {
    running += credit(start + windowSize - 1) - credit(start - 1);
    if (running < best.total) best = { start, total: running };
  }

  const windowMean = best.total / windowSize;
  const pieceMean =
    Array.from({ length: totalNotes }, (_, i) => credit(i)).reduce((a, b) => a + b, 0) / totalNotes;

  // Only when this stretch is actually worse than the piece as a whole.
  if (pieceMean - windowMean < WORTH_DRILLING) return null;

  return { start: best.start, end: best.start + windowSize - 1, score: windowMean };
}
