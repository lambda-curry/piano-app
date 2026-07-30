// A new version, offered rather than imposed.
//
// The app used to register its service worker with `autoUpdate`, which activates
// a waiting worker and reloads the page the moment one is ready. That is fine on
// a shelf screen and unacceptable mid-practice: the audio graph, the matcher and
// everything the run has scored so far live in memory, so a reload throws away a
// take with no way to get it back — and it would happen without warning, in the
// middle of playing, which reads as the app crashing.
//
// So nothing here ever reloads on its own. A ready update sits and waits until
// the player taps it, and it is only *shown* somewhere a reload costs nothing.

import { useSyncExternalStore } from 'react';

/** Applies the waiting worker and reloads. Supplied by the registration. */
type Applier = () => void | Promise<void>;

let applier: Applier | null = null;
let ready = false;
/**
 * Set the moment an update is accepted, and never cleared.
 *
 * Accepting activates the waiting worker and reloads. Both a second tap and a
 * second `controllerchange` would reload again — the first losing whatever the
 * first reload was already doing, the second looping. One acceptance, one
 * reload.
 */
let accepted = false;
const listeners = new Set<() => void>();

const notify = () => {
  for (const l of listeners) l();
};

/**
 * Called by the registration when a new worker is waiting.
 *
 * The applier is kept rather than invoked: holding it is what makes this an
 * offer instead of an update.
 */
export function updateAvailable(apply: Applier): void {
  applier = apply;
  ready = true;
  notify();
}

export function isUpdateReady(): boolean {
  return ready;
}

/** Take the waiting update now. Reloads the page, so only call it deliberately. */
export async function applyUpdate(): Promise<boolean> {
  if (!applier || accepted) return false;
  accepted = true;
  const apply = applier;
  applier = null;
  ready = false;
  notify();
  await apply();
  return true;
}

/** Whether an update has already been accepted this page life. */
export function isUpdateAccepted(): boolean {
  return accepted;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribe, isUpdateReady, () => false);
}

/**
 * Whether an update may be *offered* on this screen.
 *
 * The one rule worth stating as code: not during practice. Taking the update
 * reloads, and the point of all of this is that a reload can never land in the
 * middle of a take. Everywhere else a reload costs nothing — the shelf, the
 * library and progress all read their state from storage on mount.
 */
export function mayOfferUpdate(screen: string, updateReady: boolean): boolean {
  return updateReady && screen !== 'practice';
}

/** Test seam: forget any pending update. */
export function resetUpdateState(): void {
  applier = null;
  ready = false;
  accepted = false;
  notify();
}
