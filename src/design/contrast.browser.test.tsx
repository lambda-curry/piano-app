// Contrast invariants, checked in a real browser.
//
// Two bugs got this far by being invisible to everything except looking: the
// "known" mark was ink on dark wood and simply didn't render, and the floating
// control bar was room-coloured, which in Daylight is within a hair of the paper
// it floats on. Both were caught by eye, late, and neither would fail a unit
// test or a type check.
//
// These assert relationships rather than values, so retheming is free and only
// an actually-unreadable pairing fails.

import { beforeEach, describe, expect, it } from 'vitest';
import { applyTheme, THEMES } from './theme';
import './app.css';

/** Relative luminance per WCAG, from a computed `rgb()` string. */
function luminance(colour: string): number {
  const [r, g, b] = colour
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map(Number);
  const channel = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Resolve a token to the literal colour the browser computes for it. */
function token(name: string): string {
  const probe = document.createElement('div');
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}

describe.each(THEMES.map((t) => t.id))('%s', (theme) => {
  beforeEach(() => applyTheme(theme));

  it('renders body text legibly on its own surface', () => {
    expect(ratio(token('--room-ink'), token('--room'))).toBeGreaterThanOrEqual(4.5);
  });

  it('renders notation legibly on paper', () => {
    expect(ratio(token('--paper-ink'), token('--paper'))).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps muted text readable rather than merely present', () => {
    expect(ratio(token('--room-ink-muted'), token('--room'))).toBeGreaterThanOrEqual(3);
  });

  it('separates the floating controls from the score they sit on', () => {
    // The Daylight bug: a control bar the same value as the paper under it has
    // no edge at all, and reads as text floating on the music.
    expect(ratio(token('--chrome'), token('--paper'))).toBeGreaterThanOrEqual(3);
  });

  it('labels the controls legibly against the bar', () => {
    expect(ratio(token('--chrome-ink'), token('--chrome'))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['known', 'worked', 'fumbled', 'unplayed'])('shows the %s mark against paper', (mark) => {
    // Every mark is ink on paper. The one that broke was checked against the
    // dark surround instead, where it was invisible.
    expect(ratio(token(`--mark-${mark}`), token('--paper'))).toBeGreaterThanOrEqual(1.6);
  });

  it('tells a fumble apart from a repair', () => {
    // These two carry the whole distinction between a mistake left standing and
    // one gone back to and fixed. If they read alike the score says nothing.
    expect(ratio(token('--mark-fumbled'), token('--mark-worked'))).toBeGreaterThanOrEqual(1.4);
  });

  it('makes the accent usable as a button, not only as a highlight', () => {
    expect(ratio(token('--accent-ink'), token('--accent'))).toBeGreaterThanOrEqual(4.5);
  });
});
