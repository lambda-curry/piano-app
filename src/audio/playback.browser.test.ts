// Playback has to stop when it is told to.
//
// It drives the cursor from its own timers, so anything it leaves running keeps
// moving the score after it should have stopped. That surfaced as the worst kind
// of bug: on a real phone, in wait mode, the music advanced on its own and the
// app looked like it had stopped listening to the player.
//
// Needs a real browser for AudioContext; there is nothing to schedule without one.

import { afterEach, describe, expect, it } from 'vitest';
import { Playback, type PlayableNote } from './playback';

const notes = (n: number): PlayableNote[] =>
  Array.from({ length: n }, (_, i) => ({ pitches: [60 + i], beat: i, duration: 1, index: i }));

let playback: Playback;
afterEach(() => playback?.stop());

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('stopping', () => {
  it('reports whether it is playing', async () => {
    playback = new Playback();
    expect(playback.playing).toBe(false);

    playback.play(notes(8), 240, () => {});
    expect(playback.playing).toBe(true);

    playback.stop();
    expect(playback.playing).toBe(false);
  });

  it('moves the cursor while it plays', async () => {
    playback = new Playback();
    const seen: number[] = [];
    // 480bpm: eight quarter notes in a second, so this stays quick.
    playback.play(notes(8), 480, (i) => seen.push(i));

    await settle(500);
    expect(seen.length).toBeGreaterThan(1);
    expect(seen[0]).toBe(0);
  });

  it('stops moving the cursor once stopped', async () => {
    playback = new Playback();
    const seen: number[] = [];
    playback.play(notes(40), 240, (i) => seen.push(i));

    await settle(200);
    playback.stop();
    const atStop = seen.length;

    // The bug: pending timers kept firing and kept advancing the score.
    await settle(600);
    expect(seen.length).toBe(atStop);
  });

  it('does not let an old run leak into a new one', async () => {
    playback = new Playback();
    const first: number[] = [];
    playback.play(notes(40), 240, (i) => first.push(i));

    await settle(150);
    // Starting again must cancel what was already scheduled, not run both.
    playback.play(notes(4), 480, () => {});
    const atSwitch = first.length;

    await settle(500);
    expect(first.length).toBe(atSwitch);
  });
});
