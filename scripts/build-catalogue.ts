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

import { mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CATALOGUE } from '../src/score/catalogue';
import { SOURCED } from '../src/score/sourced';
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

// Curated transcriptions someone else engraved, vendored by
// scripts/fetch-sourced.ts. Served from here like everything else — they were
// checked for a public-domain declaration when they were fetched, and copying is
// what that declaration permits. They skip the compile step because they are
// already MusicXML; the app inspects them on add, the same as an imported file.
const sourced = SOURCED.map((entry) => {
  const xml = readFileSync(resolve('src/score/vendor', `${entry.id}.musicxml`), 'utf8');
  writeFileSync(resolve(OUT, `${entry.id}.musicxml`), xml);

  return {
    id: entry.id,
    title: entry.title,
    composer: entry.composer,
    level: entry.level,
    tempo: entry.tempo,
    license: entry.license,
    blurb: entry.blurb,
    url: `catalogue/${entry.id}.musicxml`,
    // Kept so provenance stays checkable after the file is ours.
    source: entry.sourcePage,
    credit: entry.credit,
    bytes: xml.length,
  };
});

const pieces = [...index, ...sourced];
writeFileSync(resolve(OUT, 'index.json'), JSON.stringify({ version: 1, pieces }, null, 2));

const bytes = pieces.reduce((n, p) => n + p.bytes, 0);
console.log(
  `catalogue: ${index.length} authored + ${sourced.length} sourced, ${(bytes / 1024).toFixed(0)}KB`,
);
for (const p of pieces) console.log(`  L${p.level}  ${p.title}`);
