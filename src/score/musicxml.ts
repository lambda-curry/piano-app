// Compiles the compact notation into MusicXML that OSMD can render.
//
// Two staves in one part: voice 1 / staff 1 is the right hand, voice 5 / staff 2
// the left. MusicXML is sequential, so the left hand is written after a <backup>
// that rewinds the measure's duration.

import { DIVISIONS, parseVoice, type ParsedMeasure, type ParsedNote } from './notation';

export interface PieceSource {
  id: string;
  title: string;
  composer: string;
  /** 1 = easiest. Drives ordering and unlocking. */
  level: number;
  keyFifths: number;
  time: [number, number];
  tempo: number;
  rightHand: string;
  leftHand?: string;
  /** Set when the piece opens with an incomplete measure. */
  pickup?: boolean;
}

const esc = (s: string) =>
  s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);

function renderNote(note: ParsedNote, voice: number, staff: number): string {
  const tail = `<duration>${note.ticks}</duration><voice>${voice}</voice><type>${note.type}</type>${'<dot/>'.repeat(note.dots)}<staff>${staff}</staff>`;

  if (!note.pitches.length) {
    return `<note><rest/>${tail}</note>`;
  }

  return note.pitches
    .map((p, i) => {
      const chord = i > 0 ? '<chord/>' : '';
      const alter = p.alter ? `<alter>${p.alter}</alter>` : '';
      return `<note>${chord}<pitch><step>${p.step}</step>${alter}<octave>${p.octave}</octave></pitch>${tail}</note>`;
    })
    .join('');
}

export function toMusicXML(piece: PieceSource): string {
  const rh = parseVoice(piece.rightHand);
  const lh = piece.leftHand ? parseVoice(piece.leftHand) : [];

  const beatTicks = (DIVISIONS * 4) / piece.time[1];
  const fullMeasure = beatTicks * piece.time[0];

  const count = Math.max(rh.length, lh.length);
  const measures: string[] = [];

  for (let i = 0; i < count; i++) {
    const rhM: ParsedMeasure = rh[i] ?? { notes: [], ticks: 0 };
    const lhM: ParsedMeasure | undefined = lh[i];

    // Authoring errors are far easier to find here than in a silent misrender.
    const expected = piece.pickup && i === 0 ? rhM.ticks : fullMeasure;
    if (rhM.ticks !== expected) {
      throw new Error(
        `${piece.id}: RH measure ${i + 1} has ${rhM.ticks} ticks, expected ${expected} (${piece.time.join('/')})`,
      );
    }
    if (lhM && lhM.ticks !== expected) {
      throw new Error(
        `${piece.id}: LH measure ${i + 1} has ${lhM.ticks} ticks, expected ${expected}`,
      );
    }

    const attributes =
      i === 0
        ? `<attributes><divisions>${DIVISIONS}</divisions><key><fifths>${piece.keyFifths}</fifths></key>` +
          `<time><beats>${piece.time[0]}</beats><beat-type>${piece.time[1]}</beat-type></time>` +
          `<staves>2</staves>` +
          `<clef number="1"><sign>G</sign><line>2</line></clef>` +
          `<clef number="2"><sign>F</sign><line>4</line></clef></attributes>` +
          `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${piece.tempo}</per-minute></metronome></direction-type><sound tempo="${piece.tempo}"/></direction>`
        : '';

    const rhXml = rhM.notes.map((n) => renderNote(n, 1, 1)).join('');
    const lhXml = lhM
      ? `<backup><duration>${rhM.ticks}</duration></backup>` +
        lhM.notes.map((n) => renderNote(n, 5, 2)).join('')
      : '';

    const implicit = piece.pickup && i === 0 ? ' implicit="yes"' : '';
    measures.push(`<measure number="${i + 1}"${implicit}>${attributes}${rhXml}${lhXml}</measure>`);
  }

  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">` +
    `<score-partwise version="3.1">` +
    `<work><work-title>${esc(piece.title)}</work-title></work>` +
    `<identification><creator type="composer">${esc(piece.composer)}</creator></identification>` +
    `<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>` +
    `<part id="P1">${measures.join('')}</part>` +
    `</score-partwise>`
  );
}
