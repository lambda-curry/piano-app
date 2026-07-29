import { useMemo, useState } from 'react';
import { exportBackup, importBackup, useProgress, weakNotes } from '../progress/store';
import { midiToName } from '../audio/lite';
import { applyTheme, loadTheme, THEMES, type ThemeId } from '../design/theme';
import { setSetting, useSetting } from '../settings';
import { Button, Meter, Screen, Section, Segmented, Stat } from './kit';

interface Props {
  onBack: () => void;
}

export function ProgressScreen({ onBack }: Props) {
  const [theme, setTheme] = useState<ThemeId>(loadTheme);
  const debugTools = useSetting('debugTools');
  const data = useProgress();
  const weak = useMemo(() => weakNotes(data).slice(0, 12), [data]);

  const download = () => {
    const blob = new Blob([exportBackup()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `piano-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const upload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void file.text().then((text) => {
      // Nothing to do on success: the store notifies its subscribers, so every
      // screen showing progress re-reads on its own.
      if (!importBackup(text)) alert('That file was not a valid progress backup.');
    });
  };

  return (
    <Screen
      title="Progress"
      action={
        <Button variant="quiet" onClick={onBack}>
          ‹ Library
        </Button>
      }
    >
      <div className="mb-6 flex gap-2">
        <Stat value={data.totalSessions} label="sessions" />
        <Stat value={data.totalNotesPlayed} label="notes played" />
        <Stat value={Object.keys(data.notes).length} label="notes seen" />
      </div>

      <Section title="Notes to work on">
        {weak.length === 0 ? (
          <p className="p-4 font-title text-sm text-ink-muted">
            Play a few pieces and the notes you find hardest will show up here.
          </p>
        ) : (
          weak.map((w) => (
            <div
              key={w.pitch}
              className="grid grid-cols-[4ch_1fr_auto_auto] items-center gap-3 border-b border-room-line px-4 py-3 last:border-b-0"
            >
              <span className="font-mono text-sm text-ink">{midiToName(w.pitch)}</span>
              <Meter value={w.accuracy} />
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                {Math.round(w.accuracy * 100)}%
              </span>
              {/* Speed sits beside accuracy because a note played right after two
                  seconds of hunting isn't learned, it's being worked out. */}
              <span className="w-10 text-right font-mono text-xs tabular-nums text-ink-faint">
                {(w.meanHesitationMs / 1000).toFixed(1)}s
              </span>
            </div>
          ))
        )}
      </Section>

      <section className="mb-6">
        <h2 className="mb-2 font-label text-2xs font-medium uppercase tracking-caps text-ink-muted">
          Appearance
        </h2>
        <p className="mb-3 font-title text-sm leading-normal text-ink-muted">
          The score stays on paper either way — notation is far more legible dark on light. This
          changes the room around it.
        </p>
        <Segmented
          label="Theme"
          value={theme}
          onChange={(id) => {
            setTheme(id);
            applyTheme(id);
          }}
          options={THEMES.map((t) => ({ value: t.id, label: t.name }))}
        />
      </section>

      {/* Only visible once it has been switched on, so it stays out of the way
          of anyone who has no use for it — but can always be switched off. */}
      {debugTools && (
        <section className="mb-6">
          <h2 className="mb-2 font-label text-2xs font-medium uppercase tracking-caps text-ink-muted">
            Developer tools
          </h2>
          <p className="mb-3 font-title text-sm leading-normal text-ink-muted">
            Session recording is available while this is on. It uploads the audio it captures to
            whoever is running the server, so leave it off unless you were asked to record
            something.
          </p>
          <Button onClick={() => setSetting('debugTools', false)}>Turn off</Button>
        </section>
      )}

      <section>
        <h2 className="mb-2 font-label text-2xs font-medium uppercase tracking-caps text-ink-muted">
          Backup
        </h2>
        <p className="mb-3 font-title text-sm leading-normal text-ink-muted">
          Progress lives only on this phone. Clearing site data would erase it, so keep a copy.
        </p>
        <div className="flex gap-2">
          <Button className="flex-1" onClick={download}>
            Export
          </Button>
          <label className="flex flex-1 min-h-(--hit-target) cursor-pointer items-center justify-center rounded-sharp border border-room-line bg-room-raised px-5 font-label text-sm font-medium uppercase tracking-label text-ink hover:border-ink-faint">
            Import
            <input type="file" accept="application/json" onChange={upload} hidden />
          </label>
        </div>
      </section>
    </Screen>
  );
}
