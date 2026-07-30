// The practice engine: decides whether what was played matches what the score
// asked for, and when to advance.
//
// Two modes, sharing one matcher:
//   wait  — the score holds until the expected notes are played. No time
//           pressure, and the app always knows exactly where she is.
//   tempo — the cursor advances on a clock and notes are graded against when
//           they should have happened.
//
// Deliberately forgiving, because the hard case here isn't expressive rubato
// (what score-following research benchmarks) — it's a learner stopping mid-bar,
// repeating a measure, or hitting a neighbouring key first. Those must not
// derail the session.

export type Mode = 'wait' | 'tempo';

export interface PlayedNote {
  pitch: number;
  /** Milliseconds, performance.now() domain. */
  at: number;
  confidence: number;
}

/**
 * How a step ended up.
 *
 * `corrected` exists because a mistake that gets fixed is not the same as one
 * that stands: the player went back, found the note, and got it right. That
 * deserves to read differently from a fumble left behind.
 */
export type StepOutcome = 'correct' | 'wrong' | 'missed' | 'corrected';

export interface StepResult {
  stepIndex: number;
  outcome: StepOutcome;
  expected: number[];
  played: number[];
  /** Milliseconds from the step becoming current to it being satisfied. */
  hesitationMs: number;
  /**
   * The note's own written duration in quarter notes.
   *
   * Carried through to scoring so hesitation is judged against the pace the
   * music is written at — a run of quavers gets a tighter budget than a minim,
   * with no threshold to invent.
   */
  beats: number;
  /** Signed timing error in ms; tempo mode only. */
  timingErrorMs?: number;
}

/**
 * How far outside the piece's own range a wrong note can plausibly land.
 *
 * A five-finger span. Misreading puts a finger on a neighbouring key or a hand
 * a position off — it does not put it two octaves down, which is what the room
 * does when it is mistaken for a note.
 */
const WRONG_NOTE_REACH = 5;

/** Consecutive resyncs allowed before she has to actually play something. */
const MAX_UNEARNED_RESYNCS = 1;

export interface MatcherOptions {
  mode: Mode;
  /** Beats per minute, quarter-note beats. */
  tempo: number;
  /**
   * How much of a chord must land before advancing. Below 1 a learner can be
   * credited for the melody while still fumbling an inner voice.
   */
  chordTolerance: number;
  /** Tempo mode: how late a note can be and still count. */
  timingWindowMs: number;
  /** Notes arriving within this window are treated as one simultaneous chord. */
  chordWindowMs: number;
  /**
   * How long the current note must have gone unplayed before hearing the *next*
   * one is read as "we missed a detection" rather than as noise.
   *
   * Detection is not clean: replaying a real session showed 75 unmatched onsets
   * across 30 notes — ringing strings, sympathetic resonance, a room. Any one of
   * those that happens to match the upcoming note will skip two steps at once,
   * so the resync has to be rare and earned. A beginner reading a piece takes
   * seconds per note, and none of that time should look like a missed note.
   */
  resyncAfterMs: number;
}

export const DEFAULT_OPTIONS: MatcherOptions = {
  mode: 'wait',
  tempo: 90,
  chordTolerance: 1,
  timingWindowMs: 600,
  chordWindowMs: 180,
  resyncAfterMs: 6000,
};

export interface StepView {
  index: number;
  pitches: number[];
  beat: number;
  duration: number;
}

/**
 * Matches played notes against a step list. Framework-free and clock-injected so
 * the whole thing is unit-testable without audio or a browser.
 */
export class Matcher {
  private steps: StepView[];
  private opts: MatcherOptions;

