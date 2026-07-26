import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Listener } from '../engine/listener';
import { Matcher, type Mode, type StepResult } from '../engine/matcher';
import { recordSession } from '../progress/store';
import type { ScoreTimeline } from '../score/model';
import type { PieceSource } from '../score/musicxml';
import { midiToName } from '../audio/lite';
import { SheetMusic } from './SheetMusic';

interface Props {
  piece: PieceSource;
  onExit: () => void;
}

type Phase = 'idle' | 'arming' | 'calibrating' | 'playing' | 'done';

export function PracticeScreen({ piece, onExit }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [mode, setMode] = useState<Mode>('wait');
  const [timeline, setTimeline] = useState<ScoreTimeline | null>(null);
  const [cursorStep, setCursorStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [gateOpen, setGateOpen] = useState(false);
  const [lastPlayed, setLastPlayed] = useState<number[]>([]);
  const [results, setResults] = useState<StepResult[]>([]);
  const [flash, setFlash] = useState<'correct' | 'wrong' | null>(null);

  const listener = useRef<Listener | null>(null);
  const matcher = useRef<Matcher | null>(null);
  const tickTimer = useRef<number | null>(null);
  const timelineLen = useRef(0);

  // Recomputed on every cursor move and phase change; matcher.current is a ref,
  // so those are the only things that can change what's expected.
  const expected = useMemo(() => matcher.current?.current?.pitches ?? [], [cursorStep, phase]);

  /**
   * The matcher skips rest-only steps, so its internal index is not the number
   * of cursor.next() calls OSMD needs. StepView.index carries the original
   * timeline position — always drive the visual cursor from that.
   */
  const syncCursor = useCallback((m: Matcher, timelineLength: number) => {
    setCursorStep(m.current?.index ?? timelineLength);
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
      if (final.length) recordSession(piece.id, final);
      void stop();
    },
    [piece.id, stop],
  );

  const handleNotes = useCallback(
    (notes: { pitch: number; at: number; confidence: number }[]) => {
      const m = matcher.current;
      if (!m) return;

      setLastPlayed(notes.map((n) => n.pitch));
      const done = m.observe(notes, performance.now());

      if (done.length) {
        syncCursor(m, timelineLen.current);
        const worst = done.some((d) => d.outcome !== 'correct');
        setFlash(worst ? 'wrong' : 'correct');
        window.setTimeout(() => setFlash(null), 260);
      }

      if (m.finished) finish(m.allResults);
    },
    [finish],
  );

  const makeMatcher = useCallback(
    (t: ScoreTimeline) => {
      const m = new Matcher(
        t.steps.map((s) => ({ index: s.index, pitches: s.pitches, beat: s.beat, duration: s.duration })),
        { mode, tempo: piece.tempo },
      );
      m.start(performance.now());
      return m;
    },
    [mode, piece.tempo],
  );

  const begin = useCallback(async () => {
    if (!timeline) return;
    setError(null);
    setPhase('arming');

    // ?silent=1 runs the whole practice loop without the microphone, so the app
    // can be clicked through (and verified) away from a piano.
    const silent = new URLSearchParams(location.search).has('silent');

    try {
      if (silent) {
        const m = makeMatcher(timeline);
        matcher.current = m;
        setCursorStep(0);
        setResults([]);
        setPhase('playing');
        (window as unknown as Record<string, unknown>).__practice = {
          play: (pitches: number[]) =>
            handleNotes(pitches.map((p) => ({ pitch: p, at: performance.now(), confidence: 0.9 }))),
          matcher: m,
        };
        return;
      }

      const l = new Listener({
        onNotes: handleNotes,
        onLevel: (rms, open) => {
          setLevel(rms);
          setGateOpen(open);
        },
        onError: (err) => setError(String(err)),
      });

      await l.start();
      listener.current = l;

      // Learn the room before listening for notes — this is what kept the robot
      // vacuum out of the results.
      setPhase('calibrating');
      l.calibrate(3);
      await new Promise((r) => window.setTimeout(r, 3200));

      const m = makeMatcher(timeline);
      matcher.current = m;
      l.setTargets(m.activePitches);

      setCursorStep(0);
      setResults([]);
      setPhase('playing');

      tickTimer.current = window.setInterval(() => {
        const cur = matcher.current;
        if (!cur) return;
        // Keep the detection filter tracking the cursor, and let tempo mode
        // retire notes whose moment has passed.
        listener.current?.setTargets(cur.activePitches);
        const missed = cur.tick(performance.now());
        if (missed.length) {
          syncCursor(cur, timelineLen.current);
          setFlash('wrong');
          window.setTimeout(() => setFlash(null), 260);
        }
        if (cur.finished) finish(cur.allResults);
      }, 120);
    } catch (err) {
      setPhase('idle');
      setError(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow the mic and try again.'
          : String(err),
      );
    }
  }, [timeline, mode, piece.tempo, handleNotes, finish, makeMatcher]);

  const restart = useCallback(() => {
    const m = matcher.current;
    if (!m) return;
    m.seek(0, performance.now());
    setCursorStep(0);
    setResults([]);
  }, []);

  const accuracy = results.length
    ? Math.round((results.filter((r) => r.outcome === 'correct').length / results.length) * 100)
    : 0;

  return (
    <div className={`practice ${flash ? `flash-${flash}` : ''}`}>
      <header className="bar">
        <button className="ghost" onClick={onExit}>
          ‹ Library
        </button>
        <div className="bar-title">
          <strong>{piece.title}</strong>
          <span>{piece.composer}</span>
        </div>
        <div className="bar-right">
          {phase === 'playing' && timeline && (
            <span className="counter">
              {Math.min(cursorStep + 1, timeline.steps.length)}/{timeline.steps.length}
            </span>
          )}
        </div>
      </header>

      <SheetMusic
        piece={piece}
        cursorStep={phase === 'idle' ? 0 : cursorStep}
        onReady={(t) => {
          setTimeline(t);
          timelineLen.current = t.steps.length;
          // Surfaced for verification: confirms the halfTone->MIDI mapping and
          // that the timeline lines up with the printed score.
          (window as unknown as Record<string, unknown>).__timeline = t;
          console.log(
            `[score] ${piece.id}: ${t.steps.length} steps, ${t.totalBeats} beats, pitches ${[...t.expectedPitches].sort((a, b) => a - b).join(',')}`,
          );
        }}
        onError={setError}
      />

      {error && <div className="alert">{error}</div>}

      {phase === 'idle' && (
        <div className="panel-bottom">
          <div className="mode-row">
            <button className={mode === 'wait' ? 'chip on' : 'chip'} onClick={() => setMode('wait')}>
              Wait for me
            </button>
            <button className={mode === 'tempo' ? 'chip on' : 'chip'} onClick={() => setMode('tempo')}>
              Keep tempo ({piece.tempo})
            </button>
          </div>
          <p className="hint">
            {mode === 'wait'
              ? 'The music waits until you play each note. No time pressure.'
              : 'The cursor moves at a steady tempo. Keep up as best you can.'}
          </p>
          <button className="primary" onClick={begin} disabled={!timeline}>
            {timeline ? 'Start listening' : 'Loading…'}
          </button>
        </div>
      )}

      {(phase === 'arming' || phase === 'calibrating') && (
        <div className="panel-bottom">
          <p className="hint">
            {phase === 'arming' ? 'Starting microphone…' : 'Listening to the room — stay quiet for a moment.'}
          </p>
          <div className="meter">
            <div style={{ width: `${Math.min(100, level * 400)}%` }} />
          </div>
        </div>
      )}

      {phase === 'playing' && (
        <div className="panel-bottom">
          <div className="expect-row">
            <span className="label">Play</span>
            <span className="expect">{expected.length ? expected.map(midiToName).join(' ') : '—'}</span>
            <span className={gateOpen ? 'dot on' : 'dot'} title={gateOpen ? 'hearing you' : 'quiet'} />
          </div>
          <div className="heard">
            heard: {lastPlayed.length ? lastPlayed.map(midiToName).join(' ') : '—'}
          </div>
          <div className="row-2">
            <button className="ghost" onClick={restart}>
              Restart
            </button>
            <button className="ghost" onClick={() => finish(matcher.current?.allResults ?? [])}>
              Finish
            </button>
          </div>
        </div>
      )}

      {phase === 'done' && (
        <div className="panel-bottom">
          <div className="score-line">
            <span className="big">{accuracy}%</span>
            <span className="label">
              {results.filter((r) => r.outcome === 'correct').length} of {results.length} notes
            </span>
          </div>
          <div className="row-2">
            <button className="primary" onClick={() => setPhase('idle')}>
              Practise again
            </button>
            <button className="ghost" onClick={onExit}>
              Library
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
