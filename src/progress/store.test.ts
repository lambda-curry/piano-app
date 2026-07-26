import { beforeEach, describe, expect, it } from 'vitest';
import { exportBackup, importBackup, load, recordSession, reset, weakNotes } from './store';
import type { StepResult } from '../engine/matcher';

const result = (
  expected: number[],
  outcome: StepResult['outcome'],
  hesitationMs = 200,
  stepIndex = 0,
): StepResult => ({ stepIndex, outcome, expected, played: expected, hesitationMs });

// jsdom isn't configured, so provide the minimal storage the module needs.
beforeEach(() => {
  const map = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    length: 0,
  } as unknown as Storage;
  reset();
});

describe('recording', () => {
  it('accumulates per-note outcomes', () => {
    recordSession('twinkle', [result([60], 'correct'), result([60], 'wrong'), result([62], 'missed')]);

    const data = load();
    expect(data.notes[60].seen).toBe(2);
    expect(data.notes[60].correct).toBe(1);
    expect(data.notes[60].wrong).toBe(1);
    expect(data.notes[62].missed).toBe(1);
  });

  it('tracks piece attempts and best accuracy', () => {
    recordSession('twinkle', [result([60], 'correct'), result([62], 'missed')]);
    recordSession('twinkle', [result([60], 'correct'), result([62], 'correct')]);

    const data = load();
    expect(data.pieces.twinkle.attempts).toBe(2);
    expect(data.pieces.twinkle.bestAccuracy).toBe(1);
    expect(data.pieces.twinkle.completed).toBe(1);
  });

  it('averages hesitation across sessions', () => {
    recordSession('a', [result([60], 'correct', 1000)]);
    recordSession('a', [result([60], 'correct', 2000)]);
    expect(load().notes[60].meanHesitationMs).toBe(1500);
  });

  it('counts every note of a chord', () => {
    recordSession('a', [result([60, 64, 67], 'correct')]);
    const data = load();
    for (const p of [60, 64, 67]) expect(data.notes[p].seen).toBe(1);
  });
});

describe('weak notes', () => {
  it('ranks inaccurate notes above accurate ones', () => {
    for (let i = 0; i < 5; i++) {
      recordSession('a', [result([60], 'correct'), result([62], 'missed')]);
    }

    const weak = weakNotes(load());
    expect(weak[0].pitch).toBe(62);
    expect(weak[0].accuracy).toBe(0);
  });

  it('flags slow-but-correct notes as needing work', () => {
    // Both always correct, but one is being worked out rather than known.
    for (let i = 0; i < 5; i++) {
      recordSession('a', [result([60], 'correct', 100), result([62], 'correct', 2500)]);
    }

    const weak = weakNotes(load());
    expect(weak[0].pitch).toBe(62);
    expect(weak[0].priority).toBeGreaterThan(0);
  });

  it('ignores notes with too little data', () => {
    recordSession('a', [result([60], 'missed')]);
    expect(weakNotes(load())).toHaveLength(0);
  });

  it('omits notes that are already learned', () => {
    // Always correct and played promptly — nothing to work on.
    for (let i = 0; i < 5; i++) recordSession('a', [result([60], 'correct', 150)]);
    expect(weakNotes(load()).find((w) => w.pitch === 60)).toBeUndefined();
  });
});

describe('backup', () => {
  it('round-trips', () => {
    recordSession('twinkle', [result([60], 'correct')]);
    const json = exportBackup();

    reset();
    expect(load().totalSessions).toBe(0);

    expect(importBackup(json)).toBe(true);
    expect(load().notes[60].correct).toBe(1);
  });

  it('rejects junk without destroying existing data', () => {
    recordSession('twinkle', [result([60], 'correct')]);
    expect(importBackup('not json')).toBe(false);
    expect(importBackup('{"version":99}')).toBe(false);
    expect(load().notes[60].correct).toBe(1);
  });
});
