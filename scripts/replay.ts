// Replays a recorded practice session through the detector.
//
// Usage: pnpm replay [recordings/<name>]
//
// This closes the loop that synthetic tests cannot: it runs the exact detector
// the app uses over the exact audio a real keyboard produced, against the score
// that was on screen. A threshold change can then be judged by whether real
// notes are found, at what latency, and with how many spurious extras — rather
// than by whether an idealised tone still works.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { LiteDetector } from '../src/audio/lite';

const WINDOW = 4096;
const HOP = 512;
const DIR = resolve(process.cwd(), 'recordings');

interface Meta {
  pieceId: string;
  hand: string;
  mode: string;
  sampleRate: number;
  steps: { index: number; pitches: number[]; beat: number }[];
  events: { atMs: number; kind: string; pitch?: number }[];
}

/** Minimal 16-bit PCM WAV reader — enough for what the recorder writes. */
function readWav(path: string): { samples: Float32Array; sampleRate: number } {
  const buf = readFileSync(path);
  const sampleRate = buf.readUInt32LE(24);
  const bits = buf.readUInt16LE(34);
  if (bits !== 16) throw new Error(`expected 16-bit PCM, got ${bits}`);

  // Walk the chunk list rather than assuming data starts at 44.
  let offset = 12;
  while (offset < buf.length - 8) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'data') {
      const n = Math.floor(size / 2);
      const samples = new Float32Array(n);
      for (let i = 0; i < n; i++) samples[i] = buf.readInt16LE(offset + 8 + i * 2) / 0x8000;
      return { samples, sampleRate };
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error('no data chunk');
}

function pick(): string {
  const arg = process.argv[2];
  if (arg) return arg.replace(/\.(wav|json)$/, '');
  if (!existsSync(DIR)) throw new Error('no recordings/ directory yet — record a session first');
  const names = readdirSync(DIR)
    .filter((f) => f.endsWith('.wav'))
    .sort();
  if (!names.length) throw new Error('recordings/ is empty — record a session first');
  return resolve(DIR, names[names.length - 1].replace(/\.wav$/, ''));
}

const base = pick();
const { samples, sampleRate } = readWav(`${base}.wav`);
const meta: Meta = JSON.parse(readFileSync(`${base}.json`, 'utf8'));

const playable = meta.steps.filter((s) => s.pitches.length);
console.log(`\n${meta.pieceId} · ${meta.hand} hand · ${meta.mode} mode`);
console.log(
  `${(samples.length / sampleRate).toFixed(1)}s @ ${sampleRate}Hz · ${playable.length} notes expected\n`,
);

// Replay the app's own logic, including the guards the listener applies — without
// them the numbers here describe a detector the app doesn't actually run.
const REFRACTORY_MS = 80;
const WINDOW_MS = (WINDOW / 22050) * 1000;
const DEDUPE_MS = Math.round(WINDOW_MS) + 60;

const detector = new LiteDetector(WINDOW);
let idx = 0;
const hits: { pitch: number; atMs: number }[] = [];
let extraOnsets = 0;
let lastAcceptedAt = -Infinity;
const lastByPitch = new Map<number, number>();

for (let start = 0; start + WINDOW <= samples.length; start += HOP) {
  if (idx >= playable.length) break;
  const atMs = ((start + WINDOW) / sampleRate) * 1000;
  // Always analyse, so each pitch's floor stays continuous; suppression applies
  // to acceptance only. This mirrors the listener exactly.
  const res = detector.verify(samples.subarray(start, start + WINDOW), playable[idx].pitches);
  if (atMs - lastAcceptedAt < REFRACTORY_MS) continue;

  const fresh = res.present.filter((p) => atMs - (lastByPitch.get(p) ?? -Infinity) >= DEDUPE_MS);
  if (fresh.length) {
    for (const p of fresh) {
      lastByPitch.set(p, atMs);
      detector.markAccepted(p);
    }
    lastAcceptedAt = atMs;
    hits.push({ pitch: fresh[0], atMs });
    idx++;
  } else if (res.onset) {
    extraOnsets++;
  }
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const name = (m: number) => `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`;

console.log(`detected ${hits.length}/${playable.length} expected notes`);
console.log(`unmatched onsets (wrong notes or noise): ${extraOnsets}`);

if (hits.length < playable.length) {
  const stuckOn = playable[hits.length];
  console.log(
    `\nSTALLED waiting for ${stuckOn.pitches.map(name).join('+')} (note ${hits.length + 1})`,
  );
  const lastAt = hits.length ? hits[hits.length - 1].atMs : 0;
  console.log(
    `last detection at ${(lastAt / 1000).toFixed(2)}s, audio runs to ${(samples.length / sampleRate).toFixed(2)}s`,
  );
}

// Gaps between detections show whether the detector kept pace or fell behind.
if (hits.length > 1) {
  const gaps = hits.slice(1).map((h, i) => h.atMs - hits[i].atMs);
  const sorted = [...gaps].sort((a, b) => a - b);
  console.log(
    `\ninter-note gaps: min ${Math.round(sorted[0])}ms · median ${Math.round(sorted[Math.floor(sorted.length / 2)])}ms · max ${Math.round(sorted[sorted.length - 1])}ms`,
  );
}

// What the live run actually did, for comparison against this replay.
const live = meta.events.filter((e) => e.kind === 'detected');
console.log(`\nlive run detected ${live.length} notes; this replay found ${hits.length}`);
if (live.length !== hits.length) {
  console.log(
    '(a difference means the live path saw something the offline replay does not — check gate/refractory)',
  );
}

console.log('\nfirst 12 detections:');
for (const h of hits.slice(0, 12))
  console.log(`  ${(h.atMs / 1000).toFixed(2)}s  ${name(h.pitch)}`);
