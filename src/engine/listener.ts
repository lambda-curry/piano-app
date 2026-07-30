// Turns microphone audio into a clean stream of played notes.
//
// Everything here exists because the score already says what comes next, so the
// question is never "what note is this?" but "did the expected note just start?"
// That is answered with a few hundred FFT bin lookups instead of a neural net.
//
// Three problems it has to survive:
//
// 1. Repeats. A struck note rings for seconds and is re-analysed many times a
//    second, so it must be reported exactly once — hence the per-pitch onset
//    detection, a short dedupe, and a refractory period after each accepted note.
//
// 2. Noise. The gate skips analysis entirely below the calibrated room floor,
//    and requiring a *rise* in a specific pitch's energy ignores steady sources
//    like a fan or a vacuum, which never rise.
//
// 3. Continuous playing. Global thresholds fail here: a running median is pushed
//    up by the player's own attacks until nothing clears it. Detection is
//    therefore per-pitch, measured against that pitch's own recent floor.

import { AUDIO_N_SAMPLES, AUDIO_SAMPLE_RATE } from '../audio/constants';
import { LiteDetector } from '../audio/lite';
import { Mic, type MicStep } from '../audio/mic';
import type { PlayedNote } from './matcher';

/** Poll cadence. Fast enough that the limiting factor is the audio, not us. */
const FAST_INTERVAL_MS = 16;

/**
 * Analysis window: 4096 samples ≈ 186ms at 22050 Hz.
 *
 * Set by frequency resolution, not by latency. Bin spacing is SR/N, so 2048
 * gives 10.8 Hz bins — and a semitone around C4 spans only ~15 Hz, so adjacent
 * notes land less than two bins apart and bleed into each other. E4 and F4 were
 * indistinguishable, which broke stepwise melodies. 4096 halves that to 5.4 Hz.
 *
 * The longer window costs little latency because detection triggers on a pitch's
 * energy *rising* above its own floor, which happens as soon as the attack
 * enters the window rather than once it fills.
 */
const FAST_WINDOW = 4096;

const WINDOW_MS = (FAST_WINDOW / AUDIO_SAMPLE_RATE) * 1000;

/**
 * Two strikes of the same pitch closer than this are the same strike.
 *
 * Deliberately longer than the analysis window. A pitch's salience keeps
 * climbing for a full window after the strike, while the window fills — so
 * within that period the *same* note still looks like it is rising, and a
 * repeated note in the score would be satisfied by the first strike's ramp. Only
 * once the window has filled does a further rise mean a genuinely new strike.
 */
const DEDUPE_MS = Math.round(WINDOW_MS) + 60;

/**
 * Quiet period after any accepted note.
 *
 * A struck note rings for seconds, so without this the decaying tail of one
 * strike can satisfy the *next* expected note the moment the cursor moves — the
 * score running ahead on its own. 80ms still allows sixteenths well past any
 * tempo a learner will play.
 */
const REFRACTORY_MS = 80;

/**
 * How long an unmatched onset waits before being called a wrong note.
 *
 * The whole-signal onset can cross its threshold a frame or two before the
 * expected pitch's own energy does, so judging immediately would mark correct
 * notes wrong just as they were about to be recognised.
 */
const WRONG_GRACE_MS = 160;

export interface ListenerCallbacks {
  onNotes: (notes: PlayedNote[]) => void;
  /** A specific pitch was struck that the score did not expect. */
  onWrongNote?: (pitch: number) => void;
  onLevel?: (rms: number, gateOpen: boolean) => void;
  onError?: (err: unknown) => void;
}

/** Analyse only once this many new samples have landed (~23ms of audio). */
const MIN_NEW_SAMPLES = 512;

/** Level-meter update rate. Purely cosmetic, so it stays off the hot path. */
const LEVEL_REPORT_MS = 150;

/**
 * RMS above which the "hearing you" dot lights. Indicator only — a measured
 * session had struck notes peaking at 0.006-0.013 against a room floor near
 * 0.001, so this sits well below the quietest note rather than near it.
 */
const HEARING_LEVEL = 0.002;

export class Listener {
  // The ring buffer stays model-sized so the diagnostics page can still hand a
  // full window to Basic Pitch; live practice only ever reads the tail.
  private mic: Mic;
  private lite = new LiteDetector(FAST_WINDOW);

  private timer: number | null = null;
  private running = false;
  private recent = new Map<number, number>();
  private lastAnalysed = 0;
  private lastWrongAt = 0;
  private lastAcceptedAt = 0;
  private pendingWrongAt = 0;
  private lastLevelReport = 0;
  private lastGateOpen = false;

  /** Pitches currently worth accepting; empty means accept anything. */
  private targets = new Set<number>();

  /**
   * The mic and the clock are injected so the whole detection path can be driven
   * offline over a recorded session. Both default to the live ones.
   */
  constructor(
    private readonly cb: ListenerCallbacks,
    deps: { mic?: Mic; now?: () => number } = {},
  ) {
    this.mic = deps.mic ?? new Mic(AUDIO_N_SAMPLES);
    this.now = deps.now ?? (() => performance.now());
  }

  private readonly now: () => number;

  /** Per-pitch evidence from the last analysed frame, for offline tuning. */
  get stats() {
    return this.lite.lastStats;
  }

  get sampleRate(): number {
    return this.mic.sampleRate;
  }

  setTargets(pitches: Iterable<number>): void {
    this.targets = new Set(pitches);
  }

  /** Dev-mode session recording: receives the same audio the detector sees. */
  set onCapture(fn: ((samples: Float32Array) => void) | null) {
    this.mic.onCapture = fn;
  }

