// Forwards mic audio to the main thread in coarse chunks.
// The AudioContext is created at 22050 Hz so the browser resamples natively and
// the model's required rate falls out for free.

// 256 samples ≈ 12ms at 22050 Hz. Larger chunks mean the ring buffer only
// updates every chunk, which becomes a hard floor on detection latency — at
// 2048 the audio arrived in 93ms steps and most polls saw identical data.
const CHUNK = 256;

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(CHUNK);
    this.filled = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];

    for (let i = 0; i < channel.length; i++) {
      this.buf[this.filled++] = channel[i];
      if (this.filled === CHUNK) {
        this.port.postMessage(this.buf.slice());
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor('capture', CaptureProcessor);
