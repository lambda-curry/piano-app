// Mic capture into a rolling buffer at the model's native 22050 Hz.
//
// Requesting the rate on the AudioContext lets the browser resample in native
// code, which is both faster and cleaner than doing it in JS. Chrome honours
// arbitrary rates; if a device refuses, sampleRate reports what it actually gave
// us so the caller can react rather than silently analysing wrong-rate audio.

import { AUDIO_SAMPLE_RATE } from './constants';

/** Why the microphone is unreachable before we even ask for it. */
export type MicBlock = 'insecure' | 'unsupported';

/** Which step of starting up was still pending when time ran out. */
export type MicStep = 'permission' | 'initialising';

export class MicTimeout extends Error {
  constructor(readonly step: MicStep) {
    super(`microphone timed out while ${step}`);
    this.name = 'MicTimeout';
  }
}

/**
 * How long each step may take before it is treated as hung.
 *
 * Permission is generous because a person is in the loop: iOS shows a prompt and
 * someone has to read it. The rest has no human in it — a context that has not
 * resumed and a worklet that has not loaded within a few seconds are not slow,
 * they are stuck, and on an installed iPhone they stayed stuck forever behind
 * "Starting microphone…".
 */
const PERMISSION_TIMEOUT_MS = 30_000;
const INIT_TIMEOUT_MS = 8_000;

/** Reject if the promise has not settled in time; never leaves a dangling timer. */
function withTimeout<T>(promise: Promise<T>, ms: number, step: MicStep): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new MicTimeout(step)), ms);
    }),
  ]).finally(() => clearTimeout(timer)) as Promise<T>;
}

export class MicUnavailable extends Error {
  constructor(readonly reason: MicBlock) {
    super(`microphone unavailable: ${reason}`);
    this.name = 'MicUnavailable';
  }
}

/**
 * Whether the microphone can be asked for at all, checked before asking.
 *
 * `navigator.mediaDevices` is simply absent in two cases, and reading
 * `.getUserMedia` off it throws "undefined is not an object" — which is what a
 * player actually saw after pressing Start. It is not a permission problem and
 * no amount of allowing the mic fixes it:
 *
 *   - the page isn't in a secure context, so the API is withheld;
 *   - the page is in an embedded browser. Tapping a shared link from a
 *     messaging app opens a webview, and several of them expose no microphone
 *     at all. This is the likely one, because the app is shared as a link.
 *
 * Both are recoverable by the player, but only if told which it is.
 */
export function micBlocked(): MicBlock | null {
  // Typed optional deliberately: the DOM lib declares mediaDevices as always
  // present, which is the very assumption that put a TypeError on screen.
  const media = (navigator as Navigator & { mediaDevices?: MediaDevices }).mediaDevices;
  if (typeof media?.getUserMedia === 'function') return null;
  return window.isSecureContext ? 'unsupported' : 'insecure';
}

/**
 * What the player can do about it, in their own words.
 *
 * Written for someone who was handed a link and pressed a button — no jargon,
 * and it names the actual gesture, because "open in your browser" is not
 * obvious when you believe you are already in one.
 */
export function micHelp(reason: MicBlock): string {
  return reason === 'insecure'
    ? 'This page has to be opened over a secure (https://) link before it can listen. Ask for the link again and open that one.'
    : "This browser can't reach the microphone, so it can't hear you play. Links tapped inside another app — Messages, Mail, Facebook — often open in a cut-down browser that has no microphone. Open it in Safari or Chrome instead: tap the ••• or compass button at the edge of the screen and choose “Open in browser”.";
}

export class Mic {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private ring: Float32Array;
  private writeIdx = 0;
  private filled = 0;
  private resamplePos = 0;
  private resampleTail = 0;
  private written = 0;
  private highpass: BiquadFilterNode | null = null;

  /** Cutoff for the rumble filter; 0 disables it. */
  setHighpass(hz: number): void {
    if (this.highpass) this.highpass.frequency.value = hz;
  }

  /**
   * Receives every captured block, for dev-mode session recording. Taps the
   * post-filter signal — exactly what the detector sees — so a replay reproduces
   * the live run rather than an idealised version of it.
   */
  onCapture: ((samples: Float32Array) => void) | null = null;

