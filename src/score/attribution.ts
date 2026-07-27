// Who wrote it, who typeset it, and what it will ask of you.
//
// Attribution here is not only a licence line. The question someone actually has
// in front of a list of unfamiliar pieces is "which of these should I learn
// next", and that is answered by four things: whether they will recognise it,
// how long it is, what it demands, and whether the edition can be trusted.
//
// Credit is the part that has to be written by hand — a file cannot tell you it
// was engraved carefully. Demand is the part that must not be: a human guess at
// "how hard is this" drifts from the actual notes, so it is measured from the
// score instead.

/** Written by us, once, per piece. */
export interface Credit {
  /** Composer's dates, so a period is placeable without a musicology lesson. */
  lived?: string;
  /** When the piece was written, where it is known and interesting. */
  written?: string;
  /**
   * Who produced this particular engraving.
   *
   * A public-domain composition does not make a particular edition public
   * domain, and beyond the licence question, whoever typeset it did real work.
   */
  edition: string;
  /** Where that edition lives, so the claim can be checked. */
  editionUrl: string;
  /** Quoted from the file or the collection, never paraphrased. */
  license: string;
}

/** Measured from the score, never hand-written. */
export interface Demand {
  bars: number;
  /** Roughly how long a play-through takes at the written tempo. */
  minutes: number;
  /** Lowest and highest sounding note, as MIDI numbers. */
  range: [number, number];
  /** Share of notes where both hands sound together, 0–1. */
  together: number;
  /** Most notes ever sounding at once — a proxy for how full the texture is. */
  maxChord: number;
}

/**
 * How wide a reach the piece asks for, in words.
 *
 * Semitones mean nothing to a beginner; "a bit over two octaves" is the same
 * fact in a form that answers "can my hands do this yet".
 */
export function describeRange([low, high]: [number, number]): string {
  const octaves = (high - low) / 12;
  if (octaves < 1) return 'less than an octave';
  if (octaves < 1.5) return 'about an octave';
  if (octaves < 2.5) return 'about two octaves';
  if (octaves < 3.5) return 'about three octaves';
  return 'more than three octaves';
}

/** Plain-language summary of what playing it involves. */
export function describeDemand(d: Demand): string {
  const parts: string[] = [`${d.bars} bars`];

  if (d.minutes >= 1) parts.push(`about ${Math.round(d.minutes)} min`);

  // The single most useful fact for someone leaving level 2: do the hands have
  // to cooperate, or does one of them mostly hold still?
  if (d.together > 0.6) parts.push('hands together throughout');
  else if (d.together > 0.2) parts.push('hands together in places');
  else parts.push('hands mostly take turns');

  if (d.maxChord >= 4) parts.push('full chords');
  else if (d.maxChord === 3) parts.push('some three-note chords');

  parts.push(describeRange(d.range));

  return parts.join(' · ');
}
