// The update offer, as actually rendered.
//
// update.test.ts covers the policy; this covers the wiring — that the component
// asks the policy at all, and that the answer reaches the DOM. A banner that
// appears over a practice screen is the failure this whole change exists to
// prevent, and it is a rendering question, not a logic one.

import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdateBanner } from './UpdateBanner';
import { resetUpdateState, updateAvailable } from '../pwa/update';
import { applyTheme } from '../design/theme';
import '../design/app.css';

let host: HTMLElement;
let root: Root;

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
  resetUpdateState();
});

const render = (ui: ReactNode) => flushSync(() => root.render(ui));
const banner = () => host.querySelector('[data-testid="update-action"]') as HTMLElement | null;

describe('the update offer', () => {
  it('shows nothing when no update is waiting', () => {
    render(<UpdateBanner screen="shelf" />);
    expect(host.textContent).toBe('');
  });

  it('offers itself on the shelf once one is waiting', () => {
    updateAvailable(vi.fn());
    render(<UpdateBanner screen="shelf" />);

    expect(host.textContent).toContain('Update available');
    expect(banner()).toBeTruthy();
  });

  it('stays hidden during practice, however ready it is', () => {
    // The one that matters: taking the update reloads, and a reload mid-take
    // loses the take.
    updateAvailable(vi.fn());
    render(<UpdateBanner screen="practice" />);

    expect(host.textContent).toBe('');
    expect(banner()).toBeNull();
  });

  it('appears once practice is left, without the update arriving again', () => {
    updateAvailable(vi.fn());
    render(<UpdateBanner screen="practice" />);
    expect(host.textContent).toBe('');

    render(<UpdateBanner screen="shelf" />);
    expect(host.textContent).toContain('Update available');
  });

  it('applies the update only when tapped', () => {
    const apply = vi.fn();
    updateAvailable(apply);
    render(<UpdateBanner screen="shelf" />);

    expect(apply).not.toHaveBeenCalled();
    banner()!.click();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('sits clear of the bottom edge, over whatever is behind it', () => {
    updateAvailable(vi.fn());
    render(<UpdateBanner screen="shelf" />);

    const box = host.firstElementChild as HTMLElement;
    const style = getComputedStyle(box);
    // Fixed, so appearing cannot reflow a screen that is mid-layout.
    expect(style.position).toBe('fixed');
    expect(box.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
  });
});
