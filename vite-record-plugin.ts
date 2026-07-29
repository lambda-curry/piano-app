// Dev-only endpoints that receive a streamed practice recording.
//
// Audio arrives in chunks while the session is still being played, appended to a
// raw PCM file. A final call writes the WAV header and the metadata sidecar. The
// point is that a session is never lost to one failed request: even an abandoned
// or crashed take leaves usable audio on disk, and those are often the takes
// worth studying.

import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  existsSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';

const DIR = resolve(process.cwd(), 'recordings');
const TMP = resolve(DIR, '.partial');

/** Only ever used as a filename, so keep it to characters that can't escape. */
const safeId = (raw: string | undefined) => (raw ?? '').replace(/[^a-z0-9-]/gi, '').slice(0, 64);

function wavHeader(dataBytes: number, sampleRate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + dataBytes, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(dataBytes, 40);
  return h;
}

const readBody = (req: NodeJS.ReadableStream): Promise<Buffer> =>
  new Promise((res, rej) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => res(Buffer.concat(parts)));
    req.on('error', rej);
  });

export function recordPlugin(): Plugin {
  // `vite preview` is what sits behind the tunnel, so the endpoints have to
  // exist there too — otherwise recording is only ever possible on the machine
  // doing the developing, which is the one place the interesting failures
  // don't happen.
  const install = (server: ViteDevServer | PreviewServer) => {
      const rates = new Map<string, number>();

      // Access log for the handful of requests that matter when a phone in
      // another room isn't behaving: did it load the page, and did it ever try
      // to send audio? Guessing from the absence of files can't distinguish
      // "never recorded" from "recorded but couldn't reach us".
      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? '';
        const interesting =
          url === '/' || url.startsWith('/__record') || url.startsWith('/src/audio/recorder');
        if (interesting) {
          const device = /iPhone|iPad/.test(req.headers['user-agent'] ?? '')
            ? 'iOS'
            : /Android/.test(req.headers['user-agent'] ?? '')
              ? 'Android'
              : 'desktop';
          const line = `${new Date().toISOString()} ${device} ${req.method} ${url}\n`;
          try {
            mkdirSync(DIR, { recursive: true });
            appendFileSync(resolve(DIR, 'access.log'), line);
          } catch {
            // Logging must never break the request it is observing.
          }
        }
        next();
      });

      server.middlewares.use('/__record/chunk', (req, res) => {
        void (async () => {
          try {
            const url = new URL(req.url ?? '', 'http://x');
            const id = safeId(url.searchParams.get('id') ?? undefined);
            if (!id) throw new Error('missing id');
            rates.set(id, Number(url.searchParams.get('rate')) || 22050);

            mkdirSync(TMP, { recursive: true });
            appendFileSync(resolve(TMP, `${id}.pcm`), await readBody(req));

            res.setHeader('content-type', 'application/json');
            res.end('{"ok":true}');
          } catch (err) {
            server.config.logger.error(`[record] chunk: ${String(err)}`);
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(err) }));
          }
        })();
      });

      server.middlewares.use('/__record/finish', (req, res) => {
        void (async () => {
          try {
            const url = new URL(req.url ?? '', 'http://x');
            const id = safeId(url.searchParams.get('id') ?? undefined);
            const raw = await readBody(req);
            const meta = JSON.parse(raw.toString()) as { pieceId?: string; sampleRate?: number };

            const pcmPath = resolve(TMP, `${id}.pcm`);
            if (!existsSync(pcmPath)) throw new Error('no audio was received for this session');

            const sampleRate = meta.sampleRate ?? rates.get(id) ?? 22050;
            const pcm = readFileSync(pcmPath);
            const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            const name = `${meta.pieceId ?? 'session'}-${stamp}`;

            mkdirSync(DIR, { recursive: true });
            writeFileSync(
              resolve(DIR, `${name}.wav`),
              Buffer.concat([wavHeader(pcm.length, sampleRate), pcm]),
            );
            writeFileSync(resolve(DIR, `${name}.json`), raw);
            rmSync(pcmPath, { force: true });

            const seconds = +(pcm.length / 2 / sampleRate).toFixed(1);
            server.config.logger.info(`[record] saved recordings/${name}.{wav,json} (${seconds}s)`);

            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ name, seconds }));
          } catch (err) {
            server.config.logger.error(`[record] finish: ${String(err)}`);
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(err) }));
          }
        })();
      });

      // Recover audio from sessions that were never finished — a stalled take
      // that got abandoned is still worth replaying.
      server.middlewares.use('/__record/partials', (_req, res) => {
        const items = existsSync(TMP)
          ? require('node:fs')
              .readdirSync(TMP)
              .filter((f: string) => f.endsWith('.pcm'))
              .map((f: string) => ({ file: f, bytes: statSync(resolve(TMP, f)).size }))
          : [];
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(items));
      });
  };

  return {
    name: 'piano-record',
    apply: 'serve',
    configureServer: install,
    // The published build behind the tunnel is served by preview, and that is
    // the only place a phone in another room can reach.
    configurePreviewServer: install,
  };
}
