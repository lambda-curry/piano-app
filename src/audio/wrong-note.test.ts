// Identifying the note that *wasn't* asked for.
//
// This is what lets a fumble mark the score and move on. It regressed silently
// once already: the spectrum it reads was declared but never assigned, so it
// returned null on every call. Measured against a clean take that read as "zero
// false positives", which is indistinguishable from "never fires" unless
// something also checks that it fires when it should.

import { describe, expect, it } from 'vitest';
import { LiteDetector, SAMPLE_RATE, midiToFreq } from './lite';

const WINDOW = 4096;
const HOP = 512;
/** Mirrors the listener's WRONG_GRACE_MS and DEDUPE_MS. */
const GRACE_MS = 160;
const DEDUPE_MS = 246;

function strike(midi: number, totalSamples: number, onsetAt: number): Float32Array {
  const buf = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) buf[i] = (Math.random() * 2 - 1) * 0.002;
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

/**
 * Runs the listener's actual sequence: an unmatched onset starts a grace period,
 * and only after it does the pitch get named. Identifying on the onset frame
 * itself finds nothing — the note is a few milliseconds old and has barely
 * entered the analysis window.
 */
function whatWasHeard(expected: number, played: number | null): number[] {
  const buf =
    played === null
      ? strike(0, SAMPLE_RATE * 3, SAMPLE_RATE * 4) // never sounds
      : strike(played, SAMPLE_RATE * 3, SAMPLE_RATE);
  const d = new LiteDetector(WINDOW);
  const reports: number[] = [];
  let pending = 0;
  let lastWrong = -Infinity;

  for (let start = 0; start + WINDOW <= buf.length; start += HOP) {
    const atMs = ((start + WINDOW) / SAMPLE_RATE) * 1000;
    const res = d.verify(buf.subarray(start, start + WINDOW), [expected]);
    if (res.present.length) {
      pending = 0;
      continue;
    }
    if (res.onset && atMs - lastWrong > DEDUPE_MS) pending = atMs;
    if (pending && atMs - pending > GRACE_MS) {
      pending = 0;
      lastWrong = atMs;
      const struck = d.identifyStruck([expected]);
      if (struck !== null) reports.push(struck);
    }
  }
  return reports;
}

describe('identifying a wrong note', () => {
  it.each([
    ['an octave above', 64, 72],
    ['a semitone above', 64, 65],
    ['a fourth below', 64, 60],
    ['a third above', 64, 67],
  ])('names the pitch played instead — %s', (_label, expected, played) => {
    expect(whatWasHeard(expected, played)[0]).toBe(played);
  });

  it('says nothing when the room is quiet', () => {
    expect(whatWasHeard(64, null)).toHaveLength(0);
  });

  it('says nothing when the expected note is what was played', () => {
    // The expected pitch is matched by verify() first, so no wrong note arises.
    expect(whatWasHeard(64, 64)).toHaveLength(0);
  });
});
