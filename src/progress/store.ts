// Local-only progress storage.
//
// The app's real advantage over a practice book is that it knows exactly which
// notes she misses — not "shaky on bass clef" but "misses low F 40% of the time
// and hesitates 1.2s on ledger lines". That data accumulates over months, so it
// is the one thing genuinely painful to lose; hence the export.
//
// localStorage rather than IndexedDB: the whole dataset is a few KB of counters,
// synchronous access keeps the practice loop simple, and there is no schema to
// migrate.

import { useSyncExternalStore } from 'react';
import type { StepResult } from '../engine/matcher';
import {
  achievedRung,
  CORRECTION_CREDIT,
  mergeBest,
  nextRung,
  pieceScore,
  rungTempo,
} from './scoring';

const KEY = 'piano-app.progress.v2';

/** The v1 key, kept only so the migration can find and retire it. */
const KEY_V1 = 'piano-app.progress.v1';

export interface NoteStat {
  /** Times this pitch was asked for. */
  seen: number;
  correct: number;
  wrong: number;
  /** Fumbled, then gone back to and fixed. */
  corrected: number;
  /** Never played at all — the piece moved on without it. */
  missed: number;
  /** Mean ms from the note becoming current to being played. */
  meanHesitationMs: number;
}

export interface PieceStat {
  attempts: number;
  lastPlayed: number;
  /**
   * Best credit earned at each position in the piece, 0–1.
   *
   * Per-position rather than a single figure because people learn a piece by
   * drilling the four bars that keep collapsing, not by playing it end to end
   * thirty times — and that work should show up in the score.
   */
  stepBest: number[];
  /**
   * Highest tempo rung ever certified, indexing TEMPO_RUNGS. -1 for none.
   *
   * Measured rather than unlocked: every complete run is scored against all four
   * tempos, so playing a piece up to speed on the first attempt certifies the top
   * rung immediately rather than requiring a ladder to be climbed.
   */
  rung: number;
  /** Notes in the piece — the denominator, so stopping early cannot inflate. */
  totalNotes: number;
  /**
   * Fumbles left standing in the most recent attempt.
   *
   * The shelf needs a sense of *how* the last run went, not only how far it
   * got — a full-looking progress bar otherwise reads as mastery when it only
   * means the end was reached. Corrected notes are excluded: going back and
   * fixing something is the opposite of a problem.
   */
  lastFumbles: number;
}

export interface ProgressData {
  version: 2;
  notes: Record<number, NoteStat>;
  pieces: Record<string, PieceStat>;
  totalSessions: number;
  totalNotesPlayed: number;
}

const empty = (): ProgressData => ({
  version: 2,
  notes: {},
  pieces: {},
  totalSessions: 0,
  totalNotesPlayed: 0,
});

const blankNote = (): NoteStat => ({
  seen: 0,
  correct: 0,
  wrong: 0,
  corrected: 0,
  missed: 0,
  meanHesitationMs: 0,
});

/**
 * True when a v1 store was carried over and its piece scores were dropped.
 *
 * The app should say so rather than let months of practice appear to vanish
 * overnight — silently blanking someone's shelf is how you lose their trust in
 * the number you just replaced it with.
 */
export function rescoredFromV1(): boolean {
  try {
    return localStorage.getItem(RESCORED) === '1';
  } catch {
    return false;
  }
}

const RESCORED = 'piano-app.rescored.v2';

/** Stop explaining the rescore once it has been read. */
export function acknowledgeRescore(): void {
  try {
    localStorage.removeItem(RESCORED);
  } catch {
    // Nothing to do; the notice simply shows again next time.
  }
}

/**
 * Bring a v1 store forward.
 *
 * Per-pitch statistics survive: they are pooled across the whole repertoire and
 * represent months of signal about someone's reading, which is the one thing
 * here genuinely painful to lose.
 *
 * Piece scores do not, and cannot. The new score needs each note's hesitation
 * measured against the pace it is written at, and v1 recorded neither position
 * nor per-note timing — so there is nothing to recompute from. Every piece
 * rescores from its next play.
 */
function migrateV1(): ProgressData | null {
  const raw = localStorage.getItem(KEY_V1);
  if (!raw) return null;

  const old = JSON.parse(raw) as { notes?: Record<number, NoteStat>; totalSessions?: number };
  const data = empty();
  data.notes = old.notes ?? {};
  data.totalSessions = old.totalSessions ?? 0;

  for (const note of Object.values(data.notes)) note.corrected ??= 0;

  save(data);
  localStorage.setItem(RESCORED, '1');
  localStorage.removeItem(KEY_V1);
  return data;
}

/**
 * Cached so `load()` returns the same object between changes.
 *
 * That stability is what lets components subscribe rather than be handed a
 * counter to re-read on: useSyncExternalStore compares snapshots by identity,
 * and a fresh parse on every call would loop forever.
 */
let cache: ProgressData | null = null;
const listeners = new Set<() => void>();

function changed(): void {
  cache = null;
  for (const l of listeners) l();
}

export function load(): ProgressData {
  return (cache ??= readStored());
}

function readStored(): ProgressData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return migrateV1() ?? empty();

    const parsed = JSON.parse(raw) as ProgressData;
    if (parsed.version !== 2) return empty();
    return { ...empty(), ...parsed };
  } catch {
    // Corrupt storage shouldn't brick practice; start fresh rather than throw.
    return empty();
  }
}

export function save(data: ProgressData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (err) {
    console.warn('[progress] save failed', err);
  }
  changed();
}

