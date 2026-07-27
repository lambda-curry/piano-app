import { useMemo } from 'react';
import type { PlayablePiece } from '../score/piece';
import { usePieces } from '../score/usePieces';
import { removeImported } from '../score/importer';
import { scoreOf, resetPiece, useProgress } from '../progress/store';
import { TEMPO_RUNGS } from '../progress/scoring';
import { timeAgo } from '../progress/when';
import { addToShelf, onShelf, removeFromShelf } from '../progress/shelf';
import { ActionMenu } from './ActionMenu';
import { Button, PieceRow, Screen, Section } from './kit';

interface Props {
  onPick: (piece: PlayablePiece) => void;
  onShelfView: () => void;
  onImport: () => void;
  onBrowse: () => void;
  /** Called after the library changes on this screen, so the list rebuilds. */
  onChanged: () => void;
  /** Bumped by the parent after an import so the list rebuilds. */
}

const LEVEL_NAMES: Record<number, string> = {
  1: 'Getting started',
  2: 'Building up',
  3: 'Both hands',
  4: 'Stretching',
};

export function LibraryScreen({ onPick, onImport, onBrowse, onShelfView, onChanged }: Props) {
  const progress = useProgress();
  // Subscribing to the piece list is what makes an import or a deletion show up
  // here; the two derived lists below hang off it.
  const pieces = usePieces();
  const imported = useMemo(() => pieces.filter((p) => p.imported), [pieces]);

  const grouped = useMemo(() => {
    const map = new Map<number, PlayablePiece[]>();
    const bundled = pieces
      .filter((p) => !p.imported)
      .sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
    for (const p of bundled) {
      const level = p.level ?? 0;
      const list = map.get(level) ?? [];
      list.push(p);
      map.set(level, list);
    }
    return [...map.entries()];
  }, [pieces]);

  /** Shelving without playing: the "want to get to this" half of the shelf. */
  const shelfAction = (id: string) =>
    onShelf(id)
      ? {
          label: 'Take off shelf',
          onSelect: () => {
            removeFromShelf(id);
            onChanged();
          },
        }
      : {
          label: 'Add to shelf',
          onSelect: () => {
            addToShelf(id, 'wanted');
            onChanged();
          },
        };

  return (
    <Screen
      title="Library"
      action={
        <Button variant="quiet" onClick={onShelfView}>
          Shelf
        </Button>
      }
    >
      {grouped.map(([level, atLevel]) => {
        // Up to speed on the written tempo is what finishes a piece, so it is
        // what should count here too — anything looser and a level reads as
        // done while half of it is still being worked out slowly.
        const learned = atLevel.filter(
          (p) => (progress.pieces[p.id]?.rung ?? -1) >= TEMPO_RUNGS.length - 1,
        ).length;

        return (
          <Section
            key={level}
            title={LEVEL_NAMES[level] ?? `Level ${level}`}
            aside={learned > 0 ? `${learned}/${atLevel.length}` : undefined}
          >
            {atLevel.map((p) => {
              const stat = progress.pieces[p.id];
              return (
                <PieceRow
                  key={p.id}
                  title={p.title}
                  sub={
                    <>
                      {p.composer}
                      {timeAgo(stat?.lastPlayed) && (
                        <span className="text-ink-faint">{` · ${timeAgo(stat?.lastPlayed)}`}</span>
                      )}
                    </>
                  }
                  // One number over the whole piece: can't be inflated by
                  // stopping early, and never has to show an empty slot.
                  meta={stat ? `${Math.round(scoreOf(stat) * 100)}%` : undefined}
                  onClick={() => onPick(p)}
                  action={
                    <ActionMenu
                      label={p.title}
                      actions={[
                        shelfAction(p.id),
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
                  }
                />
              );
            })}
          </Section>
        );
      })}

      {imported.length > 0 && (
        <Section title="Your music">
          {imported.map((p) => (
            <PieceRow
              key={p.id}
              title={p.title}
              sub={
                <>
                  {p.composer}
                  {p.warnings.length > 0 &&
                    ` · ${p.warnings.length} caveat${p.warnings.length > 1 ? 's' : ''}`}
                </>
              }
              onClick={() => onPick(p)}
              action={
                <ActionMenu
                  label={p.title}
                  actions={[
                    shelfAction(p.id),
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
              }
            />
          ))}
        </Section>
      )}

      <div className="flex gap-2">
        <Button className="flex-1" onClick={onBrowse}>
          Browse music
        </Button>
        <Button className="flex-1" onClick={onImport}>
          Import a file
        </Button>
      </div>

      <footer className="mt-7 text-center">
        <a
          href="/spike.html"
          className="font-label text-xs tracking-wide text-ink-faint hover:text-ink-muted"
        >
          Audio diagnostics
        </a>
      </footer>
    </Screen>
  );
}
