// Emits the catalogue as files the app fetches on demand.
//
// Deliberately not bundled into the JavaScript: the catalogue is meant to grow,
// and a score someone never adds shouldn't cost every visitor download time. The
// manifest is small and cached; a score is fetched only when someone adds it,
// after which it lives on their device.
//
// Compiling here rather than shipping hand-written MusicXML means every entry
// passes the same measure-length validation as the bundled pieces. A catalogue
// whose entries stall would be worse than no catalogue.
//
// The manifest shape is deliberately the one a paid store would need too —
// entries carry a licence, and adding a price later changes the data, not the
// mechanism.

import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { CATALOGUE } from '../src/score/catalogue';
import { toMusicXML } from '../src/score/musicxml';

const OUT = resolve(process.cwd(), 'public/catalogue');

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const index = CATALOGUE.map((entry) => {
  let xml: string;
  try {
    xml = toMusicXML(entry);
  } catch (err) {
    // Fail the build rather than publish a score that cannot be played.
    throw new Error(`catalogue entry "${entry.id}" does not compile: ${(err as Error).message}`);
  }

  writeFileSync(resolve(OUT, `${entry.id}.musicxml`), xml);

  return {
    id: entry.id,
    title: entry.title,
    composer: entry.composer,
    level: entry.level,
    tempo: entry.tempo,
    license: entry.license,
    blurb: entry.blurb,
    // Relative so it works behind any host — a tunnel, a static deploy, or
    // localhost — without a build-time base URL.
    url: `catalogue/${entry.id}.musicxml`,
    bytes: xml.length,
  };
});

writeFileSync(resolve(OUT, 'index.json'), JSON.stringify({ version: 1, pieces: index }, null, 2));

const bytes = index.reduce((n, p) => n + p.bytes, 0);
console.log(`catalogue: ${index.length} pieces, ${(bytes / 1024).toFixed(0)}KB total`);
for (const p of index) console.log(`  L${p.level}  ${p.title}`);
