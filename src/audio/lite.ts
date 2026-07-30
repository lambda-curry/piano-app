// Candidate 2: cheap score-informed detection.
//
// Rather than transcribing everything, answer the narrower question the app
// actually asks: "did the expected notes just get played?" That needs only an
// onset trigger plus harmonic evidence at specific pitches, which is orders of
// magnitude cheaper than a neural net.
//
// The trap this has to survive: a C fundamental deposits real energy at G and E
// (harmonics 3 and 5), so naive per-pitch energy reports phantom chords. The
// defence here is iterative harmonic subtraction — the strongest pitch claims
// its own harmonic series, and whatever is left has to stand on its own.

export const SAMPLE_RATE = 22050;

const MIN_MIDI = 21; // A0
const MAX_MIDI = 108; // C8
const N_HARMONICS = 8;

/** Frames of per-pitch history — ~190ms at the listener's 512-sample hop. */
const PITCH_HISTORY = 8;

/** How far a pitch's energy must rise above its own recent floor to count. */
const PITCH_RISE = 2.4;

/**
 * How much of the frame's energy a struck note has to account for.
 *
 * Not a noise gate. Nothing here looks at loudness, so a quiet note in a quiet
 * room passes as easily as a loud one — the three times a level threshold was
 * added to this app it swallowed real notes, and this is deliberately not that.
 * It asks a different question: of everything sounding right now, how much of it
 * is *this pitch*. That is what separates a string from a voice. A voice near E3
 * puts its second harmonic exactly on E4, satisfying every per-pitch test there
 * was, but it never dominates a frame the way a struck string does.
 *
 * Tuned against recorded sessions rather than guessed: 60 real notes across two
 * takes, and a take of nothing but talking in a loud room. Real notes ran
 * 2.3-8.4% of the frame; talking never passed 2.4%. The bands touch, so a single
 * cut would cost real notes — but the two lowest real notes cleared 9.5x and
 * 24.4x over their own floor where noise at the same share sat at 2.5x and 4.3x,
 * so a decisive rise earns a lower bar.
 *
 * At these values the talking take yields nothing at all and both playing takes
 * still find 30/30, with inter-note gaps unchanged to the millisecond — a
 * rejected frame doesn't lose the note, because the string is still ringing when
 * the next frame arrives.
 */
const MIN_SHARE = 0.04;
const CLEAR_SHARE = 0.028;
const DECISIVE_RISE = 15;

/**
 * How much stronger a nearby pitch must be before it's treated as the real
 * source of the energy. Above 1 so a genuine note isn't rejected by its own
 * leakage into a neighbour.
 */
const NEIGHBOUR_MARGIN = 1.3;

export const midiToFreq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export const midiToName = (m: number) => {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `${names[m % 12]}${Math.floor(m / 12) - 1}`;
};

/** In-place iterative radix-2 FFT. */
function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let curRe = 1;
      let curIm = 0;
      for (let j = 0; j < len / 2; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + len / 2] * curRe - im[i + j + len / 2] * curIm;
        const vIm = re[i + j + len / 2] * curIm + im[i + j + len / 2] * curRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + len / 2] = uRe - vRe;
        im[i + j + len / 2] = uIm - vIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }
}

export interface LiteResult {
  pitches: number[];
  onset: boolean;
  flux: number;
  ms: number;
}

export class LiteDetector {
  private readonly size: number;
  private readonly window: Float32Array;
  private prevMag: Float32Array;
  private fluxHistory: number[] = [];
  /** Schmitt-trigger latch: false while a strike is still sounding. */
  private armed = true;
  /** Recent harmonic salience per pitch, for per-pitch onset detection. */
  private pitchHistory = new Map<number, number[]>();
  private lastSalience = new Map<number, number>();
  /** Spectrum from the most recent verify(), reused by identifyStruck(). */
  private lastMag: Float32Array | null = null;

