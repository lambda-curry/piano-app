// Dev-only endpoint that receives a practice recording and writes it to disk.
//
// The point is to remove all friction from getting real audio off the phone and
// onto the machine where the detector is being tuned — tap once, and the WAV
// plus its event log appear in ./recordings ready to replay.

import type { Plugin } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DIR = resolve(process.cwd(), 'recordings');

export function recordPlugin(): Plugin {
  return {
    name: 'piano-record',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__record', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          return res.end();
        }

        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          try {
            const body = Buffer.concat(chunks);
            const type = req.headers['content-type'] ?? '';
            const boundary = /boundary=(.+)$/.exec(type)?.[1];
            if (!boundary) throw new Error('missing multipart boundary');

            mkdirSync(DIR, { recursive: true });
            const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

            // Hand-rolled multipart split: the payload is two known parts, and
            // this avoids a dependency for a dev-only endpoint.
            const sep = Buffer.from(`--${boundary}`);
            const parts: Buffer[] = [];
            let from = 0;
            for (;;) {
              const at = body.indexOf(sep, from);
              if (at < 0) break;
              if (from > 0) parts.push(body.subarray(from, at));
              from = at + sep.length;
            }

            // Collect both parts before writing: the name comes from the meta,
            // which arrives after the audio, so writing as we go would leave the
            // pair under mismatched filenames and break replay's lookup.
            let audio: Buffer | null = null;
            let metaJson: Buffer | null = null;

            for (const part of parts) {
              const headerEnd = part.indexOf('\r\n\r\n');
              if (headerEnd < 0) continue;
              const header = part.subarray(0, headerEnd).toString();
              // Trailing CRLF belongs to the boundary, not the content.
              const content = part.subarray(headerEnd + 4, part.length - 2);

              if (header.includes('name="meta"')) metaJson = content;
              else if (header.includes('name="audio"')) audio = content;
            }

            const pieceId = metaJson
              ? ((JSON.parse(metaJson.toString()) as { pieceId?: string }).pieceId ?? 'session')
              : 'session';
            const base = `${pieceId}-${stamp}`;

            if (metaJson) writeFileSync(resolve(DIR, `${base}.json`), metaJson);
            if (audio) writeFileSync(resolve(DIR, `${base}.wav`), audio);

            server.config.logger.info(`[record] saved recordings/${base}.{wav,json}`);
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ name: base }));
          } catch (err) {
            server.config.logger.error(`[record] ${String(err)}`);
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(err) }));
          }
        });
      });
    },
  };
}
