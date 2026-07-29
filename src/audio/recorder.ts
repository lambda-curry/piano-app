// Dev-only capture of a real practice session.
//
// Every detector bug so far has been found against synthesised audio — a clean
// decaying harmonic stack that a real keyboard through a phone mic is nothing
// like. Room reflections, key noise, sustain blur and the mic's own AGC-free
// response all change the signal in ways worth tuning against directly.
//
// Audio streams to the dev server as it is captured rather than being uploaded
// in one go at the end. A single request at Finish means one failure — a dev
// server restarting on a file change, a backgrounded tab, a force quit — throws
// away a take the player has to perform again. Streaming also means a session
// that stalls and gets abandoned is still on disk, and those are exactly the
// sessions worth studying.

export interface RecordedEvent {
  /** Milliseconds from the start of the recording. */
  atMs: number;
  kind: 'detected' | 'advanced' | 'wrong' | 'expected' | 'gate' | 'level';
  pitch?: number;
  /** For 'advanced': the step the cursor moved to. */
  step?: number;
  /** For 'gate': whether it opened or closed. For 'level': the RMS. */
  value?: number;
}

export interface SessionMeta {
  sessionId: string;
  pieceId: string;
  hand: string;
  mode: string;
  sampleRate: number;
  startedAt: string;
  /** Short git SHA of the build that produced this recording. */
  buildId: string;
  /** The expected timeline, so replay knows ground truth. */
  steps: { index: number; pitches: number[]; beat: number }[];
  events: RecordedEvent[];
}

/** How often buffered audio is pushed to the server. */
const FLUSH_MS = 2000;

export class SessionRecorder {
  private pending: Float32Array[] = [];
  private events: RecordedEvent[] = [];
  private started = 0;
  private active = false;
  private timer: number | null = null;
  private sessionId = '';
  private uploadedSamples = 0;
  private failures = 0;
  private inFlight: Promise<void> = Promise.resolve();

  /** Latest human-readable state, for display. */
  status = '';

  /**
   * Round-trips a tiny chunk to prove the phone can actually reach the dev
   * server, without spending a take to find out. A stale cached build or an
   * unreachable server both look identical from the player's side — silence —
   * so this makes the difference visible before playing rather than after.
   */
  static async testConnection(): Promise<string> {
    const id = `probe-${Date.now().toString(36)}`;
    try {
      const probe = new Int16Array(256);
      const chunk = await fetch(`/__record/chunk?id=${id}&rate=22050`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: probe.buffer as ArrayBuffer,
      });
      if (!chunk.ok) throw new Error(`chunk HTTP ${chunk.status}`);

      const done = await fetch(`/__record/finish?id=${id}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          pieceId: 'connection-probe',
          sampleRate: 22050,
          steps: [],
          events: [],
        }),
      });
      if (!done.ok) throw new Error(`finish HTTP ${done.status}`);

      return '✓ Connected — recordings will reach the dev machine';
    } catch (err) {
      return `✗ Cannot reach dev server (${err instanceof Error ? err.message : String(err)}) — try a hard reload`;
    }
  }

  start(sampleRate: number): void {
    this.pending = [];
    this.events = [];
    this.started = performance.now();
    this.active = true;
    this.uploadedSamples = 0;
    this.failures = 0;
    this.sessionId = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    this.status = 'recording…';

    this.timer = window.setInterval(() => void this.flush(sampleRate), FLUSH_MS);
  }

  get recording(): boolean {
    return this.active;
  }

  get id(): string {
    return this.sessionId;
  }

  addAudio(samples: Float32Array): void {
    if (this.active) this.pending.push(new Float32Array(samples));
  }

  addEvent(kind: RecordedEvent['kind'], pitch?: number, step?: number, value?: number): void {
    if (!this.active) return;
    this.events.push({
      atMs: Math.round(performance.now() - this.started),
      kind,
      pitch,
      step,
      value,
    });
  }

  private drain(): Int16Array {
    const total = this.pending.reduce((n, c) => n + c.length, 0);
    const out = new Int16Array(total);
    let at = 0;
    for (const chunk of this.pending) {
      for (let i = 0; i < chunk.length; i++) {
        out[at++] = Math.max(-1, Math.min(1, chunk[i])) * 0x7fff;
      }
    }
    this.pending = [];
    return out;
  }

  /** Serialised so chunks always append in order. */
  private flush(sampleRate: number): Promise<void> {
    if (!this.pending.length) return this.inFlight;

    const pcm = this.drain();
    this.inFlight = this.inFlight.then(async () => {
      try {
        const res = await fetch(`/__record/chunk?id=${this.sessionId}&rate=${sampleRate}`, {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: pcm.buffer as ArrayBuffer,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        this.uploadedSamples += pcm.length;
        this.status = `recording… ${(this.uploadedSamples / sampleRate).toFixed(0)}s saved`;
      } catch (err) {
        // Put it back so the next flush retries rather than dropping audio.
        this.pending.unshift(Float32Array.from(pcm, (v) => v / 0x7fff));
        this.failures++;
        this.status = `recording… (${this.failures} upload retries)`;
        console.warn('[record] chunk failed', err);
      }
    });

    return this.inFlight;
  }

  /** Flush the tail and write the sidecar metadata. Returns a status string. */
  async finish(meta: Omit<SessionMeta, 'events' | 'sessionId'>): Promise<string> {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.active = false;

    await this.flush(meta.sampleRate);
    await this.inFlight;

    const full: SessionMeta = { ...meta, sessionId: this.sessionId, events: this.events };

    try {
      const res = await fetch(`/__record/finish?id=${this.sessionId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(full, null, 2),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { name, seconds } = (await res.json()) as { name: string; seconds: number };
      this.status = `Saved ${seconds}s → ${name}`;
      return this.status;
    } catch (err) {
      this.status = `Saved audio, but metadata failed: ${err instanceof Error ? err.message : String(err)}`;
      return this.status;
    }
  }
}