  /**
   * Tell the detector a note has been accepted as played.
   *
   * The analysis window is ~186ms, so a pitch's salience keeps climbing for that
   * long after the strike while the window fills — and the history used as its
   * floor spans exactly that ramp, leaving the floor at pre-attack level. A
   * repeated note would then re-fire off the first strike still rising. Raising
   * the floor to the level just observed states what is already known — this note
   * is sounding now — and it decays naturally as later, quieter frames arrive.
   */
  markAccepted(pitch: number): void {
    const level = this.lastSalience.get(pitch);
    if (level === undefined) return;
    this.pitchHistory.set(
      pitch,
      Array.from({ length: PITCH_HISTORY }, () => level),
    );
  }

  constructor(size = 8192) {
    this.size = size;
    this.window = new Float32Array(size);
    // Asymmetric Hann: a long rise over the old audio, a short fall over the new.
    //
    // A symmetric Hann tapers to zero at *both* ends, so a note that has only
    // just begun sits exactly where the window weight vanishes and contributes
    // almost nothing until it is halfway through — roughly 93ms of pure latency
    // at this size. Skewing the window moves its centre of mass close to the
    // present while keeping a smooth taper at both edges, so sidelobes stay low
    // enough to pick weak harmonics out next to strong ones.
    const risePart = Math.floor(size * 0.85);
    for (let i = 0; i < size; i++) {
      this.window[i] =
        i < risePart
          ? 0.5 * (1 - Math.cos((Math.PI * i) / risePart))
          : 0.5 * (1 + Math.cos((Math.PI * (i - risePart)) / (size - risePart)));
    }
    this.prevMag = new Float32Array(size / 2);
  }

  get frameSize(): number {
    return this.size;
  }

  analyse(samples: Float32Array): LiteResult {
    const t0 = performance.now();
    const n = this.size;
    const re = new Float32Array(n);
    const im = new Float32Array(n);

    const offset = Math.max(0, samples.length - n);
    for (let i = 0; i < n; i++) {
      re[i] = (samples[offset + i] ?? 0) * this.window[i];
    }

    fft(re, im);

    const half = n / 2;
    const mag = new Float32Array(half);
    for (let i = 0; i < half; i++) {
      mag[i] = Math.hypot(re[i], im[i]);
    }

    // Spectral flux: only rising energy counts, so decaying notes don't retrigger.
    let flux = 0;
    for (let i = 0; i < half; i++) {
      const d = mag[i] - this.prevMag[i];
      if (d > 0) flux += d;
    }
    this.prevMag = mag;

    this.fluxHistory.push(flux);
    if (this.fluxHistory.length > 43) this.fluxHistory.shift();
    const sorted = [...this.fluxHistory].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    const onset = this.fluxHistory.length > 8 && flux > median * 2.2 && flux > 0.6;

    const pitches = this.estimatePitches(mag);

    return { pitches, onset, flux, ms: performance.now() - t0 };
  }

  /**
   * Score-informed verification: "did one of these specific notes just start?"
   *
   * Far cheaper than transcription — a few hundred FFT bin lookups against known
   * frequencies rather than a neural net over an 88-key space — and it is the
   * question the app actually asks, because the score already says what comes
   * next. Runs in ~2ms versus ~200ms for full AMT, which is the difference
   * between the cursor moving with the note and moving well after it.
   *
   * Detection is per-pitch, not global. An earlier version gated on whole-signal
   * spectral flux against a running median, which fails precisely when the app
   * is being used: continuous playing pushes the median up with every attack, so
   * the bar for detecting the *next* note keeps rising until nothing clears it.
   * Measured, latency drifted from 11ms on the first note to 156ms by the
   * eighth, then stalled. Watching each expected pitch against its own recent
   * floor is immune to that, because a different note's attack cannot move it.
   */
  /** Per-pitch evidence from the last verify(), for offline tuning. */
  lastStats: { midi: number; score: number; total: number; floor: number; rival: number }[] = [];

