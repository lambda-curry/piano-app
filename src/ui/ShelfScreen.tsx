// Home: what you're working on.
//
// The first thing seen on opening the app, because the question at that moment
// is "what do I practise?" — not "what do I own". Pieces underway sit at the
// top with how far through them you are; things you've said you want to play sit
// below; anything learned settles at the bottom, kept rather than hidden so
// there is visible evidence of progress.

import { useMemo } from 'react';
import { removeFromShelf, shelfItems, shelfProgress } from '../progress/shelf';
import { resetPiece } from '../progress/store';
import { timeAgo } from '../progress/when';
import { bundledPieces, importedPieces, type PlayablePiece } from '../score/piece';
import { ActionMenu } from './ActionMenu';

interface Props {
  onPick: (piece: PlayablePiece) => void;
  onLibrary: () => void;
  onProgress: () => void;
  onChanged: () => void;
  nonce: number;
}

export function ShelfScreen({ onPick, onLibrary, onProgress, onChanged, nonce }: Props) {
  const owned = useMemo(() => [...bundledPieces(), ...importedPieces()], [nonce]);
  const items = useMemo(
    () =>
      shelfItems()
        .map((item) => ({ item, piece: owned.find((p) => p.id === item.pieceId) }))
        // A piece can be removed from the library while still shelved.
        .filter(
          (x): x is { item: ReturnType<typeof shelfItems>[number]; piece: PlayablePiece } =>
            !!x.piece,
        ),
    [nonce, owned],
  );

  const working = items.filter((x) => !x.item.learned);
  const learned = items.filter((x) => x.item.learned);

  // A sensible first thing to play, for someone who has never opened this before.
  const suggestion = useMemo(
    () => owned.filter((p) => p.level !== null).sort((a, b) => (a.level ?? 0) - (b.level ?? 0))[0],
    [owned],
  );

  return (
    <div className="library">
      <header className="hero">
        <h1>Practice</h1>
        <button className="ghost" onClick={onProgress}>
          Progress
        </button>
      </header>

      {items.length === 0 && (
        <section className="empty-shelf">
          <p className="hint">
            Nothing on your shelf yet. Pick something to work on and it'll appear here with your
            progress.
          </p>
          {suggestion && (
            <button className="piece" onClick={() => onPick(suggestion)}>
              <span className="piece-main">
                <strong>Start with {suggestion.title}</strong>
                <span className="piece-sub">{suggestion.composer}</span>
              </span>
              <span className="piece-meta">
                <span className="chev">›</span>
              </span>
            </button>
          )}
          <button className="ghost add-music" onClick={onLibrary}>
            Browse your library
          </button>
        </section>
      )}

      {working.length > 0 && (
        <section>
          <h2>Working on</h2>
          {working.map(({ item, piece }) => {
            const done = shelfProgress(item);
            return (
              <div key={piece.id} className="piece-row">
                <button className="piece shelf-piece" onClick={() => onPick(piece)}>
                  <span className="piece-main">
                    <strong>{piece.title}</strong>
                    <span className="piece-sub">
                      {/* Distance and quality read as separate facts: the bar
                          fills as the end is reached, which is not the same as
                          playing it well, and one number cannot carry both. */}
                      {!item.stat ? (
                        'Not started'
                      ) : (
                        <>
                          {item.stat.furthestNotes} of {item.stat.totalNotes} notes
                          {item.stat.lastFumbles > 0 && (
                            <span className="fumble-note">
                              {' · '}
                              {item.stat.lastFumbles} fumbled
                            </span>
                          )}
                          {timeAgo(item.stat.lastPlayed) && (
                            <span className="when">{` · ${timeAgo(item.stat.lastPlayed)}`}</span>
                          )}
                        </>
                      )}
                    </span>
                    <span className="shelf-bar">
                      <span style={{ width: `${Math.round(done * 100)}%` }} />
                    </span>
                  </span>
                  <span className="piece-meta">
                    <span className="chev">›</span>
                  </span>
                </button>
                <ActionMenu
                  label={piece.title}
                  actions={[
                    {
                      label: 'Start this piece over',
                      onSelect: () => {
                        resetPiece(piece.id);
                        onChanged();
                      },
                    },
                    {
                      label: 'Take off shelf',
                      destructive: true,
                      onSelect: () => {
                        removeFromShelf(piece.id);
                        onChanged();
                      },
                    },
                  ]}
                />
              </div>
            );
          })}
        </section>
      )}

      {learned.length > 0 && (
        <section>
          <h2>Learned</h2>
          {learned.map(({ item, piece }) => (
            <button key={piece.id} className="piece" onClick={() => onPick(piece)}>
              <span className="piece-main">
                <strong>{piece.title}</strong>
                <span className="piece-sub">
                  All {item.stat?.totalNotes} notes · best{' '}
                  {Math.round((item.stat?.bestAccuracy ?? 0) * 100)}%
                  {timeAgo(item.stat?.lastPlayed) && (
                    <span className="when">{` · ${timeAgo(item.stat?.lastPlayed)}`}</span>
                  )}
                </span>
              </span>
              <span className="piece-meta good-text">✓</span>
            </button>
          ))}
        </section>
      )}

      {items.length > 0 && (
        <button className="ghost add-music" onClick={onLibrary}>
          Your library
        </button>
      )}
    </div>
  );
}
