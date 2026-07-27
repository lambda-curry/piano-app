import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Listener } from '../engine/listener';
import { Matcher, type Mode, type StepOutcome, type StepResult } from '../engine/matcher';
import { load, recordSession } from '../progress/store';
import { addToShelf } from '../progress/shelf';
import { nextRung, rhythmScore, rungLabel, rungTempo, TEMPO_RUNGS } from '../progress/scoring';
import { weakestWindow } from '../progress/drill';
import { Button, cx, Meter, Panel, Segmented } from './kit';
import { forHand, type HandMode, type ScoreTimeline } from '../score/model';
import type { PlayablePiece } from '../score/piece';
import { midiToName } from '../audio/lite';
import { SheetMusic, CURSOR_STYLES, type CursorStyle, type SheetLayout } from './SheetMusic';
import { useWakeLock } from './useWakeLock';
import { SessionRecorder } from '../audio/recorder';

const LAYOUT_KEY = 'piano-app.layout';
const ZOOM_KEY = 'piano-app.zoom';
const NAMES_KEY = 'piano-app.noteNames';
const CURSOR_KEY = 'piano-app.cursor';
const HAND_KEY = 'piano-app.hand';
/** Relative to the auto-fitted baseline, so 1 means "whatever fits this screen". */
const ZOOM_STEPS = [0.7, 0.85, 1, 1.2, 1.45];

/** How long revealed controls stay up before getting out of the way again. */
const CHROME_TIMEOUT_MS = 4000;

/**
 * How long to wait on one note before assuming its detection was missed.
 *
 * Long enough that ordinary hesitation — a learner finding the key — doesn't
 * trigger it, short enough that a genuinely dropped note doesn't leave her
 * playing on while the cursor sits still.
 */
const STALL_RECOVERY_MS = 2500;

interface Props {
  piece: PlayablePiece;
  onExit: () => void;
}

type Phase = 'setup' | 'arming' | 'countdown' | 'playing' | 'done';