export const subscribeProgress = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

const subscribe = subscribeProgress;

/**
 * Progress, re-reading whenever it changes anywhere.
 *
 * Replaces a counter threaded down through every screen: that was manual cache
 * invalidation, and any screen that forgot to accept it silently showed stale
 * numbers.
 */
export function useProgress(): ProgressData {
  return useSyncExternalStore(subscribe, load, load);
}

/**
 * Fold one session's results into the running stats.
 *
 * `totalNotes` is what the piece asks for, not what was attempted — without it
 * a session that stopped early is indistinguishable from a full run-through.
 */
export function recordSession(
  pieceId: string,
  results: StepResult[],
  totalNotes: number,
  writtenTempo: number,
  /** Rung being practised at. Defaults to the one the app would propose. */
  bankRung?: number,
): ProgressData {
  const data = load();

  for (const r of results) {
    for (const pitch of r.expected) {
      const stat = (data.notes[pitch] ??= blankNote());
      stat.seen++;
      if (r.outcome === 'correct') stat.correct++;
      else if (r.outcome === 'wrong') stat.wrong++;
      else if (r.outcome === 'corrected') stat.corrected++;
      else stat.missed++;

      // Running mean, so no history array is needed.
      stat.meanHesitationMs += (r.hesitationMs - stat.meanHesitationMs) / stat.seen;
    }
  }

  const graded = results.length;
  const reachedEnd = totalNotes > 0 && graded >= totalNotes;

  const piece = (data.pieces[pieceId] ??= {
    attempts: 0,
    lastPlayed: 0,
    stepBest: [],
    rung: -1,
    totalNotes,
    lastFumbles: 0,
  });

  piece.attempts++;
  piece.lastFumbles = results.filter((r) => r.outcome === 'wrong').length;
  piece.lastPlayed = Date.now();
  piece.totalNotes = totalNotes || piece.totalNotes;

  // Credit banks at the tempo being worked toward, not the written one. Judging
  // a beginner's first pass against the printed marking would score every
  // attempt at nothing, which is a true number that teaches nobody anything.
  const banking = rungTempo(writtenTempo, bankRung ?? nextRung(piece.rung));
  piece.stepBest = mergeBest(piece.stepBest, results, banking);

  // A rung needs the piece held together end to end. That is the one place
  // continuity can live once wait mode removes time pressure everywhere else.
  if (reachedEnd) {
    piece.rung = Math.max(piece.rung, achievedRung(results, writtenTempo, piece.totalNotes));
  }

  data.totalSessions++;
  data.totalNotesPlayed += graded;

  save(data);
  return data;
}

/** How much of a piece is actually yours, 0–1. */
export const scoreOf = (piece: PieceStat | undefined): number =>
  piece ? pieceScore(piece.stepBest, piece.totalNotes) : 0;

export interface WeakNote {
  pitch: number;
  /** Share played right first time. Corrections don't count here. */
  accuracy: number;
  seen: number;
  meanHesitationMs: number;
  /** Higher means more worth drilling. */
  priority: number;
}

/**
 * Rank notes by how much practice they need.
 *
 * Accuracy alone is a poor signal: a note played right but only after two
 * seconds of hunting isn't learned, it's being worked out from first principles.
 * Hesitation is weighted alongside error rate for exactly that reason.
 *
 * A note fumbled and then fixed counts as a partial miss rather than a full one.
 * You didn't read it on sight, so it isn't learned — but you recognised the
 * mistake and repaired it, which is not the same as never finding the note at
 * all, and ranking them equally would push honest recoveries to the top of the
 * list of things to drill.
 */
export function weakNotes(data: ProgressData, minSeen = 3, minPriority = 0.15): WeakNote[] {
  const out: WeakNote[] = [];

  for (const [key, stat] of Object.entries(data.notes)) {
    if (stat.seen < minSeen) continue;
    const pitch = Number(key);
    const accuracy = stat.correct / stat.seen;
    const shortfall =
      (stat.wrong + stat.missed + stat.corrected * (1 - CORRECTION_CREDIT)) / stat.seen;
    // 1.5s of hesitation counts about as much as getting it wrong outright.
    const hesitationPenalty = Math.min(1, stat.meanHesitationMs / 1500);
    const priority = shortfall * 0.7 + hesitationPenalty * 0.3;

    // A note played correctly and without hesitation is learned; listing it
    // under "work on this" is noise that buries the notes that need attention.
    if (priority < minPriority) continue;

    out.push({
      pitch,
      accuracy,
      seen: stat.seen,
      meanHesitationMs: stat.meanHesitationMs,
      priority,
    });
  }

  return out.sort((a, b) => b.priority - a.priority);
}

export function exportBackup(): string {
  return JSON.stringify(load(), null, 2);
}

export function importBackup(json: string): boolean {
  try {
    const parsed = JSON.parse(json) as ProgressData;
    if (parsed.version !== 2 || typeof parsed.notes !== 'object') return false;
    save(parsed);
    return true;
  } catch {
    return false;
  }
}

export function reset(): void {
  localStorage.removeItem(KEY);
  changed();
}

/**
 * Clears one piece's history, leaving every other piece untouched.
 *
 * Note statistics are deliberately left alone: they are pooled across the whole
 * repertoire and drive which notes need drilling, so discarding them because one
 * piece went badly would throw away months of signal about the player's reading.
 */
export function resetPiece(pieceId: string): void {
  const data = { ...load(), pieces: { ...load().pieces } };
  delete data.pieces[pieceId];
  save(data);
}
