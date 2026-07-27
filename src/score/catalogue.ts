// The catalogue: pieces available to add, beyond the few that ship in the app.
//
// Authored in the same compact notation as the bundled set, and compiled to
// MusicXML at build time, because that pipeline validates every measure against
// its time signature — a catalogue whose entries stall would be worse than no
// catalogue at all. There is no ready-made corpus of beginner *solo piano*
// MusicXML: the large free collections are choral, or lieder for voice and
// piano, whose accompaniments are nothing like a first year of lessons.
//
// Everything here is public domain: traditional tunes and composers long out of
// copyright. That is what makes it distributable at all.
//
// These are emitted as files rather than bundled into the JavaScript so the app
// stays small as the catalogue grows — the score is fetched only when someone
// actually adds it.

import type { PieceSource } from './musicxml';

export interface CatalogueEntry extends PieceSource {
  /** Shown so it's clear why this can be given away. */
  license: string;
  /** One line on what the piece is for, as a teacher would put it. */
  blurb: string;
}

export const CATALOGUE: CatalogueEntry[] = [
  {
    id: 'mary-had-a-little-lamb',
    title: 'Mary Had a Little Lamb',
    composer: 'Traditional',
    license: 'Public domain',
    blurb: 'Three notes, stepwise. A good first piece if Ode to Joy feels like a lot.',
    level: 1,
    keyFifths: 0,
    time: [4, 4],
    tempo: 92,
    rightHand: `
      E4/q D4 C4 D4 | E4 E4 E4/h | D4/q D4 D4/h | E4/q G4 G4/h |
      E4/q D4 C4 D4 | E4 E4 E4 E4 | D4 D4 E4 D4 | C4/w
    `,
    leftHand: `
      C3/w | C3 | G2 | C3 |
      C3 | C3 | G2 | C3
    `,
  },
  {
    id: 'hot-cross-buns',
    title: 'Hot Cross Buns',
    composer: 'Traditional',
    license: 'Public domain',
    blurb: 'The simplest thing here — three notes and a lot of repetition.',
    level: 1,
    keyFifths: 0,
    time: [4, 4],
    tempo: 88,
    rightHand: `
      E4/q D4 C4/h | E4/q D4 C4/h |
      C4/e C4 C4 C4 D4/e D4 D4 D4 | E4/q D4 C4/h
    `,
    leftHand: `
      C3/w | C3 | C3 | C3
    `,
  },
  {
    id: 'merrily-we-roll-along',
    title: 'Merrily We Roll Along',
    composer: 'Traditional',
    license: 'Public domain',
    blurb: 'Steps and skips within a five-finger position.',
    level: 1,
    keyFifths: 0,
    time: [4, 4],
    tempo: 96,
    rightHand: `
      E4/q D4 C4 D4 | E4 E4 E4/h | D4/q D4 D4/h | E4/q G4 G4/h |
      E4/q D4 C4 D4 | E4 E4 E4 C4 | D4 D4 E4 D4 | C4/w
    `,
    leftHand: `
      C3/w | C3 | G2 | C3 |
      C3 | C3 | G2 | C3
    `,
  },
  {
    id: 'jingle-bells',
    title: 'Jingle Bells',
    composer: 'Pierpont',
    license: 'Public domain',
    blurb: 'Repeated notes and a wide leap — good for finding your place quickly.',
    level: 2,
    keyFifths: 0,
    time: [4, 4],
    tempo: 104,
    rightHand: `
      E4/q E4 E4/h | E4/q E4 E4/h | E4/q G4 C4 D4 | E4/w |
      F4/q F4 F4 F4 | F4 E4 E4 E4 | E4 D4 D4 E4 | D4/h G4
    `,
    leftHand: `
      C3/w | C3 | C3 | C3 |
      F3 | C3 | G2 | G2
    `,
  },
  {
    id: 'frere-jacques',
    title: 'Frère Jacques',
    composer: 'Traditional',
    license: 'Public domain',
    blurb: 'Four short phrases, each repeated — easy to memorise, good for reading ahead.',
    level: 2,
    keyFifths: 0,
    time: [4, 4],
    tempo: 96,
    rightHand: `
      C4/q D4 E4 C4 | C4 D4 E4 C4 | E4 F4 G4/h | E4/q F4 G4/h |
      G4/e A4 G4 F4 E4/q C4 | G4/e A4 G4 F4 E4/q C4 | C4 G3 C4/h | C4/q G3 C4/h
    `,
    leftHand: `
      C3/w | C3 | C3 | C3 |
      C3 | C3 | G2 | C3
    `,
  },
  {
    id: 'london-bridge',
    title: 'London Bridge',
    composer: 'Traditional',
    license: 'Public domain',
    blurb: 'Moves by step in both directions — a gentle test of reading down as well as up.',
    level: 2,
    keyFifths: 0,
    time: [4, 4],
    tempo: 100,
    rightHand: `
      G4/q A4 G4 F4 | E4 F4 G4/h | D4/q E4 F4/h | E4/q F4 G4/h |
      G4/q A4 G4 F4 | E4 F4 G4/h | D4/h G4 | E4/q C4 C4/h
    `,
    leftHand: `
      C3/w | C3 | G2 | C3 |
      C3 | C3 | G2 | C3
    `,
  },
  {
    id: 'greensleeves',
    title: 'Greensleeves',
    composer: 'Traditional',
    license: 'Public domain',
    blurb: 'In 3/4 and a minor key — the first piece here that really sounds like a piece.',
    level: 3,
    keyFifths: 0,
    time: [3, 4],
    tempo: 92,
    rightHand: `
      A3/q | C4/h D4/q | E4/q. F4/e E4/q | D4/h B3/q | G3/q. A3/e B3/q |
      C4/h A3/q | A3/q. G3/e A3/q | B3/h G3/q | A3/h.
    `,
    leftHand: `
      r/q | A2/h. | A2 | G2 | E2 |
      A2 | A2 | E2 | A2
    `,
    pickup: true,
  },
  {
    id: 'prelude-in-c',
    title: 'Prelude in C (opening)',
    composer: 'J. S. Bach',
    license: 'Public domain',
    blurb: 'Broken chords in a steady pattern. Slow, even, and unmistakably Bach.',
    level: 4,
    keyFifths: 0,
    time: [4, 4],
    tempo: 66,
    rightHand: `
      E4/e G4 C5 E5 G4 C5 E5 G4 | D4/e A4 D5 F5 A4 D5 F5 A4 |
      D4/e G4 D5 F5 G4 D5 F5 G4 | E4/e G4 C5 E5 G4 C5 E5 G4
    `,
    leftHand: `
      C3/h C3 | C3 C3 | B2 B2 | C3 C3
    `,
  },
  {
    id: 'gymnopedie',
    title: 'Gymnopédie No. 1 (opening)',
    composer: 'Erik Satie',
    license: 'Public domain',
    blurb: 'Very slow and spacious — reading without any hurry at all.',
    level: 3,
    keyFifths: 0,
    time: [3, 4],
    tempo: 60,
    rightHand: `
      r/h. | r | F#4/h. | A4/q. G4/e F#4/q |
      F#4/h. | E4/h. | D4/h. | D4/h.
    `,
    leftHand: `
      G2/q D3 B3 | G2 D3 B3 | D3/q A3 F#4 | D3 A3 F#4 |
      G2/q D3 B3 | G2 D3 B3 | D3/q A3 F#4 | D3 A3 F#4
    `,
  },
  {
    id: 'oh-when-the-saints',
    title: 'When the Saints Go Marching In',
    composer: 'Traditional',
    license: 'Public domain',
    blurb: 'A confident, swinging tune built from one repeating figure.',
    level: 2,
    keyFifths: 0,
    time: [4, 4],
    tempo: 104,
    // "Oh when the saints" is three beats before the first downbeat, so the
    // opening bar is genuinely incomplete; later repeats of the figure sit
    // inside a full bar after a rest.
    pickup: true,
    rightHand: `
      C4/q E4 F4 | G4/w | r/q C4 E4 F4 | G4/w |
      C4/q E4 F4 G4 | E4 C4 E4 D4 | E4/h E4/q D4 | C4/w
    `,
    leftHand: `
      C3/h. | C3/w | C3/w | C3/w |
      C3 | C3 | G2 | C3
    `,
  },
];
