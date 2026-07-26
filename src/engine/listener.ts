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

export class Listener {
  private mic = new Mic(AUDIO_N_SAMPLES);
  private amt = new AmtDetector();
  private gate = new NoiseGate();

  private timer: number | null = null;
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
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    await this.mic.stop();
  }

  private loop = (): void => {
    if (!this.running) return;

    const level = this.mic.rms();
    const open = this.gate.update(level);
    this.cb.onLevel?.(level, open);

    if (open && this.mic.hasFullBuffer && !this.amt.inFlight) {
      const samples = this.mic.read(AUDIO_N_SAMPLES);
      // Capture the clock before inference so onset times map to when the audio
      // actually happened, not when the model finished thinking about it.
      const windowEnd = performance.now();

      void this.amt
        .analyse(samples)
        .then((res) => {
          if (!res || !this.running) return;
          const notes = this.extract(res.onsetEvents, windowEnd);
          if (notes.length) this.cb.onNotes(notes);
        })
        .catch((err) => this.cb.onError?.(err));
    }

    this.timer = window.setTimeout(this.loop, 100);
  };

  private extract(
    events: { pitch: number; time: number; confidence: number }[],
    windowEnd: number,
  ): PlayedNote[] {
    const windowStart = windowEnd - WINDOW_MS;
    const out: PlayedNote[] = [];

    for (const e of events) {
      if (!this.accepts(e.pitch)) continue;

      const at = windowStart + e.time * 1000;
      const last = this.recent.get(e.pitch);
      if (last !== undefined && Math.abs(at - last) < DEDUPE_MS) continue;

      this.recent.set(e.pitch, at);
      out.push({ pitch: e.pitch, at, confidence: e.confidence });
    }

    // Drop stale dedupe entries so the map can't grow without bound.
    const cutoff = windowEnd - 5000;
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
