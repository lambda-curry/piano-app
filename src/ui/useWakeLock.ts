import { useEffect } from 'react';

/**
 * Holds the screen awake while practising.
 *
 * A phone propped on a music desk will blank mid-piece otherwise — the player's
 * hands are on the keys, so there's nothing to keep the screen alive. The lock
 * is also dropped and re-acquired around tab visibility changes, because the
 * browser revokes it whenever the page is hidden.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;

    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        sentinel = await navigator.wakeLock.request('screen');
      } catch {
        // Denied on low battery, or unsupported. Practice still works.
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible' && !cancelled) void acquire();
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release().catch(() => {});
    };
  }, [active]);
}