  verify(
    samples: Float32Array,
    expected: number[],
  ): { onset: boolean; present: number[]; ms: number } {
    const t0 = performance.now();
    if (!expected.length) return { onset: false, present: [], ms: 0 };

    const n = this.size;
    const re = new Float32Array(n);
    const im = new Float32Array(n);
    const offset = Math.max(0, samples.length - n);
    for (let i = 0; i < n; i++) re[i] = (samples[offset + i] ?? 0) * this.window[i];

    fft(re, im);

    const half = n / 2;
    const mag = new Float32Array(half);
    let total = 0;
    for (let i = 0; i < half; i++) {
      mag[i] = Math.hypot(re[i], im[i]);
      total += mag[i];
    }

    let flux = 0;
    for (let i = 0; i < half; i++) {
      const d = mag[i] - this.prevMag[i];
      if (d > 0) flux += d;
    }
    this.prevMag = mag;

    this.fluxHistory.push(flux);
    if (this.fluxHistory.length > 43) this.fluxHistory.shift();
    const sorted = [...this.fluxHistory].sort((a, b) => a - b);
    // Kept for identifyStruck, which asks what *else* is sounding on this same
    // frame. Recomputing the spectrum there would overwrite prevMag above and
    // silently destroy the next frame's flux.
    this.lastMag = mag;

    // 25th percentile, not the median: while playing, a large share of recent
    // frames contain attacks, which drags a median upward until the threshold
    // outruns the signal. A low percentile tracks the quiet floor between notes.
    const median = sorted[Math.floor(sorted.length * 0.25)] ?? 0;

    // Schmitt trigger. A single strike keeps flux elevated across several
    // consecutive frames, so a bare threshold test reports one note many times —
    // which reads as the score racing ahead. Fire once on the rising edge, then
    // stay latched until flux falls well back down.
    const high = Math.max(0.35, median * 1.8);
    // Re-arm relative to the noise floor, not to `high`. Flux sits at roughly
    // the median between strikes, so a fraction of `high` can land *below*
    // resting level and the trigger then latches forever — one note detected and
    // never another.
    const low = Math.max(median * 1.15, high * 0.3);
    let onset = false;

    if (this.fluxHistory.length > 6) {
      if (this.armed && flux > high) {
        onset = true;
        this.armed = false;
      } else if (!this.armed && flux < low) {
        this.armed = true;
      }
    }

    const binHz = SAMPLE_RATE / n;
    const present: number[] = [];

    const salience = (midi: number): number => {
      const f0 = midiToFreq(midi);
      let score = 0;
      for (let h = 1; h <= N_HARMONICS; h++) {
        const bin = Math.round((f0 * h) / binHz);
        if (bin >= half) break;
        let peak = 0;
        for (let d = -1; d <= 1; d++) {
          const b = bin + d;
          if (b >= 0 && b < half) peak = Math.max(peak, mag[b]);
        }
        score += peak / h;
      }
      return score;
    };

    this.lastStats = [];
    for (const midi of expected) {
      const score = salience(midi);
      this.lastSalience.set(midi, score);

      const history = this.pitchHistory.get(midi) ?? [];
      // The recent minimum is the pre-attack level: it ignores the note's own
      // sustain (which keeps the mean and median high) and so recovers as soon
      // as the note decays, letting a genuine re-strike register.
      const floor = history.length ? Math.min(...history) : Infinity;

      history.push(score);
      if (history.length > PITCH_HISTORY) history.shift();
      this.pitchHistory.set(midi, history);

      // Needs a couple of frames of context before the floor means anything;
      // otherwise a pitch that is already ringing fires the instant it becomes
      // the expected note.
      if (history.length <= 2 || total <= 1e-3) continue;
      if (score < floor * PITCH_RISE) continue;

      const share = score / total;
      const rise = score / Math.max(floor, 1e-9);
      if (share < CLEAR_SHARE) continue;
      if (share < MIN_SHARE && rise < DECISIVE_RISE) continue;

      // Reject when a nearby pitch explains the energy better.
      //
      // Two ways a note that wasn't played can look like it was:
      //   - an octave below, because C4 sits exactly on C2's fourth harmonic;
      //   - an immediate neighbour, because a loud note leaks across bins into
      //     its semitone neighbours, so a struck E4 can satisfy an expected F4.
      // Both show the same signature: some other pitch is clearly stronger. A
      // genuinely struck note is the strongest thing in its own neighbourhood.
      const explained = [-24, -12, -2, -1, 1, 2].some((offset) => {
        const other = midi + offset;
        if (other < 21 || other > 108) return false;
        return salience(other) > score * NEIGHBOUR_MARGIN;
      });
      if (explained) continue;

      this.lastStats.push({
        midi,
        score,
        total,
        floor,
        rival: Math.max(...[-24, -12, -2, -1, 1, 2].map((o) => salience(midi + o))),
      });
      present.push(midi);
    }

    // Forget pitches the score has moved past, so the map can't grow unbounded.
    if (this.pitchHistory.size > 24) {
      for (const key of this.pitchHistory.keys()) {
        if (!expected.includes(key)) this.pitchHistory.delete(key);
      }
    }

    return { onset, present, ms: performance.now() - t0 };
  }

