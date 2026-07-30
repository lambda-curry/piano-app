import { describe, expect, it } from 'vitest';
import { Matcher, type StepView } from './matcher';

const steps = (spec: number[][]): StepView[] =>
  spec.map((pitches, i) => ({ index: i, pitches, beat: i, duration: 1 }));

const play = (m: Matcher, pitch: number, at: number) =>
  m.observe([{ pitch, at, confidence: 0.9 }], at);

describe('wait mode', () => {
  it('advances only when the expected note is played', () => {
    const m = new Matcher(steps([[60], [62], [64]]));
    m.start(0);

    expect(m.currentIndex).toBe(0);
    play(m, 60, 100);
    expect(m.currentIndex).toBe(1);
    play(m, 62, 200);
    expect(m.currentIndex).toBe(2);
  });

  it('does not advance on a wrong note', () => {
    const m = new Matcher(steps([[60], [62]]));
    m.start(0);

    play(m, 61, 100);
    expect(m.currentIndex).toBe(0);

    const done = play(m, 60, 200);
    expect(m.currentIndex).toBe(1);
    // The earlier fumble is remembered against the step she eventually got.
    expect(done[0].outcome).toBe('wrong');
  });

  it('records hesitation', () => {
    const m = new Matcher(steps([[60], [62]]));
    m.start(0);
    const [r] = play(m, 60, 1500);
    expect(r.hesitationMs).toBe(1500);
  });

  it('requires every note of a chord by default', () => {
    const m = new Matcher(steps([[60, 64, 67], [72]]));
    m.start(0);

    play(m, 60, 10);
    play(m, 64, 20);
    expect(m.currentIndex).toBe(0);

    play(m, 67, 30);
    expect(m.currentIndex).toBe(1);
  });

  it('can credit a partial chord when tolerance is relaxed', () => {
    const m = new Matcher(steps([[60, 64, 67], [72]]), { chordTolerance: 0.6 });
    m.start(0);

    play(m, 60, 10);
    play(m, 64, 20);
    expect(m.currentIndex).toBe(1);
  });

  it('resyncs when she is ahead of the cursor', () => {
    // A missed detection on step 0 must not strand her: playing step 1's note
    // catches the cursor up rather than counting as a wrong note.
    //
    // Only once step 0 has genuinely been waited on, though. Detection is noisy
    // enough that an immediate resync lets stray onsets walk the score forward.
    const m = new Matcher(steps([[60], [62], [64]]));
    m.start(0);

    play(m, 62, 8000);
    expect(m.currentIndex).toBe(2);
    expect(m.allResults[0].outcome).toBe('missed');
  });

  it('does not resync to a distant note', () => {
    const m = new Matcher(steps([[60], [62], [64], [65], [67]]));
    m.start(0);

    play(m, 67, 100); // four steps ahead — treat as a wrong note, not a skip
    expect(m.currentIndex).toBe(0);
  });

  it('supports restarting a measure', () => {
    const m = new Matcher(steps([[60], [62], [64]]));
    m.start(0);
    play(m, 60, 10);
    play(m, 62, 20);
    expect(m.currentIndex).toBe(2);

    m.seek(0, 30);
    expect(m.currentIndex).toBe(0);
    play(m, 60, 40);
    expect(m.currentIndex).toBe(1);
  });

  it('reports finished at the end', () => {
    const m = new Matcher(steps([[60]]));
    m.start(0);
    play(m, 60, 10);
    expect(m.finished).toBe(true);
  });

  it('listens for the current note only', () => {
    // Upcoming notes must stay out of the filter: a single strike that matched a
    // later note would look like she had run ahead, and the score would skip.
    const m = new Matcher(steps([[60], [62], [64], [90]]));
    m.start(0);

    expect([...m.activePitches]).toEqual([60]);
    play(m, 60, 100);
    expect([...m.activePitches]).toEqual([62]);
  });
});

