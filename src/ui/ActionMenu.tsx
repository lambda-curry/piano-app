// A small "…" menu for the actions that shouldn't compete with the main one.
//
// Rows in the shelf and library exist to be tapped and played. Anything else —
// taking a piece off the shelf, deleting an import — is rare and destructive,
// so it sits behind a deliberate second tap rather than beside the thing you
// actually came to press.

import { useEffect, useRef, useState } from 'react';

export interface MenuAction {
  label: string;
  onSelect: () => void;
  /** Renders in the warning colour, for anything that removes something. */
  destructive?: boolean;
}

interface Props {
  actions: MenuAction[];
  /** Names the row this belongs to, since "…" alone says nothing aloud. */
  label: string;
}

export function ActionMenu({ actions, label }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    // Any tap elsewhere, or Escape, closes it — the usual expectations of a
    // menu, and without them a stray tap would leave it hanging open.
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="menu" ref={root}>
      <button
        className={open ? 'menu-trigger open' : 'menu-trigger'}
        aria-label={`Actions for ${label}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true">⋯</span>
      </button>

      {open && (
        <div className="menu-items" role="menu">
          {actions.map((a) => (
            <button
              key={a.label}
              role="menuitem"
              className={a.destructive ? 'menu-item destructive' : 'menu-item'}
              onClick={() => {
                setOpen(false);
                a.onSelect();
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
