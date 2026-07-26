// Bundled repertoire. Everything here is public domain — the traditional
// teaching canon almost entirely is, which is why it sidesteps the licensing
// problem that limits apps in this category.
//
// Graded so the left hand starts as held whole notes and only later moves
// independently. Jackie reads a little already, so level 1 isn't "this is
// middle C" — it's real tunes with a simple accompaniment.

import type { PieceSource } from './musicxml';

export const LIBRARY: PieceSource[] = [
  {
    id: 'ode-to-joy',
    title: 'Ode to Joy',
    composer: 'Beethoven',
    level: 1,
    keyFifths: 0,
    time: [4, 4],
    tempo: 88,
    rightHand: `
      E4/q E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4/q. D4/e D4/h |
      E4/q E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4/q. C4/e C4/h
    `,
    leftHand: `
      C3/w | C3 | C3 | G2 |
      C3 | C3 | C3 | C3
    `,
  },
  {
    id: 'twinkle',
    title: 'Twinkle, Twinkle, Little Star',
    composer: 'Traditional',
    level: 1,
    keyFifths: 0,
    time: [4, 4],
    tempo: 92,
    rightHand: `
      C4/q C4 G4 G4 | A4 A4 G4/h | F4/q F4 E4 E4 | D4 D4 C4/h |
      G4/q G4 F4 F4 | E4 E4 D4/h | G4/q G4 F4 F4 | E4 E4 D4/h |
      C4/q C4 G4 G4 | A4 A4 G4/h | F4/q F4 E4 E4 | D4 D4 C4/h
    `,
    leftHand: `
      C3/w | F3 | C3 | G2 |
      C3 | G2 | C3 | G2 |
      C3 | F3 | C3 | C3
    `,
  },
  {
    id: 'lightly-row',
    title: 'Lightly Row',
    composer: 'Traditional',
    level: 1,
    keyFifths: 0,
    time: [4, 4],
    tempo: 96,
    rightHand: `
      G4/q E4 E4/h | F4/q D4 D4/h | C4/q D4 E4 F4 | G4 G4 G4/h |
      G4/q E4 E4 E4 | F4/q D4 D4/h | C4/q E4 G4 G4 | E4 C4 C4/h
    `,
    leftHand: `
      C3/w | G2 | C3 | G2 |
      C3 | G2 | C3 | C3
    `,
  },
  {
    id: 'aura-lee',
    title: 'Aura Lee',
    composer: 'Traditional',
    level: 2,
    keyFifths: 0,
    time: [4, 4],
    tempo: 80,
    rightHand: `
      C4/h E4 | G4/q G4 E4/h | C4 E4 | D4/q E4 F4/h |
      E4/h D4 | C4/q D4 E4/h | D4/q C4 B3 D4 | C4/w
    `,
    leftHand: `
      C3/h C3 | C3 C3 | C3 C3 | G2 G2 |
      G2 G2 | C3 C3 | G2 G2 | C3/w
    `,
  },
  {
    id: 'scarborough-fair',
    title: 'Scarborough Fair',
    composer: 'Traditional',
    level: 2,
    keyFifths: 0,
    time: [3, 4],
    tempo: 76,
    rightHand: `
      A3/h A4/q | A4/h E4/q | E4/h. | G4/h A4/q |
      B4/h A4/q | A4/h. | G4/h E4/q | D4/h E4/q |
      D4/h. | A3/h.
    `,
    leftHand: `
      A2/h. | A2 | E3 | C3 |
      G2 | A2 | C3 | G2 |
      D3 | A2
    `,
  },
  {
    id: 'minuet-in-g',
    title: 'Minuet in G',
    composer: 'Petzold',
    level: 3,
    keyFifths: 1,
    time: [3, 4],
    tempo: 100,
    rightHand: `
      D5/q G4/e A4 B4 C5 | D5/q G4 G4 | E5/q C5/e D5 E5 F#5 | G5/q G4 G4 |
      C5/q D5/e C5 B4 A4 | B4/q C5/e B4 A4 G4 | F#4/q G4/e A4 B4 G4 | A4/h.
    `,
    leftHand: `
      G3/h. | B3/q A3 G3 | C4/h. | B3/q A3 G3 |
      A3/h. | G3/h. | D3/h. | D3/q D3 D3
    `,
  },
  {
    id: 'fur-elise',
    title: 'Für Elise (opening)',
    composer: 'Beethoven',
    level: 4,
    keyFifths: 0,
    time: [3, 8],
    tempo: 72,
    pickup: true,
    rightHand: `
      E5/s D#5 |
      E5/s D#5 E5 B4 D5 C5 | A4/e r r |
      C4/s E4 A4 B4 r/e | E5/s D#5 E5 B4 D5 C5 |
      A4/e r r
    `,
    leftHand: `
      r/s r |
      r/e r r | A2/e E3 A3 |
      r/e r r | r/e r r |
      A2/e E3 A3
    `,
  },
];

export const byId = (id: string) => LIBRARY.find((p) => p.id === id);
