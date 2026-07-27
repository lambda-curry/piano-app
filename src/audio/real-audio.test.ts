// Regression tests against a real recording.
//
// Every synthetic fixture in this repo is a decaying harmonic stack, and the
// detector passed all of them while failing badly on an actual keyboard through
// a phone microphone. This is 12 seconds of the opening of Ode to Joy, right
// hand, captured on the device the app is built for — room, mic response, key
// noise, sustain and all.
//
// The session it came from detected 2 of the 8 notes played. Everything lost was
// lost in front of the detector: a noise gate whose threshold sat among the
// notes, a 3.2s calibration wait during which nothing was being listened for,
// and a 2s buffer-fill requirement that swallowed the opening note.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LiteDetector, SAMPLE_RATE } from './lite';

const HERE = dirname(fileURLToPath(import.meta.url));
const WINDOW = 4096;
const HOP = 512;
const REFRACTORY_MS = 80;
const DEDUPE_MS = Math.round((WINDOW / SAMPLE_RATE) * 1000) + 60;

interface Meta {
  steps: { index: number; pitches: number[]; beat: number }[];
}

function loadFixture() {
  const wav = readFileSync(resolve(HERE, '__fixtures__/ode-right-hand.wav'));
  const meta = JSON.parse(
    readFileSync(resolve(HERE, '__fixtures__/ode-right-hand.json'), 'utf8'),
  ) as Meta;
  const n = (wav.length - 44) / 2;
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = wav.readInt16LE(44 + i * 2) / 0x8000;
  return { samples, meta };
}

/** Mirrors the listener: wait for the current note, then move to the next. */
function playThrough(samples: Float32Array, expected: number[][]) {
  const detector = new LiteDetector(WINDOW);
  const found: { pitch: number; atMs: number }[] = [];
  const lastByPitch = new Map<number, number>();
  let lastAcceptedAt = -Infinity;
  let idx = 0;

  for (let start = 0; start + WINDOW <= samples.length; start += HOP) {
    if (idx >= expected.length) break;
    const atMs = ((start + WINDOW) / SAMPLE_RATE) * 1000;
    const res = detector.verify(samples.subarray(start, start + WINDOW), expected[idx]);
    if (atMs - lastAcceptedAt < REFRACTORY_MS) continue;

    const fresh = res.present.filter((p) => atMs - (lastByPitch.get(p) ?? -Infinity) >= DEDUPE_MS);
    if (!fresh.length) continue;

    for (const p of fresh) {
      lastByPitch.set(p, atMs);
      detector.markAccepted(p);
    }
    lastAcceptedAt = atMs;
    found.push({ pitch: fresh[0], atMs });
    idx++;
  }
  return found;
}

describe('real keyboard through a phone mic', () => {
  const { samples, meta } = loadFixture();
  const playable = meta.steps.filter((s) => s.pitches.length);

  it('has a usable fixture', () => {
    expect(samples.length / SAMPLE_RATE).toBeGreaterThan(10);
    expect(playable.length).toBe(30);
  });

  it('finds the eight notes that were actually played', () => {
    const found = playThrough(
      samples,
      playable.map((s) => s.pitches),
    );
    // The take stops after eight notes — the player gave up when the app fell
    // behind — so eight is the whole of what is there to find.
    expect(found.length).toBeGreaterThanOrEqual(8);
    expect(found.slice(0, 8).map((f) => f.pitch)).toEqual([64, 64, 65, 67, 67, 65, 64, 62]);
  });

  it('catches the opening note, not just the second one', () => {
    // The live session missed this one and never recovered: the player was then
    // permanently one note ahead of the cursor.
    const found = playThrough(
      samples,
      playable.map((s) => s.pitches),
    );
    expect(found[0].atMs).toBeLessThan(1800);
  });

  it('tracks the player rather than trailing them', () => {
    const found = playThrough(
      samples,
      playable.map((s) => s.pitches),
    );
    const gaps = found.slice(1, 8).map((f, i) => f.atMs - found[i].atMs);
    // Played at roughly 600ms per note; detection must keep that spacing rather
    // than compressing or stretching it.
    for (const gap of gaps) {
      expect(gap).toBeGreaterThan(300);
      expect(gap).toBeLessThan(1400);
    }
  });
});
