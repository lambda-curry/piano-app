// Nothing you need to touch may sit under the hardware.
//
// The score is allowed to bleed to the edges — that is the point of
// viewport-fit=cover. Headers, buttons and floating controls are not: on a
// notched iPhone the top-right action lands under the notch in landscape, and
// the bottom bar lands under the home indicator, where a tap either misses or
// triggers a system gesture instead.
//
// Insets are simulated rather than measured. A headless Chromium has no notch,
// so env(safe-area-inset-*) reports zero and every assertion here would pass for
// the wrong reason. Setting the tokens directly is exactly why they exist: the
// components read --safe-*, not env(), so a real device's numbers can be fed in.

import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Screen } from './kit/Screen';
import { Panel } from './kit/Panel';
import { Button } from './kit/Button';
import { UpdateBanner } from './UpdateBanner';
import { resetUpdateState, updateAvailable } from '../pwa/update';
import { applyTheme } from '../design/theme';
import '../design/app.css';

/**
 * An iPhone with a notch, as the browser reports it.
 *
 * Portrait: a tall status inset and the home indicator. Landscape: the notch
 * moves to a side, which is where the largest inset then is — 44px of screen
 * that looks usable and is not.
 */
const PORTRAIT = { width: 390, height: 844, top: 47, right: 0, bottom: 34, left: 0 };
const LANDSCAPE = { width: 844, height: 390, top: 0, right: 44, bottom: 21, left: 44 };

type Insets = typeof PORTRAIT;

let host: HTMLElement;
let root: Root;

const apply = ({ width, height, top, right, bottom, left }: Insets) => {
  const el = document.documentElement;
  el.style.setProperty('--safe-top', `${top}px`);
  el.style.setProperty('--safe-right', `${right}px`);
  el.style.setProperty('--safe-bottom', `${bottom}px`);
  el.style.setProperty('--safe-left', `${left}px`);
  // The frame the assertions are made against. The browser window is one fixed
  // size for the whole suite, so the viewport under test is a box within it.
  host.style.width = `${width}px`;
  host.style.height = `${height}px`;
  host.style.position = 'relative';
  host.style.overflow = 'hidden';
};

beforeEach(() => {
  applyTheme('music-desk');
  resetUpdateState();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
  for (const p of ['--safe-top', '--safe-right', '--safe-bottom', '--safe-left']) {
    document.documentElement.style.removeProperty(p);
  }
  resetUpdateState();
});

const render = (ui: ReactNode) => flushSync(() => root.render(ui));
const box = (el: Element) => el.getBoundingClientRect();

/** The rectangle left once the hardware has taken its share. */
const safeArea = (i: Insets) => {
  const frame = box(host);
  return {
    top: frame.top + i.top,
    right: frame.right - i.right,
    bottom: frame.bottom - i.bottom,
    left: frame.left + i.left,
  };
};

const expectInside = (el: Element, i: Insets, what: string) => {
  const r = box(el);
  const safe = safeArea(i);
  expect(Math.round(r.top), `${what} top`).toBeGreaterThanOrEqual(Math.round(safe.top) - 1);
  expect(Math.round(r.bottom), `${what} bottom`).toBeLessThanOrEqual(Math.round(safe.bottom) + 1);
  expect(Math.round(r.left), `${what} left`).toBeGreaterThanOrEqual(Math.round(safe.left) - 1);
  expect(Math.round(r.right), `${what} right`).toBeLessThanOrEqual(Math.round(safe.right) + 1);
};

/** The smallest square anyone can reliably hit without looking. */
const MIN_TARGET = 44;

