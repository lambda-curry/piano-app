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

export interface AmtResult {
  pitches: number[];
  onsetPitches: number[];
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
   */
  async analyse(samples: Float32Array, onsetThreshold = 0.5, frameThreshold = 0.3): Promise<AmtResult | null> {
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

      // Judge only the tail of the window — the recent past is what "now" means.
      const tailFrames = Math.min(framesOut.length, ANNOTATIONS_FPS >> 1);
      const start = Math.max(0, framesOut.length - tailFrames);

      const active = new Set<number>();
      const onsets = new Set<number>();
      for (let i = start; i < framesOut.length; i++) {
        const fr = framesOut[i];
        const on = onsetsOut[i];
        for (let p = 0; p < fr.length; p++) {
          if (fr[p] > frameThreshold) active.add(p + 21);
          if (on && on[p] > onsetThreshold) onsets.add(p + 21);
        }
      }

      return {
        pitches: [...active].sort((a, b) => a - b),
        onsetPitches: [...onsets].sort((a, b) => a - b),
        ms: performance.now() - t0,
        frames: framesOut.length,
      };
    } finally {
      this.busy = false;
    }
  }
}
