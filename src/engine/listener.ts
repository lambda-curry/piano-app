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

import { AmtDetector, AUDIO_N_SAMPLES, AUDIO_SAMPLE_RATE } from '../audio/amt';
import { NoiseGate } from '../audio/gate';
import { LiteDetector } from '../audio/lite';
import { Mic } from '../audio/mic';
import type { PlayedNote } from './matcher';

/** Window length in ms — the audio span each inference sees. */
const WINDOW_MS = (AUDIO_N_SAMPLES / AUDIO_SAMPLE_RATE) * 1000;

/** Two strikes of the same pitch closer than this are the same strike. */
const DEDUPE_MS = 220;

/** How far off a target pitch still counts as "she meant that note". */
const NEIGHBOUR_SEMITONES = 2;

export interface ListenerCallbacks {
  onNotes: (notes: PlayedNote[]) => void;
  onLevel?: (rms: number, gateOpen: boolean) => void;
  onError?: (err: unknown) => void;
}

/** Fast-path cadence. Short enough that the cursor moves with the note. */
const FAST_INTERVAL_MS = 35;

/** Samples the fast path inspects — ~190ms, enough for a stable spectrum. */
const FAST_WINDOW = 4096;

export class Listener {
  private mic = new Mic(AUDIO_N_SAMPLES);
  private amt = new AmtDetector();
  private gate = new NoiseGate();
  private lite = new LiteDetector(FAST_WINDOW);

  private timer: number | null = null;
  private slowTimer: number | null = null;
  private running = false;
  private recent = new Map<number, number>();

  /** Pitches currently worth accepting; empty means accept anything. */
  private targets = new Set<number>();

  constructor(private readonly cb: ListenerCallbacks) {}

  get backend(): string {
    return this.amtBackend;
  }
  private amtBackend = '';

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
    await this.mic.start();
    this.amtBackend = await this.amt.load();
    this.running = true;
    this.recent.clear();
    this.loop();
    this.slowLoop();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer !== null) clearTimeout(this.timer);
    if (this.slowTimer !== null) clearTimeout(this.slowTimer);
    this.timer = this.slowTimer = null;
    await this.mic.stop();
  }

  /**
   * Fast path — answers "did an expected note just start?" in ~2ms, so the
   * cursor tracks the playing rather than trailing it by half a second.
   */
  private loop = (): void => {
    if (!this.running) return;

    const level = this.mic.rms();
    const open = this.gate.update(level);
    this.cb.onLevel?.(level, open);

    if (open && this.mic.hasFullBuffer && this.targets.size) {
      const now = performance.now();
      const { present } = this.lite.verify(this.mic.read(FAST_WINDOW), [...this.targets]);
      const notes = this.dedupe(
        present.map((pitch) => ({ pitch, at: now, confidence: 0.8 })),
        now,
      );
      if (notes.length) this.cb.onNotes(notes);
    }

    this.timer = window.setTimeout(this.loop, FAST_INTERVAL_MS);
  };

  /**
   * Slow path — full transcription. Catches what the fast path structurally
   * cannot: notes that are *not* expected. Without it a wrong key press would
   * simply go unnoticed rather than being reported.
   */
  private slowLoop = (): void => {
    if (!this.running) return;

    if (this.gate.state.open && this.mic.hasFullBuffer && !this.amt.inFlight) {
      const samples = this.mic.read(AUDIO_N_SAMPLES);
      // Capture the clock before inference so onset times map to when the audio
      // actually happened, not when the model finished thinking about it.
      const windowEnd = performance.now();

      void this.amt
        .analyse(samples)
        .then((res) => {
          if (!res || !this.running) return;
          // Expected notes are the fast path's job; only surface the rest.
          const unexpected = res.onsetEvents.filter((e) => !this.targets.has(e.pitch));
          const notes = this.extract(unexpected, windowEnd);
          if (notes.length) this.cb.onNotes(notes);
        })
        .catch((err) => this.cb.onError?.(err));
    }

    this.slowTimer = window.setTimeout(this.slowLoop, 150);
  };

  private extract(
    events: { pitch: number; time: number; confidence: number }[],
    windowEnd: number,
  ): PlayedNote[] {
    const windowStart = windowEnd - WINDOW_MS;
    const candidates = events
      .filter((e) => this.accepts(e.pitch))
      .map((e) => ({ pitch: e.pitch, at: windowStart + e.time * 1000, confidence: e.confidence }));
    return this.dedupe(candidates, windowEnd);
  }

  /** One strike per pitch per DEDUPE_MS, shared by both paths so they can't
   *  report the same note twice. */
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

  private accepts(pitch: number): boolean {
    if (!this.targets.size) return true;
    if (this.targets.has(pitch)) return true;
    // Near neighbours are almost certainly a mis-hit rather than room noise, and
    // she should be told about those.
    for (const t of this.targets) {
      if (Math.abs(t - pitch) <= NEIGHBOUR_SEMITONES) return true;
    }
    return false;
  }
}
