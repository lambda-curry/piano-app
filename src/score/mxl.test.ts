// @vitest-environment happy-dom
//
// Reading .mxl, the zipped container MuseScore exports by default.
//
// Worth testing carefully because it is hand-rolled: the archive is read via its
// central directory rather than by scanning local headers, since those can carry
// zero sizes with the real values in a trailing descriptor. A file built here
// with real deflate compression exercises that path rather than a happy one.

import { describe, expect, it } from 'vitest';
import { looksZipped, readMxl } from './mxl';

const enc = new TextEncoder();

/** CRC-32, as the ZIP format requires. */
function crc32(bytes: Uint8Array): number {
  let table = (crc32 as unknown as { t?: number[] }).t;
  if (!table) {
    table = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
    (crc32 as unknown as { t?: number[] }).t = table;
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Builds a real ZIP archive, deflated, with a proper central directory. */
async function makeZip(files: { name: string; content: string }[]): Promise<ArrayBuffer> {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const raw = enc.encode(f.content);
    const deflated = await deflateRaw(raw);

    const local = new Uint8Array(30 + nameBytes.length + deflated.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 8, true); // deflate
    lv.setUint32(14, crc32(raw), true);
    lv.setUint32(18, deflated.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(deflated, 30 + nameBytes.length);
    locals.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(16, crc32(raw), true);
    cv.setUint32(20, deflated.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);

    offset += local.length;
  }

  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  let at = 0;
  for (const b of [...locals, ...centrals, eocd]) {
    out.set(b, at);
    at += b.length;
  }
  return out.buffer;
}

const SCORE = `<?xml version="1.0"?><score-partwise version="3.1">
  <work><work-title>Zipped</work-title></work>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1"/></part>
</score-partwise>`;

const CONTAINER = `<?xml version="1.0"?>
<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>`;

describe('.mxl containers', () => {
  it('follows META-INF/container.xml to the score', async () => {
    const zip = await makeZip([
      { name: 'META-INF/container.xml', content: CONTAINER },
      { name: 'score.xml', content: SCORE },
    ]);
    expect(await readMxl(zip)).toContain('Zipped');
  });

  it('finds the score when the container names an unusual filename', async () => {
    const zip = await makeZip([
      {
        name: 'META-INF/container.xml',
        content: CONTAINER.replace('score.xml', 'Sonata No. 14.musicxml'),
      },
      { name: 'Sonata No. 14.musicxml', content: SCORE },
    ]);
    expect(await readMxl(zip)).toContain('Zipped');
  });

  it('falls back when the container is missing, as some exporters leave it', async () => {
    const zip = await makeZip([{ name: 'music.musicxml', content: SCORE }]);
    expect(await readMxl(zip)).toContain('Zipped');
  });

  it('ignores metadata files when guessing', async () => {
    const zip = await makeZip([
      { name: 'META-INF/whatever.xml', content: '<nope/>' },
      { name: 'real.musicxml', content: SCORE },
    ]);
    expect(await readMxl(zip)).toContain('Zipped');
  });

  it('says so when the archive holds no score', async () => {
    const zip = await makeZip([{ name: 'readme.txt', content: 'nothing here' }]);
    await expect(readMxl(zip)).rejects.toThrow(/no MusicXML/);
  });

  it('recognises zipped input, and plain XML as not zipped', async () => {
    expect(looksZipped(await makeZip([{ name: 'a.xml', content: SCORE }]))).toBe(true);
    expect(looksZipped(enc.encode(SCORE).buffer as ArrayBuffer)).toBe(false);
  });
});
