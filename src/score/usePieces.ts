import { useCallback, useSyncExternalStore } from 'react';
import { subscribeImported } from './importer';
import { bundledPieces, importedPieces, type PlayablePiece } from './piece';

/**
 * Cached so the array identity is stable between changes — useSyncExternalStore
 * compares snapshots by identity, and rebuilding the list on every call would
 * loop forever.
 */
let cache: PlayablePiece[] | null = null;
subscribeImported(() => void (cache = null));

const snapshot = (): PlayablePiece[] => (cache ??= [...bundledPieces(), ...importedPieces()]);

/** Everything you own, re-read when a piece is imported or deleted. */
export function usePieces(): PlayablePiece[] {
  const subscribe = useCallback((l: () => void) => subscribeImported(l), []);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