for (const [name, insets] of [
  ['portrait', PORTRAIT],
  ['landscape', LANDSCAPE],
] as const) {
  describe(`${name} on a notched iPhone`, () => {
    it('keeps the header title and its action clear of the hardware', () => {
      apply(insets);
      render(
        <Screen
          title="Library"
          action={
            <Button variant="quiet" data-testid="back-handle">
              ‹ Library
            </Button>
          }
        >
          <p>rows</p>
        </Screen>,
      );

      expectInside(host.querySelector('h1')!, insets, 'title');
      expectInside(host.querySelector('[data-testid="back-handle"]')!, insets, 'back handle');
    });

    it('gives the back handle a target worth aiming at', () => {
      // It was size="sm" — 32px tall, on the control you reach for to leave, and
      // the one sitting nearest whichever edge the hardware intrudes on.
      apply(insets);
      render(
        <Screen
          title="Practice"
          action={
            <Button variant="quiet" data-testid="back-handle">
              Library
            </Button>
          }
        >
          <p>rows</p>
        </Screen>,
      );

      const r = box(host.querySelector('[data-testid="back-handle"]')!);
      expect(r.height).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(r.width).toBeGreaterThanOrEqual(MIN_TARGET);
    });

    it('would not meet that target at the small size', () => {
      // Stated rather than implied: this is the size the handle used to be, and
      // the reason it may not go back. The practice rail's handle is the one
      // marked data-testid="back-handle" in PracticeScreen.
      apply(insets);
      render(
        <Screen
          title="Practice"
          action={
            <Button size="sm" data-testid="small">
              Library
            </Button>
          }
        >
          <p>rows</p>
        </Screen>,
      );

      expect(box(host.querySelector('[data-testid="small"]')!).height).toBeLessThan(MIN_TARGET);
    });

    it('keeps a panel of controls off the home indicator', () => {
      // Rail posture, not bottom-sheet: the `landscape:` variant keys off the
      // *window* aspect ratio, and the suite's window is landscape throughout,
      // so a Panel rendered inside a portrait-shaped box still gets rail
      // styling. Simulating a viewport with a box cannot change that — what it
      // can do is feed in each orientation's insets, which is the part these
      // assertions are about.
      apply(insets);
      render(
        <div style={{ display: 'flex', height: '100%', flexDirection: 'row' }}>
          <div style={{ flex: 1 }} />
          <Panel>
            <Button data-testid="start">Start</Button>
          </Panel>
        </div>,
      );

      expectInside(host.querySelector('[data-testid="start"]')!, insets, 'panel button');
    });

    it('keeps a head row that will not shrink inside the panel', () => {
      // The rail head is title + handle, marked shrink-0 so the controls stay
      // legible. Padding the rail by the inset without widening it took the
      // inset out of the content box instead, and the handle overflowed back
      // under the notch — caught on the live app, not by the case above, which
      // uses a child narrow enough to fit either way.
      apply(insets);
      render(
        <div style={{ display: 'flex', height: '100%', flexDirection: 'row' }}>
          <div style={{ flex: 1 }} />
          <Panel>
            <div className="flex items-center justify-between gap-2">
              <strong className="truncate">A Long Piece Title That Runs On</strong>
              <div className="flex shrink-0 items-center">
                <Button variant="quiet" data-testid="rail-handle">
                  Library
                </Button>
              </div>
            </div>
          </Panel>
        </div>,
      );

      expectInside(host.querySelector('[data-testid="rail-handle"]')!, insets, 'rail handle');
    });

    it('keeps the update offer inside the safe area', () => {
      apply(insets);
      updateAvailable(vi.fn());
      render(<UpdateBanner screen="shelf" />);

      const action = host.querySelector('[data-testid="update-action"]')!;
      const r = box(action);
      // Fixed positioning is relative to the window, not the simulated frame, so
      // assert against the window's own safe edges here.
      expect(r.bottom).toBeLessThanOrEqual(window.innerHeight - insets.bottom + 1);
      expect(r.height).toBeGreaterThanOrEqual(MIN_TARGET);
    });
  });
}

describe('with no insets at all', () => {
  const NONE = { width: 390, height: 844, top: 0, right: 0, bottom: 0, left: 0 };

  it('still lays out, so the tokens are a nudge and not a requirement', () => {
    // A desktop browser, or any device without a notch, reports zero — the
    // fallback in the token. Nothing may collapse or overflow because of it.
    apply(NONE);
    render(
      <Screen title="Library" action={<Button variant="quiet">‹ Back</Button>}>
        <p>rows</p>
      </Screen>,
    );

    expectInside(host.querySelector('h1')!, NONE, 'title');
    expect(box(host.querySelector('h1')!).height).toBeGreaterThan(0);
  });
});
