import { describe, expect, it } from 'vitest';
import { LiteDetector, SAMPLE_RATE, midiToFreq } from './lite';

const WINDOW = 4096;
const HOP = 512;

/** A run of notes played one after another, as in an actual piece. */
function melody(midis: number[], gapMs: number): Float32Array {
  const gap = Math.round((gapMs / 1000) * SAMPLE_RATE);
  const total = gap * (midis.length + 2);
  const buf = new Float32Array(total);
  for (let i = 0; i < total; i++) buf[i] = (Math.random() * 2 - 1) * 0.002;

  midis.forEach((midi, n) => {
    const onsetAt = gap * (n + 1);
    const f0 = midiToFreq(midi);
    for (let h = 1; h <= 10; h++) {
      const f = f0 * h;
      if (f > SAMPLE_RATE / 2) break;
      const amp = 0.5 / Math.pow(h, 1.3);
      for (let i = onsetAt; i < total; i++) {
        const t = (i - onsetAt) / SAMPLE_RATE;
        buf[i] += amp * Math.exp(-t * 2.2) * Math.sin(2 * Math.PI * f * t + h);
      }
    }
  });

  return { buf, gap } as never as Float32Array;
}

/**
 * Plays a melody through the detector the way the app does: the expected note
 * advances only once the previous one has been detected. A detector that stalls
 * shows up here as notes never found.
 */
function playThrough(midis: number[], gapMs: number) {
  const { buf, gap } = melody(midis, gapMs) as unknown as { buf: Float32Array; gap: number };
  const d = new LiteDetector(WINDOW);

  let expectedIdx = 0;
  const found: { midi: number; atMs: number }[] = [];

  for (let start = 0; start + WINDOW <= buf.length; start += HOP) {
    if (expectedIdx >= midis.length) break;
    const res = d.verify(buf.subarray(start, start + WINDOW), [midis[expectedIdx]]);
    if (res.present.includes(midis[expectedIdx])) {
      const struckAt = gap * (expectedIdx + 1);
      found.push({
        midi: midis[expectedIdx],
        atMs: ((start + WINDOW - struckAt) / SAMPLE_RATE) * 1000,
      });
      expectedIdx++;
    }
  }

  return { found, expected: midis.length };
}

describe('continuous playing', () => {
  it('keeps up with a run of different notes', () => {
    // Ode to Joy's opening phrase at a steady, unhurried pace.
    const { found, expected } = playThrough([64, 64, 65, 67, 67, 65, 64, 62], 600);
    expect(found).toHaveLength(expected);
  });

  it('keeps up at a brisk tempo', () => {
    const { found, expected } = playThrough([64, 65, 67, 69, 71, 72], 300);
    expect(found).toHaveLength(expected);
  });

  it('handles repeated notes in a run', () => {
    const { found, expected } = playThrough([64, 64, 64, 64, 64, 64], 500);
    expect(found).toHaveLength(expected);
  });

  it('sustains a long run without stalling', () => {
    // The reported failure: it kept up for a while, then got stuck. A global
    // adaptive threshold degrades with every attack, so the tail of a long run
    // is where it shows.
    const scale = [60, 62, 64, 65, 67, 69, 71, 72, 71, 69, 67, 65, 64, 62, 60, 64, 67, 72];
    const { found, expected } = playThrough(scale, 450);
    expect(found).toHaveLength(expected);
  });

  it('keeps up with stepwise semitone movement', () => {
    // Adjacent semitones are the hardest case for bin resolution: at 2048
    // samples E4 and F4 sat under two bins apart and were indistinguishable.
    const { found, expected } = playThrough([64, 65, 66, 67, 66, 65, 64], 500);
    expect(found).toHaveLength(expected);
  });

  it('does not lag further behind as the run goes on', () => {
    // A detector whose threshold drifts upward degrades over time; latency
    // should stay flat instead.
    const { found } = playThrough([60, 62, 64, 65, 67, 69, 71, 72], 500);
    expect(found.length).toBeGreaterThanOrEqual(8);
    const first = found[0].atMs;
    const last = found[found.length - 1].atMs;
    expect(last).toBeLessThan(first + 80);
  });
});
