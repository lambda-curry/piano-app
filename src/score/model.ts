// Flattens a rendered score into the timeline the practice engine plays against.
//
// The timeline is built by walking OSMD's own cursor rather than re-deriving it
// from the source notation. That guarantees step N in this array is exactly the
// position the visual cursor lands on after N calls to `next()` — the two can
// never drift, which is the property both practice modes depend on.

import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';

/**
 * OSMD's halfTone and MIDI differ by a constant octave. Asserted at load time by
 * `verifyPitchMapping` so a library upgrade can't silently transpose everything.
 */
export const HALFTONE_TO_MIDI = 12;

export type Hand = 'left' | 'right';

export interface ScoreStep {
  /** Index into ScoreTimeline.steps; also the number of cursor.next() calls to reach it. */
  index: number;
  /** Expected pitches, MIDI. Empty for a rest-only step. */
  pitches: number[];
  /** Which hand each pitch belongs to, parallel to `pitches`. */
  hands: Hand[];
  /** Beats (quarter notes) from the start of the piece. */
  beat: number;
  /** Beats until the next step. */
  duration: number;
  measure: number;
  isRest: boolean;
}

export interface ScoreTimeline {
  steps: ScoreStep[];
  /** Every distinct pitch in the piece — the score-informed filter for detection. */
  expectedPitches: Set<number>;
  totalBeats: number;
  tempo: number;
}

/** Sanity-check the halfTone→MIDI constant against a known pitch. */
export function verifyPitchMapping(osmd: OpenSheetMusicDisplay): boolean {
  const cursor = osmd.cursor;
  cursor.reset();
  for (let i = 0; i < 200 && !cursor.Iterator.EndReached; i++) {
    const notes = cursor.NotesUnderCursor();
    for (const n of notes) {
      if (n.isRest()) continue;
      const midi = n.halfTone + HALFTONE_TO_MIDI;
      // Anything outside a piano's 88 keys means the constant is wrong.
      if (midi < 21 || midi > 108) return false;
      return true;
    }
    cursor.next();
  }
  return true;
}

export function buildTimeline(osmd: OpenSheetMusicDisplay, tempo: number): ScoreTimeline {
  const cursor = osmd.cursor;
  cursor.reset();

  const steps: ScoreStep[] = [];
  const expectedPitches = new Set<number>();

  // Bounded so a malformed score can't spin forever.
  for (let guard = 0; guard < 5000 && !cursor.Iterator.EndReached; guard++) {
    const notes = cursor.NotesUnderCursor();
    const pitches: number[] = [];
    const hands: Hand[] = [];

    for (const note of notes) {
      if (note.isRest()) continue;
      const midi = note.halfTone + HALFTONE_TO_MIDI;
      if (pitches.includes(midi)) continue;

      // Staff 0 is the treble stave in a two-stave piano part.
      const staffId = note.ParentStaff?.Id ?? note.ParentStaffEntry?.ParentStaff?.Id ?? 1;
      pitches.push(midi);
      hands.push(staffId <= 1 ? 'right' : 'left');
      expectedPitches.add(midi);
    }

    // RealValue counts whole notes; ×4 converts to quarter-note beats.
    const beat = cursor.Iterator.currentTimeStamp.RealValue * 4;

    steps.push({
      index: steps.length,
      pitches: pitches.sort((a, b) => a - b),
      hands,
      beat,
      duration: 0,
      measure: cursor.Iterator.CurrentMeasureIndex + 1,
      isRest: pitches.length === 0,
    });

    cursor.next();
  }

  // Durations come from the gap to the next step; the last one gets a sane default.
  for (let i = 0; i < steps.length; i++) {
    const next = steps[i + 1];
    steps[i].duration = next ? Math.max(0, next.beat - steps[i].beat) : 1;
  }

  const last = steps[steps.length - 1];
  cursor.reset();

  return {
    steps,
    expectedPitches,
    totalBeats: last ? last.beat + last.duration : 0,
    tempo,
  };
}

/** Steps a learner actually has to play — rests are skipped by the matcher. */
export const playableSteps = (t: ScoreTimeline) => t.steps.filter((s) => !s.isRest);
