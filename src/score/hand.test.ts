import { describe, expect, it } from 'vitest';
import { forHand, type ScoreTimeline } from './model';

// Ode to Joy's opening: a right-hand melody note over a left-hand bass note.
// Requiring both is exactly what stalls a hands-separate practice run.
const timeline = (): ScoreTimeline => ({
  steps: [
    {
      index: 0,
      pitches: [48, 64],
      hands: ['left', 'right'],
      beat: 0,
      duration: 1,
      measure: 1,
      isRest: false,
    },
    { index: 1, pitches: [64], hands: ['right'], beat: 1, duration: 1, measure: 1, isRest: false },
    { index: 2, pitches: [48], hands: ['left'], beat: 2, duration: 1, measure: 1, isRest: false },
    { index: 3, pitches: [], hands: [], beat: 3, duration: 1, measure: 1, isRest: true },
  ],
  expectedPitches: new Set([48, 64]),
  totalBeats: 4,
  tempo: 88,
});

describe('hand filtering', () => {
  it('keeps only right-hand pitches', () => {
    const t = forHand(timeline(), 'right');
    expect(t.steps[0].pitches).toEqual([64]);
    expect(t.steps[1].pitches).toEqual([64]);
    // A left-hand-only step becomes a rest, so the matcher skips it rather
    // than waiting for a note that will never be played.
    expect(t.steps[2].pitches).toEqual([]);
    expect(t.steps[2].isRest).toBe(true);
  });

  it('keeps only left-hand pitches', () => {
    const t = forHand(timeline(), 'left');
    expect(t.steps[0].pitches).toEqual([48]);
    expect(t.steps[1].isRest).toBe(true);
    expect(t.steps[2].pitches).toEqual([48]);
  });

  it('passes both hands through untouched', () => {
    const t = forHand(timeline(), 'both');
    expect(t.steps[0].pitches).toEqual([48, 64]);
  });

  it('narrows the detection filter to the chosen hand', () => {
    expect([...forHand(timeline(), 'right').expectedPitches]).toEqual([64]);
    expect([...forHand(timeline(), 'left').expectedPitches]).toEqual([48]);
  });

  it('preserves step indices so the visual cursor stays aligned', () => {
    const t = forHand(timeline(), 'right');
    expect(t.steps.map((s) => s.index)).toEqual([0, 1, 2, 3]);
  });
});
