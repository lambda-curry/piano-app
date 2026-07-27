import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportBackup,
  importBackup,
  load,
  recordSession,
  rescoredFromV1,
  reset,
  resetPiece,
  scoreOf,
  weakNotes,
} from './store';
import { TEMPO_RUNGS } from './scoring';
import type { StepResult } from '../engine/matcher';

/** Written tempo used throughout; a crotchet is 500ms at this marking. */
const WRITTEN = 120;

const result = (
  expected: number[],
  outcome: StepResult['outcome'],
  hesitationMs = 200,
  stepIndex = 0,
): StepResult => ({ stepIndex, outcome, expected, played: expected, hesitationMs, beats: 1 });

/** A whole piece played cleanly and promptly. */
const cleanRun = (n: number, hesitationMs = 200) =>
  Array.from({ length: n }, (_, i) => result([60 + i], 'correct', hesitationMs, i));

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

describe('per-note statistics', () => {
  it('accumulates outcomes', () => {
    recordSession(
      'twinkle',
      [result([60], 'correct'), result([60], 'wrong'), result([62], 'missed')],
      3,
      WRITTEN,
    );

    const data = load();
    expect(data.notes[60].seen).toBe(2);
    expect(data.notes[60].correct).toBe(1);
    expect(data.notes[60].wrong).toBe(1);
    expect(data.notes[62].missed).toBe(1);
  });

  it('keeps a fixed fumble distinct from a note never played', () => {
    recordSession('a', [result([60], 'corrected'), result([62], 'missed', 200, 1)], 2, WRITTEN);

    const data = load();
    expect(data.notes[60].corrected).toBe(1);
    expect(data.notes[60].missed).toBe(0);
    expect(data.notes[62].missed).toBe(1);
  });

  it('averages hesitation across sessions', () => {
    recordSession('a', [result([60], 'correct', 1000)], 1, WRITTEN);
    recordSession('a', [result([60], 'correct', 2000)], 1, WRITTEN);
    expect(load().notes[60].meanHesitationMs).toBe(1500);
  });

  it('counts every note of a chord', () => {
    recordSession('a', [result([60, 64, 67], 'correct')], 1, WRITTEN);
    const data = load();
    for (const p of [60, 64, 67]) expect(data.notes[p].seen).toBe(1);
  });
});

describe('the piece score', () => {
  it('measures against the whole piece, so stopping early cannot inflate it', () => {
    // The defect in the old score: two clean notes of thirty read as mastery.
    recordSession('twinkle', cleanRun(2), 30, WRITTEN);
    expect(scoreOf(load().pieces.twinkle)).toBeCloseTo(2 / 30);
  });

  it('reaches full marks for a clean run of the whole piece', () => {
    recordSession('twinkle', cleanRun(10), 10, WRITTEN);
    expect(scoreOf(load().pieces.twinkle)).toBe(1);
  });

  it('lets drilling one hard bar raise the score', () => {
    // Nobody learns a piece by playing it end to end thirty times.
    const withHole = cleanRun(10);
    withHole[7] = result([67], 'wrong', 200, 7);
    recordSession('a', withHole, 10, WRITTEN);
    expect(scoreOf(load().pieces.a)).toBeCloseTo(0.9);

    recordSession('a', [result([67], 'correct', 200, 7)], 10, WRITTEN);
    expect(scoreOf(load().pieces.a)).toBe(1);
  });

  it('never falls because of a worse attempt', () => {
    recordSession('a', cleanRun(5), 5, WRITTEN);
    recordSession('a', [result([60], 'missed', 0, 0)], 5, WRITTEN);
    expect(scoreOf(load().pieces.a)).toBe(1);
  });

  it('scores a piece never played as nothing', () => {
    expect(scoreOf(load().pieces.nothing)).toBe(0);
  });
});

describe('tempo rungs', () => {
  it('certifies the top rung from one fluent complete run', () => {
    // Playing it up to speed straight away shouldn't mean climbing a ladder.
    recordSession('a', cleanRun(12, 60), 12, WRITTEN);
    expect(load().pieces.a.rung).toBe(TEMPO_RUNGS.length - 1);
  });

  it('certifies only the slow rung when the playing is slow', () => {
    // A second per note is a crotchet at half of 120bpm, and too slow above it.
    recordSession('a', cleanRun(12, 1000), 12, WRITTEN);
    expect(load().pieces.a.rung).toBe(0);
  });

  it('certifies nothing from a run that stopped early', () => {
    // Holding a piece together is a separate skill from playing four notes.
    recordSession('a', cleanRun(4, 60), 40, WRITTEN);
    expect(load().pieces.a.rung).toBe(-1);
  });

  it('never drops a rung once certified', () => {
    recordSession('a', cleanRun(12, 60), 12, WRITTEN);
    recordSession('a', cleanRun(12, 4000), 12, WRITTEN);
    expect(load().pieces.a.rung).toBe(TEMPO_RUNGS.length - 1);
  });
});

