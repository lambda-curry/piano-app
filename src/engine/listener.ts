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

import { AUDIO_N_SAMPLES } from '../audio/constants';
import { NoiseGate } from '../audio/gate';
import { LiteDetector } from '../audio/lite';
import { Mic } from '../audio/mic';
import type { PlayedNote } from './matcher';

/**
 * Two strikes of the same pitch closer than this are the same strike.
 *
 * Kept short because the Schmitt trigger now handles multi-firing within one
 * attack, which is what this used to guard. Repeated notes are common — Ode to
 * Joy opens with two E4s — and at 220ms this was close to swallowing the second
 * one at any brisk tempo.
 */
const DEDUPE_MS = 140;

/**
 * Quiet period after any accepted note.
 *
 * A struck note rings for seconds, so without this the decaying tail of one
 * strike can satisfy the *next* expected note the moment the cursor moves — the
 * score running ahead on its own. 80ms still allows sixteenths well past any
 * tempo a learner will play.
 */
const REFRACTORY_MS = 80;

export interface ListenerCallbacks {
  onNotes: (notes: PlayedNote[]) => void;
  /** A note was struck, but none of the expected ones. */
  onWrongNote?: () => void;
  onLevel?: (rms: number, gateOpen: boolean) => void;
  onError?: (err: unknown) => void;
}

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
 * The longer window costs little latency here because detection triggers on a
 * pitch's energy *rising* above its own floor, which happens as soon as the
 * attack enters the window rather than once it fills.
 */
const FAST_WINDOW = 4096;

/** Analyse only once this many new samples have landed (~23ms of audio). */
const MIN_NEW_SAMPLES = 512;

export class Listener {
  // The ring buffer stays model-sized so the diagnostics page can still hand a
  // full window to Basic Pitch; live practice only ever reads the tail.
  private mic = new Mic(AUDIO_N_SAMPLES);
  private gate = new NoiseGate();
  private lite = new LiteDetector(FAST_WINDOW);

  private timer: number | null = null;
  private running = false;
  private recent = new Map<number, number>();
  private lastAnalysed = 0;
  private lastWrongAt = 0;
  private lastAcceptedAt = 0;

  /** Pitches currently worth accepting; empty means accept anything. */
  private targets = new Set<number>();

  constructor(private readonly cb: ListenerCallbacks) {}

  get sampleRate(): number {
    return this.mic.sampleRate;
  }

  get gateState() {
    return this.gate.state;
  }

  setTargets(pitches: Iterable<number>): void {
    this.targets = new Set(pitches);
  }

  calibrate(seconds = 3): void {
    this.gate.beginCalibration(seconds);
  }

  async start(): Promise<void> {
    // No model to load — practice can begin as soon as the mic is live, which
    // also removes a ~1s stall before the first note.
    await this.mic.start();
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

    const level = this.mic.rms();
    const open = this.gate.update(level);
    this.cb.onLevel?.(level, open);

    const fresh = this.mic.samplesWritten - this.lastAnalysed;
    const settled = performance.now() - this.lastAcceptedAt > REFRACTORY_MS;

    if (open && this.mic.hasFullBuffer && this.targets.size && fresh >= MIN_NEW_SAMPLES && settled) {
      this.lastAnalysed = this.mic.samplesWritten;
      const now = performance.now();
      const { onset, present } = this.lite.verify(this.mic.read(FAST_WINDOW), [...this.targets]);

      const notes = this.dedupe(
        present.map((pitch) => ({ pitch, at: now, confidence: 0.8 })),
        now,
      );

      if (notes.length) {
        this.lastAcceptedAt = now;
        this.cb.onNotes(notes);
        this.lastWrongAt = 0;
      } else if (onset && now - this.lastWrongAt > DEDUPE_MS) {
        // Something was struck and it wasn't what the score asked for.
        this.lastWrongAt = now;
        this.cb.onWrongNote?.();
      }
    }

    this.timer = window.setTimeout(this.loop, FAST_INTERVAL_MS);
  };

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
