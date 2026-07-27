import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportBackup,
  importBackup,
  load,
  recordSession,
  reset,
  resetPiece,
  weakNotes,
} from './store';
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
    recordSession(
      'twinkle',
      [result([60], 'correct'), result([60], 'wrong'), result([62], 'missed')],
      3,
    );

    const data = load();
    expect(data.notes[60].seen).toBe(2);
    expect(data.notes[60].correct).toBe(1);
    expect(data.notes[60].wrong).toBe(1);
    expect(data.notes[62].missed).toBe(1);
  });

  it('keeps a fixed fumble distinct from a note never played', () => {
    recordSession('a', [result([60], 'corrected'), result([62], 'missed')], 2);

    const data = load();
    expect(data.notes[60].corrected).toBe(1);
    expect(data.notes[60].missed).toBe(0);
    expect(data.notes[62].missed).toBe(1);
    expect(data.notes[62].corrected).toBe(0);
  });

  it('gives a fixed fumble partial credit, not full and not none', () => {
    // Two notes, one played right and one repaired: better than half marks,
    // short of a clean run.
    recordSession('a', [result([60], 'correct'), result([62], 'corrected')], 2);
    expect(load().pieces.a.bestAccuracy).toBe(0.75);
  });

  it('does not call a piece learned on the strength of repairs', () => {
    recordSession('a', [result([60], 'corrected'), result([62], 'corrected')], 2);

    const piece = load().pieces.a;
    expect(piece.bestAccuracy).toBe(0.5);
    expect(piece.completed).toBe(0);
  });

  it('tracks piece attempts and best accuracy', () => {
    recordSession('twinkle', [result([60], 'correct'), result([62], 'missed')], 2);
    recordSession('twinkle', [result([60], 'correct'), result([62], 'correct')], 2);

    const data = load();
    expect(data.pieces.twinkle.attempts).toBe(2);
    expect(data.pieces.twinkle.bestAccuracy).toBe(1);
    expect(data.pieces.twinkle.completed).toBe(1);
  });

  it('does not treat a partial run as mastery', () => {
    // Stopping after two clean notes of a thirty-note piece is 100% accurate on
    // what was played, and says nothing at all about the piece.
    recordSession('twinkle', [result([60], 'correct'), result([62], 'correct')], 30);

    const piece = load().pieces.twinkle;
    expect(piece.bestAccuracy).toBe(0);
    expect(piece.completed).toBe(0);
    expect(piece.furthestNotes).toBe(2);
    expect(piece.totalNotes).toBe(30);
  });

  it('records accuracy once the piece is played through', () => {
    recordSession('twinkle', [result([60], 'correct'), result([62], 'correct')], 2);

    const piece = load().pieces.twinkle;
    expect(piece.bestAccuracy).toBe(1);
    expect(piece.completed).toBe(1);
  });

  it('keeps the furthest point across attempts', () => {
    recordSession('twinkle', [result([60], 'correct')], 10);
    recordSession(
      'twinkle',
      [result([60], 'correct'), result([62], 'correct'), result([64], 'wrong')],
      10,
    );
    recordSession('twinkle', [result([60], 'correct')], 10);

    expect(load().pieces.twinkle.furthestNotes).toBe(3);
    expect(load().pieces.twinkle.attempts).toBe(3);
  });

  it('discards untrustworthy accuracy written before completion was tracked', () => {
    // Old shape: 100% recorded from a run that stopped after two notes.
    localStorage.setItem(
      'piano-app.progress.v1',
      JSON.stringify({
        version: 1,
        notes: {},
        pieces: { twinkle: { attempts: 3, bestAccuracy: 1, lastPlayed: 1, completed: 2 } },
        totalSessions: 3,
        totalNotesPlayed: 6,
      }),
    );

    const piece = load().pieces.twinkle;
    expect(piece.bestAccuracy).toBe(0);
    expect(piece.completed).toBe(0);
    // Attempt counts were never wrong, so they survive.
    expect(piece.attempts).toBe(3);
  });

  it('a partial run cannot beat a completed run', () => {
    // Full run at 50%, then a flawless two notes — the piece is not suddenly 100%.
    recordSession('a', [result([60], 'correct'), result([62], 'missed')], 2);
    recordSession('a', [result([60], 'correct')], 2);
    expect(load().pieces.a.bestAccuracy).toBe(0.5);
  });

  it('averages hesitation across sessions', () => {
    recordSession('a', [result([60], 'correct', 1000)], 1);
    recordSession('a', [result([60], 'correct', 2000)], 1);
    expect(load().notes[60].meanHesitationMs).toBe(1500);
  });

  it('counts every note of a chord', () => {
    recordSession('a', [result([60, 64, 67], 'correct')], 1);
    const data = load();
    for (const p of [60, 64, 67]) expect(data.notes[p].seen).toBe(1);
  });
});

