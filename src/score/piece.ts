// One shape for anything playable.
//
// Bundled pieces are authored in the compact notation and compiled; imported
// ones arrive as MusicXML already. Everything downstream — rendering, the
// timeline, the matcher — only ever needs the XML, so the difference is resolved
// here rather than threaded through the whole app.

import type { ScoreWarning } from './analyse';
import { LIBRARY } from './library';
import { loadImported } from './importer';
import { toMusicXML, type PieceSource } from './musicxml';

export interface PlayablePiece {
  id: string;
  title: string;
  composer: string;
  /** 1 = easiest. Imported pieces sit outside the ladder. */
  level: number | null;
  tempo: number;
  xml: string;
  imported: boolean;
  /** Notation present in the score that the matcher can't grade. */
  warnings: ScoreWarning[];
  /**
   * Measures the file itself declares. Compared against what the renderer
   * produced, because a slightly malformed file is dropped silently — a stray
   * <direction> lacking its required <direction-type> cost a whole measure of
   * music with no error anywhere, and the player would simply never be asked
   * for those notes.
   */
  declaredMeasures: number | null;
}

const fromSource = (p: PieceSource): PlayablePiece => ({
  id: p.id,
  title: p.title,
  composer: p.composer,
  level: p.level,
  tempo: p.tempo,
  xml: toMusicXML(p),
  imported: false,
  warnings: [],
  declaredMeasures: null,
});

/** Bundled pieces, compiled on demand. */
export function bundledPieces(): PlayablePiece[] {
  return LIBRARY.map(fromSource);
}

export function importedPieces(): PlayablePiece[] {
  return loadImported().map((p) => ({
    id: p.id,
    title: p.title || 'Untitled',
    composer: p.composer || 'Imported',
    level: null,
    // Imported scores often state no tempo; 90 is a workable default and only
    // matters in tempo mode, which the player can leave alone.
    tempo: p.tempo || 90,
    xml: p.xml,
    imported: true,
    warnings: p.facts.warnings,
    declaredMeasures: p.facts.measures || null,
  }));
}

export const findPiece = (id: string): PlayablePiece | undefined =>
  [...bundledPieces(), ...importedPieces()].find((p) => p.id === id);
