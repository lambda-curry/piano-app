// Hearing the piece.
//
// Synthesised from the timeline the app already has rather than shipped as
// audio: the notes, their beats and their durations are exactly what practice is
// graded against, so playback and grading can never disagree about what the
// piece is. It also keeps the app offline and small — a sampled piano is
// megabytes, and this is a few hundred bytes of oscillator.
//
// It will not be mistaken for a real piano. It does not need to be. The question
// it answers is "how does this go", which a clear tone answers as well as a
// beautiful one, and better than a wrong one.

import { midiToFreq } from './lite';

export interface PlayableNote {
  pitches: number[];
  /** Quarter notes from the start of the piece. */
  beat: number;
  /** Quarter notes until the next note. */
  duration: number;
  /** Timeline position, so the cursor can follow. */
  index: number;
}

/** Longest a note rings, however long it is written. */
const MAX_RING = 2.4;

export class Playback {
  private ctx: AudioContext | null = null;
  private stopped = true;
  private timers: number[] = [];
  /**
   * Playback is routed through a media element rather than straight out.
   *
   * iOS silences Web Audio when the ring/silent switch is off, while leaving
   * media elements audible — which is why a phone with the switch on plays
   * YouTube fine and this not at all. Nothing in the page can see it: the
   * context reports `running`, the clock advances, every note is scheduled, and
   * the sound goes nowhere. Feeding the graph into an <audio> element puts it on
   * the channel that ignores the switch.
   */
  private sink: HTMLAudioElement | null = null;

  get playing(): boolean {
    return !this.stopped;
  }

  /**
   * Play from `from` onward.
   *
   * `onStep` fires as each note sounds so the cursor can move with it — hearing
   * a piece while watching where you are on the page is most of the value, and
   * is the thing a recording could never do.
   */
  play(notes: PlayableNote[], tempo: number, onStep: (index: number) => void, from = 0): void {
    this.stop();
    this.stopped = false;

    const ctx = new AudioContext();
    this.ctx = ctx;

    let out: AudioNode = ctx.destination;
    if (typeof ctx.createMediaStreamDestination === 'function') {
      const stream = ctx.createMediaStreamDestination();
      const el = new Audio();
      el.srcObject = stream.stream;
      // Required on iOS, which otherwise takes the stream full-screen. Typed on
      // HTMLVideoElement only, though Safari honours it on audio too.
      (el as HTMLMediaElement & { playsInline?: boolean }).playsInline = true;
      // Same gesture as the tap that got here, so this is allowed to start.
      void el.play().catch(() => {});
      this.sink = el;
      out = stream;
    }

    // iOS starts a new context suspended, and its clock does not advance until
    // it is resumed — so every note gets scheduled for a moment that never
    // arrives. The cursor still moved, because that runs on wall clock, which
    // makes the failure look like "nothing happened" rather than "no audio".
    // Safe to call anywhere: on a platform that autostarts, this is a no-op.
    void ctx.resume().catch(() => {});

    const perBeat = 60 / Math.max(tempo, 1);
    const audible = notes.filter((n) => n.pitches.length && n.beat >= from);
    if (!audible.length) {
      this.stop();
      return;
    }

    const zero = audible[0].beat;
    const startAt = ctx.currentTime + 0.08;

    for (const note of audible) {
      const at = startAt + (note.beat - zero) * perBeat;
      const ring = Math.min(MAX_RING, Math.max(0.25, note.duration * perBeat * 0.95));
      for (const pitch of note.pitches) this.strike(ctx, out, midiToFreq(pitch), at, ring);

      // Driven by wall clock rather than audio time: the cursor is a visual
      // affordance, and being a frame out matters far less than being simple.
      const delayMs = (at - ctx.currentTime) * 1000;
      this.timers.push(window.setTimeout(() => onStep(note.index), Math.max(0, delayMs)));
    }

    const last = audible[audible.length - 1];
    const endMs = ((last.beat - zero) * perBeat + MAX_RING) * 1000;
    this.timers.push(window.setTimeout(() => this.stop(), endMs));
  }

  stop(): void {
    this.stopped = true;
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    if (this.sink) {
      this.sink.pause();
      this.sink.srcObject = null;
      this.sink = null;
    }
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  /**
   * One note.
   *
   * A fundamental plus a quieter octave and twelfth, which is roughly what makes
   * a struck string sound struck rather than electronic, and a fast attack with a
   * long exponential decay so repeated notes stay distinct.
   */
  private strike(ctx: AudioContext, out: AudioNode, freq: number, at: number, ring: number): void {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.22, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + ring);
    gain.connect(out);

    for (const [ratio, level] of [
      [1, 1],
      [2, 0.32],
      [3, 0.12],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * ratio, at);

      const part = ctx.createGain();
      part.gain.setValueAtTime(level, at);
      osc.connect(part).connect(gain);

      osc.start(at);
      osc.stop(at + ring + 0.05);
    }
  }
}
