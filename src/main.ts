// Device spike. The one question: does real-time polyphonic note detection work
// in Chrome on Jackie's Android? Runs both candidate detectors on the same live
// mic feed and reports what each actually costs on the device.

import { AmtDetector, AUDIO_N_SAMPLES } from './amt';
import { LiteDetector, midiToName } from './lite';
import { Mic } from './mic';
import { CASES, describe, score, synthesize } from './selftest';

const $ = (id: string) => document.getElementById(id)!;

const mic = new Mic(AUDIO_N_SAMPLES);
const amt = new AmtDetector();
const lite = new LiteDetector(8192);

let running = false;
let amtEnabled = true;

const stats = {
  amtRuns: 0,
  amtTotalMs: 0,
  amtMaxMs: 0,
  amtDrops: 0,
  liteRuns: 0,
  liteTotalMs: 0,
  liteMaxMs: 0,
};

function renderKeys(el: HTMLElement, pitches: number[], onsets: number[] = []): void {
  if (!pitches.length) {
    el.innerHTML = '<span class="muted">—</span>';
    return;
  }
  el.innerHTML = pitches
    .map((p) => {
      const hit = onsets.includes(p) ? ' hit' : '';
      return `<span class="note${hit}">${midiToName(p)}</span>`;
    })
    .join('');
}

function updateStats(): void {
  const amtAvg = stats.amtRuns ? stats.amtTotalMs / stats.amtRuns : 0;
  const liteAvg = stats.liteRuns ? stats.liteTotalMs / stats.liteRuns : 0;

  $('amt-stats').textContent = stats.amtRuns
    ? `avg ${amtAvg.toFixed(0)}ms · max ${stats.amtMaxMs.toFixed(0)}ms · ${stats.amtRuns} runs · ${stats.amtDrops} dropped`
    : 'no runs yet';

  $('lite-stats').textContent = stats.liteRuns
    ? `avg ${liteAvg.toFixed(1)}ms · max ${stats.liteMaxMs.toFixed(1)}ms · ${stats.liteRuns} runs`
    : 'no runs yet';

  // The headline number: a 2s window analysed in avg ms means we can refresh
  // this often at 100% duty cycle.
  const verdict = $('verdict');
  if (stats.amtRuns > 3) {
    verdict.style.display = 'block';
    const realtimeFactor = 2000 / amtAvg;
    const ok = realtimeFactor >= 4;
    verdict.className = ok ? 'verdict good' : realtimeFactor >= 2 ? 'verdict warn' : 'verdict bad';
    verdict.textContent = ok
      ? `AMT runs ${realtimeFactor.toFixed(1)}× real-time — viable for live grading.`
      : realtimeFactor >= 2
        ? `AMT runs ${realtimeFactor.toFixed(1)}× real-time — usable but tight; lite path likely better.`
        : `AMT runs ${realtimeFactor.toFixed(1)}× real-time — too slow on this device; use the lite path.`;
  }
}

async function loop(): Promise<void> {
  if (!running) return;

  const level = mic.rms();
  const pct = Math.min(100, level * 400);
  ($('level-bar') as HTMLElement).style.width = `${pct}%`;
  $('level-val').textContent = level.toFixed(4);

  if (mic.hasFullBuffer) {
    const window = mic.read(AUDIO_N_SAMPLES);

    const liteRes = lite.analyse(window);
    stats.liteRuns++;
    stats.liteTotalMs += liteRes.ms;
    stats.liteMaxMs = Math.max(stats.liteMaxMs, liteRes.ms);
    renderKeys($('lite-notes'), liteRes.pitches);
    $('lite-onset').textContent = liteRes.onset ? 'ONSET' : '';
    $('lite-last').textContent = `${liteRes.ms.toFixed(1)}ms`;

    if (amtEnabled && amt.ready) {
      if (amt.inFlight) {
        stats.amtDrops++;
      } else {
        void amt.analyse(window).then((res) => {
          if (!res) return;
          stats.amtRuns++;
          stats.amtTotalMs += res.ms;
          stats.amtMaxMs = Math.max(stats.amtMaxMs, res.ms);
          renderKeys($('amt-notes'), res.pitches, res.onsetPitches);
          $('amt-last').textContent = `${res.ms.toFixed(0)}ms`;
        });
      }
    }
  }

  updateStats();
  setTimeout(() => void loop(), 120);
}

