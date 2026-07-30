// The practice session: microphone in, graded results out.
//
// Split from the screen because they are two jobs. This one owns the pipeline —
// listener, matcher, tick loop, recording, and what happens when a run ends —
// and it is where every latency and correctness lesson in this app is encoded.
// The screen owns what you can see and press.
//
// Nothing here touches the DOM except `pulse`, which is here rather than in the
// component because feedback is part of observing a note, not part of drawing
// the page.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Listener } from '../engine/listener';
import { micHelp, MicTimeout, MicUnavailable, type MicStep } from '../audio/mic';
import { Matcher, type Mode, type StepOutcome, type StepResult } from '../engine/matcher';
import { load, recordSession } from '../progress/store';
import { addToShelf } from '../progress/shelf';
import { weakestWindow } from '../progress/drill';
import { forHand, type HandMode, type ScoreTimeline } from '../score/model';
import type { PlayablePiece } from '../score/piece';
import { SessionRecorder } from '../audio/recorder';
import { Playback } from '../audio/playback';

export type Phase = 'setup' | 'arming' | 'countdown' | 'playing' | 'done';

/**
 * How long to wait on one note before assuming its detection was missed.
 *
 * Was 2.5s, which is nothing for someone reading a piece for the first time —
 * a beginner sits above it almost permanently, so the next note was open to
 * detection almost the whole session. Replaying a real recording found 75
 * unmatched onsets across 30 notes, and any one landing on that open note skips
 * two steps. Reported from a real phone as the score advancing on its own.
 *
 * Matches the matcher's own resync threshold, which now re-checks the stall
 * rather than trusting this to have gated it.
 */
const STALL_RECOVERY_MS = 6000;

interface Options {
  piece: PlayablePiece;
  mode: Mode;
  /** Beats per minute for this run — the practice rung, not the written mark. */
  tempo: number;
  /** Rung index, so a run banks credit at the tempo it was practised at. */
  rung: number;
  hand: HandMode;
  /** Grade only the rough patch, leaving the rest of the score readable. */
  drilling: boolean;
  recordOn: boolean;
}

