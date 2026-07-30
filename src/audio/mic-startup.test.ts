// Starting the microphone always ends in something.
//
// The reported failure: an installed iPhone PWA entered practice, showed
// "Starting microphone…" and stayed there. Not denied, not an error — pending,
// with nothing to press and nothing to read.
//
// The cause was ordering. The AudioContext was created *after* awaiting
// getUserMedia, so by the time resume() ran the user activation from the tap
// had been spent, and on a standalone iOS install resume() simply never
// settled. A Safari tab is more forgiving about that, which is why it only
// appeared once the app was installed.
//
// These stub the platform rather than the module under test: a fake
// getUserMedia and a fake AudioContext whose promises are resolved by hand, so
// "pending" is a state a test can actually hold a program in.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Mic, MicTimeout, type MicStep } from './mic';

/** A promise whose settlement the test controls. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const track = () => ({ stop: vi.fn() });

class FakeAudioContext {
  state = 'suspended';
  currentTime = 0;
  destination = {};
  audioWorklet = { addModule: vi.fn(() => FakeAudioContext.worklet.promise) };
  resume = vi.fn(() => {
    this.state = 'running';
    return FakeAudioContext.resumed.promise;
  });
  close = vi.fn(() => {
    this.state = 'closed';
    return Promise.resolve();
  });
  createMediaStreamSource = vi.fn(() => ({ connect: (n: unknown) => n }));
  createBiquadFilter = vi.fn(() => ({
    type: '',
    frequency: { value: 0 },
    Q: { value: 0 },
    connect: (n: unknown) => n,
  }));
  createGain = vi.fn(() => ({ gain: { value: 0 }, connect: (n: unknown) => n }));

  /** Shared so a test can settle them without holding the instance. */
  static resumed = deferred<void>();
  static worklet = deferred<void>();
  static created = 0;
  /** Order of platform calls, which is the whole point of the fix. */
  static order: string[] = [];

  constructor() {
    FakeAudioContext.created++;
    FakeAudioContext.order.push('context');
  }
}

let getUserMedia: ReturnType<typeof vi.fn>;
let stream: { getTracks: () => ReturnType<typeof track>[] };

beforeEach(() => {
  vi.useFakeTimers();
  FakeAudioContext.resumed = deferred<void>();
  FakeAudioContext.worklet = deferred<void>();
  FakeAudioContext.created = 0;
  FakeAudioContext.order = [];

  stream = { getTracks: () => [track()] };
  getUserMedia = vi.fn(() => {
    FakeAudioContext.order.push('getUserMedia');
    return Promise.resolve(stream);
  });

  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = { onmessage: null };
      connect = (n: unknown) => n;
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Let queued microtasks run without advancing the clock. */
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('starting up', () => {
  it('creates and resumes the audio context before asking for permission', async () => {
    // The fix, stated as an ordering assertion. Both need the activation from
    // the tap, and awaiting the permission prompt spends it.
    const mic = new Mic(2048);
    const started = mic.start();
    await settle();

    // The order is the fix. Built the other way round, resume() runs after the
    // activation has been spent and never settles on a standalone iOS install.
    expect(FakeAudioContext.order).toEqual(['context', 'getUserMedia']);

    FakeAudioContext.resumed.resolve();
    FakeAudioContext.worklet.resolve();
    await started;
  });

  it('reports each step as it becomes the one being waited on', async () => {
    const steps: MicStep[] = [];
    const mic = new Mic(2048);
    const started = mic.start((s) => steps.push(s));
    await settle();

    expect(steps).toEqual(['permission', 'initialising']);
    FakeAudioContext.resumed.resolve();
    FakeAudioContext.worklet.resolve();
    await started;
  });

  it('succeeds once permission and the audio graph are both in', async () => {
    const mic = new Mic(2048);
    const started = mic.start();
    await settle();
    FakeAudioContext.resumed.resolve();
    FakeAudioContext.worklet.resolve();

    await expect(started).resolves.toBeUndefined();
  });
});

describe('when it does not come back', () => {
  it('gives up on a permission prompt that is never answered', async () => {
    // Pending, not refused: no dialog, no rejection, nothing. This is the state
    // the phone was actually in.
    getUserMedia.mockReturnValue(new Promise(() => {}));
    const mic = new Mic(2048);
    const started = mic.start();
    const assertion = expect(started).rejects.toBeInstanceOf(MicTimeout);

    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
  });

  it('gives up on an audio context that never resumes', async () => {
    // The exact iOS failure: permission granted, resume() pending forever.
    const mic = new Mic(2048);
    const started = mic.start();
    await settle();
    // resumed is deliberately left unsettled.
    const assertion = expect(started).rejects.toMatchObject({ step: 'initialising' });

    await vi.advanceTimersByTimeAsync(8_000);
    await assertion;
  });

  it('gives up on a worklet that never loads', async () => {
    const mic = new Mic(2048);
    const started = mic.start();
    await settle();
    FakeAudioContext.resumed.resolve();
    const assertion = expect(started).rejects.toMatchObject({ step: 'initialising' });

    await vi.advanceTimersByTimeAsync(8_000);
    await assertion;
  });

  it('names which step ran out, so the message can be specific', async () => {
    getUserMedia.mockReturnValue(new Promise(() => {}));
    const mic = new Mic(2048);
    const started = mic.start();
    const assertion = expect(started).rejects.toMatchObject({ step: 'permission' });

    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
  });
});

describe('when it is refused', () => {
  it('surfaces the refusal rather than waiting', async () => {
    getUserMedia.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    const mic = new Mic(2048);

    await expect(mic.start()).rejects.toMatchObject({ name: 'NotAllowedError' });
  });

  it('does not leave a context behind for the next attempt to inherit', async () => {
    getUserMedia.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    const mic = new Mic(2048);
    await mic.start().catch(() => {});

    await mic.stop();
    await settle();
    // stop() is what the session calls before retrying; after it there is
    // nothing half-open.
    expect(mic.sampleRate).toBe(0);
  });
});

describe('retrying', () => {
  it('starts from a fresh context and a fresh stream', async () => {
    // A retry that reuses the failed attempt's context inherits the failure it
    // was meant to escape.
    getUserMedia.mockReturnValue(new Promise(() => {}));
    const mic = new Mic(2048);
    const first = mic.start();
    const firstFails = expect(first).rejects.toBeInstanceOf(MicTimeout);
    await vi.advanceTimersByTimeAsync(30_000);
    await firstFails;

    await mic.stop();
    expect(FakeAudioContext.created).toBe(1);

    // Second attempt: permission answers this time.
    FakeAudioContext.resumed = deferred<void>();
    FakeAudioContext.worklet = deferred<void>();
    getUserMedia.mockReturnValue(Promise.resolve(stream));

    const second = mic.start();
    await settle();
    FakeAudioContext.resumed.resolve();
    FakeAudioContext.worklet.resolve();

    await expect(second).resolves.toBeUndefined();
    expect(FakeAudioContext.created).toBe(2);
  });

  it('stops the tracks of a stream it is abandoning', async () => {
    const stopped = track();
    stream = { getTracks: () => [stopped] };
    getUserMedia.mockReturnValue(Promise.resolve(stream));

    const mic = new Mic(2048);
    const started = mic.start();
    await settle();
    FakeAudioContext.resumed.resolve();
    FakeAudioContext.worklet.resolve();
    await started;

    await mic.stop();
    // Or the phone keeps showing the recording indicator after a failed take.
    expect(stopped.stop).toHaveBeenCalled();
  });
});