describe('weak notes', () => {
  it('ranks inaccurate notes above accurate ones', () => {
    for (let i = 0; i < 5; i++) {
      recordSession('a', [result([60], 'correct'), result([62], 'missed')], 2);
    }

    const weak = weakNotes(load());
    expect(weak[0].pitch).toBe(62);
    expect(weak[0].accuracy).toBe(0);
  });

  it('flags slow-but-correct notes as needing work', () => {
    // Both always correct, but one is being worked out rather than known.
    for (let i = 0; i < 5; i++) {
      recordSession('a', [result([60], 'correct', 100), result([62], 'correct', 2500)], 2);
    }

    const weak = weakNotes(load());
    expect(weak[0].pitch).toBe(62);
    expect(weak[0].priority).toBeGreaterThan(0);
  });

  it('ranks a note never found above one the player repaired themselves', () => {
    // Both were misread every time, but one was caught and fixed. Treating those
    // identically would push honest recoveries to the top of the drill list.
    for (let i = 0; i < 5; i++) {
      recordSession('a', [result([60], 'corrected'), result([62], 'missed')], 2);
    }

    const weak = weakNotes(load());
    expect(weak[0].pitch).toBe(62);
    expect(weak[1].pitch).toBe(60);
    expect(weak[1].priority).toBeLessThan(weak[0].priority);
  });

  it('still counts a repaired note as needing work', () => {
    // Half credit, not a pass — it was never read on sight.
    for (let i = 0; i < 5; i++) recordSession('a', [result([60], 'corrected', 150)], 1);

    const weak = weakNotes(load());
    expect(weak.find((w) => w.pitch === 60)).toBeDefined();
    expect(weak[0].accuracy).toBe(0);
  });

  it('ignores notes with too little data', () => {
    recordSession('a', [result([60], 'missed')], 1);
    expect(weakNotes(load())).toHaveLength(0);
  });

  it('omits notes that are already learned', () => {
    // Always correct and played promptly — nothing to work on.
    for (let i = 0; i < 5; i++) recordSession('a', [result([60], 'correct', 150)], 1);
    expect(weakNotes(load()).find((w) => w.pitch === 60)).toBeUndefined();
  });
});

describe('per-piece reset', () => {
  it('clears one piece without touching the others', () => {
    recordSession('twinkle', [result([60], 'correct')], 1);
    recordSession('ode', [result([62], 'correct')], 1);

    resetPiece('twinkle');
    const data = load();
    expect(data.pieces.twinkle).toBeUndefined();
    expect(data.pieces.ode).toBeDefined();
  });

  it('keeps note statistics, which are pooled across the repertoire', () => {
    // Months of signal about which notes are weak shouldn't be discarded
    // because one piece went badly.
    recordSession('twinkle', [result([60], 'wrong')], 1);
    resetPiece('twinkle');
    expect(load().notes[60].seen).toBe(1);
  });
});

describe('last run', () => {
  it('records fumbles left standing, not ones that were fixed', () => {
    recordSession(
      'a',
      [result([60], 'wrong'), result([62], 'corrected'), result([64], 'correct')],
      3,
    );
    expect(load().pieces.a.lastFumbles).toBe(1);
  });

  it('describes the most recent attempt, not the best one', () => {
    recordSession('a', [result([60], 'correct')], 1);
    recordSession('a', [result([60], 'wrong')], 1);
    expect(load().pieces.a.lastFumbles).toBe(1);
  });
});

describe('backup', () => {
  it('round-trips', () => {
    recordSession('twinkle', [result([60], 'correct')], 1);
    const json = exportBackup();

    reset();
    expect(load().totalSessions).toBe(0);

    expect(importBackup(json)).toBe(true);
    expect(load().notes[60].correct).toBe(1);
  });

  it('rejects junk without destroying existing data', () => {
    recordSession('twinkle', [result([60], 'correct')], 1);
    expect(importBackup('not json')).toBe(false);
    expect(importBackup('{"version":99}')).toBe(false);
    expect(load().notes[60].correct).toBe(1);
  });
});
