import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Mode } from '../engine/matcher';
import { load } from '../progress/store';
import { micBlocked, micHelp } from '../audio/mic';
import {
  budgetMs,
  nextRung,
  rhythmScore,
  rungLabel,
  rungTempo,
  scoreRun,
  stepCredit,
  TEMPO_RUNGS,
} from '../progress/scoring';
import { forHand, type HandMode } from '../score/model';
import type { PlayablePiece } from '../score/piece';
import { midiToName } from '../audio/lite';
import { SheetMusic, CURSOR_STYLES } from './SheetMusic';
import { setSetting, useSetting } from '../settings';
import { useWakeLock } from './useWakeLock';
import { SessionRecorder } from '../audio/recorder';
import { Button, cx, Disclosure, Meter, Panel, Segmented } from './kit';
import { usePracticeSession } from './usePracticeSession';
import { Keyboard } from './Keyboard';

/** Relative to the auto-fitted baseline, so 1 means "whatever fits this screen". */
const ZOOM_STEPS = [0.7, 0.85, 1, 1.2, 1.45];

/** How long revealed controls stay up before getting out of the way again. */
const CHROME_TIMEOUT_MS = 4000;

interface Props {
  piece: PlayablePiece;
  onExit: () => void;
}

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
  const [mode, setMode] = useState<Mode>('wait');
  // The rung to work at: one above what's certified, so the app proposes a
  // target rather than leaving a beginner to guess a tempo.
  const [rung, setRung] = useState(() => nextRung(load().pieces[piece.id]?.rung ?? -1));
  const tempo = rungTempo(piece.tempo, rung);
  const [drilling, setDrilling] = useState(false);
  // Off by default. Recording uploads a player's audio to whoever is running the
  // dev server, which is fine when that is the developer and not fine the moment
  // anyone else is trying the app — so it has to be chosen deliberately.
  const [recordOn, setRecordOn] = useState(false);
  const [chromeUp, setChromeUp] = useState(false);
  const chromeTimer = useRef<number | null>(null);

  // Preferences live in one typed, versioned store and are read by
  // subscription — no local mirror of persisted state to keep in sync.
  const layout = useSetting('layout');
  const zoomIdx = useSetting('zoomIdx');
  const showNames = useSetting('showNames');
  const cursorStyle = useSetting('cursor');
  const hand = useSetting('hand');
  const showKeyboard = useSetting('keyboard');
  const debugTools = useSetting('debugTools');

  // Everything from the microphone to a graded result. The screen decides what
  // to practise; the session decides what happened.
  const {
    phase,
    armStep,
    setPhase,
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
  } = usePracticeSession({ piece, mode, tempo, rung, hand, drilling, recordOn });

  useWakeLock(phase === 'playing' || phase === 'countdown');

  const zoom = ZOOM_STEPS[zoomIdx];
  const playing = phase === 'playing';
  const rhythm = useMemo(() => rhythmScore(results, tempo), [results, tempo]);

  const revealChrome = useCallback(() => {
    setChromeUp(true);
    if (chromeTimer.current !== null) window.clearTimeout(chromeTimer.current);
    chromeTimer.current = window.setTimeout(() => setChromeUp(false), CHROME_TIMEOUT_MS);
  }, []);

  // The chrome is a distraction the moment playing starts or stops, and both
  // transitions are owned by the session rather than by a click here.
  useEffect(() => {
    if (phase === 'playing' || phase === 'done') setChromeUp(false);
  }, [phase]);

  const setZoom = (next: number) => {
    setSetting('zoomIdx', Math.max(0, Math.min(ZOOM_STEPS.length - 1, next)));
    revealChrome();
  };

  const toggleLayout = () => setSetting('layout', layout === 'scroll' ? 'paginated' : 'scroll');

  const toggleNames = () => {
    setSetting('showNames', !showNames);
    revealChrome();
  };

  // The same number the library card shows, computed the same way.
  //
  // Counting clean outcomes instead reported 100% on a run whose card said 98%,
  // because a note found slowly is still `correct` — the credit it earns tapers
  // with hesitation and the outcome doesn't record that. Two numbers for one
  // run, disagreeing, and the summary was the one that looked wrong.
  //
  // `tempo` here is already rungTempo(piece.tempo, rung), which is what the
  // store banks credit at, so the two agree by construction rather than by
  // coincidence.
  const accuracy = results.length ? Math.round(scoreRun(results, tempo, results.length) * 100) : 0;
  const clean = results.filter((r) => r.outcome === 'correct').length;
  const fumbled = results.filter((r) => r.outcome === 'wrong').length;
  const corrected = results.filter((r) => r.outcome === 'corrected').length;
  const missed = results.filter((r) => r.outcome === 'missed').length;
  // Why a run of clean notes still isn't 100%.
  //
  // Every note here was played right, so the tally had nothing to show and the
  // score looked arbitrary — "30 of 30 clean" next to 96% reads as a bug. The
  // missing part is pace: a note found slowly earns less than one found on
  // sight, and that is worth naming rather than leaving to be inferred.
  const slow = results.filter(
    (r) =>
      r.outcome === 'correct' &&
      stepCredit(r.outcome, r.hesitationMs, budgetMs(r.beats, tempo)) < 1,
  ).length;
  // Checked once: it cannot change while the page is open.
  const micBlock = useMemo(() => micBlocked(), []);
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
          // Parked at the start while setting up, except while listening —
          // hearing the piece is only half of it if you cannot see where the
          // sound is on the page.
          cursorStep={phase === 'setup' && !listening ? 0 : cursorStep}
          // The same notes the keyboard names: the ones being met for the first
          // time. Naming every note would teach reading the letters instead.
          labelPitches={showKeyboard ? freshNotes : []}
          onReady={(t) => {
            onTimelineReady(t);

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

            <div className="pointer-events-none absolute right-[calc(0.75rem+var(--safe-right))] top-[calc(0.625rem+var(--safe-top))] flex items-center gap-2 rounded-full bg-paper-ink/6 px-2.5 py-1">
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
              {(import.meta.env.DEV || debugTools) && recordNote && (
                <span className="font-label text-2xs tracking-wide text-fumbled">{recordNote}</span>
              )}
            </div>

            <div
              className={cx(
                'absolute flex items-center gap-1.5 rounded-lg p-1.5',
                'bottom-[calc(0.5rem+var(--safe-bottom))]',
                'left-[calc(0.5rem+var(--safe-left))] right-[calc(0.5rem+var(--safe-right))]',
                // Seven controls do not fit across a phone. Scrolling keeps
                // every one of them reachable; wrapping would grow the bar
                // upward over the music it is floating on.
                'overflow-x-auto overscroll-x-contain [scrollbar-width:none]',
                'bg-chrome shadow-panel backdrop-blur-sm',
                'transition-[transform,opacity] duration-200 ease-out',
                chromeUp
                  ? 'translate-y-0 opacity-100'
                  : 'pointer-events-none translate-y-[calc(100%+1rem)] opacity-0',
              )}
            >
              <ChromeButton onClick={() => void stop().then(onExit)}>Exit</ChromeButton>
              <ChromeButton onClick={restart}>Restart</ChromeButton>
              <span className="min-w-2 flex-1" />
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
              <div className="pointer-events-none absolute bottom-[calc(0.625rem+var(--safe-bottom))] left-1/2 -translate-x-1/2 font-label text-2xs tracking-wide text-paper-ink-muted">
                tap for controls
              </div>
            )}
          </>
        )}

        {/* Above the music rather than below it: a scrolling staff sits in the
            middle of the stage and leaves the top empty, which is both the free
            space and the place a glance goes first. Hidden while setting up,
            where there is no current note for it to point at. */}
        {showKeyboard && range && phase !== 'setup' && (
          <div className="pointer-events-none absolute inset-x-0 top-[calc(0.5rem+var(--safe-top))] flex justify-center">
            <Keyboard range={range} expected={expected} fresh={freshNotes} />
          </div>
        )}

        {phase === 'countdown' && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center bg-paper/85 font-mono text-8xl font-light text-accent">
            {countdown}
          </div>
        )}
      </div>

      {error && (
        <div className="m-3 rounded-sharp border border-fumbled/40 bg-fumbled/10 p-3">
          <p className="font-title text-sm text-fumbled">{error}</p>
          {/* Retrying has to be a tap of its own. iOS grants the microphone and
              the audio clock against a user gesture, so a retry the app starts
              by itself would fail exactly where the first attempt did. */}
          {phase === 'setup' && (
            <Button className="mt-2" onClick={begin} disabled={!timeline}>
              Try again
            </Button>
          )}
        </div>
      )}

      {/* Said before Start, not after, and across the screen rather than in the
          practice rail — the rail is a narrow column, and a paragraph in it
          pushes Start off the bottom, which is worse than the problem it is
          explaining.

          Nothing otherwise hints that the microphone is unreachable until the
          button is pressed, and what came back was a raw TypeError: the API is
          simply absent, which no amount of allowing the mic will fix. */}
      {micBlock && phase === 'setup' && (
        <div className="m-3 self-start rounded-sharp border border-fumbled/40 bg-fumbled/10 p-3">
          <p className="font-title text-sm leading-normal text-ink">{micHelp(micBlock)}</p>
          <p className="mt-2 font-label text-2xs uppercase tracking-caps text-ink-muted">
            Listen still works without it
          </p>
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
          {/* Title on its own line, controls beneath.
              //
              At the music-desk distance the type scale is 1.6x, so the word
              "Library" alone is 82px of a 208px rail. Sharing a row with the
              title left the title as a single letter — and the handle is the one
              control that has to stay big, because it is how you get out. */}
          <strong className="mb-1 block truncate font-title text-sm text-ink">{piece.title}</strong>
          <div className="mb-0.5 flex items-center justify-between gap-2">
            <button
              onClick={() => setSetting('debugTools', !debugTools)}
              title={debugTools ? 'Hide developer tools' : 'Show developer tools'}
              aria-label="Developer tools"
              className={cx(
                // Deliberately small and unlabelled. Recording is for when
                // something is going wrong on a real phone, and typing a URL
                // parameter on one is a chore — but it should not look like a
                // control anyone is meant to press.
                'cursor-pointer px-2 py-1 text-xs transition-opacity',
                debugTools ? 'opacity-100' : 'opacity-25 hover:opacity-60',
              )}
            >
              🐞
            </button>
            <Button variant="quiet" onClick={onExit} data-testid="back-handle">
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
              Speed
            </span>
            {/* Percentages rather than bare metronome marks. "44" only means
                half speed to someone who already knows the piece is written at
                88, which is exactly the person who doesn't need the control.
                The mark is still there on hover for anyone who reads it.

                Stays horizontal where the other pickers stack: four rungs in a
                column push Start off the bottom of a landscape phone. */}
            <Segmented
              dense
              label="Practice tempo"
              value={rung}
              onChange={setRung}
              options={TEMPO_RUNGS.map((share, i) => ({
                value: i,
                label: `${Math.round(share * 100)}%`,
                title: `♩=${rungTempo(piece.tempo, i)} · ${rungLabel(piece.tempo, i)}`,
              }))}
            />
          </div>

          {/* A mode, chosen before playing — not a display preference. Someone
              who needs to be shown the keys decides that up front. */}
          <Segmented
            label="Piano"
            className="landscape:flex-col"
            value={showKeyboard ? 'on' : 'off'}
            onChange={(v) => setSetting('keyboard', v === 'on')}
            options={[
              { value: 'on', label: 'Show piano' },
              { value: 'off', label: 'Score only' },
            ]}
          />

          <Segmented
            label="Hands"
            className="landscape:flex-col"
            value={hand}
            onChange={(h) => setSetting('hand', h)}
            options={[
              { value: 'right' as HandMode, label: 'Right hand' },
              { value: 'left' as HandMode, label: 'Left hand' },
              { value: 'both' as HandMode, label: 'Both hands' },
            ]}
          />

          {/* Appearance is a set-once preference, so it stays folded away —
              on a landscape phone the rail is only ~390px tall and every
              always-visible control pushes Start off the screen. */}
          <Disclosure label="Display">
            <>
              <div className="cursor-pick">
                {CURSOR_STYLES.map((c) => (
                  <button
                    key={c.id}
                    className={cursorStyle === c.id ? 'on' : ''}
                    title={c.blurb}
                    onClick={() => {
                      setSetting('cursor', c.id);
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
          </Disclosure>

          {/* Session capture is a developer tool, not a practice control, and it
              was taking two slots in a rail that already scrolls. Folded away and
              dev-only — recording uploads a player's audio to whoever is running
              the server, so it stays something chosen deliberately. */}
          {(import.meta.env.DEV || debugTools) && (
            <Disclosure label="Debug">
              <div className="flex gap-2">
                <Button
                  size="sm"
                  className="flex-1"
                  variant={recordOn ? 'danger' : 'default'}
                  onClick={() => setRecordOn((v) => !v)}
                >
                  {recordOn ? '● Recording' : 'Record'}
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
              {/* Which bundle is actually running. The service worker updates on
                  the reload after a deploy, so this is the only reliable way to
                  tell whether a fix is loaded before spending a take on it. */}
              <p className="mt-2 font-label text-2xs text-paper-ink-muted">build {__BUILD_ID__}</p>
            </Disclosure>
          )}

          {/* Outside the disclosure: a recording whose upload is failing has to
              be visible without going looking for it, or a whole take is lost. */}
          {recordNote && <p className="font-title text-xs text-ink-muted">{recordNote}</p>}

          {/* Side by side: they are the two things you do from this screen, and
              stacked they cost a row of the one panel that has to fit above the
              fold on a landscape phone. Start takes the wider share — it is the
              one being reached for.

              Before playing it, hear it. Half of choosing what to learn is
              knowing how it goes, and mid-practice the same button answers
              "is that what this is supposed to sound like?". */}
          <div className="flex gap-2">
            <Button
              className="min-w-0 flex-1 whitespace-nowrap"
              onClick={listen}
              disabled={!timeline}
            >
              {listening ? '■ Stop' : '▶ Listen'}
            </Button>
            <Button
              className="min-w-0 flex-1 whitespace-nowrap"
              variant="primary"
              onClick={begin}
              disabled={!timeline}
            >
              {timeline ? 'Start' : 'Loading…'}
            </Button>
          </div>
        </Panel>
      )}

      {phase === 'arming' && (
        <Panel>
          {/* Which step, not just "starting".
              //
              This said "Starting microphone…" and, on an installed iPhone, said
              it forever — the same words whether it was waiting on a permission
              dialog or on an audio graph that would never come up. Each step
              now names itself, and every one of them is bounded, so the wait
              always ends in something. */}
          <p className="font-title text-sm text-ink-muted">
            {armStep === 'initialising' ? 'Starting audio…' : 'Waiting for microphone…'}
          </p>
          {armStep === 'permission' && (
            <p className="font-label text-2xs tracking-wide text-ink-faint">
              Allow the microphone if you are asked
            </p>
          )}
          {/* A live level bar, not a spinner: it answers the question actually
              being asked, which is whether the mic can hear the room at all. */}
          <Meter value={Math.min(1, level * 4)} />
        </Panel>
      )}

      {phase === 'done' && (
        <Panel>
          {/* Two separate facts, because one alone misleads: stopping after two
              clean notes scores well on what was played and covers 7% of the
              piece, and reporting only the first reads as "mastered". Coverage
              is the line at the bottom. */}
          <div className="score-line">
            <span className="big">{accuracy}%</span>
            <span className="label">
              {clean} of {results.length} notes clean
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
          {(fumbled > 0 || corrected > 0 || missed > 0 || slow > 0) && (
            <div className="flex flex-wrap gap-3 font-label text-xs tracking-wide">
              {fumbled > 0 && <span className="text-fumbled">{fumbled} fumbled</span>}
              {corrected > 0 && <span className="text-worked">{corrected} fixed</span>}
              {missed > 0 && <span className="text-ink-faint">{missed} missed</span>}
              {slow > 0 && <span className="text-ink-muted">{slow} found slowly</span>}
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
