// How a piece is scored.
//
// Kept separate from storage because the rules here are the product decision and
// deserve to be read, argued with, and tested without a localStorage stub in the
// way.
//
// The shape of it:
//
//   · One number per piece, over the WHOLE piece. Stopping after two clean notes
//     cannot inflate it, which was the actual defect in the old score — not the
//     fact that it went up.
//   · Credit per note is earned against the pace that note is written at, so a
//     run of quavers is tighter than a minim and no threshold has to be invented.
//     Without this, wait mode's 100% is available to anyone patient enough to
//     hunt for every note, which measures patience rather than playing.
//   · Credit accumulates per position across attempts, because nobody learns a
//     piece by playing it end to end thirty times — they drill the four bars
//     that keep collapsing, and that work should show up.
//   · Tempo is a rung, and rungs are MEASURED rather than unlocked. Play it up to
//     speed on the first attempt and you are certified there immediately; there
//     is nothing to climb past.

import type { StepOutcome } from '../engine/matcher';

/**
 * Practice tempos, as a fraction of the piece's written marking.
 *
 * Relative rather than absolute so a chorale and a rag start at the same
 * difficulty rather than the same metronome number.
 */
export const TEMPO_RUNGS = [0.5, 0.65, 0.8, 1] as const;

/** Score needed for a run to certify the rung it was played at. */
export const RUNG_CLEAR = 0.9;

/**
 * Slack on the threshold comparison.
 *
 * A run that earns exactly nine tenths sums to 0.8999999999999999 in binary
 * floating point, and nobody should have to replay a piece because of how
 * doubles round.
 */
const EPSILON = 1e-9;

/** What a fumble you went back and fixed is worth against playing it right away. */
export const CORRECTION_CREDIT = 0.5;

/**
 * Floor under a note's time budget.
 *
 * Grace notes and ornaments can be written at a duration no human reacts inside,
 * and a budget of 40ms would score them zero forever no matter how well the
 * piece was played.
 */
const MIN_BUDGET_MS = 250;

/** How many budgets' worth of hesitation reduces credit to nothing. */
const TAPER_AT = 3;

/** How long a note written as `beats` gets, at `tempo` beats per minute. */
export function budgetMs(beats: number, tempo: number): number {
  if (tempo <= 0) return MIN_BUDGET_MS;
  return Math.max(MIN_BUDGET_MS, (beats / tempo) * 60_000);
}

/**
 * Credit for one note, 0–1.
 *
 * A taper rather than a cliff: a note shouldn't flip between mastered and not
 * because of a single breath, and the gradient is what lets the score improve
 * as playing gets fluent rather than only when it crosses a line.
 */
export function stepCredit(outcome: StepOutcome, hesitationMs: number, budget: number): number {
  if (outcome === 'wrong' || outcome === 'missed') return 0;
  // A note you had to go back for was not read on sight, however quickly you
  // repaired it — so it earns the repair credit and not the pace credit.
  if (outcome === 'corrected') return CORRECTION_CREDIT;

  if (hesitationMs <= budget) return 1;
  const over = (hesitationMs - budget) / (budget * (TAPER_AT - 1));
  return Math.max(0, 1 - over);
}

export interface ScoredStep {
  stepIndex: number;
  outcome: StepOutcome;
  hesitationMs: number;
  /** The note's own written duration, in quarter notes. */
  beats: number;
}

/**
 * Score a run as if it had been played at `tempo`.
 *
 * The same recorded performance is scored against every rung — which is what
 * lets a single fluent run certify the top rung directly, with no ladder to
 * climb. Denominator is the whole piece, not what was attempted.
 */
export function scoreRun(steps: ScoredStep[], tempo: number, totalNotes: number): number {
  if (totalNotes <= 0) return 0;
  const earned = steps.reduce(
    (sum, s) => sum + stepCredit(s.outcome, s.hesitationMs, budgetMs(s.beats, tempo)),
    0,
  );
  return Math.min(1, earned / totalNotes);
}

/**
 * The fastest rung this run would have cleared, or -1 for none.
 *
 * Only meaningful for a complete run: holding a piece together end to end is a
 * separate skill from playing its hardest bar, and it is the one thing wait mode
 * would otherwise never ask for.
 */
