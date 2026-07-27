// Compact notation for authoring repertoire.
//
// Hand-writing MusicXML for every piece is unmaintainable and error-prone, so
// pieces are written in a terse string form and compiled to MusicXML. Everything
// bundled is public domain, which sidesteps the licensing wall that stalls apps
// in this category.
//
//   "E4/q E4 F4 G4 | G4 F4 E4 D4 | C4/h r"
//
// - Pitch is scientific: C4, F#4, Bb3. `r` is a rest.
// - `/x` sets the duration and persists until changed: w h q e s, `.` dots it.
// - `+` stacks a chord: C4+E4+G4
// - `|` ends a measure (checked against the time signature).

export type DurationCode = 'w' | 'h' | 'q' | 'e' | 's';

/** Ticks per quarter note. 24 divides cleanly for sixteenths and triplets. */
export const DIVISIONS = 24;

const DURATION_TICKS: Record<DurationCode, number> = {
  w: DIVISIONS * 4,
  h: DIVISIONS * 2,
  q: DIVISIONS,
  e: DIVISIONS / 2,
  s: DIVISIONS / 4,
};

const TYPE_NAMES: Record<DurationCode, string> = {
  w: 'whole',
  h: 'half',
  q: 'quarter',
  e: 'eighth',
  s: '16th',
};

export interface ParsedNote {
  /** Empty for a rest. Multiple entries form a chord. */
  pitches: { step: string; alter: number; octave: number; midi: number }[];
  ticks: number;
  type: string;
  dots: number;
}

export interface ParsedMeasure {
  notes: ParsedNote[];
  ticks: number;
}

const STEP_SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function parsePitch(token: string): {
  step: string;
  alter: number;
  octave: number;
  midi: number;
} {
  const m = /^([A-G])(#{1,2}|b{1,2})?(-?\d)$/.exec(token);
  if (!m) throw new Error(`Bad pitch: "${token}"`);
  const [, step, acc, oct] = m;
  const alter = acc ? (acc[0] === '#' ? acc.length : -acc.length) : 0;
  const octave = Number(oct);
  // MIDI 60 = C4, so octave n starts at 12*(n+1).
  const midi = 12 * (octave + 1) + STEP_SEMITONES[step] + alter;
  return { step, alter, octave, midi };
}

export function parseVoice(source: string): ParsedMeasure[] {
  const measures: ParsedMeasure[] = [];
  let current: ParsedNote[] = [];
  let duration: DurationCode = 'q';
  let dots = 0;

  for (const raw of source.trim().split(/\s+/)) {
    if (raw === '|') {
      measures.push({ notes: current, ticks: current.reduce((a, n) => a + n.ticks, 0) });
      current = [];
      continue;
    }

    let token = raw;
    const slash = token.indexOf('/');
    if (slash >= 0) {
      const spec = token.slice(slash + 1);
      const code = spec[0] as DurationCode;
      if (!(code in DURATION_TICKS)) throw new Error(`Bad duration "${spec}" in "${raw}"`);
      duration = code;
      dots = (spec.match(/\./g) ?? []).length;
      token = token.slice(0, slash);
    }

    let ticks = DURATION_TICKS[duration];
    // A dot adds half the preceding value; a second dot adds half again.
    for (let d = 0, add = ticks / 2; d < dots; d++, add /= 2) ticks += add;

    const pitches = token === 'r' ? [] : token.split('+').map(parsePitch);
    current.push({ pitches, ticks, type: TYPE_NAMES[duration], dots });
  }

  if (current.length)
    measures.push({ notes: current, ticks: current.reduce((a, n) => a + n.ticks, 0) });
  return measures;
}
