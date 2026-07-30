// The rule this file exists to hold: an update never interrupts a take.
//
// The app previously registered with `autoUpdate`, which reloads the page as
// soon as a new worker is ready. On a shelf screen that is invisible; during
// practice it throws away the audio graph, the matcher and everything the run
// has scored, without warning and in the middle of playing.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyUpdate,
  isUpdateAccepted,
  isUpdateReady,
  mayOfferUpdate,
  resetUpdateState,
  updateAvailable,
} from './update';

beforeEach(() => resetUpdateState());

describe('a waiting update', () => {
  it('is not applied just because it arrived', async () => {
    const apply = vi.fn();
    updateAvailable(apply);

    expect(isUpdateReady()).toBe(true);
    // The whole point: arriving is not the same as being taken.
    expect(apply).not.toHaveBeenCalled();
  });

  it('is applied only when asked for', async () => {
    const apply = vi.fn();
    updateAvailable(apply);

    await applyUpdate();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('cannot be applied twice', async () => {
    const apply = vi.fn();
    updateAvailable(apply);

    expect(await applyUpdate()).toBe(true);
    expect(await applyUpdate()).toBe(false);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('does nothing when there is none', async () => {
    expect(await applyUpdate()).toBe(false);
  });

  it('stops reporting itself as ready once taken', async () => {
    updateAvailable(vi.fn());
    await applyUpdate();
    expect(isUpdateReady()).toBe(false);
  });
});

describe('when it may be offered', () => {
  it('is never offered during practice', () => {
    // The one that matters. Taking an update reloads the page.
    expect(mayOfferUpdate('practice', true)).toBe(false);
  });

  it('is offered on the screens where a reload costs nothing', () => {
    for (const screen of ['shelf', 'library', 'progress', 'import', 'catalogue']) {
      expect(mayOfferUpdate(screen, true)).toBe(true);
    }
  });

  it('is not offered when there is nothing waiting', () => {
    expect(mayOfferUpdate('shelf', false)).toBe(false);
  });

  it('holds a mid-practice update until practice is over', () => {
    // Arriving during a take is allowed; showing it is not. Leaving practice is
    // what makes it offerable, and nothing had to be re-fetched in between.
    updateAvailable(vi.fn());
    expect(mayOfferUpdate('practice', isUpdateReady())).toBe(false);
    expect(mayOfferUpdate('shelf', isUpdateReady())).toBe(true);
  });
});

describe('accepting it', () => {
  it('activates the waiting worker exactly once', async () => {
    // The applier is what posts SKIP_WAITING and reloads. Running it twice
    // reloads twice — the second landing on whatever the first was doing.
    const apply = vi.fn();
    updateAvailable(apply);

    await Promise.all([applyUpdate(), applyUpdate(), applyUpdate()]);

    expect(apply).toHaveBeenCalledTimes(1);
    expect(isUpdateAccepted()).toBe(true);
  });

  it('ignores another update arriving after one was accepted', async () => {
    // A second worker can install while the reload is in flight. Taking it too
    // would reload again, out from under the first.
    const first = vi.fn();
    updateAvailable(first);
    await applyUpdate();

    const second = vi.fn();
    updateAvailable(second);
    expect(await applyUpdate()).toBe(false);
    expect(second).not.toHaveBeenCalled();
  });

  it('stops offering itself the moment it is accepted', async () => {
    updateAvailable(vi.fn());
    const pending = applyUpdate();
    // Read before awaiting: the banner must not survive into the reload.
    expect(mayOfferUpdate('shelf', isUpdateReady())).toBe(false);
    await pending;
  });
});
