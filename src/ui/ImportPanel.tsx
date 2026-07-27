// Bringing a score in, from a file or a link.
//
// Shows what the app understood before anything is saved: the title it found,
// how long the piece is, and — the part that matters — anything in the notation
// it can't grade. The worst failure this app has is waiting forever for a note
// it never understood, which reads as "it stopped following me". Saying so up
// front turns that into a known limitation instead of a mystery.

import { useRef, useState } from 'react';
import type { ScoreFacts } from '../score/analyse';
import { fetchScore, inspect, saveImported } from '../score/importer';

interface Props {
  onImported: () => void;
  onClose: () => void;
}

type Pending = { xml: string; facts: ScoreFacts };

export function ImportPanel({ onImported, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [url, setUrl] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const handle = async (load: () => Promise<ArrayBuffer>) => {
    setBusy(true);
    setError(null);
    setPending(null);
    try {
      setPending(await inspect(await load()));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!pending) return;
    try {
      saveImported({
        title: pending.facts.title,
        composer: pending.facts.composer,
        xml: pending.xml,
        tempo: pending.facts.tempo ?? 90,
        facts: pending.facts,
      });
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="import">
      <header className="bar">
        <button className="ghost" onClick={onClose}>
          ‹ Library
        </button>
        <div className="bar-title">
          <strong>Add music</strong>
        </div>
        <div className="bar-right" />
      </header>

      <section>
        <p className="hint">
          Sheet music in MusicXML format — <code>.musicxml</code>, <code>.xml</code> or{' '}
          <code>.mxl</code>. MuseScore exports these.
        </p>

        <button className="primary" disabled={busy} onClick={() => fileInput.current?.click()}>
          Choose a file
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".musicxml,.xml,.mxl,application/xml,text/xml"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handle(() => file.arrayBuffer());
            e.target.value = '';
          }}
        />

        <div className="or">or paste a link</div>
        <div className="setup-row">
          <input
            className="text-input"
            type="url"
            inputMode="url"
            placeholder="https://…/score.mxl"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <button
            className="ghost small"
            disabled={busy || !url.trim()}
            onClick={() => void handle(() => fetchScore(url))}
          >
            Fetch
          </button>
        </div>
      </section>

      {busy && <p className="hint">Reading…</p>}
      {error && <div className="alert">{error}</div>}

      {pending && (
        <section>
          <h2>Found</h2>
          <div className="found">
            <strong>{pending.facts.title || 'Untitled'}</strong>
            <span className="piece-sub">
              {pending.facts.composer || 'Unknown composer'} · {pending.facts.measures} bars
              {pending.facts.tempo ? ` · ♩=${Math.round(pending.facts.tempo)}` : ''}
            </span>
          </div>

          {pending.facts.warnings.length > 0 ? (
            <>
              <h2>Worth knowing</h2>
              <ul className="warnings">
                {pending.facts.warnings.map((w) => (
                  <li key={w.feature}>
                    <strong>{w.feature}</strong> — {w.effect}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="hint good-text">Nothing in this score that can't be followed.</p>
          )}

          <button className="primary" onClick={save}>
            Add to library
          </button>
        </section>
      )}
    </div>
  );
}