describe('recovering from mistakes', () => {
  it('a wrong note then a correction costs no position', () => {
    const m = new Matcher(steps([[60], [62], [64], [65]]));
    m.start(0);

    play(m, 61, 100); // fumbled a semitone
    expect(m.currentIndex).toBe(0);

    play(m, 60, 300); // corrected
    expect(m.currentIndex).toBe(1);
    expect(m.allResults[0].outcome).toBe('wrong');

    // And she carries on from exactly where she was.
    play(m, 62, 500);
    expect(m.currentIndex).toBe(2);
  });

  it('repeated fumbles still only advance one note', () => {
    const m = new Matcher(steps([[60], [62], [64]]));
    m.start(0);

    for (const wrong of [59, 61, 63, 66]) play(m, wrong, 100);
    expect(m.currentIndex).toBe(0);

    play(m, 60, 500);
    expect(m.currentIndex).toBe(1);
  });

  it('a missed note costs exactly one step, never more', () => {
    // Detection dropped note 1; she plays note 2 and should land there — not be
    // carried further into the piece by one stray match.
    const m = new Matcher(steps([[60], [62], [64], [65], [67]]));
    m.start(0);

    play(m, 62, 8000);
    expect(m.currentIndex).toBe(2);
    expect(m.allResults[0].outcome).toBe('missed');
  });

  it('will not skip two notes at once', () => {
    const m = new Matcher(steps([[60], [62], [64], [65]]));
    m.start(0);

    play(m, 64, 200); // two ahead — too far to be a plausible recovery
    expect(m.currentIndex).toBe(0);
  });

  it('an unmatched onset is counted but does not spoil the grade', () => {
    // A live session scored 0% on notes that were all played correctly: the
    // whole-signal onset fired just before each pitch was recognised. Progress
    // data steers months of drilling, so this signal is counted only.
    const m = new Matcher(steps([[60], [62]]));
    m.start(0);

    m.markWrong();
    m.markWrong();
    const [r] = play(m, 60, 200);

    expect(r.outcome).toBe('correct');
    expect(m.unmatched).toBe(2);
  });

  it('an actual wrong pitch still spoils the grade', () => {
    // The identified case is trustworthy and must keep counting against her.
    const m = new Matcher(steps([[60], [62]]));
    m.start(0);
    play(m, 61, 100);
    const [r] = play(m, 60, 200);
    expect(r.outcome).toBe('wrong');
  });

  it('an identified wrong pitch holds the note rather than skipping it', () => {
    // Wait mode waits. Advancing here meant she never got to play the note she
    // was being scored on, and it was how a room walked the score: singing at
    // the phone put pitches inside the piece's range eight times in 25 seconds.
    const m = new Matcher(steps([[60], [62], [64]]));
    m.start(0);

    expect(m.observeWrong(61, 100)).toBeNull();
    expect(m.currentIndex).toBe(0);
  });

  it('records the fumble even though it did not advance', () => {
    const m = new Matcher(steps([[60], [62], [64]]));
    m.start(0);

    m.observeWrong(61, 100);
    const [r] = play(m, 60, 300);
    expect(r.outcome).toBe('wrong');
  });

  it('moves on when she plays the next note instead', () => {
    // The escape hatch, and the only thing that should count as leaving a note
    // behind: she played the *next* one, which a wrong note never implied.
    const m = new Matcher(steps([[60], [62], [64]]), { resyncAfterMs: 1000 });
    m.start(0);

    m.observeWrong(61, 100);
    expect(m.currentIndex).toBe(0);

    play(m, 62, 4000);
    expect(m.currentIndex).toBe(2);
    expect(m.allResults.map((r) => r.outcome)).toEqual(['missed', 'correct']);
  });

  it('upgrades a skipped note to corrected when she goes back and fixes it', () => {
    // Still reachable, just no longer via a wrong note: a note left behind by a
    // resync is open to being repaired.
    const m = new Matcher(steps([[60], [62], [64]]), { resyncAfterMs: 1000 });
    m.start(0);

    play(m, 62, 4000); // skipped ahead; step 0 is left missed
    expect(m.allResults[0].outcome).toBe('missed');

    play(m, 60, 5000); // went back and played what step 0 wanted
    expect(m.allResults[0].outcome).toBe('corrected');
    // Repairing the past must not move the cursor.
    expect(m.currentIndex).toBe(2);
  });

  it('does not treat a repair as another wrong note', () => {
    // Otherwise a skip would cascade: the note she goes back for reads as wrong
    // for wherever the cursor now is, and one slip walks down the piece.
    const m = new Matcher(steps([[60], [62], [64], [65]]), { resyncAfterMs: 1000 });
    m.start(0);

    play(m, 62, 4000);
    expect(m.currentIndex).toBe(2);

    m.observeWrong(60, 5000); // the repair, arriving via the wrong-note path
    expect(m.currentIndex).toBe(2);
    expect(m.allResults[0].outcome).toBe('corrected');
  });

  it('leaves a skipped note red when it is never fixed', () => {
    const m = new Matcher(steps([[60], [62]]), { resyncAfterMs: 1000 });
    m.start(0);
    m.observeWrong(61, 100);
    play(m, 62, 4000);
    expect(m.allResults[0].outcome).toBe('missed');
  });

  it('ignores a wrong report that names the expected pitch', () => {
    const m = new Matcher(steps([[60], [62]]));
    m.start(0);
    expect(m.observeWrong(60, 100)).toBeNull();
    expect(m.currentIndex).toBe(0);
  });

  it('reports how long the current note has been waited on', () => {
    const m = new Matcher(steps([[60], [62]]));
    m.start(0);
    expect(m.stalledMs(3000)).toBe(3000);

    play(m, 60, 3000);
    expect(m.stalledMs(3100)).toBe(100);
  });

  it('opens up the next note only as a recovery set', () => {
    const m = new Matcher(steps([[60], [62], [64]]));
    m.start(0);

    expect([...m.activePitches]).toEqual([60]);
    expect([...m.recoveryPitches()].sort((a, b) => a - b)).toEqual([60, 62]);
  });
});

