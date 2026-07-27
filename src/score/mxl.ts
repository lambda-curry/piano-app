// Reading .mxl — the zipped MusicXML container.
//
// This matters more than it sounds: MuseScore, far and away the biggest source
// of free scores, exports .mxl by default. Without unzipping, most real
// downloads would simply fail to open.
//
// No dependency needed. A .mxl is an ordinary ZIP, and browsers can inflate raw
// deflate streams natively, so this reads the archive's own directory and hands
// the compressed bytes to the platform.

/** A ZIP entry we care about: its name and its raw bytes. */
interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Reads entries by walking the ZIP's End of Central Directory.
 *
 * Deliberately not by scanning for local file headers: those can carry
 * zero-length sizes with the real values in a trailing descriptor, which is
 * unreadable without knowing where the data ends. The central directory always
 * has the true sizes.
 */
async function readZip(buffer: ArrayBuffer): Promise<ZipEntry[]> {
  const bytes = new Uint8Array(buffer);
  const view = dv(bytes);

  // EOCD is at the end, after a comment of unknown length — scan backwards.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0 && i > bytes.length - 22 - 0xffff; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip archive');

  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];

  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;

    const method = view.getUint16(at + 10, true);
    const compressedSize = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const localAt = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));

    // The local header repeats the name and extra fields, at its own lengths.
    const localNameLen = view.getUint16(localAt + 26, true);
    const localExtraLen = view.getUint16(localAt + 28, true);
    const dataAt = localAt + 30 + localNameLen + localExtraLen;
    const raw = bytes.subarray(dataAt, dataAt + compressedSize);

    entries.push({ name, data: method === 0 ? raw : await inflateRaw(raw) });
    at += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

/**
 * Extracts the score from a .mxl container.
 *
 * The archive names its own entry point in META-INF/container.xml rather than
 * using a fixed filename, so that is consulted first; the fallbacks exist
 * because not every exporter writes a well-formed container.
 */
export async function readMxl(buffer: ArrayBuffer): Promise<string> {
  const entries = await readZip(buffer);
  const text = (e: ZipEntry) => new TextDecoder().decode(e.data);

  const container = entries.find((e) => e.name === 'META-INF/container.xml');
  if (container) {
    const path = /full-path\s*=\s*"([^"]+)"/.exec(text(container))?.[1];
    const target = path && entries.find((e) => e.name === path);
    if (target) return text(target);
  }

  // Fall back to the first score-looking entry outside the metadata folder.
  const guess = entries.find(
    (e) => !e.name.startsWith('META-INF/') && /\.(musicxml|xml)$/i.test(e.name),
  );
  if (guess) return text(guess);

  throw new Error('no MusicXML found inside the .mxl file');
}

/** True when the bytes begin with a ZIP signature. */
export const looksZipped = (buffer: ArrayBuffer) =>
  buffer.byteLength > 4 && dv(new Uint8Array(buffer)).getUint32(0, true) === 0x04034b50;
