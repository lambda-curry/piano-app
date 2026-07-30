// Bringing outside music in.
//
// Two routes, because neither covers the other: a file picker handles anything
// already downloaded (which on a phone is most things, via Files), and a pasted
// link skips the download-then-find dance that is the fiddliest part on iOS.
//
// Imported scores are stored on the device. The app is offline-first and holds
// no account, so a score that lived only in memory would vanish on reload —
// and the whole point is to practise it repeatedly.

import { analyseScore, type ScoreFacts } from './analyse';
import { looksZipped, readMxl } from './mxl';

export interface ImportedPiece {
  id: string;
  title: string;
  composer: string;
  /** Raw MusicXML, ready to hand to the renderer. */
  xml: string;
  tempo: number;
  addedAt: number;
  facts: ScoreFacts;
}

const KEY = 'piano-app.imported.v1';

/** Turns bytes into MusicXML, transparently unzipping a .mxl container. */
async function toXml(buffer: ArrayBuffer): Promise<string> {
  if (looksZipped(buffer)) return readMxl(buffer);
  return new TextDecoder().decode(buffer);
}

/**
 * Parses and inspects a score without saving it, so the player can be shown what
 * will and won't be graded before committing to it.
 */
export async function inspect(buffer: ArrayBuffer): Promise<{ xml: string; facts: ScoreFacts }> {
  const xml = await toXml(buffer);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');

  // parsererror is how DOMParser reports malformed input; it throws nothing.
  if (doc.querySelector('parsererror')) throw new Error("that file isn't valid XML");
  if (!doc.querySelector('score-partwise, score-timewise')) {
    throw new Error("that's not a MusicXML score");
  }
  // score-timewise orders by measure-then-part; the renderer expects partwise.
  if (doc.querySelector('score-timewise')) {
    throw new Error('timewise MusicXML is not supported — re-export as partwise');
  }
  if (!doc.querySelector('part > measure')) throw new Error('that score has no music in it');

  return { xml, facts: analyseScore(doc) };
}

/**
 * Fetches a score from a URL.
 *
 * Most score sites serve an HTML page rather than the file, and many block
 * cross-origin reads outright, so failures here are common and worth naming
 * precisely — "that link returned a web page, not a score file" is actionable,
 * where a bare network error is not.
 */
export async function fetchScore(url: string): Promise<ArrayBuffer> {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new Error("that doesn't look like a link");
  }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('only http and https links work');

  let res: Response;
  try {
    res = await fetch(parsed.toString());
  } catch {
    // A cross-origin block is indistinguishable from an outage at this level.
    throw new Error("couldn't reach that link — the site may not allow direct downloads");
  }
  if (!res.ok) throw new Error(`that link returned ${res.status}`);

  const type = res.headers.get('content-type') ?? '';
  const buffer = await res.arrayBuffer();

  if (/text\/html/.test(type) && !looksZipped(buffer)) {
    throw new Error(
      'that link is a web page, not a score file — link directly to the .musicxml or .mxl',
    );
  }
  return buffer;
}

const listeners = new Set<() => void>();

/** Notified when the set of imported pieces changes, so lists can re-read. */
export const subscribeImported = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

const changed = () => {
  for (const l of listeners) l();
};

/**
 * Whether a stored record is still usable.
 *
 * Checked rather than trusted: this is the one store holding data the player
 * cannot get back by playing again — a score they found, downloaded and
 * imported. A single bad record used to take the whole library with it, because
 * one parse failure returned an empty list and the next save wrote that list
 * back. What survives is worth keeping even when its neighbour is not.
 */
function usable(v: unknown): v is ImportedPiece {
  if (typeof v !== 'object' || v === null) return false;
  const p = v as Partial<ImportedPiece>;
  return (
    typeof p.id === 'string' &&
    p.id !== '' &&
    typeof p.xml === 'string' &&
    p.xml !== '' &&
    typeof p.title === 'string' &&
    typeof p.tempo === 'number' &&
    Number.isFinite(p.tempo)
  );
}

export function loadImported(): ImportedPiece[] {
  let parsed: unknown;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    parsed = JSON.parse(raw);
  } catch {
    // Not JSON at all. Nothing to salvage, and reporting it upward would only
    // put an error in front of someone who cannot act on it.
    return [];
  }

  // A non-array means something else claimed the key; treat it as empty rather
  // than letting `.filter` throw on the way out of a plain read.
  if (!Array.isArray(parsed)) return [];

  return parsed.filter(usable).map((p) => ({
    ...p,
    // Written by every save since the feature shipped, but a record that predates
    // it — or lost it — should still list rather than sort as NaN.
    addedAt: typeof p.addedAt === 'number' && Number.isFinite(p.addedAt) ? p.addedAt : 0,
  }));
}

/**
 * @returns the saved piece, or throws if the device has no room left.
 */
export function saveImported(piece: Omit<ImportedPiece, 'id' | 'addedAt'>): ImportedPiece {
  const existing = loadImported();
  const saved: ImportedPiece = {
    ...piece,
    // Time alone is not unique: two pieces imported in the same millisecond got
    // the same id, and removing either then removed both.
    id: `imported-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    addedAt: Date.now(),
  };

  try {
    localStorage.setItem(KEY, JSON.stringify([...existing, saved]));
  } catch {
    // Storage is finite and a score is far larger than a progress record. Say so
    // rather than failing mutely, since the fix is to remove a piece.
    throw new Error('no room left on this device — remove an imported piece first');
  }
  changed();
  return saved;
}

export function removeImported(id: string): void {
  // Removing frees space, so this cannot hit the quota — but it can still throw
  // where storage is disabled outright, and failing to notify would leave the
  // list showing a piece that is gone.
  try {
    localStorage.setItem(KEY, JSON.stringify(loadImported().filter((p) => p.id !== id)));
  } catch {
    // Nothing to undo; the list re-reads from storage and stays as it was.
  }
  changed();
}