describe('tempo mode', () => {
  it('marks a step missed once its window passes', () => {
    const m = new Matcher(steps([[60], [62]]), { mode: 'tempo', tempo: 60, timingWindowMs: 200 });
    m.start(0);

    // At 60bpm each beat is 1000ms; step 0 is due at 0ms.
    expect(m.tick(100)).toHaveLength(0);
    const out = m.tick(400);
    expect(out[0].outcome).toBe('missed');
    expect(m.currentIndex).toBe(1);
  });

  it('records signed timing error', () => {
    const m = new Matcher(steps([[60], [62]]), { mode: 'tempo', tempo: 60 });
    m.start(0);
    const [r] = play(m, 60, 120);
    expect(r.timingErrorMs).toBe(120);
  });

  it('counts a note played within the window as correct', () => {
    const m = new Matcher(steps([[60], [62]]), { mode: 'tempo', tempo: 60, timingWindowMs: 500 });
    m.start(0);
    const [r] = play(m, 60, 300);
    expect(r.outcome).toBe('correct');
    expect(m.tick(400)).toHaveLength(0);
  });
});

describe('restarting', () => {
  it('takes tempo mode back to the beginning rather than racing forward', () => {
    // The clock used to keep measuring from the original start, so everything
    // between the top and where she was sat already overdue — one tick retired
    // them all as missed and put the cursor straight back.
    const m = new Matcher(steps([[60], [62], [64], [65]]), { mode: 'tempo', tempo: 60 });
    m.start(0);

    m.tick(4000); // let the clock run well past several steps
    expect(m.currentIndex).toBeGreaterThan(1);

    m.restart(5000);
    expect(m.currentIndex).toBe(0);
    // Immediately after restarting, step 0 is due now — not long overdue.
    expect(m.tick(5100)).toHaveLength(0);
    expect(m.currentIndex).toBe(0);
  });

  it('discards the abandoned attempt', () => {
    const m = new Matcher(steps([[60], [62]]));
    m.start(0);
    play(m, 60, 100);
    expect(m.allResults).toHaveLength(1);

    m.restart(200);
    expect(m.allResults).toHaveLength(0);
    expect(m.unmatched).toBe(0);
  });

  it('forgets fumbles, so an old one cannot be "corrected" later', () => {
    const m = new Matcher(steps([[60], [62], [64]]));
    m.start(0);
    m.observeWrong(61, 100);

    m.restart(200);
    play(m, 60, 300);
    // Step 0 is a clean first-time hit in this run, not a repair of the last.
    expect(m.allResults[0].outcome).toBe('correct');
  });

  it('seeking mid-piece aligns the clock to that point', () => {
    const m = new Matcher(steps([[60], [62], [64], [65]]), { mode: 'tempo', tempo: 60 });
    m.start(0);
    m.seek(2, 10_000);
    expect(m.currentIndex).toBe(2);
    // Step 2 is due at the moment of the seek, so nothing is overdue yet.
    expect(m.tick(10_100)).toHaveLength(0);
  });
});

describe('robustness', () => {
  it('ignores rest-only steps', () => {
    const m = new Matcher(steps([[60], [], [62]]));
    m.start(0);
    play(m, 60, 10);
    play(m, 62, 20);
    expect(m.finished).toBe(true);
  });

  it('does nothing before start', () => {
    const m = new Matcher(steps([[60]]));
    expect(play(m, 60, 10)).toHaveLength(0);
  });

  it('ignores input after finishing', () => {
    const m = new Matcher(steps([[60]]));
    m.start(0);
    play(m, 60, 10);
    expect(play(m, 62, 20)).toHaveLength(0);
  });
});

