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
import { Button, Screen, Section } from './kit';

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
    <Screen
      title="Add music"
      action={
        <Button variant="quiet" onClick={onClose}>
          ‹ Library
        </Button>
      }
    >
      <p className="mb-4 font-title text-sm leading-normal text-ink-muted">
        Sheet music in MusicXML format — <code className="font-mono text-xs">.musicxml</code>,{' '}
        <code className="font-mono text-xs">.xml</code> or{' '}
        <code className="font-mono text-xs">.mxl</code>. MuseScore exports these.
      </p>

      <Button block variant="primary" disabled={busy} onClick={() => fileInput.current?.click()}>
        Choose a file
      </Button>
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

      <div className="my-4 text-center font-label text-2xs uppercase tracking-caps text-ink-faint">
        or paste a link
      </div>
      <div className="flex gap-2">
        <input
          className="min-h-(--hit-target) flex-1 rounded-sharp border border-room-line bg-room-sunken px-3 font-mono text-sm text-ink placeholder:text-ink-faint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          type="url"
          inputMode="url"
          placeholder="https://…/score.mxl"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <Button
          className="shrink-0"
          disabled={busy || !url.trim()}
          onClick={() => void handle(() => fetchScore(url))}
        >
          Fetch
        </Button>
      </div>

      {busy && <p className="mt-4 font-title text-sm text-ink-muted">Reading…</p>}
      {error && (
        <div className="mt-4 rounded-sharp border border-fumbled/40 bg-fumbled/10 p-3 font-title text-sm text-fumbled">
          {error}
        </div>
      )}

      {pending && (
        <div className="mt-6">
          <Section title="Found">
            <div className="flex flex-col gap-1 p-4">
              <span className="font-title text-md font-medium text-ink">
                {pending.facts.title || 'Untitled'}
              </span>
              <span className="font-label text-xs tracking-wide text-ink-muted">
                {pending.facts.composer || 'Unknown composer'} · {pending.facts.measures} bars
                {pending.facts.tempo ? ` · ♩=${Math.round(pending.facts.tempo)}` : ''}
              </span>
            </div>
          </Section>

          {pending.facts.warnings.length > 0 ? (
            <Section title="Worth knowing">
              {/* Named rather than hidden: a score the app can't fully grade is
                  still worth importing, but not worth being surprised by. */}
              <ul className="flex flex-col gap-2 p-4">
                {pending.facts.warnings.map((w) => (
                  <li key={w.feature} className="font-title text-sm leading-normal text-ink-muted">
                    <strong className="text-ink">{w.feature}</strong> — {w.effect}
                  </li>
                ))}
              </ul>
            </Section>
          ) : (
            <p className="mb-6 font-title text-sm text-positive">
              Nothing in this score that can't be followed.
            </p>
          )}

          <Button block variant="primary" onClick={save}>
            Add to library
          </Button>
        </div>
      )}
    </Screen>
  );
}
