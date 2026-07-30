// Home: what you're working on.
//
// The first thing seen on opening the app, because the question at that moment
// is "what do I practise?" — not "what do I own". Pieces underway sit at the
// top with how far through them you are; things you've said you want to play sit
// below; anything learned settles at the bottom, kept rather than hidden so
// there is visible evidence of progress.

import { useMemo } from 'react';
import { removeFromShelf, shelfProgress, useShelf } from '../progress/shelf';
import { resetPiece } from '../progress/store';
import { rungLabel } from '../progress/scoring';
import { timeAgo } from '../progress/when';
import type { PlayablePiece } from '../score/piece';
import { usePieces } from '../score/usePieces';
import { ActionMenu } from './ActionMenu';

/** Shared with the library, so a level means the same thing in both places. */
const LEVEL_NAMES: Record<number, string> = {
  1: 'Getting started',
  2: 'Building up',
  3: 'Both hands',
  4: 'Stretching',
};
import { Button, PieceRow, Screen, Section } from './kit';

interface Props {
  onPick: (piece: PlayablePiece) => void;
  onLibrary: () => void;
  onProgress: () => void;
  onChanged: () => void;
}

export function ShelfScreen({ onPick, onLibrary, onProgress, onChanged }: Props) {
  // Read once on mount: a shelf that appears to have emptied itself overnight
  // costs more trust than the new score can earn back.

  const owned = usePieces();
  const shelf = useShelf();
  const items = useMemo(
    () =>
      shelf
        .map((item) => ({ item, piece: owned.find((p) => p.id === item.pieceId) }))
        // A piece can be removed from the library while still shelved.
        .filter((x): x is { item: (typeof shelf)[number]; piece: PlayablePiece } => !!x.piece),
    [shelf, owned],
  );

  const working = items.filter((x) => !x.item.learned);
  const learned = items.filter((x) => x.item.learned);

  /**
   * Somewhere to start, for someone who has never opened this before.
   *
   * One per level rather than a single easiest piece: an empty shelf offering
   * exactly one thing reads as an instruction, and someone who already plays a
   * little has no reason to think the app has anything else. Showing the range
   * says what this is and lets them pick their own level.
   */
  const suggestions = useMemo(() => {
    const byLevel = new Map<number, PlayablePiece>();
    for (const p of owned) {
      if (p.level === null) continue;
      if (!byLevel.has(p.level)) byLevel.set(p.level, p);
    }
    return [...byLevel.entries()]
      .sort(([a], [b]) => a - b)
      .map(([level, piece]) => ({ level, piece }));
  }, [owned]);

  return (
    // The shared shell, not a copy of it.
    //
    // This screen carried its own inline version — `pt-5` with a bottom-only
    // inset — from before the shell existed. So it was the one page that never
    // picked up the top inset, and on an installed iPhone the title and the way
    // through to Progress sat behind the status bar. Everything else already
    // routed through Screen and was already correct.
    <Screen
      title="Practice"
      action={
        <Button variant="quiet" onClick={onProgress}>
          Progress
        </Button>
      }
    >
      {items.length === 0 && (
        <section className="flex flex-col gap-3">
          <p className="font-title text-sm text-ink-muted">
            Nothing on your shelf yet. Play one of these and it'll appear here with your progress,
            or go and find something else.
          </p>
          {suggestions.length > 0 && (
            <div className="overflow-hidden rounded-sharp border border-room-line bg-room-raised">
              {suggestions.map(({ level, piece }) => (
                <PieceRow
                  key={piece.id}
                  title={piece.title}
                  sub={`${piece.composer} · ${LEVEL_NAMES[level] ?? `Level ${level}`}`}
                  onClick={() => onPick(piece)}
                />
              ))}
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
    </Screen>
  );
}