  private cursor = 0;
  private stepEnteredAt = 0;
  /**
   * Resyncs since the last note she genuinely played.
   *
   * A dropped detection is believable once. A dropped detection on every note in
   * a row is not — that is noise, and treating it as "she's ahead" is how a piece
   * walks itself to the end while nobody plays. Real playing clears this the
   * moment any note actually matches.
   */
  private resyncsSinceProgress = 0;
  private satisfied = new Set<number>();
  private wrongThisStep: number[] = [];
  private results: StepResult[] = [];
  private startedAt = 0;
  private running = false;
  private unmatchedOnsets = 0;
  /** Steps left behind wrong or missed, still open to being corrected. */
  private failed = new Map<number, StepResult>();

  /** The piece's own pitch range, widened by a hand span. */
  private readonly reach: [number, number];

  constructor(steps: StepView[], options: Partial<MatcherOptions> = {}) {
    this.steps = steps.filter((s) => s.pitches.length > 0);
    this.opts = { ...DEFAULT_OPTIONS, ...options };
    const all = this.steps.flatMap((s) => s.pitches);
    this.reach = all.length
      ? [Math.min(...all) - WRONG_NOTE_REACH, Math.max(...all) + WRONG_NOTE_REACH]
      : [0, 127];
  }

  get currentIndex(): number {
    return this.cursor;
  }

  get current(): StepView | undefined {
    return this.steps[this.cursor];
  }

  get finished(): boolean {
    return this.cursor >= this.steps.length;
  }

  get allResults(): StepResult[] {
    return this.results;
  }

  /**
   * Pitches worth listening for right now — the score-informed detection filter.
   *
   * Strictly the current step. Including upcoming steps meant a single strike
   * could satisfy a *later* note, which resync then treated as "she's ahead" and
   * skipped forward — the score running away several notes at a time. Waiting
   * for exactly the expected note is also what wait mode promises.
   */
  get activePitches(): Set<number> {
    return new Set(this.steps[this.cursor]?.pitches ?? []);
  }

  /** How long the current note has been waited on. */
  stalledMs(now: number): number {
    return this.running ? now - this.stepEnteredAt : 0;
  }

  /**
   * Pitches to listen for once the current note has been waited on too long.
   *
   * Lookahead is what let a single strike satisfy a later note and send the
   * score racing ahead, so it stays closed during normal play. But a detection
   * that simply never arrives would otherwise strand her mid-piece while she
   * plays on — so after a stall, the next note opens up as an escape hatch. One
   * step only: further than that and a stray note could skip a whole phrase.
   */
  recoveryPitches(): Set<number> {
    const s = new Set(this.steps[this.cursor]?.pitches ?? []);
    for (const p of this.steps[this.cursor + 1]?.pitches ?? []) s.add(p);
    return s;
  }

  start(now: number): void {
    this.running = true;
    this.startedAt = now;
    this.stepEnteredAt = now;
    this.cursor = 0;
    this.satisfied.clear();
    this.wrongThisStep = [];
    this.results = [];
    this.failed.clear();
    this.unmatchedOnsets = 0;
  }

  stop(): void {
    this.running = false;
  }

  /** Beats elapsed since start, for driving the cursor in tempo mode. */
  beatsElapsed(now: number): number {
    return ((now - this.startedAt) / 60000) * this.opts.tempo;
  }

  /**
   * Feed detected onsets. Returns any steps completed by this batch.
   *
   * Notes not in the current expectation are recorded as wrong but never advance
   * the cursor — a wrong note is information, not a reason to lose her place.
   */
  observe(notes: PlayedNote[], now: number): StepResult[] {
    if (!this.running || this.finished) return [];

    const completed: StepResult[] = [];

    for (const note of notes) {
      const step = this.steps[this.cursor];
      if (!step) break;

      if (step.pitches.includes(note.pitch)) {
        this.satisfied.add(note.pitch);
      } else if (this.correctIfFailed(note.pitch)) {
        // Repairing an earlier fumble. Nothing to advance — she is fixing the
        // past, and the cursor stays where the music actually is.
        continue;
      } else if (
        this.isUpcoming(note.pitch) &&
        this.stalledMs(now) > this.opts.resyncAfterMs &&
        this.resyncsSinceProgress < MAX_UNEARNED_RESYNCS
      ) {
        // She's ahead of the cursor, and has been on this note long enough that
        // a dropped detection is the better explanation than noise. Advance to
        // catch up instead of marking her wrong.
        //
        // The stall check is the whole safety of this branch. Without it a
        // single spurious onset that happens to match the next note advances two
        // steps, and the note after that is then equally exposed — which is how
        // a score walks itself forward while nobody is playing.
        const jumped = this.resyncTo(note.pitch, now);
        if (jumped) completed.push(...jumped);
        continue;
      } else {
        if (!this.wrongThisStep.includes(note.pitch)) this.wrongThisStep.push(note.pitch);
        continue;
      }

      const needed = Math.max(1, Math.ceil(step.pitches.length * this.opts.chordTolerance));
      if (this.satisfied.size >= needed) {
        this.resyncsSinceProgress = 0;
        completed.push(this.completeStep('correct', now));
      }
    }

    return completed;
  }

