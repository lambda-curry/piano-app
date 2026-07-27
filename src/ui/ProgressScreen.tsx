import { useMemo, useState } from 'react';
import { exportBackup, importBackup, load, weakNotes } from '../progress/store';
import { midiToName } from '../audio/lite';
import { applyTheme, loadTheme, THEMES, type ThemeId } from '../design/theme';

interface Props {
  onBack: () => void;
}

export function ProgressScreen({ onBack }: Props) {
  const [nonce, setNonce] = useState(0);
  const [theme, setTheme] = useState<ThemeId>(loadTheme);
  const data = useMemo(() => load(), [nonce]);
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
      if (importBackup(text)) setNonce((n) => n + 1);
      else alert('That file was not a valid progress backup.');
    });
  };

  return (
    <div className="progress">
      <header className="bar">
        <button className="ghost" onClick={onBack}>
          ‹ Library
        </button>
        <div className="bar-title">
          <strong>Progress</strong>
        </div>
        <div className="bar-right" />
      </header>

      <div className="stat-row">
        <div className="stat">
          <span className="big">{data.totalSessions}</span>
          <span className="label">sessions</span>
        </div>
        <div className="stat">
          <span className="big">{data.totalNotesPlayed}</span>
          <span className="label">notes played</span>
        </div>
        <div className="stat">
          <span className="big">{Object.keys(data.notes).length}</span>
          <span className="label">notes seen</span>
        </div>
      </div>

      <section>
        <h2>Notes to work on</h2>
        {weak.length === 0 ? (
          <p className="hint">
            Play a few pieces and the notes you find hardest will show up here.
          </p>
        ) : (
          <div className="weak-list">
            {weak.map((w) => (
              <div key={w.pitch} className="weak">
                <span className="weak-note">{midiToName(w.pitch)}</span>
                <div className="weak-bar">
                  <div style={{ width: `${Math.round(w.accuracy * 100)}%` }} />
                </div>
                <span className="weak-pct">{Math.round(w.accuracy * 100)}%</span>
                <span className="weak-hes">{(w.meanHesitationMs / 1000).toFixed(1)}s</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2>Appearance</h2>
        <p className="hint">
          The score stays on paper either way — notation is far more legible dark on light. This
          changes the room around it.
        </p>
        <div className="seg">
          {THEMES.map((t) => (
            <button
              key={t.id}
              className={theme === t.id ? 'on' : ''}
              onClick={() => {
                setTheme(t.id);
                applyTheme(t.id);
              }}
            >
              {t.name}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2>Backup</h2>
        <p className="hint">
          Progress lives only on this phone. Clearing site data would erase it, so keep a copy.
        </p>
        <div className="row-2">
          <button className="ghost" onClick={download}>
            Export
          </button>
          <label className="ghost as-button">
            Import
            <input type="file" accept="application/json" onChange={upload} hidden />
          </label>
        </div>
      </section>
    </div>
  );
}