export function usePracticeSession({
  piece,
  mode,
  tempo,
  rung,
  hand,
  drilling,
  recordOn,
}: Options) {
  const [phase, setPhase] = useState<Phase>('setup');
  /**
   * Which part of starting up is outstanding, so "Starting microphone…" can say
   * what it is actually waiting for — and, when it gives up, say that too.
   */
  const [armStep, setArmStep] = useState<MicStep | null>(null);
  const [timeline, setTimeline] = useState<ScoreTimeline | null>(null);
  const [cursorStep, setCursorStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [gateOpen, setGateOpen] = useState(false);
  const [results, setResults] = useState<StepResult[]>([]);
  const [countdown, setCountdown] = useState(3);
  const [recordNote, setRecordNote] = useState<string | null>(null);
  /** Per-step outcome, so the score can show what happened where. */
  const [outcomes, setOutcomes] = useState<Map<number, StepOutcome>>(new Map());
  const [listening, setListening] = useState(false);

  const listener = useRef<Listener | null>(null);
  const matcher = useRef<Matcher | null>(null);
  const tickTimer = useRef<number | null>(null);
  const timelineLen = useRef(0);
  const recorder = useRef(new SessionRecorder());
  const playback = useRef(new Playback());
  const recordTicker = useRef<number | null>(null);
  const gateWasOpen = useRef(false);

  const expected = useMemo(() => matcher.current?.current?.pitches ?? [], [cursorStep, phase]);
  const progress = timelineLen.current ? Math.min(1, cursorStep / timelineLen.current) : 0;

  /**
   * The matcher skips rest-only steps, so its internal index is not the number
   * of cursor.next() calls OSMD needs. StepView.index carries the original
   * timeline position — always drive the visual cursor from that.
   */
  const syncCursor = useCallback((m: Matcher) => {
    setCursorStep(m.current?.index ?? timelineLen.current);
  }, []);

  const stop = useCallback(async () => {
    if (tickTimer.current !== null) window.clearInterval(tickTimer.current);
    tickTimer.current = null;
    matcher.current?.stop();
    await listener.current?.stop();
    listener.current = null;
  }, []);

  // Releasing the mic when leaving is not optional — the browser keeps the
  // recording indicator up and drains battery otherwise.
  useEffect(() => () => void stop(), [stop]);

  const finish = useCallback(
    (final: StepResult[]) => {
      setPhase('done');
      setResults(final);
      if (final.length) {
        const total = timeline
          ? forHand(timeline, hand).steps.filter((s) => s.pitches.length).length
          : 0;
        recordSession(piece.id, final, total, piece.tempo, rung);
        // Having played it is the strongest possible signal that it belongs on
        // the shelf, so it goes there without being asked.
        addToShelf(piece.id, 'practising');
      }

      if (recordTicker.current !== null) window.clearInterval(recordTicker.current);
      recordTicker.current = null;

      if (recorder.current.recording && timeline) {
        setRecordNote('Finishing recording…');
        void recorder.current
          .finish({
            pieceId: piece.id,
            hand,
            mode,
            sampleRate: listener.current?.sampleRate || 22050,
            startedAt: new Date().toISOString(),
            buildId: __BUILD_ID__,
            steps: forHand(timeline, hand).steps.map((s) => ({
              index: s.index,
              pitches: s.pitches,
              beat: s.beat,
            })),
          })
          .then(setRecordNote);
      }

      void stop();
    },
    [piece.id, piece.tempo, rung, stop, timeline, hand, mode],
  );

  /**
   * Pulse the cursor itself rather than the whole screen.
   *
   * Feedback belongs where her eyes already are; a full-screen flash is
   * disorienting and says nothing about where the mistake was.
   */
  const pulse = useCallback((ok: boolean) => {
    const el = document.querySelector<HTMLElement>('#cursorImg-0, img[id^="cursorImg"]');
    if (!el) return;
    el.style.transition = 'none';
    el.style.filter = ok
      ? 'hue-rotate(65deg) saturate(2.4) brightness(1.1)'
      : 'hue-rotate(-115deg) saturate(3) brightness(1.1)';
    window.setTimeout(() => {
      el.style.transition = 'filter 320ms ease-out';
      el.style.filter = '';
    }, 160);
  }, []);

  const handleNotes = useCallback(
    (notes: { pitch: number; at: number; confidence: number }[]) => {
      const m = matcher.current;
      if (!m) return;

      for (const n of notes) recorder.current.addEvent('detected', n.pitch);

      const done = m.observe(notes, performance.now());
      if (done.length) {
        syncCursor(m);
        recorder.current.addEvent('advanced', undefined, m.current?.index);
        pulse(!done.some((d) => d.outcome !== 'correct'));
      }
      setOutcomes(new Map(m.allResults.map((r) => [r.stepIndex, r.outcome])));
      if (m.finished) finish(m.allResults);
    },
    [finish, pulse, syncCursor],
  );

  /** Shared by the listener and by silent mode, so both behave identically. */
  const wrongNote = useCallback(
    (pitch: number) => {
      const m = matcher.current;
      if (!m) return;
      m.markWrong();
      recorder.current.addEvent('wrong', pitch);
      const res = m.observeWrong(pitch, performance.now());
      if (res) syncCursor(m);
      setOutcomes(new Map(m.allResults.map((r) => [r.stepIndex, r.outcome])));
      pulse(false);
      if (m.finished) finish(m.allResults);
    },
    [finish, pulse, syncCursor],
  );

  /**
   * The stretch worth repeating, as timeline indices.
   *
   * Computed over playable notes and mapped back, because stored credit is
   * keyed by timeline position — a piece with rests would otherwise drift, and
   * the drill would land somewhere near the trouble rather than on it.
   */
  const roughPatch = useMemo(() => {
    if (!timeline) return null;
    const stat = load().pieces[piece.id];
    if (!stat) return null;

    const playable = forHand(timeline, hand).steps.filter((s) => s.pitches.length);
    const credits = playable.map((s) => stat.stepBest[s.index] ?? 0);
    const range = weakestWindow(credits, credits.length);
    if (!range) return null;

    return { from: playable[range.start].index, to: playable[range.end].index };
  }, [timeline, hand, piece.id]);

  const makeMatcher = useCallback(
    (t: ScoreTimeline) => {
      const scoped = forHand(t, hand);
      // Drilling hides the rest of the piece from grading rather than from
      // view: she still reads the passage in context, only the graded span
      // narrows — the same trick hands-separate practice uses.
      const steps =
        drilling && roughPatch
          ? scoped.steps.map((s) =>
              s.index < roughPatch.from || s.index > roughPatch.to
                ? { ...s, pitches: [], isRest: true }
                : s,
            )
          : scoped.steps;

      const m = new Matcher(
        steps.map((s) => ({
          index: s.index,
          pitches: s.pitches,
          beat: s.beat,
          duration: s.duration,
        })),
        { mode, tempo },
      );
      m.start(performance.now());
      return m;
    },
    [mode, tempo, hand, drilling, roughPatch],
  );

  const runLoop = useCallback(() => {
    tickTimer.current = window.setInterval(() => {
      const cur = matcher.current;
      if (!cur) return;

      // Normally listen only for the current note. If it has been waited on far
      // longer than any hesitation would explain, the detection probably never
      // arrived — so open up the next note as an escape hatch rather than
      // stranding her while she plays on.
      const stalled = cur.stalledMs(performance.now()) > STALL_RECOVERY_MS;
      listener.current?.setTargets(stalled ? cur.recoveryPitches() : cur.activePitches);
      const missed = cur.tick(performance.now());
      if (missed.length) {
        syncCursor(cur);
        pulse(false);
      }
      if (cur.finished) finish(cur.allResults);
    }, 120);
  }, [finish, pulse, syncCursor]);

  const begin = useCallback(async () => {
    if (!timeline) return;

    // Playback drives the cursor on its own timers. Left running into a
    // practice run they keep moving it, so the score advances without anyone
    // playing — which reads exactly like wait mode being broken.
    playback.current.stop();
    setListening(false);

    setError(null);
    setResults([]);
    setCursorStep(0);

    // ?silent=1 runs the whole practice loop without the microphone, so the app
    // can be clicked through (and verified) away from a piano.
    const silent = import.meta.env.DEV && new URLSearchParams(location.search).has('silent');

    try {
      if (!silent) {
        setPhase('arming');
        const l = new Listener({
          onNotes: handleNotes,
          onWrongNote: wrongNote,
          onLevel: (rms, open) => {
            setLevel(rms);
            setGateOpen(open);
            // Recorded so a stalled take explains itself: if the gate had shut,
            // no analysis was running at all and the detector is not the
            // suspect. Levels go in too, to show whether the mic heard anything.
            recorder.current.addEvent('level', undefined, undefined, +rms.toFixed(5));
            if (open !== gateWasOpen.current) {
              gateWasOpen.current = open;
              recorder.current.addEvent('gate', undefined, undefined, open ? 1 : 0);
            }
          },
          onError: (err) => setError(String(err)),
        });
        await l.start(setArmStep);
        listener.current = l;

        if (recordOn) {
          recorder.current.start(l.sampleRate || 22050);
          l.onCapture = (samples) => recorder.current.addAudio(samples);
          // Surface streaming progress so a failing upload is visible while
          // there's still time to react, not discovered after the take.
          recordTicker.current = window.setInterval(
            () => setRecordNote(recorder.current.status),
            1000,
          );
        }

        // No room calibration. It bought a noise gate that is no longer used,
        // and cost 3.2 seconds during which the matcher did not yet exist — so
        // anything played in that window was not merely missed but never
        // listened for. A recorded session showed three notes lost that way,
        // and every note after them out of step.
      }

      // Tempo mode starts a clock, so she needs a beat to get her hands ready.
      if (mode === 'tempo') {
        setPhase('countdown');
        for (let n = 3; n > 0; n--) {
          setCountdown(n);
          await new Promise((r) => window.setTimeout(r, 700));
        }
      }

      const m = makeMatcher(timeline);
      matcher.current = m;
      listener.current?.setTargets(m.activePitches);

      setPhase('playing');
      runLoop();

      if (silent) {
        (window as unknown as Record<string, unknown>).__practice = {
          play: (pitches: number[]) =>
            handleNotes(pitches.map((p) => ({ pitch: p, at: performance.now(), confidence: 0.9 }))),
          // Routes through the same handler the listener uses, so silent mode
          // exercises the real path rather than a shortcut around it.
          playWrong: (pitch: number) => wrongNote(pitch),
          matcher: m,
        };
      }
    } catch (err) {
      setPhase('setup');
      // Whatever went wrong, nothing is half-open by the time this returns:
      // a live track or an unresumed context would otherwise be inherited by
      // the retry and fail it the same way.
      await listener.current?.stop().catch(() => {});
      listener.current = null;

      setError(
        err instanceof MicUnavailable
          ? micHelp(err.reason)
          : err instanceof MicTimeout
            ? err.step === 'permission'
              ? 'No answer to the microphone request. If no prompt appeared, the app may already have been refused the microphone — check Settings, then try again.'
              : 'The audio system did not finish starting. Try again.'
            : err instanceof DOMException && err.name === 'NotAllowedError'
              ? 'Microphone permission denied. Allow the mic and try again.'
              : String(err),
      );
    }
  }, [timeline, mode, handleNotes, makeMatcher, runLoop, recordOn, wrongNote]);

  const restart = useCallback(() => {
    const m = matcher.current;
    if (!m) return;
    m.restart(performance.now());
    setCursorStep(0);
    setResults([]);
    // Clear the marks too, or the previous attempt's reds and yellows stay on
    // the staff through a run that hasn't made those mistakes.
    setOutcomes(new Map());
  }, []);

  /**
   * Play the piece so it can be heard before it is attempted.
   *
   * Scoped to the chosen hand, because hearing the part you are about to play is
   * the useful version — the other hand is context you have not learned yet.
   */
  const listen = useCallback(() => {
    if (!timeline) return;
    if (playback.current.playing) {
      playback.current.stop();
      setListening(false);
      return;
    }

    setListening(true);
    playback.current.play(
      forHand(timeline, hand).steps.filter((s) => s.pitches.length),
      tempo,
      setCursorStep,
      0,
    );
    // The class stops itself at the end; this mirrors that back into the UI.
    window.setTimeout(() => setListening(playback.current.playing), 100);
  }, [timeline, hand, tempo]);

  // Never leave the room ringing after the screen is gone.
  useEffect(() => () => playback.current.stop(), []);

  /** Lowest and highest note the chosen hand actually plays. */
  const range = useMemo((): [number, number] | null => {
    if (!timeline) return null;
    const pitches = forHand(timeline, hand).steps.flatMap((s) => s.pitches);
    if (!pitches.length) return null;
    return [Math.min(...pitches), Math.max(...pitches)];
  }, [timeline, hand]);

  /**
   * Notes being met for the first time in this piece.
   *
   * A label on every key is a keyboard you read rather than learn, so only the
   * ones that have not come up before get named — which is also the moment the
   * hand has to move somewhere new.
   */
  const freshNotes = useMemo((): number[] => {
    if (!timeline) return [];
    const steps = forHand(timeline, hand).steps.filter((s) => s.pitches.length);
    const seen = new Set<number>();
    for (const step of steps) {
      if (step.index >= cursorStep) break;
      for (const p of step.pitches) seen.add(p);
    }
    return expected.filter((p) => !seen.has(p));
  }, [timeline, hand, cursorStep, expected]);

  const onTimelineReady = useCallback((t: ScoreTimeline) => {
    setTimeline(t);
    timelineLen.current = t.steps.length;
    (window as unknown as Record<string, unknown>).__timeline = t;
  }, []);

  return {
    phase,
    setPhase,
    armStep,
    timeline,
    onTimelineReady,
    cursorStep,
    expected,
    range,
    freshNotes,
    progress,
    outcomes,
    results,
    error,
    setError,
    level,
    gateOpen,
    countdown,
    roughPatch,
    recordNote,
    setRecordNote,
    matcher,
    listen,
    listening,
    begin,
    restart,
    stop,
    finish,
  };
}
