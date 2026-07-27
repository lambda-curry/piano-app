// The shelf: what you're actually working on.
//
// Sits between the library (everything you own) and a practice session. The
// library answers "what do I have"; the shelf answers "what am I practising",
// which is the question you open the app with. Without it, a growing library
// buries the two or three pieces you're mid-way through.
//
// A piece arrives here two ways, matching how people actually pick music:
// deliberately, because you want to play it, and incidentally, because you sat
// down and played it. Requiring the deliberate step for everything would mean
// the thing you practised yesterday isn't there today.

import { useSyncExternalStore } from 'react';
import { load, scoreOf, subscribeProgress, type PieceStat } from './store';
import { TEMPO_RUNGS } from './scoring';

const KEY = 'piano-app.shelf.v1';

export type ShelfReason = 'wanted' | 'practising';

export interface ShelfEntry {
  pieceId: string;
  reason: ShelfReason;
  addedAt: number;
}

export interface ShelfItem extends ShelfEntry {
  stat: PieceStat | undefined;
  /** Certified at the piece's written tempo — the top rung of the ladder. */
  learned: boolean;
}

function read(): ShelfEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ShelfEntry[]) : [];
  } catch {
    return [];
  }
}

const listeners = new Set<() => void>();
let cache: ShelfItem[] | null = null;

function changed(): void {
  cache = null;
  for (const l of listeners) l();
}

// A shelf item carries the piece's progress, so playing something changes the
// shelf even though nothing shelf-shaped was written.
subscribeProgress(changed);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The shelf, re-read whenever it or the progress behind it changes. */
export function useShelf(): ShelfItem[] {
  return useSyncExternalStore(subscribe, shelfItems, shelfItems);
}

function write(entries: ShelfEntry[]): void {
  changed();
  try {
    localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    // The shelf is a convenience; losing it must never break practice.
  }
}

export const onShelf = (pieceId: string): boolean => read().some((e) => e.pieceId === pieceId);

/**
 * Adds a piece, or upgrades why it's there.
 *
 * 'practising' outranks 'wanted' and is never downgraded: once you have actually
 * played something, the fact that you once merely wanted to is no longer the
 * interesting thing about it.
 */
export function addToShelf(pieceId: string, reason: ShelfReason): void {
  const entries = read();
  const existing = entries.find((e) => e.pieceId === pieceId);

  if (existing) {
    if (reason === 'practising') existing.reason = 'practising';
    write(entries);
    return;
  }
  write([...entries, { pieceId, reason, addedAt: Date.now() }]);
}

export function removeFromShelf(pieceId: string): void {
  write(read().filter((e) => e.pieceId !== pieceId));
}

/**
 * The shelf in the order it should be read: what's underway first, then what
 * you've said you want to play, then what you've already learned — so the top
 * of the screen is always the thing to sit down and do.
 */
export function shelfItems(): ShelfItem[] {
  return (cache ??= buildShelf());
}

function buildShelf(): ShelfItem[] {
  const progress = load();

  const items: ShelfItem[] = read().map((entry) => {
    const stat = progress.pieces[entry.pieceId];
    return { ...entry, stat, learned: (stat?.rung ?? -1) >= TEMPO_RUNGS.length - 1 };
  });

  const rank = (i: ShelfItem) => (i.learned ? 2 : i.reason === 'practising' ? 0 : 1);

  return items.sort((a, b) => {
    const byRank = rank(a) - rank(b);
    if (byRank !== 0) return byRank;
    // Within a group, most recently touched first.
    return (b.stat?.lastPlayed ?? b.addedAt) - (a.stat?.lastPlayed ?? a.addedAt);
  });
}

/**
 * How much of a piece is actually yours, 0–1.
 *
 * Deliberately not "how far you got": in wait mode the score waits, so everyone
 * reaches the end eventually and distance travelled only ever measured patience.
 */
export const shelfProgress = (item: ShelfItem): number => scoreOf(item.stat);
