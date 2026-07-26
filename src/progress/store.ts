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

export interface NoteStat {
  /** Times this pitch was asked for. */
  seen: number;
  correct: number;
  wrong: number;
  missed: number;
  /** Mean ms from the note becoming current to being played. */
  meanHesitationMs: number;
}

export interface PieceStat {
  attempts: number;
  bestAccuracy: number;
  lastPlayed: number;
  completed: number;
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

const blankNote = (): NoteStat => ({ seen: 0, correct: 0, wrong: 0, missed: 0, meanHesitationMs: 0 });

export function load(): ProgressData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const parsed = JSON.parse(raw) as ProgressData;
    if (parsed.version !== 1) return empty();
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
}

/** Fold one session's results into the running stats. */
export function recordSession(pieceId: string, results: StepResult[]): ProgressData {
  const data = load();

  for (const r of results) {
    for (const pitch of r.expected) {
      const stat = (data.notes[pitch] ??= blankNote());
      stat.seen++;
      if (r.outcome === 'correct') stat.correct++;
      else if (r.outcome === 'wrong') stat.wrong++;
      else stat.missed++;

      // Running mean, so no history array is needed.
      stat.meanHesitationMs += (r.hesitationMs - stat.meanHesitationMs) / stat.seen;
    }
  }

  const graded = results.length;
  const correct = results.filter((r) => r.outcome === 'correct').length;
  const accuracy = graded ? correct / graded : 0;

  const piece = (data.pieces[pieceId] ??= { attempts: 0, bestAccuracy: 0, lastPlayed: 0, completed: 0 });
  piece.attempts++;
  piece.bestAccuracy = Math.max(piece.bestAccuracy, accuracy);
  piece.lastPlayed = Date.now();
  if (accuracy >= 0.9) piece.completed++;

  data.totalSessions++;
  data.totalNotesPlayed += graded;

  save(data);
  return data;
}

export interface WeakNote {
  pitch: number;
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
 */
export function weakNotes(data: ProgressData, minSeen = 3, minPriority = 0.15): WeakNote[] {
  const out: WeakNote[] = [];

  for (const [key, stat] of Object.entries(data.notes)) {
    if (stat.seen < minSeen) continue;
    const pitch = Number(key);
    const accuracy = stat.correct / stat.seen;
    // 1.5s of hesitation counts about as much as getting it wrong outright.
    const hesitationPenalty = Math.min(1, stat.meanHesitationMs / 1500);
    const priority = (1 - accuracy) * 0.7 + hesitationPenalty * 0.3;

    // A note played correctly and without hesitation is learned; listing it
    // under "work on this" is noise that buries the notes that need attention.
    if (priority < minPriority) continue;

    out.push({ pitch, accuracy, seen: stat.seen, meanHesitationMs: stat.meanHesitationMs, priority });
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
