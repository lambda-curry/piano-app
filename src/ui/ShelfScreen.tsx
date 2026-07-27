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
import { Button, PieceRow, Section } from './kit';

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
    <div className="mx-auto max-w-3xl px-4 pt-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <header className="mb-5 flex items-center justify-between">
        <h1 className="font-title text-2xl tracking-tight">Practice</h1>
        <Button variant="quiet" onClick={onProgress}>
          Progress
        </Button>
      </header>

      {rescored && (
        <div className="mb-5 rounded-sharp border border-fumbled/40 bg-fumbled/10 p-3">
          <p className="mb-3 font-title text-sm text-ink">
            Scoring changed: a piece's score is now how much of it you can play up to speed, over
            the whole piece. Old scores couldn't be converted, so pieces re-score from your next
            play.
          </p>
          <Button
            size="sm"
            onClick={() => {
              acknowledgeRescore();
              setRescored(false);
            }}
          >
            Got it
          </Button>
        </div>
      )}

      {items.length === 0 && (
        <section className="flex flex-col gap-3">
          <p className="font-title text-sm text-ink-muted">
            Nothing on your shelf yet. Pick something to work on and it'll appear here with your
            progress.
          </p>
          {suggestion && (
            <div className="rounded-sharp border border-room-line bg-room-raised">
              <PieceRow
                title={`Start with ${suggestion.title}`}
                sub={suggestion.composer}
                onClick={() => onPick(suggestion)}
              />
            </div>
          )}
          <Button block onClick={onLibrary}>
            Browse your library
          </Button>
        </section>
      )}

      {working.length > 0 && (
        <Section title="Working on">
          {working.map(({ item, piece }) => (
            <PieceRow
              key={piece.id}
              title={piece.title}
              progress={shelfProgress(item)}
              sub={
                !item.stat ? (
                  'Not started'
                ) : (
                  <>
                    {Math.round(shelfProgress(item) * 100)}%
                    {item.stat.rung >= 0
                      ? ` · ${rungLabel(piece.tempo, item.stat.rung)}`
                      : ` · ${item.stat.totalNotes} notes`}
                    {item.stat.lastFumbles > 0 && (
                      <span className="text-fumbled">{` · ${item.stat.lastFumbles} fumbled`}</span>
                    )}
                    {timeAgo(item.stat.lastPlayed) && (
                      <span className="text-ink-faint">{` · ${timeAgo(item.stat.lastPlayed)}`}</span>
                    )}
                  </>
                )
              }
              onClick={() => onPick(piece)}
              action={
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
              }
            />
          ))}
        </Section>
      )}

      {learned.length > 0 && (
        <Section title="Learned">
          {learned.map(({ item, piece }) => (
            <PieceRow
              key={piece.id}
              title={piece.title}
              meta={<span className="text-positive">✓</span>}
              sub={
                <>
                  {Math.round(shelfProgress(item) * 100)}% · up to speed at ♪={piece.tempo}
                  {timeAgo(item.stat?.lastPlayed) && (
                    <span className="text-ink-faint">{` · ${timeAgo(item.stat?.lastPlayed)}`}</span>
                  )}
                </>
              }
              onClick={() => onPick(piece)}
            />
          ))}
        </Section>
      )}

      {items.length > 0 && (
        <Button block className="mt-7" onClick={onLibrary}>
          Your library
        </Button>
      )}
    </div>
  );
}
