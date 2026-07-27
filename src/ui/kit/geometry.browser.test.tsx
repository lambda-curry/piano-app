// Geometry, at the size the app is actually read at.
//
// The viewport here is an iPhone in landscape, propped on a music desk. That
// matters: at a desktop size every one of these assertions passes trivially,
// which is exactly how a rail that pushed its Start button off a phone screen
// survived review.
//
// These check reach and fit, not appearance — a screenshot test would fail on
// every deliberate change, and these only fail when something becomes unusable.

import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Button } from './Button';
import { Segmented } from './Segmented';
import { Panel } from './Panel';
import { applyTheme } from '../../design/theme';
import '../../design/app.css';

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  applyTheme('music-desk');
  document.documentElement.removeAttribute('data-distance');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

// Each case measures a fresh tree; leftovers would stack and change the layout
// the next one is asserting about.
afterEach(() => {
  root.unmount();
  host.remove();
});

/** Mount synchronously — a measurement needs the layout to exist already. */
const render = (ui: ReactNode) => flushSync(() => root.render(ui));

const buttons = () => [...host.querySelectorAll('button')];
const named = (label: string) =>
  buttons().find((b) => b.textContent?.trim() === label) as HTMLElement;
const group = (label: string) =>
  host.querySelector(`[role="group"][aria-label="${label}"]`) as HTMLElement;

/** The smallest square anyone can reliably hit without looking. */
const MIN_TARGET = 44;

describe('touch targets', () => {
  it('gives a button a reachable height in the hand', () => {
    render(<Button>Add to shelf</Button>);
    expect(named('Add to shelf').getBoundingClientRect().height).toBeGreaterThanOrEqual(MIN_TARGET);
  });

  it('grows the same button when it moves to the music desk', () => {
    // Hands come off the keys to reach it, and it's twice as far away.
    render(
      <div data-distance="propped">
        <Button>Start</Button>
      </div>,
    );
    expect(named('Start').getBoundingClientRect().height).toBeGreaterThanOrEqual(56);
  });

  it('keeps every option in a picker reachable', () => {
    render(
      <Segmented
        label="Hands"
        value="right"
        onChange={() => {}}
        options={[
          { value: 'right', label: 'Right hand' },
          { value: 'left', label: 'Left hand' },
          { value: 'both', label: 'Both hands' },
        ]}
      />,
    );
    expect(buttons()).toHaveLength(3);
    for (const b of buttons()) {
      expect(b.getBoundingClientRect().height).toBeGreaterThanOrEqual(MIN_TARGET);
    }
  });
});

describe('the practice rail', () => {
  /** Everything the setup panel carries, at its most crowded. */
  const FullRail = () => (
    <div data-distance="propped" className="flex h-screen flex-row">
      <div className="flex-1" />
      <Panel>
        <Segmented
          label="Mode"
          className="landscape:flex-col"
          value="wait"
          onChange={() => {}}
          options={[
            { value: 'wait', label: 'Wait for me' },
            { value: 'tempo', label: 'Keep tempo' },
          ]}
        />
        <Segmented
          label="Tempo"
          value={0}
          onChange={() => {}}
          options={[44, 57, 70, 88].map((t, i) => ({ value: i, label: String(t) }))}
        />
        <Segmented
          label="Hands"
          className="landscape:flex-col"
          value="right"
          onChange={() => {}}
          options={[
            { value: 'right', label: 'Right hand' },
            { value: 'left', label: 'Left hand' },
            { value: 'both', label: 'Both hands' },
          ]}
        />
        <Button variant="primary">Start</Button>
      </Panel>
    </div>
  );

  it('can scroll to the start button when the rail is too tall for the screen', () => {
    // The bug this exists for: `justify-content: center` clipped content taller
    // than the rail at *both* ends and the overflow could not be scrolled to, so
    // Start was simply gone. Below the fold is fine; unreachable is not.
    render(<FullRail />);
    const rail = host.querySelector('.landscape\\:w-59') as HTMLElement;
    rail.scrollTop = rail.scrollHeight;

    const box = named('Start').getBoundingClientRect();
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
    expect(box.top).toBeGreaterThanOrEqual(0);
  });

  it('never clips the top of the rail out of reach', () => {
    // `safe center` is what makes this true: plain centring pushes the first
    // control above the scroll origin, where nothing can bring it back.
    render(<FullRail />);
    const rail = host.querySelector('.landscape\\:w-59') as HTMLElement;
    rail.scrollTop = 0;

    const first = group('Mode').getBoundingClientRect();
    expect(first.top).toBeGreaterThanOrEqual(rail.getBoundingClientRect().top - 1);
  });

  it('keeps the tempo ladder on one line', () => {
    // Four rungs stacked push Start off the bottom; four rungs that overflow
    // horizontally hide the fastest one, which is the one you're aiming for.
    render(<FullRail />);
    const ladder = group('Tempo');

    expect(ladder.scrollWidth).toBeLessThanOrEqual(ladder.clientWidth + 1);
    expect(ladder.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
  });

  it('does not push the score off the side', () => {
    render(<FullRail />);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });
});
