import { useMemo } from 'react';
import { bundledPieces, importedPieces, type PlayablePiece } from '../score/piece';
import { removeImported } from '../score/importer';
import { load, scoreOf, resetPiece } from '../progress/store';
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
      {grouped.map(([level, pieces]) => (
        <Section key={level} title={LEVEL_NAMES[level] ?? `Level ${level}`}>
          {pieces.map((p) => {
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
      ))}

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
