import { describe, expect, it } from 'vitest';
import { LiteDetector, SAMPLE_RATE, midiToFreq } from './lite';

/** Must mirror the listener's FAST_WINDOW, or the test measures a fiction. */
const WINDOW = 2048;
/** Samples between analyses: MIN_NEW_SAMPLES in the listener. */
const HOP = 512;

/**
 * A signal that is silent, then has a piano-like note struck at `onsetAt`.
 * Mirrors what the mic ring buffer actually holds.
 */
function signal(midi: number | null, totalSamples: number, onsetAt: number): Float32Array {
  const buf = new Float32Array(totalSamples);
  // A little room tone throughout, so "silence" isn't mathematically perfect.
  for (let i = 0; i < totalSamples; i++) buf[i] = (Math.random() * 2 - 1) * 0.002;
  if (midi === null) return buf;

  const f0 = midiToFreq(midi);
  for (let h = 1; h <= 10; h++) {
    const f = f0 * h;
    if (f > SAMPLE_RATE / 2) break;
    const amp = 0.5 / Math.pow(h, 1.3);
    for (let i = onsetAt; i < totalSamples; i++) {
      const t = (i - onsetAt) / SAMPLE_RATE;
      buf[i] += amp * Math.exp(-t * 2.2) * Math.sin(2 * Math.PI * f * t + h);
    }
  }
  return buf;
}

/** Slide the detector over the signal exactly as the listener polls it. */
function run(detector: LiteDetector, buf: Float32Array, expected: number[]) {
  const hits: { frame: number; present: number[] }[] = [];
  for (let start = 0; start + WINDOW <= buf.length; start += HOP) {
    const res = detector.verify(buf.subarray(start, start + WINDOW), expected);
    if (res.present.length) hits.push({ frame: hits.length, present: res.present });
  }
  return hits;
}

describe('fast score-informed verification', () => {
  it('detects an expected note being struck', () => {
    const d = new LiteDetector(WINDOW);
    // Silence first so the flux history has a baseline, then strike C4.
    const buf = signal(60, SAMPLE_RATE * 2, SAMPLE_RATE);
    const hits = run(d, buf, [60]);

    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].present).toContain(60);
  });

  it('detects the right note when several are expected', () => {
    const d = new LiteDetector(WINDOW);
    const buf = signal(67, SAMPLE_RATE * 2, SAMPLE_RATE);
    const hits = run(d, buf, [60, 64, 67]);

    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].present).toContain(67);
  });

  it('reports one strike once, not once per frame', () => {
    // The regression this guards: a single note kept flux above threshold for
    // several consecutive frames, so it was reported repeatedly and the score
    // raced ahead as though many notes had been played.
    const d = new LiteDetector(WINDOW);
    const buf = signal(60, SAMPLE_RATE * 2, SAMPLE_RATE);

    let onsets = 0;
    for (let start = 0; start + WINDOW <= buf.length; start += HOP) {
      if (d.verify(buf.subarray(start, start + WINDOW), [60]).onset) onsets++;
    }
    expect(onsets).toBe(1);
  });

  it('separates two genuine strikes of the same note', () => {
    const d = new LiteDetector(WINDOW);
    const buf = signal(60, SAMPLE_RATE * 3, SAMPLE_RATE);
    // Second strike a second later, on top of the first still ringing.
    const second = signal(60, SAMPLE_RATE * 3, SAMPLE_RATE * 2);
    for (let i = 0; i < buf.length; i++) buf[i] += second[i];

    let onsets = 0;
    for (let start = 0; start + WINDOW <= buf.length; start += HOP) {
      if (d.verify(buf.subarray(start, start + WINDOW), [60]).onset) onsets++;
    }
    expect(onsets).toBe(2);
  });

  it('stays silent when nothing is played', () => {
    const d = new LiteDetector(WINDOW);
    const buf = signal(null, SAMPLE_RATE * 2, 0);
    expect(run(d, buf, [60])).toHaveLength(0);
  });

  it('does not fire for a note that was not expected', () => {
    const d = new LiteDetector(WINDOW);
    // A low C2 struck while the score is waiting for C4.
    const buf = signal(36, SAMPLE_RATE * 2, SAMPLE_RATE);
    const hits = run(d, buf, [60]);
    expect(hits.flatMap((h) => h.present)).not.toContain(60);
  });

  it('reports the strike promptly, not many frames later', () => {
    const d = new LiteDetector(WINDOW);
    const onsetAt = SAMPLE_RATE;
    const buf = signal(60, SAMPLE_RATE * 2, onsetAt);

    let firstHitSample = -1;
    for (let start = 0; start + WINDOW <= buf.length; start += HOP) {
      const res = d.verify(buf.subarray(start, start + WINDOW), [60]);
      if (res.present.includes(60)) {
        firstHitSample = start + WINDOW;
        break;
      }
    }

    expect(firstHitSample).toBeGreaterThan(0);
    // The analysis window trails the strike, so latency is bounded by the window
    // plus one hop. At 2048/512 that's ~116ms — the reason the window was halved.
    const latencyMs = ((firstHitSample - onsetAt) / SAMPLE_RATE) * 1000;
    expect(latencyMs).toBeLessThan(130);
  });

  it('keeps analysis well inside a poll interval', () => {
    const d = new LiteDetector(WINDOW);
    const buf = signal(60, SAMPLE_RATE, 0);
    const timings: number[] = [];
    for (let start = 0; start + WINDOW <= buf.length; start += HOP) {
      const t0 = performance.now();
      d.verify(buf.subarray(start, start + WINDOW), [60, 64, 67]);
      timings.push(performance.now() - t0);
    }
    const mean = timings.reduce((a, b) => a + b, 0) / timings.length;
    // Must stay far below the 16ms loop so it never competes with rendering.
    expect(mean).toBeLessThan(5);
  });
});