  constructor(private readonly capacity: number) {
    this.ring = new Float32Array(capacity);
  }

  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 0;
  }

  /** True when the browser refused 22050 and we're resampling in JS. */
  get resampling(): boolean {
    return this.ctx !== null && this.ctx.sampleRate !== AUDIO_SAMPLE_RATE;
  }

  get hasFullBuffer(): boolean {
    return this.filled >= this.capacity;
  }

  /**
   * Whether at least `n` samples have been captured.
   *
   * Callers should ask for what they actually read, not for the whole ring. The
   * buffer is sized for Basic Pitch's two-second window, and waiting for it to
   * fill left the app deaf for the first ~2 seconds of every session — long
   * enough to swallow the opening note, after which the player is a note ahead
   * of the cursor and everything they play reads as wrong.
   */
  hasSamples(n: number): boolean {
    return this.filled >= n;
  }

  /**
   * Open the microphone.
   *
   * Order matters, and it is not the obvious one. The AudioContext is created
   * and resumed *before* the permission prompt, because both need the user
   * activation from the tap that got here — and awaiting getUserMedia spends it.
   * With the context created afterwards, resume() never settled in an installed
   * iPhone PWA and the screen sat on "Starting microphone…" indefinitely. A
   * Safari tab is more forgiving, which is exactly why this only showed up once
   * the app was installed.
   *
   * The worklet fetch starts here too rather than later: it is independent of
   * the permission answer, so there is no reason to serialise a network round
   * trip behind a human reading a dialog.
   */
  async start(onStep?: (step: MicStep) => void): Promise<void> {
    const blocked = micBlocked();
    if (blocked) throw new MicUnavailable(blocked);

    const ctx = new AudioContext({ sampleRate: AUDIO_SAMPLE_RATE });
    this.ctx = ctx;

    // iOS starts contexts suspended even when created inside a gesture handler,
    // and only a gesture may resume one. Kicked off now, awaited below.
    const resumed = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
    const worklet = ctx.audioWorklet.addModule('/capture-worklet.js');
    // Marked handled so that a permission refusal — which returns before either
    // of these — does not surface them as unhandled rejections. Awaiting them
    // below still throws.
    resumed.catch(() => {});
    worklet.catch(() => {});

    onStep?.('permission');
    this.stream = await withTimeout(
      navigator.mediaDevices.getUserMedia({
        audio: {
          // All three would fight a piano: AGC pumps dynamics, NS treats
          // sustained tones as noise, AEC can gate the signal entirely.
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      }),
      PERMISSION_TIMEOUT_MS,
      'permission',
    );

    onStep?.('initialising');
    await withTimeout(resumed, INIT_TIMEOUT_MS, 'initialising');
    await withTimeout(worklet, INIT_TIMEOUT_MS, 'initialising');

    const source = ctx.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(ctx, 'capture');
    node.port.onmessage = (e) => this.write(e.data as Float32Array);

    // Motors, HVAC and traffic live below the piano's useful range; a steep
    // high-pass removes that rumble before it can be mistaken for bass notes.
    // 60 Hz preserves C2 (65 Hz) and everything above it.
    this.highpass = this.ctx.createBiquadFilter();
    this.highpass.type = 'highpass';
    this.highpass.frequency.value = 60;
    this.highpass.Q.value = 0.7;

    const hp2 = this.ctx.createBiquadFilter();
    hp2.type = 'highpass';
    hp2.frequency.value = 60;
    hp2.Q.value = 0.7;

    source.connect(this.highpass).connect(hp2).connect(node);
    // Keep the graph pulling without routing mic audio back to the speakers.
    const silent = this.ctx.createGain();
    silent.gain.value = 0;
    node.connect(silent).connect(this.ctx.destination);
  }

  /**
   * Release everything, so a retry starts from nothing.
   *
   * A half-open attempt leaves a live track and a context that was never
   * resumed; starting again on top of those is how a retry inherits the failure
   * it was meant to escape. Ordered so the tracks stop — which is what turns the
   * recording indicator off — even if closing the context hangs.
   */
  async stop(): Promise<void> {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;

    const ctx = this.ctx;
    this.ctx = null;
    this.highpass = null;
    this.filled = 0;
    this.writeIdx = 0;
    this.written = 0;

    if (ctx && ctx.state !== 'closed') {
      // close() has been seen to hang on a context that never resumed; a stuck
      // teardown must not be able to block the retry that follows it.
      await Promise.race([ctx.close().catch(() => {}), new Promise((r) => setTimeout(r, 2_000))]);
    }
  }

  private write(chunk: Float32Array): void {
    if (!this.resampling) {
      this.push(chunk);
      return;
    }

    // iOS WebKit ignores the requested rate, so fall back to linear-interpolation
    // resampling. `resamplePos` carries the fractional read position across chunk
    // boundaries; without it every chunk edge would inject a click.
    const ratio = this.ctx!.sampleRate / AUDIO_SAMPLE_RATE;
    const out: number[] = [];
    let pos = this.resamplePos;

    while (pos < chunk.length) {
      const i = Math.floor(pos);
      const frac = pos - i;
      const a = i === 0 ? this.resampleTail : chunk[i - 1];
      const b = chunk[i];
      out.push(a + (b - a) * frac);
      pos += ratio;
    }

    this.resamplePos = pos - chunk.length;
    this.resampleTail = chunk[chunk.length - 1];
    this.push(Float32Array.from(out));
  }

  /**
   * Write captured audio directly, for an offline replay driving the real
   * listener over a recorded session. The live path goes through start().
   */
  feed(chunk: Float32Array): void {
    this.push(chunk);
  }

  private push(chunk: Float32Array): void {
    for (let i = 0; i < chunk.length; i++) {
      this.ring[this.writeIdx] = chunk[i];
      this.writeIdx = (this.writeIdx + 1) % this.capacity;
    }
    this.filled = Math.min(this.filled + chunk.length, this.capacity);
    this.written += chunk.length;
    this.onCapture?.(chunk);
  }

  /**
   * Total samples ever captured. Analysing the same audio twice pollutes the
   * spectral-flux history with zero-change frames, which drags the onset
   * threshold around, so callers use this to poll only on fresh audio.
   */
  get samplesWritten(): number {
    return this.written;
  }

  /** Most recent `n` samples, oldest first. */
  read(n = this.capacity): Float32Array {
    const out = new Float32Array(n);
    let idx = (this.writeIdx - n + this.capacity * 2) % this.capacity;
    for (let i = 0; i < n; i++) {
      out[i] = this.ring[idx];
      idx = (idx + 1) % this.capacity;
    }
    return out;
  }

  rms(): number {
    const s = this.read(Math.min(4096, this.capacity));
    let sum = 0;
    for (let i = 0; i < s.length; i++) sum += s[i] * s[i];
    return Math.sqrt(sum / s.length);
  }
}
