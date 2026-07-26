// Dev-only capture of a real practice session.
//
// Every detector bug so far has been found against synthesised audio — a clean
// decaying harmonic stack that a real keyboard through a phone mic is nothing
// like. Room reflections, key noise, sustain blur and the mic's own AGC-free
// response all change the signal in ways worth tuning against directly.
//
// A session records three things: the raw audio, every note the detector
// reported, and the score it was played against. Together they replay
// deterministically offline, so a threshold change can be judged against real
// playing instead of a guess.

export interface RecordedEvent {
  /** Milliseconds from the start of the recording. */
  atMs: number;
  kind: 'detected' | 'advanced' | 'wrong' | 'expected';
  pitch?: number;
  /** For 'expected': the step the cursor moved to. */
  step?: number;
}

export interface SessionMeta {
  pieceId: string;
  hand: string;
  mode: string;
  sampleRate: number;
  startedAt: string;
  /** The expected timeline, so replay knows ground truth. */
  steps: { index: number; pitches: number[]; beat: number }[];
  events: RecordedEvent[];
}

export class SessionRecorder {
  private chunks: Float32Array[] = [];
  private events: RecordedEvent[] = [];
  private started = 0;
  private active = false;

  start(): void {
    this.chunks = [];
    this.events = [];
    this.started = performance.now();
    this.active = true;
  }

  get recording(): boolean {
    return this.active;
  }

  get durationMs(): number {
    return this.active ? performance.now() - this.started : 0;
  }

  /** Called with each block the mic captures. Copies, since the caller reuses buffers. */
  addAudio(samples: Float32Array): void {
    if (this.active) this.chunks.push(new Float32Array(samples));
  }

  addEvent(kind: RecordedEvent['kind'], pitch?: number, step?: number): void {
    if (!this.active) return;
    this.events.push({ atMs: Math.round(performance.now() - this.started), kind, pitch, step });
  }

  stop(): void {
    this.active = false;
  }

  private flatten(): Float32Array {
    const total = this.chunks.reduce((n, c) => n + c.length, 0);
    const out = new Float32Array(total);
    let at = 0;
    for (const c of this.chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }

  /** 16-bit PCM mono WAV — universally readable, and small enough to post. */
  toWav(sampleRate: number): Blob {
    const samples = this.flatten();
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);

    const ascii = (offset: number, text: string) => {
      for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };

    ascii(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    ascii(8, 'WAVE');
    ascii(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM header size
    view.setUint16(20, 1, true); // format: PCM
    view.setUint16(22, 1, true); // channels
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); // byte rate
    view.setUint16(32, 2, true); // block align
    view.setUint16(34, 16, true); // bits per sample
    ascii(36, 'data');
    view.setUint32(40, samples.length * 2, true);

    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(44 + i * 2, clamped * 0x7fff, true);
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }

  meta(base: Omit<SessionMeta, 'events'>): SessionMeta {
    return { ...base, events: this.events };
  }

  /**
   * Post to the dev server, which writes it into ./recordings.
   * Falls back to a file download if that endpoint isn't there.
   */
  async upload(meta: SessionMeta): Promise<string> {
    const form = new FormData();
    form.append('audio', this.toWav(meta.sampleRate), 'session.wav');
    form.append('meta', JSON.stringify(meta, null, 2));

    try {
      const res = await fetch('/__record', { method: 'POST', body: form });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { name } = (await res.json()) as { name: string };
      return `Saved as ${name}`;
    } catch {
      const url = URL.createObjectURL(this.toWav(meta.sampleRate));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${meta.pieceId}-${Date.now()}.wav`;
      a.click();
      URL.revokeObjectURL(url);
      return 'Downloaded (dev server not reachable)';
    }
  }
}