$('start').addEventListener('click', async () => {
  const btn = $('start') as HTMLButtonElement;
  btn.disabled = true;

  try {
    btn.textContent = 'Requesting mic…';
    await mic.start();
    $('rate').textContent = mic.resampling
      ? `${mic.sampleRate} Hz → 22050 (resampling)`
      : `${mic.sampleRate} Hz native`;

    btn.textContent = 'Loading model…';
    const backend = await amt.load();
    $('backend').textContent = backend;

    running = true;
    btn.textContent = 'Running';
    $('stop').removeAttribute('disabled');
    void loop();
  } catch (err) {
    btn.disabled = false;
    btn.textContent = 'Start listening';
    $('error').textContent = String(err);
    $('error').classList.add('visible');
  }
});

$('stop').addEventListener('click', async () => {
  running = false;
  await mic.stop();
  ($('start') as HTMLButtonElement).disabled = false;
  ($('start') as HTMLButtonElement).textContent = 'Start listening';
  ($('stop') as HTMLButtonElement).setAttribute('disabled', '');
});

$('toggle-amt').addEventListener('click', () => {
  amtEnabled = !amtEnabled;
  $('toggle-amt').textContent = amtEnabled ? 'AMT: on' : 'AMT: off';
  $('toggle-amt').classList.toggle('off', !amtEnabled);
});

// Self-test: correctness and timing without a piano or a microphone.
$('selftest').addEventListener('click', async () => {
  const btn = $('selftest') as HTMLButtonElement;
  const out = $('selftest-out');
  btn.disabled = true;
  out.innerHTML = '<div class="muted">Loading model…</div>';

  try {
    if (!amt.ready) {
      const backend = await amt.load();
      $('backend').textContent = backend;
    }

    const rows: string[] = [];
    const lines: string[] = [];

    for (const c of CASES) {
      const audio = synthesize(c.notes);
      const liteRes = lite.analyse(audio);
      const amtRes = await amt.analyse(audio);

      const ls = score(c.notes, liteRes.pitches);
      const as = amtRes ? score(c.notes, amtRes.pitches) : null;

      const verdictCls = (s: typeof ls, total: number) =>
        s.hits === total && s.extra.length === 0 ? 'good' : s.hits === total ? 'warn' : 'bad';

      rows.push(`
        <div class="case">
          <div class="case-name">${c.name} <span class="muted">${describe(c.notes)}</span></div>
          <div class="case-row">
            <span class="tag ${as ? verdictCls(as, c.notes.length) : 'bad'}">AMT</span>
            <span>${amtRes ? describe(amtRes.pitches) || '—' : 'failed'}</span>
            <span class="muted">${amtRes ? `${amtRes.ms.toFixed(0)}ms` : ''}</span>
          </div>
          <div class="case-row">
            <span class="tag ${verdictCls(ls, c.notes.length)}">Lite</span>
            <span>${describe(liteRes.pitches) || '—'}</span>
            <span class="muted">${liteRes.ms.toFixed(1)}ms</span>
          </div>
        </div>`);

      lines.push(
        `${c.name} | expected ${describe(c.notes)} | AMT ${amtRes ? describe(amtRes.pitches) : 'fail'} (${amtRes?.ms.toFixed(0)}ms) | Lite ${describe(liteRes.pitches)} (${liteRes.ms.toFixed(1)}ms)`,
      );
    }

    out.innerHTML = rows.join('');
    console.log('[selftest]\n' + lines.join('\n'));
  } catch (err) {
    out.innerHTML = `<div class="bad-text">${String(err)}</div>`;
    console.error('[selftest] failed', err);
  } finally {
    btn.disabled = false;
  }
});

// Exposed for console-driven profiling; this is a diagnostic tool, not a product.
Object.assign(window as unknown as Record<string, unknown>, {
  __spike: {
    amt,
    lite,
    mic,
    synthesize,
    bench: async () => (await import('./bench')).benchAll(),
    profile: async (b?: string) => (await import('./bench')).profileOps(b),
  },
});

// Device facts, so a result is attributable to a specific phone.
const nav = navigator as Navigator & { deviceMemory?: number };
$('device').textContent = [
  `${nav.hardwareConcurrency ?? '?'} cores`,
  nav.deviceMemory ? `${nav.deviceMemory}GB` : null,
  /Android/i.test(nav.userAgent) ? 'Android' : /iPhone|iPad/.test(nav.userAgent) ? 'iOS' : 'desktop',
]
  .filter(Boolean)
  .join(' · ');
$('secure').textContent = window.isSecureContext ? 'secure ✓' : 'INSECURE — mic will fail';
if (!window.isSecureContext) $('secure').classList.add('bad-text');
