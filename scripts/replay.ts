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
import { Mic } from '../src/audio/mic';
import { AUDIO_N_SAMPLES } from '../src/audio/constants';
import { Listener } from '../src/engine/listener';
import { Matcher, type Mode, type PlayedNote } from '../src/engine/matcher';

const DIR = resolve(process.cwd(), 'recordings');

interface Meta {
  pieceId: string;
  hand: string;
  mode: string;
  sampleRate: number;
  buildId?: string;
  steps: { index: number; pitches: number[]; beat: number; duration?: number }[];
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
console.log(
  `\n${meta.pieceId} · ${meta.hand} hand · ${meta.mode} mode · build ${meta.buildId ?? 'unstamped'}`,
);
console.log(
  `${(samples.length / sampleRate).toFixed(1)}s @ ${sampleRate}Hz · ${playable.length} notes expected\n`,
);

// Drive the real Listener and the real Matcher over the recorded audio.
//
// Nothing here reimplements detection. An earlier version of this script had its
// own copy of the accept/dedupe/refractory logic and a comment claiming it
// mirrored the listener; it had drifted, it never ran the matcher at all, and so
// it reported a clean bill of health on a session where the live app walked
// through half a piece on room noise. A harness that can't reproduce the bug is
// worse than no harness, because it argues against the person reporting it.

const HOP = 512;
const TICK_MS = 120;
const STALL_RECOVERY_MS = 6000;

const steps = playable.map((s) => ({
  index: s.index,
  pitches: s.pitches,
  beat: s.beat,
  duration: s.duration ?? 1,
}));

const mic = new Mic(AUDIO_N_SAMPLES);
let clock = 0;

const hits: { pitch: number; atMs: number; ratio: number; rise: number; rival: number }[] = [];
const wrongs: { pitch: number; atMs: number }[] = [];
let extraOnsets = 0;

const matcher = new Matcher(steps, { mode: meta.mode as Mode });

const listener = new Listener(
  {
    onNotes: (notes: PlayedNote[]) => {
      for (const n of notes) {
        const st = listener.stats.find((x) => x.midi === n.pitch);
        hits.push({
          pitch: n.pitch,
          atMs: clock,
          ratio: st ? st.score / st.total : 0,
          rise: st ? st.score / Math.max(st.floor, 1e-9) : 0,
          rival: st ? st.rival / Math.max(st.score, 1e-9) : 0,
        });
      }
      matcher.observe(
        notes.map((n) => ({ ...n, at: clock })),
        clock,
      );
    },
    onWrongNote: (pitch: number) => {
      wrongs.push({ pitch, atMs: clock });
      matcher.markWrong();
      matcher.observeWrong(pitch, clock);
    },
  },
  { mic, now: () => clock },
);

matcher.start(0);
listener.setTargets(matcher.activePitches);

let lastTick = 0;
for (let pos = 0; pos + HOP <= samples.length; pos += HOP) {
  mic.feed(samples.subarray(pos, pos + HOP));
  clock = ((pos + HOP) / sampleRate) * 1000;

  // The app re-points the listener from a 120ms interval, not every frame.
  if (clock - lastTick >= TICK_MS) {
    lastTick = clock;
    const stalled = matcher.stalledMs(clock) > STALL_RECOVERY_MS;
    listener.setTargets(stalled ? matcher.recoveryPitches() : matcher.activePitches);
    matcher.tick(clock);
  }

  listener.pump();
  if (matcher.finished) break;
}

const outcomes = matcher.allResults.reduce<Record<string, number>>((acc, r) => {
  acc[r.outcome] = (acc[r.outcome] ?? 0) + 1;
  return acc;
}, {});

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const name = (m: number) => `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`;

console.log(`detected ${hits.length}/${playable.length} expected notes`);
console.log(`wrong notes named: ${wrongs.length}`);
console.log(
  `steps completed: ${matcher.allResults.length}/${playable.length}` +
    (matcher.allResults.length
      ? ` (${Object.entries(outcomes)
          .map(([k, v]) => `${v} ${k}`)
          .join(', ')})`
      : ''),
);
if (wrongs.length) {
  const byPitch = [...new Set(wrongs.map((w) => w.pitch))].sort((a, b) => a - b);
  console.log(`wrong-note pitches: ${byPitch.map(name).join(', ')}`);
}
void extraOnsets;

if (matcher.currentIndex < playable.length) {
  const stuckOn = playable[Math.min(matcher.currentIndex, playable.length - 1)];
  console.log(
    `\nSTALLED waiting for ${stuckOn.pitches.map(name).join('+')} (note ${matcher.currentIndex + 1})`,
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
    '(this harness runs the real Listener and Matcher, so a gap now means the ' +
      'recorded run differs — device cadence, or code that has changed since)',
  );
}

console.log('\nevidence per accepted note (share of spectrum · rise over floor · rival ratio):');
for (const h of hits)
  console.log(
    `  ${(h.atMs / 1000).toFixed(2)}s ${name(h.pitch).padEnd(4)} share ${(h.ratio * 100).toFixed(1)}%  rise ${h.rise.toFixed(1)}x  rival ${h.rival.toFixed(2)}`,
  );

console.log('\nfirst 12 detections:');
for (const h of hits.slice(0, 12))
  console.log(`  ${(h.atMs / 1000).toFixed(2)}s  ${name(h.pitch)}`);
