// Bring curated third-party scores into the repo.
//
// Run by hand, not by the build — vendored files are committed, so the build
// stays offline and reproducible and an upstream repo disappearing or renaming a
// file can never break CI or the app.
//
// The rights check is the point. Every score has to declare its own licence in
// the file, and this refuses anything that doesn't. A public-domain composition
// does not make a particular engraving public domain: a faithful typeset of Bach
// carries little or no new copyright, but a simplified arrangement is a creative
// work its arranger owns. Making that a check rather than a habit means the next
// person adding a score cannot skip it by not knowing about it.

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SOURCED } from '../src/score/sourced';
import { readMxl } from '../src/score/mxl';

const OUT = resolve(process.cwd(), 'src/score/vendor');

/** A licence statement we are willing to redistribute under. */
const ACCEPTABLE = /public domain|cc0|creative commons zero/i;

const rightsOf = (xml: string) => (xml.match(/<rights[^>]*>([^<]*)/i) ?? [])[1]?.trim() ?? '';

async function main() {
  mkdirSync(OUT, { recursive: true });
  const report: Record<string, string> = {};

  for (const entry of SOURCED) {
    const res = await fetch(entry.sourceUrl);
    if (!res.ok) throw new Error(`${entry.id}: fetch failed (${res.status})`);

    const raw = new Uint8Array(await res.arrayBuffer());
    // .mxl is a zip; .musicxml is already text.
    const xml = entry.sourceUrl.endsWith('.mxl')
      ? await readMxl(raw)
      : new TextDecoder().decode(raw);

    const rights = rightsOf(xml);
    if (!ACCEPTABLE.test(rights)) {
      throw new Error(
        `${entry.id}: refusing to vendor — the file states its rights as ` +
          `${rights ? `"${rights}"` : '(nothing at all)'}. Only scores that declare ` +
          'public domain or CC0 can be redistributed from here.',
      );
    }

    writeFileSync(resolve(OUT, `${entry.id}.musicxml`), xml);
    report[entry.id] = rights;
  }

  writeFileSync(
    resolve(OUT, 'provenance.json'),
    JSON.stringify(
      {
        note: 'Written by scripts/fetch-sourced.ts. Each score declared these rights when fetched.',
        fetched: Object.fromEntries(
          SOURCED.map((e) => [
            e.id,
            { rights: report[e.id], from: e.sourceUrl, page: e.sourcePage },
          ]),
        ),
      },
      null,
      2,
    ),
  );

  console.log(`vendored ${SOURCED.length} scores into src/score/vendor`);
  for (const e of SOURCED) console.log(`  ${e.id} — ${report[e.id]}`);
}

await main();
