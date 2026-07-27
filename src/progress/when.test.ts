import { describe, expect, it } from 'vitest';
import { timeAgo } from './when';

const NOW = 1_700_000_000_000;
const ago = (ms: number) => timeAgo(NOW - ms, NOW);

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('how long ago', () => {
  it('says nothing when a piece has never been played', () => {
    expect(timeAgo(undefined, NOW)).toBeNull();
    expect(timeAgo(0, NOW)).toBeNull();
  });

  it('reads in the terms a person would use', () => {
    expect(ago(10 * SECOND)).toBe('just now');
    expect(ago(20 * MINUTE)).toBe('20 min ago');
    expect(ago(1 * HOUR)).toBe('an hour ago');
    expect(ago(5 * HOUR)).toBe('5 hours ago');
    expect(ago(1 * DAY)).toBe('yesterday');
    expect(ago(3 * DAY)).toBe('3 days ago');
    expect(ago(8 * DAY)).toBe('last week');
    expect(ago(20 * DAY)).toBe('2 weeks ago');
    expect(ago(60 * DAY)).toBe('2 months ago');
  });

  it('does not report a negative age from a clock that moved', () => {
    // Devices sleep, clocks adjust; a stored time can end up slightly ahead.
    expect(timeAgo(NOW + 5 * MINUTE, NOW)).toBe('just now');
  });
});
