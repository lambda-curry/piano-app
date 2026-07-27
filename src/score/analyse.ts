// What an imported score contains that we can't grade.
//
// The settled policy is to accept real files, grade what's unambiguous, and say
// plainly what isn't. That last part is the important one: the worst failure
// this app has is waiting forever for a note it never understood, which reads to
// the player as "it stopped following me". A warning turns that into a known
// limitation instead of a mystery.
//
// Deliberately conservative — it only reports things it can actually see in the
// markup, and says nothing when a file is simply ordinary.

export interface ScoreWarning {
  /** Short label for the feature. */
  feature: string;
  /** What it means for the player, in their terms. */
  effect: string;
}

export interface ScoreFacts {
  title: string;
  composer: string;
  /** Quarter-notes-per-minute if the file states one. */
  tempo: number | null;
  parts: number;
  measures: number;
  warnings: ScoreWarning[];
}

const textOf = (doc: Document, selector: string): string =>
  doc.querySelector(selector)?.textContent?.trim() ?? '';

/**
 * Reads a score's headline facts and everything about it we can't honour.
 *
 * Takes a parsed document rather than a string so the caller owns parse errors,
 * which need different handling — a malformed file can't be imported at all,
 * whereas an unsupported feature is merely a limitation.
 */
export function analyseScore(doc: Document): ScoreFacts {
  const warnings: ScoreWarning[] = [];

  const parts = doc.querySelectorAll('part-list > score-part').length;
  const measures = doc.querySelectorAll('part:first-of-type > measure').length;

  // Ordinary repeat barlines are expanded by the renderer's own iterator, so
  // they need no warning — verified against a two-bar file with a backward
  // repeat, which produced both bars twice. Jumps are a different mechanism and
  // are not expanded, so those still do.
  // `words` is an element carrying text, not an attribute — an attribute
  // selector silently matches nothing, which is how this went unnoticed.
  const hasJumpText = [...doc.querySelectorAll('words')].some((w) =>
    /\bD\.\s*[CS]\.|dal segno|da capo/i.test(w.textContent ?? ''),
  );
  if (hasJumpText || doc.querySelector('coda, segno')) {
    warnings.push({
      feature: 'Codas and jumps',
      effect: 'played in printed order — D.C. and D.S. are not followed',
    });
  }

  // More than two staves means it isn't a piano part in the shape we handle.
  const staves = Number(textOf(doc, 'attributes > staves') || '1');
  if (parts > 1) {
    warnings.push({
      feature: `${parts} instrument parts`,
      effect: 'only the first is followed',
    });
  } else if (staves > 2) {
    warnings.push({ feature: `${staves} staves`, effect: 'only the first two are followed' });
  }

  // Voices beyond the two hands: a note can be expected that the player is not
  // reading, which would stall practice waiting for it.
  const voices = new Set(
    [...doc.querySelectorAll('note > voice')].map((v) => v.textContent?.trim() ?? ''),
  );
  if (voices.size > 2) {
    warnings.push({
      feature: `${voices.size} voices`,
      effect: 'inner parts are still expected — practise one hand at a time if it sticks',
    });
  }

  if (doc.querySelector('time-modification')) {
    warnings.push({
      feature: 'Triplets',
      effect: 'notes are graded, timing may drift in tempo mode',
    });
  }
  if (doc.querySelector('grace')) {
    warnings.push({ feature: 'Grace notes', effect: 'expected like ordinary notes' });
  }
  if (doc.querySelectorAll('key').length > 1) {
    warnings.push({ feature: 'Key changes', effect: 'followed as printed' });
  }

  // A tempo is worth having: without one, tempo mode has nothing to run at.
  const stated = doc.querySelector('sound[tempo]')?.getAttribute('tempo');
  const perMinute = textOf(doc, 'metronome > per-minute');
  const tempo = Number(stated || perMinute) || null;

  return {
    title: textOf(doc, 'work > work-title') || textOf(doc, 'movement-title') || '',
    composer: textOf(doc, 'identification > creator[type="composer"]') || '',
    tempo,
    parts,
    measures,
    warnings,
  };
}
