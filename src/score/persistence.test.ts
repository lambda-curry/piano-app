// What survives a damaged store.
//
// Imported scores are the one thing here the player cannot recreate by playing
// again: a file they found, downloaded and brought in. Progress can be re-earned
// and settings re-chosen; a score cannot. So the read path is deliberately
// salvaging rather than all-or-nothing — one unreadable record used to take the
// whole library with it, and the next save would write the empty list back.

import { beforeEach, describe, expect, it } from 'vitest';
import { loadImported, removeImported, saveImported } from './importer';
import type { ScoreFacts } from './analyse';

const KEY = 'piano-app.imported.v1';

const facts: ScoreFacts = {} as ScoreFacts;
const piece = (title: string) => ({
  title,
  composer: 'Anon',
  xml: '<score-partwise/>',
  tempo: 90,
  facts,
});

let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  } as unknown as Storage;
});

describe('reading imported scores', () => {
  it('round-trips a saved piece', () => {
    saveImported(piece('Gymnopédie'));
    expect(loadImported().map((p) => p.title)).toEqual(['Gymnopédie']);
  });

  it('is empty when nothing was ever saved', () => {
    expect(loadImported()).toEqual([]);
  });

  it('survives a store that is not JSON', () => {
    store.set(KEY, 'not json {');
    expect(loadImported()).toEqual([]);
  });

  it('survives a store holding something that is not a list', () => {
    // Whatever wrote this, `.filter` on it would throw on a plain read.
    store.set(KEY, JSON.stringify({ nope: true }));
    expect(loadImported()).toEqual([]);
  });

  it('keeps the readable pieces when one record is damaged', () => {
    // The point of the whole file: a neighbour's corruption is not a reason to
    // lose a score that is perfectly fine.
    store.set(
      KEY,
      JSON.stringify([
        { id: 'a', title: 'Keeps', xml: '<score/>', tempo: 90, addedAt: 1, facts },
        { id: 'b', title: 'No XML', xml: '', tempo: 90, addedAt: 2, facts },
        null,
        'a string',
        { title: 'No id', xml: '<score/>', tempo: 90, addedAt: 3, facts },
        { id: 'c', title: 'Also keeps', xml: '<score/>', tempo: 120, addedAt: 4, facts },
      ]),
    );

    expect(loadImported().map((p) => p.id)).toEqual(['a', 'c']);
  });

  it('does not drop a piece for a missing timestamp', () => {
    store.set(KEY, JSON.stringify([{ id: 'a', title: 'Old', xml: '<score/>', tempo: 90, facts }]));

    const [only] = loadImported();
    expect(only.id).toBe('a');
    // Sortable rather than NaN, which would order unpredictably.
    expect(Number.isFinite(only.addedAt)).toBe(true);
  });

  it('rejects a record whose tempo is unusable', () => {
    store.set(
      KEY,
      JSON.stringify([{ id: 'a', title: 'Bad tempo', xml: '<score/>', tempo: null, facts }]),
    );
    expect(loadImported()).toEqual([]);
  });
});

describe('writing imported scores', () => {
  it('says so when the device is full, rather than failing quietly', () => {
    // A score is far larger than anything else stored here, so this is the
    // realistic failure — and the fix is something only the player can do.
    globalThis.localStorage.setItem = () => {
      throw new DOMException('quota', 'QuotaExceededError');
    };

    expect(() => saveImported(piece('Too big'))).toThrow(/no room/i);
  });

  it('keeps the existing library when a save fails', () => {
    saveImported(piece('Already here'));
    globalThis.localStorage.setItem = () => {
      throw new DOMException('quota', 'QuotaExceededError');
    };

    expect(() => saveImported(piece('Too big'))).toThrow();
    // Restore the writer; the earlier piece must still be readable.
    globalThis.localStorage.setItem = (k: string, v: string) => void store.set(k, v);
    expect(loadImported().map((p) => p.title)).toEqual(['Already here']);
  });

  it('gives every piece its own id, even within the same millisecond', () => {
    // Ids were built from the clock alone, so a fast pair collided and removing
    // one removed both.
    const ids = new Set(Array.from({ length: 20 }, (_, i) => saveImported(piece(`p${i}`)).id));
    expect(ids.size).toBe(20);
  });

  it('removes a piece without disturbing the others', () => {
    const a = saveImported(piece('Keep'));
    saveImported(piece('Drop'));
    const dropped = loadImported().find((p) => p.title === 'Drop')!;

    removeImported(dropped.id);

    expect(loadImported().map((p) => p.id)).toEqual([a.id]);
  });
});
