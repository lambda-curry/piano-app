// Curated scores someone else engraved.
//
// The catalogue's authored pieces are ours, written in the compact notation and
// compiled here. These are existing public-domain transcriptions, fetched once
// by scripts/fetch-sourced.ts and committed alongside everything else.
//
// Copied rather than linked, because these files declare themselves public
// domain and copying is exactly what that permits. Linking would buy nothing
// legally while costing two real things: an app meant to work offline could not
// add a score without reaching GitHub, and an upstream rename would silently
// break the catalogue.
//
// What does not get copied is anything whose licence is unstated. A public-domain
// *composition* does not make a particular engraving public domain — a faithful
// typeset of Bach carries little or no new copyright, but a simplified
// arrangement is a creative work its arranger owns. The fetch script enforces
// that rather than trusting whoever adds the next entry to remember it.
//
// Worth knowing before adding more: the "easy" arrangements beginners most want
// are the ones with the most original authorship in them, so they are the
// hardest to include, not the easiest.

/** Who made it, so credit and licence travel with the piece. */
export interface Credit {
  /** Composer's dates, so a period is placeable without a musicology lesson. */
  lived?: string;
  /**
   * Who produced this particular engraving.
   *
   * Beyond the licence question, whoever typeset it did real work, and naming
   * them is also what makes the licence checkable.
   */
  edition: string;
  editionUrl: string;
}

export interface SourcedScore {
  id: string;
  title: string;
  composer: string;
  level: number;
  tempo: number;
  blurb: string;
  /** What the file itself declares, quoted rather than summarised. */
  license: string;
  /** Where it was fetched from, once, by the vendoring script. */
  sourceUrl: string;
  /** Where the transcription came from, so provenance can be checked. */
  sourcePage: string;
  credit: Credit;
}

const MUSETRAINER = 'https://raw.githubusercontent.com/musetrainer/library/master/scores';
const MUTOPIA = 'https://www.mutopiaproject.org/ftp/ClementiM/O36/sonatina-1';

/** Everything from one Mutopia edition shares its typesetter and licence. */
const RUDE: Credit = {
  lived: '1752–1832',
  edition: 'Typeset by Brian D. Rude for the Mutopia Project',
  editionUrl: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=210',
};

export const SOURCED: SourcedScore[] = [
  {
    id: 'chopin-prelude-op28-no4',
    title: 'Prélude in E minor, Op. 28 No. 4',
    composer: 'Chopin',
    level: 4,
    tempo: 60,
    blurb:
      'Slow, and every bar is a small change in the left hand — reading it is mostly reading chords.',
    license: 'Public domain (as stated in the file)',
    sourceUrl: `${MUSETRAINER}/Prlude_No._4_in_E_Minor_Op._28_-_Frdric_Chopin.mxl`,
    sourcePage: 'https://musetrainer.github.io/library/',
    credit: {
      lived: '1810–1849',
      edition: 'MuseScore transcription, marked public domain',
      editionUrl: 'https://musetrainer.github.io/library/',
    },
  },
  {
    id: 'joplin-entertainer',
    title: 'The Entertainer',
    composer: 'Scott Joplin',
    level: 4,
    tempo: 88,
    blurb:
      'The 1902 original, not a simplified version. Long, and worth taking a section at a time.',
    license: 'Public domain (as stated in the file)',
    sourceUrl: `${MUSETRAINER}/The_Entertainer_-_Scott_Joplin_-_1902.mxl`,
    sourcePage: 'https://musetrainer.github.io/library/',
    credit: {
      lived: '1868–1917',
      edition: 'MuseScore transcription, marked public domain',
      editionUrl: 'https://musetrainer.github.io/library/',
    },
  },

  // Clementi's Op. 36 is the sonatina every method book arrives at, and the
  // second movement is the piece this catalogue was most missing: slow enough to
  // read, with both hands genuinely working.
  {
    id: 'clementi-op36-no1-i',
    title: 'Sonatina Op. 36 No. 1 — I. Spiritoso',
    composer: 'Clementi',
    level: 4,
    tempo: 108,
    blurb: 'Brisk, and the left hand never stops moving. The hardest of the three.',
    license: 'Public domain — placed there by the typesetter',
    sourceUrl: `${MUTOPIA}/sonatina-1.mid`,
    sourcePage: 'https://www.mutopiaproject.org/',
    credit: RUDE,
  },
  {
    id: 'clementi-op36-no1-ii',
    title: 'Sonatina Op. 36 No. 1 — II. Andante',
    composer: 'Clementi',
    level: 3,
    tempo: 66,
    blurb: 'Slow and singing, in F. A good first piece with both hands really playing.',
    license: 'Public domain — placed there by the typesetter',
    sourceUrl: `${MUTOPIA}/sonatina-1-1.mid`,
    sourcePage: 'https://www.mutopiaproject.org/',
    credit: RUDE,
  },
  {
    id: 'clementi-op36-no1-iii',
    title: 'Sonatina Op. 36 No. 1 — III. Vivace',
    composer: 'Clementi',
    level: 4,
    tempo: 112,
    blurb: 'Short bars in 3/8 that go quickly — more about keeping place than reach.',
    license: 'Public domain — placed there by the typesetter',
    sourceUrl: `${MUTOPIA}/sonatina-1-2.mid`,
    sourcePage: 'https://www.mutopiaproject.org/',
    credit: RUDE,
  },
];
