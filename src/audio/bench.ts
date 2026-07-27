// Backend benchmark. The spike's headline number turned out to be far worse
// than Spotify's published figures, so measure where the time actually goes and
// which tfjs backend the model is happiest on — the answer decides whether live
// AMT is viable on a phone at all.

import * as tf from '@tensorflow/tfjs';
import { AUDIO_N_SAMPLES } from './amt';
import { synthesize } from './selftest';

export interface BenchRow {
  backend: string;
  loadMs: number;
  warmupMs: number;
  meanMs: number;
  minMs: number;
  runs: number[];
  error?: string;
}

const OUTPUTS = ['Identity_1', 'Identity_2', 'Identity'];

/**
 * Times raw `model.execute` on a single frame — no framing, no readback — so the
 * result is the model's true forward-pass cost on this backend.
 */
export async function benchBackend(backend: string, iterations = 5): Promise<BenchRow> {
  const row: BenchRow = { backend, loadMs: 0, warmupMs: 0, meanMs: 0, minMs: 0, runs: [] };

  try {
    if (backend === 'wasm') {
      const wasm = await import('@tensorflow/tfjs-backend-wasm');
      // Serve the .wasm binaries from node_modules rather than the CDN, which the
      // page's origin policy blocks and which wouldn't work offline anyway.
      wasm.setWasmPaths('/wasm/');
    }
    const ok = await tf.setBackend(backend);
    if (!ok) throw new Error(`backend ${backend} unavailable`);
    await tf.ready();

    const t0 = performance.now();
    const model = await tf.loadGraphModel('/model/model.json');
    row.loadMs = performance.now() - t0;

    const audio = synthesize([60, 64, 67]);
    const input = tf.tensor(audio, [1, AUDIO_N_SAMPLES, 1]);

    const t1 = performance.now();
    const warm = model.execute(input, OUTPUTS) as tf.Tensor[];
    await warm[0].data();
    warm.forEach((t) => t.dispose());
    row.warmupMs = performance.now() - t1;

    for (let i = 0; i < iterations; i++) {
      const t = performance.now();
      const out = model.execute(input, OUTPUTS) as tf.Tensor[];
      await out[0].data(); // force completion — GPU work is async
      out.forEach((o) => o.dispose());
      row.runs.push(performance.now() - t);
    }

    row.meanMs = row.runs.reduce((a, b) => a + b, 0) / row.runs.length;
    row.minMs = Math.min(...row.runs);

    input.dispose();
    model.dispose();
  } catch (err) {
    row.error = String(err);
  }

  return row;
}

export async function benchAll(): Promise<BenchRow[]> {
  const rows: BenchRow[] = [];
  for (const b of ['webgl', 'wasm', 'cpu']) {
    rows.push(await benchBackend(b));
  }
  return rows;
}

/** Per-op cost on the current backend — finds a single pathological op if one exists. */
export async function profileOps(backend = 'webgl', top = 12) {
  if (backend === 'wasm') {
    const wasm = await import('@tensorflow/tfjs-backend-wasm');
    wasm.setWasmPaths('/wasm/');
  }
  await tf.setBackend(backend);
  await tf.ready();

  const model = await tf.loadGraphModel('/model/model.json');
  const audio = synthesize([60, 64, 67]);
  const input = tf.tensor(audio, [1, AUDIO_N_SAMPLES, 1]);

  // Warm up so shader compilation isn't attributed to an op.
  const w = model.execute(input, OUTPUTS) as tf.Tensor[];
  await w[0].data();
  w.forEach((t) => t.dispose());

  const info = await tf.profile(async () => {
    const out = model.execute(input, OUTPUTS) as tf.Tensor[];
    await out[0].data();
    out.forEach((o) => o.dispose());
  });

  const byOp = new Map<string, { ms: number; count: number }>();
  for (const k of info.kernels) {
    const cur = byOp.get(k.name) ?? { ms: 0, count: 0 };
    cur.ms += (k.kernelTimeMs as number) ?? 0;
    cur.count += 1;
    byOp.set(k.name, cur);
  }

  const ranked = [...byOp.entries()]
    .map(([name, v]) => ({ name, ms: Math.round(v.ms), count: v.count }))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, top);

  input.dispose();
  model.dispose();

  return {
    backend,
    totalKernelMs: Math.round(ranked.reduce((a, b) => a + b.ms, 0)),
    kernels: info.kernels.length,
    ranked,
  };
}
