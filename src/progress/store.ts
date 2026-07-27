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

import type { StepResult } from '../engine/matcher';

const KEY = 'piano-app.progress.v1';

/**
 * What a fumble you went back and fixed is worth, against playing it right away.
 *
 * Not zero: catching a mistake and repairing it is a real skill, and the score
 * shouldn't treat it the same as leaving the note wrong. Not one either — you
 * didn't know it on sight, which is the thing being learned. Half is a judgement
 * rather than a measurement, but it keeps "how well did that go" and "which notes
 * need work" answering the same way.
 */
const CORRECTION_CREDIT = 0.5;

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
  /**
   * Best accuracy over *complete* run-throughs only.
   *
   * Accuracy is correct-over-attempted, so stopping after two clean notes scores
   * 100% — and recording that would permanently claim the piece was mastered on
   * the strength of two notes. A partial run says nothing about the piece as a
   * whole, so it does not touch this.
   */
  bestAccuracy: number;
  lastPlayed: number;
  /** Complete run-throughs at 90% or better. */
  completed: number;
  /** Most notes reached in a single attempt — the honest measure of progress. */
  furthestNotes: number;
  /** Notes in the piece, so `furthestNotes` can be read as a fraction. */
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
  version: 1;
  notes: Record<number, NoteStat>;
  pieces: Record<string, PieceStat>;
  totalSessions: number;
  totalNotesPlayed: number;
}

const empty = (): ProgressData => ({
  version: 1,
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

export function load(): ProgressData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const parsed = JSON.parse(raw) as ProgressData;
    if (parsed.version !== 1) return empty();
    const data = { ...empty(), ...parsed };

    // Stats written before completion was tracked treated any stopping point as
    // a finished run, so a two-note session could record 100%. Those figures
    // can't be trusted and can't be reconstructed, so clear them while keeping
    // the attempt counts, which were always correct.
    for (const piece of Object.values(data.pieces)) {
      if (piece.totalNotes === undefined) {
        piece.bestAccuracy = 0;
        piece.completed = 0;
        piece.furthestNotes = 0;
        piece.totalNotes = 0;
      }
    }

    // Corrections used to be counted as misses. Those notes can't be told apart
    // now, so the old totals stay where they are and simply read as pessimistic;
    // the field just needs to exist before anything increments it.
    for (const note of Object.values(data.notes)) {
      note.corrected ??= 0;
    }

    return data;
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
  const correct = results.filter((r) => r.outcome === 'correct').length;
  const corrected = results.filter((r) => r.outcome === 'corrected').length;
  const accuracy = graded ? (correct + corrected * CORRECTION_CREDIT) / graded : 0;
  const reachedEnd = totalNotes > 0 && graded >= totalNotes;

  const piece = (data.pieces[pieceId] ??= {
    attempts: 0,
    bestAccuracy: 0,
    lastPlayed: 0,
    completed: 0,
    furthestNotes: 0,
    totalNotes,
    lastFumbles: 0,
  });

  piece.attempts++;
  piece.lastFumbles = results.filter((r) => r.outcome === 'wrong').length;
  piece.lastPlayed = Date.now();
  piece.totalNotes = totalNotes || piece.totalNotes;
  piece.furthestNotes = Math.max(piece.furthestNotes, graded);

  // Accuracy and completion are only meaningful for a full run-through.
  if (reachedEnd) {
    piece.bestAccuracy = Math.max(piece.bestAccuracy, accuracy);
    if (accuracy >= 0.9) piece.completed++;
  }

  data.totalSessions++;
  data.totalNotesPlayed += graded;

  save(data);
  return data;
}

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
    if (parsed.version !== 1 || typeof parsed.notes !== 'object') return false;
    save(parsed);
    return true;
  } catch {
    return false;
  }
}

export function reset(): void {
  localStorage.removeItem(KEY);
}

/**
 * Clears one piece's history, leaving every other piece untouched.
 *
 * Note statistics are deliberately left alone: they are pooled across the whole
 * repertoire and drive which notes need drilling, so discarding them because one
 * piece went badly would throw away months of signal about the player's reading.
 */
export function resetPiece(pieceId: string): void {
  const data = load();
  delete data.pieces[pieceId];
  save(data);
}