describe('resyncing when a detection is dropped', () => {
  const twoNotes = () => [
    { index: 0, pitches: [60], beat: 0, duration: 1 },
    { index: 1, pitches: [62], beat: 1, duration: 1 },
    { index: 2, pitches: [64], beat: 2, duration: 1 },
  ];

  it('does not advance on hearing the next note while she is still working', () => {
    // The reported bug: detection is noisy — a real recording had 75 unmatched
    // onsets across 30 notes — and one landing on the upcoming note used to skip
    // two steps at once, then leave the step after it equally exposed.
    const m = new Matcher(twoNotes(), { mode: 'wait' });
    m.start(0);

    m.observe([{ pitch: 62, at: 500, confidence: 0.9 }], 500);

    expect(m.currentIndex).toBe(0);
    expect(m.current?.pitches).toEqual([60]);
  });

  it('still advances once the note has genuinely been waited on', () => {
    // A detection that never arrives must not strand her mid-piece.
    const m = new Matcher(twoNotes(), { mode: 'wait', resyncAfterMs: 1000 });
    m.start(0);

    m.observe([{ pitch: 62, at: 4000, confidence: 0.9 }], 4000);

    expect(m.currentIndex).toBe(2);
    expect(m.allResults.map((r) => r.outcome)).toEqual(['missed', 'correct']);
  });

  it('ignores wrong notes the piece could not contain', () => {
    // Straight from a recorded failure: showing the app off in a loud room, the
    // detector named A2, B2 and G3 twelve times against Ode to Joy, which lives
    // around E4. A named wrong note advances the cursor — correct for a real
    // misread, ruinous for a phantom — so the score walked to note 15 of 30
    // while nobody touched a key.
    const steps = Array.from({ length: 8 }, (_, i) => ({
      index: i,
      pitches: [64 + (i % 5)],
      beat: i,
      duration: 1,
    }));
    const m = new Matcher(steps, { mode: 'wait' });
    m.start(0);

    for (const pitch of [55, 47, 45, 55, 47, 45, 55, 47, 45, 55, 47, 45]) {
      m.observeWrong(pitch, 100);
    }

    expect(m.currentIndex).toBe(0);
    expect(m.allResults).toEqual([]);
  });

  it('still records a wrong note within reach of the piece', () => {
    // The other half: a genuine misread is a neighbouring key, and that has to
    // keep counting against the grade even though it no longer advances.
    const steps = Array.from({ length: 8 }, (_, i) => ({
      index: i,
      pitches: [64 + (i % 5)],
      beat: i,
      duration: 1,
    }));
    const m = new Matcher(steps, { mode: 'wait' });
    m.start(0);

    m.observeWrong(63, 100);
    const [r] = m.observe([{ pitch: 64, at: 200, confidence: 0.9 }], 200);

    expect(r.outcome).toBe('wrong');
  });

  it('does not let sustained noise walk the score to the end', () => {
    // The reported bug, and the one the single-onset test above missed: talking
    // near the phone auto-advanced through an entire piece and ended it.
    //
    // One stray onset is already handled. What wasn't: noise keeps arriving. Each
    // stall opens the next note to detection, a resync then completes two steps
    // and resets the clock, and the cycle repeats — so a piece walks itself
    // forward at two notes per stall while nobody plays a thing. In wait mode,
    // where the entire promise is that it waits, that has to be impossible.
    const steps = Array.from({ length: 30 }, (_, i) => ({
      index: i,
      pitches: [60 + (i % 12)],
      beat: i,
      duration: 1,
    }));
    const m = new Matcher(steps, { mode: 'wait' });
    m.start(0);

    // Noise on whatever the cursor is about to expect, once per stall window,
    // for two minutes. Never the note actually being waited for.
    let now = 0;
    for (let i = 0; i < 40 && m.currentIndex < steps.length; i++) {
      now += 6500;
      const upcoming = steps[m.currentIndex + 1]?.pitches[0];
      if (upcoming === undefined) break;
      m.observe([{ pitch: upcoming, at: now, confidence: 0.9 }], now);
    }

    expect(m.currentIndex).toBeLessThan(4);
  });

  it('treats an early upcoming note as wrong rather than as progress', () => {
    const m = new Matcher(twoNotes(), { mode: 'wait' });
    m.start(0);
    m.observe([{ pitch: 62, at: 300, confidence: 0.9 }], 300);
    m.observe([{ pitch: 60, at: 600, confidence: 0.9 }], 600);

    // She played the right note in the end; the stray one did not move her on.
    expect(m.allResults[0].outcome).toBe('wrong');
    expect(m.currentIndex).toBe(1);
  });
});