  async start(onStep?: (step: MicStep) => void): Promise<void> {
    // No model to load — practice can begin as soon as the mic is live, which
    // also removes a ~1s stall before the first note. `onStep` reports which
    // part of that is outstanding, so a stall says which one.
    await this.mic.start(onStep);
    this.running = true;
    this.recent.clear();
    this.lastAnalysed = this.mic.samplesWritten;
    this.loop();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    await this.mic.stop();
  }

  /**
   * The whole live detection path: "did an expected note just start?"
   *
   * Deliberately no neural net here. Running Basic Pitch on a cadence was the
   * dominant cost — tfjs WASM executes synchronously on the main thread, so each
   * ~200-400ms inference starved requestAnimationFrame and delayed this loop.
   * That showed up as a stuttering scroll and laggy detection even on fast
   * hardware, because it was contention, not compute capacity.
   *
   * Identifying an unexpected pitch is the only thing that needed the model, and
   * the app doesn't actually need the pitch: an onset that matches nothing
   * expected is a wrong note, which is all the feedback conveys.
   */
  private loop = (): void => {
    if (!this.running) return;
    this.pump();
    this.timer = window.setTimeout(this.loop, FAST_INTERVAL_MS);
  };

  /**
   * One iteration of the detection loop.
   *
   * Public, and driven by an injected clock, so an offline replay runs *this*
   * code rather than a copy of it. scripts/replay.ts used to reimplement the
   * accept/dedupe/refractory logic and claim to mirror it; it had drifted, never
   * ran the matcher at all, and so reported "nothing wrong" on a recording where
   * the live app walked through half a piece on room noise.
   */
  pump(): void {
    const level = this.mic.rms();
    // Kept only to drive the "hearing you" indicator, so the player can tell the
    // mic is picking something up. It no longer gates anything.
    const open = level > HEARING_LEVEL;

    // Reported at a fraction of the loop rate. This drives a React state update,
    // and at the loop's own 16ms cadence that re-renders the practice screen ~60
    // times a second — the reconciliation then delays the very timer doing the
    // detection, which shows up as the cursor lagging the playing. A level meter
    // needs nothing like that resolution.
    const nowMs = this.now();
    if (nowMs - this.lastLevelReport > LEVEL_REPORT_MS || open !== this.lastGateOpen) {
      this.lastLevelReport = nowMs;
      this.lastGateOpen = open;
      this.cb.onLevel?.(level, open);
    }

    const fresh = this.mic.samplesWritten - this.lastAnalysed;

    // No gate on the detection path.
    //
    // It existed to avoid spending ~200ms of neural-net inference on silence.
    // That cost is gone — this path is ~2ms — and a recorded session showed the
    // gate doing real damage: struck notes peaked at 0.006-0.013 RMS against a
    // ~0.006 threshold, so it opened only at the very tip of each attack and
    // shut again within a few hundred milliseconds, swallowing notes played in
    // between. Steady noise is already rejected by construction, because
    // detection requires a *rise* in a specific pitch and a fan or a vacuum
    // never rises.
    // Only the analysis window need be filled — 186ms, not the ring's 2 seconds.
    if (this.mic.hasSamples(FAST_WINDOW) && this.targets.size && fresh >= MIN_NEW_SAMPLES) {
      this.lastAnalysed = this.mic.samplesWritten;
      const now = this.now();
      const { onset, present } = this.lite.verify(this.mic.read(FAST_WINDOW), [...this.targets]);

      // Analysis runs every frame even while suppressed, because each pitch's
      // floor is built from its recent history — skipping frames leaves stale
      // pre-attack values in that history, and a note already ringing then looks
      // like a fresh strike. Suppression applies to accepting the result only.
      const settled = now - this.lastAcceptedAt > REFRACTORY_MS;

      const notes = settled
        ? this.dedupe(
            present.map((pitch) => ({ pitch, at: now, confidence: 0.8 })),
            now,
          )
        : [];

      if (notes.length) {
        this.lastAcceptedAt = now;
        // Raise each accepted pitch's floor so its own sustain can't be read as
        // a second strike.
        for (const n of notes) this.lite.markAccepted(n.pitch);
        this.cb.onNotes(notes);
        // A pitch matched, so any onset still awaiting judgement was this note.
        this.pendingWrongAt = 0;
      } else if (onset && now - this.lastWrongAt > DEDUPE_MS) {
        // Don't call it wrong yet. The global onset can cross its threshold a
        // frame before the pitch's own energy does, so firing immediately would
        // flash "wrong" on notes that are about to be recognised as correct.
        this.pendingWrongAt = now;
      }

      // An onset that no expected pitch claimed within the grace window really
      // was something else.
      if (this.pendingWrongAt && now - this.pendingWrongAt > WRONG_GRACE_MS) {
        this.pendingWrongAt = 0;
        this.lastWrongAt = now;
        // Only report a wrong note we can name. Against a take played correctly
        // end to end, the bare onset fired 43 times and this fired zero — and
        // since a wrong note now advances the cursor, a false one would throw
        // away the player's place.
        const struck = this.lite.identifyStruck([...this.targets]);
        if (struck !== null) this.cb.onWrongNote?.(struck);
      }
    }
  }

  /** One strike per pitch per DEDUPE_MS. */
  private dedupe(candidates: PlayedNote[], now: number): PlayedNote[] {
    const out: PlayedNote[] = [];

    for (const c of candidates) {
      const last = this.recent.get(c.pitch);
      if (last !== undefined && Math.abs(c.at - last) < DEDUPE_MS) continue;
      this.recent.set(c.pitch, c.at);
      out.push(c);
    }

    // Drop stale dedupe entries so the map can't grow without bound.
    const cutoff = now - 5000;
    for (const [pitch, t] of this.recent) if (t < cutoff) this.recent.delete(pitch);

    return out.sort((a, b) => a.at - b.at);
  }
}
