// Practice preferences.
//
// One versioned key with a typed shape, rather than five bare strings written
// inline wherever they were needed. The old keys were also the only unversioned
// storage in the app, so a rename would have silently reset someone's setup
// instead of migrating it.
//
// Values are validated on read: localStorage is a string bucket that survives
// app versions, and a stale value that no longer means anything should fall back
// rather than put the UI in a state it has no code for.

import { useSyncExternalStore } from 'react';
// Imported rather than redeclared: these belong to the score renderer and the
// score model. A second copy here would be a second thing to keep in step.
import type { CursorStyle, SheetLayout } from './ui/SheetMusic';
import type { HandMode } from './score/model';

export interface Settings {
  layout: SheetLayout;
  /** Index into the zoom ladder, relative to the auto-fitted baseline. */
  zoomIdx: number;
  showNames: boolean;
  /** Draw the keyboard alongside the score. */
  keyboard: boolean;
  /**
   * Show the developer tools in a published build.
   *
   * Off unless deliberately turned on, because recording uploads a player's
   * audio to whoever is running the server. The interesting failures happen on
   * a phone in another room, which is exactly where a dev-only flag cannot
   * reach — so this exists, and stays a decision rather than a default.
   */
  debugTools: boolean;
  cursor: CursorStyle;
  hand: HandMode;
}

const KEY = 'piano-app.settings.v1';

const DEFAULTS: Settings = {
  layout: 'scroll',
  zoomIdx: 2,
  // Off by default: the app exists to teach reading, and a permanent "play E4"
  // readout teaches reading the readout.
  showNames: false,
  // On by default. The score says which note and not which key, and someone who
  // needs that answer is exactly the person who won't know to go looking for a
  // setting that provides it.
  keyboard: true,
  debugTools: false,
  cursor: 'spotlight',
  // Right hand first — that's how a new piece is normally approached, and
  // demanding both hands from the first note is what silently stalls practice.
  hand: 'right',
};

const LAYOUTS: SheetLayout[] = ['scroll', 'paginated'];
const CURSORS: CursorStyle[] = ['bar', 'playhead', 'spotlight', 'highlight'];
const HANDS: HandMode[] = ['right', 'left', 'both'];

const oneOf = <T>(allowed: T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

function parse(raw: unknown): Settings {
  const v = (raw ?? {}) as Partial<Settings>;
  return {
    layout: oneOf(LAYOUTS, v.layout, DEFAULTS.layout),
    zoomIdx: Number.isInteger(v.zoomIdx) ? (v.zoomIdx as number) : DEFAULTS.zoomIdx,
    showNames: typeof v.showNames === 'boolean' ? v.showNames : DEFAULTS.showNames,
    keyboard: typeof v.keyboard === 'boolean' ? v.keyboard : DEFAULTS.keyboard,
    debugTools: typeof v.debugTools === 'boolean' ? v.debugTools : DEFAULTS.debugTools,
    cursor: oneOf(CURSORS, v.cursor, DEFAULTS.cursor),
    hand: oneOf(HANDS, v.hand, DEFAULTS.hand),
  };
}

/** The pre-v1 layout: one key per preference, unversioned. */
function migrate(): Partial<Settings> {
  const get = (k: string) => localStorage.getItem(k);
  const old = {
    layout: get('piano-app.layout'),
    zoom: get('piano-app.zoom'),
    names: get('piano-app.noteNames'),
    cursor: get('piano-app.cursor'),
    hand: get('piano-app.hand'),
  };
  if (!Object.values(old).some(Boolean)) return {};

  for (const k of ['layout', 'zoom', 'noteNames', 'cursor', 'hand']) {
    localStorage.removeItem(`piano-app.${k}`);
  }

  return {
    layout: old.layout as SheetLayout,
    zoomIdx: old.zoom ? Number(old.zoom) : undefined,
    showNames: old.names === '1',
    cursor: old.cursor as CursorStyle,
    hand: old.hand as HandMode,
  };
}

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return parse(JSON.parse(raw));
    const migrated = parse(migrate());
    localStorage.setItem(KEY, JSON.stringify(migrated));
    return migrated;
  } catch {
    return { ...DEFAULTS };
  }
}

let current: Settings | null = null;
const listeners = new Set<() => void>();

/** Cached so useSyncExternalStore gets a stable reference between changes. */
const snapshot = (): Settings => (current ??= read());

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
  current = { ...snapshot(), [key]: value };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // A preference that fails to persist is a small loss; failing here isn't.
  }
  for (const l of listeners) l();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/**
 * Read a preference, re-rendering when it changes anywhere.
 *
 * Subscribing rather than passing a bumped counter down: a nonce is manual cache
 * invalidation, and every screen that forgets to thread it silently shows stale
 * values.
 */
export function useSetting<K extends keyof Settings>(key: K): Settings[K] {
  return useSyncExternalStore(
    subscribe,
    () => snapshot()[key],
    () => DEFAULTS[key],
  );
}

/**
 * Forget every stored preference.
 *
 * Clears the cache rather than filling it with defaults: leaving a populated
 * cache means the next read never touches storage, so a later migration would
 * be skipped and the reset would not survive a reload.
 */
export function resetSettings(): void {
  current = null;
  try {
    localStorage.removeItem(KEY);
    for (const k of ['layout', 'zoom', 'noteNames', 'cursor', 'hand']) {
      localStorage.removeItem(`piano-app.${k}`);
    }
  } catch {
    /* nothing to do */
  }
  for (const l of listeners) l();
}
