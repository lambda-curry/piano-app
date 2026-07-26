import { describe, expect, it } from 'vitest';
import { LIBRARY } from './library';
import { toMusicXML } from './musicxml';
import { parsePitch, parseVoice, DIVISIONS } from './notation';

describe('pitch parsing', () => {
  it('maps scientific pitch to MIDI', () => {
    expect(parsePitch('C4').midi).toBe(60);
    expect(parsePitch('A4').midi).toBe(69);
    expect(parsePitch('C0').midi).toBe(12);
    expect(parsePitch('F#4').midi).toBe(66);
    expect(parsePitch('Bb3').midi).toBe(58);
  });

  it('rejects malformed pitches', () => {
    expect(() => parsePitch('H4')).toThrow();
    expect(() => parsePitch('C')).toThrow();
  });
});

describe('duration parsing', () => {
  it('carries duration forward until changed', () => {
    const [m] = parseVoice('C4/q D4 E4 F4');
    expect(m.notes.map((n) => n.ticks)).toEqual([DIVISIONS, DIVISIONS, DIVISIONS, DIVISIONS]);
  });

  it('applies dots', () => {
    const [m] = parseVoice('C4/q. D4/e');
    expect(m.notes[0].ticks).toBe(DIVISIONS * 1.5);
    expect(m.notes[1].ticks).toBe(DIVISIONS / 2);
  });

  it('parses chords and rests', () => {
    const [m] = parseVoice('C4+E4+G4/h r/h');
    expect(m.notes[0].pitches.map((p) => p.midi)).toEqual([60, 64, 67]);
    expect(m.notes[1].pitches).toEqual([]);
  });

  it('splits on bar lines', () => {
    const ms = parseVoice('C4/w | D4/w | E4/w');
    expect(ms).toHaveLength(3);
  });
});

describe('library', () => {
  it.each(LIBRARY.map((p) => [p.id, p] as const))('%s compiles to MusicXML', (_id, piece) => {
    const xml = toMusicXML(piece);
    expect(xml).toContain('<score-partwise');
    expect(xml).toContain('<staves>2</staves>');
    expect(xml.length).toBeGreaterThan(500);
  });

  it('has unique ids and sane levels', () => {
    const ids = LIBRARY.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of LIBRARY) expect(p.level).toBeGreaterThanOrEqual(1);
  });

  it('rejects a measure that does not fill the bar', () => {
    expect(() =>
      toMusicXML({
        id: 'bad',
        title: 'Bad',
        composer: 'Test',
        level: 1,
        keyFifths: 0,
        time: [4, 4],
        tempo: 90,
        rightHand: 'C4/q D4',
      }),
    ).toThrow(/expected/);
  });
});