  /**
   * Tempo mode only: call on a clock. Any step whose window has passed without
   * being played is recorded as missed and the cursor moves on.
   */
  tick(now: number): StepResult[] {
    if (!this.running || this.finished || this.opts.mode !== 'tempo') return [];

    const out: StepResult[] = [];
    const beats = this.beatsElapsed(now);

    while (!this.finished) {
      const step = this.steps[this.cursor];
      const dueAtMs = (step.beat / this.opts.tempo) * 60000;
      const elapsedMs = now - this.startedAt;
      if (elapsedMs - dueAtMs <= this.opts.timingWindowMs) break;
      void beats;
      out.push(this.completeStep(this.satisfied.size > 0 ? 'correct' : 'missed', now));
    }

    return out;
  }

  /**
   * Something was struck that no expected pitch claimed.
   *
   * Counted but deliberately kept *out* of grading. The signal comes from a
   * whole-signal onset that can cross threshold a frame before the expected
   * pitch's own energy does, so on real audio it fires on correct notes — a
   * first live session scored 0% on notes that were all played correctly.
   * Progress data drives which notes get drilled for months, so a false "wrong"
   * is far more costly than a missed one. It stays as visual feedback only until
   * it can be validated against recorded sessions.
   */
  markWrong(): void {
    if (!this.running || this.finished) return;
    this.unmatchedOnsets++;
  }

  /**
   * An identified wrong pitch: record it and move on.
   *
   * Advancing rather than holding keeps the music flowing at the player's pace,
   * the way a teacher wouldn't stop them mid-phrase. It is only safe because the
   * pitch was *named* — a bare onset fires on room noise and on the previous
   * note's tail, and on a take played correctly end to end that produced 43 false
   * reports against this signal's zero.
   */
  observeWrong(pitch: number, now: number): StepResult | null {
    if (!this.running || this.finished) return null;

    // A note matching something already fumbled is the player going back to fix
    // it, not a fresh mistake — check that before condemning it.
    if (this.correctIfFailed(pitch)) return null;

    const step = this.steps[this.cursor];
    if (!step || step.pitches.includes(pitch)) return null;

    // Out of the piece's reach entirely: that's the room, not a misread.
    //
    // A named wrong note advances the cursor, which is right for a real mistake
    // and ruinous for a phantom one. Talking near the phone in a loud room named
    // A2, B2 and G3 twelve times against a piece living around E4 — two octaves
    // below anything on the page — and walked the score forward each time.
    if (pitch < this.reach[0] || pitch > this.reach[1]) return null;

    this.wrongThisStep.push(pitch);

    // Wait mode waits — a wrong note is information, not progress.
    //
    // Advancing here skipped the note outright, so she never got to play the one
    // she was being scored on, and it was the last way a room could walk the
    // score: singing at the phone landed pitches inside the piece's range eight
    // times in 25 seconds and every one stepped the cursor forward.
    //
    // Moving on is still easy, it just has to be *her* doing it: play the next
    // note and the resync picks it up. That is the real signal that she has left
    // this one behind, where a wrong note only ever meant she was still on it.
    if (this.opts.mode === 'wait') return null;

    return this.completeStep('wrong', now);
  }

