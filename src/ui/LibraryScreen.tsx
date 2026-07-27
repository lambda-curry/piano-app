import { useMemo } from 'react';
import { bundledPieces, importedPieces, type PlayablePiece } from '../score/piece';
import { removeImported } from '../score/importer';
import { load, resetPiece } from '../progress/store';
import { timeAgo } from '../progress/when';
import { addToShelf, onShelf, removeFromShelf } from '../progress/shelf';
import { ActionMenu } from './ActionMenu';

interface Props {
  onPick: (piece: PlayablePiece) => void;
  onShelfView: () => void;
  onImport: () => void;
  onBrowse: () => void;
  /** Called after the library changes on this screen, so the list rebuilds. */
  onChanged: () => void;
  /** Bumped by the parent after an import so the list rebuilds. */
  nonce: number;
}

const LEVEL_NAMES: Record<number, string> = {
  1: 'Getting started',
  2: 'Building up',
  3: 'Both hands',
  4: 'Stretching',
};

export function LibraryScreen({
  onPick,
  onImport,
  onBrowse,
  onShelfView,
  onChanged,
  nonce,
}: Props) {
  const progress = useMemo(() => load(), [nonce]);
  const imported = useMemo(() => importedPieces(), [nonce]);

  const grouped = useMemo(() => {
    const map = new Map<number, PlayablePiece[]>();
    for (const p of bundledPieces().sort((a, b) => (a.level ?? 0) - (b.level ?? 0))) {
      const level = p.level ?? 0;
      const list = map.get(level) ?? [];
      list.push(p);
      map.set(level, list);
    }
    return [...map.entries()];
  }, [nonce]);

  return (
    <div className="library">
      <header className="hero">
        <h1>Library</h1>
        <button className="ghost" onClick={onShelfView}>
          Shelf
        </button>
      </header>

      {grouped.map(([level, pieces]) => (
        <section key={level}>
          <h2>{LEVEL_NAMES[level] ?? `Level ${level}`}</h2>
          {pieces.map((p) => {
            const stat = progress.pieces[p.id];
            const shelved = onShelf(p.id);
            return (
              <div key={p.id} className="piece-row">
                <button className="piece" onClick={() => onPick(p)}>
                  <span className="piece-main">
                    <strong>{p.title}</strong>
                    <span className="piece-sub">
                      {p.composer}
                      {timeAgo(stat?.lastPlayed) && (
                        <span className="when">{` · ${timeAgo(stat?.lastPlayed)}`}</span>
                      )}
                    </span>
                  </span>
                  <span className="piece-meta">
                    {/* Only a completed run-through earns a percentage. Until
                      then, show how far she has actually got — a partial run
                      showing "100%" reads as mastered when it isn't. */}
                    {stat?.completed
                      ? `${Math.round(stat.bestAccuracy * 100)}%`
                      : stat?.furthestNotes && stat.totalNotes
                        ? `${stat.furthestNotes}/${stat.totalNotes}`
                        : ''}
                    <span className="chev">›</span>
                  </span>
                </button>
                {/* Shelving without playing: the "want to get to this" half of
                  what the shelf is for. */}
                <ActionMenu
                  label={p.title}
                  actions={[
                    shelved
                      ? {
                          label: 'Take off shelf',
                          onSelect: () => {
                            removeFromShelf(p.id);
                            onChanged();
                          },
                        }
                      : {
                          label: 'Add to shelf',
                          onSelect: () => {
                            addToShelf(p.id, 'wanted');
                            onChanged();
                          },
                        },
                    ...(stat
                      ? [
                          {
                            label: 'Start this piece over',
                            destructive: true,
                            onSelect: () => {
                              resetPiece(p.id);
                              onChanged();
                            },
                          },
                        ]
                      : []),
                  ]}
                />
              </div>
            );
          })}
        </section>
      ))}

      <section>
        <h2>Your music</h2>
        {imported.map((p) => (
          <div key={p.id} className="piece-row">
            <button className="piece" onClick={() => onPick(p)}>
              <span className="piece-main">
                <strong>{p.title}</strong>
                <span className="piece-sub">
                  {p.composer}
                  {p.warnings.length > 0 &&
                    ` · ${p.warnings.length} caveat${p.warnings.length > 1 ? 's' : ''}`}
                </span>
              </span>
              <span className="piece-meta">
                <span className="chev">›</span>
              </span>
            </button>
            <ActionMenu
              label={p.title}
              actions={[
                onShelf(p.id)
                  ? {
                      label: 'Take off shelf',
                      onSelect: () => {
                        removeFromShelf(p.id);
                        onChanged();
                      },
                    }
                  : {
                      label: 'Add to shelf',
                      onSelect: () => {
                        addToShelf(p.id, 'wanted');
                        onChanged();
                      },
                    },
                {
                  label: 'Delete from library',
                  destructive: true,
                  onSelect: () => {
                    removeImported(p.id);
                    removeFromShelf(p.id);
                    onChanged();
                  },
                },
              ]}
            />
          </div>
        ))}
        <div className="row-2">
          <button className="ghost add-music" onClick={onBrowse}>
            Browse music
          </button>
          <button className="ghost add-music" onClick={onImport}>
            Import a file
          </button>
        </div>
      </section>

      <footer className="lib-footer">
        <a href="/spike.html">Audio diagnostics</a>
      </footer>
    </div>
  );
}
