import { describe, expect, it } from 'vitest';
import {
  achievedRung,
  budgetMs,
  mergeBest,
  pieceScore,
  rhythmScore,
  scoreRun,
  stepCredit,
  TEMPO_RUNGS,
  timingCredit,
  type ScoredStep,
} from './scoring';

const step = (
  stepIndex: number,
  outcome: ScoredStep['outcome'],
  hesitationMs: number,
  beats = 1,
): ScoredStep => ({ stepIndex, outcome, hesitationMs, beats });

/** A whole piece played cleanly, well inside the budget at any rung. */
const cleanRun = (n: number, hesitationMs = 100) =>
  Array.from({ length: n }, (_, i) => step(i, 'correct', hesitationMs));

describe('time budget', () => {
  it('gives a note the time it is written to last', () => {
    // A crotchet at 60bpm is a second.
    expect(budgetMs(1, 60)).toBe(1000);
    expect(budgetMs(0.5, 120)).toBe(250);
  });

  it('never drops below a length a human could react inside', () => {
    // A grace note written at a 30th of a beat is not a reaction test.
    expect(budgetMs(0.03, 120)).toBe(250);
  });
});

describe('credit for one note', () => {
  it('pays in full inside the budget', () => {
    expect(stepCredit('correct', 400, 500)).toBe(1);
    expect(stepCredit('correct', 500, 500)).toBe(1);
  });

  it('tapers rather than falling off a cliff', () => {
    // A note shouldn't flip between mastered and not over a single breath.
    const justOver = stepCredit('correct', 600, 500);
    expect(justOver).toBeGreaterThan(0.8);
    expect(justOver).toBeLessThan(1);
  });

  it('pays nothing once hesitation is far past the budget', () => {
    expect(stepCredit('correct', 1500, 500)).toBe(0);
    expect(stepCredit('correct', 9000, 500)).toBe(0);
  });

  it('pays nothing for a note left wrong or never played', () => {
    expect(stepCredit('wrong', 10, 500)).toBe(0);
    expect(stepCredit('missed', 10, 500)).toBe(0);
  });

  it('pays a repair half, however fast the repair was', () => {
    // Going back to fix it is a real skill; it still isn't reading on sight.
    expect(stepCredit('corrected', 10, 500)).toBe(0.5);
    expect(stepCredit('corrected', 5000, 500)).toBe(0.5);
  });
});

describe('scoring a run', () => {
  it('measures against the whole piece, not what was attempted', () => {
    // Two flawless notes of a thirty-note piece is not a mastered piece.
    expect(scoreRun(cleanRun(2), 60, 30)).toBeCloseTo(2 / 30);
  });

  it('gives a clean run through the whole piece full marks', () => {
    expect(scoreRun(cleanRun(30), 60, 30)).toBe(1);
  });

  it('scores the same run lower at a faster tempo', () => {
    // The identical performance, judged against tighter budgets.
    const run = cleanRun(20, 700);
    expect(scoreRun(run, 60, 20)).toBeGreaterThan(scoreRun(run, 160, 20));
  });

  it('cannot be inflated past full by extra notes', () => {
    expect(scoreRun(cleanRun(40), 60, 30)).toBe(1);
  });

  it('agrees with the piece score a first run banks', () => {
    // The run summary and the library card are two readings of one performance
    // and have to match. They didn't: the summary counted clean *outcomes* and
    // read 100% where the card read 98%, because a note found slowly is still
    // `correct` while the credit it earns tapers with hesitation.
    const run = [
      ...cleanRun(29),
      { stepIndex: 29, outcome: 'correct' as const, hesitationMs: 4000, beats: 1 },
    ];
    expect(scoreRun(run, 60, 30)).toBeCloseTo(pieceScore(mergeBest([], run, 60), 30));
    expect(scoreRun(run, 60, 30)).toBeLessThan(1);
  });
});

describe('tempo rungs', () => {
  it('certifies the top rung from a single fluent run', () => {
    // Playing it up to speed on the first attempt shouldn't mean climbing a
    // ladder to prove something already demonstrated.
    const run = cleanRun(24, 60);
    expect(achievedRung(run, 120, 24)).toBe(TEMPO_RUNGS.length - 1);
  });

  it('certifies only the slow rung when the playing is slow', () => {
    // A second per note is exactly a crotchet at half of 120bpm, and too slow
    // for every rung above that.
    expect(achievedRung(cleanRun(24, 1000), 120, 24)).toBe(0);
  });

  it('certifies nothing when the piece falls apart', () => {
    const run = Array.from({ length: 24 }, (_, i) => step(i, 'missed', 0));
    expect(achievedRung(run, 120, 24)).toBe(-1);
  });

  it('certifies nothing from a run that stopped early', () => {
    // Flawless for four notes says nothing about holding a piece together.
    expect(achievedRung(cleanRun(4), 120, 40)).toBe(-1);
  });
});

describe('accumulating across attempts', () => {
  it('keeps the best showing at each position', () => {
    const first = mergeBest([], [step(0, 'correct', 50), step(1, 'wrong', 50)], 60);
    const second = mergeBest(first, [step(0, 'wrong', 50), step(1, 'correct', 50)], 60);

    expect(second[0]).toBe(1);
    expect(second[1]).toBe(1);
  });

  it('lets drilling one hard bar raise the piece score', () => {
    // Nobody learns a piece by playing it end to end thirty times.
    const wholeRun = Array.from({ length: 10 }, (_, i) =>
      i === 7 ? step(i, 'wrong', 50) : step(i, 'correct', 50),
    );
    const after = mergeBest([], wholeRun, 60);
    expect(pieceScore(after, 10)).toBeCloseTo(0.9);

    const drill = mergeBest(after, [step(7, 'correct', 50)], 60);
    expect(pieceScore(drill, 10)).toBe(1);
  });

  it('never lets a worse attempt pull the score down', () => {
    const good = mergeBest([], cleanRun(5), 60);
    const bad = mergeBest(good, [step(0, 'missed', 0), step(1, 'missed', 0)], 60);
    expect(pieceScore(bad, 5)).toBe(1);
  });

  it('counts positions never reached as nothing earned', () => {
    const partial = mergeBest([], cleanRun(3), 60);
    expect(pieceScore(partial, 30)).toBeCloseTo(0.1);
  });
});

describe('rhythm', () => {
  const timed = (n: number, errorMs: number, beats = 1) =>
    Array.from({ length: n }, () => ({ timingErrorMs: errorMs, beats }));

  it('pays in full for playing on the beat', () => {
    expect(rhythmScore(timed(8, 0), 60)).toBe(1);
  });

  it('does not care about a few milliseconds', () => {
    // A crotchet at 60bpm is a second; 100ms early is inside the beat.
    expect(rhythmScore(timed(8, 100), 60)).toBe(1);
  });

  it('treats early and late the same', () => {
    expect(rhythmScore(timed(8, 300), 60)).toBe(rhythmScore(timed(8, -300), 60));
  });

  it('pays nothing once a note lands on a different beat', () => {
    expect(rhythmScore(timed(8, 900), 60)).toBe(0);
  });

  it('judges short notes against their own length, not a fixed window', () => {
    // 200ms adrift is nothing under a whole note and hopeless under a quaver.
    expect(timingCredit(200, 4, 60)).toBe(1);
    expect(timingCredit(200, 0.5, 120)).toBe(0);
  });

  it('says nothing rather than guessing when there was no clock', () => {
    // Wait mode has no beat to be early or late against.
    expect(rhythmScore([{ beats: 1 }, { beats: 1 }], 60)).toBeNull();
  });
});
