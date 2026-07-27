// Home: what you're working on.
//
// The first thing seen on opening the app, because the question at that moment
// is "what do I practise?" — not "what do I own". Pieces underway sit at the
// top with how far through them you are; things you've said you want to play sit
// below; anything learned settles at the bottom, kept rather than hidden so
// there is visible evidence of progress.

import { useMemo, useState } from 'react';
import { removeFromShelf, shelfItems, shelfProgress } from '../progress/shelf';
import { acknowledgeRescore, rescoredFromV1, resetPiece } from '../progress/store';
import { rungLabel } from '../progress/scoring';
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
  // Read once on mount: a shelf that appears to have emptied itself overnight
  // costs more trust than the new score can earn back.
  const [rescored, setRescored] = useState(rescoredFromV1);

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

      {rescored && (
        <div className="alert">
          <p>
            Scoring changed: a piece's score is now how much of it you can play up to speed, over
            the whole piece. Old scores couldn't be converted, so pieces re-score from your next
            play.
          </p>
          <button
            className="ds-btn ds-btn--sm"
            onClick={() => {
              acknowledgeRescore();
              setRescored(false);
            }}
          >
            Got it
          </button>
        </div>
      )}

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
                      {/* One number now, because distance travelled was never
                          worth reporting: in wait mode the score waits, so
                          everyone reaches the end and it only measured patience. */}
                      {!item.stat ? (
                        'Not started'
                      ) : (
                        <>
                          {Math.round(shelfProgress(item) * 100)}%
                          {item.stat.rung >= 0
                            ? ` · ${rungLabel(piece.tempo, item.stat.rung)}`
                            : ` · ${item.stat.totalNotes} notes`}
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
                  {Math.round(shelfProgress(item) * 100)}% · up to speed at ♩={piece.tempo}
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