  /**
   * Which unexpected pitch was just struck, if any.
   *
   * Only called when an onset matched nothing the score expected, so the cost of
   * searching the whole keyboard is paid rarely. Naming the pitch — rather than
   * merely noting that *something* happened — is what makes it safe to act on a
   * wrong note: a bare onset fires on room noise and on the tail of the previous
   * note, and advancing the cursor on that would throw the player's place away.
   *
   * Returns null when nothing rose convincingly, which is the common case and
   * exactly the reading a bare onset gets wrong.
   */
  identifyStruck(exclude: number[]): number | null {
    // Reuses the spectrum verify() just computed. Recomputing it would also
    // overwrite the previous-frame magnitudes that spectral flux differences
    // against, silently destroying onset detection on the next call.
    if (!this.lastMag) return null;

    for (const midi of this.estimatePitches(this.lastMag)) {
      if (exclude.includes(midi)) continue;

      // Same rise test the expected pitches face: a pitch that is merely present
      // is probably still ringing from earlier, not freshly struck.
      const history = this.pitchHistory.get(midi) ?? [];
      const floor = history.length ? Math.min(...history) : Infinity;
      const score = this.lastSalience.get(midi) ?? 0;
      if (history.length > 2 && floor !== Infinity && score < floor * PITCH_RISE) continue;

      return midi;
    }
    return null;
  }

  /**
   * Harmonic-sum salience with iterative subtraction. Each accepted pitch removes
   * the energy its own harmonics explain, so a triad's upper notes must show
   * evidence beyond what the root already accounts for.
   */
  private estimatePitches(mag: Float32Array): number[] {
    const half = mag.length;
    const binHz = SAMPLE_RATE / this.size;
    const residual = Float32Array.from(mag);

    let total = 0;
    for (let i = 0; i < half; i++) total += mag[i];
    if (total < 1e-3) return [];

    const found: number[] = [];

    for (let iter = 0; iter < 6; iter++) {
      let bestMidi = -1;
      let bestScore = 0;

      for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi++) {
        const f0 = midiToFreq(midi);
        if (f0 * 2 > SAMPLE_RATE / 2) break;

        let score = 0;
        for (let h = 1; h <= N_HARMONICS; h++) {
          const bin = Math.round((f0 * h) / binHz);
          if (bin >= half) break;
          let peak = 0;
          for (let d = -1; d <= 1; d++) {
            const b = bin + d;
            if (b >= 0 && b < half) peak = Math.max(peak, residual[b]);
          }
          score += peak / h; // higher harmonics carry less weight
        }
        if (score > bestScore) {
          bestScore = score;
          bestMidi = midi;
        }
      }

      if (bestMidi < 0 || bestScore < total * 0.02) break;

      found.push(bestMidi);

      const f0 = midiToFreq(bestMidi);
      for (let h = 1; h <= N_HARMONICS; h++) {
        const bin = Math.round((f0 * h) / binHz);
        if (bin >= half) break;
        for (let d = -2; d <= 2; d++) {
          const b = bin + d;
          if (b >= 0 && b < half) residual[b] = 0;
        }
      }
    }

    return found.sort((a, b) => a - b);
  }
}
