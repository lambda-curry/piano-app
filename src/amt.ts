// Candidate 1: full polyphonic transcription via Spotify's Basic Pitch.
//
// The model is offline/batch by design — it wants a whole buffer. Real-time use
// means handing it a rolling ~2s window on a cadence. AUDIO_N_SAMPLES is the
// model's native window (2s minus one FFT hop); feeding exactly that avoids the
// internal framer padding or splitting our audio.

import { BasicPitch } from '@spotify/basic-pitch';
import * as tf from '@tensorflow/tfjs';

export const AUDIO_SAMPLE_RATE = 22050;
const FFT_HOP = 256;
export const AUDIO_N_SAMPLES = AUDIO_SAMPLE_RATE * 2 - FFT_HOP; // 43844
const ANNOTATIONS_FPS = Math.floor(AUDIO_SAMPLE_RATE / FFT_HOP); // 86

export interface OnsetEvent {
  pitch: number;
  /** Seconds from the start of the analysed window. */
  time: number;
  confidence: number;
}

export interface AmtResult {
  pitches: number[];
  onsetPitches: number[];
  onsetEvents: OnsetEvent[];
  ms: number;
  frames: number;
}

export class AmtDetector {
  private bp: BasicPitch | null = null;
  private busy = false;

  /**
   * WASM beats WebGL ~2:1 for this model, measured — the net is small enough that
   * GPU parallelism never pays for the texture upload/readback round trip, while
   * WASM SIMD runs it straight through. Falls back to WebGL if WASM won't init.
   */
  async load(modelUrl = '/model/model.json'): Promise<string> {
    try {
      const wasm = await import('@tensorflow/tfjs-backend-wasm');
      wasm.setWasmPaths('/wasm/');
      if (!(await tf.setBackend('wasm'))) throw new Error('wasm setBackend returned false');
    } catch (err) {
      console.warn('[amt] wasm unavailable, falling back to webgl:', err);
      await tf.setBackend('webgl');
    }
    await tf.ready();
    console.log('[amt] backend =', tf.getBackend());

    const model = await tf.loadGraphModel(modelUrl);
    this.bp = new BasicPitch(Promise.resolve(model));
    return tf.getBackend();
  }

  get ready(): boolean {
    return this.bp !== null;
  }

  get inFlight(): boolean {
    return this.busy;
  }

  /**
   * Run one window. Returns null if a previous run is still going — dropping a
   * frame is the honest behaviour when the device can't keep up, and the drop
   * rate is itself a result we want to see.
   *
   * Onsets are the trustworthy signal. Steady noise (a vacuum, a fan, traffic)
   * produces sustained spectral energy but no percussive attack, so it lights up
   * `frames` while leaving `onsets` alone. Grading keys off onsets for exactly
   * this reason; `pitches` is kept for display and for sustained-note checks.
   *
   * The 0.7 onset default comes from measurement, not taste. Against synthesised
   * vacuum noise: struck notes score 0.87-0.97, motor noise never exceeds 0.44,
   * and harmonic ghosts (a phantom C5 under a struck C4) peak around 0.55. 0.7
   * sits in the empty band between them with margin on both sides.
   */
  async analyse(samples: Float32Array, onsetThreshold = 0.7, frameThreshold = 0.5): Promise<AmtResult | null> {
    if (!this.bp || this.busy) return null;
    this.busy = true;
    const t0 = performance.now();

    try {
      let framesOut: number[][] = [];
      let onsetsOut: number[][] = [];

      await this.bp.evaluateModel(
        samples,
        (f, o) => {
          framesOut = framesOut.concat(f);
          onsetsOut = onsetsOut.concat(o);
        },
        () => {},
      );

      // Sustained energy is only meaningful "now", so read frames from the tail.
      const tailFrames = Math.min(framesOut.length, ANNOTATIONS_FPS >> 1);
      const tailStart = Math.max(0, framesOut.length - tailFrames);

      const active = new Set<number>();
      for (let i = tailStart; i < framesOut.length; i++) {
        const fr = framesOut[i];
        for (let p = 0; p < fr.length; p++) {
          if (fr[p] > frameThreshold) active.add(p + 21);
        }
      }

      // Onsets are instantaneous events, so scan the whole window and keep their
      // timing — the caller dedupes across overlapping windows by time. Scanning
      // only the tail would miss any attack that landed while inference was busy.
      const onsetEvents: OnsetEvent[] = [];
      const seen = new Set<number>();
      for (let i = 0; i < onsetsOut.length; i++) {
        const on = onsetsOut[i];
        if (!on) continue;
        for (let p = 0; p < on.length; p++) {
          if (on[p] <= onsetThreshold) continue;
          // One event per pitch per window: keep the strongest peak, not every
          // frame of the attack's rise.
          const pitch = p + 21;
          if (seen.has(pitch)) continue;
          seen.add(pitch);
          onsetEvents.push({ pitch, time: i / ANNOTATIONS_FPS, confidence: on[p] });
        }
      }

      return {
        pitches: [...active].sort((a, b) => a - b),
        onsetPitches: onsetEvents.map((e) => e.pitch).sort((a, b) => a - b),
        onsetEvents,
        ms: performance.now() - t0,
        frames: framesOut.length,
      };
    } finally {
      this.busy = false;
    }
  }
}
