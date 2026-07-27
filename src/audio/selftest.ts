// Correctness check that needs no piano and no microphone.
//
// Synthesises piano-like tones with a real harmonic series and decay, then asks
// both detectors what they hear. The interesting case is the C-major triad: its
// root's 3rd and 5th harmonics land on G and E, so a detector that merely reads
// spectral peaks will "find" the full chord from a single C. Testing a lone C
// against a true triad separates genuine polyphony from harmonic phantoms.

import { AUDIO_SAMPLE_RATE, AUDIO_N_SAMPLES } from './amt';
import { midiToFreq, midiToName } from './lite';

/** One note with a plausible piano spectrum: decaying harmonics, slight inharmonicity. */
function renderNote(buf: Float32Array, midi: number, amp: number, sr: number): void {
  const f0 = midiToFreq(midi);
  const B = 0.0004; // string stiffness — stretches upper partials sharp

  for (let h = 1; h <= 12; h++) {
    const f = f0 * h * Math.sqrt(1 + B * h * h);
    if (f > sr / 2) break;
    const hAmp = (amp / Math.pow(h, 1.4)) * (1 + 0.12 * Math.sin(h * 2.1));
    const phase = h * 1.7;
    const decay = 1.6 + h * 0.35; // higher partials die faster

    for (let i = 0; i < buf.length; i++) {
      const t = i / sr;
      buf[i] += hAmp * Math.exp(-t * decay) * Math.sin(2 * Math.PI * f * t + phase);
    }
  }
}

export function synthesize(
  midiNotes: number[],
  sr = AUDIO_SAMPLE_RATE,
  n = AUDIO_N_SAMPLES,
  withNoise = false,
): Float32Array {
  const buf = new Float32Array(n);
  for (const m of midiNotes) renderNote(buf, m, 0.5, sr);

  if (withNoise) {
    const noise = synthesizeNoise(sr, n);
    // Loud enough to matter without burying the notes — roughly what a vacuum in
    // the next room does to a phone mic on the piano.
    for (let i = 0; i < n; i++) buf[i] += noise[i] * 0.55;
  }

  // Attack transient — the onset energy real detectors key off.
  for (let i = 0; i < Math.min(220, n); i++) buf[i] *= i / 220;

  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(buf[i]));
  if (peak > 0) for (let i = 0; i < n; i++) buf[i] = (buf[i] / peak) * 0.85;

  return buf;
}

/**
 * Motor noise: low-frequency-weighted broadband hum with a few harmonics, the
 * shape a vacuum or fan actually makes. Crucially it has no attack — energy just
 * exists — which is why onset-based detection should ignore it entirely.
 */
export function synthesizeNoise(sr = AUDIO_SAMPLE_RATE, n = AUDIO_N_SAMPLES): Float32Array {
  const buf = new Float32Array(n);

  // Motor whine: a few steady low partials, no onset.
  for (const f of [48, 96, 144, 210, 320]) {
    const a = 0.3 / Math.sqrt(f / 48);
    const phase = f * 0.37;
    for (let i = 0; i < n; i++) buf[i] += a * Math.sin(2 * Math.PI * f * (i / sr) + phase);
  }

  // Brushes/airflow: pink-ish broadband.
  let last = 0;
  for (let i = 0; i < n; i++) {
    const white = Math.random() * 2 - 1;
    last = 0.97 * last + 0.03 * white;
    buf[i] += last * 2.2;
  }

  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(buf[i]));
  if (peak > 0) for (let i = 0; i < n; i++) buf[i] = (buf[i] / peak) * 0.5;

  return buf;
}

export interface TestCase {
  name: string;
  notes: number[];
  noise?: boolean;
}

export const CASES: TestCase[] = [
  { name: 'Single C4', notes: [60] },
  { name: 'Single G3 (bass)', notes: [55] },
  { name: 'C major triad', notes: [60, 64, 67] },
  { name: 'Octaves C3+C4', notes: [48, 60] },
  { name: 'Two hands (C3 + C4/E4/G4)', notes: [48, 60, 64, 67] },
  { name: 'Robot vacuum, nobody playing', notes: [], noise: true },
  { name: 'C4 played over vacuum noise', notes: [60], noise: true },
];

export const describe = (notes: number[]) => notes.map(midiToName).join(' ');

/** Symmetric scoring so a detector can't win by reporting every pitch. */
export function score(
  expected: number[],
  got: number[],
): { hits: number; missed: number[]; extra: number[] } {
  const exp = new Set(expected);
  const g = new Set(got);
  return {
    hits: expected.filter((n) => g.has(n)).length,
    missed: expected.filter((n) => !g.has(n)),
    extra: got.filter((n) => !exp.has(n)),
  };
}
