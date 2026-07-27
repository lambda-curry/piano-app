import { beforeEach, describe, expect, it } from 'vitest';
import { resetSettings, setSetting } from './settings';

const store = () => JSON.parse(localStorage.getItem('piano-app.settings.v1') ?? 'null');

beforeEach(() => {
  const map = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    length: 0,
  } as unknown as Storage;
  resetSettings();
});

describe('preferences', () => {
  it('persists a change', () => {
    setSetting('hand', 'both');
    expect(store().hand).toBe('both');
  });

  it('keeps the others when one changes', () => {
    setSetting('hand', 'left');
    setSetting('showNames', true);
    expect(store().hand).toBe('left');
    expect(store().showNames).toBe(true);
  });
});

describe('reading back untrusted storage', () => {
  it('falls back when a value is no longer one the app knows', () => {
    // A cursor style that existed in an older build shouldn't leave the UI in a
    // state it has no code for.
    localStorage.setItem('piano-app.settings.v1', JSON.stringify({ cursor: 'lasers' }));
    setSetting('hand', 'right');
    expect(store().cursor).toBe('spotlight');
  });

  it('survives corrupt json', () => {
    localStorage.setItem('piano-app.settings.v1', 'not json');
    setSetting('hand', 'both');
    expect(store().hand).toBe('both');
  });
});

describe('migrating the one-key-per-preference layout', () => {
  const writeOld = () => {
    localStorage.setItem('piano-app.hand', 'left');
    localStorage.setItem('piano-app.noteNames', '1');
    localStorage.setItem('piano-app.cursor', 'playhead');
    localStorage.setItem('piano-app.zoom', '4');
  };

  it('carries the old preferences forward', () => {
    writeOld();
    setSetting('layout', 'scroll');

    expect(store()).toMatchObject({
      hand: 'left',
      showNames: true,
      cursor: 'playhead',
      zoomIdx: 4,
    });
  });

  it('clears the old keys so they cannot be read twice', () => {
    writeOld();
    setSetting('layout', 'scroll');
    expect(localStorage.getItem('piano-app.hand')).toBeNull();
    expect(localStorage.getItem('piano-app.cursor')).toBeNull();
  });
});
