import { useMemo } from 'react';
import { LIBRARY } from '../score/library';
import type { PieceSource } from '../score/musicxml';
import { load } from '../progress/store';

interface Props {
  onPick: (piece: PieceSource) => void;
  onProgress: () => void;
}

const LEVEL_NAMES: Record<number, string> = {
  1: 'Getting started',
  2: 'Building up',
  3: 'Both hands',
  4: 'Stretching',
};

export function LibraryScreen({ onPick, onProgress }: Props) {
  const progress = useMemo(() => load(), []);

  const grouped = useMemo(() => {
    const map = new Map<number, PieceSource[]>();
    for (const p of [...LIBRARY].sort((a, b) => a.level - b.level)) {
      const list = map.get(p.level) ?? [];
      list.push(p);
      map.set(p.level, list);
    }
    return [...map.entries()];
  }, []);

  return (
    <div className="library">
      <header className="hero">
        <h1>Piano</h1>
        <button className="ghost" onClick={onProgress}>
          Progress
        </button>
      </header>

      {grouped.map(([level, pieces]) => (
        <section key={level}>
          <h2>{LEVEL_NAMES[level] ?? `Level ${level}`}</h2>
          {pieces.map((p) => {
            const stat = progress.pieces[p.id];
            return (
              <button key={p.id} className="piece" onClick={() => onPick(p)}>
                <span className="piece-main">
                  <strong>{p.title}</strong>
                  <span className="piece-sub">{p.composer}</span>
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
            );
          })}
        </section>
      ))}

      <footer className="lib-footer">
        <a href="/spike.html">Audio diagnostics</a>
      </footer>
    </div>
  );
}