  /**
   * Marks an earlier failed step as corrected if this pitch was what it wanted.
   * Deliberately does not move the cursor: she is repairing the past, not
   * relocating to it.
   */
  private correctIfFailed(pitch: number): boolean {
    for (const [index, result] of this.failed) {
      if (!result.expected.includes(pitch)) continue;
      result.outcome = 'corrected';
      this.failed.delete(index);
      return true;
    }
    return false;
  }

  /** Unmatched onsets seen this session; diagnostic, not part of grading. */
  get unmatched(): number {
    return this.unmatchedOnsets;
  }

  /** Jump the cursor back, e.g. she restarted a measure. */
  seek(stepIndex: number, now: number): void {
    this.cursor = Math.max(0, Math.min(stepIndex, this.steps.length));
    this.stepEnteredAt = now;
    this.satisfied.clear();
    this.wrongThisStep = [];

    // Realign the tempo clock so the target step is due *now*.
    //
    // Without this the clock still measures from the original start, so seeking
    // backwards leaves every step between here and there already overdue — and
    // the next tick retires them all as missed and races the cursor straight
    // back to where it was. Restarting mid-piece did nothing at all.
    const step = this.steps[this.cursor];
    this.startedAt = step ? now - (step.beat / this.opts.tempo) * 60000 : now;
  }

  /**
   * Start the piece over from the top.
   *
   * Distinct from seek(0): a restart discards the attempt as well as the
   * position. Otherwise the abandoned run's results stay in the tally and the
   * final score describes two attempts stitched together.
   */
  restart(now: number): void {
    this.results = [];
    this.failed.clear();
    this.unmatchedOnsets = 0;
    this.seek(0, now);
  }

  /**
   * Exactly one step ahead.
   *
   * A wrong note during a correction, or a stray detection, must never cost more
   * than a single note of position — looking further ahead means one bad match
   * can skip a whole phrase, which is far more disorienting than simply not
   * advancing.
   */
  private isUpcoming(pitch: number): boolean {
    return this.steps[this.cursor + 1]?.pitches.includes(pitch) ?? false;
  }

  private resyncTo(pitch: number, now: number): StepResult[] {
    const next = this.steps[this.cursor + 1];
    if (!next?.pitches.includes(pitch)) return [];

    // The skipped note is recorded as missed rather than silently dropped, so
    // the progress data still reflects what actually happened.
    this.resyncsSinceProgress++;
    const out: StepResult[] = [this.completeStep('missed', now)];
    this.satisfied.add(pitch);

    const step = this.steps[this.cursor];
    if (step) {
      const needed = Math.max(1, Math.ceil(step.pitches.length * this.opts.chordTolerance));
      if (this.satisfied.size >= needed) out.push(this.completeStep('correct', now));
    }
    return out;
  }

  private completeStep(outcome: StepOutcome, now: number): StepResult {
    const step = this.steps[this.cursor];
    const result: StepResult = {
      stepIndex: step.index,
      outcome: this.wrongThisStep.length && outcome === 'correct' ? 'wrong' : outcome,
      expected: [...step.pitches],
      played: [...this.satisfied],
      hesitationMs: now - this.stepEnteredAt,
      beats: step.duration,
    };

    if (this.opts.mode === 'tempo') {
      const dueAtMs = (step.beat / this.opts.tempo) * 60000;
      result.timingErrorMs = now - this.startedAt - dueAtMs;
    }

    // Kept referencable so a later correction can upgrade it in place — the
    // results array holds the same object the UI paints from.
    if (result.outcome === 'wrong' || result.outcome === 'missed') {
      this.failed.set(step.index, result);
    }

    this.results.push(result);
    this.cursor++;
    this.stepEnteredAt = now;
    this.satisfied.clear();
    this.wrongThisStep = [];
    return result;
  }
}