describe('the last run', () => {
  it('records fumbles left standing, not ones that were fixed', () => {
    recordSession(
      'a',
      [
        result([60], 'wrong', 200, 0),
        result([62], 'corrected', 200, 1),
        result([64], 'correct', 200, 2),
      ],
      3,
      WRITTEN,
    );
    expect(load().pieces.a.lastFumbles).toBe(1);
  });

  it('describes the most recent attempt, not the best one', () => {
    recordSession('a', [result([60], 'correct')], 1, WRITTEN);
    recordSession('a', [result([60], 'wrong')], 1, WRITTEN);
    expect(load().pieces.a.lastFumbles).toBe(1);
  });
});

describe('weak notes', () => {
  it('ranks inaccurate notes above accurate ones', () => {
    for (let i = 0; i < 5; i++) {
      recordSession('a', [result([60], 'correct'), result([62], 'missed', 200, 1)], 2, WRITTEN);
    }

    const weak = weakNotes(load());
    expect(weak[0].pitch).toBe(62);
    expect(weak[0].accuracy).toBe(0);
  });

  it('flags slow-but-correct notes as needing work', () => {
    // Both always right, but one is being worked out rather than known.
    for (let i = 0; i < 5; i++) {
      recordSession(
        'a',
        [result([60], 'correct', 100), result([62], 'correct', 2500, 1)],
        2,
        WRITTEN,
      );
    }
    expect(weakNotes(load())[0].pitch).toBe(62);
  });

  it('ranks a note never found above one the player repaired themselves', () => {
    for (let i = 0; i < 5; i++) {
      recordSession('a', [result([60], 'corrected'), result([62], 'missed', 200, 1)], 2, WRITTEN);
    }

    const weak = weakNotes(load());
    expect(weak[0].pitch).toBe(62);
    expect(weak[1].pitch).toBe(60);
  });

  it('omits notes that are already learned', () => {
    for (let i = 0; i < 5; i++) recordSession('a', [result([60], 'correct', 150)], 1, WRITTEN);
    expect(weakNotes(load()).find((w) => w.pitch === 60)).toBeUndefined();
  });

  it('ignores notes with too little data', () => {
    recordSession('a', [result([60], 'missed')], 1, WRITTEN);
    expect(weakNotes(load())).toHaveLength(0);
  });
});

describe('per-piece reset', () => {
  it('clears one piece without touching the others', () => {
    recordSession('twinkle', [result([60], 'correct')], 1, WRITTEN);
    recordSession('ode', [result([62], 'correct')], 1, WRITTEN);

    resetPiece('twinkle');
    const data = load();
    expect(data.pieces.twinkle).toBeUndefined();
    expect(data.pieces.ode).toBeDefined();
  });

  it('keeps note statistics, which are pooled across the repertoire', () => {
    // Months of signal about which notes are weak shouldn't be discarded
    // because one piece went badly.
    recordSession('twinkle', [result([60], 'wrong')], 1, WRITTEN);
    resetPiece('twinkle');
    expect(load().notes[60].seen).toBe(1);
  });
});

describe('migrating from v1', () => {
  const writeV1 = () =>
    localStorage.setItem(
      'piano-app.progress.v1',
      JSON.stringify({
        version: 1,
        notes: { 60: { seen: 9, correct: 4, wrong: 3, missed: 2, meanHesitationMs: 800 } },
        pieces: { twinkle: { attempts: 6, bestAccuracy: 1, furthestNotes: 12, totalNotes: 12 } },
        totalSessions: 6,
        totalNotesPlayed: 40,
      }),
    );

  it('keeps per-pitch statistics, which are months of signal', () => {
    writeV1();
    const data = load();
    expect(data.notes[60].seen).toBe(9);
    expect(data.notes[60].corrected).toBe(0);
    expect(data.totalSessions).toBe(6);
  });

  it('drops piece scores, which cannot be recomputed', () => {
    // v1 recorded neither position nor per-note timing against pace, so there
    // is nothing to rebuild the new score from.
    writeV1();
    expect(load().pieces.twinkle).toBeUndefined();
  });

  it('says so, rather than letting a shelf appear to empty itself', () => {
    writeV1();
    load();
    expect(rescoredFromV1()).toBe(true);
  });

  it('reports nothing to explain when there was no old store', () => {
    expect(rescoredFromV1()).toBe(false);
  });
});

describe('backup', () => {
  it('round-trips', () => {
    recordSession('twinkle', [result([60], 'correct')], 1, WRITTEN);
    const json = exportBackup();

    reset();
    expect(load().totalSessions).toBe(0);

    expect(importBackup(json)).toBe(true);
    expect(load().notes[60].correct).toBe(1);
  });

  it('rejects junk without destroying existing data', () => {
    recordSession('twinkle', [result([60], 'correct')], 1, WRITTEN);
    expect(importBackup('not json')).toBe(false);
    expect(importBackup('{"version":99}')).toBe(false);
    expect(load().notes[60].correct).toBe(1);
  });
});
