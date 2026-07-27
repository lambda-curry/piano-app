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

/**
 * Was one piano grand staff split into two parts by a converter?
 *
 * MIDI and Humdrum cannot express "one instrument, two staves", so every
 * converted piano score arrives as an upper part and a lower part. Read as two
 * instruments, the whole left hand is graded as the right one — measured on a
 * converted Clementi, all 330 notes came back as right, bass included.
 *
 * Strict on purpose. A violin-and-piano sonata is also two parts, and treating
 * its violin line as somebody's left hand would be worse than not trying.
 */
function splitGrandStaff(osmd: OpenSheetMusicDisplay): boolean {
  const instruments = osmd.Sheet?.Instruments ?? [];
  if (instruments.length !== 2) return false;
  // A real two-player duet gives each player a grand staff of their own.
  if (instruments.some((i) => (i.Staves?.length ?? 1) !== 1)) return false;

  return instruments.every((i) => {
    const name = i.Name ?? '';
    return !name.trim() || /piano|klavier|pf\b|upper|lower|right|left|musicxml part/i.test(name);
  });
}

export function buildTimeline(osmd: OpenSheetMusicDisplay, tempo: number): ScoreTimeline {
  const cursor = osmd.cursor;
  cursor.reset();

  const grandStaff = splitGrandStaff(osmd);

  const steps: ScoreStep[] = [];
  const expectedPitches = new Set<number>();

  // Bounded so a malformed score can't spin forever.
  for (let guard = 0; guard < 5000 && !cursor.Iterator.EndReached; guard++) {
    const notes = cursor.NotesUnderCursor();
    // Kept as pairs until sorted: `pitches` and `hands` are parallel arrays, and
    // sorting one without the other silently swaps which hand plays what.
    const voiced: { midi: number; hand: Hand }[] = [];

    for (const note of notes) {
      if (note.isRest()) continue;
      const midi = note.halfTone + HALFTONE_TO_MIDI;
      if (voiced.some((v) => v.midi === midi)) continue;

      // Staff 1 is the treble stave in a two-stave piano part.
      const staff = note.ParentStaff ?? note.ParentStaffEntry?.ParentStaff;
      // `idInMusicSheet` counts staves across the whole score; `Id` counts them
      // within a part, so it reads 1 for both staves of a split grand staff.
      // Which number means "the left hand" therefore depends on the shape.
      const staffIndex = grandStaff ? (staff?.idInMusicSheet ?? 0) : (staff?.Id ?? 1) - 1;
      voiced.push({ midi, hand: staffIndex <= 0 ? 'right' : 'left' });
      expectedPitches.add(midi);
    }

    voiced.sort((a, b) => a.midi - b.midi);
    const pitches = voiced.map((v) => v.midi);
    const hands = voiced.map((v) => v.hand);

    // RealValue counts whole notes; ×4 converts to quarter-note beats.
    const beat = cursor.Iterator.currentTimeStamp.RealValue * 4;

    steps.push({
      index: steps.length,
      pitches,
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

export type HandMode = 'right' | 'left' | 'both';

/**
 * Narrow a timeline to one hand.
 *
 * Learning a piece hands-separately then putting them together is how piano is
 * taught, and it's why practice would otherwise stall: Ode to Joy opens on a
 * C3+E4 chord, so a right-hand-only run waits forever for a left-hand note that
 * is never coming. The visual score is unchanged — she still reads both staves,
 * only the grading narrows.
 */
export function forHand(timeline: ScoreTimeline, hand: HandMode): ScoreTimeline {
  if (hand === 'both') return timeline;

  const steps = timeline.steps.map((s) => {
    const pitches: number[] = [];
    const hands: typeof s.hands = [];
    s.pitches.forEach((p, i) => {
      if (s.hands[i] === hand) {
        pitches.push(p);
        hands.push(s.hands[i]);
      }
    });
    return { ...s, pitches, hands, isRest: pitches.length === 0 };
  });

  return {
    ...timeline,
    steps,
    expectedPitches: new Set(steps.flatMap((s) => s.pitches)),
  };
}
