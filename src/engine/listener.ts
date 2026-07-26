// Turns microphone audio into a clean stream of played notes.
//
// Three problems live here:
//
// 1. Overlapping windows. We analyse a rolling 2s window several times a second,
//    so one struck note appears in many consecutive results. Onsets are deduped
//    by (pitch, absolute time) so each strike is reported exactly once.
//
// 2. Noise. The gate skips inference below the calibrated room floor, and the
//    onset-confidence threshold rejects steady sources — measured against a
//    synthetic vacuum, motor noise never exceeds 0.44 while struck notes score
//    0.87+.
//
// 3. Everything else in the room. This is where knowing the score pays: we only
//    accept pitches the music is about to ask for, plus near neighbours so a
//    genuine wrong-key press is still caught and reported.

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
 * Analysis window: 2048 samples ≈ 93ms at 22050 Hz.
 *
 * Halved from 4096. A long window smears the onset across its whole duration,
 * which directly becomes detection lag; 2048 still gives ~10.8 Hz bins, ample to
 * confirm energy at a known frequency when summing across harmonics.
 */
const FAST_WINDOW = 2048;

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