export function achievedRung(steps: ScoredStep[], written: number, totalNotes: number): number {
  for (let i = TEMPO_RUNGS.length - 1; i >= 0; i--) {
    if (scoreRun(steps, written * TEMPO_RUNGS[i], totalNotes) >= RUNG_CLEAR - EPSILON) return i;
  }
  return -1;
}

/** Best credit seen at each position, which is what the piece score sums. */
export function mergeBest(previous: number[], steps: ScoredStep[], tempo: number): number[] {
  const best = [...previous];
  for (const s of steps) {
    const credit = stepCredit(s.outcome, s.hesitationMs, budgetMs(s.beats, tempo));
    best[s.stepIndex] = Math.max(best[s.stepIndex] ?? 0, credit);
  }
  return best;
}

/** A piece's score: accumulated best credit over every note it contains. */
export function pieceScore(stepBest: number[], totalNotes: number): number {
  if (totalNotes <= 0) return 0;
  const earned = stepBest.reduce((sum, c) => sum + (c ?? 0), 0);
  return Math.min(1, earned / totalNotes);
}

/**
 * Rhythm, scored separately from the notes.
 *
 * Deliberately not folded into the piece score. Sight-reading assessment treats
 * pitch and rhythm as distinct error classes, and they fail for different
 * reasons — playing the right notes in the wrong place is a different problem
 * from playing the wrong notes, and one number averaging both tells you neither.
 *
 * Only tempo mode can measure it. Wait mode has no clock to be early or late
 * against, which is the honest limit of a mode built to remove time pressure.
 */

/** Inside this share of a note's length, timing counts as on the beat. */
const TIMING_TIGHT = 0.15;
/** Past this share, it is not the same beat any more. */
const TIMING_LOOSE = 0.5;
/** Nobody plays to the millisecond, and short notes shouldn't demand it. */
const MIN_TIMING_MS = 80;

export function timingCredit(errorMs: number, beats: number, tempo: number): number {
  const noteMs = (beats / Math.max(tempo, 1)) * 60_000;
  // The floor sits on the tolerance, not on the note. Widening the note instead
  // would make every crotchet at ♩=120 hit the floor and quietly abandon
  // pace-relative timing at exactly the tempos people play at.
  const tight = Math.max(MIN_TIMING_MS, noteMs * TIMING_TIGHT);
  const loose = Math.max(tight * 2, noteMs * TIMING_LOOSE);

  const off = Math.abs(errorMs);
  if (off <= tight) return 1;
  if (off >= loose) return 0;
  return 1 - (off - tight) / (loose - tight);
}

/**
 * How well a run kept time, 0–1, or null when nothing could be measured.
 *
 * Null rather than zero: a wait-mode run has no timing information at all, and
 * reporting that as perfect rhythm would be a lie in one direction while
 * reporting it as none would be a lie in the other.
 */
export function rhythmScore(
  steps: { timingErrorMs?: number; beats: number }[],
  tempo: number,
): number | null {
  const timed = steps.filter((s) => s.timingErrorMs !== undefined);
  if (!timed.length) return null;

  const earned = timed.reduce((sum, s) => sum + timingCredit(s.timingErrorMs!, s.beats, tempo), 0);
  return earned / timed.length;
}

/** The marking to practise at next: one rung above what has been certified. */
export function nextRung(certified: number): number {
  return Math.min(certified + 1, TEMPO_RUNGS.length - 1);
}

/** The metronome marking a rung works out to, for a piece written at `written`. */
export function rungTempo(written: number, rung: number): number {
  const i = Math.min(Math.max(rung, 0), TEMPO_RUNGS.length - 1);
  return Math.round(written * TEMPO_RUNGS[i]);
}

/**
 * How a rung reads on screen.
 *
 * A metronome marking, never a second percentage — "80% at 65% speed" is two
 * numbers in the same units meaning different things, which is unreadable. The
 * marking is also the language already printed on the music.
 */
export function rungLabel(written: number, rung: number): string {
  if (rung >= TEMPO_RUNGS.length - 1) return 'up to speed';
  return `♩=${rungTempo(written, rung)}`;
}