function ChromeButton({
  on,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return (
    <button
      className={cx(
        'min-h-11 shrink-0 cursor-pointer rounded-sharp px-3 font-label text-xs font-medium',
        'uppercase tracking-label transition-colors disabled:opacity-35',
        on
          ? 'bg-accent text-accent-ink'
          : 'bg-chrome-ink/10 text-chrome-ink hover:bg-chrome-ink/20',
      )}
      {...rest}
    />
  );
}

export function PracticeScreen({ piece, onExit }: Props) {
  const [phase, setPhase] = useState<Phase>('setup');
  const [mode, setMode] = useState<Mode>('wait');
  // The rung to work at: one above what's certified, so the app proposes a
  // target rather than leaving a beginner to guess a tempo.
  const [rung, setRung] = useState(() => nextRung(load().pieces[piece.id]?.rung ?? -1));
  const tempo = rungTempo(piece.tempo, rung);
  const [drilling, setDrilling] = useState(false);
  const [layout, setLayout] = useState<SheetLayout>(
    () => (localStorage.getItem(LAYOUT_KEY) as SheetLayout) ?? 'scroll',
  );
  const [zoomIdx, setZoomIdx] = useState(() => {
    const saved = Number(localStorage.getItem(ZOOM_KEY));
    return Number.isInteger(saved) && saved >= 0 && saved < ZOOM_STEPS.length ? saved : 2;
  });
  // Off by default: the point of the app is reading the staff, and a permanent
  // "play E4" readout teaches her to read the readout instead.
  const [showNames, setShowNames] = useState(() => localStorage.getItem(NAMES_KEY) === '1');
  const [cursorStyle, setCursorStyle] = useState<CursorStyle>(
    () => (localStorage.getItem(CURSOR_KEY) as CursorStyle) ?? 'spotlight',
  );
  // Defaults to right hand: that's how a new piece is normally approached, and
  // requiring both hands from the first note is what silently stalls practice.
  const [hand, setHand] = useState<HandMode>(
    () => (localStorage.getItem(HAND_KEY) as HandMode) ?? 'right',
  );

  const [timeline, setTimeline] = useState<ScoreTimeline | null>(null);
  const [cursorStep, setCursorStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [gateOpen, setGateOpen] = useState(false);
  const [results, setResults] = useState<StepResult[]>([]);
  const [chromeUp, setChromeUp] = useState(false);
  const [countdown, setCountdown] = useState(3);
  // Dev only: capture a real session so the detector can be tuned against
  // actual playing rather than synthesised tones.
  // Off by default. Recording uploads a player's audio to whoever is running the
  // dev server, which is fine when that is the developer and not fine the moment
  // anyone else is trying the app — so it has to be chosen deliberately.
  const [recordOn, setRecordOn] = useState(false);
  const [recordNote, setRecordNote] = useState<string | null>(null);
  const recorder = useRef(new SessionRecorder());
  const recordTicker = useRef<number | null>(null);
  const gateWasOpen = useRef(false);
  const [showDisplay, setShowDisplay] = useState(false);
  /** Per-step outcome, so the score can show what happened where. */
  const [outcomes, setOutcomes] = useState<Map<number, StepOutcome>>(new Map());

  const listener = useRef<Listener | null>(null);
  const matcher = useRef<Matcher | null>(null);
  const tickTimer = useRef<number | null>(null);
  const chromeTimer = useRef<number | null>(null);
  const timelineLen = useRef(0);

  useWakeLock(phase === 'playing' || phase === 'countdown');

  const zoom = ZOOM_STEPS[zoomIdx];
  const playing = phase === 'playing';
  const rhythm = useMemo(() => rhythmScore(results, tempo), [results, tempo]);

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

  const revealChrome = useCallback(() => {
    setChromeUp(true);
    if (chromeTimer.current !== null) window.clearTimeout(chromeTimer.current);
    chromeTimer.current = window.setTimeout(() => setChromeUp(false), CHROME_TIMEOUT_MS);
  }, []);

  const finish = useCallback(
    (final: StepResult[]) => {
      setPhase('done');
      setChromeUp(false);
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

  /** Pulse the cursor itself rather than the whole screen: feedback belongs
   *  where her eyes already are, and a full-screen flash is disorienting. */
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
      // narrows — same trick hands-separate practice uses.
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
        await l.start();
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
      setChromeUp(false);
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
      setError(
        err instanceof DOMException && err.name === 'NotAllowedError'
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
    setChromeUp(false);
  }, []);

  const setZoom = (next: number) => {
    const clamped = Math.max(0, Math.min(ZOOM_STEPS.length - 1, next));
    setZoomIdx(clamped);
    localStorage.setItem(ZOOM_KEY, String(clamped));
    revealChrome();
  };

  const toggleLayout = () => {
    const next: SheetLayout = layout === 'scroll' ? 'paginated' : 'scroll';
    setLayout(next);
    localStorage.setItem(LAYOUT_KEY, next);
  };

  const toggleNames = () => {
    const next = !showNames;
    setShowNames(next);
    localStorage.setItem(NAMES_KEY, next ? '1' : '0');
    revealChrome();
  };

  const accuracy = results.length
    ? Math.round((results.filter((r) => r.outcome === 'correct').length / results.length) * 100)
    : 0;
  const fumbled = results.filter((r) => r.outcome === 'wrong').length;
  const corrected = results.filter((r) => r.outcome === 'corrected').length;
  const missed = results.filter((r) => r.outcome === 'missed').length;
  const totalNotes = timeline
    ? forHand(timeline, hand).steps.filter((s) => s.pitches.length).length
    : 0;
  const reachedEnd = totalNotes > 0 && results.length >= totalNotes;

  return (
    // Propped on a music desk at ~70cm rather than held at ~35cm, so everything
    // here needs roughly twice the size to subtend the same angle at the eye.
    <div
      data-distance="propped"
      className={cx('flex h-full flex-col landscape:flex-row', playing && 'is-playing')}
    >
      {/* Full-bleed music. During play the chrome floats above it, so revealing
          controls never reflows the score. */}
      {/* The music is the interface. Everything else floats over it so that
          revealing a control never reflows the score — a mid-practice relayout
          loses her place on the page. */}
      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-paper"
        onPointerDown={playing ? revealChrome : undefined}
      >
        <SheetMusic
          piece={piece}
          layout={layout}
          zoom={zoom}
          cursorStyle={cursorStyle}
          outcomes={outcomes}
          cursorStep={phase === 'setup' ? 0 : cursorStep}
          onReady={(t) => {
            setTimeline(t);
            timelineLen.current = t.steps.length;

            // A renderer that silently discards malformed markup would leave the
            // score short with nothing to show for it, so check the file's own
            // count against what actually arrived.
            const rendered = t.steps.length ? Math.max(...t.steps.map((s) => s.measure)) : 0;
            if (piece.declaredMeasures && rendered && rendered < piece.declaredMeasures) {
              setError(
                `Only ${rendered} of this score's ${piece.declaredMeasures} bars could be read — ` +
                  'the rest of the file may be malformed.',
              );
            }
            (window as unknown as Record<string, unknown>).__timeline = t;
          }}
          onError={setError}
        />

        {playing && (
          <>
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-paper-ink/10">
              <div
                className="h-full bg-accent transition-[width] duration-200 ease-out"
                style={{ width: `${progress * 100}%` }}
              />
            </div>

            <div className="pointer-events-none absolute right-3 top-2.5 flex items-center gap-2 rounded-full bg-paper-ink/6 px-2.5 py-1">
              {/* Whether the app can hear the room at all, parked where it can be
                  caught peripherally rather than looked at. */}
              <span
                className={cx(
                  'size-2 rounded-full transition-colors',
                  gateOpen ? 'bg-positive' : 'bg-paper-line',
                )}
              />
              {showNames && expected.length > 0 && (
                <span className="font-mono text-sm font-medium tabular-nums text-paper-ink">
                  {expected.map(midiToName).join(' ')}
                </span>
              )}
              {/* Visible while playing, not just before and after: a recording
                  that silently isn't reaching the server costs a whole take. */}
              {import.meta.env.DEV && recordNote && (
                <span className="font-label text-2xs tracking-wide text-fumbled">{recordNote}</span>
              )}
            </div>

            <div
              className={cx(
                'absolute inset-x-2 bottom-2 flex items-center gap-1.5 rounded-lg p-1.5',
                'bg-chrome shadow-panel backdrop-blur-sm',
                'transition-[transform,opacity] duration-200 ease-out',
                chromeUp
                  ? 'translate-y-0 opacity-100'
                  : 'pointer-events-none translate-y-[calc(100%+1rem)] opacity-0',
              )}
            >
              <ChromeButton onClick={() => void stop().then(onExit)}>Exit</ChromeButton>
              <ChromeButton onClick={restart}>Restart</ChromeButton>
              <span className="flex-1" />
              <ChromeButton onClick={() => setZoom(zoomIdx - 1)} disabled={zoomIdx === 0}>
                A−
              </ChromeButton>
              <ChromeButton
                onClick={() => setZoom(zoomIdx + 1)}
                disabled={zoomIdx === ZOOM_STEPS.length - 1}
              >
                A+
              </ChromeButton>
              <ChromeButton on={showNames} onClick={toggleNames}>
                Names
              </ChromeButton>
              <ChromeButton onClick={() => finish(matcher.current?.allResults ?? [])}>
                Finish
              </ChromeButton>
            </div>

            {!chromeUp && (
              <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 font-label text-2xs tracking-wide text-paper-ink-muted">
                tap for controls
              </div>
            )}
          </>
        )}

        {phase === 'countdown' && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center bg-paper/85 font-mono text-8xl font-light text-accent">
            {countdown}
          </div>
        )}
      </div>

      {error && (
        <div className="m-3 rounded-sharp border border-fumbled/40 bg-fumbled/10 p-3 font-title text-sm text-fumbled">
          {error}
        </div>
      )}

      {phase === 'setup' && (
        <Panel>
          {/* Repeated here, not just at import: this is the moment the caveat
              actually bites, and an unexplained stall is the failure this app
              works hardest to avoid. */}
          {piece.warnings.length > 0 && (
            <p className="font-title text-xs leading-normal text-worked">
              {piece.warnings.map((w) => `${w.feature}: ${w.effect}`).join(' · ')}
            </p>
          )}
          <div className="mb-0.5 flex items-center justify-between gap-2">
            <strong className="truncate font-title text-sm text-ink">{piece.title}</strong>
            <Button size="sm" variant="quiet" onClick={onExit}>
              Library
            </Button>
          </div>

          <Segmented
            label="Mode"
            className="landscape:flex-col"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'wait' as Mode, label: 'Wait for me' },
              { value: 'tempo' as Mode, label: 'Keep tempo' },
            ]}
          />

          {/* Only offered when part of the piece is genuinely worse than the
              rest — otherwise the honest advice is to play the whole thing. */}
          {roughPatch && (
            <Segmented
              label="What to practise"
              className="landscape:flex-col"
              value={drilling ? 'patch' : 'whole'}
              onChange={(v) => setDrilling(v === 'patch')}
              options={[
                { value: 'whole', label: 'Whole piece' },
                { value: 'patch', label: 'Rough patch' },
              ]}
            />
          )}

          <div className="flex flex-col gap-1">
            <span className="font-label text-2xs uppercase tracking-caps text-ink-muted">
              Practising at (♩)
            </span>
            {/* Stays horizontal where the other pickers stack: four rungs in a
                column push Start off the bottom of a landscape phone, and bare
                numbers fit where "up to speed" and a ♩ on each would not. */}
            <Segmented
              label="Practice tempo"
              value={rung}
              onChange={setRung}
              options={TEMPO_RUNGS.map((_, i) => ({
                value: i,
                label: String(rungTempo(piece.tempo, i)),
                title: rungLabel(piece.tempo, i),
              }))}
            />
          </div>

          <Segmented
            label="Hands"
            className="landscape:flex-col"
            value={hand}
            onChange={(h) => {
              setHand(h);
              localStorage.setItem(HAND_KEY, h);
            }}
            options={[
              { value: 'right' as HandMode, label: 'Right hand' },
              { value: 'left' as HandMode, label: 'Left hand' },
              { value: 'both' as HandMode, label: 'Both hands' },
            ]}
          />

          {/* Appearance is a set-once preference, so it stays folded away —
              on a landscape phone the rail is only ~390px tall and every
              always-visible control pushes Start off the screen. */}
          <button
            className="cursor-pointer text-left font-label text-2xs uppercase tracking-caps text-ink-muted hover:text-ink"
            onClick={() => setShowDisplay((v) => !v)}
          >
            Display {showDisplay ? '▾' : '▸'}
          </button>

          {showDisplay && (
            <>
              <div className="cursor-pick">
                {CURSOR_STYLES.map((c) => (
                  <button
                    key={c.id}
                    className={cursorStyle === c.id ? 'on' : ''}
                    title={c.blurb}
                    onClick={() => {
                      setCursorStyle(c.id);
                      localStorage.setItem(CURSOR_KEY, c.id);
                    }}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div className="flex gap-2">
                <Button size="sm" className="flex-1" onClick={toggleLayout}>
                  {layout === 'scroll' ? 'One long line' : 'Wrapped lines'}
                </Button>
                <div className="flex shrink-0 gap-1">
                  <Button size="sm" onClick={() => setZoom(zoomIdx - 1)} disabled={zoomIdx === 0}>
                    A−
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => setZoom(zoomIdx + 1)}
                    disabled={zoomIdx === ZOOM_STEPS.length - 1}
                  >
                    A+
                  </Button>
                </div>
              </div>
            </>
          )}

          {import.meta.env.DEV && (
            <div className="flex gap-2">
              <Button
                size="sm"
                className="flex-1"
                variant={recordOn ? 'danger' : 'default'}
                onClick={() => setRecordOn((v) => !v)}
              >
                {recordOn ? '● Recording' : 'Record (dev)'}
              </Button>
              <Button
                size="sm"
                className="flex-1"
                onClick={() => {
                  setRecordNote('Testing…');
                  void SessionRecorder.testConnection().then(setRecordNote);
                }}
              >
                Test link
              </Button>
            </div>
          )}
          {recordNote && <p className="font-title text-xs text-ink-muted">{recordNote}</p>}

          <Button variant="primary" onClick={begin} disabled={!timeline}>
            {timeline ? 'Start' : 'Loading…'}
          </Button>
        </Panel>
      )}

      {phase === 'arming' && (
        <Panel>
          <p className="font-title text-sm text-ink-muted">Starting microphone…</p>
          {/* A live level bar, not a spinner: it answers the question actually
              being asked, which is whether the mic can hear the room at all. */}
          <Meter value={Math.min(1, level * 4)} />
        </Panel>
      )}

      {phase === 'done' && (
        <Panel>
          {/* Two separate facts, because one alone misleads: stopping after two
              clean notes is 100% accurate and 7% of the piece, and reporting
              only the first reads as "mastered". */}
          <div className="score-line">
            <span className="big">{accuracy}%</span>
            <span className="label">
              clean · {results.filter((r) => r.outcome === 'correct').length} of {results.length}{' '}
              played
            </span>
          </div>
          {/* Fumbles are their own number rather than folded into the score: a
              mistake she went back and fixed is a different thing from one left
              standing, and both are worth seeing. */}
          {/* Rhythm is its own dimension, not part of the score. Right notes in
              the wrong place is a different failure from wrong notes, and one
              number averaging both reports neither. Only tempo mode can measure
              it — wait mode has no beat to be early or late against. */}
          {rhythm !== null && (
            <div className="tally">
              <span className="tally-rhythm">{Math.round(rhythm * 100)}% in time</span>
            </div>
          )}
          {(fumbled > 0 || corrected > 0) && (
            <div className="flex flex-wrap gap-3 font-label text-xs tracking-wide">
              {fumbled > 0 && <span className="text-fumbled">{fumbled} fumbled</span>}
              {corrected > 0 && <span className="text-worked">{corrected} fixed</span>}
              {missed > 0 && <span className="text-ink-faint">{missed} missed</span>}
            </div>
          )}
          <div
            className={cx(
              'font-title text-sm leading-normal',
              reachedEnd ? 'text-positive' : 'text-ink-muted',
            )}
          >
            {reachedEnd
              ? `Played the whole piece — all ${totalNotes} notes`
              : `Stopped at note ${results.length} of ${totalNotes}`}
          </div>
          {/* Shown here as well as in setup: Finish switches panels, so a
              recording's outcome was previously reported to a screen that had
              already been replaced. */}
          {recordNote && (
            <p
              className={cx(
                'font-title text-xs',
                recordNote.startsWith('Saved') ? 'text-positive' : 'text-ink-muted',
              )}
            >
              {recordNote}
            </p>
          )}
          <div className="flex gap-2">
            <Button className="flex-1" variant="primary" onClick={() => setPhase('setup')}>
              Again
            </Button>
            <Button className="flex-1" onClick={onExit}>
              Library
            </Button>
          </div>
        </Panel>
      )}
    </div>
  );
}
